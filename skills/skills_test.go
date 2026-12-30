// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package skills

import (
	"encoding/json"
	"io/fs"
	"regexp"
	"strings"
	"testing"

	"gopkg.in/yaml.v3"
)

// frontmatterName returns the `name:` value of a SKILL.md's leading --- block.
func frontmatterName(t *testing.T, doc string) string {
	t.Helper()
	lines := strings.Split(strings.ReplaceAll(doc, "\r\n", "\n"), "\n")
	if len(lines) == 0 || strings.TrimSpace(lines[0]) != "---" {
		t.Fatalf("SKILL.md does not open with a --- frontmatter block")
	}
	for _, line := range lines[1:] {
		if strings.TrimSpace(line) == "---" {
			break
		}
		if name, ok := strings.CutPrefix(line, "name:"); ok {
			return strings.TrimSpace(name)
		}
	}
	return ""
}

// frontmatterDescription returns the `description:` line of a SKILL.md, "" when it has none.
func frontmatterDescription(doc string) string {
	for line := range strings.SplitSeq(strings.ReplaceAll(doc, "\r\n", "\n"), "\n") {
		if d, ok := strings.CutPrefix(line, "description:"); ok {
			return strings.TrimSpace(d)
		}
	}
	return ""
}

// maxDescription is the longest skill description the harnesses load (the Agent Skills limit).
const maxDescription = 1024

// TestRunsSkillDescriptionNamesWorkers pins that the runs skill's description, the only text skill matching reads,
// names starting and closing a worker: the body teaches both, and an agent that never loads the skill never learns them.
func TestRunsSkillDescriptionNamesWorkers(t *testing.T) {
	doc, err := fs.ReadFile(FS, "runs/SKILL.md")
	if err != nil {
		t.Fatalf("runs/SKILL.md is not embedded: %v", err)
	}
	desc := frontmatterDescription(string(doc))
	for _, want := range []string{"wsh agents start", "wsh agents close", "worker"} {
		if !strings.Contains(desc, want) {
			t.Errorf("runs' description does not mention %q", want)
		}
	}
	if n := len([]rune(desc)); n > maxDescription {
		t.Errorf("runs' description is %d characters, over the %d a harness loads", n, maxDescription)
	}
}

// canvasIndexExample is the one-line canvas.json shape the design skill documents (the code span that opens with {"v":).
var canvasIndexExample = regexp.MustCompile("`(\\{\"v\":[^`]*)`")

// TestDesignSkillVersions pins what the design skill teaches about canvas versions: the agent writes `replaces`
// when a new canvas redraws an older one, and keeps `replaces` and `notreplaces` through every rewrite of canvas.json.
// The documented index shape carries both keys and stays valid JSON, so an agent copying it writes a file Arc can read.
func TestDesignSkillVersions(t *testing.T) {
	doc, err := fs.ReadFile(FS, "design/SKILL.md")
	if err != nil {
		t.Fatalf("design/SKILL.md is not embedded: %v", err)
	}
	text := string(doc)
	for _, want := range []string{"replaces", "notreplaces"} {
		if !strings.Contains(text, want) {
			t.Errorf("design/SKILL.md does not mention %q", want)
		}
	}
	m := canvasIndexExample.FindStringSubmatch(text)
	if m == nil {
		t.Fatalf("design/SKILL.md has no canvas.json index example (a code span opening with {\"v\":)")
	}
	var index map[string]any
	if err := json.Unmarshal([]byte(m[1]), &index); err != nil {
		t.Fatalf("the canvas.json index example in design/SKILL.md is not valid JSON: %v\n%s", err, m[1])
	}
	for _, key := range []string{"replaces", "notreplaces"} {
		if _, ok := index[key]; !ok {
			t.Errorf("the canvas.json index example in design/SKILL.md has no %q key", key)
		}
	}
}

// TestVisualSkill pins what the visual skill teaches: the arc-visual block and the folder it names, the button call,
// mermaid as the first choice, and the --arc- colour properties the page receives from Chat.
func TestVisualSkill(t *testing.T) {
	doc, err := fs.ReadFile(FS, "visual/SKILL.md")
	if err != nil {
		t.Fatalf("visual/SKILL.md is not embedded: %v", err)
	}
	if got := frontmatterName(t, string(doc)); got != "visual" {
		t.Errorf("visual frontmatter name = %q, want visual", got)
	}
	for _, want := range []string{"arc-visual", "~/.arc/visuals", "arc.sendPrompt", "mermaid", "--arc-"} {
		if !strings.Contains(string(doc), want) {
			t.Errorf("visual/SKILL.md does not mention %q", want)
		}
	}
}

// TestStudySkill pins what the /study skill teaches (English study mode, docs/superpowers/specs/2026-12-09-english-study-mode-design.md
// "Lệnh /study"): a pasted text, its hard words and phrases explained with a Vietnamese gloss and the sentence they sit in,
// then three comprehension questions asked one at a time in English, the person answering in English (arcterm corrects
// those answers; the agent does not).
func TestStudySkill(t *testing.T) {
	doc, err := fs.ReadFile(FS, "study/SKILL.md")
	if err != nil {
		t.Fatalf("study/SKILL.md is not embedded: %v", err)
	}
	if got := frontmatterName(t, string(doc)); got != "study" {
		t.Errorf("study frontmatter name = %q, want study", got)
	}
	for _, want := range []string{"/study", "Vietnamese", "3 comprehension questions", "one at a time", "in English"} {
		if !strings.Contains(string(doc), want) {
			t.Errorf("study/SKILL.md does not mention %q", want)
		}
	}
}

// yamlBlock matches a fenced yaml block of a SKILL.md.
var yamlBlock = regexp.MustCompile("(?s)```yaml\n(.*?)```")

// TestResearchSkill pins what the research skill teaches an agent to do with a project's .arc/research.yaml: the file's
// spelling (pkg/research reads these exact words), one example of each kind of entry, and the rules that keep the ledger
// honest. The example stays valid YAML, so an agent copying it writes a file arcterm can read.
func TestResearchSkill(t *testing.T) {
	doc, err := fs.ReadFile(FS, "research/SKILL.md")
	if err != nil {
		t.Fatalf("research/SKILL.md is not embedded: %v", err)
	}
	text := strings.ReplaceAll(string(doc), "\r\n", "\n")
	if got := frontmatterName(t, text); got != "research" {
		t.Errorf("research frontmatter name = %q, want research", got)
	}
	desc := frontmatterDescription(text)
	for _, want := range []string{".arc/research.yaml", "rule", "result", "experiment ledger"} {
		if !strings.Contains(desc, want) {
			t.Errorf("research's description does not mention %q", want)
		}
	}
	if n := len([]rune(desc)); n > maxDescription {
		t.Errorf("research's description is %d characters, over the %d a harness loads", n, maxDescription)
	}
	for _, want := range []string{
		"experiments", "papers", "registers", "watch",
		"conclusion", "questions", "limits", "signed", "forbidden", "read_on", "results", "labels",
		"pending | met | not_met | described", "numbers", "allowed", "applies_to",
		"{ commit", "{ file", "section", "part", "quote", "heading", "ignore",
		"same commit", "next commit", "word for word", "Never reword a signed passage", "only when the person asks",
	} {
		if !strings.Contains(text, want) {
			t.Errorf("research/SKILL.md does not mention %q", want)
		}
	}

	m := yamlBlock.FindStringSubmatch(text)
	if m == nil {
		t.Fatalf("research/SKILL.md has no ```yaml example")
	}
	var ledger struct {
		Experiments []struct {
			Signed     string `yaml:"signed"`
			Conclusion any    `yaml:"conclusion"`
			Questions  []struct {
				Result string `yaml:"result"`
			} `yaml:"questions"`
		} `yaml:"experiments"`
	}
	if err := yaml.Unmarshal([]byte(m[1]), &ledger); err != nil {
		t.Fatalf("the yaml example in research/SKILL.md does not parse: %v", err)
	}
	var signed, unsigned, pending int
	for _, e := range ledger.Experiments {
		isPending := len(e.Questions) > 0
		for _, q := range e.Questions {
			isPending = isPending && q.Result == "pending"
		}
		switch {
		case isPending:
			pending++
		case e.Signed != "":
			signed++
		default:
			unsigned++
		}
	}
	if signed == 0 || unsigned == 0 || pending == 0 {
		t.Errorf("the example has %d signed, %d unsigned and %d pending entries, want one of each at least", signed, unsigned, pending)
	}
}

// TestStepsSkill pins what the steps skill teaches: the arc-steps fence and its five markers (Chat's parser,
// chatsteplist.ts, reads them by these exact words), the three-step threshold, the rewrite of the whole block, and that a
// pi or codex agent keeps its own list tool.
func TestStepsSkill(t *testing.T) {
	doc, err := fs.ReadFile(FS, "steps/SKILL.md")
	if err != nil {
		t.Fatalf("steps/SKILL.md is not embedded: %v", err)
	}
	if got := frontmatterName(t, string(doc)); got != "steps" {
		t.Errorf("steps frontmatter name = %q, want steps", got)
	}
	for _, want := range []string{"```arc-steps", "[x]", "[>]", "[ ]", "[!]", "[-]", "Leave no step", "does not end your turn", "three or more steps", "whole block", "update_plan", "TaskCreate"} {
		if !strings.Contains(string(doc), want) {
			t.Errorf("steps/SKILL.md does not mention %q", want)
		}
	}
}

// TestGrillMeSkill pins what grill-me teaches and the one thing that makes it different from every other shipped
// skill: Claude must never reach for it on its own, so the frontmatter description opens by forbidding that. It also
// pins the wave rhythm, the ban on the other process skills while the grill runs, the two ungrillable branches with
// the ignore check that decides between them, and the close (prose, never a `Handoff` ask). The per-runtime deltas
// carry the same inert description to the harnesses that have no slash command, so they must be embedded: a plain
// directory pattern would drop the dot-prefixed .arc directory.
func TestGrillMeSkill(t *testing.T) {
	doc, err := fs.ReadFile(FS, "grill-me/SKILL.md")
	if err != nil {
		t.Fatalf("grill-me/SKILL.md is not embedded: %v", err)
	}
	text := string(doc)
	if got := frontmatterName(t, text); got != "grill-me" {
		t.Errorf("grill-me frontmatter name = %q, want grill-me", got)
	}
	// the description is the whole guard: Claude reads it to decide whether to load the skill, and every other
	// shipped skill's description invites that. This one has to refuse first and say what the trigger is.
	desc := frontmatterDescription(text)
	if desc == "" {
		t.Fatalf("grill-me/SKILL.md has no description in its frontmatter")
	}
	if !strings.HasPrefix(desc, "Never load this on your own") {
		t.Errorf("grill-me's description must open by forbidding the agent to load it on its own; it opens %q", desc)
	}
	for _, want := range []string{"grill me", "NOT a trigger"} {
		if !strings.Contains(desc, want) {
			t.Errorf("grill-me's description does not mention %q", want)
		}
	}
	for _, want := range []string{
		"superpowers:brainstorming", "superpowers:writing-plans", "arc:brainstorm",
		"frontier", "Count waves, not questions", "ungrillable",
		"git check-ignore -q .superpowers/design", "arc:visual", "~/.arc/visuals/",
		"superpowers:writing-plans", `"from": "the grill"`, "wsh runs start", "writes nothing",
	} {
		if !strings.Contains(text, want) {
			t.Errorf("grill-me/SKILL.md does not mention %q", want)
		}
	}
	// the close is prose: an ask headed Handoff would be drawn as the plan-handoff card with four fixed labels
	// (chathandoff.ts), so the skill must name that trap rather than reach for AskUserQuestion.
	if !strings.Contains(text, "Not `AskUserQuestion`") {
		t.Errorf("grill-me/SKILL.md does not say the close is prose rather than an AskUserQuestion")
	}
	// the inert description for the harnesses with no slash command, one file per runtime, embedded with the skill
	for _, runtime := range []string{"pi", "codex", "opencode", "agy"} {
		delta, err := fs.ReadFile(FS, "grill-me/.arc/"+runtime+".yaml")
		if err != nil {
			t.Errorf("grill-me/.arc/%s.yaml is not embedded (the embed pattern needs all:grill-me): %v", runtime, err)
			continue
		}
		if !strings.HasPrefix(strings.TrimSpace(string(delta)), "description:") {
			t.Errorf("grill-me/.arc/%s.yaml must be a frontmatter fragment opening with description:", runtime)
		}
	}
}

func TestShippedSkills(t *testing.T) {
	doc, err := fs.ReadFile(FS, "doc-review/SKILL.md")
	if err != nil {
		t.Fatalf("doc-review/SKILL.md is not embedded: %v", err)
	}
	if got := frontmatterName(t, string(doc)); got != "doc-review" {
		t.Errorf("doc-review frontmatter name = %q, want doc-review", got)
	}

	doc, err = fs.ReadFile(FS, "council/SKILL.md")
	if err != nil {
		t.Fatalf("council/SKILL.md is not embedded: %v", err)
	}
	if got := frontmatterName(t, string(doc)); got != "council" {
		t.Errorf("council frontmatter name = %q, want council", got)
	}
	// the estimate the agent offers a council with, the start (with the mode the agent picks), the read-back, the refusal
	// and the queued line are what the skill teaches; each names its command or the words it prints. The agent offers a
	// council with wsh council estimate and starts it on a yes; the token gate shows the same price and asks again.
	for _, want := range []string{"wsh council estimate", "wsh council start", "--mode", "wsh council wait", "Not run:", "Queued after"} {
		if !strings.Contains(string(doc), want) {
			t.Errorf("council/SKILL.md does not mention %q", want)
		}
	}

	// an earlier session's ideas come back as notes when their topic is brainstormed: the skill names the project's list,
	// the note's from, and the drop that stops the Brief offering an idea the user turned down
	doc, err = fs.ReadFile(FS, "brainstorm/SKILL.md")
	if err != nil {
		t.Fatalf("brainstorm/SKILL.md is not embedded: %v", err)
	}
	for _, want := range []string{"wsh sessionideas list --project . --json", `"from": "an earlier session"`, "wsh sessionideas drop <id>"} {
		if !strings.Contains(string(doc), want) {
			t.Errorf("brainstorm/SKILL.md does not mention %q", want)
		}
	}

	doc, err = fs.ReadFile(FS, "handoff/SKILL.md")
	if err != nil {
		t.Fatalf("handoff/SKILL.md is not embedded: %v", err)
	}
	if got := frontmatterName(t, string(doc)); got != "handoff" {
		t.Errorf("handoff frontmatter name = %q, want handoff", got)
	}
	// the Handoff ask (its header, the four choices in their order and the start commands) and the arc-review block
	// (its fence, the `subagent` pairing field and the lines Chat's buttons send back) are what the skill teaches; Chat
	// reads the header, the four labels and the fence by these exact words.
	handoff := string(doc)
	for _, want := range []string{
		"AskUserQuestion", "Handoff", "(Recommended)",
		"wsh runs start --plan", "--queue", "--after", "runs:maxactive",
		"```arc-review", "subagent", "Fix these review findings:", "Skip the review:",
	} {
		if !strings.Contains(handoff, want) {
			t.Errorf("handoff/SKILL.md does not mention %q", want)
		}
	}
	// the four choices keep their order: Chat draws the rows in this order and maps a click back by label
	last := -1
	for _, label := range []string{"`Arc engine`", "`Arc engine, queued`", "`Inline in this session`", "`Subagent-driven`"} {
		at := strings.Index(handoff, label)
		if at < 0 {
			t.Errorf("handoff/SKILL.md does not name the choice %s", label)
			continue
		}
		if at < last {
			t.Errorf("handoff/SKILL.md names %s before the choice above it: the four choices must come in order", label)
		}
		last = at
	}

	entries, err := fs.ReadDir(FS, ".")
	if err != nil {
		t.Fatal(err)
	}
	for _, e := range entries {
		if !e.IsDir() {
			continue
		}
		if _, err := fs.Stat(FS, e.Name()+"/SKILL.md"); err != nil {
			t.Errorf("skill %s has no SKILL.md: %v", e.Name(), err)
		}
	}
}

// TestConductorSkill pins what the conductor skill teaches about the kickoff and the runs it starts. The kickoff is the
// record read with `wsh effort show <effort> --kickoff`, never a file. Arc starts every run of a conductor with
// Autonomous approvals, so the skill names no flag for it. Every `wsh runs start` it shows names its initiative, its
// chunk and orchestrator mode: the client refuses --chunk alone (wshcmd-runs.go), and the server refuses a conductor's
// run with no chunk or a quick one (EC-CONDUCTOR-CHUNK, EC-CONDUCTOR-MODE). The kickoff's last question is where the
// work lands, the initiative branch or main; the skill names both, and what a run on the branch is refused with
// (EC-CONDUCTOR-SYNC).
func TestConductorSkill(t *testing.T) {
	doc, err := fs.ReadFile(FS, "conductor/SKILL.md")
	if err != nil {
		t.Fatalf("conductor/SKILL.md is not embedded: %v", err)
	}
	text := string(doc)
	if got := frontmatterName(t, text); got != "conductor" {
		t.Errorf("conductor frontmatter name = %q, want conductor", got)
	}
	if !strings.Contains(text, "wsh effort show <effort> --kickoff") {
		t.Errorf("conductor/SKILL.md does not name `wsh effort show <effort> --kickoff`")
	}
	if strings.Contains(text, "--autonomous") {
		t.Errorf("conductor/SKILL.md names --autonomous: Arc starts a conductor's runs with Autonomous approvals on its own")
	}
	// the re-read after a compaction or a restart is the brief show: the whole note trail grows with the initiative
	if !strings.Contains(text, "wsh effort show <effort> --brief") {
		t.Errorf("conductor/SKILL.md does not name `wsh effort show <effort> --brief` for its re-read")
	}
	starts := 0
	for line := range strings.SplitSeq(text, "\n") {
		if !strings.Contains(line, "wsh runs start") {
			continue
		}
		starts++
		for _, want := range []string{"--mode orchestrator", "--effort <effort>", `--chunk "<label>"`} {
			if !strings.Contains(line, want) {
				t.Errorf("conductor/SKILL.md shows a `wsh runs start` without %s: %s", want, strings.TrimSpace(line))
			}
		}
	}
	if starts == 0 {
		t.Errorf("conductor/SKILL.md shows no `wsh runs start`")
	}
	// The landing is the kickoff's last question: the record the skill shows carries a "landing" field, and the skill
	// names both answers and the refusal a run on the branch can meet. The old text said the branch was not there yet.
	if !strings.Contains(text, `"landing"`) {
		t.Errorf(`conductor/SKILL.md must show the kickoff record with a "landing" field`)
	}
	for _, want := range []string{"`branch`", "`main`", "EC-CONDUCTOR-SYNC", "Merge"} {
		if !strings.Contains(text, want) {
			t.Errorf("conductor/SKILL.md does not name %s: the kickoff asks where the work lands, and a run on the branch can be refused", want)
		}
	}
	for _, stale := range []string{"The landing is `main`", "comes with a later spec", "tell them it is not there", "It is not a question to ask"} {
		if strings.Contains(text, stale) {
			t.Errorf("conductor/SKILL.md still says %q: the landing is a question and the initiative branch is in Arc", stale)
		}
	}
	// The conductor ends with `wsh effort finish <effort> --report <file>`; the command takes no --summary, so naming
	// one would teach a flag Arc refuses.
	if !strings.Contains(text, "wsh effort finish <effort> --report <file>") {
		t.Errorf("conductor/SKILL.md does not name `wsh effort finish <effort> --report <file>`")
	}
	if strings.Contains(text, "--summary") {
		t.Errorf("conductor/SKILL.md names --summary: `wsh effort finish` takes no summary")
	}
	// The brakes are Arc's and in Arc now: no line of the skill may still say they are not.
	for _, stale := range []string{"not in Arc yet", "With Pause and the check-in", "does not exist yet", "Until Pause and the check-in land"} {
		if strings.Contains(text, stale) {
			t.Errorf("conductor/SKILL.md still says %q: Pause and the check-in are in Arc", stale)
		}
	}
	// A start the brakes refuse is not a failure to retry; the skill names each refusal and the line that lifts it.
	for _, want := range []string{"EC-CONDUCTOR-PAUSED", "EC-CONDUCTOR-CHECKIN", "EC-CONDUCTOR-STOPPED", "EC-CONDUCTOR-USAGE",
		"`initiative: resumed`", "`initiative: check-in: keep going`", "`initiative: check-in: stop`", "`initiative: usage limit reset`"} {
		if !strings.Contains(text, want) {
			t.Errorf("conductor/SKILL.md does not name %s", want)
		}
	}
}
