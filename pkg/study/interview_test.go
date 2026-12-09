// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"strconv"
	"strings"
	"testing"
	"time"
)

// indexTestMtime is the mtime a test file is given: base + n seconds, so a changed file's mtime is never the old one
func indexTestMtime(n int) time.Time { return time.Date(2026, 12, 1, 9, 0, n, 0, time.UTC) }

// indexTestWrite writes the files (path under dir -> content) and gives each the mtime of its n
func indexTestWrite(t *testing.T, dir string, files map[string]string, n int) {
	t.Helper()
	for rel, content := range files {
		path := filepath.Join(dir, filepath.FromSlash(rel))
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
		if err := os.Chtimes(path, indexTestMtime(n), indexTestMtime(n)); err != nil {
			t.Fatal(err)
		}
	}
}

const indexTestIntro = `Hi, I am a security engineer finishing a master's thesis on SIEM alert triage.

# About me
I am a software engineer with six years of experience in backend systems and security work.

## Education
Master in IT, with a thesis about alert fatigue in security operations centers.
`

const indexTestStar = "# Stories\n\n## Led the logging migration\nSituation: our logs lived on forty servers. Task: move them. I wrote the plan, and the result was one pipeline.\n\n" +
	"```bash\n# not a heading, this is a comment in code\necho done\n```\n\n" +
	"#### Too deep to split on\nthis stays with the story above it as plain text.\n\n" +
	"## Short\nToo short.\n\n" +
	"## Fixed a flaky build\nSituation: the build failed one time in ten. I found a race in the cache step and fixed it.\n\n" +
	"## Fixed a flaky build\nA second story with the same heading, about another build that failed sometimes.\n"

const indexTestTex = `\documentclass{article}
\usepackage{amsmath}
\title{Not a section of the notes}
\begin{document}
\section{SIEM \textbf{correlation} rules}
\label{sec:corr}
% a comment line that is not text
A correlation rule joins events from several sources inside a time window to raise one alert.
\subsection{Tuning}
Tuning removes the noisy rules and keeps the ones that analysts act on every day.
\end{document}
\section{After the document ends}
this text is outside the document and is ignored by the split.
`

func indexTestIDs(units []Unit) []string {
	var ids []string
	for _, u := range units {
		ids = append(ids, u.ID)
	}
	return ids
}

func TestIndexSplitsMarkdownAtHeadings(t *testing.T) {
	dir := t.TempDir()
	indexTestWrite(t, dir, map[string]string{"intro.md": indexTestIntro, "stories/star.md": indexTestStar}, 1)
	ix := NewIndex(filepath.Join(t.TempDir(), "interview-index.json"))
	if err := ix.Refresh(dir); err != nil {
		t.Fatal(err)
	}
	want := []string{
		"intro.md#intro", // the text before the first heading is named for the file
		"intro.md#About me",
		"intro.md#Education",
		"stories/star.md#Led the logging migration",
		"stories/star.md#Fixed a flaky build",
		"stories/star.md#Fixed a flaky build (2)", // two sections with one heading
	}
	if got := indexTestIDs(ix.Units()); !reflect.DeepEqual(got, want) {
		t.Fatalf("ids = %q\nwant  %q", got, want)
	}
	byID := map[string]Unit{}
	for _, u := range ix.Units() {
		byID[u.ID] = u
	}
	story := byID["stories/star.md#Led the logging migration"]
	if story.File != "stories/star.md" || story.Heading != "Led the logging migration" || story.Hash == "" || story.Kind != "" {
		t.Errorf("story unit = %#v", story)
	}
	// a # inside a fence is code, and a #### is deeper than the split goes
	if !strings.Contains(story.Text, "# not a heading, this is a comment in code") || !strings.Contains(story.Text, "#### Too deep to split on") {
		t.Errorf("story text = %q", story.Text)
	}
	// "## Short" has two words, "# Stories" has only a heading over a deeper one
	if _, ok := byID["stories/star.md#Short"]; ok {
		t.Error("a two-word section is a unit")
	}
	if _, ok := byID["stories/star.md#Stories"]; ok {
		t.Error("a heading over only other headings is a unit")
	}
}

func TestIndexSplitsTexAtSectionsAndSubsections(t *testing.T) {
	dir := t.TempDir()
	indexTestWrite(t, dir, map[string]string{"siem/cards.tex": indexTestTex}, 1)
	ix := NewIndex(filepath.Join(t.TempDir(), "interview-index.json"))
	if err := ix.Refresh(dir); err != nil {
		t.Fatal(err)
	}
	want := []string{"siem/cards.tex#SIEM correlation rules", "siem/cards.tex#Tuning"}
	if got := indexTestIDs(ix.Units()); !reflect.DeepEqual(got, want) {
		t.Fatalf("ids = %q, want %q", got, want)
	}
	u := ix.Units()[0]
	if strings.Contains(u.Text, "%") || strings.Contains(u.Text, `\label`) || strings.Contains(u.Text, "documentclass") {
		t.Errorf("preamble, comment or label lines in the text: %q", u.Text)
	}
	if !strings.HasPrefix(u.Text, "A correlation rule joins events") {
		t.Errorf("text = %q", u.Text)
	}
}

func TestIndexWalksOnlyNotesFiles(t *testing.T) {
	dir := t.TempDir()
	body := "# Heading\n" + strings.Repeat("some words in a note ", 4) + "\n"
	indexTestWrite(t, dir, map[string]string{
		"keep.md":                 body,
		"deep/er/keep.TEX":        "\\section{Upper case ext}\n" + body,
		"notes.txt":               body,
		".git/hidden.md":          body,
		".obsidian/plugin.md":     body,
		"node_modules/pkg/doc.md": body,
	}, 1)
	ix := NewIndex(filepath.Join(t.TempDir(), "interview-index.json"))
	if err := ix.Refresh(dir); err != nil {
		t.Fatal(err)
	}
	files := map[string]bool{}
	for _, u := range ix.Units() {
		files[u.File] = true
	}
	want := map[string]bool{"keep.md": true, "deep/er/keep.TEX": true}
	if !reflect.DeepEqual(files, want) {
		t.Fatalf("files indexed = %v, want %v", files, want)
	}
}

func TestIndexRefreshOfAMissingFolderIsAnError(t *testing.T) {
	ix := NewIndex(filepath.Join(t.TempDir(), "interview-index.json"))
	if err := ix.Refresh(filepath.Join(t.TempDir(), "nope")); err == nil {
		t.Fatal("Refresh of a folder that is not there returned nil")
	}
	if _, ok := ix.Pick("star"); ok {
		t.Fatal("an empty index picked a unit")
	}
}

// indexTestTagger answers a tag call: a kind for each numbered section by its file, and records what it was asked
type indexTestTagger struct {
	calls    int
	prompts  []string
	failWith error
	garbage  bool
	skip     map[string]bool // headings left out of the answer
}

var tagSectionRe = regexp.MustCompile(`(?m)^\[(\d+)\] (.+?) › (.+)$`)

func (tg *indexTestTagger) run(_ context.Context, system, prompt string) (string, error) {
	tg.calls++
	tg.prompts = append(tg.prompts, prompt)
	if tg.failWith != nil {
		return "", tg.failWith
	}
	if tg.garbage {
		return "I could not sort these, sorry.", nil
	}
	if !strings.Contains(system, "intro") || !strings.Contains(system, "star") || !strings.Contains(system, "technical") {
		return "", errors.New("the system prompt does not name the kinds")
	}
	var out []string
	for _, m := range tagSectionRe.FindAllStringSubmatch(prompt, -1) {
		if tg.skip[m[3]] {
			continue
		}
		kind := "other"
		switch {
		case strings.HasPrefix(m[2], "intro"):
			kind = "intro"
		case strings.Contains(m[2], "star"):
			kind = "star"
		case strings.HasSuffix(strings.ToLower(m[2]), ".tex"):
			kind = "technical"
		}
		out = append(out, m[1]+": "+kind)
	}
	return strings.Join(out, "\n"), nil
}

func indexTestKinds(ix *Index) map[string]string {
	kinds := map[string]string{}
	for _, u := range ix.Units() {
		kinds[u.ID] = u.Kind
	}
	return kinds
}

func indexTestReady(t *testing.T) (*Index, string, string) {
	t.Helper()
	dir := t.TempDir()
	indexTestWrite(t, dir, map[string]string{"intro.md": indexTestIntro, "stories/star.md": indexTestStar, "siem/cards.tex": indexTestTex}, 1)
	cache := filepath.Join(t.TempDir(), "study", "interview-index.json")
	ix := NewIndex(cache)
	if err := ix.Refresh(dir); err != nil {
		t.Fatal(err)
	}
	return ix, dir, cache
}

func TestIndexTagSortsTheUntaggedUnitsInOneCall(t *testing.T) {
	ix, _, _ := indexTestReady(t)
	tg := &indexTestTagger{}
	if err := ix.Tag(context.Background(), tg.run); err != nil {
		t.Fatal(err)
	}
	if tg.calls != 1 {
		t.Fatalf("Tag made %d calls for 8 units, want 1", tg.calls)
	}
	kinds := indexTestKinds(ix)
	want := map[string]string{
		"intro.md#intro": "intro", "intro.md#About me": "intro", "intro.md#Education": "intro",
		"stories/star.md#Led the logging migration": "star", "stories/star.md#Fixed a flaky build": "star", "stories/star.md#Fixed a flaky build (2)": "star",
		"siem/cards.tex#SIEM correlation rules": "technical", "siem/cards.tex#Tuning": "technical",
	}
	if !reflect.DeepEqual(kinds, want) {
		t.Fatalf("kinds = %v\nwant    %v", kinds, want)
	}
	// every unit is in the prompt, by number, file and heading
	for _, id := range []string{"intro.md › About me", "siem/cards.tex › Tuning", "stories/star.md › Led the logging migration"} {
		if !strings.Contains(tg.prompts[0], id) {
			t.Errorf("the tag prompt lacks %q:\n%s", id, tg.prompts[0])
		}
	}
	// nothing is untagged now: the next Tag asks nothing
	if err := ix.Tag(context.Background(), tg.run); err != nil || tg.calls != 1 {
		t.Fatalf("a second Tag made a call: calls = %d, err = %v", tg.calls, err)
	}
}

func TestIndexTagAgainOnlyForChangedFiles(t *testing.T) {
	ix, dir, _ := indexTestReady(t)
	tg := &indexTestTagger{}
	if err := ix.Tag(context.Background(), tg.run); err != nil {
		t.Fatal(err)
	}
	// nothing changed: a Refresh and a Tag ask nothing
	if err := ix.Refresh(dir); err != nil {
		t.Fatal(err)
	}
	if err := ix.Tag(context.Background(), tg.run); err != nil || tg.calls != 1 {
		t.Fatalf("no change, calls = %d, err = %v", tg.calls, err)
	}
	// the star file changes: its first story gets new text, a new story is added, the rest of it is as it was
	changed := strings.Replace(indexTestStar, "I wrote the plan, and the result was one pipeline.", "I wrote the plan and led four people, and the result was one pipeline.", 1) +
		"\n## Mentored an intern\nSituation: a new intern joined the team. I paired with them every morning for a month.\n"
	indexTestWrite(t, dir, map[string]string{"stories/star.md": changed}, 2)
	if err := ix.Refresh(dir); err != nil {
		t.Fatal(err)
	}
	if err := ix.Tag(context.Background(), tg.run); err != nil {
		t.Fatal(err)
	}
	if tg.calls != 2 {
		t.Fatalf("calls = %d, want 2", tg.calls)
	}
	second := tg.prompts[1]
	if !strings.Contains(second, "Led the logging migration") || !strings.Contains(second, "Mentored an intern") {
		t.Errorf("the second call lacks the changed and the new unit:\n%s", second)
	}
	for _, kept := range []string{"About me", "Tuning", "Fixed a flaky build"} {
		if strings.Contains(second, kept) {
			t.Errorf("the second call asks again about %q, a unit that did not change:\n%s", kept, second)
		}
	}
	if kinds := indexTestKinds(ix); kinds["stories/star.md#Mentored an intern"] != "star" || kinds["intro.md#About me"] != "intro" {
		t.Errorf("kinds after the second Tag = %v", kinds)
	}
}

func TestIndexTagTreatsALeftOutUnitAsOtherAndAGarbledAnswerAsAnError(t *testing.T) {
	ix, _, _ := indexTestReady(t)
	err := ix.Tag(context.Background(), (&indexTestTagger{garbage: true}).run)
	if err == nil {
		t.Fatal("a garbled answer was no error")
	}
	for id, kind := range indexTestKinds(ix) {
		if kind != "" {
			t.Fatalf("a garbled answer tagged %q as %q", id, kind)
		}
	}
	// a runner error: nothing tagged, the error comes back wrapped
	sentinel := errors.New("claude is not installed")
	if err := ix.Tag(context.Background(), (&indexTestTagger{failWith: sentinel}).run); !errors.Is(err, sentinel) {
		t.Fatalf("Tag = %v, want the runner's error", err)
	}
	// an answer that leaves a unit out tags it other, so it is not asked again
	tg := &indexTestTagger{skip: map[string]bool{"Education": true}}
	if err := ix.Tag(context.Background(), tg.run); err != nil {
		t.Fatal(err)
	}
	if kind := indexTestKinds(ix)["intro.md#Education"]; kind != "other" {
		t.Errorf("a unit the answer left out = %q, want other", kind)
	}
	if err := ix.Tag(context.Background(), tg.run); err != nil || tg.calls != 1 {
		t.Errorf("a unit tagged other was asked again: calls = %d err = %v", tg.calls, err)
	}
}

func TestIndexTagBatchesBigFolders(t *testing.T) {
	dir := t.TempDir()
	var b strings.Builder
	for i := 0; i < 250; i++ {
		b.WriteString("# Section " + strconv.Itoa(i) + "\nsome words that make this section long enough to count\n\n")
	}
	indexTestWrite(t, dir, map[string]string{"star-big.md": b.String()}, 1)
	ix := NewIndex(filepath.Join(t.TempDir(), "interview-index.json"))
	if err := ix.Refresh(dir); err != nil {
		t.Fatal(err)
	}
	tg := &indexTestTagger{}
	if err := ix.Tag(context.Background(), tg.run); err != nil {
		t.Fatal(err)
	}
	if tg.calls != 3 {
		t.Fatalf("calls = %d, want 3 (80 + 80 + 80 of 250 units)", tg.calls)
	}
	tagged := 0
	for _, u := range ix.Units() {
		if u.Kind != "" {
			tagged++
		}
	}
	if tagged != 240 {
		t.Fatalf("tagged = %d, want 240; the other 10 wait for the next Tag", tagged)
	}
	if err := ix.Tag(context.Background(), tg.run); err != nil || tg.calls != 4 {
		t.Fatalf("the next Tag: calls = %d err = %v", tg.calls, err)
	}
}

func TestIndexPickTakesTheLeastRecentlyUsed(t *testing.T) {
	ix, _, _ := indexTestReady(t)
	if err := ix.Tag(context.Background(), (&indexTestTagger{}).run); err != nil {
		t.Fatal(err)
	}
	clock := time.Date(2026, 12, 2, 8, 0, 0, 0, time.UTC)
	ix.now = func() time.Time { return clock }
	// star units in id order: "Fixed a flaky build", "Fixed a flaky build (2)", "Led the logging migration"
	var order []string
	for i := 0; i < 7; i++ {
		u, ok := ix.Pick("star")
		if !ok {
			t.Fatal("no star unit")
		}
		order = append(order, strings.TrimPrefix(u.ID, "stories/star.md#"))
		ix.MarkUsed(u.ID)
		clock = clock.Add(24 * time.Hour)
	}
	want := []string{
		"Fixed a flaky build", "Fixed a flaky build (2)", "Led the logging migration", // never used first, in id order
		"Fixed a flaky build", "Fixed a flaky build (2)", "Led the logging migration", // then the one used longest ago
		"Fixed a flaky build",
	}
	if !reflect.DeepEqual(order, want) {
		t.Fatalf("picked %q\nwant   %q", order, want)
	}
	if u, ok := ix.Pick("technical"); !ok || u.File != "siem/cards.tex" {
		t.Errorf("Pick(technical) = %#v %v", u, ok)
	}
	for _, kind := range []string{"other", "nonsense", ""} {
		if u, ok := ix.Pick(kind); ok {
			t.Errorf("Pick(%q) = %#v, want none", kind, u)
		}
	}
	ix.MarkUsed("no/such/file.md#unit") // an id it does not know is ignored
}

func TestIndexKeepsWhenAUnitWasLastUsedAcrossAChange(t *testing.T) {
	ix, dir, _ := indexTestReady(t)
	if err := ix.Tag(context.Background(), (&indexTestTagger{}).run); err != nil {
		t.Fatal(err)
	}
	ix.MarkUsed("stories/star.md#Led the logging migration")
	var used int64
	for _, u := range ix.Units() {
		if u.ID == "stories/star.md#Led the logging migration" {
			used = u.LastUsed
		}
	}
	if used == 0 {
		t.Fatal("MarkUsed set no time")
	}
	// the story's text changes: it is asked about again (its tag is stale), but when it was last used stays
	changed := strings.Replace(indexTestStar, "the result was one pipeline", "the result was a single pipeline for all of them", 1)
	indexTestWrite(t, dir, map[string]string{"stories/star.md": changed}, 3)
	if err := ix.Refresh(dir); err != nil {
		t.Fatal(err)
	}
	for _, u := range ix.Units() {
		if u.ID == "stories/star.md#Led the logging migration" && (u.LastUsed != used || u.Kind != "") {
			t.Errorf("after the change: last used = %d (was %d), kind = %q (want none, to be tagged again)", u.LastUsed, used, u.Kind)
		}
	}
}

func TestIndexLosesTheUnitsOfAFileThatIsGone(t *testing.T) {
	ix, dir, _ := indexTestReady(t)
	if err := os.Remove(filepath.Join(dir, "siem", "cards.tex")); err != nil {
		t.Fatal(err)
	}
	if err := ix.Refresh(dir); err != nil {
		t.Fatal(err)
	}
	for _, u := range ix.Units() {
		if u.File == "siem/cards.tex" {
			t.Fatalf("a unit of a deleted file is still there: %s", u.ID)
		}
	}
	if len(ix.Units()) != 6 {
		t.Errorf("units = %d, want 6", len(ix.Units()))
	}
}

func TestIndexIsCachedAcrossRestarts(t *testing.T) {
	ix, dir, cache := indexTestReady(t)
	tg := &indexTestTagger{}
	if err := ix.Tag(context.Background(), tg.run); err != nil {
		t.Fatal(err)
	}
	ix.MarkUsed("intro.md#About me")
	reopened := NewIndex(cache)
	if !reflect.DeepEqual(reopened.Units(), ix.Units()) {
		t.Fatal("the reopened index differs from the one that saved it")
	}
	// the files did not change: no file is cut again and nothing is asked again
	if err := reopened.Refresh(dir); err != nil {
		t.Fatal(err)
	}
	if err := reopened.Tag(context.Background(), tg.run); err != nil || tg.calls != 1 {
		t.Fatalf("after reopening: calls = %d, err = %v", tg.calls, err)
	}
	if !reflect.DeepEqual(reopened.Units(), ix.Units()) {
		t.Fatal("a Refresh with no change altered the units")
	}
	// another folder starts the index over
	other := t.TempDir()
	indexTestWrite(t, other, map[string]string{"one.md": "# One\nthis section is long enough to be a unit here\n"}, 1)
	if err := reopened.Refresh(other); err != nil {
		t.Fatal(err)
	}
	if ids := indexTestIDs(reopened.Units()); !reflect.DeepEqual(ids, []string{"one.md#One"}) {
		t.Fatalf("units after another folder = %q", ids)
	}
}

func TestIndexACorruptCacheReadsAsEmpty(t *testing.T) {
	cache := filepath.Join(t.TempDir(), "interview-index.json")
	if err := os.WriteFile(cache, []byte("{this is not json"), 0o644); err != nil {
		t.Fatal(err)
	}
	ix := NewIndex(cache)
	if len(ix.Units()) != 0 {
		t.Fatalf("a corrupt cache gave %d units", len(ix.Units()))
	}
	dir := t.TempDir()
	indexTestWrite(t, dir, map[string]string{"intro.md": indexTestIntro}, 1)
	if err := ix.Refresh(dir); err != nil {
		t.Fatal(err)
	}
	if len(ix.Units()) != 3 {
		t.Fatalf("units = %d, want 3", len(ix.Units()))
	}
	var back indexData
	if err := readJSON(cache, &back); err != nil || len(back.Units) != 3 {
		t.Fatalf("the cache was not made again: %v %d", err, len(back.Units))
	}
}

func TestIndexTagLineReading(t *testing.T) {
	got := parseTags("1: intro\n[2] star\n3 - Technical\n- 4. other\nfive: star\n9: star\n7: nonsense\nSections:", 5)
	want := map[int]string{1: "intro", 2: "star", 3: "technical", 4: "other"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("parseTags = %v, want %v", got, want)
	}
	if fmt.Sprint(parseTags("", 3)) != "map[]" {
		t.Fatal("an empty answer names a section")
	}
}
