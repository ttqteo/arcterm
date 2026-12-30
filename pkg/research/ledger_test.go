// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package research

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/gitinfo"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

func ledgerGit(t *testing.T, dir, date string, args ...string) string {
	t.Helper()
	cmd := exec.Command("git", append([]string{"-C", dir, "-c", "core.autocrlf=false"}, args...)...)
	cmd.Env = append(os.Environ(), "GIT_AUTHOR_NAME=t", "GIT_AUTHOR_EMAIL=t@t", "GIT_COMMITTER_NAME=t",
		"GIT_COMMITTER_EMAIL=t@t", "GIT_AUTHOR_DATE="+date, "GIT_COMMITTER_DATE="+date)
	out, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("git %v: %v\n%s", args, err, out)
	}
	return strings.TrimSpace(string(out))
}

func ledgerWrite(t *testing.T, root, name, content string) {
	t.Helper()
	path := filepath.Join(root, filepath.FromSlash(name))
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}

// ledgerCommit commits everything at a local time of day and answers the short hash.
func ledgerCommit(t *testing.T, root string, at time.Time, message string) string {
	t.Helper()
	date := at.Format(time.RFC3339)
	ledgerGit(t, root, date, "add", "-A")
	ledgerGit(t, root, date, "commit", "-q", "--allow-empty", "-m", message)
	return ledgerGit(t, root, date, "rev-parse", "--short=9", "HEAD")
}

func ledgerRepo(t *testing.T) string {
	t.Helper()
	root := t.TempDir()
	ledgerGit(t, root, "", "init", "-q", "-b", "main")
	return root
}

func ledgerRead(t *testing.T, r *Reader, root string) (*wshrpc.ResearchLedger, []string) {
	t.Helper()
	ledger, files, err := r.Read(context.Background(), root)
	if err != nil {
		t.Fatal(err)
	}
	return ledger, files
}

func ledgerEntryByID(t *testing.T, ledger *wshrpc.ResearchLedger, id string) wshrpc.ResearchExperiment {
	t.Helper()
	for _, e := range ledger.Experiments {
		if e.Id == id {
			return e
		}
	}
	t.Fatalf("no entry %q in %+v", id, ledger.Experiments)
	return wshrpc.ResearchExperiment{}
}

func ledgerHas(errs []string, want string) bool {
	return slices.ContainsFunc(errs, func(e string) bool { return strings.Contains(e, want) })
}

var (
	ledgerSignedAt = time.Date(2026, 12, 25, 14, 57, 0, 0, time.Local)
	ledgerResultAt = time.Date(2026, 12, 26, 9, 0, 0, 0, time.Local)
)

const ledgerRule = "### 12.41 Second model\n\n" +
	"**1. Rule.** A question **passes** when p is at most 0,05.\n" +
	"May be written: with the second model, no difference was seen.\n\n" +
	"**11. Forbidden.** Do not say the set wins.\n"

// ledgerFixture is a repo with a rule signed in one commit and its result written in a later one.
func ledgerFixture(t *testing.T) (root, signed, result string) {
	t.Helper()
	root = ledgerRepo(t)
	ledgerWrite(t, root, "study/PREREG.md", ledgerRule)
	signed = ledgerCommit(t, root, ledgerSignedAt, "sign 12.41")
	ledgerWrite(t, root, "study/PREREG.md", ledgerRule+"\n**22. Result.** Not met.\n")
	result = ledgerCommit(t, root, ledgerResultAt, "Q1 not met\n\n61 and 58 cases.")
	ledgerWrite(t, root, "results/q.json", "{}")
	ledgerWrite(t, root, ".arc/research.yaml", `
experiments:
  - id: "12.41"
    title: Second model
    signed: `+signed+`
    questions:
      - ask: The new ranking against the baseline
        result: not_met
        numbers: "61 and 58 cases"
        rule: "A question passes when p is at most 0,05"
        allowed: "with the second model, no difference was seen"
    limits:
      - { text: "Seen on dataset A only", applies_to: ["12.40"] }
      - Only two datasets
    conclusion: { file: study/PREREG.md, section: "12.41", part: "22" }
    rule: { file: study/PREREG.md, section: "12.41", part: "1" }
    forbidden: { file: study/PREREG.md, section: "12.41", part: "11" }
    results: results/q.json
    labels: local/labels.json
  - id: "12.40"
    title: First model
    questions: [{ ask: Q1, result: met }]
    limits: [60 cases only]
    conclusion: { commit: `+result+` }
  - id: "12.42"
    title: A draft
    questions: [{ ask: Next, result: pending }]
papers: [paper/draft.html, paper/absent.tex, paper/notes.txt, ../outside.html]
`)
	ledgerWrite(t, root, "paper/draft.html", "<p>x</p>")
	ledgerWrite(t, root, "paper/notes.txt", "x")
	return root, signed, result
}

func TestLedgerRead(t *testing.T) {
	root, signed, result := ledgerFixture(t)
	ledger, files := ledgerRead(t, NewReader(), root)
	if ledger.Root != root || ledger.File != filepath.Join(root, ".arc", "research.yaml") || ledger.Missing || ledger.Error != "" {
		t.Fatalf("ledger = %+v", ledger)
	}
	if len(ledger.Experiments) != 3 || ledger.Gaps == nil || ledger.Problems == nil {
		t.Fatalf("ledger = %+v", ledger)
	}

	e := ledger.Experiments[0]
	if len(e.Errors) != 0 || e.Pending || e.RuleCheck != "unchanged" {
		t.Fatalf("12.41 = %+v", e)
	}
	if e.Signed == nil || !strings.HasPrefix(e.Signed.Hash, signed) || e.Signed.Subject != "sign 12.41" || e.Signed.Ts != ledgerSignedAt.UnixMilli() {
		t.Errorf("signed = %+v", e.Signed)
	}
	q := e.Questions[0]
	if len(q.Errors) != 0 || q.Result != "not_met" || q.Numbers != "61 and 58 cases" || q.Rule == "" || q.Allowed == "" {
		t.Errorf("question = %+v", q)
	}
	if want := (wshrpc.ResearchPassage{Where: "PREREG.md 12.41, part 22", File: "study/PREREG.md", Line: 8, EndLine: 8,
		Text: "**22. Result.** Not met."}); len(e.Conclusion) != 1 || e.Conclusion[0] != want {
		t.Errorf("conclusion = %+v", e.Conclusion)
	}
	if len(e.Rule) != 1 || e.Rule[0].SignedText != "" || e.Rule[0].Line != 3 || e.Rule[0].EndLine != 4 {
		t.Errorf("rule = %+v", e.Rule)
	}
	if len(e.Forbidden) != 1 || e.Forbidden[0].Text != "**11. Forbidden.** Do not say the set wins." {
		t.Errorf("forbidden = %+v", e.Forbidden)
	}
	if len(e.Limits) != 2 || e.Limits[0].From != "" || !slices.Equal(e.Limits[0].AppliesTo, []string{"12.40"}) || e.Limits[1].AppliesTo == nil {
		t.Errorf("limits = %+v", e.Limits)
	}
	if e.Results == nil || e.Results.Missing || e.Results.Abs != filepath.Join(root, "results", "q.json") {
		t.Errorf("results = %+v", e.Results)
	}
	if e.Labels == nil || !e.Labels.Missing || e.Labels.Path != "local/labels.json" {
		t.Errorf("labels = %+v", e.Labels)
	}
	if e.DayTs != ledgerSignedAt.UnixMilli() {
		t.Errorf("day = %d", e.DayTs)
	}

	other := ledger.Experiments[1]
	if len(other.Errors) != 0 || other.Signed != nil || other.RuleCheck != "" || other.DayTs != ledgerResultAt.UnixMilli() {
		t.Errorf("12.40 = %+v", other)
	}
	if len(other.Limits) != 2 || other.Limits[1].From != "12.41" || other.Limits[1].Text != "Seen on dataset A only" {
		t.Errorf("limits = %+v", other.Limits)
	}
	if c := other.Conclusion; len(c) != 1 || c[0].Commit != result || c[0].File != "" || c[0].Where != "commit "+result || c[0].Text != "Q1 not met\n\n61 and 58 cases." {
		t.Errorf("commit conclusion = %+v", c)
	}

	draft := ledger.Experiments[2]
	if len(draft.Errors) != 0 || !draft.Pending || draft.DayTs != 0 || draft.Conclusion == nil || draft.Limits == nil ||
		draft.Rule == nil || draft.Forbidden == nil || draft.Questions[0].Errors == nil || draft.Errors == nil {
		t.Errorf("draft = %+v", draft)
	}

	var papers []string
	for _, p := range ledger.Papers {
		papers = append(papers, p.Path+": "+p.Error)
	}
	want := []string{"paper/draft.html: ", "paper/absent.tex: the file is missing",
		"paper/notes.txt: not .html, .htm, .tex or .md", "../outside.html: the path leaves the project"}
	if !slices.Equal(papers, want) {
		t.Errorf("papers = %q", papers)
	}
	for _, name := range []string{".arc/research.yaml", "study/PREREG.md", "results/q.json", "local/labels.json",
		"paper/draft.html", "paper/absent.tex", "paper/notes.txt"} {
		if !slices.Contains(files, filepath.Join(root, filepath.FromSlash(name))) {
			t.Errorf("files lacks %s: %q", name, files)
		}
	}
	if slices.ContainsFunc(files, func(f string) bool { return strings.Contains(f, "outside") }) {
		t.Errorf("files leaves the root: %q", files)
	}
}

func TestLedgerReadSignedTextOnce(t *testing.T) {
	root, _, _ := ledgerFixture(t)
	r := NewReader()
	commits, atRef := 0, 0
	r.commit = func(ctx context.Context, cwd, rev string) (*gitinfo.CommitRecord, error) {
		commits++
		return gitinfo.ReadCommit(ctx, cwd, rev)
	}
	r.fileAt = func(ctx context.Context, cwd, ref, path string, max int64) (*gitinfo.FileContent, error) {
		atRef++
		return gitinfo.FileAtRef(ctx, cwd, ref, path, max)
	}
	first, _ := ledgerRead(t, r, root)
	if commits != 2 || atRef != 1 {
		t.Fatalf("first read: %d commits, %d files at a commit", commits, atRef)
	}
	second, _ := ledgerRead(t, r, root)
	if commits != 2 || atRef != 1 || second.Experiments[0].RuleCheck != "unchanged" || second.Experiments[0].Signed.Ts != first.Experiments[0].Signed.Ts {
		t.Fatalf("second read: %d commits, %d files at a commit, %+v", commits, atRef, second.Experiments[0])
	}
}

func TestLedgerRuleChanged(t *testing.T) {
	root, _, _ := ledgerFixture(t)
	// line ends and trailing spaces alone are no change
	ledgerWrite(t, root, "study/PREREG.md", strings.ReplaceAll(ledgerRule+"\n**22. Result.** Not met.\n", "\n", "  \r\n"))
	ledger, _ := ledgerRead(t, NewReader(), root)
	if e := ledger.Experiments[0]; e.RuleCheck != "unchanged" || e.Rule[0].SignedText != "" || len(e.Errors) != 0 {
		t.Fatalf("line ends: %+v", e)
	}
	ledgerWrite(t, root, "study/PREREG.md", strings.Replace(ledgerRule, "0,05", "0,10", 1)+"\n**22. Result.** Not met.\n")
	ledger, _ = ledgerRead(t, NewReader(), root)
	e := ledger.Experiments[0]
	if e.RuleCheck != "changed" || !strings.Contains(e.Rule[0].Text, "0,10") || !strings.Contains(e.Rule[0].SignedText, "0,05") {
		t.Fatalf("changed: %+v", e)
	}
	// the quote is looked up in the rule as signed, so it still holds
	if len(e.Questions[0].Errors) != 0 {
		t.Errorf("question = %+v", e.Questions[0])
	}
	// the passage gone now
	ledgerWrite(t, root, "study/PREREG.md", "### 12.41 Second model\n\n**22. Result.** Not met.\n\n**11. Forbidden.** x\n")
	ledger, _ = ledgerRead(t, NewReader(), root)
	e = ledger.Experiments[0]
	if e.RuleCheck != "unknown" || e.Rule[0].Error == "" || e.Rule[0].SignedText == "" || !ledgerHas(e.Errors, "no part 1") {
		t.Fatalf("gone: %+v", e)
	}
}

func TestLedgerSignedUnknown(t *testing.T) {
	root := ledgerRepo(t)
	ledgerWrite(t, root, "r.md", ledgerRule)
	at := ledgerCommit(t, root, ledgerSignedAt, "sign")
	ledgerWrite(t, root, ".arc/research.yaml", `
experiments:
  - { id: a, title: A, signed: "0123456789", questions: [{ ask: q, result: pending, rule: passes }], rule: { file: r.md, section: "12.41" } }
  - { id: b, title: B, signed: "--output=x", questions: [{ ask: q, result: pending }], rule: { file: r.md, section: "12.41" } }
  - { id: c, title: C, signed: `+at+`, questions: [{ ask: q, result: pending }] }
  - { id: d, title: D, signed: `+at+`, questions: [{ ask: q, result: pending }], rule: { file: r.md, section: "99" } }
  - { id: e, title: E, questions: [{ ask: q, result: pending }], conclusion: { commit: "--output=x" } }
  - { id: f, title: F, questions: [{ ask: q, result: pending }], conclusion: { commit: "0123456789" } }
`)
	r := NewReader()
	var revs []string
	r.commit = func(ctx context.Context, cwd, rev string) (*gitinfo.CommitRecord, error) {
		revs = append(revs, rev)
		return gitinfo.ReadCommit(ctx, cwd, rev)
	}
	ledger, _ := ledgerRead(t, r, root)
	for id, want := range map[string]string{"a": "0123456789", "b": "--output=x", "c": "no rule", "d": `"99"`} {
		e := ledgerEntryByID(t, ledger, id)
		if e.RuleCheck != "unknown" || e.Signed == nil || !ledgerHas(e.Errors, want) {
			t.Errorf("%s = %+v", id, e)
		}
		if id == "a" || id == "b" {
			if e.Signed.Ts != 0 || e.Signed.Hash != want {
				t.Errorf("%s signed = %+v", id, e.Signed)
			}
		}
	}
	// a rule that cannot be read as signed vouches for no quote
	if q := ledgerEntryByID(t, ledger, "a").Questions[0]; len(q.Errors) != 1 {
		t.Errorf("question = %+v", q)
	}
	for _, id := range []string{"e", "f"} {
		if e := ledgerEntryByID(t, ledger, id); len(e.Errors) == 0 || e.Conclusion[0].Error == "" {
			t.Errorf("%s = %+v", id, e)
		}
	}
	for _, id := range []string{"a", "f"} {
		e := ledgerEntryByID(t, ledger, id)
		if !ledgerHas(e.Errors, "there is no commit 0123456789 in this repository") || ledgerHas(e.Errors, "git log") {
			t.Errorf("%s errors = %q", id, e.Errors)
		}
	}
	if slices.Contains(revs, "--output=x") {
		t.Errorf("git was asked about %q", revs)
	}
	// a failure is not kept: the commit is asked about again
	n := len(revs)
	ledgerRead(t, r, root)
	if len(revs) <= n {
		t.Errorf("a commit that was not found was not asked about again: %q", revs)
	}
}

func TestLedgerBadEntries(t *testing.T) {
	root := ledgerRepo(t)
	ledgerWrite(t, root, "n.md", "# A\nbody words here\n")
	ledgerWrite(t, root, ".arc/research.yaml", `
experiments:
  - { id: ok, title: OK, questions: [{ ask: q, result: met, rule: not in it }], limits: [l], conclusion: { file: n.md }, rule: { file: n.md, section: A } }
  - { id: bare, questions: [] }
  - { title: no id, questions: [{ ask: q, result: met }] }
  - { id: ok, title: again, questions: [{ ask: q, result: pending }] }
  - { id: gone, title: G, questions: [{ ask: q, result: met, allowed: words }], limits: [l, { text: t, applies_to: [nope] }], conclusion: { file: absent.md }, read_on: yesterday }
  - { id: when, title: W, questions: [{ ask: q, result: pending }], read_on: "2026-12-26 09:33" }
`)
	ledger, files := ledgerRead(t, NewReader(), root)
	var ids []string
	for _, e := range ledger.Experiments {
		ids = append(ids, e.Id)
	}
	if want := []string{"ok", "bare", "#3", "ok (2)", "gone", "when"}; !slices.Equal(ids, want) {
		t.Fatalf("ids = %q, want %q", ids, want)
	}
	ok := ledgerEntryByID(t, ledger, "ok")
	if len(ok.Errors) != 0 || !ledgerHas(ok.Questions[0].Errors, "not in the rule") {
		t.Errorf("ok = %+v", ok)
	}
	for id, wants := range map[string][]string{
		"bare":   {"title", "question"},
		"#3":     {"no id", "title", "conclusion", "limit"},
		"ok (2)": {"already used"},
		"gone":   {"absent.md", `"nope"`, "read_on"},
	} {
		e := ledgerEntryByID(t, ledger, id)
		if e.Id == "#3" {
			wants = []string{"no id", "conclusion", "limit"}
		}
		for _, want := range wants {
			if !ledgerHas(e.Errors, want) {
				t.Errorf("%s: no error with %q in %q", id, want, e.Errors)
			}
		}
	}
	gone := ledgerEntryByID(t, ledger, "gone")
	if !ledgerHas(gone.Questions[0].Errors, "no rule") || gone.ReadOn != "" || gone.DayTs != 0 {
		t.Errorf("gone = %+v", gone)
	}
	if !slices.Contains(files, filepath.Join(root, "absent.md")) {
		t.Errorf("files = %q", files)
	}
	when := ledgerEntryByID(t, ledger, "when")
	if at := time.Date(2026, 12, 26, 9, 33, 0, 0, time.Local); when.ReadOn != "2026-12-26 09:33" || when.DayTs != at.UnixMilli() {
		t.Errorf("when = %+v", when)
	}
}

func TestLedgerMissingAndMalformed(t *testing.T) {
	root := t.TempDir()
	ledger, files := ledgerRead(t, NewReader(), root)
	file := filepath.Join(root, ".arc", "research.yaml")
	if !ledger.Missing || ledger.Root != root || ledger.File != file || ledger.Experiments == nil || ledger.Gaps == nil ||
		ledger.Problems == nil || ledger.Papers == nil || !slices.Equal(files, []string{file}) {
		t.Fatalf("missing = %+v, %q", ledger, files)
	}
	if ledger, _ := ledgerRead(t, NewReader(), filepath.Join(root, "no-such-folder")); !ledger.Missing {
		t.Errorf("no folder = %+v", ledger)
	}
	ledgerWrite(t, root, ".arc/research.yaml", "experiments:\n  - id: a\n    title: A\n  - id: b\n    title: B\n  - id: c\n   title: C\n  - id: d\n")
	ledger, files = ledgerRead(t, NewReader(), root)
	if ledger.Missing || !namesNoLine(ledger.Error) || ledger.ErrorLine != 7 || ledger.Experiments == nil || !slices.Equal(files, []string{file}) {
		t.Fatalf("malformed = %+v", ledger)
	}
}

func TestLedgerStaysInsideTheProject(t *testing.T) {
	outside := t.TempDir()
	ledgerWrite(t, outside, "secret.md", "# S\nsecret words\n")
	root := filepath.Join(outside, "project")
	ledgerWrite(t, root, ".arc/research.yaml", `
experiments:
  - { id: up, title: U, questions: [{ ask: q, result: pending }], conclusion: { file: ../secret.md } }
  - { id: abs, title: A, questions: [{ ask: q, result: pending }], conclusion: { file: '`+filepath.ToSlash(filepath.Join(outside, "secret.md"))+`' } }
  - { id: link, title: L, questions: [{ ask: q, result: pending }], conclusion: { file: out/secret.md } }
  - { id: res, title: R, questions: [{ ask: q, result: pending }], results: ../secret.md }
papers: [out/secret.md]
registers: [{ file: ../secret.md, heading: '^# (\S+)' }]
`)
	link := filepath.Join(root, "out")
	if runtime.GOOS == "windows" {
		// a junction needs no privilege, as a symlink does
		if out, err := exec.Command("cmd", "/c", "mklink", "/J", link, outside).CombinedOutput(); err != nil {
			t.Fatalf("mklink: %v\n%s", err, out)
		}
		t.Cleanup(func() { os.Remove(link) })
	} else if err := os.Symlink(outside, link); err != nil {
		t.Fatal(err)
	}
	ledger, _ := ledgerRead(t, NewReader(), root)
	for _, id := range []string{"up", "abs", "link"} {
		e := ledgerEntryByID(t, ledger, id)
		if len(e.Errors) == 0 || len(e.Conclusion) != 1 || e.Conclusion[0].Text != "" || e.Conclusion[0].Error == "" {
			t.Errorf("%s = %+v", id, e)
		}
	}
	if e := ledgerEntryByID(t, ledger, "res"); e.Results != nil || !ledgerHas(e.Errors, "leaves the project") {
		t.Errorf("res = %+v", e)
	}
	if ledger.Papers[0].Error == "" || len(ledger.Problems) != 1 || len(ledger.Gaps) != 0 {
		t.Errorf("papers = %+v, problems = %q, gaps = %+v", ledger.Papers, ledger.Problems, ledger.Gaps)
	}
}

func TestLedgerCommitPointersAndForms(t *testing.T) {
	root := ledgerRepo(t)
	ledgerWrite(t, root, "sub/r.md", ledgerRule)
	ledgerWrite(t, root, "sub/p.tex", "A paragraph whose rule holds.\n")
	at := ledgerCommit(t, root, ledgerSignedAt, "the rule\n\nThe message rule passes.")
	// the project is a folder below the repo's root
	project := filepath.Join(root, "sub")
	ledgerWrite(t, project, ".arc/research.yaml", `
experiments:
  - id: a
    title: A
    signed: `+at+`
    questions: [{ ask: q, result: pending, rule: The message rule passes }]
    rule:
      - { file: r.md }
      - { file: r.md, section: "12.41" }
      - { file: r.md, section: "12.41", part: "11" }
      - { file: p.tex, quote: rule holds }
      - { commit: `+at+` }
`)
	ledger, _ := ledgerRead(t, NewReader(), project)
	e := ledger.Experiments[0]
	if len(e.Errors) != 0 || len(e.Questions[0].Errors) != 0 || e.RuleCheck != "unchanged" || len(e.Rule) != 5 {
		t.Fatalf("entry = %+v", e)
	}
	for _, p := range e.Rule {
		if p.Text == "" || p.SignedText != "" || p.Error != "" {
			t.Errorf("passage = %+v", p)
		}
	}
}

func TestRegisterGaps(t *testing.T) {
	root := ledgerRepo(t)
	ledgerWrite(t, root, "study/r.md", "# R\n### 12.4 Signature\n### 12.9 Ignored\n```\n### 12.99 fenced\n```\n### 12.39 — A skipped one\n### 12.41 Has an entry\n")
	ledgerWrite(t, root, ".arc/research.yaml", `
experiments:
  - { id: "12.41", title: T, questions: [{ ask: q, result: pending }] }
  - { id: "12.4", title: T, questions: [{ ask: q, result: pending }] }
registers:
  - { file: study/r.md, heading: '^### (12\.\d+)', ignore: ["12.9"] }
  - { file: study/r.md, heading: '^### (' }
  - { file: study/r.md, heading: '^### ' }
  - { file: study/absent.md, heading: '(x)' }
`)
	ledger, files := ledgerRead(t, NewReader(), root)
	want := []wshrpc.ResearchGap{{Id: "12.39", Title: "A skipped one", File: "study/r.md", Line: 7}}
	if !slices.Equal(ledger.Gaps, want) {
		t.Errorf("gaps = %+v", ledger.Gaps)
	}
	if len(ledger.Problems) != 3 || !ledgerHas(ledger.Problems, "absent.md") || !ledgerHas(ledger.Problems, "group") {
		t.Errorf("problems = %q", ledger.Problems)
	}
	if !slices.Contains(files, filepath.Join(root, "study", "absent.md")) {
		t.Errorf("files = %q", files)
	}
}

// An entry with `signed` is shown as signed however the hash was written.
func TestLedgerSignedNotAHash(t *testing.T) {
	root := ledgerRepo(t)
	ledgerWrite(t, root, "r.md", ledgerRule)
	ledgerWrite(t, root, ".arc/research.yaml", `
experiments:
  - { id: map, title: A, signed: { commit: "0123456789" }, questions: [{ ask: q, result: pending }], rule: { file: r.md } }
  - { id: list, title: B, signed: [a], questions: [{ ask: q, result: pending }], rule: { file: r.md } }
  - { id: blank, title: C, signed: , questions: [{ ask: q, result: pending }], rule: { file: r.md } }
`)
	ledger, _ := ledgerRead(t, NewReader(), root)
	for _, id := range []string{"map", "list", "blank"} {
		e := ledgerEntryByID(t, ledger, id)
		if e.Signed == nil || e.RuleCheck != "unknown" || len(e.Errors) != 1 || !ledgerHas(e.Errors, "signed: ") {
			t.Errorf("%s: signed %+v, check %q, errors %q", id, e.Signed, e.RuleCheck, e.Errors)
		}
	}
}

// Another entry's limit does not stand in for the entry's own.
func TestLedgerNeedsItsOwnLimit(t *testing.T) {
	root := ledgerRepo(t)
	ledgerWrite(t, root, "n.md", "words\n")
	ledgerWrite(t, root, ".arc/research.yaml", `
experiments:
  - { id: a, title: A, questions: [{ ask: q, result: met }], conclusion: { file: n.md } }
  - { id: b, title: B, questions: [{ ask: q, result: pending }], limits: [{ text: t, applies_to: [a] }] }
`)
	ledger, _ := ledgerRead(t, NewReader(), root)
	a := ledgerEntryByID(t, ledger, "a")
	if len(a.Limits) != 1 || !ledgerHas(a.Errors, "at least one limit") {
		t.Errorf("a = %+v", a)
	}
}

func TestLedgerKeyWrittenTwice(t *testing.T) {
	root := ledgerRepo(t)
	ledgerWrite(t, root, "r.md", "### 12.40 One\n### 12.41 Two\n")
	ledgerWrite(t, root, ".arc/research.yaml", `
experiments:
  - id: "12.41"
    title: Two
    questions: [{ ask: q, result: pending }]
    limits: [{ text: first, applies_to: ["12.40"] }]
    limits: [second]
  - id: "12.40"
    title: One
    questions: [{ ask: q, result: pending }]
registers:
  - { file: r.md, heading: '^### (12\.\d+)' }
`)
	ledger, _ := ledgerRead(t, NewReader(), root)
	twice := ledger.Experiments[0]
	if twice.Id != "12.41" || twice.Title != "Two" || !slices.Equal(twice.Errors, []string{`line 7: "limits" is written twice`}) {
		t.Errorf("12.41 = %+v", twice)
	}
	if other := ledger.Experiments[1]; len(other.Errors) != 0 || len(other.Limits) != 1 {
		t.Errorf("12.40 = %+v", other)
	}
	if len(ledger.Gaps) != 0 {
		t.Errorf("gaps = %+v", ledger.Gaps)
	}
}
