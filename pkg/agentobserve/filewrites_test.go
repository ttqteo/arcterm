// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentobserve

import (
	"testing"
	"time"
)

func toolUseAt(ts time.Time, name string) string {
	return `{"type":"assistant","timestamp":"` + ts.UTC().Format(time.RFC3339Nano) + `","message":{"content":[{"type":"tool_use","id":"toolu_1","name":"` +
		name + `","input":{"file_path":"C:/data/council-bench/work/run.sh"}}]}}`
}

func TestWroteFileSinceSeesAFileWriteAfterTheMark(t *testing.T) {
	mark := time.Date(2026, 10, 22, 22, 37, 0, 0, time.UTC)
	before, after := mark.Add(-time.Minute), mark.Add(time.Minute)
	for _, tc := range []struct {
		name  string
		lines []string
		want  bool
	}{
		{"a Write after the mark", []string{toolUseAt(before, "Bash"), toolUseAt(after, "Write")}, true},
		{"an Edit after the mark", []string{toolUseAt(after, "Edit")}, true},
		{"a MultiEdit at the mark", []string{toolUseAt(mark, "MultiEdit")}, true},
		{"a write before the mark only", []string{toolUseAt(before, "Write"), toolUseAt(after, "Bash")}, false},
		{"reads and commands only", []string{toolUseAt(after, "Read"), toolUseAt(after, "Bash")}, false},
		{"a record with no timestamp", []string{`{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Write"}]}}`}, false},
		{"an api-request-blob copy", []string{`{"type":"api-request-blob","timestamp":"` + after.Format(time.RFC3339) + `","message":{"content":[{"type":"tool_use","name":"Write"}]}}`}, false},
		{"a line that is not JSON", []string{"not json", toolUseAt(after, "Write")}, true},
		{"no lines", nil, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if got := WroteFileSince(tc.lines, mark.UnixMilli()); got != tc.want {
				t.Fatalf("WroteFileSince = %v, want %v", got, tc.want)
			}
		})
	}
}
