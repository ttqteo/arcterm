// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package council

import (
	"encoding/json"
	"reflect"
	"slices"
	"sort"
	"strings"
	"testing"
	"unicode/utf8"
)

// fillCouncilFields sets every exported field of v (and what it holds) to a non-zero value: strings, numbers and bools
// to one, a slice or map to one element, a pointer to a filled value. depth bounds a type that holds itself.
func fillCouncilFields(v reflect.Value, depth int) {
	if depth > 8 {
		return
	}
	switch v.Kind() {
	case reflect.String:
		v.SetString("x")
	case reflect.Bool:
		v.SetBool(true)
	case reflect.Int, reflect.Int8, reflect.Int16, reflect.Int32, reflect.Int64:
		v.SetInt(1)
	case reflect.Uint, reflect.Uint8, reflect.Uint16, reflect.Uint32, reflect.Uint64:
		v.SetUint(1)
	case reflect.Float32, reflect.Float64:
		v.SetFloat(1)
	case reflect.Pointer:
		v.Set(reflect.New(v.Type().Elem()))
		fillCouncilFields(v.Elem(), depth+1)
	case reflect.Slice:
		s := reflect.MakeSlice(v.Type(), 1, 1)
		fillCouncilFields(s.Index(0), depth+1)
		v.Set(s)
	case reflect.Map:
		m := reflect.MakeMap(v.Type())
		k := reflect.New(v.Type().Key()).Elem()
		fillCouncilFields(k, depth+1)
		e := reflect.New(v.Type().Elem()).Elem()
		fillCouncilFields(e, depth+1)
		m.SetMapIndex(k, e)
		v.Set(m)
	case reflect.Struct:
		for i := 0; i < v.NumField(); i++ {
			if v.Type().Field(i).IsExported() {
				fillCouncilFields(v.Field(i), depth+1)
			}
		}
	}
}

func briefKeys(t *testing.T, raw []byte) []string {
	t.Helper()
	var m map[string]json.RawMessage
	if err := json.Unmarshal(raw, &m); err != nil {
		t.Fatalf("decoding %s: %v", raw, err)
	}
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	return keys
}

func briefWords(s string) []string {
	w := strings.Fields(s)
	sort.Strings(w)
	return w
}

// What a brief council carries, key by key. A list row is a council with its bodies cut, so a new field on Council,
// CouncilProposal, CouncilReply, CouncilSummary or CouncilDirection fails TestCouncilBriefCarriesTheListFields until its
// author decides in Brief (brief.go) whether the list carries it. A key kept as "" (a field with no omitempty) is a
// body Brief cut: the type has no way to leave it out.
const (
	briefCouncilKeys = `id project feature question files screenshots group mode modewhy queuedafter harness repeatof
repeatwhy repeatevidence bench docpath rating ratedat pinned finalpick ranms runstarted experts pauseafterround1 rounds
sessionid byagent draftmode state round error proposals replies picks summary memory activity failed skips retries stats
tokens calls started created updated lang snapshot briefs`
	briefProposalKeys  = `id author title argument ts withdrawn cut wild draft edited thumb label checker zone`
	briefReplyKeys     = `id proposalid parentid author stance revised withdraws builds text to tools answered round ts draft edited thumb routed label`
	briefSummaryKeys   = `text directions outcomes answer at`
	briefDirectionKeys = `rank title reasoning from stances agreed kind`
)

func TestCouncilBriefCarriesTheListFields(t *testing.T) {
	var c Council
	fillCouncilFields(reflect.ValueOf(&c).Elem(), 0)
	if len(c.Timeline) == 0 || len(c.Figures) == 0 || len(c.FigureRelations) == 0 || len(c.Zones) == 0 || c.RepeatDoc == "" ||
		len(c.Proposals) == 0 || len(c.Replies) == 0 || c.Summary == nil || len(c.Summary.Directions) == 0 ||
		len(c.Summary.Kept) == 0 || len(c.Summary.Asks) == 0 {
		t.Fatalf("the fill left a field empty: %+v", c)
	}
	before, err := json.Marshal(&c)
	if err != nil {
		t.Fatalf("encoding the council: %v", err)
	}

	brief := Brief(&c)
	if brief == nil || brief == &c {
		t.Fatalf("Brief = %p, want a new council (the input is %p)", brief, &c)
	}
	raw, err := json.Marshal(brief)
	if err != nil {
		t.Fatalf("encoding the brief: %v", err)
	}
	const hint = "a field was added to (or removed from) council.%s: decide in Brief (brief.go) whether the council list carries " +
		"it, and say so in %s"
	if got, want := briefKeys(t, raw), briefWords(briefCouncilKeys); !slices.Equal(got, want) {
		t.Fatalf(hint+"\n got  %v\n want %v", "Council", "briefCouncilKeys", got, want)
	}
	var row struct {
		Proposals []json.RawMessage `json:"proposals"`
		Replies   []json.RawMessage `json:"replies"`
		Summary   json.RawMessage   `json:"summary"`
	}
	if err := json.Unmarshal(raw, &row); err != nil || len(row.Proposals) != 1 || len(row.Replies) != 1 || row.Summary == nil {
		t.Fatalf("decoding the brief: %v, %d proposals, %d replies, summary %s", err, len(row.Proposals), len(row.Replies), row.Summary)
	}
	if got, want := briefKeys(t, row.Proposals[0]), briefWords(briefProposalKeys); !slices.Equal(got, want) {
		t.Fatalf(hint+"\n got  %v\n want %v", "CouncilProposal", "briefProposalKeys", got, want)
	}
	if got, want := briefKeys(t, row.Replies[0]), briefWords(briefReplyKeys); !slices.Equal(got, want) {
		t.Fatalf(hint+"\n got  %v\n want %v", "CouncilReply", "briefReplyKeys", got, want)
	}
	if got, want := briefKeys(t, row.Summary), briefWords(briefSummaryKeys); !slices.Equal(got, want) {
		t.Fatalf(hint+"\n got  %v\n want %v", "CouncilSummary", "briefSummaryKeys", got, want)
	}
	var sum struct {
		Directions []json.RawMessage `json:"directions"`
	}
	if err := json.Unmarshal(row.Summary, &sum); err != nil || len(sum.Directions) != 1 {
		t.Fatalf("decoding the brief's summary: %v, %d directions", err, len(sum.Directions))
	}
	if got, want := briefKeys(t, sum.Directions[0]), briefWords(briefDirectionKeys); !slices.Equal(got, want) {
		t.Fatalf(hint+"\n got  %v\n want %v", "CouncilDirection", "briefDirectionKeys", got, want)
	}

	// the brief builds new values: council.List returns shared cached councils, which no caller may modify
	if after, _ := json.Marshal(&c); string(after) != string(before) {
		t.Fatalf("Brief changed the council it was given:\n before %s\n after  %s", before, after)
	}
	if &brief.Proposals[0] == &c.Proposals[0] || &brief.Replies[0] == &c.Replies[0] || brief.Summary == c.Summary ||
		&brief.Summary.Directions[0] == &c.Summary.Directions[0] {
		t.Fatal("the brief shares a proposal, a reply, the summary or a direction with the council it was cut from")
	}
}

// The brief of a council with 100 KB of text across the four bodies a list never draws fits a small budget: that is the
// point of the list (spec decision 6).
func TestCouncilBriefStaysSmall(t *testing.T) {
	body := func(n int) string { return strings.Repeat("a long argument with some words in it. ", n/38+1)[:n] }
	c := &Council{Id: "c1", Project: "/p", Feature: "Pick a cache", State: StateDone, Round: 3, Created: 1, Updated: 2,
		Experts: []CouncilExpert{{Id: "ux", Name: "UX"}, {Id: "ram", Name: "RAM"}, {Id: "lead", Name: "Lead", Coordinator: true}}}
	for i := range 10 {
		c.Proposals = append(c.Proposals, CouncilProposal{Id: "P" + string(rune('1'+i)), Author: "ux", Title: "An idea", Argument: body(3000),
			Evidence: []CouncilEvidence{{Ref: "a.go:1", Quote: body(300)}}, Ts: int64(i + 10)})
		c.Replies = append(c.Replies, CouncilReply{Id: "r" + string(rune('1'+i)), ProposalId: "P1", Author: "ram", Stance: StanceAccept,
			Text: body(2000), Round: 2, Ts: int64(i + 20)})
	}
	c.Summary = &CouncilSummary{Text: body(20000), At: 99, Answer: "Use Redis.",
		Directions: []CouncilDirection{{Rank: 1, Title: "Redis", Reasoning: body(4000), From: []string{"P1"}, Stances: map[string]CouncilStance{"ux": StanceAccept}}},
		Outcomes:   map[string]string{"P1": "Direction 1"}}
	c.Timeline = map[string][]CouncilStep{"ux": nil, "ram": nil}
	for id := range c.Timeline {
		for i := range MaxTimelineSteps {
			c.Timeline[id] = append(c.Timeline[id], CouncilStep{Ts: int64(i), Kind: StepRead, Target: body(60) + id, Result: "3 matches"})
		}
	}
	whole, _ := json.Marshal(c)
	if len(whole) < 100_000 {
		t.Fatalf("the test council is %d bytes, want 100 KB or more", len(whole))
	}
	raw, err := json.Marshal(Brief(c))
	if err != nil {
		t.Fatalf("encoding the brief: %v", err)
	}
	if len(raw) >= 8*1024 {
		t.Errorf("the brief of a %d-byte council is %d bytes, want under 8 KB", len(whole), len(raw))
	}
}

// What the council list's readers use survives the cut: the tree row (state, seats, held drafts, the newest message's
// time), the toast (answer, the start of the text), Project history's peek (each direction's rank and title).
func TestCouncilBriefKeepsWhatRowsRead(t *testing.T) {
	answer := strings.Repeat("an answer that is long. ", 400) // 9,600 bytes: kept whole
	c := &Council{Id: "c1", Feature: "F", Experts: []CouncilExpert{{Id: "ux", Name: "UX"}}, State: StateRunning,
		Proposals: []CouncilProposal{{Id: "P1", Author: "ux", Title: "T", Argument: "A", Ts: 7, Draft: DraftHeld, Withdrawn: true}},
		Replies:   []CouncilReply{{Id: "r1", ProposalId: "P1", Author: "ux", Text: "R", Ts: 9, Stance: StanceAccept, Draft: DraftHeld, Round: 2}},
		Activity:  map[string]CouncilActivity{"ux": {Text: "Reading"}},
		Failed:    map[string]CouncilFailure{"ux": {Round: 1, Error: "e"}},
		Summary: &CouncilSummary{Text: "t", At: 11, Answer: answer, Outcomes: map[string]string{"P1": "Direction 1"},
			Directions: []CouncilDirection{{Rank: 2, Title: "Second", Reasoning: "why"}, {Rank: 1, Title: "First", Reasoning: "why", Agreed: true}}}}
	b := Brief(c)
	if b.Id != "c1" || b.Feature != "F" || b.State != StateRunning || len(b.Experts) != 1 || b.Experts[0].Name != "UX" {
		t.Errorf("the brief lost a council field: %+v", b)
	}
	p, r := b.Proposals[0], b.Replies[0]
	if p.Id != "P1" || p.Author != "ux" || p.Ts != 7 || p.Draft != DraftHeld || !p.Withdrawn || p.Title != "" || p.Argument != "" {
		t.Errorf("the brief's proposal = %+v, want id, author, ts and flags with no text", p)
	}
	if r.Id != "r1" || r.ProposalId != "P1" || r.Author != "ux" || r.Ts != 9 || r.Stance != StanceAccept || r.Draft != DraftHeld ||
		r.Round != 2 || r.Text != "" {
		t.Errorf("the brief's reply = %+v, want ids, stance, round, ts and draft with no text", r)
	}
	if b.Activity["ux"].Text != "Reading" || b.Failed["ux"].Error != "e" {
		t.Errorf("the brief lost activity or failed: %+v %+v", b.Activity, b.Failed)
	}
	s := b.Summary
	if s.At != 11 || s.Answer != answer || s.Outcomes["P1"] != "Direction 1" {
		t.Errorf("the brief's summary = at %d, answer %d bytes, outcomes %v", s.At, len(s.Answer), s.Outcomes)
	}
	if len(s.Directions) != 2 || s.Directions[0].Rank != 2 || s.Directions[0].Title != "Second" || s.Directions[1].Title != "First" ||
		!s.Directions[1].Agreed || s.Directions[0].Reasoning != "" {
		t.Errorf("the brief's directions = %+v, want every direction's rank and title and no reasoning", s.Directions)
	}
}

func TestCouncilBriefCutsTheSummaryTextByRunes(t *testing.T) {
	// byte 1,000 of this text falls inside a three-byte rune
	long := "a" + strings.Repeat("ạ", 1200)
	for _, tc := range []struct {
		name, text string
		wantRunes  int
	}{
		{"empty", "", 0},
		{"short", "Use Redis. It is faster.", 24},
		{"exactly the cap", strings.Repeat("é", 1000), 1000},
		{"one over", strings.Repeat("é", 1001), 1000},
		{"mid-rune byte", long, 1000},
	} {
		c := &Council{Id: "c", Summary: &CouncilSummary{Text: tc.text, At: 1}}
		got := Brief(c).Summary.Text
		if !utf8.ValidString(got) || utf8.RuneCountInString(got) != tc.wantRunes || !strings.HasPrefix(tc.text, got) {
			t.Errorf("%s: brief text has %d runes (valid %v), want the first %d of the %d-rune text",
				tc.name, utf8.RuneCountInString(got), utf8.ValidString(got), tc.wantRunes, utf8.RuneCountInString(tc.text))
		}
		if c.Summary.Text != tc.text {
			t.Errorf("%s: Brief changed the summary text it was given", tc.name)
		}
	}
}

func TestCouncilBriefOfNothingAndOfACouncilWithNoSummary(t *testing.T) {
	if Brief(nil) != nil {
		t.Error("Brief(nil) should be nil")
	}
	b := Brief(&Council{Id: "c1", Feature: "F"})
	if b.Summary != nil || b.Proposals != nil || b.Replies != nil {
		t.Errorf("a council with no summary, proposals or replies briefs to %+v, want them left nil", b)
	}
}
