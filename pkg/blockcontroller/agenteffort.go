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

// A Claude session's /effort holds for its process only ("Set effort level to max (this session only)"), so a sleep's
// `--resume` came back on the launch's level and the person had to type /effort again after every wake. The level the
// session last set is read from its transcript, where Claude Code records each local command's output, and pinned on
// the resume args as `--effort`.

// effortStdoutMark opens the transcript record of a local command's output: a user record whose content is a string
var effortStdoutMark = []byte(`"content":"<local-command-stdout>`)

// effortStdoutRe is what /effort prints when it applies a level: "Set effort level to max (this session only): …", and
// for the default "Effort set to auto" or "Effort level set to auto …"
var effortStdoutRe = regexp.MustCompile(`^<local-command-stdout>(?:Set effort level to|Effort (?:level )?set to) ([A-Za-z]+)`)

// SessionEffort is the reasoning effort a Claude session's last /effort set, read from its transcript: a level of
// baseds.EffortLevels, or "" for auto (the default). ok is false when the session never set one, or its transcript
// cannot be read. Read whole: the /effort can sit anywhere in the conversation.
func SessionEffort(transcriptPath string) (level string, ok bool) {
	if transcriptPath == "" {
		return "", false
	}
	data, err := os.ReadFile(transcriptPath)
	if err != nil || !bytes.Contains(data, effortStdoutMark) {
		return "", false
	}
	for len(data) > 0 {
		line := data
		if i := bytes.IndexByte(data, '\n'); i >= 0 {
			line, data = data[:i], data[i+1:]
		} else {
			data = nil
		}
		if !bytes.Contains(line, effortStdoutMark) {
			continue
		}
		var rec struct {
			Type    string `json:"type"`
			Message struct {
				Content json.RawMessage `json:"content"`
			} `json:"message"`
		}
		if json.Unmarshal(line, &rec) != nil || rec.Type != "user" {
			continue
		}
		// a string, not blocks: the same text quoted inside a tool's result or a prompt is no command's output
		var content string
		if json.Unmarshal(rec.Message.Content, &content) != nil {
			continue
		}
		m := effortStdoutRe.FindStringSubmatch(content)
		if m == nil {
			continue
		}
		switch lv := strings.ToLower(m[1]); {
		case baseds.IsEffortLevel(lv):
			level, ok = lv, true
		case lv == "auto":
			level, ok = "", true
		}
	}
	return level, ok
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

// WithSessionEffort is a Claude session's resume args with the effort its last /effort set (SessionEffort), and args
// unchanged when it never ran one: the launch's own --effort, if any, then stands.
func WithSessionEffort(args []string, transcriptPath string) []string {
	if level, ok := SessionEffort(transcriptPath); ok {
		return WithEffortArg(args, level)
	}
	return args
}
