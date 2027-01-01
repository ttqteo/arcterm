// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wps

import (
	"github.com/wavetermdev/waveterm/pkg/util/utilfn"
)

// IMPORTANT: When adding a new event constant, you MUST also:
//  1. Add a "// type: <TypeName>" comment (use "none" if no data is sent)
//  2. Add the constant to AllEvents below
//  3. Add an entry to WaveEventDataTypes in pkg/tsgen/tsgenevent.go
//     - Use reflect.TypeOf(YourType{}) for value types
//     - Use reflect.TypeOf((*YourType)(nil)) for pointer types
//     - Use nil if no data is sent for the event
const (
	Event_BlockClose       = "blockclose"       // type: string
	Event_ControllerStatus = "controllerstatus" // type: *blockcontroller.BlockControllerRuntimeStatus
	Event_WaveObjUpdate    = "waveobj:update"   // type: waveobj.WaveObjUpdate
	Event_BlockFile        = "blockfile"        // type: *WSFileEventData
	Event_Config           = "config"           // type: wconfig.WatcherUpdate
	Event_Badge            = "badge"            // type: baseds.BadgeEvent
	Event_AgentStatus      = "agent:status"     // type: baseds.AgentStatusData
	Event_Notify           = "notify"           // type: wshrpc.NotifyCommandData
	Event_OpenFile         = "openfile"         // type: wshrpc.OpenFileData
	Event_AgentAsk         = "agent:ask"        // type: baseds.AgentAskData
	Event_AgentPermission  = "agent:permission" // type: baseds.AgentPermissionData
	Event_JarvisVolunteer  = "jarvis:volunteer" // type: baseds.VolunteerData
	Event_Slept            = "system:slept"     // type: baseds.SleptData
	Event_StorageScan      = "storage:scan"     // type: storage.StorageReport
	Event_JobQueue         = "jobqueue"         // type: wshrpc.JobQueueData
	Event_MemoryPressure   = "memorypressure"   // type: wshrpc.MemoryPressureData
	Event_MachineCpu       = "machinecpu"       // type: wshrpc.MachineCpuData
	Event_CouncilChanged   = "council:changed"  // type: wshrpc.CouncilChangedData
	// orchestration engine events (pkg/orchestrate publishes these; the cockpit rail mirrors them)
	DagEventChildDone   = "dag:child-done"   // type: string (task id)
	DagEventGateOpen    = "dag:gate-open"    // type: string (gate task id)
	DagEventBlocked     = "dag:dag-blocked"  // type: string (failure count)
	DagEventComplete    = "dag:dag-complete" // type: string ("all tasks done")
	DagEventTaskSpawned = "dag:task-spawned" // type: string (task id)
	DagEventChildAsk    = "dag:child-ask"    // type: string (JSON {taskid, askid})
	DagEventTaskStalled = "dag:task-stalled" // type: string (task id)
	DagEventTaskRetried = "dag:task-retried" // type: string (task id)
	Event_RunEvent      = "run:event"        // type: wshrpc.RunEventData
	// the run queue (pkg/runqueue): the whole list, after every change the server makes to it
	Event_RunQueueChanged = "runqueue:changed" // type: wshrpc.RunQueueChangedData
	// initiative chunks held by runs: a run took or let go of chunks; it carries no data, the reader re-reads its view
	Event_RunChunksChanged = "runchunks:changed" // type: none (a run took or let go of initiative chunks)

	Event_MemHygieneUpdate = "memhygiene:update" // type: none (the setup memory tab re-lists on it)

	// held services (pkg/services): the whole list, after every change to a service's state
	Event_ServicesChanged = "services:changed" // type: wshrpc.ServicesData

	// Verify (pkg/verifyruns): the block whose scenario results or skips changed
	Event_VerifyChanged = "verify:changed" // type: wshrpc.VerifyChangedData

	// DUM-E (pkg/dume): its status, after every tick that changes it
	Event_DumeChanged = "dume:changed" // type: wshrpc.DumeStatusData

	// the Christmas tree's season ledger (pkg/xmastree): the whole data, after a task joins it
	Event_XmasTreeChanged = "xmastree:changed" // type: wshrpc.XmasTreeData

	// remote mode (pkg/remotemode): its status, after every change
	Event_RemoteStatus = "remote:status" // type: *wshrpc.RemoteStatusData

	// boards (pkg/boardstore): a board's list or talk changed, or a drawer answer is waiting in its inbox
	Event_BoardUpdate = "board:update" // type: wshrpc.BoardUpdateData

	// pairs (pkg/agentpair): a pair changed (a message, a stop, a judge added, a hold), after every change
	Event_PairUpdate = "pair:update" // type: wshrpc.PairUpdateData
	// pairs: an agent's request for a judge reached its turn end (open the judge), or expired
	Event_PairJudgeRequest = "pair:judgerequest" // type: wshrpc.PairJudgeRequestData

	// session ideas (pkg/sessionideas): the store was written; it carries no data, the reader re-reads with SessionIdeasGet
	Event_SessionIdeasChanged = "sessionideas:changed" // type: none

	// the side chat on Chat's right rail (pkg/sidechat): one question's state change or stream step, with the whole answer so far
	Event_SideChatUpdate = "sidechat:update" // type: wshrpc.SideChatUpdateData

	// English study mode (pkg/study): a part of the study facts changed (state, notes of a session, words, today, overview);
	// the reader re-reads that part with its StudyCommands command
	Event_StudyChanged = "study:changed" // type: wshrpc.StudyChangedData

	// another machine's agents (pkg/peer live.go): the machine's whole list, after each change it sent, or why it went quiet
	Event_PeerAgents = "peer:agents" // type: wshrpc.PeerAgents
)

var AllEvents []string = []string{
	Event_BlockClose,
	Event_ControllerStatus,
	Event_WaveObjUpdate,
	Event_BlockFile,
	Event_Config,
	Event_Badge,
	Event_AgentStatus,
	Event_Notify,
	Event_OpenFile,
	Event_AgentAsk,
	Event_AgentPermission,
	Event_JarvisVolunteer,
	Event_Slept,
	Event_JobQueue,
	Event_MemoryPressure,
	Event_MachineCpu,
	Event_CouncilChanged,
	Event_StorageScan,
	DagEventChildDone,
	DagEventGateOpen,
	DagEventBlocked,
	DagEventComplete,
	DagEventTaskSpawned,
	DagEventChildAsk,
	DagEventTaskStalled,
	DagEventTaskRetried,
	Event_RunEvent,
	Event_RunQueueChanged,
	Event_RunChunksChanged,
	Event_MemHygieneUpdate,
	Event_ServicesChanged,
	Event_VerifyChanged,
	Event_DumeChanged,
	Event_XmasTreeChanged,
	Event_RemoteStatus,
	Event_BoardUpdate,
	Event_PairUpdate,
	Event_PairJudgeRequest,
	Event_SessionIdeasChanged,
	Event_SideChatUpdate,
	Event_StudyChanged,
	Event_PeerAgents,
}

type WaveEvent struct {
	Event   string   `json:"event"`
	Scopes  []string `json:"scopes,omitempty"`
	Sender  string   `json:"sender,omitempty"`
	Persist int      `json:"persist,omitempty"`
	Data    any      `json:"data,omitempty"`
}

func (e WaveEvent) HasScope(scope string) bool {
	return utilfn.ContainsStr(e.Scopes, scope)
}

type SubscriptionRequest struct {
	Event     string   `json:"event"`
	Scopes    []string `json:"scopes,omitempty"`
	AllScopes bool     `json:"allscopes,omitempty"`
}

const (
	FileOp_Create     = "create"
	FileOp_Delete     = "delete"
	FileOp_Append     = "append"
	FileOp_Truncate   = "truncate"
	FileOp_Invalidate = "invalidate"
)

type WSFileEventData struct {
	ZoneId   string `json:"zoneid"`
	FileName string `json:"filename"`
	FileOp   string `json:"fileop"`
	Data64   string `json:"data64"`
}
