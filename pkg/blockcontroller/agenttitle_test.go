// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package blockcontroller

import (
	"context"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

func keptTitle(t *testing.T, blockId string) string {
	t.Helper()
	block, err := wstore.DBMustGet[*waveobj.Block](context.Background(), blockId)
	if err != nil {
		t.Fatal(err)
	}
	return block.Meta.GetString(MetaKey_AgentTitle, "")
}

func TestNoteAgentTitle(t *testing.T) {
	blockId, _ := insertAgentBlock(t, agentMeta("claude", "--resume", "abc"))
	steps := []struct {
		title, want string
	}{
		{"Fix the tree titles", "Fix the tree titles"},
		{"", "Fix the tree titles"},    // a report with no title keeps the last one
		{"   ", "Fix the tree titles"}, // nor does a blank one clear it
		{"  Ship the fix ", "Ship the fix"},
	}
	for _, s := range steps {
		NoteAgentTitle(blockId, s.title)
		if got := keptTitle(t, blockId); got != s.want {
			t.Fatalf("after %q the block keeps %q, want %q", s.title, got, s.want)
		}
	}
}

// a service's block takes the reports of agents its program starts: their titles are not the service's
func TestNoteAgentTitleSkipsService(t *testing.T) {
	blockId, _ := insertAgentBlock(t, withMeta(agentMeta("npm", "run", "dash"), "tool:service", true))
	NoteAgentTitle(blockId, "A nested claude -p")
	if got := keptTitle(t, blockId); got != "" {
		t.Fatalf("a service's block keeps %q, want none", got)
	}
}
