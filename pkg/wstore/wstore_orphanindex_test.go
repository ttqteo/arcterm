// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wstore

import (
	"context"
	"os"
	"regexp"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

// The attention gather reads the blocks that carry agent:orphants on every poll. Without the index that is a parse of
// every block's JSON (a block is a terminal's whole meta). A query edited away from the index expression, or an index
// dropped by a later migration, fails here.
func TestOrphanQueryUsesIndex(t *testing.T) {
	plan := queryPlan(t, orphanMarkedBlocksSQL)
	if regexp.MustCompile(`\bSCAN (TABLE )?db_block\b`).MatchString(plan) {
		t.Errorf("scans the whole db_block table:\n%s", plan)
	}
	if !strings.Contains(plan, "SEARCH db_block USING INDEX idx_block_orphants") {
		t.Errorf("want a search of db_block by idx_block_orphants, got:\n%s", plan)
	}
}

// the migration's down file drops the index its up file creates, and the pair runs against the live schema
func TestOrphanIndexMigrationDown(t *testing.T) {
	ctx := context.Background()
	read := func(name string) string {
		t.Helper()
		sql, err := os.ReadFile("../../db/migrations-wstore/" + name)
		if err != nil {
			t.Fatalf("read migration: %v", err)
		}
		return string(sql)
	}
	exec := func(sql string) {
		t.Helper()
		if err := WithTx(ctx, func(tx *TxWrap) error {
			tx.Exec(sql)
			return nil
		}); err != nil {
			t.Fatalf("apply migration: %v", err)
		}
	}
	present := func() bool {
		t.Helper()
		names, err := WithReadTxRtn(ctx, func(tx *TxWrap) ([]string, error) {
			var names []string
			tx.Select(&names, `SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_block_orphants'`)
			return names, nil
		})
		if err != nil {
			t.Fatalf("query sqlite_master: %v", err)
		}
		return len(names) == 1
	}

	up, down := read("000031_orphanindex.up.sql"), read("000031_orphanindex.down.sql")
	if !regexp.MustCompile(`CREATE INDEX IF NOT EXISTS idx_block_orphants ON db_block `).MatchString(up) {
		t.Fatalf("the up file does not create idx_block_orphants on db_block:\n%s", up)
	}
	if !regexp.MustCompile(`DROP INDEX IF EXISTS idx_block_orphants;`).MatchString(down) {
		t.Fatalf("the down file does not drop idx_block_orphants:\n%s", down)
	}

	// leave the store as the migrations made it, whatever happens below
	t.Cleanup(func() { exec(up) })
	if !present() {
		t.Fatal("idx_block_orphants missing after the migrations ran")
	}
	exec(down)
	if present() {
		t.Error("the down file left idx_block_orphants")
	}
	exec(up)
	if !present() {
		t.Error("idx_block_orphants missing after the up file ran again")
	}
}

// the reader returns the blocks that carry a mark above zero, and no other: a block with no mark, one whose mark was
// cleared (Acknowledge deletes the key), one whose mark is zero and one whose meta is empty are left out, and a read
// after a mark changes is not served the block it held before
func TestGetOrphanMarkedBlocksSharedReturnsTheMarked(t *testing.T) {
	ctx := context.Background()
	mk := func(meta waveobj.MetaMapType) string {
		t.Helper()
		id := uuid.NewString()
		if err := DBInsert(ctx, &waveobj.Block{OID: id, Meta: meta}); err != nil {
			t.Fatalf("insert: %v", err)
		}
		t.Cleanup(func() { _ = DBDelete(ctx, waveobj.OType_Block, id) })
		return id
	}
	marked := mk(waveobj.MetaMapType{waveobj.MetaKey_AgentOrphanTs: int64(4242), waveobj.MetaKey_AgentOrphanLine: "answer"})
	zero := mk(waveobj.MetaMapType{waveobj.MetaKey_AgentOrphanTs: int64(0), waveobj.MetaKey_AgentOrphanLine: "stale"})
	cleared := mk(waveobj.MetaMapType{waveobj.MetaKey_AgentOrphanTs: int64(9)})
	plain := mk(waveobj.MetaMapType{"cmd": "claude"})
	empty := mk(nil)
	if _, err := UpdateObjectMeta(ctx, waveobj.MakeORef(waveobj.OType_Block, cleared),
		waveobj.MetaMapType{waveobj.MetaKey_AgentOrphanTs: nil}, false); err != nil {
		t.Fatal(err)
	}

	read := func() map[string]*waveobj.Block {
		t.Helper()
		blocks, err := GetOrphanMarkedBlocksShared(ctx)
		if err != nil {
			t.Fatalf("read: %v", err)
		}
		out := map[string]*waveobj.Block{}
		for _, b := range blocks {
			out[b.OID] = b
		}
		return out
	}
	got := read()
	for _, id := range []string{cleared, plain, empty, zero} {
		if _, ok := got[id]; ok {
			t.Errorf("block %s has no mark above zero but was returned", id)
		}
	}
	if got[marked] == nil {
		t.Fatalf("block %s carries the mark but was not returned", marked)
	}
	if got[marked].Meta.GetString(waveobj.MetaKey_AgentOrphanLine, "") != "answer" {
		t.Errorf("the marked block came back without its meta: %+v", got[marked].Meta)
	}

	// a mark set after the first read is found, and the object held for an unchanged block is handed back as it was
	if _, err := UpdateObjectMeta(ctx, waveobj.MakeORef(waveobj.OType_Block, plain),
		waveobj.MetaMapType{waveobj.MetaKey_AgentOrphanTs: int64(5)}, false); err != nil {
		t.Fatal(err)
	}
	after := read()
	if after[plain] == nil || after[plain].Meta.GetString("cmd", "") != "claude" {
		t.Errorf("a block marked since the last read is missing or stale: %+v", after[plain])
	}
	if after[marked] != got[marked] {
		t.Error("the untouched marked block was decoded again")
	}
}
