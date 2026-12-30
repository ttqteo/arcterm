// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

func TestResearchNeedsAnAbsoluteRoot(t *testing.T) {
	ws, ctx := &WshServer{}, context.Background()
	_, ledgerErr := ws.ResearchLedgerCommand(ctx, wshrpc.CommandResearchLedgerData{Root: "proj"})
	check := wshrpc.CommandResearchCheckData{Root: "proj", Paper: "p.md"}
	for name, err := range map[string]error{
		"ledger": ledgerErr,
		"start":  ws.ResearchCheckStartCommand(ctx, check),
		"stop":   ws.ResearchCheckStopCommand(ctx, check),
		"ignore": ws.ResearchIgnoreCommand(ctx, wshrpc.CommandResearchIgnoreData{Root: "", Paper: "p.md"}),
	} {
		if err == nil {
			t.Errorf("%s took a relative root", name)
		}
	}
}

// the whole path through the commands, with the dev app's stub in place of the model
func TestResearchCheckAndIgnore(t *testing.T) {
	ws, ctx := &WshServer{}, context.Background()
	prev := wavebase.DevApp_VarCache
	wavebase.DevApp_VarCache = true
	t.Cleanup(func() { wavebase.DevApp_VarCache = prev })
	stub := filepath.Join(wavebase.GetWaveDataDir(), "research-check-stub.json")
	write := func(path, text string) {
		t.Helper()
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	write(stub, `{"reply": "{\"reported\":[{\"quote\":\"The set wins.\",\"entry\":\"1\",\"breaks\":\"t1\"}],\"fine\":[]}"}`)
	t.Cleanup(func() { os.Remove(stub) })
	root := t.TempDir()
	write(filepath.Join(root, "p.md"), "The set wins.\n")
	write(filepath.Join(root, ".arc", "research.yaml"),
		"experiments:\n  - id: \"1\"\n    title: T\n    questions: [{ ask: Q, result: pending }]\npapers: [p.md]\n")

	data := wshrpc.CommandResearchCheckData{Root: root, Paper: "p.md"}
	if err := ws.ResearchCheckStartCommand(ctx, data); err != nil {
		t.Fatal(err)
	}
	paper := func() wshrpc.ResearchPaper {
		t.Helper()
		ledger, err := ws.ResearchLedgerCommand(ctx, wshrpc.CommandResearchLedgerData{Root: root})
		if err != nil {
			t.Fatal(err)
		}
		return ledger.Papers[0]
	}
	deadline := hangDeadline(t)
	p := paper()
	for p.Running && time.Now().Before(deadline) {
		time.Sleep(10 * time.Millisecond)
		p = paper()
	}
	if p.Result == nil || len(p.Result.Sentences) != 1 {
		t.Fatalf("paper = %+v", p)
	}
	if err := ws.ResearchCheckStopCommand(ctx, data); err != nil {
		t.Fatal(err)
	}
	ignore := wshrpc.CommandResearchIgnoreData{Root: root, Paper: "p.md", Key: p.Result.Sentences[0].Key, Ignore: true}
	if err := ws.ResearchIgnoreCommand(ctx, ignore); err != nil {
		t.Fatal(err)
	}
	if !paper().Result.Sentences[0].Ignored {
		t.Error("not ignored")
	}
}
