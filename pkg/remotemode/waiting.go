// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package remotemode

import (
	"sort"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/agentask"
	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// waitingAskPrefix is how jarvis keys an ask item: "ask:" + the block oref.
const waitingAskPrefix = jarvis.AttentionAsk + ":"

// WaitingList is what GET /api/waiting returns. The handler fills VapidPublic.
type WaitingList struct {
	VapidPublic string            `json:"vapidpublic"`
	Questions   []WaitingQuestion `json:"questions"`
	Shown       []WaitingShown    `json:"shown"`
	// Agents is filled by the handler from Deps.Agents: every live or sleeping roster agent that no run started
	Agents []ListedAgent `json:"agents"`
	// Runs is filled by the handler from Deps.Agents: the runs that have a live worker, always an array
	Runs []ListedRun `json:"runs"`
	// Projects is filled by the handler (BuildList) from Questions and Agents: the agents grouped by project,
	// each row with the question its agent is asking, always an array. Questions and Agents stay as they are.
	Projects []ListProject `json:"projects"`
	// Orphans is filled by the handler (BuildList): the questions no listed agent owns, always an array
	Orphans []WaitingQuestion `json:"orphans"`
	// PC is whether the computer's Lock and volume controls work here, set by the handler from its deps
	PC bool `json:"pc"`
	// Locked is whether the computer's session is locked, set by the handler from Deps.PCLocked; null where
	// the computer cannot tell (no dep, or the read failed)
	Locked *bool `json:"locked"`
	// Build is the wavesrv build serving the page, set by the handler from Deps.Build ("" in a test)
	Build string `json:"build"`
	// Machines is the person's computers the page can ask, set by the handler from Deps.Machines; left out when this is
	// the only one
	Machines *MachineList `json:"machines,omitempty"`
}

// WaitingQuestion is an agent question the phone can answer.
type WaitingQuestion struct {
	Key          string                    `json:"key"`
	ORef         string                    `json:"oref"`
	AskId        string                    `json:"askid"`
	Source       string                    `json:"source"`
	Project      string                    `json:"project"`
	Runtime      string                    `json:"runtime"`
	WaitingSince int64                     `json:"waitingsince"`
	Prose        bool                      `json:"prose"`
	Questions    []baseds.AgentAskQuestion `json:"questions"`
}

// WaitingShown is a waiting item the phone shows but cannot act on.
type WaitingShown struct {
	Key          string `json:"key"`
	Kind         string `json:"kind"`
	Title        string `json:"title"`
	Project      string `json:"project"`
	WaitingSince int64  `json:"waitingsince"`
	Reason       string `json:"reason"`
}

// BuildWaiting joins the attention list with the pending asks. An ask item whose ask is no longer
// pending is dropped: the phone could not answer it. An escalation item whose ask is still pending is that
// ask: Jarvis passed it to the person, but the agent is waiting on the same registry entry, so it is a question
// the phone answers, under the key the ask had before it escalated (so it is not pushed a second time). An
// escalation with no pending ask stays a row the phone only shows. blockInfo gives a block's agent runtime and
// project, the project being the fallback for a standalone agent that has no channel.
func BuildWaiting(items []wshrpc.AttentionItem, asks map[string]agentask.PendingAsk, blockInfo func(oref string) (runtime, project string)) WaitingList {
	list := WaitingList{Questions: []WaitingQuestion{}, Shown: []WaitingShown{}}
	for _, it := range items {
		oref := ""
		switch it.Kind {
		case jarvis.AttentionAsk:
			oref = strings.TrimPrefix(it.Key, waitingAskPrefix)
			if _, ok := asks[oref]; !ok {
				continue
			}
		case jarvis.AttentionEscalation:
			if _, ok := asks[it.AskORef]; ok && it.AskORef != "" {
				oref = it.AskORef
			}
		}
		if oref == "" {
			list.Shown = append(list.Shown, waitingShownFrom(it))
			continue
		}
		p := asks[oref]
		runtime, project := blockInfo(oref)
		if it.ChannelName != "" {
			project = it.ChannelName
		}
		list.Questions = append(list.Questions, WaitingQuestion{
			Key:          waitingAskPrefix + oref,
			ORef:         oref,
			AskId:        p.AskId,
			Source:       it.Source,
			Project:      project,
			Runtime:      runtime,
			WaitingSince: p.Ts,
			Prose:        p.Prose,
			Questions:    p.Questions,
		})
	}
	sort.SliceStable(list.Questions, func(i, j int) bool {
		return list.Questions[i].WaitingSince < list.Questions[j].WaitingSince
	})
	return list
}

func waitingShownFrom(it wshrpc.AttentionItem) WaitingShown {
	reason := it.Reason
	if reason == "" {
		reason = it.Text
	}
	return WaitingShown{
		Key:          it.Key,
		Kind:         it.Kind,
		Title:        it.Source,
		Project:      it.ChannelName,
		WaitingSince: it.WaitingSince,
		Reason:       reason,
	}
}
