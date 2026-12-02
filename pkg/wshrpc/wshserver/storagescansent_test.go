// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"testing"

	"github.com/wavetermdev/waveterm/pkg/storage"
)

func scanReport(sessions, builds []storage.StorageItem) storage.StorageReport {
	return storage.StorageReport{
		ScannedTs: 1,
		Categories: []storage.StorageCategoryReport{
			{Category: "sessions", Bytes: 10, Items: sessions},
			{Category: "buildoutput", Bytes: 20, Items: builds},
		},
	}
}

// the first event carries every category's items; the next leaves out those whose items did not change, keeps its
// totals and rev, and carries the changed ones whole
func TestScanItemsSentLeavesOutUnchangedItems(t *testing.T) {
	s := &scanItemsSent{}
	sessions := []storage.StorageItem{{ID: "a.jsonl", Bytes: 5}, {ID: "b.jsonl", Bytes: 5}}
	first := s.trim(scanReport(sessions, []storage.StorageItem{{ID: "node_modules", Bytes: 0}}))
	for _, c := range first.Categories {
		if c.ItemsKept || len(c.Items) == 0 || c.ItemsRev == "" {
			t.Fatalf("first event, %s: kept=%v items=%d rev=%q", c.Category, c.ItemsKept, len(c.Items), c.ItemsRev)
		}
	}
	second := s.trim(scanReport(sessions, []storage.StorageItem{{ID: "node_modules", Bytes: 900}}))
	got := second.Categories[0]
	if !got.ItemsKept || got.Items != nil || got.ItemsRev != first.Categories[0].ItemsRev || got.Bytes != 10 {
		t.Fatalf("unchanged sessions: %+v", got)
	}
	built := second.Categories[1]
	if built.ItemsKept || len(built.Items) != 1 || built.ItemsRev == first.Categories[1].ItemsRev {
		t.Fatalf("sized build output: %+v", built)
	}
}

// trimming an event never changes the report it was given: the scanner's report is shared with GetStorageCommand
func TestScanItemsSentKeepsTheGivenReport(t *testing.T) {
	s := &scanItemsSent{}
	r := scanReport([]storage.StorageItem{{ID: "a.jsonl"}}, nil)
	s.trim(r)
	s.trim(r)
	if len(r.Categories[0].Items) != 1 || r.Categories[0].ItemsKept || r.Categories[0].ItemsRev != "" {
		t.Fatalf("the given report changed: %+v", r.Categories[0])
	}
}

// a category that leaves the report and comes back is sent whole
func TestScanItemsSentResendsACategoryThatCameBack(t *testing.T) {
	s := &scanItemsSent{}
	sessions := []storage.StorageItem{{ID: "a.jsonl"}}
	s.trim(scanReport(sessions, nil))
	s.trim(storage.StorageReport{Categories: []storage.StorageCategoryReport{{Category: "buildoutput"}}})
	back := s.trim(scanReport(sessions, nil))
	if back.Categories[0].ItemsKept || len(back.Categories[0].Items) != 1 {
		t.Fatalf("sessions came back without items: %+v", back.Categories[0])
	}
}
