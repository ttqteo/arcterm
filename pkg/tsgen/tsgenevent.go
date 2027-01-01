// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package tsgen

import (
	"bytes"
	"fmt"
	"reflect"
	"strconv"

	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/blockcontroller"
	"github.com/wavetermdev/waveterm/pkg/storage"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
	"github.com/wavetermdev/waveterm/pkg/wps"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

var waveEventRType = reflect.TypeOf(wps.WaveEvent{})

var WaveEventDataTypes = map[string]reflect.Type{
	wps.Event_BlockClose:          reflect.TypeOf(""),
	wps.Event_ControllerStatus:    reflect.TypeOf((*blockcontroller.BlockControllerRuntimeStatus)(nil)),
	wps.Event_WaveObjUpdate:       reflect.TypeOf(waveobj.WaveObjUpdate{}),
	wps.Event_StorageScan:         reflect.TypeOf(storage.StorageReport{}),
	wps.Event_BlockFile:           reflect.TypeOf((*wps.WSFileEventData)(nil)),
	wps.Event_Config:              reflect.TypeOf(wconfig.WatcherUpdate{}),
	wps.Event_Badge:               reflect.TypeOf(baseds.BadgeEvent{}),
	wps.Event_AgentStatus:         reflect.TypeOf(baseds.AgentStatusData{}),
	wps.Event_Notify:              reflect.TypeOf(wshrpc.NotifyCommandData{}),
	wps.Event_OpenFile:            reflect.TypeOf(wshrpc.OpenFileData{}),
	wps.Event_AgentAsk:            reflect.TypeOf(baseds.AgentAskData{}),
	wps.Event_AgentPermission:     reflect.TypeOf(baseds.AgentPermissionData{}),
	wps.Event_JarvisVolunteer:     reflect.TypeOf(baseds.VolunteerData{}),
	wps.Event_Slept:               reflect.TypeOf(baseds.SleptData{}),
	wps.Event_JobQueue:            reflect.TypeOf(wshrpc.JobQueueData{}),
	wps.Event_MemoryPressure:      reflect.TypeOf(wshrpc.MemoryPressureData{}),
	wps.Event_MachineCpu:          reflect.TypeOf(wshrpc.MachineCpuData{}),
	wps.Event_CouncilChanged:      reflect.TypeOf(wshrpc.CouncilChangedData{}),
	wps.DagEventChildDone:         reflect.TypeOf(""), // detail is the task id
	wps.DagEventGateOpen:          reflect.TypeOf(""), // detail is the gate task id
	wps.DagEventBlocked:           reflect.TypeOf(""), // detail is the failure count
	wps.DagEventComplete:          reflect.TypeOf(""), // detail is "all tasks done"
	wps.DagEventTaskSpawned:       reflect.TypeOf(""), // detail is the task id
	wps.DagEventChildAsk:          reflect.TypeOf(""), // detail is JSON {taskid, askid}
	wps.DagEventTaskStalled:       reflect.TypeOf(""), // detail is the task id
	wps.DagEventTaskRetried:       reflect.TypeOf(""), // detail is the task id
	wps.Event_RunEvent:            reflect.TypeOf(wshrpc.RunEventData{}),
	wps.Event_RunQueueChanged:     reflect.TypeOf(wshrpc.RunQueueChangedData{}),
	wps.Event_RunChunksChanged:    nil,
	wps.Event_MemHygieneUpdate:    nil,
	wps.Event_ServicesChanged:     reflect.TypeOf(wshrpc.ServicesData{}),
	wps.Event_VerifyChanged:       reflect.TypeOf(wshrpc.VerifyChangedData{}),
	wps.Event_DumeChanged:         reflect.TypeOf(wshrpc.DumeStatusData{}),
	wps.Event_XmasTreeChanged:     reflect.TypeOf(wshrpc.XmasTreeData{}),
	wps.Event_RemoteStatus:        reflect.TypeOf((*wshrpc.RemoteStatusData)(nil)),
	wps.Event_BoardUpdate:         reflect.TypeOf(wshrpc.BoardUpdateData{}),
	wps.Event_PairUpdate:          reflect.TypeOf(wshrpc.PairUpdateData{}),
	wps.Event_PairJudgeRequest:    reflect.TypeOf(wshrpc.PairJudgeRequestData{}),
	wps.Event_SessionIdeasChanged: nil,
	wps.Event_SideChatUpdate:      reflect.TypeOf(wshrpc.SideChatUpdateData{}),
	wps.Event_StudyChanged:        reflect.TypeOf(wshrpc.StudyChangedData{}),
	wps.Event_PeerAgents:          reflect.TypeOf(wshrpc.PeerAgents{}),
}

func getWaveEventDataTSType(eventName string, tsTypesMap map[reflect.Type]string) string {
	rtype, found := WaveEventDataTypes[eventName]
	if !found {
		return "any"
	}
	if rtype == nil {
		return "null"
	}
	tsType, _ := TypeToTSType(rtype, tsTypesMap)
	if tsType == "" {
		return "any"
	}
	return tsType
}

func GenerateWaveEventTypes(tsTypesMap map[reflect.Type]string) string {
	for _, rtype := range WaveEventDataTypes {
		GenerateTSType(rtype, tsTypesMap)
	}
	// suppress default struct generation, this type is custom generated
	tsTypesMap[waveEventRType] = ""

	var buf bytes.Buffer
	buf.WriteString("// wps.WaveEvent\n")
	buf.WriteString("type WaveEventName =\n")
	for _, eventName := range wps.AllEvents {
		buf.WriteString(fmt.Sprintf("    | %s\n", strconv.Quote(eventName)))
	}
	buf.WriteString(";\n\n")
	buf.WriteString("type WaveEvent = {\n")
	buf.WriteString("    event: WaveEventName;\n")
	buf.WriteString("    scopes?: string[];\n")
	buf.WriteString("    sender?: string;\n")
	buf.WriteString("    persist?: number;\n")
	buf.WriteString("    data?: unknown;\n")
	buf.WriteString("} & (\n")
	for idx, eventName := range wps.AllEvents {
		if idx > 0 {
			buf.WriteString(" | \n")
		}
		buf.WriteString(fmt.Sprintf("    { event: %s; data?: %s; }", strconv.Quote(eventName), getWaveEventDataTSType(eventName, tsTypesMap)))
	}
	buf.WriteString("\n);\n")
	return buf.String()
}
