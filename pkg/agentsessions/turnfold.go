// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentsessions

import (
	"encoding/json"
	"slices"
	"strings"
)

// TurnFold is the turn a Claude session is in, folded from its transcript's lines as they are appended: everything said
// in it so far, the tool it is running, and what came before it since the last prompt but one as a page draws it (the
// prompt, and what started each turn with its answer), since a message typed mid-turn starts a turn of its own. The zero value is ready.
type TurnFold struct {
	msgs    []PeekMessage
	start   int // where in msgs the turn under way starts
	running []TurnTool
	// Narrates: the session records what it says between tool calls as thinking blocks (thinkingDisplay "updates")
	Narrates bool
}

// TurnTool is a tool call with no result yet. Arg is what it works on: a command, a path, a pattern, "" when unknown.
type TurnTool struct {
	id   string
	Name string
	Arg  string
}

// the fields that say what a call works on, the first one a call has
var turnToolArgs = []string{"command", "file_path", "notebook_path", "pattern", "url", "query", "description", "skill"}

const (
	turnToolArgMax = 300
	// a long turn keeps its newest messages
	turnMaxMessages = 60
)

// Line folds in one transcript line.
func (f *TurnFold) Line(line string) {
	var rec struct {
		claudeLine
		ThinkingDisplay string `json:"thinkingDisplay"`
	}
	if json.Unmarshal([]byte(line), &rec) != nil || rec.IsSidechain {
		return
	}
	if text := strings.TrimSpace(systemReminderRe.ReplaceAllString(claudeTypedText(rec.claudeLine), "")); text != "" {
		f.endTurn()
		f.msgs = append(f.msgs, PeekMessage{Role: "user", Text: trimTo(text, PageFullText), Ts: parseTs(rec.Timestamp)})
		return
	}
	if claudeOpensTurn(rec.claudeLine) {
		f.endTurn()
		if m, ok := claudeTaskEnd(rec.claudeLine); ok {
			f.msgs = append(f.msgs, m)
		}
		return
	}
	if rec.Type != "assistant" && rec.Type != "user" {
		return
	}
	var blocks []struct {
		Type      string         `json:"type"`
		Text      string         `json:"text"`
		Thinking  string         `json:"thinking"`
		Id        string         `json:"id"`
		Name      string         `json:"name"`
		Input     map[string]any `json:"input"`
		ToolUseId string         `json:"tool_use_id"`
	}
	if json.Unmarshal(rec.Message.Content, &blocks) != nil {
		return
	}
	if rec.ThinkingDisplay != "" {
		f.Narrates = rec.ThinkingDisplay == "updates"
	}
	for _, b := range blocks {
		text := ""
		switch b.Type {
		case "text":
			text = b.Text
		case "thinking":
			if f.Narrates {
				text = b.Thinking
			}
		case "tool_use":
			f.running = append(f.running, TurnTool{id: b.Id, Name: b.Name, Arg: turnToolArg(b.Input)})
		case "tool_result":
			for i, t := range f.running {
				if t.id == b.ToolUseId {
					f.running = append(f.running[:i:i], f.running[i+1:]...)
					break
				}
			}
		}
		if rec.Type == "assistant" && strings.TrimSpace(text) != "" {
			f.msgs = append(f.msgs, PeekMessage{Role: "assistant", Text: trimTo(text, PageFullText), Ts: parseTs(rec.Timestamp)})
		}
	}
	if over := len(f.msgs) - turnMaxMessages; over > 0 {
		f.msgs = f.msgs[over:]
		f.start = max(f.start-over, 0)
	}
}

// endTurn closes the turn under way: it keeps what started it (a prompt, a task's end) and its last message, and what is older than the last prompt goes.
func (f *TurnFold) endTurn() {
	turn := f.msgs[f.start:]
	kept := slices.Clone(f.msgs[:f.start])
	if len(turn) > 0 && turn[0].Role != "assistant" {
		kept = append(kept, turn[0])
	}
	if n := len(turn); n > 0 && turn[n-1].Role == "assistant" {
		kept = append(kept, turn[n-1])
	}
	for i := len(kept) - 1; i > 0; i-- {
		if kept[i].Role == "user" {
			kept = kept[i:]
			break
		}
	}
	f.msgs, f.start, f.running = kept, len(kept), nil
}

// Messages is what was said, oldest first.
func (f *TurnFold) Messages() []PeekMessage {
	return f.msgs
}

// Running is the tool call made last of those with no result yet, nil when none runs.
func (f *TurnFold) Running() *TurnTool {
	if len(f.running) == 0 {
		return nil
	}
	t := f.running[len(f.running)-1]
	return &t
}

func turnToolArg(input map[string]any) string {
	for _, k := range turnToolArgs {
		if s, ok := input[k].(string); ok && strings.TrimSpace(s) != "" {
			return trimTo(s, turnToolArgMax)
		}
	}
	return ""
}
