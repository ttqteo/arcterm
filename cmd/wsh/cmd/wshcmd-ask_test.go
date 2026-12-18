// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
	"unicode/utf16"

	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

func TestParseAskQuestionsDirectShape(t *testing.T) {
	raw := []byte(`{"questions":[{"question":"Q1?","header":"H","multiSelect":true,"options":[{"label":"A","description":"da"},{"label":"B"}]}]}`)
	qs, err := parseAskQuestions(raw)
	if err != nil {
		t.Fatal(err)
	}
	if len(qs) != 1 || qs[0].Question != "Q1?" || qs[0].Header != "H" || !qs[0].MultiSelect {
		t.Fatalf("bad question: %#v", qs)
	}
	if len(qs[0].Options) != 2 || qs[0].Options[0].Label != "A" || qs[0].Options[0].Description != "da" {
		t.Fatalf("bad options: %#v", qs[0].Options)
	}
}

func TestParseAskQuestionsHookEnvelope(t *testing.T) {
	raw := []byte(`{"hook_event_name":"PreToolUse","tool_name":"AskUserQuestion","tool_input":{"questions":[{"question":"Q?","options":[{"label":"Yes"}]}]}}`)
	qs, err := parseAskQuestions(raw)
	if err != nil {
		t.Fatal(err)
	}
	if len(qs) != 1 || qs[0].Question != "Q?" || len(qs[0].Options) != 1 || qs[0].Options[0].Label != "Yes" {
		t.Fatalf("envelope not unwrapped: %#v", qs)
	}
}

func TestParseAskQuestionsEmpty(t *testing.T) {
	if _, err := parseAskQuestions([]byte(`{"questions":[]}`)); err == nil {
		t.Fatal("expected error for zero questions")
	}
	if _, err := parseAskQuestions([]byte(`not json`)); err == nil {
		t.Fatal("expected error for invalid json")
	}
}

func TestFormatAskResult(t *testing.T) {
	rtn := wshrpc.AskRtnData{AskId: "a1", Answers: []baseds.AgentAnswerItem{{SelectedIndexes: []int{1}}, {Text: "custom"}}}
	got, err := formatAskResult(rtn)
	if err != nil {
		t.Fatal(err)
	}
	want := `{"answers":[{"selectedindexes":[1]},{"text":"custom"}],"cancelled":false}`
	if string(got) != want {
		t.Fatalf("want %s, got %s", want, got)
	}
	cancelled, _ := formatAskResult(wshrpc.AskRtnData{AskId: "a1", Cancelled: true})
	if string(cancelled) != `{"answers":null,"cancelled":true}` {
		t.Fatalf("cancelled shape: %s", cancelled)
	}
}

func TestParseAskQuestionsKeepsPreview(t *testing.T) {
	raw := []byte(`{"questions":[{"question":"Q?","options":[{"label":"A","preview":"mockup A"},{"label":"B"}]}]}`)
	qs, err := parseAskQuestions(raw)
	if err != nil {
		t.Fatal(err)
	}
	if qs[0].Options[0].Preview != "mockup A" || qs[0].Options[1].Preview != "" {
		t.Fatalf("preview not carried: %#v", qs[0].Options)
	}
}

// setAskSources sets wsh ask's two flag sources for one test and puts them back after it.
func setAskSources(t *testing.T, questionsJson, questionsFile string) {
	t.Helper()
	oldJson, oldFile := askQuestionsJson, askQuestionsFile
	askQuestionsJson, askQuestionsFile = questionsJson, questionsFile
	t.Cleanup(func() { askQuestionsJson, askQuestionsFile = oldJson, oldFile })
}

// untouchedStdin fails the test when read: an ask whose questions come from a flag must not wait on a stdin its caller
// left open (a shell tool can hand a command one), which would hold the ask before it is ever sent.
type untouchedStdin struct{ t *testing.T }

func (r untouchedStdin) Read([]byte) (int, error) {
	r.t.Error("stdin was read though a flag gave the questions")
	return 0, io.EOF
}

const askFileJson = `{"questions":[{"question":"Dùng \"sonic\" cho t-3? It's faster","header":"Parser","options":[{"label":"json","description":"giữ encoding/json"}]}]}`

func writeAskFile(t *testing.T, content []byte) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "questions.json")
	if err := os.WriteFile(path, content, 0o600); err != nil {
		t.Fatal(err)
	}
	return path
}

func TestReadAskQuestionsFromAFile(t *testing.T) {
	setAskSources(t, "", writeAskFile(t, []byte(askFileJson)))
	qs, err := readAskQuestions(untouchedStdin{t})
	if err != nil {
		t.Fatal(err)
	}
	if len(qs) != 1 || qs[0].Question != `Dùng "sonic" cho t-3? It's faster` || qs[0].Options[0].Description != "giữ encoding/json" {
		t.Fatalf("bad questions from the file: %#v", qs)
	}
}

// a codex worker on Windows may write the file through PowerShell 5.1 instead of its edit tool: Set-Content
// -Encoding utf8 leads with a UTF-8 BOM, Out-File and > write UTF-16 LE with a BOM.
func TestReadAskQuestionsFromAFileWindowsPowerShellWrote(t *testing.T) {
	utf16le := []byte{0xFF, 0xFE}
	for _, u := range utf16.Encode([]rune(askFileJson)) {
		utf16le = append(utf16le, byte(u), byte(u>>8))
	}
	for name, content := range map[string][]byte{
		"utf-8 bom": append([]byte{0xEF, 0xBB, 0xBF}, askFileJson...),
		"utf-16le":  utf16le,
	} {
		setAskSources(t, "", writeAskFile(t, content))
		qs, err := readAskQuestions(untouchedStdin{t})
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		if len(qs) != 1 || qs[0].Question != `Dùng "sonic" cho t-3? It's faster` {
			t.Fatalf("%s: bad questions: %#v", name, qs)
		}
	}
}

func TestReadAskQuestionsFromTheJsonFlagLeavesStdinAlone(t *testing.T) {
	setAskSources(t, askFileJson, "")
	if _, err := readAskQuestions(untouchedStdin{t}); err != nil {
		t.Fatal(err)
	}
}

func TestReadAskQuestionsFromStdin(t *testing.T) {
	setAskSources(t, "", "")
	qs, err := readAskQuestions(strings.NewReader(askFileJson))
	if err != nil || len(qs) != 1 {
		t.Fatalf("stdin questions: %v %#v", err, qs)
	}
}

func TestReadAskQuestionsRefusesTwoSources(t *testing.T) {
	setAskSources(t, askFileJson, writeAskFile(t, []byte(askFileJson)))
	if _, err := readAskQuestions(untouchedStdin{t}); err == nil {
		t.Fatal("--questions-json with --questions-file must be refused, not one silently picked")
	}
}

func TestReadAskQuestionsNamesAMissingFile(t *testing.T) {
	missing := filepath.Join(t.TempDir(), "nope.json")
	setAskSources(t, "", missing)
	_, err := readAskQuestions(untouchedStdin{t})
	if err == nil || !strings.Contains(err.Error(), "nope.json") {
		t.Fatalf("want an error naming the file, got %v", err)
	}
}

// a question waits for a person who is away: an hour and a half away (2026-11-29) ran past the old 30 minutes, the card
// went and the dialog alone took a partial answer. An overnight absence must not reach the ceiling.
func TestAskWaitOutlastsAnAwayPerson(t *testing.T) {
	if askWaitCeiling < 24*time.Hour {
		t.Fatalf("wsh ask --wait gives up after %s: a question must outlast a night away", askWaitCeiling)
	}
	if ms := int64(askWaitCeiling / time.Millisecond); ms <= 0 {
		t.Fatalf("the ceiling must stay a positive RPC timeout in ms, got %d (0 means the 5s default)", ms)
	}
}
