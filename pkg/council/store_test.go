// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package council

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"strings"
	"sync"
	"testing"
	"time"
)

func useTempRoot(t *testing.T) string {
	t.Helper()
	root := t.TempDir()
	restoreAfterRuns(t, UseRootForTest(root))
	return root
}

// tickClock makes every Save see a later time than the last, so the order List returns does not depend on the
// machine's clock resolution.
func tickClock(t *testing.T) {
	t.Helper()
	prev := now
	base := time.UnixMilli(1_700_000_000_000)
	var n int
	now = func() time.Time {
		n++
		return base.Add(time.Duration(n) * time.Second)
	}
	restoreAfterRuns(t, func() { now = prev })
}

func sampleCouncil(id, project string) *Council {
	return &Council{
		Id:       id,
		Project:  project,
		Feature:  "Idle sleep for services",
		Question: "Which direction?",
		Files:    []string{"pkg/services/idle.go"},
		Experts: []CouncilExpert{
			{Id: "ux", Name: "UX", Brief: "Judge the flow", Model: "sonnet"},
			{Id: "lead", Name: "Lead", Brief: "Rank them", Model: "opus", Coordinator: true},
		},
		State: StateRunning,
		Round: 1,
		Proposals: []CouncilProposal{
			{Id: "P1", Author: "ux", Title: "Sleep after a minute", Argument: "Saves RAM", Ts: 5,
				Evidence: []CouncilEvidence{{Ref: "pkg/services/idle.go:12"}, {Ref: "screenshot:a.png#top", Weak: true, Note: "no measurement"}}},
		},
		Replies: []CouncilReply{
			{Id: "r1", ProposalId: "P1", Author: YouId, Text: "why?", To: []string{"ux"}, Round: 2, Ts: 6},
		},
		Summary: &CouncilSummary{
			Text: "one direction",
			Directions: []CouncilDirection{
				{Rank: 1, Title: "Sleep", From: []string{"P1"}, Stances: map[string]CouncilStance{"lead": StanceAccept}, Agreed: true},
			},
			Outcomes: map[string]string{"P1": "Direction 1"},
			At:       9,
		},
		Activity: map[string]CouncilActivity{"ux": {Text: "Replying to UX on P1", ProposalId: "P1"}},
		Failed:   map[string]CouncilFailure{"lead": {Round: 1, Error: "timeout"}},
		Stats:    map[string]CouncilExpertStat{"ux": {Ms: 1200, Tokens: 300, Calls: 2}},
		Tokens:   300,
		Calls:    2,
		Started:  3,
		Created:  2,
	}
}

func TestSaveLoadRoundTrip(t *testing.T) {
	useTempRoot(t)
	c := sampleCouncil("c1", `D:\p`)
	if err := Save(c); err != nil {
		t.Fatalf("Save: %v", err)
	}
	if c.Updated == 0 {
		t.Fatal("Save left Updated at 0")
	}
	got, err := Load("c1")
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	if !reflect.DeepEqual(got, c) {
		t.Fatalf("round trip differs\n got: %+v\nwant: %+v", got, c)
	}
}

func TestSaveWritesUnderCouncilsDir(t *testing.T) {
	root := useTempRoot(t)
	if got, want := Dir(), filepath.Join(root, "councils"); got != want {
		t.Fatalf("Dir() = %q, want %q", got, want)
	}
	if err := Save(sampleCouncil("c1", `D:\p`)); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(root, "councils", "c1.json")); err != nil {
		t.Fatalf("council file missing: %v", err)
	}
}

func TestLoadMissingIsNotExist(t *testing.T) {
	useTempRoot(t)
	_, err := Load("nope")
	if err == nil {
		t.Fatal("Load of a missing id returned no error")
	}
	if !errors.Is(err, fs.ErrNotExist) {
		t.Fatalf("Load error %v is not fs.ErrNotExist", err)
	}
}

func TestIdsOutsideTheStoreAreRefused(t *testing.T) {
	useTempRoot(t)
	for _, id := range []string{"", "../x", `a\b`, "a/b", "a.b", strings.Repeat("x", 200)} {
		if _, err := Load(id); err == nil || errors.Is(err, fs.ErrNotExist) {
			t.Errorf("Load(%q) = %v, want an invalid-id error", id, err)
		}
		if err := Save(&Council{Id: id}); err == nil {
			t.Errorf("Save(%q) succeeded", id)
		}
	}
}

func TestListFiltersByProjectNewestFirst(t *testing.T) {
	useTempRoot(t)
	tickClock(t)
	for _, c := range []*Council{
		sampleCouncil("old", `D:\p`),
		sampleCouncil("other", `D:\q`),
		sampleCouncil("new", `D:\p`),
	} {
		if err := Save(c); err != nil {
			t.Fatal(err)
		}
	}
	got, err := List(`D:\p`)
	if err != nil {
		t.Fatal(err)
	}
	var ids []string
	for _, c := range got {
		ids = append(ids, c.Id)
	}
	if want := []string{"new", "old"}; !reflect.DeepEqual(ids, want) {
		t.Fatalf("List ids = %v, want %v", ids, want)
	}

	// re-saving the older one makes it the newest
	old, err := Load("old")
	if err != nil {
		t.Fatal(err)
	}
	if err := Save(old); err != nil {
		t.Fatal(err)
	}
	got, _ = List(`D:\p`)
	if len(got) != 2 || got[0].Id != "old" {
		t.Fatalf("after re-saving old, List first = %v", got)
	}
}

func TestListComparesProjectsAsThePathsAre(t *testing.T) {
	useTempRoot(t)
	// filepath.Clean reads only the host's separators, so each OS gets its own path form
	saved, unclean, cased := `D:\p\`, `D:\p\.`, `d:\P`
	if !isWindows {
		saved, unclean, cased = "/d/p/", "/d/p/.", "/D/P"
	}
	if err := Save(sampleCouncil("c1", saved)); err != nil {
		t.Fatal(err)
	}
	got, err := List(unclean)
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 1 {
		t.Fatalf("List with an unclean path found %d councils, want 1", len(got))
	}
	// Windows paths ignore case; elsewhere the case counts
	got, _ = List(cased)
	wantFound := 0
	if isWindows {
		wantFound = 1
	}
	if len(got) != wantFound {
		t.Fatalf("List with a differently-cased path found %d, want %d", len(got), wantFound)
	}
}

// Under load Windows finds no file by a council's name for an instant while a Save replaces it, its temp file still
// there: a Load then waits the Save out. A council with no Save in flight that is missing says so at once.
func TestLoadWaitsOutASaveReplacingTheFile(t *testing.T) {
	if !isWindows {
		t.Skip("only Windows loses the name mid-replace")
	}
	root := useTempRoot(t)
	c := sampleCouncil("c1", `D:\p`)
	if err := Save(c); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(root, "councils", "c1.json")
	// the moment of the replace: the name is gone, the temp file holds the next save
	if err := os.Rename(path, path+".tmp"); err != nil {
		t.Fatal(err)
	}
	landed := time.AfterFunc(50*time.Millisecond, func() { os.Rename(path+".tmp", path) })
	defer landed.Stop()
	if got, err := Load("c1"); err != nil || got.Id != "c1" {
		t.Fatalf("Load during a save's replace = %v, %v; want the council once the save lands", got, err)
	}

	start := time.Now()
	if _, err := Load("gone"); !errors.Is(err, fs.ErrNotExist) {
		t.Fatalf("Load of a missing council = %v, want not found", err)
	}
	if waited := time.Since(start); waited > 200*time.Millisecond {
		t.Errorf("a missing council took %v to say so, want at once", waited)
	}
}

func TestListEmptyWhenNoStore(t *testing.T) {
	useTempRoot(t)
	got, err := List(`D:\p`)
	if err != nil {
		t.Fatalf("List with no councils dir: %v", err)
	}
	if len(got) != 0 {
		t.Fatalf("List = %v, want none", got)
	}
}

func TestListSeesAFixtureWrittenToDisk(t *testing.T) {
	root := useTempRoot(t)
	if err := os.MkdirAll(filepath.Join(root, "councils"), 0o755); err != nil {
		t.Fatal(err)
	}
	fixture := `{"id":"fx","project":"D:\\p","feature":"f","experts":[],"state":"done","round":3,"tokens":0,"calls":0,"created":1,"updated":2}`
	if err := os.WriteFile(filepath.Join(root, "councils", "fx.json"), []byte(fixture), 0o644); err != nil {
		t.Fatal(err)
	}
	got, err := List(`D:\p`)
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 1 || got[0].Id != "fx" || got[0].State != StateDone {
		t.Fatalf("List = %+v, want the fixture", got)
	}
}

func TestListSkipsStrayFiles(t *testing.T) {
	root := useTempRoot(t)
	if err := Save(sampleCouncil("c1", `D:\p`)); err != nil {
		t.Fatal(err)
	}
	dir := filepath.Join(root, "councils")
	for name, body := range map[string]string{"c1.json.tmp": "{", "notes.txt": "x", "broken.json": "{"} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(body), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	got, err := List("")
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 1 || got[0].Id != "c1" {
		t.Fatalf("List = %+v, want only c1", got)
	}
}

func TestNewIdUniqueAndFileNameSafe(t *testing.T) {
	safe := regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)
	seen := map[string]bool{}
	for range 1000 {
		id := NewId()
		if !safe.MatchString(id) {
			t.Fatalf("NewId() = %q is not file-name safe", id)
		}
		if seen[id] {
			t.Fatalf("NewId() repeated %q", id)
		}
		seen[id] = true
	}
}

func TestSaveLeavesNoTempFileAndIsAtomic(t *testing.T) {
	root := useTempRoot(t)
	big := sampleCouncil("c1", `D:\p`)
	for range 400 {
		big.Replies = append(big.Replies, CouncilReply{Id: "r", ProposalId: "P1", Author: "ux", Text: strings.Repeat("x", 200), Round: 2})
	}
	if err := Save(big); err != nil {
		t.Fatal(err)
	}

	var wg sync.WaitGroup
	stop := make(chan struct{})
	errs := make(chan error, 8)
	wg.Go(func() {
		for i := range 60 {
			c := *big
			c.Calls = i
			if err := Save(&c); err != nil {
				errs <- err
				break
			}
		}
		close(stop)
	})
	for range 3 {
		wg.Go(func() {
			for {
				select {
				case <-stop:
					return
				default:
				}
				got, err := Load("c1")
				if err != nil {
					errs <- err
					return
				}
				if len(got.Replies) != len(big.Replies) {
					errs <- errors.New("a reader saw a half-written council")
					return
				}
			}
		})
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		t.Error(err)
	}

	entries, err := os.ReadDir(filepath.Join(root, "councils"))
	if err != nil {
		t.Fatal(err)
	}
	for _, e := range entries {
		if e.Name() != "c1.json" {
			t.Errorf("stray file %q left in the councils dir", e.Name())
		}
	}
}

func TestUpdateAppliesUnderTheIdsLock(t *testing.T) {
	useTempRoot(t)
	if err := Save(sampleCouncil("c1", `D:\p`)); err != nil {
		t.Fatal(err)
	}
	const n = 25
	var wg sync.WaitGroup
	errs := make(chan error, n)
	for range n {
		wg.Go(func() {
			_, err := Update("c1", func(c *Council) error {
				calls := c.Calls
				time.Sleep(time.Millisecond) // widen the read-modify-write window a lock must cover
				c.Calls = calls + 1
				return nil
			})
			if err != nil {
				errs <- err
			}
		})
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		t.Fatal(err)
	}
	got, err := Load("c1")
	if err != nil {
		t.Fatal(err)
	}
	if want := 2 + n; got.Calls != want {
		t.Fatalf("Calls = %d after %d concurrent Updates, want %d (an update was lost)", got.Calls, n, want)
	}
}

func TestUpdateReturnsTheSavedCouncilAndKeepsItOnError(t *testing.T) {
	useTempRoot(t)
	if err := Save(sampleCouncil("c1", `D:\p`)); err != nil {
		t.Fatal(err)
	}
	got, err := Update("c1", func(c *Council) error {
		c.State = StateDone
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if got.State != StateDone {
		t.Fatalf("Update returned state %q, want done", got.State)
	}
	loaded, _ := Load("c1")
	if loaded.State != StateDone {
		t.Fatalf("saved state %q, want done", loaded.State)
	}

	boom := errors.New("boom")
	if _, err := Update("c1", func(c *Council) error {
		c.State = StateFailed
		return boom
	}); !errors.Is(err, boom) {
		t.Fatalf("Update error = %v, want boom", err)
	}
	loaded, _ = Load("c1")
	if loaded.State != StateDone {
		t.Fatalf("a failed Update saved state %q, want it left at done", loaded.State)
	}
}

func TestUpdateMissingIsNotExist(t *testing.T) {
	useTempRoot(t)
	_, err := Update("nope", func(c *Council) error { return nil })
	if !errors.Is(err, fs.ErrNotExist) {
		t.Fatalf("Update of a missing id = %v, want fs.ErrNotExist", err)
	}
}

func TestSetRatingLatestCounts(t *testing.T) {
	useTempRoot(t)
	if err := Save(sampleCouncil("c1", `D:\p`)); err != nil {
		t.Fatal(err)
	}
	got, err := SetRating("c1", RatingUseful, 1_000)
	if err != nil {
		t.Fatalf("SetRating: %v", err)
	}
	if got.Rating != RatingUseful || got.RatedAt != 1_000 {
		t.Fatalf("first rating = %q at %d, want useful at 1000", got.Rating, got.RatedAt)
	}

	// changing one's mind: the later rating and its time replace the first
	if _, err := SetRating("c1", RatingNot, 2_000); err != nil {
		t.Fatalf("SetRating again: %v", err)
	}
	loaded, err := Load("c1")
	if err != nil {
		t.Fatal(err)
	}
	if loaded.Rating != RatingNot || loaded.RatedAt != 2_000 {
		t.Fatalf("saved rating = %q at %d, want not at 2000", loaded.Rating, loaded.RatedAt)
	}
	if loaded.Feature != "Idle sleep for services" || loaded.Summary == nil {
		t.Fatalf("rating changed more than itself: %+v", loaded)
	}
}

func TestSetRatingRefusesUnknown(t *testing.T) {
	useTempRoot(t)
	if err := Save(sampleCouncil("c1", `D:\p`)); err != nil {
		t.Fatal(err)
	}
	if _, err := SetRating("c1", RatingUseful, 1_000); err != nil {
		t.Fatal(err)
	}
	for _, bad := range []string{"", "great", "Useful", "useful "} {
		if _, err := SetRating("c1", bad, 3_000); err == nil {
			t.Errorf("SetRating(%q) = nil, want a refusal", bad)
		}
	}
	loaded, err := Load("c1")
	if err != nil {
		t.Fatal(err)
	}
	if loaded.Rating != RatingUseful || loaded.RatedAt != 1_000 {
		t.Errorf("a refused rating left %q at %d, want the earlier useful at 1000", loaded.Rating, loaded.RatedAt)
	}

	if _, err := SetRating("nope", RatingUseful, 1); !errors.Is(err, fs.ErrNotExist) {
		t.Errorf("SetRating of a missing council = %v, want fs.ErrNotExist", err)
	}
}

func TestSetThumbOnIdeasAndSeatReplies(t *testing.T) {
	useTempRoot(t)
	c := sampleCouncil("c1", `D:\p`)
	c.Proposals = append(c.Proposals, CouncilProposal{Id: "P2", Author: "ux", Title: "Held", Argument: "a", Draft: DraftHeld})
	c.Replies = append(c.Replies,
		CouncilReply{Id: "r2", ProposalId: "P1", Author: "ux", Text: "because", Round: 2, Ts: 7},
		CouncilReply{Id: "r3", ProposalId: "P1", Author: "ux", Text: "dropped", Round: 2, Ts: 8, Draft: DraftDropped},
	)
	if err := Save(c); err != nil {
		t.Fatal(err)
	}
	if _, err := SetThumb("c1", "P1", ThumbLike); err != nil {
		t.Fatalf("SetThumb P1: %v", err)
	}
	if _, err := SetThumb("c1", "r2", ThumbDislike); err != nil {
		t.Fatalf("SetThumb r2: %v", err)
	}
	loaded, err := Load("c1")
	if err != nil {
		t.Fatal(err)
	}
	if loaded.Proposals[0].Thumb != ThumbLike || loaded.Replies[1].Thumb != ThumbDislike {
		t.Fatalf("thumbs = P1 %q, r2 %q, want like and dislike", loaded.Proposals[0].Thumb, loaded.Replies[1].Thumb)
	}

	// changing one's mind replaces it; an empty thumb takes it back
	if _, err := SetThumb("c1", "P1", ThumbDislike); err != nil {
		t.Fatal(err)
	}
	if _, err := SetThumb("c1", "r2", ""); err != nil {
		t.Fatal(err)
	}
	loaded, _ = Load("c1")
	if loaded.Proposals[0].Thumb != ThumbDislike || loaded.Replies[1].Thumb != "" {
		t.Fatalf("after the change: P1 %q, r2 %q, want dislike and none", loaded.Proposals[0].Thumb, loaded.Replies[1].Thumb)
	}
}

func TestSetThumbRefuses(t *testing.T) {
	useTempRoot(t)
	c := sampleCouncil("c1", `D:\p`)
	c.Proposals = append(c.Proposals, CouncilProposal{Id: "P2", Author: "ux", Title: "Held", Argument: "a", Draft: DraftHeld})
	c.Replies = append(c.Replies, CouncilReply{Id: "r2", ProposalId: "P1", Author: "ux", Text: "held", Round: 2, Draft: DraftHeld})
	if err := Save(c); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct{ item, thumb, why string }{
		{"P1", "love", "an unknown word"},
		{"P1", "Like", "a word in the wrong case"},
		{"r1", ThumbLike, "the person's own reply"},
		{"P2", ThumbLike, "a held idea"},
		{"r2", ThumbLike, "a held reply"},
		{"P9", ThumbLike, "an idea the council does not have"},
	} {
		if _, err := SetThumb("c1", tc.item, tc.thumb); err == nil {
			t.Errorf("SetThumb(%s, %q) = nil, want a refusal for %s", tc.item, tc.thumb, tc.why)
		}
	}
	loaded, err := Load("c1")
	if err != nil {
		t.Fatal(err)
	}
	for _, p := range loaded.Proposals {
		if p.Thumb != "" {
			t.Errorf("a refused thumb left %s with %q", p.Id, p.Thumb)
		}
	}
	for _, r := range loaded.Replies {
		if r.Thumb != "" {
			t.Errorf("a refused thumb left %s with %q", r.Id, r.Thumb)
		}
	}
	if _, err := SetThumb("nope", "P1", ThumbLike); !errors.Is(err, fs.ErrNotExist) {
		t.Errorf("SetThumb of a missing council = %v, want fs.ErrNotExist", err)
	}
}

// finalPickCouncil is a saved council with a sent idea (P1), a held idea (P2), a sent seat reply (r2), a dropped one
// (r3) and a held one (r4) beside the person's own reply (r1).
func finalPickCouncil(t *testing.T) {
	t.Helper()
	c := sampleCouncil("c1", `D:\p`)
	c.Proposals = append(c.Proposals, CouncilProposal{Id: "P2", Author: "ux", Title: "Held", Argument: "a", Draft: DraftHeld})
	c.Replies = append(c.Replies,
		CouncilReply{Id: "r2", ProposalId: "P1", Author: "ux", Text: "because", Round: 2, Ts: 7},
		CouncilReply{Id: "r3", ProposalId: "P1", Author: "ux", Text: "dropped", Round: 2, Ts: 8, Draft: DraftDropped},
		CouncilReply{Id: "r4", ProposalId: "P1", Author: "ux", Text: "held", Round: 2, Ts: 9, Draft: DraftHeld},
	)
	if err := Save(c); err != nil {
		t.Fatal(err)
	}
}

func TestSetFinalPickPinsReplacesAndUnpins(t *testing.T) {
	useTempRoot(t)
	tickClock(t)
	finalPickCouncil(t)
	before, err := Load("c1")
	if err != nil {
		t.Fatal(err)
	}
	if before.FinalPick != "" {
		t.Fatalf("a council with no pin has FinalPick %q", before.FinalPick)
	}

	// each change reaches the file, returns the saved council and leaves Updated (a no-summary council's ended time) alone
	for _, step := range []struct{ item, want, what string }{
		{"P1", "P1", "pinning a sent idea"},
		{"r2", "r2", "pinning a sent seat reply replaces the idea"},
		{"P1", "P1", "pinning the idea again replaces the reply"},
		{"", "", "an empty item unpins"},
		{"", "", "unpinning when nothing is pinned"},
	} {
		got, err := SetFinalPick("c1", step.item)
		if err != nil {
			t.Fatalf("%s: SetFinalPick(%q): %v", step.what, step.item, err)
		}
		if got.FinalPick != step.want {
			t.Errorf("%s: returned FinalPick %q, want %q", step.what, got.FinalPick, step.want)
		}
		saved, err := Load("c1")
		if err != nil {
			t.Fatal(err)
		}
		if saved.FinalPick != step.want {
			t.Errorf("%s: saved FinalPick %q, want %q", step.what, saved.FinalPick, step.want)
		}
		if saved.Updated != before.Updated || got.Updated != before.Updated {
			t.Errorf("%s moved Updated from %d to %d (returned %d): a pin is no change to the council", step.what, before.Updated, saved.Updated, got.Updated)
		}
	}

	// the pin is no thumb, and it touches nothing else of the council
	saved, _ := Load("c1")
	if saved.Pinned != 0 || saved.Proposals[0].Thumb != "" || saved.Replies[1].Thumb != "" {
		t.Errorf("a final pick changed Pinned %d or a thumb (%q, %q)", saved.Pinned, saved.Proposals[0].Thumb, saved.Replies[1].Thumb)
	}
	if saved.Feature != before.Feature || saved.Summary == nil || len(saved.Proposals) != 2 || len(saved.Replies) != 4 {
		t.Errorf("a final pick changed more than itself: %+v", saved)
	}
}

func TestSetFinalPickRefuses(t *testing.T) {
	useTempRoot(t)
	tickClock(t)
	finalPickCouncil(t)
	if _, err := SetFinalPick("c1", "P1"); err != nil {
		t.Fatal(err)
	}
	before, err := Load("c1")
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct{ item, why string }{
		{"r1", "the person's own reply"},
		{"P2", "a held idea"},
		{"r3", "a dropped reply"},
		{"r4", "a held reply"},
		{"P9", "an idea the council does not have"},
		{"r9", "a reply the council does not have"},
		{"P1 ", "an id with a trailing space"},
	} {
		if _, err := SetFinalPick("c1", tc.item); err == nil {
			t.Errorf("SetFinalPick(%q) = nil, want a refusal for %s", tc.item, tc.why)
		}
		saved, err := Load("c1")
		if err != nil {
			t.Fatal(err)
		}
		if saved.FinalPick != "P1" {
			t.Errorf("a refused pick of %s (%s) left FinalPick %q, want the earlier P1", tc.item, tc.why, saved.FinalPick)
		}
		if saved.Updated != before.Updated {
			t.Errorf("a refused pick of %s (%s) moved Updated from %d to %d", tc.item, tc.why, before.Updated, saved.Updated)
		}
	}
	if _, err := SetFinalPick("nope", "P1"); !errors.Is(err, fs.ErrNotExist) {
		t.Errorf("SetFinalPick of a missing council = %v, want fs.ErrNotExist", err)
	}
}
