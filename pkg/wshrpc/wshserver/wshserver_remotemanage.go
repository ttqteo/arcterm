// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/agentsessions"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/peer"
	"github.com/wavetermdev/waveterm/pkg/remotemode"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// RemoteSend is remotemode.SendHook: the person's text from the phone, delivered as their other machine's is.
func RemoteSend(ctx context.Context, tab, text string) error {
	facts, err := loadAgentRosterFacts(ctx)
	if err != nil {
		return err
	}
	rows := buildAgentRoster(facts)
	target, err := resolveAgentTab(rows, tab)
	if err != nil {
		return err
	}
	_, err = personSend(ctx, rows, target, text)
	return err
}

// RemoteManage is remotemode.ManageHook. The phone's acts are the ones another machine has, with the same refusals.
func RemoteManage(ctx context.Context, tab string, req remotemode.ManageRequest) (remotemode.ManageResult, error) {
	acts := map[string]string{
		remotemode.ManageRename: wshrpc.PeerAct_Rename,
		remotemode.ManageWake:   wshrpc.PeerAct_Wake,
		remotemode.ManageSleep:  wshrpc.PeerAct_Sleep,
		remotemode.ManageClose:  wshrpc.PeerAct_Close,
	}
	rtn, err := PeerAct(ctx, peer.ActRequest{Tab: tab, Act: acts[req.Act], Name: req.Name, Force: req.Force})
	if err != nil {
		return remotemode.ManageResult{}, err
	}
	if rtn.Sleep == nil {
		return remotemode.ManageResult{}, nil
	}
	return remotemode.ManageResult{Background: rtn.Sleep.Background, Compacting: rtn.Sleep.Compacting}, nil
}

// remoteSessionsPage is how many conversations a page of the phone's history reads.
const remoteSessionsPage = 40

// remoteScanSessions is a var so tests list sessions with no transcripts on disk.
var remoteScanSessions = agentsessions.ScanPage

// RemoteSessions is remotemode.SessionsHook: the past claude conversations, newest first, without the ones a run's
// workers and reviewers had. A page is what one scan read, so it can hold fewer rows than it asked for.
func RemoteSessions(ctx context.Context, query, cursor string) (remotemode.SessionsPage, error) {
	page, err := remoteScanSessions(agentsessions.PageOpts{Limit: remoteSessionsPage, Runtime: "claude", Query: query, Cursor: cursor})
	if err != nil {
		return remotemode.SessionsPage{}, fmt.Errorf("reading the conversations: %w", err)
	}
	facts, err := loadAgentRosterFacts(ctx)
	if err != nil {
		return remotemode.SessionsPage{}, err
	}
	open := openSessions(buildAgentRoster(facts))
	linked := make([]wshrpc.SessionActivity, len(page.Sessions))
	for i, s := range page.Sessions {
		linked[i] = sessionActivityToWire(s)
	}
	if err := linkSessionsToRuns(ctx, linked); err != nil {
		log.Printf("remote sessions: %v\n", err)
	}
	out := remotemode.SessionsPage{Sessions: []remotemode.SessionRow{}, Next: page.Next}
	for _, s := range linked {
		if s.Role != "" && s.Role != "lead" {
			continue
		}
		out.Sessions = append(out.Sessions, remotemode.SessionRow{
			Id: s.ID, Title: remoteGoalLine(s.Task), Project: s.ProjectName, LastActive: s.LastActiveTs,
			Tab: open[s.ID], Resumable: s.ResumeCommand != "",
		})
	}
	return out, nil
}

// openSessions is the tab each claude session of the roster is open in, asleep or awake, an awake one first.
func openSessions(rows []agentRow) map[string]string {
	open := map[string]string{}
	for i := range rows {
		row := &rows[i]
		id := sessionKey(row.Harness, row.status.TranscriptPath, row.status.SessionID)
		if row.Harness != "claude" || id == "" {
			continue
		}
		if _, dup := open[id]; !dup || row.State != wshrpc.AgentsState_Sleeping {
			open[id] = row.TabId
		}
	}
	return open
}

// RemoteSessionPath is remotemode.SessionPathHook. The caller has checked that id is a session id.
func RemoteSessionPath(id string) string {
	return agentsessions.TranscriptForSession(agentsessions.SessionRoot("claude"), "claude", "", id)
}

// RemoteSessionResume is remotemode.SessionResumeHook: the tab that has the conversation open, else a new agent tab
// that resumes it. Two processes must never write one transcript.
func RemoteSessionResume(ctx context.Context, id string) (string, error) {
	facts, err := loadAgentRosterFacts(ctx)
	if err != nil {
		return "", err
	}
	if tab := openSessions(buildAgentRoster(facts))[id]; tab != "" {
		return tab, nil
	}
	page, err := remoteScanSessions(agentsessions.PageOpts{Limit: 1, Runtime: "claude", Ids: []string{id}})
	if err != nil {
		return "", fmt.Errorf("reading the conversation: %w", err)
	}
	if len(page.Sessions) == 0 {
		return "", errors.New("that conversation is no longer on this computer")
	}
	s := page.Sessions[0]
	if s.ResumeCommand == "" {
		return "", errors.New("Claude Code cannot open that conversation again")
	}
	if info, err := os.Stat(s.ProjectPath); err != nil || !info.IsDir() {
		return "", fmt.Errorf("its folder is gone: %s", s.ProjectPath)
	}
	workspaceId, err := remoteWorkspaceId(ctx)
	if err != nil {
		return "", err
	}
	project := strings.TrimSpace(s.ProjectName)
	if name, ok := wconfig.ProjectNameAtPath(s.ProjectPath); ok {
		project = name
	}
	syncBeforeSpawn("remote resume")
	tab, _, err := jarvis.SpawnPlainAgent(ctx, jarvis.PlainAgentSpec{
		WorkspaceId: workspaceId, ProjectName: project, Cwd: s.ProjectPath, Resume: id,
	})
	return tab, err
}
