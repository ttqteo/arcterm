// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package blockcontroller

import (
	"bytes"
	"encoding/json"
	"os"
	"regexp"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/baseds"
)

// A Claude session's effort holds for its process only ("Set effort level to max (this session only)"), so a resume
// came back on the launch's level and the person had to set it again after every wake, restart and update. The level
// the session runs at is read from its transcript and pinned on the resume args as `--effort`.
//
// Two records name it, and the last of them decides. A /effort prints its output into the transcript, and every reply
// carries the level it ran at (Claude Code 2.1.345 on). The replies are what catch a change no command records: on
// 2026-12-12 a worker went to max with a key, between an interrupt and the person's "continue", and its transcript
// holds no /effort. A session an older arcterm resumed on the wrong level reads at that level too, until it is set
// again: the replies say what it ran at, which is no longer what was chosen.

// effortStdoutMark opens the transcript record of a local command's output: a user record whose content is a string
var effortStdoutMark = []byte(`"content":"<local-command-stdout>`)

// replyEffortMark is the level a reply's record carries, `"effort":"max"`. Inside a string (a reply's record quoted in
// a tool's output) its quotes are escaped, so only a record's own field matches.
var replyEffortMark = []byte(`"effort":"`)

// effortStdoutRe is what /effort prints when it applies a level: "Set effort level to max (this session only): …", and
// for the default "Effort set to auto" or "Effort level set to auto …"
var effortStdoutRe = regexp.MustCompile(`^<local-command-stdout>(?:Set effort level to|Effort (?:level )?set to) ([A-Za-z]+)`)

// SessionEffort is the reasoning effort a Claude session runs at, read from its transcript: a level of
// baseds.EffortLevels, or "" for auto (the default) when a /effort auto has no reply after it. ok is false when no
// record names one (a model that takes no effort, a Claude Code older than the replies' field and no /effort), or the
// transcript cannot be read. Read from the end: the record that decides is the last one.
func SessionEffort(transcriptPath string) (level string, ok bool) {
	if transcriptPath == "" {
		return "", false
	}
	data, err := os.ReadFile(transcriptPath)
	if err != nil {
		return "", false
	}
	for len(data) > 0 {
		line := data
		if i := bytes.LastIndexByte(data, '\n'); i >= 0 {
			line, data = data[i+1:], data[:i]
		} else {
			data = nil
		}
		if level, ok := recordEffort(line); ok {
			return level, true
		}
	}
	return "", false
}

// recordEffort is the effort one transcript record names: a reply's own level, or the one a /effort's output applied
// ("" for auto). ok is false for any other record.
func recordEffort(line []byte) (level string, ok bool) {
	command := bytes.Contains(line, effortStdoutMark)
	if !command && !bytes.Contains(line, replyEffortMark) {
		return "", false
	}
	var rec struct {
		Type        string          `json:"type"`
		IsSidechain bool            `json:"isSidechain"`
		Effort      json.RawMessage `json:"effort"`
		Message     struct {
			Content json.RawMessage `json:"content"`
		} `json:"message"`
	}
	// a subagent's reply runs at the effort its Agent call named, not the session's
	if json.Unmarshal(line, &rec) != nil || rec.IsSidechain {
		return "", false
	}
	switch {
	case rec.Type == "assistant":
		// a failed call's stand-in reply carries no level of its own
		var lv string
		if json.Unmarshal(rec.Effort, &lv) != nil {
			return "", false
		}
		if lv = strings.ToLower(lv); baseds.IsEffortLevel(lv) {
			return lv, true
		}
	case rec.Type == "user" && command:
		// a string, not blocks: the same text quoted inside a tool's result or a prompt is no command's output
		var content string
		if json.Unmarshal(rec.Message.Content, &content) != nil {
			return "", false
		}
		m := effortStdoutRe.FindStringSubmatch(content)
		if m == nil {
			return "", false
		}
		switch lv := strings.ToLower(m[1]); {
		case baseds.IsEffortLevel(lv):
			return lv, true
		case lv == "auto":
			return "", true
		}
	}
	return "", false
}

// WithEffortArg is claude's args with `--effort level` in place of any effort they already name (`--effort x`,
// `--effort=x`), last; with level "" the effort is only dropped, so claude starts on its default. Never nil.
func WithEffortArg(args []string, level string) []string {
	kept := make([]string, 0, len(args)+2)
	for i := 0; i < len(args); i++ {
		switch a := args[i]; {
		case a == "--effort":
			if hasFlagValue(args, i) {
				i++ // its value too
			}
		case strings.HasPrefix(a, "--effort="):
		default:
			kept = append(kept, a)
		}
	}
	if level == "" {
		return kept
	}
	return append(kept, "--effort", level)
}

// WithSessionEffort is a Claude session's resume args with the effort it runs at (SessionEffort), and args unchanged
// when its transcript names none: the launch's own --effort, if any, then stands.
func WithSessionEffort(args []string, transcriptPath string) []string {
	if level, ok := SessionEffort(transcriptPath); ok {
		return WithEffortArg(args, level)
	}
	return args
}
