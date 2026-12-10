// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"cmp"
	"context"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/orchestrate"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// Closing the sessions of finished runs from the CLI, `wsh runs close` (spec 2026-12-10-close-runs-cli-design): what
// the ✓ Close run on a landed row does, for an agent the person asked. Every tab a run still holds on a workspace's
// roster closes through wcore.DeleteTab, so each conversation stays in Library, and the run is acked.

// runCloseTimeout bounds one close: each tab stops its process as it goes. The close runs detached from the caller's
// budget, so a caller that stops waiting does not leave a run half closed.
const runCloseTimeout = 2 * time.Minute

// the side effects, as vars so tests script them without a store
var (
	// loadRunCloseFacts reads the runs, their dags' owners and the open run tabs with their agents' states.
	loadRunCloseFacts = readRunCloseFacts
	// ackClosedRun acks a closed run's outcome, as `wsh runs ack` does: its verification, never a held land.
	ackClosedRun = func(ctx context.Context, channelId, runId string) error {
		return (&WshServer{}).AckRunCommand(ctx, wshrpc.CommandAckRunData{ChannelId: channelId, RunId: runId})
	}
)

// runCloseTab is a tab on a workspace's TabIds that names a run in its jarvis:runoref.
type runCloseTab struct {
	TabId       string
	WorkspaceId string
	Name        string
	RunOid      string
	State       string // its agent's roster state (wshrpc.AgentsState_*), "" for a session whose agent exited
}

type runCloseFacts struct {
	Runs    map[string]*waveobj.Run // by oid
	DagLead map[string]string       // a dag's bare oid to the run that owns it (TaskGroup.RunID)
	Tabs    []runCloseTab
}

// runClosePlan is one run to close: its result so far, and the tabs to close when it is not refused.
type runClosePlan struct {
	Result    wshrpc.RunCloseResult
	ChannelId string
	Close     []runCloseTab
}

func (ws *WshServer) CloseRunsCommand(ctx context.Context, data wshrpc.CommandCloseRunsData) (*wshrpc.CommandCloseRunsRtnData, error) {
	if data.Landed == (len(data.RunIds) > 0) {
		return nil, fmt.Errorf("name run ids or pass --landed, not both and not neither")
	}
	if data.Landed && data.ChannelId == "" {
		return nil, fmt.Errorf("closing the landed runs needs the project's channel id")
	}
	cctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), runCloseTimeout)
	defer cancel()
	facts, err := loadRunCloseFacts(cctx)
	if err != nil {
		return nil, err
	}
	plans := planRunClose(facts, data)
	rtn := &wshrpc.CommandCloseRunsRtnData{Runs: make([]wshrpc.RunCloseResult, 0, len(plans))}
	for i := range plans {
		executeRunClose(cctx, &plans[i])
		rtn.Runs = append(rtn.Runs, plans[i].Result)
	}
	return rtn, nil
}

// executeRunClose closes a plan's tabs, then acks its run once nothing of it was left open. A tab that fails to close
// is reported beside the refused ones, and the next is still tried.
func executeRunClose(ctx context.Context, p *runClosePlan) {
	if p.Result.Refusal != "" {
		return
	}
	for _, t := range p.Close {
		if _, err := closeTab(ctx, t.WorkspaceId, t.TabId, false); err != nil {
			p.Result.Refused = append(p.Result.Refused, wshrpc.RunCloseTab{TabId: t.TabId, Name: t.Name, Reason: "closing it failed: " + err.Error()})
			continue
		}
		p.Result.Closed++
	}
	if len(p.Result.Refused) > 0 {
		return
	}
	if err := ackClosedRun(ctx, p.ChannelId, p.Result.RunId); err != nil {
		p.Result.AckError = err.Error()
		return
	}
	p.Result.Acked = true
}

// planRunClose decides what closes: for named runs, each resolved to its lead and taken once; with Landed, every lead
// run of the channel that landed and still holds an open session, oldest first.
func planRunClose(f *runCloseFacts, data wshrpc.CommandCloseRunsData) []runClosePlan {
	var plans []runClosePlan
	if data.Landed {
		var leads []*waveobj.Run
		for _, r := range f.Runs {
			if r.ChannelOID == data.ChannelId && leadRunOf(f, r) == r && runLanded(r) && len(runOpenTabs(f, r)) > 0 {
				leads = append(leads, r)
			}
		}
		slices.SortFunc(leads, func(a, b *waveobj.Run) int {
			return cmp.Or(cmp.Compare(a.CreatedTs, b.CreatedTs), strings.Compare(a.OID, b.OID))
		})
		for _, r := range leads {
			plans = append(plans, planOneRunClose(f, r, "", data.Yes))
		}
		return plans
	}
	seen := map[string]bool{}
	for _, id := range data.RunIds {
		named := f.Runs[id]
		if named == nil {
			plans = append(plans, runClosePlan{Result: wshrpc.RunCloseResult{RunId: id, Refusal: "no such run"}})
			continue
		}
		lead := leadRunOf(f, named)
		if seen[lead.OID] {
			continue
		}
		seen[lead.OID] = true
		namedId := ""
		if lead != named {
			namedId = named.OID
		}
		plans = append(plans, planOneRunClose(f, lead, namedId, data.Yes))
	}
	return plans
}

func planOneRunClose(f *runCloseFacts, lead *waveobj.Run, namedId string, yes bool) runClosePlan {
	title, _, _ := strings.Cut(strings.TrimSpace(lead.Goal), "\n")
	p := runClosePlan{
		ChannelId: lead.ChannelOID,
		Result:    wshrpc.RunCloseResult{RunId: lead.OID, NamedId: namedId, Title: strings.TrimSpace(title)},
	}
	if refusal := runNotOver(lead); refusal != "" {
		p.Result.Refusal = refusal
		return p
	}
	for _, t := range runOpenTabs(f, lead) {
		if reason := runCloseTabBlocker(t.State); reason != "" && !yes {
			p.Result.Refused = append(p.Result.Refused, wshrpc.RunCloseTab{TabId: t.TabId, Name: t.Name, Reason: reason})
			continue
		}
		p.Close = append(p.Close, t)
	}
	return p
}

// leadRunOf is the run that owns run's dag, the run itself for a run that owns its dag or has none. A task, reviewer,
// verifier or land-resolver run carries its lead's dagoref. A dag whose owner is gone leaves the run as its own lead.
func leadRunOf(f *runCloseFacts, run *waveobj.Run) *waveobj.Run {
	if run.DagORef == "" {
		return run
	}
	if owner := f.Runs[f.DagLead[run.DagORef]]; owner != nil {
		return owner
	}
	return run
}

// runOpenTabs is the tabs on a workspace's roster that work for run: those whose run is it, or shares its dag. The
// session that started it is not one of them.
func runOpenTabs(f *runCloseFacts, run *waveobj.Run) []runCloseTab {
	var tabs []runCloseTab
	for _, t := range f.Tabs {
		if t.TabId == run.OriginTabId {
			continue
		}
		owner := f.Runs[t.RunOid]
		if t.RunOid == run.OID || (run.DagORef != "" && owner != nil && owner.DagORef == run.DagORef) {
			tabs = append(tabs, t)
		}
	}
	return tabs
}

// runNotOver is why a run's sessions cannot close yet, "" for a done or cancelled run with no land in flight: a
// resolver may still be merging one whose land is pending, queued or resolving.
func runNotOver(run *waveobj.Run) string {
	if run.Status != jarvis.RunStatus_Done && run.Status != jarvis.RunStatus_Cancelled {
		return fmt.Sprintf("the run is %s, not over", run.Status)
	}
	if run.Land != nil {
		switch run.Land.State {
		case orchestrate.LandState_Pending, orchestrate.LandState_Queued, orchestrate.LandState_Resolving:
			return fmt.Sprintf("its land is %s", run.Land.State)
		}
	}
	return ""
}

// runLanded is whether a run's work is on its base: its land landed, or it is done with no land at all (a quick run,
// or one that committed in the checkout). A held or failed land is not landed.
func runLanded(run *waveobj.Run) bool {
	if run.Status != jarvis.RunStatus_Done {
		return false
	}
	return run.Land == nil || run.Land.State == orchestrate.LandState_Landed
}

// runCloseTabBlocker is why a session of an ended run stays open without --yes: its agent still works or waits on a
// question. A sleeping, idle or exited session closes.
func runCloseTabBlocker(state string) string {
	switch state {
	case wshrpc.AgentsState_Working:
		return "its agent is still working (--yes closes it anyway)"
	case wshrpc.AgentsState_Asking:
		return "its agent waits on a question (--yes closes it anyway)"
	}
	return ""
}

// readRunCloseFacts reads the roster's tabs, runs and agent states, the workspaces' TabIds (parked tabs are left
// out), and the owners of the runs' dags.
func readRunCloseFacts(ctx context.Context) (*runCloseFacts, error) {
	roster, err := loadAgentRosterFacts(ctx)
	if err != nil {
		return nil, err
	}
	workspaces, err := wstore.DBGetAllObjsByType[*waveobj.Workspace](ctx, waveobj.OType_Workspace)
	if err != nil {
		return nil, fmt.Errorf("loading workspaces: %w", err)
	}
	f := &runCloseFacts{Runs: make(map[string]*waveobj.Run, len(roster.Runs)), DagLead: map[string]string{}}
	var dagIds []string
	for _, r := range roster.Runs {
		f.Runs[r.OID] = r
		if r.DagORef != "" && !slices.Contains(dagIds, r.DagORef) {
			dagIds = append(dagIds, r.DagORef)
		}
	}
	dags, err := wstore.DBGetObjsShared[*waveobj.TaskGroup](ctx, dagIds)
	if err != nil {
		return nil, fmt.Errorf("loading the runs' dags: %w", err)
	}
	for id, dag := range dags {
		f.DagLead[id] = dag.RunID
	}
	states := map[string]string{}
	for _, row := range buildAgentRoster(roster) {
		states[row.TabId] = row.State
	}
	tabs := map[string]*waveobj.Tab{}
	for _, tf := range roster.Tabs {
		tabs[tf.Tab.OID] = tf.Tab
	}
	for _, ws := range workspaces {
		for _, tabId := range ws.TabIds {
			tab := tabs[tabId]
			if tab == nil {
				continue
			}
			runOid := strings.TrimPrefix(tab.Meta.GetString(wstore.MetaKey_JarvisRunORef, ""), waveobj.OType_Run+":")
			if runOid == "" {
				continue
			}
			f.Tabs = append(f.Tabs, runCloseTab{TabId: tabId, WorkspaceId: ws.OID, Name: tab.Name, RunOid: runOid, State: states[tabId]})
		}
	}
	return f, nil
}
