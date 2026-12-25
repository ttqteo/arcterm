// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package blockcontroller

import (
	"context"
	"testing"

	"github.com/google/uuid"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// A launch whose tab lookup fails still runs on its project's Claude account. On 2026-12-25 a wake on a slow machine
// ("error finding tab for block: context deadline exceeded") skipped the account and ran a tied project on /login.
func TestSwapTokenKeepsTheProjectsAccount(t *testing.T) {
	old := projectLaunchEnv
	t.Cleanup(func() { projectLaunchEnv = old })
	// the project "work" and the folder /code/work are tied to account a1
	projectLaunchEnv = func(project, dir string, _ map[string]wconfig.ProjectKeywords, _ string) map[string]string {
		if project == "work" || (project == "" && dir == "/code/work") {
			return map[string]string{"ARC_CLAUDE_ACCOUNT": "a1"}
		}
		return nil
	}
	ctx := context.Background()
	tab := &waveobj.Tab{OID: uuid.NewString(), Meta: waveobj.MetaMapType{waveobj.MetaKey_SessionProject: "work"}}
	block := &waveobj.Block{OID: uuid.NewString(), ParentORef: waveobj.MakeORef(waveobj.OType_Tab, tab.OID).String(), Meta: waveobj.MetaMapType{}}
	tab.BlockIds = []string{block.OID}
	if err := wstore.DBInsert(ctx, tab); err != nil {
		t.Fatal(err)
	}
	if err := wstore.DBInsert(ctx, block); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		wstore.DBDelete(ctx, waveobj.OType_Block, block.OID)
		wstore.DBDelete(ctx, waveobj.OType_Tab, tab.OID)
	})
	noRow := uuid.NewString() // a block the lookup cannot find a tab for
	cases := []struct {
		name, blockId, knownTab, cwd string
		wantTab, wantAccount         string
	}{
		{"the tab is found", block.OID, "", "", tab.OID, "a1"},
		{"the lookup fails: the tab the controller was made for", noRow, tab.OID, "", tab.OID, "a1"},
		{"no tab at all: the project holding the folder", noRow, "", "/code/work", "", "a1"},
		{"no tab, and a folder of no project", noRow, "", "/elsewhere", "", ""},
	}
	for _, c := range cases {
		meta := waveobj.MetaMapType{waveobj.MetaKey_CmdCwd: c.cwd}
		env := makeSwapToken(ctx, c.blockId, c.knownTab, meta, "", "pwsh").Env
		if env["WAVETERM_TABID"] != c.wantTab {
			t.Errorf("%s: WAVETERM_TABID %q, want %q", c.name, env["WAVETERM_TABID"], c.wantTab)
		}
		if env["ARC_CLAUDE_ACCOUNT"] != c.wantAccount {
			t.Errorf("%s: account %q, want %q", c.name, env["ARC_CLAUDE_ACCOUNT"], c.wantAccount)
		}
	}
}
