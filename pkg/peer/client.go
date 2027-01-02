// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package peer

import (
	"bytes"
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/remotemode"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// Per-call timeouts. A send gets long: a sleeping target is woken before its prompt is delivered.
var (
	listTimeout = 4 * time.Second
	readTimeout = 10 * time.Second
	// a changes read rebuilds the agent's edits from its transcript, then runs git
	filesTimeout = 40 * time.Second
	sendTimeout  = 75 * time.Second
	// a file of MaxAttachBytes through a tailscale relay
	attachTimeout = 2 * time.Minute
)

// maxAnswer bounds what a peer may answer with.
const maxAnswer = 16 << 20

var (
	httpClient = &http.Client{}
	// baseURL is where a peer's peer port is on the tailnet; a package var so tests point it at a httptest server.
	baseURL = func(p tailPeer) string { return fmt.Sprintf("https://%s:%d", p.DNSName, TailnetPort) }
)

// unreachable is a call that got no answer from a peer at all: the peer is asleep, off, or has its peer port off.
type unreachable struct{ machine, reason string }

func (u *unreachable) Error() string {
	return fmt.Sprintf("%s could not be reached (%s): it may be asleep, off, or have its peer port off", u.machine, u.reason)
}

// call makes one request to p. A 200 answer is decoded into out; any other answer's `error` text comes back as the
// error as is, so a target's own refusal reads apart from *unreachable.
func call(ctx context.Context, p tailPeer, timeout time.Duration, method, path string, in, out any) error {
	machine := p.Machine()
	if !p.Online {
		return &unreachable{machine, "offline in tailscale"}
	}
	var body io.Reader
	if in != nil {
		raw, err := json.Marshal(in)
		if err != nil {
			return err
		}
		body = bytes.NewReader(raw)
	}
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, method, baseURL(p)+path, body)
	if err != nil {
		return err
	}
	if in != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if strings.HasPrefix(path, PathPhone) {
		req.Header.Set("Origin", remotemode.MachineOrigin)
	}
	resp, err := httpClient.Do(req)
	if err != nil {
		return &unreachable{machine, transportReason(ctx, err, timeout)}
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(resp.Body, maxAnswer))
	if err != nil {
		return &unreachable{machine, transportReason(ctx, err, timeout)}
	}
	if resp.StatusCode != http.StatusOK {
		var e struct {
			Error  string `json:"error"`
			Reason string `json:"reason"` // the phone API's: its Error is a word for the page, this is the sentence
		}
		if json.Unmarshal(raw, &e) == nil && e.Error != "" {
			return errors.New(cmp.Or(e.Reason, e.Error))
		}
		if resp.StatusCode == http.StatusNotFound {
			return olderErr(machine)
		}
		return fmt.Errorf("%s answered %s", machine, resp.Status)
	}
	if err := json.Unmarshal(raw, out); err != nil {
		return fmt.Errorf("%s sent an answer that is not valid json: %w", machine, err)
	}
	return nil
}

func olderErr(machine string) error {
	return fmt.Errorf("%s runs an older arcterm that cannot answer this: update it there", machine)
}

func transportReason(ctx context.Context, err error, timeout time.Duration) string {
	if errors.Is(ctx.Err(), context.DeadlineExceeded) {
		return fmt.Sprintf("no answer in %s", timeout)
	}
	var ue *url.Error
	if errors.As(err, &ue) {
		return ue.Err.Error()
	}
	return err.Error()
}

// fetchAgents asks p for its agents, each row's Machine set.
func fetchAgents(ctx context.Context, p tailPeer) ([]wshrpc.AgentInfo, error) {
	var resp ListResponse
	if err := call(ctx, p, listTimeout, http.MethodGet, PathAgents, nil, &resp); err != nil {
		return nil, err
	}
	cur.noteKnown(p.Machine())
	for i := range resp.Agents {
		resp.Agents[i].Machine = p.Machine()
	}
	if resp.Agents == nil {
		resp.Agents = []wshrpc.AgentInfo{}
	}
	return resp.Agents, nil
}

// ListAll asks every peer for its agents, concurrently. A known peer that fails comes back with Err set; an unknown
// device that does not answer is left out. It returns nothing when the peer port is off.
func ListAll(ctx context.Context) []wshrpc.PeerAgents {
	if !cur.isOn() {
		return nil
	}
	peers, err := discoverPeers()
	if err != nil {
		// no peer list to probe, but a machine the person has used is still owed its line
		var out []wshrpc.PeerAgents
		for _, m := range cur.knownMachines() {
			out = append(out, wshrpc.PeerAgents{Machine: m, Agents: []wshrpc.AgentInfo{}, Err: (&unreachable{m, err.Error()}).Error()})
		}
		return out
	}
	results := make([]*wshrpc.PeerAgents, len(peers))
	var wg sync.WaitGroup
	for i, p := range peers {
		wg.Add(1)
		go func() {
			defer wg.Done()
			results[i] = probe(ctx, p)
		}()
	}
	wg.Wait()
	var out []wshrpc.PeerAgents
	for _, r := range results {
		if r != nil {
			out = append(out, *r)
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Machine < out[j].Machine })
	return out
}

// probe asks one peer; nil is an unknown device that did not answer.
func probe(ctx context.Context, p tailPeer) *wshrpc.PeerAgents {
	machine := p.Machine()
	known := cur.isKnown(machine)
	agents, err := fetchAgents(ctx, p)
	if err == nil {
		return &wshrpc.PeerAgents{Machine: machine, Agents: agents}
	}
	if !known {
		return nil
	}
	return &wshrpc.PeerAgents{Machine: machine, Agents: []wshrpc.AgentInfo{}, Err: err.Error()}
}

// target resolves machine to a peer for a call. It returns ErrOff when the peer port is off.
func target(machine string) (tailPeer, error) {
	if !cur.isOn() {
		return tailPeer{}, ErrOff
	}
	return resolveMachine(machine)
}

// unanswered drops the kept peer list when err is a call that got no answer, so the next call to that machine reads
// tailscale again instead of trusting an address that went quiet; it returns err.
func unanswered(err error) error {
	var u *unreachable
	if errors.As(err, &u) {
		forgetPeers()
	}
	return err
}

// List asks one machine (short or full name) for its agents, with each row's Machine set. It returns ErrOff when the
// peer port is off, and an error when the machine is not on the tailnet. A machine that is named but does not answer
// comes back with Err set, known or not: the person asked for it.
func List(ctx context.Context, machine string) (wshrpc.PeerAgents, error) {
	p, err := target(machine)
	if err != nil {
		return wshrpc.PeerAgents{}, err
	}
	agents, err := fetchAgents(ctx, p)
	if err != nil {
		return wshrpc.PeerAgents{Machine: p.Machine(), Agents: []wshrpc.AgentInfo{}, Err: unanswered(err).Error()}, nil
	}
	return wshrpc.PeerAgents{Machine: p.Machine(), Agents: agents}, nil
}

// Read reads the agent tab on machine, with a page of its messages when msgs asks for one. The target's own refusal
// comes back as its error text.
func Read(ctx context.Context, machine, tab string, msgs *wshrpc.AgentsMessagesQuery) (*wshrpc.CommandAgentsReadRtnData, error) {
	p, err := target(machine)
	if err != nil {
		return nil, err
	}
	var out wshrpc.CommandAgentsReadRtnData
	if err := call(ctx, p, readTimeout, http.MethodPost, PathRead, ReadRequest{Tab: tab, Messages: msgs}, &out); err != nil {
		var u *unreachable
		if errors.As(err, &u) {
			cur.noteMissed(p.Machine())
		}
		return nil, unanswered(err)
	}
	cur.noteKnown(p.Machine())
	return &out, nil
}

// Send hands req to the agent req.Tab on machine and returns what it answered. A machine that cannot be reached is an error.
func Send(ctx context.Context, machine string, req SendRequest) (*wshrpc.CommandAgentsSendRtnData, error) {
	p, err := target(machine)
	if err != nil {
		return nil, err
	}
	var out wshrpc.CommandAgentsSendRtnData
	if err := call(ctx, p, sendTimeout, http.MethodPost, PathSend, req, &out); err != nil {
		return nil, unanswered(err)
	}
	cur.noteKnown(p.Machine())
	return &out, nil
}

// Answer answers the ask of an agent on machine. The target's own refusal (the ask was answered meanwhile) comes back as
// its error text.
func Answer(ctx context.Context, machine string, req AnswerRequest) error {
	p, err := target(machine)
	if err != nil {
		return err
	}
	var out struct{}
	return unanswered(call(ctx, p, readTimeout, http.MethodPost, PathAnswer, req, &out))
}

// Files reads the folder an agent on machine works in.
func Files(ctx context.Context, machine string, req FilesRequest) (*wshrpc.CommandPeerAgentsFilesRtnData, error) {
	p, err := target(machine)
	if err != nil {
		return nil, err
	}
	var out wshrpc.CommandPeerAgentsFilesRtnData
	if err := call(ctx, p, filesTimeout, http.MethodPost, PathFiles, req, &out); err != nil {
		// how a machine from before this kind of read refuses it
		if err.Error() == UnknownRead(req.What).Error() {
			return nil, olderErr(machine)
		}
		return nil, unanswered(err)
	}
	return &out, nil
}

// Permit answers the permission prompt of an agent on machine. The target's own refusal (the prompt was answered or
// replaced meanwhile) comes back as its error text.
func Permit(ctx context.Context, machine string, req PermitRequest) error {
	p, err := target(machine)
	if err != nil {
		return err
	}
	var out struct{}
	return unanswered(call(ctx, p, readTimeout, http.MethodPost, PathPermit, req, &out))
}

// Act wakes, puts to sleep, renames or closes an agent on machine. The target's own refusal comes back as its error text.
func Act(ctx context.Context, machine string, req ActRequest) (*wshrpc.CommandPeerAgentsActRtnData, error) {
	p, err := target(machine)
	if err != nil {
		return nil, err
	}
	// a wake answers once the agent reports in
	var out wshrpc.CommandPeerAgentsActRtnData
	if err := call(ctx, p, sendTimeout, http.MethodPost, PathAct, req, &out); err != nil {
		return nil, unanswered(err)
	}
	return &out, nil
}

// Stop stops the turn an agent on machine is in, as Esc in its terminal. It is the phone page's stop, which a machine has
// served its peers since before this call, so one on an older build takes it too.
func Stop(ctx context.Context, machine, tab string) error {
	p, err := target(machine)
	if err != nil {
		return err
	}
	var out struct{}
	path := PathPhone + "api/agents/" + url.PathEscape(tab) + "/" + remotemode.ActionStop
	return unanswered(call(ctx, p, readTimeout, http.MethodPost, path, struct{}{}, &out))
}

// ErrAttachTooBig refuses a file over MaxAttachBytes.
var ErrAttachTooBig = fmt.Errorf("the file is over %d MB", MaxAttachBytes>>20)

// Attach copies a file to machine and returns the copy's path there.
func Attach(ctx context.Context, machine string, req AttachRequest) (string, error) {
	if len(req.Data) > MaxAttachBytes {
		return "", ErrAttachTooBig
	}
	p, err := target(machine)
	if err != nil {
		return "", err
	}
	var out AttachResponse
	if err := call(ctx, p, attachTimeout, http.MethodPost, PathAttach, req, &out); err != nil {
		return "", unanswered(err)
	}
	return out.Path, nil
}

// StartOptions lists the projects and models machine starts an agent with.
func StartOptions(ctx context.Context, machine string) (*wshrpc.PeerStartOptions, error) {
	p, err := target(machine)
	if err != nil {
		return nil, err
	}
	var out wshrpc.PeerStartOptions
	if err := call(ctx, p, readTimeout, http.MethodGet, PathStart, nil, &out); err != nil {
		return nil, unanswered(err)
	}
	return &out, nil
}

// Start starts an agent on machine.
func Start(ctx context.Context, machine string, req StartRequest) (*wshrpc.CommandPeerAgentsStartRtnData, error) {
	p, err := target(machine)
	if err != nil {
		return nil, err
	}
	var out wshrpc.CommandPeerAgentsStartRtnData
	if err := call(ctx, p, sendTimeout, http.MethodPost, PathStart, req, &out); err != nil {
		return nil, unanswered(err)
	}
	return &out, nil
}
