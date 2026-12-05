// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package blockcontroller

import (
	"context"
	"log"
	"strings"
	"sync"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// MetaKey_AgentTitle holds the last title an agent's status reported (its ai-title, or its first prompt). The status
// lives in this server's memory, so after a restart an agent the boot is bringing back, or one asleep, had no title
// until its resumed session reported again, and its row read its project's name meanwhile. The cockpit reads this
// mark in that gap (frontend agentsleep.ts rosterStatus, sleepingStatus).
const MetaKey_AgentTitle = "agent:title"

// titleNoted is the title last written per block, so a status report whose title has not changed costs a map read,
// not a store read.
var titleNoted = struct {
	sync.Mutex
	m map[string]string
}{m: map[string]string{}}

// NoteAgentTitle keeps the reporting agent's title on its block, when it reported one that changed.
func NoteAgentTitle(blockId, title string) {
	title = strings.TrimSpace(title)
	if blockId == "" || title == "" {
		return
	}
	titleNoted.Lock()
	defer titleNoted.Unlock()
	if titleNoted.m[blockId] == title {
		return
	}
	ctx, cancelFn := context.WithTimeout(context.Background(), DefaultTimeout)
	defer cancelFn()
	block, err := wstore.DBGet[*waveobj.Block](ctx, blockId)
	if err != nil || block == nil {
		return
	}
	// a service's block takes the reports of agents its program starts (pkg/services): their titles are not its own
	if block.Meta.GetBool("tool:service", false) || block.Meta.GetString(MetaKey_AgentTitle, "") == title {
		titleNoted.m[blockId] = title
		return
	}
	oref := waveobj.MakeORef(waveobj.OType_Block, blockId)
	if _, err := wstore.UpdateObjectMeta(ctx, oref, waveobj.MetaMapType{MetaKey_AgentTitle: title}, false); err != nil {
		log.Printf("keeping agent block %s title: %v\n", blockId, err)
		return
	}
	titleNoted.m[blockId] = title
}
