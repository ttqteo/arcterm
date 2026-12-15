// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

// this file contains the implementation of the wsh server methods

import (
	"context"
	"fmt"
	"log"
	"path/filepath"
	"strings"

	"github.com/skratchdot/open-golang/open"
	"github.com/wavetermdev/waveterm/pkg/agentask"
	"github.com/wavetermdev/waveterm/pkg/agentperm"
	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/memhygiene"
	"github.com/wavetermdev/waveterm/pkg/orchestrate"
	"github.com/wavetermdev/waveterm/pkg/runroute"
	"github.com/wavetermdev/waveterm/pkg/util/utilfn"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
	"github.com/wavetermdev/waveterm/pkg/wcore"
	"github.com/wavetermdev/waveterm/pkg/wps"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshutil"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

type WshServer struct{}

func (*WshServer) WshServerImpl() {}

var WshServerImpl = WshServer{}

// for testing
func (ws *WshServer) MessageCommand(ctx context.Context, data wshrpc.CommandMessageData) error {
	log.Printf("MESSAGE: %s\n", data.Message)
	return nil
}

func (ws *WshServer) GetMetaCommand(ctx context.Context, data wshrpc.CommandGetMetaData) (waveobj.MetaMapType, error) {
	obj, err := wstore.DBGetORef(ctx, data.ORef)
	if err != nil {
		return nil, fmt.Errorf("error getting object: %w", err)
	}
	if obj == nil {
		return nil, fmt.Errorf("object not found: %s", data.ORef)
	}
	return waveobj.GetMeta(obj), nil
}

func (ws *WshServer) UpdateWorkspaceTabIdsCommand(ctx context.Context, workspaceId string, tabIds []string) error {
	oref := waveobj.ORef{OType: waveobj.OType_Workspace, OID: workspaceId}
	err := wcore.UpdateWorkspaceTabIds(ctx, workspaceId, tabIds)
	if err != nil {
		return fmt.Errorf("error updating workspace tab ids: %w", err)
	}
	wcore.SendWaveObjUpdate(oref)
	return nil
}

func (ws *WshServer) SetMetaCommand(ctx context.Context, data wshrpc.CommandSetMetaData) error {
	oref := data.ORef
	changed, err := wstore.UpdateObjectMeta(ctx, oref, data.Meta, false)
	if err != nil {
		// logged: the cockpit's writes are fire-and-forget, so a failed one (a rename) otherwise left no trace
		metaKeys := make([]string, 0, len(data.Meta))
		for k := range data.Meta {
			metaKeys = append(metaKeys, k)
		}
		log.Printf("SetMetaCommand: %s | meta keys=%v: %v\n", oref, metaKeys, err)
		return fmt.Errorf("error updating object meta: %w", err)
	}
	if changed {
		metaKeys := make([]string, 0, len(data.Meta))
		for k := range data.Meta {
			metaKeys = append(metaKeys, k)
		}
		// log key names only; meta values can contain secrets (env, keys). An unchanged write goes unlogged: the agent
		// hooks restamp agent:transcriptpath on every tool call, which rolled the 10 MB log over within minutes
		log.Printf("SetMetaCommand: %s | meta keys=%v\n", oref, metaKeys)
		wcore.SendWaveObjUpdate(oref)
	}
	return nil
}

func (ws *WshServer) GetRTInfoCommand(ctx context.Context, data wshrpc.CommandGetRTInfoData) (*waveobj.ObjRTInfo, error) {
	return wstore.GetRTInfo(data.ORef), nil
}

func (ws *WshServer) SetRTInfoCommand(ctx context.Context, data wshrpc.CommandSetRTInfoData) error {
	if data.Delete {
		wstore.DeleteRTInfo(data.ORef)
		return nil
	}
	wstore.SetRTInfo(data.ORef, data.Data)
	return nil
}

func (ws *WshServer) ResolveIdsCommand(ctx context.Context, data wshrpc.CommandResolveIdsData) (wshrpc.CommandResolveIdsRtnData, error) {
	rtn := wshrpc.CommandResolveIdsRtnData{}
	rtn.ResolvedIds = make(map[string]waveobj.ORef)
	var firstErr error
	for _, simpleId := range data.Ids {
		oref, err := resolveSimpleId(ctx, data, simpleId)
		if err != nil {
			if firstErr == nil {
				firstErr = err
			}
			continue
		}
		if oref == nil {
			continue
		}
		rtn.ResolvedIds[simpleId] = *oref
	}
	if firstErr != nil && len(data.Ids) == 1 {
		return rtn, firstErr
	}
	return rtn, nil
}

func (ws *WshServer) EventRecvCommand(ctx context.Context, data wps.WaveEvent) error {
	return nil
}

func (ws *WshServer) EventPublishCommand(ctx context.Context, data wps.WaveEvent) error {
	rpcSource := wshutil.GetRpcSourceFromContext(ctx)
	if rpcSource == "" {
		return fmt.Errorf("no rpc source set")
	}
	if data.Sender == "" {
		data.Sender = rpcSource
	}
	publishEvent(ctx, data)
	return nil
}

// staleStatusWindowMs bounds how much older than the retained report a state report may be and still be
// taken for an overtaken one. Older than that is a clock that stepped back, and dropping those would
// freeze the agent's status until the clock caught up.
const staleStatusWindowMs = 60_000

// staleAgentStatus reports whether a state report was overtaken: its scope already retains a newer one.
// The per-tool hooks run in the background, so a slow one can land after the report of a later event,
// and a working that outlives its turn's idle would hold every wake to that lead.
func staleAgentStatus(ev *wps.WaveEvent) bool {
	var data baseds.AgentStatusData
	if utilfn.ReUnmarshal(&data, ev.Data) != nil || data.State == "" || data.Ts == 0 {
		return false
	}
	for _, scope := range ev.Scopes {
		for _, prev := range wps.Broker.ReadEventHistory(wps.Event_AgentStatus, scope, 1) {
			var last baseds.AgentStatusData
			if utilfn.ReUnmarshal(&last, prev.Data) != nil {
				continue
			}
			if age := last.Ts - data.Ts; age > 0 && age <= staleStatusWindowMs {
				return true
			}
		}
	}
	return false
}

// outOfTurnStatus reports a tool hook's working that lands after its session's turn ended with no prompt
// since: one that started after the Stop, which staleAgentStatus cannot order before it. Only a prompt opens
// the next turn, and a working nothing will close again would hold every wake to that lead (run dca34385).
// An idle from a mid-turn compaction's SessionStart does not end the turn: its next tool is still in it. Nor does an
// idle another session reported: a session forked off the tab's (moved to the background, branched) works in a turn
// of its own while the first still reports into the tab. Dropping the fork's working left the tab's status on the
// first session's transcript, so the sleep loop read that one's cache and sent a compaction every CompactGiveUp that
// landed in the fork, and the Sleep resumed the first session (2026-11-16).
func outOfTurnStatus(ev *wps.WaveEvent) bool {
	var data baseds.AgentStatusData
	if utilfn.ReUnmarshal(&data, ev.Data) != nil || data.State != baseds.AgentState_Working {
		return false
	}
	if data.Hook != baseds.AgentHook_PreToolUse && data.Hook != baseds.AgentHook_PostToolUse {
		return false
	}
	for _, scope := range ev.Scopes {
		for _, prev := range wps.Broker.ReadEventHistory(wps.Event_AgentStatus, scope, 1) {
			var last baseds.AgentStatusData
			if utilfn.ReUnmarshal(&last, prev.Data) != nil {
				continue
			}
			otherSession := last.TranscriptPath != "" && data.TranscriptPath != "" &&
				!strings.EqualFold(last.TranscriptPath, data.TranscriptPath)
			if last.State == baseds.AgentState_Idle && last.Hook != baseds.AgentHook_SessionStart && !otherSession {
				log.Printf("agent status: dropped %s's working for %s, reported after its turn ended\n", data.Hook, data.ORef)
				return true
			}
		}
	}
	return false
}

// idleWhileDialogOpen reports Claude's idle_prompt for a session with a question or a permission prompt still open:
// Claude Code sends it a minute into a dialog as it does a minute after a turn ends, and agent-hook maps it to idle.
// Taken as the session back at its prompt, it slept an agent the person had yet to answer (its card left Chat, the
// dialog stayed in the terminal), and outOfTurnStatus dropped every working the answered turn reported after it.
// Only the Notification's idle: a Stop or the mod's turn-end idle still ends the turn.
func idleWhileDialogOpen(ev *wps.WaveEvent) bool {
	var data baseds.AgentStatusData
	if utilfn.ReUnmarshal(&data, ev.Data) != nil || data.State != baseds.AgentState_Idle ||
		data.Hook != baseds.AgentHook_Notification || data.ORef == "" {
		return false
	}
	return dialogOpen(data.ORef)
}

// dialogOpen reports whether a question (agentask) or a permission prompt (agentperm) is still open for the session.
func dialogOpen(oref string) bool {
	if _, asking := agentask.GlobalRegistry.Get(oref); asking {
		return true
	}
	return len(agentperm.GlobalRegistry.Snapshot(oref)) > 0
}

// waitStatusLogLine is the log line for a report that puts an agent in a state that waits on the person (waiting, asking)
// from another state, naming the hook and notification type behind it; "" for any other report. Chat draws its "Waiting
// on you in the terminal" card on that state, and a judge read asking all through Claude Code 2.1.332's safeguards retry
// while it worked (2026-11-27): no log said which report put it there.
func waitStatusLogLine(prev string, data baseds.AgentStatusData) string {
	if data.State != baseds.AgentState_Waiting && data.State != baseds.AgentState_Asking {
		return ""
	}
	if prev == data.State {
		return ""
	}
	detail := data.Detail
	if runes := []rune(detail); len(runes) > 80 {
		detail = string(runes[:80]) + "…"
	}
	return fmt.Sprintf("agent status: %s now %s (was %q) from hook %q notification %q agent %q detail %q",
		data.ORef, data.State, prev, data.Hook, data.NotificationType, data.Agent, detail)
}

// logWaitStatus logs waitStatusLogLine for a report about to be published, against the state its scope retains.
func logWaitStatus(ev *wps.WaveEvent) {
	var data baseds.AgentStatusData
	if utilfn.ReUnmarshal(&data, ev.Data) != nil {
		return
	}
	prev := ""
	for _, scope := range ev.Scopes {
		for _, last := range wps.Broker.ReadEventHistory(wps.Event_AgentStatus, scope, 1) {
			var was baseds.AgentStatusData
			if utilfn.ReUnmarshal(&was, last.Data) == nil {
				prev = was.State
			}
		}
	}
	if line := waitStatusLogLine(prev, data); line != "" {
		log.Println(line)
	}
}

// publishEvent is EventPublishCommand past its caller check, which a test cannot satisfy.
func publishEvent(ctx context.Context, data wps.WaveEvent) {
	if data.Event == wps.Event_AgentStatus && (staleAgentStatus(&data) || outOfTurnStatus(&data) || idleWhileDialogOpen(&data)) {
		return
	}
	if data.Event == wps.Event_AgentStatus {
		// a wait over a safeguards retry is the turn going on, and reads so before the log and the publish see it
		safeguardsRetryAsWorking(&data)
		// a compaction's size stays on the session's reports until a tool call or a turn's end measures again
		carryCompactTokens(&data)
		logWaitStatus(&data)
		// before the publish: it reads the report this one replaces, and a pass that sees the idle sees its stamp
		noteWorkerTurnEnd(ctx, &data)
		PiTitleProviderInstance.NoteEvent(&data)
		retireAskOnResume(&data)
		notePermissionStatus(&data)
	}
	wps.Broker.Publish(data)
	if data.Event == wps.Event_AgentStatus {
		// after the publish: the wake adapter re-reads the lead's state from event history, which has
		// to hold this event already
		orchestrate.NoteLeadStatus(ctx, &data)
		// an agy worker names its own conversation: its first report is where the run learns the id
		orchestrate.NoteWorkerSession(ctx, &data)
		// a review fix round reopens a worker's session only while its context is small (orchestrate/fixround.go)
		orchestrate.NoteWorkerContext(&data)
		noteAgentTurnEnded(ctx, &data)
		noteAgentInTurn(ctx, &data)
		// a question a board forwarded to this agent goes once it is free, and takes its reply at its turn end
		noteBoardForwardStatus(&data)
		// a member of a pair that reports idle has ended a turn: its answer passes to the other side
		notePairStatus(&data)
		noteRunSleepStatus(ctx, &data)
		noteUsageLimit(ctx, &data)
		// a turn whose Stop never reported still ends in its transcript (wshserver_turnend.go)
		noteTurnEndWatch(&data)
		noteMemorySessionStart(&data)
	}
}

// noteMemorySessionStart tells memhygiene an agent session started in a folder, so a registered project's memory
// lint is brought up to date. NoteSessionStart returns at once: its git call and its window run in its own goroutine.
func noteMemorySessionStart(ev *wps.WaveEvent) {
	var data baseds.AgentStatusData
	if utilfn.ReUnmarshal(&data, ev.Data) != nil || data.Hook != baseds.AgentHook_SessionStart || data.Cwd == "" {
		return
	}
	memhygiene.NoteSessionStart(data.Cwd)
}

func (ws *WshServer) EventSubCommand(ctx context.Context, data wps.SubscriptionRequest) error {
	rpcSource := wshutil.GetRpcSourceFromContext(ctx)
	if rpcSource == "" {
		return fmt.Errorf("no rpc source set")
	}
	wps.Broker.Subscribe(rpcSource, data)
	return nil
}

func (ws *WshServer) EventUnsubCommand(ctx context.Context, data string) error {
	rpcSource := wshutil.GetRpcSourceFromContext(ctx)
	if rpcSource == "" {
		return fmt.Errorf("no rpc source set")
	}
	wps.Broker.Unsubscribe(rpcSource, data)
	return nil
}

func (ws *WshServer) EventReadHistoryCommand(ctx context.Context, data wshrpc.CommandEventReadHistoryData) ([]*wps.WaveEvent, error) {
	events := wps.Broker.ReadEventHistory(data.Event, data.Scope, data.MaxItems)
	return events, nil
}

func validatePreferredRoutePatch(patch waveobj.MetaMapType) error {
	runtimeValue, runtimePresent := patch[wconfig.ConfigKey_HarnessPreferredRuntime]
	modelValue, modelPresent := patch[wconfig.ConfigKey_HarnessPreferredModel]
	if !runtimePresent && !modelPresent {
		return nil
	}
	// the keys travel together so a runtime change cannot strand the previous runtime's model;
	// an empty model string selects the runtime default
	if runtimePresent != modelPresent {
		return fmt.Errorf("preferred route runtime and model must be patched together")
	}
	// both null removes both keys (setBaseConfigValueLocked deletes a nil value), the one way back to no
	// preference; a lone null, beside a string, falls through to the string check and is refused
	if runtimeValue == nil && modelValue == nil {
		return nil
	}
	runtime, runtimeIsString := runtimeValue.(string)
	model, modelIsString := modelValue.(string)
	if !runtimeIsString || !modelIsString {
		return fmt.Errorf("preferred route values must be strings")
	}
	if _, err := runroute.Resolve(waveobj.RoutePin{Runtime: runtime, Model: model}); err != nil {
		return fmt.Errorf("invalid preferred route: %w", err)
	}
	return nil
}

func (ws *WshServer) SetConfigCommand(ctx context.Context, data wshrpc.MetaSettingsType) error {
	if err := validatePreferredRoutePatch(data.MetaMapType); err != nil {
		return err
	}
	return wconfig.SetBaseConfigValue(data.MetaMapType)
}

func (ws *WshServer) GetFullConfigCommand(ctx context.Context) (wconfig.FullConfigType, error) {
	watcher := wconfig.GetWatcher()
	return watcher.GetFullConfig(), nil
}

func (ws *WshServer) WaveInfoCommand(ctx context.Context) (*wshrpc.WaveInfoData, error) {
	return &wshrpc.WaveInfoData{
		Version:   wavebase.WaveVersion,
		ClientId:  wstore.GetClientId(),
		BuildTime: wavebase.BuildTime,
		ConfigDir: wavebase.GetWaveConfigDir(),
		DataDir:   wavebase.GetWaveDataDir(),
	}, nil
}

func (ws *WshServer) PathCommand(ctx context.Context, data wshrpc.PathCommandData) (string, error) {
	pathType := data.PathType
	openExternal := data.OpenExternal
	var path string
	switch pathType {
	case "config":
		path = wavebase.GetWaveConfigDir()
	case "data":
		path = wavebase.GetWaveDataDir()
	case "log":
		path = filepath.Join(wavebase.GetWaveDataDir(), "waveapp.log")
	}

	if openExternal {
		err := open.Run(path)
		if err != nil {
			return path, fmt.Errorf("error opening path: %w", err)
		}
	}
	return path, nil
}

func (ws *WshServer) GetAllBadgesCommand(ctx context.Context) ([]baseds.BadgeEvent, error) {
	return wcore.GetAllBadges(), nil
}
