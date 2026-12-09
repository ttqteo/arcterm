// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

func TestStudyBeginParse(t *testing.T) {
	data, err := parseStudyBeginInput("blk-1", []byte(`{"kind":"user","session":"sess-1","text":"can you check why the build is fail"}`))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	want := wshrpc.CommandStudyHookBeginData{BlockId: "blk-1", Session: "sess-1", Kind: wshrpc.StudyKind_User, Text: "can you check why the build is fail"}
	if data != want {
		t.Fatalf("parsed = %+v, want %+v", data, want)
	}
	reply, err := parseStudyBeginInput("blk-1", []byte(`{"kind":"reply","session":"s","text":"Heads-up: the rollback is done."}`))
	if err != nil || reply.Kind != wshrpc.StudyKind_Reply {
		t.Fatalf("reply: got (%+v, %v)", reply, err)
	}
}

// the text goes whole: a message with a paste, a newline or a Vietnamese word is not trimmed or folded here, because
// wavesrv's study.Key and Classify read what the person typed
func TestStudyBeginParseKeepsTheTextWhole(t *testing.T) {
	text := "  ok merge vào main đi\n\n<pasted_content id=\"x\">a b c</pasted_content>  "
	raw, err := json.Marshal(map[string]string{"kind": "user", "session": "s", "text": text})
	if err != nil {
		t.Fatal(err)
	}
	data, err := parseStudyBeginInput("b", raw)
	if err != nil {
		t.Fatal(err)
	}
	if data.Text != text {
		t.Fatalf("text = %q, want %q", data.Text, text)
	}
}

func TestStudyBeginParseRefusesWhatCannotBeACall(t *testing.T) {
	cases := []struct {
		name  string
		block string
		raw   string
		want  string
	}{
		{"not JSON", "b", `can you check this`, "JSON"},
		{"empty stdin", "b", ``, "JSON"},
		{"no kind", "b", `{"session":"s","text":"hello there friend"}`, "kind"},
		{"a kind wavesrv decides itself", "b", `{"kind":"reading","session":"s","text":"hello there friend"}`, "kind"},
		{"a mark is not a call", "b", `{"kind":"mark","session":"s","text":"hello there friend"}`, "kind"},
		{"no session", "b", `{"kind":"user","text":"hello there friend"}`, "session"},
		{"no text", "b", `{"kind":"user","session":"s"}`, "text"},
		{"blank text", "b", `{"kind":"user","session":"s","text":"  \n "}`, "text"},
		{"no block", "", `{"kind":"user","session":"s","text":"hello there friend"}`, "block"},
	}
	for _, c := range cases {
		_, err := parseStudyBeginInput(c.block, []byte(c.raw))
		if err == nil {
			t.Errorf("%s: want an error naming %q, got none", c.name, c.want)
			continue
		}
		if !strings.Contains(err.Error(), c.want) {
			t.Errorf("%s: error %q should name %q", c.name, err, c.want)
		}
	}
}

// nothing to do (study off, not eligible, too short, already done) is an empty Key: begin prints nothing and exits 0,
// so the mod reads silence as "skip"
func TestStudyBeginOutput(t *testing.T) {
	if got := studyBeginOutput(nil); got != "" {
		t.Errorf("nil answer: got %q, want nothing", got)
	}
	if got := studyBeginOutput(&wshrpc.CommandStudyHookBeginRtnData{}); got != "" {
		t.Errorf("empty key: got %q, want nothing", got)
	}
	if got := studyBeginOutput(&wshrpc.CommandStudyHookBeginRtnData{System: "s", Prompt: "p"}); got != "" {
		t.Errorf("a call with no key cannot be ended, so it is nothing to do: got %q", got)
	}
	got := studyBeginOutput(&wshrpc.CommandStudyHookBeginRtnData{Key: "k-1", System: "You are a tutor.", Prompt: "Check: \"I goed\"\nthanks"})
	want := `{"key":"k-1","system":"You are a tutor.","prompt":"Check: \"I goed\"\nthanks"}`
	if got != want {
		t.Fatalf("studyBeginOutput =\n%s\nwant\n%s", got, want)
	}
	if strings.Contains(got, "\n") {
		t.Fatalf("one JSON line, got a raw newline in %q", got)
	}
}

func TestStudyEndData(t *testing.T) {
	data, err := buildStudyEndData("call-9", false, strings.NewReader("BETTER: I went.\nFIX: goed => went | quá khứ bất quy tắc | past tense\n"))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if data.Key != "call-9" || data.Failed || !strings.HasPrefix(data.Text, "BETTER: I went.\n") || !strings.HasSuffix(data.Text, "past tense\n") {
		t.Fatalf("data = %+v", data)
	}
}

// --failed means the mod got no answer: stdin is not read (it may never close) and no text is sent
func TestStudyEndDataFailedReadsNoStdin(t *testing.T) {
	data, err := buildStudyEndData("call-9", true, panicReader{})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if want := (wshrpc.CommandStudyHookEndData{Key: "call-9", Failed: true}); data != want {
		t.Fatalf("data = %+v, want %+v", data, want)
	}
}

func TestStudyEndDataRefuses(t *testing.T) {
	if _, err := buildStudyEndData("", false, strings.NewReader("x")); err == nil || !strings.Contains(err.Error(), "--key") {
		t.Errorf("no key: want an error naming --key, got %v", err)
	}
	over := strings.NewReader(strings.Repeat("a", chatSuggestMaxStdinBytes+1))
	if _, err := buildStudyEndData("k", false, over); err == nil || !strings.Contains(err.Error(), "over") {
		t.Errorf("stdin over the cap: want an error, got %v", err)
	}
}

// the block comes from WAVETERM_BLOCKID, as the agent hook reads it; the token's own block id stands in when it is unset
func TestStudyBlockId(t *testing.T) {
	saved := RpcContext.BlockId
	t.Cleanup(func() { RpcContext.BlockId = saved })

	t.Setenv("WAVETERM_BLOCKID", "blk-env")
	RpcContext.BlockId = "blk-token"
	if got := studyBlockId(); got != "blk-env" {
		t.Errorf("env set: got %q, want blk-env", got)
	}
	t.Setenv("WAVETERM_BLOCKID", "")
	if got := studyBlockId(); got != "blk-token" {
		t.Errorf("env unset: got %q, want blk-token", got)
	}
	RpcContext.BlockId = ""
	if got := studyBlockId(); got != "" {
		t.Errorf("neither: got %q, want empty", got)
	}
}

func TestStudyCommandsRegisteredAndHidden(t *testing.T) {
	for _, path := range [][]string{{"study", "begin"}, {"study", "end"}} {
		found, _, err := rootCmd.Find(path)
		if err != nil || found == nil || found.Name() != path[1] {
			t.Fatalf("wsh %s not registered: found=%v err=%v", strings.Join(path, " "), found, err)
		}
		if !found.Hidden {
			t.Errorf("wsh %s should be hidden: it is the mod's, not the person's", strings.Join(path, " "))
		}
	}
	end, _, _ := rootCmd.Find([]string{"study", "end"})
	if end.Flags().Lookup("key") == nil || end.Flags().Lookup("failed") == nil {
		t.Fatal("wsh study end needs --key and --failed")
	}
}

// panicReader fails the test that reads it: --failed must not touch stdin
type panicReader struct{}

func (panicReader) Read([]byte) (int, error) { panic("stdin was read") }
