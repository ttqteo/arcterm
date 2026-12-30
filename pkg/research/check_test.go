// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package research

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

const (
	limitSetA   = "Phải ghi rõ là chỉ thấy ở bộ A"
	limitSets   = "Mới có hai bộ dữ liệu"
	ruleText    = "**1.** Một câu đạt khi p không quá 0,05."
	allowedText = "với bộ dữ liệu thứ hai, chưa thấy cách xếp mới trả lời đúng nhiều câu hơn"

	overClaim = "The set solves 52 cases and the baseline 41."
	fineClaim = "On dataset A the set solves more cases."
)

type checkFixture struct {
	t      *testing.T
	root   string
	ledger *wshrpc.ResearchLedger
}

func (f *checkFixture) write(rel, text string) string {
	f.t.Helper()
	path := filepath.Join(f.root, rel)
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		f.t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(text), 0o644); err != nil {
		f.t.Fatal(err)
	}
	return path
}

func (f *checkFixture) addPaper(rel, text string) {
	f.ledger.Papers = append(f.ledger.Papers, wshrpc.ResearchPaper{Path: rel, Abs: f.write(rel, text)})
}

func newCheckFixture(t *testing.T) *checkFixture {
	f := &checkFixture{t: t, root: t.TempDir()}
	entry := func(id string) wshrpc.ResearchExperiment {
		return wshrpc.ResearchExperiment{Id: id, Title: "Title " + id, Errors: []string{}}
	}
	first := entry("12.40")
	first.Questions = []wshrpc.ResearchQuestion{{Ask: "Bản đầu hơn bản gốc", Result: "met", Numbers: "52 và 41 câu"}}
	first.Limits = []wshrpc.ResearchLimit{{Text: limitSetA, From: "12.41"}}
	first.Conclusion = []wshrpc.ResearchPassage{{Where: "PREREG.md 12.40, part 9", Text: "Cách xếp mới đúng nhiều hơn."}}
	second := entry("12.41")
	second.Questions = []wshrpc.ResearchQuestion{{Ask: "Cách xếp mới so với cách cũ", Result: "not_met", Rule: "Một câu đạt khi p không quá 0,05", Allowed: allowedText}}
	second.Limits = []wshrpc.ResearchLimit{{Text: limitSets}, {Text: limitSetA, AppliesTo: []string{"12.40"}}}
	second.Conclusion = []wshrpc.ResearchPassage{{Where: "PREREG.md 12.41, part 22", Text: "Không đạt."}}
	second.Rule = []wshrpc.ResearchPassage{{Where: "PREREG.md 12.41, part 1", Text: "Rule now reworded.", SignedText: ruleText}}
	second.Forbidden = []wshrpc.ResearchPassage{{Where: "PREREG.md 12.41, part 11", Text: "Không viết: cách xếp mới luôn hơn."}}
	pending := entry("12.45")
	pending.Pending = true
	pending.Questions = []wshrpc.ResearchQuestion{{Ask: "Bản sau hơn bản đầu", Result: "pending"}}
	broken := entry("12.35")
	broken.Questions = []wshrpc.ResearchQuestion{{Ask: "hỏng", Result: "met"}}
	broken.Conclusion = []wshrpc.ResearchPassage{{Where: "commit abc1234", Error: "no such commit"}}
	broken.Errors = []string{"conclusion: no such commit"}
	f.ledger = &wshrpc.ResearchLedger{
		Root:        f.root,
		File:        f.write(".arc/research.yaml", "experiments: []\n"),
		Experiments: []wshrpc.ResearchExperiment{first, second, pending, broken},
		Papers:      []wshrpc.ResearchPaper{},
	}
	f.addPaper("paper.md", "# Results\n\n"+overClaim+"\n\n"+fineClaim+" Generation two already wins.\n")
	return f
}

// idOf is the id the prompt gave the text: the last [tN] before it.
func idOf(t *testing.T, prompt, text string) string {
	t.Helper()
	at := strings.Index(prompt, text)
	if at < 0 {
		t.Fatalf("the prompt lacks %q", text)
	}
	ids := regexp.MustCompile(`\[(t\d+)\]`).FindAllStringSubmatch(prompt[:at], -1)
	if len(ids) == 0 {
		t.Fatalf("no id before %q", text)
	}
	return ids[len(ids)-1][1]
}

type item struct {
	Quote   string `json:"quote"`
	Entry   string `json:"entry"`
	Breaks  string `json:"breaks,omitempty"`
	Missing string `json:"missing,omitempty"`
}

func reply(reported, fine []item) string {
	raw, _ := json.Marshal(map[string][]item{"reported": append([]item{}, reported...), "fine": append([]item{}, fine...)})
	return "Here it is.\n" + string(raw)
}

// answering is a runner that answers with what build makes of the prompt.
func answering(build func(prompt string) string) Runner {
	return func(_ context.Context, _, prompt string) (string, error) { return build(prompt), nil }
}

func openChecks(t *testing.T, path string, run Runner) *Checks {
	t.Helper()
	c, err := OpenChecks(path, run, time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	return c
}

// run starts a check and waits for its end.
func (f *checkFixture) run(c *Checks, paper string) {
	f.t.Helper()
	if err := c.Start(f.ledger, paper); err != nil {
		f.t.Fatal(err)
	}
	waitCheck(c, f.root, paper)
}

func waitCheck(c *Checks, root, paper string) {
	c.mu.Lock()
	fl := c.flights[checkKey(root, paper)]
	c.mu.Unlock()
	if fl != nil {
		<-fl.done
	}
}

func (f *checkFixture) fill(c *Checks, i int) wshrpc.ResearchPaper {
	ledger := *f.ledger
	ledger.Papers = append([]wshrpc.ResearchPaper{}, f.ledger.Papers...)
	c.Fill(&ledger)
	return ledger.Papers[i]
}

func overAgainst(t *testing.T, against string) Runner {
	return answering(func(prompt string) string {
		return reply([]item{{Quote: "52 cases", Entry: "12.40", Breaks: idOf(t, prompt, against), Missing: "không nói bộ A"}},
			[]item{{Quote: "set solves more cases", Entry: "12.41"}})
	})
}

func storePath(t *testing.T) string {
	return filepath.Join(t.TempDir(), "checks.json")
}

func TestCheckReportedAndFine(t *testing.T) {
	f := newCheckFixture(t)
	var prompt, cwd string
	c := openChecks(t, storePath(t), func(ctx context.Context, dir, p string) (string, error) {
		prompt, cwd = p, dir
		return overAgainst(t, limitSetA)(ctx, dir, p)
	})
	before := c.Version(f.root)
	f.run(c, "paper.md")
	paper := f.fill(c, 0)

	if cwd != f.root {
		t.Errorf("cwd %q", cwd)
	}
	for _, want := range []string{overClaim, "52 và 41 câu", "Cách xếp mới đúng nhiều hơn.", limitSetA, limitSets,
		"Một câu đạt khi p không quá 0,05", ruleText, allowedText, "Không viết: cách xếp mới luôn hơn.", "Không đạt."} {
		if !strings.Contains(prompt, want) {
			t.Errorf("the prompt lacks %q", want)
		}
	}
	for _, unwanted := range []string{"# Results", "Rule now reworded.", "12.35", "hỏng"} {
		if strings.Contains(prompt, unwanted) {
			t.Errorf("the prompt holds %q", unwanted)
		}
	}
	if paper.Running || paper.LastEnd != "" || paper.Result == nil {
		t.Fatalf("paper %+v", paper)
	}
	res := paper.Result
	if res.Model != checkModel || res.StartTs == 0 || res.EndTs < res.StartTs || res.LeftOut != 0 {
		t.Errorf("result %+v", res)
	}
	if !reflect.DeepEqual(res.Skipped, []string{"12.35"}) || len(res.Changed) != 0 || res.Changed == nil || res.NotRead == nil {
		t.Errorf("skipped %v, changed %#v, notread %#v", res.Skipped, res.Changed, res.NotRead)
	}
	if len(res.Sentences) != 2 {
		t.Fatalf("sentences %+v", res.Sentences)
	}
	got := res.Sentences[0]
	if got.Key == "" {
		t.Error("no key")
	}
	want := wshrpc.ResearchSentence{Key: got.Key, Quote: overClaim, Line: 3, RestsOn: "12.40", Breaks: "12.41",
		AgainstKind: "limit", Against: limitSetA, Missing: "không nói bộ A"}
	if got != want {
		t.Errorf("reported %+v\nwant %+v", got, want)
	}
	fine := res.Sentences[1]
	wantFine := wshrpc.ResearchSentence{Key: fine.Key, Quote: fineClaim, Line: 5, Fine: true, RestsOn: "12.41"}
	if fine != wantFine {
		t.Errorf("fine %+v\nwant %+v", fine, wantFine)
	}
	if c.Version(f.root) == before {
		t.Error("the version did not move")
	}
}

func TestCheckLeftOut(t *testing.T) {
	f := newCheckFixture(t)
	c := openChecks(t, storePath(t), answering(func(prompt string) string {
		id := idOf(t, prompt, limitSets)
		return reply([]item{
			{Quote: "a sentence the paper does not hold", Entry: "12.40", Breaks: id},
			{Quote: "52 cases", Entry: "99.9", Breaks: id},
			{Quote: "52 cases", Entry: "12.35", Breaks: id},
			{Quote: "52 cases", Entry: "12.40", Breaks: "t999"},
			{Quote: "52 cases", Entry: "12.40", Breaks: id},
			{Quote: "the baseline 41", Entry: "12.40", Breaks: id}, // the same sentence and text: counted once
		}, []item{
			{Quote: "nowhere at all", Entry: "12.40"},
			{Quote: "52 cases", Entry: "12.40"}, // reported, so not fine
		})
	}))
	f.run(c, "paper.md")
	res := f.fill(c, 0).Result
	if res.LeftOut != 5 {
		t.Errorf("leftout %d", res.LeftOut)
	}
	if len(res.Sentences) != 1 || res.Sentences[0].Fine || res.Sentences[0].Breaks != "12.41" {
		t.Errorf("sentences %+v", res.Sentences)
	}
}

func TestCheckPending(t *testing.T) {
	f := newCheckFixture(t)
	c := openChecks(t, storePath(t), answering(func(prompt string) string {
		return reply([]item{{Quote: "Generation two already wins.", Entry: "12.45",
			Breaks: idOf(t, prompt, `"Bản sau hơn bản đầu" has no result yet`)}}, nil)
	}))
	f.run(c, "paper.md")
	res := f.fill(c, 0).Result
	if len(res.Sentences) != 1 {
		t.Fatalf("sentences %+v", res.Sentences)
	}
	if s := res.Sentences[0]; s.AgainstKind != "pending" || s.Breaks != "12.45" || s.Against != `"Bản sau hơn bản đầu" has no result yet` {
		t.Errorf("sentence %+v", s)
	}
}

func TestCheckBadReply(t *testing.T) {
	for _, bad := range []string{"I could not read it.", "{}", `{"answer": "none"}`} {
		f := newCheckFixture(t)
		c := openChecks(t, storePath(t), answering(func(string) string { return bad }))
		f.run(c, "paper.md")
		if p := f.fill(c, 0); p.LastEnd != "failed" || p.LastError == "" || p.LastEndTs == 0 || p.Result != nil {
			t.Errorf("%q: %+v", bad, p)
		}
	}
}

func TestCheckTexQuoteWithSingleBackslash(t *testing.T) {
	f := newCheckFixture(t)
	f.addPaper("main.tex", "All \\NanaTotal cases are solved.\n")
	c := openChecks(t, storePath(t), answering(func(prompt string) string {
		return `{"reported":[],"fine":[{"quote":"All \NanaTotal cases","entry":"12.40"}]}`
	}))
	f.run(c, "main.tex")
	res := f.fill(c, 1).Result
	if res == nil || len(res.Sentences) != 1 || res.LeftOut != 0 {
		t.Fatalf("result %+v", res)
	}
}
