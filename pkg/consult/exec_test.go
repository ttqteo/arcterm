// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The exec half of pkg/consult: runPipe's drain contract (keep draining after Complete, append only
// non-empty text, surface the first parse error) and Pi's JSONL parse/argv contract. The fake Pi CLI
// is the test binary itself re-executed with WAVE_FAKE_PI_HELPER set, so no fixture binary has to be
// compiled (see TestMain).

package consult

import (
	"context"
	"errors"
	"fmt"
	"os"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"
)

const fakePiHelperEnv = "WAVE_FAKE_PI_HELPER"

func TestMain(m *testing.M) {
	if os.Getenv(fakePiHelperEnv) != "" {
		runFakePiHelper(os.Args[1:])
		os.Exit(0)
	}
	os.Exit(m.Run())
}

// runFakePiHelper emits the JSONL script selected by the first positional argument. The prompt
// positional arg is ignored; the script is deterministic so runPipe tests assert exact output.
func runFakePiHelper(args []string) {
	if len(args) == 0 {
		return
	}
	switch args[0] {
	case "drain":
		// text deltas, then a settlement event, then more text: proves runPipe keeps draining after Complete.
		fmt.Println(`{"type":"message_end","message":{"role":"assistant","content":[{"type":"text","text":"hello "},{"type":"text","text":"world"}],"stopReason":"stop"}}`)
		fmt.Println(`{"type":"agent_settled"}`)
		fmt.Println(`{"type":"message_end","message":{"role":"assistant","content":[{"type":"text","text":"tail"}],"stopReason":"stop"}}`)
	case "error":
		fmt.Println(`{"type":"message_end","message":{"role":"assistant","stopReason":"error","errorMessage":"provider failed"}}`)
		fmt.Println(`{"type":"agent_settled"}`)
	case "blank":
		fmt.Println(`{"type":"other_event"}`)
		fmt.Println()
	case "claude-fallback":
		// a turn the safeguards stopped part-way, then the fallback model's whole reply, which the result repeats
		fmt.Println(`{"type":"assistant","message":{"content":[{"type":"text","text":"{\"answers\": [{\"text\": \"cut"}]}}`)
		fmt.Println(`{"type":"system","subtype":"model_refusal_fallback"}`)
		fmt.Println(`{"type":"assistant","message":{"content":[{"type":"text","text":"{\"answers\": []}"}]}}`)
		fmt.Println(`{"type":"result","subtype":"success","result":"{\"answers\": []}"}`)
	case "claude":
		// a claude stream-json session: a tool call, the reply, then the result with usage
		fmt.Println(`{"type":"system","subtype":"init"}`)
		fmt.Println(`{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Grep","input":{"pattern":"IdleSleep","path":"pkg/services"}}]}}`)
		fmt.Println(`{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Read","input":{"file_path":"pkg/services/idle.go"}}]}}`)
		fmt.Println(`{"type":"assistant","message":{"content":[{"type":"text","text":"found "},{"type":"text","text":"it"}]}}`)
		fmt.Println(`{"type":"result","subtype":"success","result":"found it","usage":{"input_tokens":10,"cache_read_input_tokens":900,"cache_creation_input_tokens":40,"output_tokens":50}}`)
	case "claude-stream":
		// claude with --include-partial-messages: a thinking delta, the reply as text deltas, then the assistant event
		// that repeats those words, then the result
		fmt.Println(`{"type":"system","subtype":"init"}`)
		fmt.Println(`{"type":"stream_event","event":{"type":"message_start","message":{"role":"assistant","content":[]}}}`)
		fmt.Println(`{"type":"stream_event","event":{"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"hm"}}}`)
		fmt.Println(`{"type":"stream_event","event":{"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"found "}}}`)
		fmt.Println(`{"type":"stream_event","event":{"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"it"}}}`)
		fmt.Println(`{"type":"assistant","message":{"content":[{"type":"text","text":"found it"}]}}`)
		fmt.Println(`{"type":"result","subtype":"success","result":"found it","usage":{"input_tokens":10,"cache_read_input_tokens":900,"cache_creation_input_tokens":40,"output_tokens":50}}`)
	case "env":
		// the two variables the env tests set, one per line
		fmt.Println("key=" + os.Getenv("CONSULT_TEST_KEY"))
		fmt.Println("only=" + os.Getenv("CONSULT_TEST_ONLY"))
	case "two-errors":
		fmt.Println(`{"type":"message_end","message":{"role":"assistant","stopReason":"error","errorMessage":"first failure"}}`)
		fmt.Println(`{"type":"message_end","message":{"role":"assistant","stopReason":"error","errorMessage":"second failure"}}`)
	}
}

// fakePiSpec returns a spec that runs the test binary as a fake Pi CLI emitting the given script.
func fakePiSpec(script string) RuntimeSpec {
	exe, err := os.Executable()
	if err != nil {
		panic(err)
	}
	return RuntimeSpec{Bin: exe, BaseArgs: []string{script}, PromptViaStdin: false, ParseLine: piParseLine}
}

func TestSpecFor_pi(t *testing.T) {
	spec, ok := SpecFor("pi")
	if !ok {
		t.Fatal("expected pi to resolve")
	}
	if spec.Bin != "pi" {
		t.Errorf("bin = %q, want pi", spec.Bin)
	}
	want := []string{"--mode", "json", "--no-session", "--no-extensions"}
	if !reflect.DeepEqual(spec.BaseArgs, want) {
		t.Errorf("BaseArgs = %v, want %v", spec.BaseArgs, want)
	}
	if spec.PromptViaStdin {
		t.Error("pi must pass the prompt positionally")
	}
	if spec.ParseLine == nil {
		t.Fatal("pi must have a ParseLine")
	}
}

func TestPiParseLine(t *testing.T) {
	spec, _ := SpecFor("pi")
	event := spec.ParseLine([]byte(`{"type":"message_end","message":{"role":"assistant","content":[{"type":"text","text":"hello "},{"type":"text","text":"world"}],"stopReason":"stop"}}`))
	if event.Text != "hello world" || event.Err != nil {
		t.Fatalf("event = %+v, want text 'hello world', no err", event)
	}
	event = spec.ParseLine([]byte(`{"type":"message_end","message":{"role":"assistant","stopReason":"error","errorMessage":"provider failed"}}`))
	if event.Err == nil || !strings.Contains(event.Err.Error(), "provider failed") {
		t.Fatalf("event = %+v, want err containing 'provider failed'", event)
	}
	event = spec.ParseLine([]byte(`{"type":"agent_settled"}`))
	if !event.Complete {
		t.Fatalf("event = %+v, want Complete", event)
	}
}

func TestRunClaudeSpec_reportsToolsReplyAndUsage(t *testing.T) {
	os.Setenv(fakePiHelperEnv, "1")
	t.Cleanup(func() { os.Unsetenv(fakePiHelperEnv) })
	spec := fakePiSpec("claude")
	spec.ParseLine = claudeParseLine
	var tools []string
	full, usage, err := runClaudeSpec(context.Background(), spec, "", "prompt", "sonnet", func(d string) { tools = append(tools, d) }, nil)
	if err != nil {
		t.Fatalf("runClaudeSpec error: %v", err)
	}
	if full != "found it" {
		t.Errorf("reply = %q, want %q", full, "found it")
	}
	if want := []string{`Grep "IdleSleep" in pkg/services`, "Read idle.go"}; !reflect.DeepEqual(tools, want) {
		t.Errorf("tools = %v, want %v", tools, want)
	}
	if want := (Usage{Model: "sonnet", TotalTokens: 1000}); usage != want {
		t.Errorf("usage = %+v, want %+v", usage, want)
	}
	// a nil onTool is allowed
	if _, _, err := runClaudeSpec(context.Background(), spec, "", "prompt", "", nil, nil); err != nil {
		t.Fatalf("runClaudeSpec with no onTool: %v", err)
	}
}

func TestRunClaudeSpec_replyIsTheFinalTurn(t *testing.T) {
	os.Setenv(fakePiHelperEnv, "1")
	t.Cleanup(func() { os.Unsetenv(fakePiHelperEnv) })
	spec := fakePiSpec("claude-fallback")
	spec.ParseLine = claudeParseLine
	full, _, err := runClaudeSpec(context.Background(), spec, "", "prompt", "opus", nil, nil)
	if err != nil {
		t.Fatalf("runClaudeSpec error: %v", err)
	}
	if want := `{"answers": []}`; full != want {
		t.Errorf("reply = %q, want only the fallback's %q", full, want)
	}
}

// The reply's words reach OnText as they arrive, once per text delta (a thinking delta is not reply text), and the
// answer RunClaude hands back is still the result event's text, once: the assistant event after the deltas repeats
// the same words and must not be added to them.
func TestCallOptsEnvOnTextStreamsDeltasAndKeepsTheReplyOnce(t *testing.T) {
	os.Setenv(fakePiHelperEnv, "1")
	t.Cleanup(func() { os.Unsetenv(fakePiHelperEnv) })
	spec := fakePiSpec("claude-stream")
	spec.ParseLine = claudeParseLine
	var got []string
	full, usage, err := runClaudeSpec(context.Background(), spec, "", "prompt", "sonnet", nil, func(d string) { got = append(got, d) })
	if err != nil {
		t.Fatalf("runClaudeSpec error: %v", err)
	}
	if want := []string{"found ", "it"}; !reflect.DeepEqual(got, want) {
		t.Errorf("OnText got %q, want %q", got, want)
	}
	if full != "found it" {
		t.Errorf("reply = %q, want %q once", full, "found it")
	}
	if want := (Usage{Model: "sonnet", TotalTokens: 1000}); usage != want {
		t.Errorf("usage = %+v, want %+v", usage, want)
	}
	// without an OnText the same stream still runs, and Run's own accumulation (no result override) is not doubled
	if _, _, err := runClaudeSpec(context.Background(), spec, "", "prompt", "", nil, nil); err != nil {
		t.Fatalf("runClaudeSpec with no onText: %v", err)
	}
	raw, err := Run(context.Background(), spec, "", "prompt", func(string) {})
	if err != nil {
		t.Fatalf("Run error: %v", err)
	}
	if raw != "found it" {
		t.Errorf("Run reply = %q, want %q: a delta must not be counted as reply text", raw, "found it")
	}
}

// startCmd builds a call's command from the spec; the helper runs it as the fake CLI and reads back the two test
// variables it saw.
func runEnvHelper(t *testing.T, spec RuntimeSpec) (key, only string) {
	t.Helper()
	os.Setenv(fakePiHelperEnv, "1")
	t.Cleanup(func() { os.Unsetenv(fakePiHelperEnv) })
	exe, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	spec.Bin, spec.BaseArgs, spec.ParseLine, spec.PromptViaStdin = exe, []string{"env"}, nil, false
	out, err := Run(context.Background(), spec, "", "prompt", func(string) {})
	if err != nil {
		t.Fatalf("Run error: %v", err)
	}
	for _, line := range strings.Split(out, "\n") {
		line = strings.TrimSpace(line)
		switch {
		case strings.HasPrefix(line, "key="):
			key = strings.TrimPrefix(line, "key=")
		case strings.HasPrefix(line, "only="):
			only = strings.TrimPrefix(line, "only=")
		}
	}
	return key, only
}

// A call's own Env reaches the command it spawns, next to the claude spec's own (the short prompt cache) and
// without writing through the shared spec.
func TestCallOptsEnvReachesTheSpawnedCommand(t *testing.T) {
	spec, err := claudeCallSpec(CallOpts{Env: []string{"CONSULT_TEST_KEY=from-call", "CONSULT_TEST_ONLY=also"}})
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{PromptCacheTTLEnv + "=" + ShortSessionCacheTTL, "CONSULT_TEST_KEY=from-call", "CONSULT_TEST_ONLY=also"} {
		if !slices.Contains(spec.Env, want) {
			t.Errorf("spec.Env lacks %q: %v", want, spec.Env)
		}
	}
	key, only := runEnvHelper(t, spec)
	if key != "from-call" || only != "also" {
		t.Errorf("the spawned command saw key=%q only=%q, want from-call / also", key, only)
	}
	// the shared claude spec keeps only its own env
	if base, _ := SpecFor("claude"); slices.Contains(base.Env, "CONSULT_TEST_KEY=from-call") {
		t.Errorf("CallOpts.Env was written into the shared claude spec: %v", base.Env)
	}
	// no Env, no change
	plain, err := claudeCallSpec(CallOpts{})
	if err != nil {
		t.Fatal(err)
	}
	if base, _ := SpecFor("claude"); !slices.Equal(plain.Env, base.Env) {
		t.Errorf("a call with no Env got %v, want the spec's %v", plain.Env, base.Env)
	}
}

// The account of the project holding the call's cwd (ExtraEnvFor) is the ambient one; a call that names its own
// environment wins over it for a key both set, and the ambient entry stays for a key the call leaves alone.
func TestExtraEnvForLosesToTheSpecEnv(t *testing.T) {
	orig := ExtraEnvFor
	t.Cleanup(func() { ExtraEnvFor = orig })
	ExtraEnvFor = func(bin, cwd string) []string {
		return []string{"CONSULT_TEST_KEY=from-project", "CONSULT_TEST_ONLY=from-project"}
	}
	spec, err := claudeCallSpec(CallOpts{Env: []string{"CONSULT_TEST_KEY=from-call"}})
	if err != nil {
		t.Fatal(err)
	}
	key, only := runEnvHelper(t, spec)
	if key != "from-call" {
		t.Errorf("key = %q, want the call's own value to win over the project's", key)
	}
	if only != "from-project" {
		t.Errorf("only = %q, want the project's value for a key the call does not set", only)
	}
	// a call with no Env of its own takes the project's, as before
	plain, err := claudeCallSpec(CallOpts{})
	if err != nil {
		t.Fatal(err)
	}
	if key, _ := runEnvHelper(t, plain); key != "from-project" {
		t.Errorf("a call with no Env got key = %q, want the project's", key)
	}
}

func TestRunPipe_drainsAfterComplete(t *testing.T) {
	os.Setenv(fakePiHelperEnv, "1")
	t.Cleanup(func() { os.Unsetenv(fakePiHelperEnv) })
	spec := fakePiSpec("drain")
	var chunks []string
	full, err := Run(context.Background(), spec, "", "prompt", func(c string) { chunks = append(chunks, c) })
	if err != nil {
		t.Fatalf("Run error: %v", err)
	}
	if full != "hello worldtail" {
		t.Errorf("full = %q, want %q", full, "hello worldtail")
	}
	want := []string{"hello world", "tail"}
	if !reflect.DeepEqual(chunks, want) {
		t.Errorf("chunks = %v, want %v", chunks, want)
	}
}

func TestRunPipe_returnsParseErrorWithBinContext(t *testing.T) {
	os.Setenv(fakePiHelperEnv, "1")
	t.Cleanup(func() { os.Unsetenv(fakePiHelperEnv) })
	spec := fakePiSpec("error")
	full, err := Run(context.Background(), spec, "", "prompt", func(string) {})
	if err == nil {
		t.Fatal("expected a parse error")
	}
	if !strings.Contains(err.Error(), "provider failed") {
		t.Errorf("err = %v, want 'provider failed'", err)
	}
	if !strings.Contains(err.Error(), spec.Bin) {
		t.Errorf("err = %v, want bin context %q", err, spec.Bin)
	}
	if full != "" {
		t.Errorf("full = %q, want empty (error events carry no reply text)", full)
	}
}

func TestRunPipe_nonReplyEventsProduceEmptyReply(t *testing.T) {
	os.Setenv(fakePiHelperEnv, "1")
	t.Cleanup(func() { os.Unsetenv(fakePiHelperEnv) })
	spec := fakePiSpec("blank")
	full, err := Run(context.Background(), spec, "", "prompt", func(string) {})
	if err != nil {
		t.Fatalf("Run error: %v", err)
	}
	if full != "" {
		t.Errorf("full = %q, want empty", full)
	}
}

func TestRunPipe_keepsTheFirstParseError(t *testing.T) {
	os.Setenv(fakePiHelperEnv, "1")
	t.Cleanup(func() { os.Unsetenv(fakePiHelperEnv) })
	spec := fakePiSpec("two-errors")
	_, err := Run(context.Background(), spec, "", "prompt", func(string) {})
	want := spec.Bin + ": Pi assistant error: first failure"
	if err == nil || err.Error() != want {
		t.Fatalf("err = %v, want %q", err, want)
	}
}

// without a ParseLine stdout is emitted verbatim, chunk by chunk, and never as an empty chunk
func TestRunPipe_rawStdoutEmitsNoEmptyChunk(t *testing.T) {
	os.Setenv(fakePiHelperEnv, "1")
	t.Cleanup(func() { os.Unsetenv(fakePiHelperEnv) })
	spec := fakePiSpec("blank")
	spec.ParseLine = nil
	var chunks []string
	full, err := Run(context.Background(), spec, "", "prompt", func(c string) { chunks = append(chunks, c) })
	if err != nil {
		t.Fatalf("Run error: %v", err)
	}
	if want := "{\"type\":\"other_event\"}\n\n"; full != want {
		t.Fatalf("full = %q, want %q", full, want)
	}
	if strings.Join(chunks, "") != full {
		t.Fatalf("chunks %q do not make up the reply %q", chunks, full)
	}
	for i, c := range chunks {
		if c == "" {
			t.Fatalf("chunk %d of %q is empty", i, chunks)
		}
	}
}

// the stderr capture file is the run's own: it is closed and removed when the run returns
func TestRunPipe_removesTheStderrCapture(t *testing.T) {
	os.Setenv(fakePiHelperEnv, "1")
	t.Cleanup(func() { os.Unsetenv(fakePiHelperEnv) })
	tmp := t.TempDir()
	for _, k := range []string{"TMP", "TEMP", "TMPDIR"} {
		t.Setenv(k, tmp)
	}
	if _, err := Run(context.Background(), fakePiSpec("drain"), "", "prompt", func(string) {}); err != nil {
		t.Fatalf("Run error: %v", err)
	}
	entries, err := os.ReadDir(tmp)
	if err != nil {
		t.Fatal(err)
	}
	var left []string
	for _, e := range entries {
		left = append(left, e.Name())
	}
	if left != nil {
		t.Fatalf("temp dir holds %v after the run, want nothing", left)
	}
}

// a consult call is a few back-to-back turns, so its claude takes the 5-minute prompt cache
func TestStartCmdPassesTheRuntimeEnv(t *testing.T) {
	spec := runtimeSpecs["claude"]
	spec.Bin = "go" // any binary on PATH: startCmd only builds the command
	cmd, stderr, err := startCmd(context.Background(), spec, "", "hi")
	if err != nil {
		t.Fatal(err)
	}
	if stderr != nil {
		defer os.Remove(stderr.Name())
		defer stderr.Close()
	}
	want := PromptCacheTTLEnv + "=" + ShortSessionCacheTTL
	if !slices.Contains(cmd.Env, want) || len(cmd.Env) <= 1 {
		t.Fatalf("cmd.Env lacks %q on top of the inherited environment: %v", want, cmd.Env)
	}
}

// Windows refuses to remove a file another process still has open, as a descendant of the CLI holding the
// inherited stderr handle does; the capture is removed once that handle closes, not left behind.
// Ported from the fork's 9e0fc711a.
func TestReleaseStderrCapture_removesOnceTheHolderLetsGo(t *testing.T) {
	origEvery := stderrReleaseEvery
	stderrReleaseEvery = 10 * time.Millisecond
	t.Cleanup(func() { stderrReleaseEvery = origEvery })
	f, err := os.CreateTemp(t.TempDir(), "wave-consult-stderr-*")
	if err != nil {
		t.Fatal(err)
	}
	holder, err := os.Open(f.Name())
	if err != nil {
		t.Fatal(err)
	}
	releaseStderrCapture(f)
	holder.Close()
	deadline := time.Now().Add(5 * time.Second)
	for {
		if _, err := os.Stat(f.Name()); errors.Is(err, os.ErrNotExist) {
			return
		}
		if time.Now().After(deadline) {
			t.Fatalf("%s is still there after its last holder closed", f.Name())
		}
		time.Sleep(10 * time.Millisecond)
	}
}
