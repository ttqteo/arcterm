//go:build windows

// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package shellexec

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/util/shellutil"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

func startForTest(t *testing.T, cmdStr string, argv []string) CmdWrap {
	t.Helper()
	// the shells' startup files are written under the data dir, which is the working dir when it is unset
	saved := wavebase.DataHome_VarCache
	wavebase.DataHome_VarCache = t.TempDir()
	t.Cleanup(func() { wavebase.DataHome_VarCache = saved })
	opts := CommandOptsType{
		SwapToken: &shellutil.TokenSwapEntry{Token: "test-" + t.Name(), Env: map[string]string{}},
		Argv:      argv,
	}
	sp, err := StartLocalShellProc(context.Background(), waveobj.TermSize{Rows: 24, Cols: 80}, cmdStr, opts, "")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(sp.Close)
	return sp.Cmd.(CmdWrap)
}

// An agent's launch (its program apart from its args) whose program is an .exe runs as the pty's own process: no
// PowerShell host held alive as its parent.
func TestStartLocalShellProcRunsAnExeWithoutTheShell(t *testing.T) {
	exe, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	t.Setenv(helperEnv, "sleep")
	cw := startForTest(t, `"`+exe+`" -test.run=^TestHelperProcess$`, []string{exe, "-test.run=^TestHelperProcess$"})
	if !strings.EqualFold(cw.Cmd.Path, exe) {
		t.Fatalf("started %q, want the program itself %q", cw.Cmd.Path, exe)
	}
	if len(cw.Cmd.Args) != 2 || cw.Cmd.Args[1] != "-test.run=^TestHelperProcess$" {
		t.Fatalf("args = %q, want the program's own args unquoted", cw.Cmd.Args)
	}
}

// An npm-installed agent (claude.cmd beside claude.ps1, no .exe) goes through PowerShell, which picks the .ps1 shim
// ahead of the .cmd. On a machine left at Windows' default execution policy (Restricted) PowerShell refuses to load
// it and exits 1 within a second, so the agent tab opened and closed again; the launch runs with the policy bypassed
// for its own process, as an interactive terminal already does.
func TestStartLocalShellProcRunsAPowerShellShimUnderARestrictedPolicy(t *testing.T) {
	shimDir := t.TempDir()
	marker := filepath.Join(t.TempDir(), "ran")
	if err := os.WriteFile(filepath.Join(shimDir, "arcterm-shim-test-agent.cmd"), []byte("@exit /b 3\r\n"), 0644); err != nil {
		t.Fatal(err)
	}
	ps1 := "Set-Content -LiteralPath '" + marker + "' -Value $args[0]\r\n"
	if err := os.WriteFile(filepath.Join(shimDir, "arcterm-shim-test-agent.ps1"), []byte(ps1), 0644); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", shimDir+string(os.PathListSeparator)+os.Getenv("PATH"))
	// the process-scope policy a default Windows install leaves in force when nothing else sets one
	t.Setenv("PSExecutionPolicyPreference", "Restricted")
	cw := startForTest(t, "arcterm-shim-test-agent --resume", []string{"arcterm-shim-test-agent", "--resume"})
	_ = cw.Cmd.Wait()
	got, err := os.ReadFile(marker)
	if err != nil {
		t.Fatalf("the .ps1 shim did not run (exit %d): %v", cw.Cmd.ProcessState.ExitCode(), err)
	}
	if strings.TrimSpace(string(got)) != "--resume" {
		t.Fatalf("shim got args %q, want --resume", got)
	}
}

// A program that is not an .exe (not found here, as an alias or a .cmd shim would not be) keeps the shell.
func TestStartLocalShellProcKeepsTheShellForAProgramItCannotStart(t *testing.T) {
	cw := startForTest(t, "no-such-program-for-shellexec-test", []string{"no-such-program-for-shellexec-test"})
	shell := strings.ToLower(filepath.Base(cw.Cmd.Path))
	if shell != "powershell.exe" && shell != "pwsh.exe" && shell != "cmd.exe" {
		t.Fatalf("started %q, want the shell running the line", cw.Cmd.Path)
	}
}
