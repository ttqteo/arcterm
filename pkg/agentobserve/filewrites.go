// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentobserve

import "encoding/json"

// fileWriteTools are Claude Code's tools that write a file the call names.
var fileWriteTools = map[string]bool{"Write": true, "Edit": true, "MultiEdit": true, "NotebookEdit": true}

// WroteFileSince reports whether a Claude transcript records a file-writing tool call (Write, Edit, MultiEdit,
// NotebookEdit) at or after sinceMs (Unix ms), wherever the file is: a task's outputs can live outside its worktree,
// where nothing but the transcript sees them change. Each record is dated by its own timestamp; one without a readable
// timestamp is skipped, and so is an api-request-blob, which repeats tool calls already recorded. lines are the JSONL
// records, oldest first, so the scan runs from the end and stops at the first record older than sinceMs.
func WroteFileSince(lines []string, sinceMs int64) bool {
	for i := len(lines) - 1; i >= 0; i-- {
		var rec struct {
			Type      string `json:"type"`
			Timestamp string `json:"timestamp"`
			Message   struct {
				Content json.RawMessage `json:"content"`
			} `json:"message"`
		}
		if json.Unmarshal([]byte(lines[i]), &rec) != nil || rec.Type == "api-request-blob" {
			continue
		}
		ts := parseRFC3339Ms(rec.Timestamp)
		if ts == 0 {
			continue
		}
		if ts < sinceMs {
			return false
		}
		var blocks []contentBlock
		if json.Unmarshal(rec.Message.Content, &blocks) != nil {
			continue
		}
		for _, b := range blocks {
			if b.Type == "tool_use" && fileWriteTools[b.Name] {
				return true
			}
		}
	}
	return false
}
