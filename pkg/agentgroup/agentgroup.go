// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Package agentgroup is the Agent rail's By work mode on the server side: one cheap model turn reads the titles and
// activity lines of the agents no initiative or run anchors and names the block each one belongs in. This file holds
// the two pure halves, the prompt and the parser; the model call itself comes with Group.
package agentgroup

import (
	"encoding/json"
	"fmt"
	"strings"
	"unicode/utf8"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// maxFieldRunes bounds a title or an activity line in the prompt, so one verbose session can't swell a batch's call.
const maxFieldRunes = 160

// oneLine collapses every run of whitespace (a newline included) into one space and cuts the result to maxFieldRunes,
// so a session stays one line in the prompt and one row in the model's reading of it.
func oneLine(s string) string {
	s = strings.Join(strings.Fields(s), " ")
	if utf8.RuneCountInString(s) > maxFieldRunes {
		s = string([]rune(s)[:maxFieldRunes]) + "…"
	}
	return s
}

// BuildPrompt is the one call's prompt: a line per session (id · title · activity), the labels the rail already
// draws, and the rules for the JSON that comes back. The model is asked to reuse a known label when a session fits
// it and to write a new one in the language of the titles it covers.
func BuildPrompt(sessions []wshrpc.AgentGroupSession, known []string) string {
	var b strings.Builder
	b.WriteString("You sort coding-agent sessions into short topic groups for a sidebar. " +
		"Each session below is one line: <id> · <title> · <activity>.\n\n")
	b.WriteString("Rules:\n")
	b.WriteString("- Put sessions about the same piece of work under one label.\n")
	b.WriteString("- When a session fits a label already in use, use that label exactly as written.\n")
	b.WriteString("- Otherwise make a new label of one to three words.\n")
	b.WriteString("- Write a new label in the language of the session titles it covers: Vietnamese titles get a Vietnamese label.\n")
	b.WriteString("- Leave a session out when it fits no group.\n")
	b.WriteString("- Reply with only a JSON object mapping a session id to its label, like {\"<id>\": \"<label>\"}. " +
		"No prose and no code fence.\n\n")

	b.WriteString("Labels already in use:\n")
	wrote := false
	for _, label := range known {
		if label = oneLine(label); label != "" {
			fmt.Fprintf(&b, "- %s\n", label)
			wrote = true
		}
	}
	if !wrote {
		b.WriteString("(none yet)\n")
	}

	b.WriteString("\nSessions:\n")
	for _, s := range sessions {
		title, activity := oneLine(s.Title), oneLine(s.Activity)
		if activity == "" {
			fmt.Fprintf(&b, "%s · %s\n", s.SessionID, title)
			continue
		}
		fmt.Fprintf(&b, "%s · %s · %s\n", s.SessionID, title, activity)
	}
	return b.String()
}

// ParseLabels reads the model's reply as session id -> label. The reply may be bare JSON, fenced JSON or JSON with
// prose around it. A session the batch did not ask about is dropped, and so is a value that is not a non-empty
// string. A reply with no JSON object in it gives an empty map and no error: the sessions stay unplaced and the
// rail does not wait. The map is never nil.
func ParseLabels(reply string, asked []wshrpc.AgentGroupSession) map[string]string {
	out := map[string]string{}
	raw, ok := firstJSONObject(reply)
	if !ok {
		return out
	}
	want := make(map[string]bool, len(asked))
	for _, s := range asked {
		want[s.SessionID] = true
	}
	for id, v := range raw {
		label, isString := v.(string)
		if !isString || !want[id] {
			continue
		}
		if label = oneLine(label); label != "" {
			out[id] = label
		}
	}
	return out
}

// firstJSONObject finds the first JSON object in s. It tries each '{' in turn, so prose or a stray brace ahead of the
// object does not hide it, and a decoder stops at the end of the object, so prose after it does not either.
func firstJSONObject(s string) (map[string]any, bool) {
	for i := 0; i < len(s); i++ {
		if s[i] != '{' {
			continue
		}
		var obj map[string]any
		if err := json.NewDecoder(strings.NewReader(s[i:])).Decode(&obj); err == nil && obj != nil {
			return obj, true
		}
	}
	return nil, false
}
