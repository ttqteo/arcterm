// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package jarvis

import (
	"strconv"
	"strings"
	"testing"
	"unicode/utf8"

	"github.com/wavetermdev/waveterm/pkg/agentask"
	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

// fork ac548aa57: the most common round-1 plan review finding was a caller or test of a changed signature on no task's
// Files line, so the lead is told to grep the references before it submits. The same plan step carries the fast
// track's short plan.
func TestEveryPlanningPromptListsCallersOfChangedSignatures(t *testing.T) {
	if !strings.Contains(planShortStep, strconv.Itoa(FastTrackMaxTasks)) {
		t.Fatalf("the short-plan step must name the fast track's limit:\n%s", planShortStep)
	}
	steps := map[string]string{
		"the caller grep": "for every symbol whose signature, type shape or name a task changes, grep its references across the repo, tests and `scripts/` included, and put each file that must change on that task's Files line",
		"the short plan":  planShortStep,
	}
	for _, runtime := range []string{"claude", "pi"} {
		for _, autonomous := range []bool{false, true} {
			p := BuildOrchestratePrompt("ship auth", nil, runtime, autonomous)
			for name, want := range steps {
				if !strings.Contains(p, want) {
					t.Errorf("%s autonomous=%v: plan step missing %s:\n%s", runtime, autonomous, name, p)
				}
			}
		}
	}
}

func TestAskToolByRuntime(t *testing.T) {
	cases := map[string]string{"claude": "AskUserQuestion", "pi": "ask_user_question", "agy": "ask_question", "": "AskUserQuestion"}
	for runtime, want := range cases {
		if got := AskTool(runtime); got != want {
			t.Fatalf("AskTool(%q) = %q, want %q", runtime, got, want)
		}
	}
}

// codex has no ask tool the cockpit sees: it asks through the shell, and the text has to carry everything a
// codex worker needs to write the command unaided and to keep it alive while the lead or the human answers.
func TestAskToolCodexIsTheWshAskShellForm(t *testing.T) {
	got := AskTool("codex")
	for _, want := range []string{
		"wsh ask --wait --questions-file <that file>",
		"file-editing tool",
		`"questions"`, `"question"`, `"header"`, `"options"`, `"label"`, `"description"`,
		"1800000",
		"keep reading that session until it prints the answers JSON",
		"never start a second ask",
	} {
		if !strings.Contains(got, want) {
			t.Errorf("AskTool(\"codex\") lacks %q:\n%s", want, got)
		}
	}
	if got == AskTool("claude") {
		t.Error("codex must not be told to call AskUserQuestion, which it does not have")
	}
	// codex's shell on Windows without PowerShell 7 is Windows PowerShell 5.1, which drops the double quotes of an
	// argument it passes to a native exe: JSON typed inline into the command reaches wsh broken.
	if strings.Contains(got, "--questions-json") {
		t.Errorf("AskTool(\"codex\") still has the JSON typed inline into the command:\n%s", got)
	}
}

// the launch prompt is the whole goal-run protocol: a lead not told the submit command, the ask tool or
// the plan format either never reaches the engine or reaches it with a plan the parser rejects.
func TestEngineLaunchPromptCarriesTheGoalRunProtocol(t *testing.T) {
	for runtime, tool := range map[string]string{"claude": "AskUserQuestion", "pi": "ask_user_question"} {
		p := BuildOrchestratePrompt("ship auth", nil, runtime, false)
		for _, want := range []string{
			"Goal: ship auth",
			"superpowers:brainstorming",
			tool,
			"- spike:",
			"- bounded:",
			"- architectural:",
			"superpowers:writing-plans",
			"header `Spec review`",
			"wsh jarvis dag submit --plan <plan path> --spec <spec path>",
			// a complete with no report seals the line the lead wrote before it
			"then `wsh jarvis complete --report <that file>`.",
			"wsh jarvis complete --commit $(git rev-parse HEAD) --report <that file>",
			// the builder trims the prompt's trailing newline, which PlanFormat ends with
			strings.TrimRight(PlanFormat, "\n"),
		} {
			if !strings.Contains(p, want) {
				t.Fatalf("%s launch prompt missing %q:\n%s", runtime, want, p)
			}
		}
	}
}

// the review dialog sends an approval with quoted notes as text, which a lead not told otherwise reads as a
// change request and never proceeds.
func TestLeadPromptApprovalWithNotes(t *testing.T) {
	const applied = "its `> ` quoted notes are applied before proceeding; any other text is a change request."
	launch := BuildOrchestratePrompt("ship auth", nil, "claude", false)
	if want := "an answer that starts with `Approve` is an approval, and " + applied; !strings.Contains(launch, want) {
		t.Fatalf("launch prompt's Spec review missing %q:\n%s", want, launch)
	}
	rules := OrchestrationRules("r1", "", "", "", false)
	if want := "an answer that starts with `Accept all and proceed` is an approval, and " + applied; !strings.Contains(rules, want) {
		t.Fatalf("rules' Plan review missing %q:\n%s", want, rules)
	}
}

// the old engine prompt's planning protocol goes with it: JSON submit, pi-tasks, triage, the task cap
// and the human's width all belong to a lead that planned the dag itself, which a plan file replaces.
func TestEngineLaunchPromptDropsTheOldPlanningProtocol(t *testing.T) {
	for _, runtime := range []string{"claude", "pi"} {
		p := BuildOrchestratePrompt("ship auth", nil, runtime, false)
		for _, gone := range []string{"--file", "import-tasks", "triage", "16 tasks", "parallelism", "resolve-merge"} {
			if strings.Contains(p, gone) {
				t.Fatalf("%s launch prompt still carries %q:\n%s", runtime, gone, p)
			}
		}
	}
}

func TestOrchestrationRulesNameRunSpecPlanAndCommands(t *testing.T) {
	r := OrchestrationRules("run-1", "C:/p/spec.md", "C:/p/plan.md", "", false)
	for _, want := range []string{
		"You are the lead for run run-1.",
		"Spec: C:/p/spec.md.",
		"Plan: C:/p/plan.md.",
		"wsh jarvis dag answer <task> <answers-json>",
		"wsh jarvis dag retry <task>",
		"wsh jarvis dag escalate <task> --model <model>",
		"wsh jarvis dag skip <task>",
		"wsh jarvis dag merge <task> --continue",
		"wsh jarvis dag status",
		"wsh jarvis complete",
		"header `Plan review`",
		"Never re-plan and never do a task's own work.",
	} {
		if !strings.Contains(r, want) {
			t.Fatalf("rules missing %q:\n%s", want, r)
		}
	}
}

// a forwarded question surfaced the worker's raw text in the cockpit: the lead asks the human itself, with
// its own recommendation, and checks the queue first since the human may have answered it there.
func TestOrchestrationRulesLeadAsksWorkerQuestionItself(t *testing.T) {
	r := OrchestrationRules("run-1", "", "", "", false)
	var line string
	for _, l := range strings.Split(r, "\n") {
		if strings.HasPrefix(l, "- questions:") {
			line = l
		}
	}
	if line == "" {
		t.Fatalf("rules have no questions line:\n%s", r)
	}
	if strings.Contains(line, "dag forward") {
		t.Errorf("the questions line still forwards:\n%s", line)
	}
	for _, want := range []string{AskTool("claude"), AskTool("pi") + " on pi", "what you recommend first", "wsh jarvis dag answer <task> <answers-json>", "deadline passes"} {
		if !strings.Contains(line, want) {
			t.Errorf("questions line missing %q:\n%s", want, line)
		}
	}
	if strings.Index(line, "wsh jarvis dag asks") > strings.Index(line, "deadline passes") || !strings.Contains(line, "Before you ask, and before you ask again, run `wsh jarvis dag asks`") {
		t.Errorf("the lead checks `dag asks` before asking:\n%s", line)
	}
}

// Kael d977d702f: the lead gives a relayed question the task id as its header, which is how the engine finds
// the relay when the human takes the question over.
func TestOrchestrationRulesLeadRelaysWithTheTaskIdHeader(t *testing.T) {
	r := OrchestrationRules("run-1", "", "", "", false)
	var line string
	for _, l := range strings.Split(r, "\n") {
		if strings.HasPrefix(l, "- questions:") {
			line = l
		}
	}
	if !strings.Contains(line, "with the header `<task id>` exactly and nothing else (for example `t-3`)") {
		t.Errorf("the questions line does not tell the lead to head a relay with the task id:\n%s", line)
	}
	if TakenOverRelayAnswer == "" {
		t.Error("TakenOverRelayAnswer is empty")
	}
}

// the rules name the run's effort, so open issues land on it instead of on a new effort each run
// a plan that answers to a spec lets the lead decide the last plan review round's findings the spec settles; with
// no spec the rule is not there
func TestOrchestrationRulesSpecDecidesTheLastPlanReview(t *testing.T) {
	if r := OrchestrationRules("run-1", "C:/p/spec.md", "C:/p/plan.md", "", false); !strings.Contains(r, SpecPastPlanReview) {
		t.Fatalf("a run with a spec carries the rule:\n%s", r)
	}
	if r := OrchestrationRules("run-1", "", "C:/p/plan.md", "", false); strings.Contains(r, SpecPastPlanReview) {
		t.Fatalf("no spec leaves the rule out:\n%s", r)
	}
	if strings.Index(SpecPastPlanReview, "dag amend") > strings.Index(SpecPastPlanReview, "dag planreview accept") {
		t.Fatal("amend comes before accept, which spawns the first tasks")
	}
}

func TestOrchestrationRulesNameTheRunsEffort(t *testing.T) {
	if r := OrchestrationRules("run-1", "", "", "eff-1", false); !strings.Contains(r, " Effort: effort:eff-1.") {
		t.Fatalf("rules should name the run's effort:\n%s", r)
	}
	if r := OrchestrationRules("run-1", "", "", "", false); strings.Contains(r, "Effort: effort:") {
		t.Fatalf("a run with no effort names none:\n%s", r)
	}
}

// a run's open issues are proposals for the person to review (To review), not pending work: the lead files each one
// with --proposed, whether it adds to an effort or has to create one.
func TestOrchestrationRulesFileIssuesProposed(t *testing.T) {
	r := OrchestrationRules("r1", "", "", "", false)
	var finished string
	for _, line := range strings.Split(r, "\n") {
		if strings.HasPrefix(line, "- run finished:") {
			finished = line
		}
	}
	if finished == "" {
		t.Fatalf("rules have no run-finished line:\n%s", r)
	}
	for _, want := range []string{
		"Add each open issue as a proposed chunk",
		"wsh effort chunk add <effort> \"<issue>\" --proposed",
		"wsh effort create \"<title>\" --chunk \"<issue>\" --proposed --parent <topic oid>",
		// the rest of the filing rule is unchanged: the duplicate is noted, never added twice
		"wsh effort chunk note <effort>",
		"never on one made for this run",
		"never after the run",
	} {
		if !strings.Contains(finished, want) {
			t.Fatalf("run-finished rule missing %q:\n%s", want, finished)
		}
	}
	for _, gone := range []string{"as a pending chunk", "`wsh effort chunk add <effort> \"<issue>\"`"} {
		if strings.Contains(finished, gone) {
			t.Fatalf("run-finished rule still files an issue as pending (%q):\n%s", gone, finished)
		}
	}
}

// a lead that waited for the human's word to complete left finished runs open for hours (finding 17): it
// completes on its own, and asks first only when a decision is needed, since complete closes its tab.
func TestOrchestrationRulesCompleteOnTheirOwn(t *testing.T) {
	r := OrchestrationRules("r1", "", "", "", false)
	var finished string
	for _, line := range strings.Split(r, "\n") {
		if strings.HasPrefix(line, "- run finished:") {
			finished = line
		}
	}
	if finished == "" {
		t.Fatalf("rules have no run-finished line:\n%s", r)
	}
	for _, want := range []string{
		"wsh jarvis dag status",
		"wsh effort chunk add <effort>",
		"wsh effort create",
		"wsh effort list --here --topics",
		"--parent <topic oid>",
		// a SIEM-portal lead read the unfiltered list and filed its issue on arcterm's "Misc: bugs and polish"
		"wsh effort list --here`",
		"never on another project's",
		// open issues go on standing efforts, deduped, not on a new effort per run
		"never on one made for this run",
		"wsh effort show <effort>",
		"wsh effort chunk note <effort>",
		"never after the run",
		AskTool("claude"),
		AskTool("pi"),
		"report",
		"to a file",
		"wsh jarvis complete --report <file>",
		"complete on your own",
		"only when a decision is needed: a verification failed or a deviation needs the human's call",
		"not verified never blocks completion",
		"wsh jarvis dag submit --round --plan <fix plan>",
		"a round is left",
	} {
		if !strings.Contains(finished, want) {
			t.Fatalf("run-finished rule missing %q:\n%s", want, finished)
		}
	}
	if strings.Contains(r, "Don't add tasks.") {
		t.Fatalf("a finished run may add tasks through a round:\n%s", r)
	}
	if strings.Contains(r, "propose a fix round") {
		t.Fatalf("a round needs no ask; asking after the last round is the failed-final rule's:\n%s", r)
	}
	// run 33880f82's lead read "so ask before it" as "ask whether to complete", and asked
	for _, gone := range []string{"only when the human says so", "so ask before it"} {
		if strings.Contains(finished, gone) {
			t.Fatalf("the lead must not wait for the human's word to complete (%q):\n%s", gone, finished)
		}
	}
	if !strings.Contains(finished, "without asking whether to") {
		t.Fatalf("the run-finished rule must say not to ask whether to complete:\n%s", finished)
	}
	// a code fix committed at wrap-up skips review and costs the land a full Check (run 33880f82)
	if !strings.Contains(finished, "A code defect is never a wrap-up commit") {
		t.Fatalf("the run-finished rule must keep code out of the wrap-up:\n%s", finished)
	}
	if strings.Index(finished, AskTool("claude")) > strings.Index(finished, "wsh jarvis complete") {
		t.Fatalf("a question must come before complete, which closes the tab:\n%s", finished)
	}
	// leads filed in-feature leftovers as chunks, which became a follow-up run with its own plan review
	// (d20dc06e, dec24c70, d276b206): round work is set by area, not age, and a second round takes what the first left
	if strings.Contains(finished, "whatever a round left") {
		t.Fatalf("what a round left goes to the next round while one is left:\n%s", finished)
	}
	for _, want := range []string{
		"in the feature the run built or in a file it changed, even when it predates the run",
		"a check a worker can write",
		"a failure on the base in code the run did not touch",
		"which says again whether a round is left",
	} {
		if !strings.Contains(finished, want) {
			t.Fatalf("run-finished rule missing round-work scope %q:\n%s", want, finished)
		}
	}
	// accept spawns the first tasks, so an amend after it misses them (run 6c7652be)
	if strings.Index(r, "carry each accepted finding") > strings.Index(r, "dag planreview accept") {
		t.Fatalf("the plan review rule must amend before accept:\n%s", r)
	}
	for _, want := range []string{
		"wsh jarvis dag submit --round --plan <fix plan>",
		"the engine counts the rounds",
		// the human, not the engine, lifts the cap after a failed last round
		"`One more round`",
		`wsh jarvis dag submit --round --granted "<the human's words>" --plan <fix plan>`,
		`wsh jarvis dag planreview accept "<the human's reason>"`,
		// an accepted finding goes to a pending task, not to a post-final wrap-up commit (run 33880f82)
		"first carry each accepted finding into the pending tasks it affects with `wsh jarvis dag amend <task>",
		"end each commit you make for this run with the line `Arc-Run: r1`",
		// the land runs after complete; run dc7d6de0's lead completed a failed final and never said it would hold
		"a failed final stage holds the land: completing does not merge the branch",
		"`wsh runs land <run> --force`",
		// run 94a265f6's lead could only offer two ways to complete, and the human had to come back to land it
		"the question is what to do with the land",
		"`wsh jarvis complete --report <file> --force-land`, only on that answer",
		// run 72262859's lead read the run-finished exemptions into a failed final, fixed nothing, and the land held
		"fix every failing step, one already on the base or outside the goal included",
		// a failure outside the code (docker down, a killed step) is the human's rerun, not a fix round
		"a wake that says the human reran the final stage, or that a step was killed from outside",
		"write no fix plan for it, drop one you started",
		"a rerun spends no round",
	} {
		if !strings.Contains(strings.ToLower(r), strings.ToLower(want)) {
			t.Fatalf("rules missing %q:\n%s", want, r)
		}
	}
	// the engine counts the rounds, and three of them are not "at most 2"
	if strings.Contains(r, "at most 2 rounds") {
		t.Fatalf("the rules still name a round count the engine owns:\n%s", r)
	}
}

// runs of a project land in a line, so complete can come back with the land queued or being resolved: the lead reads
// that as the land under way, and knows its tab closes with the dag done but stays through a forced land in line
func TestOrchestrationRulesNameAQueuedLand(t *testing.T) {
	r := OrchestrationRules("r1", "", "", "", false)
	for _, want := range []string{
		"`land queued`",
		"`land resolving`",
		"neither is a failure or a hold",
		"you do not land it again",
		"with the dag done, this tab closes whatever the land is doing",
		"a land forced past it that is still queued keeps this tab open until it lands",
		"a forced land can come back `land queued` or `land resolving`",
	} {
		if !strings.Contains(strings.ToLower(r), want) {
			t.Fatalf("rules missing %q:\n%s", want, r)
		}
	}
}

// the launch prompt cuts the ceremony run b2d7fab1 went through (findings 4 to 7): the path is stated, not
// asked; the design goes into the spec file with one approval; the engine commits the files and reviews the plan.
func TestEngineLaunchPromptCutsTheCeremony(t *testing.T) {
	for _, runtime := range []string{"claude", "pi"} {
		p := BuildOrchestratePrompt("ship auth", nil, runtime, false)
		for _, want := range []string{
			"State the path you take",
			"only when it is genuinely unclear",
			"write the design straight into the spec file",
			"Don't ask for approval section by section",
			"Any approval of something longer than its question carries the file's absolute path on its first line",
			"the engine commits the spec and plan to the run's branch at submit",
			"don't ask the human to review the plan or pick an execution mode: the engine reviews the plan",
		} {
			if !strings.Contains(p, want) {
				t.Fatalf("%s launch prompt missing %q:\n%s", runtime, want, p)
			}
		}
		if strings.Contains(p, "Don't commit the spec or plan and") {
			t.Fatalf("%s launch prompt still says the spec and plan stay uncommitted:\n%s", runtime, p)
		}
	}
}

// leads spent 7 to 14 min writing 17 to 88 KB plans that pasted each task's code (runs 09-29 and 09-30);
// writing-plans asks for complete code, so the prompt overrides that one rule and keeps what a worker cannot decide
func TestEngineLaunchPromptPlansCarryDecisionsNotCode(t *testing.T) {
	for _, runtime := range []string{"claude", "pi"} {
		p := BuildOrchestratePrompt("ship auth", nil, runtime, false)
		for _, want := range []string{
			"except its complete-code rule",
			"the design decisions it makes",
			"the files it owns",
			"any interface or signature another task relies on",
			"its acceptance criteria with the focused tests that prove them",
			"not the implementation, which its worker writes",
		} {
			if !strings.Contains(p, want) {
				t.Fatalf("%s launch prompt missing %q:\n%s", runtime, want, p)
			}
		}
	}
}

// a mockup-driven run still wrote a 9 to 19 KB spec restating the mockup; the mockup is the design, and the
// human's one approval moves to the decisions made beyond it
func TestEngineLaunchPromptSkipsTheSpecWhenAMockupSettlesTheDesign(t *testing.T) {
	for _, runtime := range []string{"claude", "pi"} {
		p := BuildOrchestratePrompt("ship auth", nil, runtime, false)
		for _, want := range []string{
			"When the goal names a mockup or design canvas that settles the design, write no spec file",
			"the `Spec review` question is the mockup's absolute path on its first line, then one `- ` line per decision you make beyond it",
			"its absolute path on the plan's `**Prototype:**` line",
			"submit without `--spec`",
		} {
			if !strings.Contains(p, want) {
				t.Fatalf("%s launch prompt missing %q:\n%s", runtime, want, p)
			}
		}
	}
}

// a principle like "merge back when done" had the lead doing what the engine owns (finding 1)
func TestEngineRunPromptsPutTheContractOverPrinciples(t *testing.T) {
	ps := waveobj.PrincipleList{{ID: "wt", Text: "Use worktree"}}
	for name, p := range map[string]string{
		"plan lead": PlanLeadPrompt(ps, "r1", "", "/repo/plan.md", "", false, "wake"),
		"goal lead": BuildOrchestratePrompt("ship auth", ps, "claude", false),
	} {
		if !strings.Contains(p, "- Use worktree\n"+ContractWinsLine+"\n\n") {
			t.Fatalf("%s prompt must follow its principles with the contract line:\n%s", name, p)
		}
	}
	if strings.Contains(BuildOrchestratePrompt("ship auth", nil, "claude", false), ContractWinsLine) {
		t.Fatal("with no principles there is nothing for the contract to win over")
	}
}

func TestOrchestrationRulesForbidAttributionTrailers(t *testing.T) {
	if r := OrchestrationRules("run-1", "", "", "", false); !strings.Contains(r, "Co-Authored-By") {
		t.Fatalf("the lead commits too; its rules must forbid attribution trailers:\n%s", r)
	}
}

func TestOrchestrationRulesOmitMissingPaths(t *testing.T) {
	r := OrchestrationRules("run-1", "", "", "", false)
	if strings.Contains(r, "Spec:") || strings.Contains(r, "Plan:") {
		t.Fatalf("a dag without files names none:\n%s", r)
	}
	if !strings.HasPrefix(r, "You are the lead for run run-1. The engine schedules") {
		t.Fatalf("rules must open with the run:\n%s", r)
	}
}

// a lead started after its plan was submitted has no goal to brainstorm: it works by the rules, and its
// first message is the event that needed it
func TestPlanLeadPromptStartsFromTheRulesAndTheWake(t *testing.T) {
	wake := "wake: 1 question waiting. wsh jarvis dag asks"
	p := PlanLeadPrompt(nil, "run-1", "", "/repo/plan.md", "", false, wake)
	if !strings.HasPrefix(p, OrchestrationRules("run-1", "", "/repo/plan.md", "", false)) {
		t.Fatalf("the rules come first:\n%s", p)
	}
	if !strings.HasSuffix(p, "\n\n"+wake) {
		t.Fatalf("the wake ends the prompt:\n%s", p)
	}
	if strings.Contains(p, "brainstorming") {
		t.Fatalf("a plan-input lead has nothing to brainstorm:\n%s", p)
	}
	principled := PlanLeadPrompt(waveobj.PrincipleList{{ID: waveobj.LegacyGlobalPrincipleID, Text: "be tidy"}}, "run-1", "", "/repo/plan.md", "", false, wake)
	if !strings.HasPrefix(principled, "Work by these principles:\nbe tidy\n"+ContractWinsLine+"\n\n") {
		t.Fatalf("the run's principles lead the prompt, as they do for a goal-run lead:\n%s", principled)
	}
}

// the engine runs Verify and Setup through sh or Git Bash; a lead left guessing wrote a command for the
// wrong shell in acceptance 2
func TestPlanAuthorIsToldTheShell(t *testing.T) {
	if !strings.Contains(PlanFormat, "POSIX shell") {
		t.Fatalf("the plan format must name the shell Verify and Setup run in:\n%s", PlanFormat)
	}
}

// A lead told only the Depends on SYNTAX writes whatever shape it happens to think of: the same goal
// produced six lanes from one harness and one serial chain from another. Both surfaces a plan author
// reads have to say that independent tasks run at the same time.
func TestPlanAuthorIsToldToSplitByIndependentWork(t *testing.T) {
	if !strings.Contains(PlanFormat, "at the same time") || !strings.Contains(PlanFormat, "independently") {
		t.Fatalf("the plan format must say independent tasks run at the same time:\n%s", PlanFormat)
	}
	for _, runtime := range []string{"claude", "pi"} {
		p := BuildOrchestratePrompt("ship auth", nil, runtime, false)
		if !strings.Contains(p, "what can proceed independently") {
			t.Fatalf("%s launch prompt does not tell the lead to split the plan by independent work:\n%s", runtime, p)
		}
	}
}

// A harness's own commit instructions ask for a credit line and agents follow them over the repo's rules,
// so every prompt that tells an agent to commit has to countermand it — the merge strip only covers lane
// squashes, and a quick run's commit lands straight on the branch.
func TestEveryCommittingPromptCarriesTheNoAttributionRule(t *testing.T) {
	for name, p := range map[string]string{
		"quick":               BuildQuickPrompt("add a spinner", nil, "claude"),
		"orchestrate launch":  BuildOrchestratePrompt("ship auth", nil, "claude", false),
		"orchestration rules": OrchestrationRules("run-1", "", "", "", false),
	} {
		if !strings.Contains(p, NoAttributionRule) {
			t.Errorf("%s prompt tells the agent to commit but never forbids an attribution trailer:\n%s", name, p)
		}
	}
}

// one session ran a 29-task plan through a subagent per step and dispatched 96: every prompt that sets an
// agent working states the cap the hook enforces, so the agent plans for it instead of being refused
func TestEveryWorkingPromptCarriesTheSubagentCap(t *testing.T) {
	for name, p := range map[string]string{
		"quick":               BuildQuickPrompt("add a spinner", nil, "claude"),
		"orchestrate launch":  BuildOrchestratePrompt("ship auth", nil, "claude", false),
		"orchestration rules": OrchestrationRules("run-1", "", "", "", false),
	} {
		if !strings.Contains(p, SubagentCapRule) {
			t.Errorf("%s prompt never states the subagent cap:\n%s", name, p)
		}
	}
	if !strings.Contains(BuildOrchestratePrompt("ship auth", nil, "claude", false), "a subagent per task, is not bounded: it is architectural, and the engine runs it") {
		t.Error("the launch prompt must send a plan worked a subagent per task to the engine")
	}
}

// one lead ask packed three decisions into a five-line body: every prompt that has a lead ask the human
// says how to shape a question
func TestAskingPromptsCarryTheAskShapeRule(t *testing.T) {
	for name, p := range map[string]string{
		"claude launch":       BuildOrchestratePrompt("ship auth", nil, "claude", false),
		"pi launch":           BuildOrchestratePrompt("ship auth", nil, "pi", false),
		"orchestration rules": OrchestrationRules("run-1", "", "", "", false),
	} {
		if !strings.Contains(p, AskShapeRule) {
			t.Errorf("%s prompt never says how to shape a question:\n%s", name, p)
		}
	}
	if strings.Contains(BuildOrchestratePrompt("ship auth", nil, "claude", true), AskShapeRule) {
		t.Error("an autonomous launch prompt asks nothing, so it carries no ask shape rule")
	}
}

func TestOrchestrationRulesCoverReviewAndDownstream(t *testing.T) {
	r := OrchestrationRules("run-1", "", "", "", false)
	for _, want := range []string{
		"- a task passed review with a note for later tasks:",
		"wsh jarvis dag amend <task>",
		"wsh jarvis dag tell <task>",
		"never add, remove or reorder tasks",
		"- review failed: the wake carries the first finding, and the rest are in `wsh jarvis dag status <task>`.",
		"wsh jarvis dag sendback <task>",
		"wsh jarvis dag approve <task>",
	} {
		if !strings.Contains(r, want) {
			t.Fatalf("rules missing %q:\n%s", want, r)
		}
	}
}

func TestRunFinishedReportIsJudgmentOnly(t *testing.T) {
	rules := OrchestrationRules("run-1", "", "", "", false)
	for _, want := range []string{
		"wsh jarvis dag report <task> [section]",
		"one line per task on what it did",
		"the decisions you made (answers, skips, tells, sendbacks, a round) and why",
		"Found not fixed and Not verified sections",
		"the engine records those",
	} {
		if !strings.Contains(rules, want) {
			t.Errorf("rules missing %q:\n%s", want, rules)
		}
	}
	for _, gone := range []string{"worktrees left behind (tasks whose status", "(landed, unverified, answered, forwarded"} {
		if strings.Contains(rules, gone) {
			t.Errorf("rules still ask for %q", gone)
		}
	}
}

func TestRulesSayWhereAFixPlanGoes(t *testing.T) {
	r := OrchestrationRules("r1", "", "", "", false)
	if got := strings.Count(r, fixPlanHome); got != 2 {
		t.Fatalf("want the fix plan's place named in both the run-finished and the failed-final rule, got %d:\n%s", got, r)
	}
}

// the ON answer is typed into the lead's open picker at 60ms per rune, and a wake is typed as one line
func TestAutonomousTexts(t *testing.T) {
	const want = "The human is away and this run is now autonomous: decide this as you would recommend, record the call in your report, and stop asking."
	if AutonomousOnAnswer != want {
		t.Fatalf("AutonomousOnAnswer = %q, want %q", AutonomousOnAnswer, want)
	}
	if n := utf8.RuneCountInString(AutonomousOnAnswer); n >= 160 {
		t.Fatalf("AutonomousOnAnswer is %d runes; typing it must stay short", n)
	}
	q := []baseds.AgentAskQuestion{{Question: "Spec review", Header: "Spec review", Options: []baseds.AgentAskOption{{Label: "Approve"}, {Label: "Request changes"}}}}
	if err := agentask.ValidateAnswers(q, []baseds.AgentAnswerItem{{Text: AutonomousOnAnswer}}, false); err != nil {
		t.Fatalf("AutonomousOnAnswer is not a valid free-text answer: %v", err)
	}
	for name, s := range map[string]string{"rules": AutonomousRules, "on wake": AutonomousOnWake, "off wake": AutonomousOffWake} {
		if strings.ContainsAny(s, "\r\n") {
			t.Errorf("%s must be one line:\n%s", name, s)
		}
	}
	if !strings.HasPrefix(AutonomousOnWake, "wake: ") || !strings.HasSuffix(AutonomousOnWake, AutonomousRules) {
		t.Errorf("the ON wake is a wake line carrying the rules:\n%s", AutonomousOnWake)
	}
	if !strings.HasPrefix(AutonomousOffWake, "wake: ") || !strings.Contains(AutonomousOffWake, "Ask me") || !strings.Contains(AutonomousOffWake, "already made stand") {
		t.Errorf("the OFF wake says approvals are back to Ask me and past calls stand:\n%s", AutonomousOffWake)
	}
}

// nobody is at an autonomous lead's terminal: no brainstorm questions, no path question, no Spec review
func TestLaunchPromptAutonomous(t *testing.T) {
	for _, runtime := range []string{"claude", "pi"} {
		p := BuildOrchestratePrompt("ship auth", nil, runtime, true)
		for _, gone := range []string{"Spec review", "AskUserQuestion", "ask_user_question", "superpowers:brainstorming", "the human's yes"} {
			if strings.Contains(p, gone) {
				t.Errorf("%s autonomous launch prompt carries %q:\n%s", runtime, gone, p)
			}
		}
		for _, want := range []string{
			"Goal: ship auth",
			"nobody is at this terminal",
			"Classify the path yourself",
			"- spike:",
			"- bounded: implement it here",
			"- architectural:",
			// the spec is committed from the run's tree: one written in the main checkout is a second copy the land holds on
			"write the design straight into a spec file in your working directory, never in the project's main checkout",
			"write the decisions you make beyond it, with why, into the plan's header",
			"wsh jarvis dag submit --plan <plan path> --spec <spec path>",
			"wsh jarvis complete --commit $(git rev-parse HEAD) --report <that file>",
			NoAttributionRule,
			AutonomousRules,
			strings.TrimRight(PlanFormat, "\n"),
		} {
			if !strings.Contains(p, want) {
				t.Errorf("%s autonomous launch prompt missing %q:\n%s", runtime, want, p)
			}
		}
		if off := BuildOrchestratePrompt("ship auth", nil, runtime, false); strings.Contains(off, AutonomousRules) {
			t.Errorf("%s asking launch prompt carries the autonomous rules:\n%s", runtime, off)
		}
	}
}

func TestOrchestrationRulesAutonomous(t *testing.T) {
	off := OrchestrationRules("r1", "C:/p/spec.md", "C:/p/plan.md", "eff-1", false)
	on := OrchestrationRules("r1", "C:/p/spec.md", "C:/p/plan.md", "eff-1", true)
	if strings.Contains(off, AutonomousRules) {
		t.Fatalf("asking rules carry the autonomous rules:\n%s", off)
	}
	if on != off+"\n"+AutonomousRules {
		t.Fatalf("autonomous rules must be the asking rules plus AutonomousRules:\n%s", on)
	}
	if !strings.Contains(on, `wsh jarvis dag planreview accept "autonomous run"`) {
		t.Fatalf("autonomous rules must accept a failed plan review themselves:\n%s", on)
	}
	// the asking rules offer --force-land on the human's answer; the autonomous ones only forbid it
	if n, never := strings.Count(AutonomousRules, "--force-land"), strings.Count(AutonomousRules, "never with `--force-land`"); n != never {
		t.Fatalf("AutonomousRules names --force-land other than to forbid it:\n%s", AutonomousRules)
	}
	// the asking rules offer `One more round` (--granted) on the human's answer, and the engine refuses a grant on an
	// autonomous run: the autonomous lead reads those rules too, so these only forbid it
	if n, never := strings.Count(AutonomousRules, "--granted"), strings.Count(AutonomousRules, "never a round with `--granted`"); n == 0 || n != never {
		t.Fatalf("AutonomousRules names --granted other than to forbid it:\n%s", AutonomousRules)
	}
}

func TestPlanLeadPromptAutonomous(t *testing.T) {
	wake := "wake: 1 question waiting. wsh jarvis dag asks"
	if p := PlanLeadPrompt(nil, "run-1", "", "/repo/plan.md", "", true, wake); !strings.HasPrefix(p, OrchestrationRules("run-1", "", "/repo/plan.md", "", true)+"\n\n") {
		t.Fatalf("an autonomous plan lead starts from the autonomous rules:\n%s", p)
	}
	if p := PlanLeadPrompt(nil, "run-1", "", "/repo/plan.md", "", false, wake); strings.Contains(p, AutonomousRules) {
		t.Fatalf("an asking plan lead carries the autonomous rules:\n%s", p)
	}
}
