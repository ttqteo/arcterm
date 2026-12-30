// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentsessions

import (
	"encoding/json"
	"regexp"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/agentmsg"
	"github.com/wavetermdev/waveterm/pkg/pisession"
)

// HumanPrompt is one message submitted at an agent session's prompt, stamped with the transcript's own time.
type HumanPrompt struct {
	Ts   int64
	Text string
}

// claudeAttachment is a claude transcript's attachment record: among others, a prompt queued while the session was busy.
type claudeAttachment struct {
	Type        string          `json:"type"`
	CommandMode string          `json:"commandMode"`
	Origin      *claudeOrigin   `json:"origin"`
	Prompt      json.RawMessage `json:"prompt"`
}

type claudeOrigin struct {
	Kind   string `json:"kind"`
	AsUser bool   `json:"asUser"` // a plugin's: it submitted the prompt as the user's own
}

// sentByPerson reports a user record a person sent: not a subagent's, whose every record is a sidechain and whose
// prompt is the task its parent gave it, and with no origin or a human one (a background task finishing, and Claude
// Code's other own records, stamp their kind), or a plugin's sent as the user: the arc mod submits so what the person
// writes in Chat or on their other machine's page.
func sentByPerson(isSidechain bool, origin *claudeOrigin) bool {
	return !isSidechain && (origin == nil || origin.Kind == "human" || (origin.Kind == "plugin" && origin.AsUser))
}

// HumanPrompts returns the prompts submitted to a claude, pi or agy session, oldest first, the one it was launched
// with included. Claude also writes a user record for tool output and for its own notices (a skill body, a
// slash command, command output, a background task finishing, an interruption, the compaction summary); none
// of those is a prompt. Neither is another agent's message (wsh agents send), which is typed into the session
// like one. Other runtimes, and a file that cannot be read, have none.
func HumanPrompts(path, runtime string) []HumanPrompt {
	switch runtime {
	case "claude":
		return claudeHumanPrompts(transcriptLines(path))
	case "pi":
		file, err := pisession.Read(path)
		if err != nil {
			return nil
		}
		return piHumanPrompts(file)
	case "agy":
		return agyHumanPrompts(parseAgySteps(transcriptLines(path)))
	}
	return nil
}

func claudeHumanPrompts(lines []string) []HumanPrompt {
	var out []HumanPrompt
	for _, line := range lines {
		// most of a transcript is assistant turns; they cannot be prompts, so they are not decoded
		if !strings.Contains(line, `"type":"user"`) && !strings.Contains(line, `"queued_command"`) {
			continue
		}
		var rec claudeLine
		if json.Unmarshal([]byte(line), &rec) != nil {
			continue
		}
		if text := claudeTypedText(rec); text != "" {
			out = append(out, HumanPrompt{Ts: parseTs(rec.Timestamp), Text: text})
		}
	}
	return out
}

// ClaudeStartsTurn reports whether a Claude transcript line is a prompt a person typed, the line a turn starts on:
// what claudeHumanPrompts counts, decoding only the lines that can be one.
func ClaudeStartsTurn(line string) bool {
	if !strings.Contains(line, `"type":"user"`) && !strings.Contains(line, `"queued_command"`) {
		return false
	}
	var rec claudeLine
	return json.Unmarshal([]byte(line), &rec) == nil && claudeTypedText(rec) != ""
}

// claudeOpensTurn reports a user record a turn starts on, whoever sent it: a person's prompt, a background task's end or
// another agent's message. What claude code adds in the middle of a turn (a skill body, a plugin's note, the compaction
// summary) is meta or a summary and names no prompt source.
func claudeOpensTurn(rec claudeLine) bool {
	return rec.Type == "user" && !rec.IsSidechain && !rec.IsCompactSummary &&
		(rec.PromptSource != "" || (rec.Origin != nil && !rec.IsMeta))
}

var (
	taskSummaryRe = regexp.MustCompile(`(?s)<summary>(.*?)</summary>`)
	taskStatusRe  = regexp.MustCompile(`(?s)<status>(.*?)</status>`)
)

// claudeTaskEnd is the message of a record that says a background task ended, as Chat's TASK row reads it
// (parseTaskNotification in transcriptprojection.ts).
func claudeTaskEnd(rec claudeLine) (PeekMessage, bool) {
	text := claudePromptText(rec.Message.Content)
	if !strings.Contains(text, "<task-notification>") {
		return PeekMessage{}, false
	}
	grab := func(re *regexp.Regexp) string {
		if m := re.FindStringSubmatch(text); m != nil {
			return trimTo(strings.TrimSpace(m[1]), peekMaxText)
		}
		return ""
	}
	return PeekMessage{Role: RoleTask, Text: grab(taskSummaryRe), Status: grab(taskStatusRe), Ts: parseTs(rec.Timestamp)}, true
}

// claudeTypedText is the text a person typed that a record carries, "" when it carries none.
func claudeTypedText(rec claudeLine) string {
	var raw json.RawMessage
	var origin *claudeOrigin
	switch {
	case rec.Type == "user" && !rec.IsMeta && !rec.IsCompactSummary:
		raw, origin = rec.Message.Content, rec.Origin
	// a message typed while the session is busy reaches the model mid-turn as this attachment, and never as a user record
	case rec.Type == "attachment" && rec.Attachment.Type == "queued_command" && rec.Attachment.CommandMode == "prompt":
		raw, origin = rec.Attachment.Prompt, rec.Attachment.Origin
	default:
		return ""
	}
	if !sentByPerson(rec.IsSidechain, origin) {
		return ""
	}
	text := claudePromptText(raw)
	if isClaudeNotice(text) {
		return ""
	}
	// an agent's message is checked once unwrapped: a long one is recorded inside the pasted_content tag
	if text = pastedContentRe.ReplaceAllString(text, "$1"); agentmsg.IsAgentMessage(text) {
		return ""
	}
	return text
}

// pastedContentRe is the tag claude code wraps a long typed or pasted message in before recording it. The text
// inside is what was typed, and what a sender of that text (the lead's `dag tell`) matches against. The id is
// hex, not decimal: most real ids carry letters (63b4, be41).
var pastedContentRe = regexp.MustCompile(`(?s)<pasted_content id="[^"]+">\n?(.*?)\n?</pasted_content id="[^"]+">`)

// claudePromptText is a user record's typed text: its string content, or the text blocks of an array holding no
// tool result, which is the harness answering the model rather than anyone typing.
func claudePromptText(raw json.RawMessage) string {
	if s := stringContent(raw); s != "" {
		return s
	}
	var blocks []claudeBlock
	if json.Unmarshal(raw, &blocks) != nil {
		return ""
	}
	var parts []string
	for _, b := range blocks {
		switch b.Type {
		case "tool_result":
			return ""
		case "text":
			if t := strings.TrimSpace(b.Text); t != "" {
				parts = append(parts, t)
			}
		}
	}
	return strings.Join(parts, "\n")
}

// isClaudeNotice reports text claude writes into a user record on its own account, in the shapes
// projectTranscript (frontend/app/view/agents/transcriptprojection.ts) also skips or renders apart.
func isClaudeNotice(text string) bool {
	return strings.HasPrefix(text, caveatOpenTag) ||
		strings.HasPrefix(text, bashInputTag) ||
		strings.HasPrefix(text, bashStdoutTag) ||
		strings.HasPrefix(text, bashStderrTag) ||
		commandNameRe.MatchString(text) ||
		strings.Contains(text, "<local-command-stdout>") ||
		strings.Contains(text, "<task-notification>") ||
		strings.HasPrefix(text, "[Request interrupted by user")
}

func piHumanPrompts(file *pisession.File) []HumanPrompt {
	branch, err := file.ActiveBranch()
	if err != nil {
		return nil
	}
	var out []HumanPrompt
	for _, e := range branch {
		if text := piTypedText(e); text != "" {
			out = append(out, HumanPrompt{Ts: parseTs(e.Timestamp), Text: text})
		}
	}
	return out
}

// piTypedText is the text a person typed that a pi entry carries, "" when it carries none: another agent's
// message (wsh agents send) is typed into the session like one, and is not it.
func piTypedText(e pisession.Entry) string {
	if text := pisession.UserText(e.Message); !agentmsg.IsAgentMessage(text) {
		return text
	}
	return ""
}
