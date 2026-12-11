// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Package agentgroup is the Agent rail's By work mode on the server side: one cheap model turn reads the titles and
// activity lines of the agents no initiative or run anchors and names the block each one belongs in. This file holds
// the two pure halves, the prompt and the parser, and Group, the model call between them.
package agentgroup

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/wavetermdev/waveterm/pkg/consult"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// maxFieldRunes bounds a title or an activity line in the prompt, so one verbose session can't swell a batch's call.
const maxFieldRunes = 160

// RunFn is the process-runner seam for Group's one model call. Production uses consult.Run; the tests of this package
// and of the wshserver command replace it, so nothing reaches a model.
var RunFn = consult.Run

// CallTimeout ends a model call that has not answered: the rail never waits on this turn, so a slow model costs the
// batch its labels, not the rail its time. A cold headless claude takes 6–10 s on a busy Windows machine before it
// answers at all, so this leaves room for a batch of sessions. The caller's context bounds it too: the rail's RPC
// passes a timeout above this one (GROUPING_CALL_TIMEOUT_MS), since wavesrv gives a call that names none only 5 s.
// Exported so a test of the blocking path can shorten it to milliseconds.
var CallTimeout = 30 * time.Second

// Group puts the sessions into labelled blocks with one model call and returns session id -> label for the ones the
// model placed. The call goes through consult.HeadlessSpecForTier at the cheap tier, like every background AI feature,
// so the headless:runtime setting picks the engine and the cheap-tier model id picks the model; it carries no tools.
// Nothing here fails the caller: a spec that does not resolve, a runner error, a timeout and a reply with no JSON in
// it all give an empty map, and the sessions stay unplaced. The map is never nil. A failure is logged without the
// batch's titles, which are the person's own words.
func Group(ctx context.Context, sessions []wshrpc.AgentGroupSession, known []string) map[string]string {
	if len(sessions) == 0 {
		return map[string]string{}
	}
	spec, ok := consult.HeadlessSpecForTier(consult.TierCheap)
	if !ok {
		log.Printf("agentgroup: no headless runtime resolves a spec\n")
		return map[string]string{}
	}
	runCtx, cancel := context.WithTimeout(ctx, CallTimeout)
	defer cancel()
	start := time.Now()
	reply, err := RunFn(runCtx, spec, "", BuildPrompt(sessions, known), func(string) {})
	if err != nil {
		// whatever came back with the error is half a reply: it is not read. The time it ran tells a caller's short
		// deadline (5 s, the RPC default) from this package's own.
		log.Printf("agentgroup: the grouping turn failed after %s (%d sessions): %v\n",
			time.Since(start).Round(100*time.Millisecond), len(sessions), err)
		return map[string]string{}
	}
	return ParseLabels(reply, sessions)
}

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
