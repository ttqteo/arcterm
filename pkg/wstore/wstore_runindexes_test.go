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

// queryPlanRow is one row of EXPLAIN QUERY PLAN; Detail reads like "SEARCH db_run USING INDEX idx_run_status (<expr>=?)".
type queryPlanRow struct {
	ID      int    `db:"id"`
	Parent  int    `db:"parent"`
	NotUsed int    `db:"notused"`
	Detail  string `db:"detail"`
}

// queryPlan plans query on the read pool, the pool the poll functions run on, with one arg per placeholder.
func queryPlan(t *testing.T, query string) string {
	t.Helper()
	args := make([]any, strings.Count(query, "?"))
	for i := range args {
		args[i] = "x"
	}
	rows, err := WithReadTxRtn(context.Background(), func(tx *TxWrap) ([]queryPlanRow, error) {
		var rows []queryPlanRow
		tx.Select(&rows, "EXPLAIN QUERY PLAN "+query, args...)
		return rows, nil
	})
	if err != nil {
		t.Fatalf("explain %q: %v", query, err)
	}
	details := make([]string, 0, len(rows))
	for _, r := range rows {
		details = append(details, r.Detail)
	}
	return strings.Join(details, "\n")
}

// The run and dag polls (runregulator, run queue, keepawake, watchdog, worker slots, run start) filter on a json
// field, so without an index each one parses every row of the table. A query edited away from its index, or an
// index dropped by a later migration, fails here.
func TestRunPollQueriesUseIndexes(t *testing.T) {
	cases := []struct {
		name, query, index, table string
	}{
		{"status, one", runsWhereInSQL("status", 1), "idx_run_status", "db_run"},
		{"status, two", runsWhereInSQL("status", 2), "idx_run_status", "db_run"},
		{"status, every one", runsWhereInSQL("status", 6), "idx_run_status", "db_run"},
		{"land state", runsByLandStateSQL, "idx_run_landstate", "db_run"},
		{"origin notice", runsAwaitingOriginNoticeSQL, "idx_run_originnotify", "db_run"},
		{"dag status", dagsByStatusSQL, "idx_dag_status", "db_dag"},
	}
	scan := regexp.MustCompile(`\bSCAN (TABLE )?(db_run|db_dag)\b`)
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			plan := queryPlan(t, c.query)
			if scan.MatchString(plan) {
				t.Errorf("scans the whole %s table:\n%s", c.table, plan)
			}
			if !strings.Contains(plan, "SEARCH "+c.table+" USING INDEX "+c.index) {
				t.Errorf("want a search of %s by %s, got:\n%s", c.table, c.index, plan)
			}
		})
	}
}

// the migration's down file drops each index its up file creates, and the pair runs against the live schema
func TestRunIndexesMigrationDown(t *testing.T) {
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
	want := map[string]bool{"idx_run_status": true, "idx_run_landstate": true, "idx_run_originnotify": true, "idx_dag_status": true}
	// present is which of the migration's indexes the schema holds (db_run has older indexes of its own)
	present := func() map[string]bool {
		t.Helper()
		names, err := WithReadTxRtn(ctx, func(tx *TxWrap) ([]string, error) {
			var names []string
			tx.Select(&names, `SELECT name FROM sqlite_master WHERE type = 'index'`)
			return names, nil
		})
		if err != nil {
			t.Fatalf("query sqlite_master: %v", err)
		}
		got := map[string]bool{}
		for _, n := range names {
			if want[n] {
				got[n] = true
			}
		}
		return got
	}

	up, down := read("000030_runindexes.up.sql"), read("000030_runindexes.down.sql")
	created := regexp.MustCompile(`CREATE INDEX IF NOT EXISTS (\w+) ON (db_run|db_dag) `).FindAllStringSubmatch(up, -1)
	if len(created) != len(want) {
		t.Fatalf("the up file creates %d indexes, want %d:\n%s", len(created), len(want), up)
	}
	for _, m := range created {
		if !want[m[1]] {
			t.Errorf("the up file creates unexpected index %s", m[1])
		}
		if !regexp.MustCompile(`DROP INDEX IF EXISTS ` + m[1] + `;`).MatchString(down) {
			t.Errorf("the down file does not drop %s:\n%s", m[1], down)
		}
	}

	// leave the store as the migrations made it, whatever happens below
	t.Cleanup(func() { exec(up) })
	for name := range want {
		if !present()[name] {
			t.Fatalf("%s missing after the migrations ran", name)
		}
	}
	exec(down)
	if left := present(); len(left) != 0 {
		t.Errorf("the down file left %v", left)
	}
	exec(up)
	for name := range want {
		if !present()[name] {
			t.Errorf("%s missing after the up file ran again", name)
		}
	}
}

// the indexed polls still return exactly the rows they filter on
func TestIndexedPollsReturnTheirRows(t *testing.T) {
	ctx := context.Background()
	ch, err := CreateChannel(ctx, "indexed-polls", t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	held, queued, none := uuid.NewString(), uuid.NewString(), uuid.NewString()
	for _, r := range []waveobj.Run{
		{ID: held, Status: "done", Land: &waveobj.RunLand{State: "held"}},
		{ID: queued, Status: "done", Land: &waveobj.RunLand{State: "queued"}},
		{ID: none, Status: "executing"},
	} {
		if err := AppendRun(ctx, ch.OID, r); err != nil {
			t.Fatal(err)
		}
	}
	got, err := GetRunsByLandState(ctx, "held")
	if err != nil {
		t.Fatal(err)
	}
	var ids []string
	for _, r := range got {
		if r.ChannelOID == ch.OID {
			ids = append(ids, r.ID)
		}
	}
	if len(ids) != 1 || ids[0] != held {
		t.Fatalf("held runs = %v, want only %s", ids, held)
	}

	running, idle := uuid.NewString(), uuid.NewString()
	for id, status := range map[string]string{running: "running", idle: "blocked"} {
		if err := AppendDag(ctx, &waveobj.TaskGroup{OID: id, ID: id, ChannelId: ch.OID, Status: status}); err != nil {
			t.Fatal(err)
		}
	}
	dags, err := GetDagsByStatus(ctx, "running")
	if err != nil {
		t.Fatal(err)
	}
	var found []string
	for _, d := range dags {
		if d.ChannelId == ch.OID {
			found = append(found, d.ID)
		}
	}
	if len(found) != 1 || found[0] != running {
		t.Fatalf("running dags = %v, want only %s", found, running)
	}
}
