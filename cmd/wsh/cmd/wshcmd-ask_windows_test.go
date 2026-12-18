// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"encoding/json"
	"flag"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
)

// askHelperOutEnv names the file the helper process writes what wsh ask read to: a file, not stdout, since PowerShell
// 5.1 re-encodes a native command's output through the console code page.
const askHelperOutEnv = "WSH_ASK_HELPER_OUT"

type askHelperResult struct {
	Argv      []string                  `json:"argv"`
	Questions []baseds.AgentAskQuestion `json:"questions"`
	Error     string                    `json:"error,omitempty"`
}

// TestAskHelperProcess is not a test: TestCodexAskWorksThroughWindowsPowerShell runs this binary in wsh's place, so
// wsh ask's own flags and reader see the argv PowerShell built.
func TestAskHelperProcess(t *testing.T) {
	out := os.Getenv(askHelperOutEnv)
	if out == "" {
		t.Skip("helper process for TestCodexAskWorksThroughWindowsPowerShell")
	}
	res := askHelperResult{Argv: flag.Args()}
	var err error
	if len(res.Argv) == 0 || res.Argv[0] != "ask" {
		res.Error = "helper wants wsh ask's argv"
	} else if err = askCmd.ParseFlags(res.Argv[1:]); err == nil {
		res.Questions, err = readAskQuestions(os.Stdin)
	}
	if err != nil {
		res.Error = err.Error()
	}
	b, _ := json.Marshal(res)
	if werr := os.WriteFile(out, b, 0o600); werr != nil {
		os.Stderr.WriteString(werr.Error())
		os.Exit(2)
	}
	os.Exit(0)
}

// codex runs a worker's shell command as [powershell.exe, -NoProfile, -Command, <command>] when PowerShell 7 is not
// installed (codex 0.162 looks for C:\Program Files\PowerShell\7\pwsh.exe first). Windows PowerShell 5.1 passes an
// argument to a native exe without escaping its double quotes, so the exe's argv parser drops them: the inline
// '{"questions":...}' codex workers were told to type reached wsh as {questions:...} and the ask never left the worker.
// This runs the ask command a codex worker is told to run through that same spawn and checks wsh ask reads the question.
func TestCodexAskWorksThroughWindowsPowerShell(t *testing.T) {
	ps := filepath.Join(os.Getenv("SystemRoot"), "System32", "WindowsPowerShell", "v1.0", "powershell.exe")
	if _, err := os.Stat(ps); err != nil {
		t.Skipf("no Windows PowerShell: %v", err)
	}
	// spaces, a double quote, an apostrophe and Vietnamese: what a real question carries
	const question = `Dùng "sonic" cho t-3? It's faster`
	dir := t.TempDir()
	command := codexAskCommand(t, jarvis.AskTool("codex"), question, dir)
	script := "& '" + os.Args[0] + "' '-test.run=^TestAskHelperProcess$' " + strings.TrimPrefix(command, "wsh ")

	out := filepath.Join(dir, "helper-out.json")
	cmd := exec.Command(ps, "-NoProfile", "-Command", script)
	cmd.Env = append(os.Environ(), askHelperOutEnv+"="+out)
	if combined, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("powershell: %v\n%s\nscript: %s", err, combined, script)
	}
	b, err := os.ReadFile(out)
	if err != nil {
		t.Fatalf("the helper wrote no result: %v\nscript: %s", err, script)
	}
	var res askHelperResult
	if err := json.Unmarshal(b, &res); err != nil {
		t.Fatalf("helper result: %v: %s", err, b)
	}
	if res.Error != "" || len(res.Questions) != 1 || res.Questions[0].Question != question ||
		len(res.Questions[0].Options) != 1 || res.Questions[0].Options[0].Label != "json" {
		t.Fatalf("wsh ask did not read the question PowerShell 5.1 passed on\ncommand: %s\nwsh argv: %q\nerror: %s\nquestions: %+v",
			command, res.Argv, res.Error, res.Questions)
	}
}

// codexAskCommand fills the placeholders of the ask command the codex instruction gives, as a codex worker would: the
// instruction's backticked spans are the command and, when the questions go in a file, the JSON shape it writes there
// with its file-editing tool (UTF-8, no BOM).
func codexAskCommand(t *testing.T, instruction, question, dir string) string {
	t.Helper()
	q, _ := json.Marshal(question)
	fill := strings.NewReplacer(
		"<the question>", strings.Trim(string(q), `"`),
		"<a short label>", "Parser",
		"<an option>", "json",
		"<what it means>", "keep encoding/json",
	)
	var command, shape string
	spans := strings.Split(instruction, "`")
	for i := 1; i < len(spans); i += 2 {
		switch {
		case strings.HasPrefix(spans[i], "wsh ask"):
			command = fill.Replace(spans[i])
		case strings.HasPrefix(spans[i], "{"):
			shape = fill.Replace(spans[i])
		}
	}
	if command == "" {
		t.Fatalf("the codex instruction names no wsh ask command:\n%s", instruction)
	}
	if fileArg := regexp.MustCompile(`<[a-z ]*file>`).FindString(command); fileArg != "" {
		if shape == "" {
			t.Fatalf("the codex instruction names a file but not the JSON that goes in it:\n%s", instruction)
		}
		path := filepath.Join(dir, "questions.json")
		if err := os.WriteFile(path, []byte(shape), 0o600); err != nil {
			t.Fatal(err)
		}
		command = strings.Replace(command, fileArg, "'"+path+"'", 1)
	}
	return command
}
