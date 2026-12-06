# Kael sync 12-04, chunk 16 (1 of 3): the conductor, its kickoff and the lines Arc owes it

Initiative: Kael sync 12-04 (effort e6cc6bed), chunk 16, first of three specs. The other two:
`2026-12-05-kael-sync-conductor-brakes-design.md` (Pause, the check-in, usage limits, the cards, how it shows) and
`2026-12-05-kael-sync-conductor-landing-design.md` (the initiative branch and the final Merge). This one comes first
and the other two build on it.

Fork references (cutoff `902eb174b`): the design
`git show 902eb174b:docs/superpowers/specs/2026-12-02-autonomous-initiative-pipeline-design.md`, the package
`pkg/conductor` (session.go, deliver.go, events.go, reground.go), `skills/conductor/SKILL.md`, the kickoff
(`frontend/app/view/agents/brainstormcheck.tsx` `KickoffBar`, `brainstormsend.ts` `handOffKickoff`,
`wshserver_effortauto.go` `handoffAutonomy`), and Kael's two guards past the cutoff, from `f14319383`
(EC-CHUNK-BUSY, `brainstormcheck.ApproveBlocker`). As in every sync, nothing merges: the behaviour is rebuilt on
`main`'s parts. It needs chunk 15 (agent workers) landed first.

## Owner's decisions (2026-12-04, 2026-12-05)

- The conductor runs under `main`'s Jarvis autonomy, not Kael's Autonomy record (`pkg/effortauto`'s eight-state
  machine is not taken).
- Autonomy is opted into per initiative (Kael's "Run autonomously" and the kickoff), on `main`'s parts:
  - its runs start with Approvals = Autonomous;
  - its workers' routine asks go through the project's Gatekeeper;
  - the initiative keeps only Pause, the doubling check-in and the landing, as a few fields Arc enforces.
- It is tried on a small initiative, and a hand check is added, before it drives anything.

## What it is

An initiative's **conductor** is one long-lived agent bound to that initiative. After a short kickoff with the
person, it splits the initiative into chunks and works each one: a worker (chunk 15) with the brainstorm or design
skill, or an orchestrator run with Autonomous approvals. It answers its workers, reads what each run landed and left
open, re-plans, and writes every call as a chunk note. The person follows it in Jarvis and on its agent card, and is
asked only at the kickoff, a parked chunk, the doubling check-in and the end (spec 2 of 3).

## Calls made for main's shape

**The record: fields, not a state machine.**

- `waveobj.Effort` gains `Conductor *EffortConductor`. Its fields:
  - `Tab`: the conductor's tab id.
  - `Harness`: `claude` for now, since the skip flag, the compaction and the re-ground hook are Claude's.
  - `Goal`: the `--goal` text, so a reopened conductor's launch prompt still has it.
  - `Done`, `NotDoing`, `FailedIf`: the kickoff's three answers.
  - `Landing`: `branch` or `main`. Only `main` is accepted until spec 3: `branch` is refused (EC-CONDUCTOR-LANDING,
    "the initiative branch comes with the landing spec; choose main"), and spec 3 replaces that one check with
    opening the branch.
  - `Baseline`: the chunk count at hand-off (spec 2): the chunks that are not skipped, not proposed and not saved for
    later (`conductor.ChunkTotal`).
  - `HandoffTs`.
  - `Pending []string`: lines owed to the conductor.
  - `DueTold []string`: each `label|due` already sent as a `chunk due` line, so a due chunk's line goes once.
  - `PausedTs`, `CheckIn`, `Finished`: spec 2, which adds `UsageUntil`, `Report`, `Planned` and `Stopped`.
- An initiative is autonomous while `Conductor` is set. What it is doing reads off the fields:
  - in kickoff while `HandoffTs` is 0;
  - paused while `PausedTs` > 0;
  - at its check-in while `CheckIn`;
  - finished while `Finished`;
  - otherwise driving.
- There is no `State` field and no transition table. Arc refuses what the fields say no to (spec 2) and nothing else.
  Why: the owner's decision. The fields are what Arc enforces; Kael's states only named them.
- The kickoff lives on the record, not in a file. `wsh effort show <oid> --kickoff` prints the done line, non-goals,
  failure criteria and landing, and the conductor's briefs name that command. Why: `main`'s effortstore writes no
  files beside an initiative, and one place that does not drift is the record itself.

**Starting.**

- **Run autonomously** on an opened initiative in Jarvis (the initiative head, `initiativesheet.tsx`), the palette
  command of the same name, and `wsh effort auto <effort> [--goal "<what it should achieve>"]` do two things:
  - set `Conductor` and start the conductor;
  - refuse an initiative that already has a live one (EC-CONDUCTOR-EXISTS).
  The initiative head shows the button, and the palette row (`effort:auto`), while the initiative has a project and no
  live conductor (`Conductor` nil, finished, or its tab gone). The palette's row checks status and project only: it
  holds an `EffortSummary`, which names no conductor, so the server's refusal covers a live one and shows as a toast.
  With one live, the head's existing "Go to agent" already finds it.
  - An initiative whose conductor's tab is gone (the person closed it) is run again the same way: the record is kept
    and a new tab opens, whose first turn carries the owed lines plus `initiative: restarted`.
- The conductor's tab opens on chunk 15's backend tab path, as a top-level agent: no `agent:parenttab`.
  - Tab meta: `session:conductor` and `session:effort` = `effort:<oid>`, `session:project`, and
    `session:label` "Conductor: <title>".
  - The project is the initiative's (`Effort.Project`). An initiative with none is refused, naming
    `wsh effort project`.
- **Permissions:** the conductor runs with the skip flag, as a run's lead does, since nobody is at its terminal
  between kickoff and end. Its workers default to it (chunk 15's rule). Kael's `bypassPermissions` is the same
  choice. It is written down here because it is the one place an agent outside a run skips prompts by default.
- The launch prompt names the initiative and its goal, says whether the kickoff is fresh or the work goes on, and
  ends "Load the arc:conductor skill" (Kael `launchPrompt`).
- Not taken for now: the New initiative form's Approvals choice. An initiative is made as today, then run
  autonomously. Why: `main`'s form is not the New run window's frame Kael rebuilt it on; it can follow as a small
  chunk.

**The kickoff.**

- The conductor runs it as a brainstorm (`arc:brainstorm`, the pane Arc already draws). It settles the done line,
  the non-goals, what would make it fail even if it works, and last the landing, asked as the pane's last question.
- The brainstorm.json gets a top-level `kickoff` record (`{effort, done, notdoing, failedif, landing}`). The pane
  then shows **Approve and hand off to the conductor** in place of "Approve and start run" (`ApproveBar`,
  `brainstormcheck.tsx:373`). The bar names the project and the landing, and **Hand off** does three things:
  - reads the four answers from the `kickoff` record in brainstorm.json and calls `EffortHandoffCommand`, which fills
    `Done`, `NotDoing`, `FailedIf`, `Landing`, `Baseline` and `HandoffTs`;
  - with the branch landing, opens the initiative branch (spec 3; until then the branch is refused, below);
  - sends `brainstorm: approved`, after the call returns.
  The Chat card's Approve on a kickoff file is the same Hand off. A second call with the same answers is harmless.
- **Refused** for an empty done line, no chunk that counts (one that is not skipped, not proposed and not saved for
  later), or a landing that is neither `branch` nor `main`
  (EC-CONDUCTOR-KICKOFF), and for `branch` until spec 3 (EC-CONDUCTOR-LANDING). So the conductor skill's kickoff
  offers only `main` and writes `"landing": "main"`; the pane shows it on its "Lands on" line.
- The kickoff skips the builder check, which judges a design a run builds, not intent.

**Lines Arc owes the conductor.**

- Every line starts `initiative: ` so the skill can tell them from the person's. Lines owed while the conductor
  cannot take them queue in `Conductor.Pending`. They are sent joined in one message, never twice: a line is taken off
  `Pending` before it is delivered and put back at the front when the delivery fails, so a crash between the two loses
  it, which the conductor's next `wsh effort show` covers.
- They are sent by a pass beside `notifyOrigins` and `notifyWorkerParents`, in the run queue's loop, with the same
  rules:
  - held while the conductor is working or asking;
  - a sleeping conductor is woken for them (`wakeAgent`);
  - a conductor whose tab is gone is not reopened by the pass. On `main` an agent tab survives a restart
    (agentrestore) and sleeps rather than closes, so a gone tab is one the person closed: that is their stop, and the
    lines wait in `Pending`. Run autonomously again (any of its three doors) reopens it with the record kept, and its
    first turn carries the owed lines plus `initiative: restarted`. Kael's replacement existed for its own tab sweep,
    which `main` does not have (chunk 1 was skipped).
- **`runs:wakeorigin` does not apply to a conductor.** With it off, `notifyOrigins` sends nothing, and a conductor
  would never hear a run end. A run whose origin tab is a conductor is always notified, and a sleeping conductor is
  always woken (also for a worker's notice), for run outcomes and for its own lines.
- Which events owe a line:
  - **A run's outcome** needs nothing new: a run the conductor starts has `OriginTabId` = its tab, so
    `notifyOrigins` already tells it how the run ended and wakes it (`originMessage` is the text, not an `initiative:`
    line).
  - **A worker's notice** needs nothing new: chunk 15.
  - **New lines** (Kael's wording):
    - `chunk unblocked: <label>` when the person moves a blocked chunk back, noticed in `EffortMutateCommand` only
      (the person's path: no other status writer moves a chunk out of blocked); a change whose author's session is
      `agent:<conductor tab>` sends nothing;
    - `chunk due: <label>` for a chunk whose `Due` is on or before today (the local date, as the attention list reads
      it) and whose status is pending, active or blocked, once per `label|due` (`Conductor.DueTold`);
    - `ask from worker <tab8>: <question>` (below);
    - `resumed`, `check-in: keep going`, `check-in: stop`, `usage limit reset` (spec 2);
    - `restarted`, when the person closed the conductor's tab and ran it autonomously again.
- **Not taken:** Kael's own resume and restart (`ResumeSession`, `RestartSession`, `settleAtBoot`). `main`'s wake,
  agentsleep and agentrestore already bring an agent back, and chunk 15 uses them for workers.

**Runs and workers the conductor starts.**

- A run whose origin tab is a conductor (`session:conductor` on `OriginTabId`'s tab) gets these at `createRun`:
  - orchestrator mode: an empty mode becomes orchestrator before the plan resolves, and an explicit quick or pipeline
    mode is refused (EC-CONDUCTOR-MODE, naming `--mode orchestrator`), since a quick run has no task review, Verify
    or Final;
  - Approvals = Autonomous, set after the profile default, whatever the request or the profile says;
  - `--effort` = the conductor's initiative when left out;
  - `--chunk` is required of a conductor's run (EC-CONDUCTOR-CHUNK). It is not required of other callers: `main` checks
    it only when `--effort` is set, and that is unchanged. The `wsh` client still refuses `--chunk` without `--effort`
    before the request leaves, so the conductor skill passes both.
  `wsh runs start` passes `OriginTabId` already.
- **EC-CHUNK-BUSY** (Kael `f14319383`): a run on a chunk another run is still working (planning, plan review,
  executing) is refused for every caller. A held run does not count, so a retry after a hold still starts.
  `jarvis.RunWorking` is the one test.
- **Workers' questions:**
  - A conductor's worker asks in its terminal and ends its turn. The question reaches the conductor as chunk 15's
    notice, and the conductor answers with `wsh agents send`.
  - A worker that raises a structured ask instead (AskUserQuestion, `wsh ask`) is routed to the project's
    Gatekeeper: `ResolveAskOwner` resolves a worker whose `agent:parenttab` is a conductor tab to the initiative
    project's channel (`wstore.ChannelAtPath`), with the classifier task "Initiative <title>. Done when: <done>. Not
    doing: <notdoing>." A routine ask is answered there.
  - A fork the Gatekeeper escalates goes to the conductor as a line rather than to the person:
    `initiative: ask from worker <tab8>: <question>` with its options and how to answer, and the "@you" post is
    skipped. The ask itself stays on the person's attention list as any agent's ask does. The conductor answers with
    `wsh agents answer <tab> <answers-json>` (its own workers only, one answer item per question), or parks the chunk
    (spec 2).
  - When the project's Gatekeeper is off (or the project has no channel), a conductor's worker's structured ask skips
    classification and goes straight to the conductor as the same `ask from worker` line.
  - Why: the owner's decision. The Gatekeeper is `main`'s answer to routine asks, and the conductor holds the
    kickoff the fork is judged against.
- **An unsettled approve is refused** (Kael `f14319383`): `wsh agents send` refuses `brainstorm: approved` to a tab
  whose attached brainstorm.json the pane's Approve would hold back (EC-NOT-SETTLED, naming the parts and the lines
  that settle them). `brainstormcheck.ApproveBlocker` ports `main`'s TS `approveBlocker`
  (`brainstormmodel.ts:1876`), not the fork's Go (whose order and wording differ), so the two cannot drift. It holds
  only the parts of the rule the file decides: a run Arc is starting or queuing (`starting`, `queued`) is the pane's
  own state and is not read. Both tests run one case file, `pkg/brainstormcheck/testdata/approve-cases.json`, with
  exact strings.

**Context.**

- **Compaction at a chunk boundary:** when a run-outcome line is owed and the conductor's context share is at 30% or
  more, Arc compacts it before sending. It uses agentsleep's compaction send (`sendCompact`) with the conductor's own
  keep/drop text: keep the kickoff, the chunks' state, the calls and why; drop file contents and run logs. At 40% it
  compacts at any prompt. Claude only.
  - The share is the statusline usage's `ContextPct`. `main` keeps no usage on the roster (`LatestAgentStatus` drops
    stateless usage events); the only record is `orchestrate.workerContexts`, in tokens, which also keeps the
    percentage. An unknown share compacts nothing.
  - One compaction per held send: when a send is due and the share passes its threshold, Arc sends the compaction,
    holds the send while it is pending (`compactPending`, with its give-up), then delivers whatever the share is.
- **Re-grounding:** a `SessionStart` hook with matcher `compact` runs `wsh effort reground --inject`, which prints
  the initiative, its kickoff and "re-read `wsh effort show <oid> --kickoff`", as `jarvis dag rules --inject`
  re-grounds a run's lead (`wshcmd-installhooks.go:70`).
- **Not taken:** Kael's fresh session when a compaction leaves the share high, and the 1-hour prompt-cache env
  (`main` has no long-cache setting). Propose either later from what a real initiative shows.

**The skill.**

- `skills/conductor/SKILL.md`, ported from Kael's 252 lines and rewritten to `main`'s commands. Its rules:
  - Arc holds the brakes, and a refused start is not retried.
  - Never hold a process to wait; end the turn.
  - Date gates are chunk due days.
  - The kickoff as above.
  - Every brief names `wsh effort show <oid> --kickoff`; the skill never names a kickoff file.
  - Run independent chunks side by side.
  - The workflow menu:
    - a worker with brainstorm or design;
    - a one-task run;
    - a bounded run;
    - a run from a spec the conductor writes itself (its in-process fork where the harness has one).
  - No quick runs; every `wsh runs start` it shows names `--mode orchestrator --effort <oid> --chunk "<label>"`, and
    no flag for approvals (Arc forces Autonomous).
  - One retry, then park the chunk as blocked with both reports. A refused start is not retried; EC-CHUNK-BUSY means
    wait.
  - Workers: `wsh agents start/read/send/close`, and `wsh agents answer` for a worker's structured ask.
  - Log every call as a chunk note.
  - Date gates are chunk due days (`wsh effort chunk due <oid> "<label>" <date>`), kept on a pending, active or
    blocked chunk.
  - The check-in is Arc's (spec 2).
  - Finish: `wsh effort finish --report <file>` is spec 2's. Until it lands, the skill says: keep the report as a chunk
    note and set the initiative done.
  - The table of lines: a run's outcome (`notifyOrigins`' own text, `originMessage`), a worker's notice, and the
    `initiative:` lines this spec sends (`chunk unblocked`, `chunk due`, `restarted`, `ask from worker`). Spec 2's
    (`resumed`, `check-in: …`, `usage limit reset`) are marked "with Pause and the check-in".
  - The kickoff offers only the main landing until spec 3.
  - Not kept from the fork: its idle sweep and tab sweep. `main` sleeps idle agents itself.

## Not taken

- `pkg/effortauto`'s state machine, actions and error codes: replaced by the fields and the refusals they drive.
- Kael's kickoff file in the vault (`effortstore.WriteFile`): the kickoff is on the record.
- The tab sweep's conductor rule (chunk 1 was skipped; `main` parks tabs its own way).
- The New initiative form rebuilt on the New run frame (above).
- Fresh-session-after-compaction and the 1-hour cache env (above).

## Fork file to main file

| Fork | Main |
|---|---|
| `pkg/effortauto` (state machine, `GateStart`, `GateRun`, `KickoffFile`) | `waveobj.EffortConductor` fields; the gate in `createRun` and `AgentsStartCommand` (spec 2) |
| `pkg/conductor/session.go` (start, bind, busy mark, idle stop, boot settle) | `pkg/conductor/start.go` on chunk 15's tab path; sleep and restore are agentsleep's and agentrestore's |
| `pkg/conductor/deliver.go`, `events.go` (Pending queue, delivery, replace) | `pkg/conductor/lines.go` (the pure queue and line text) + `wshserver_conductorlines.go` (the pass beside `notifyOrigins`) |
| `pkg/conductor/reground.go`, deliver.go `compactDue` | `pkg/conductor/context.go` (when to compact, the keep/drop text) + `wsh effort reground --inject` |
| `wshserver_effortauto.go` `startAutonomy`, `handoffAutonomy` | `wshserver_conductor.go` `EffortAutoCommand`, `EffortHandoffCommand` |
| `brainstormcheck.tsx` `KickoffBar`, `brainstormsend.ts` `handOffKickoff`, `brainstormmodel.ts` `kickoffReady` | the same names in `main`'s files, beside `ApproveBar` |
| `f14319383` `jarvis.RunWorking`, EC-CHUNK-BUSY, `brainstormcheck.ApproveBlocker` | same |
| `skills/conductor/SKILL.md` | same, rewritten to `main`'s commands |

## Docs and changelog

- `CHANGELOG.md` `Added`, `<!-- big -->`: an initiative can run on its own. Run autonomously starts its conductor,
  which settles a short kickoff with you, then splits the work, drives each chunk through workers and autonomous
  runs, and asks you only when it is stuck. The line ends `<!-- shot: none -->`: a run's agents run no CDP, and
  `whatsnew.test.ts` needs the picture to exist. The hand check takes the picture of the hand-off bar after the try
  (`node scripts/whatsnew-shot.mjs conductor-kickoff --selector "[data-brainstorm-kickoff-bar]"`) and swaps the
  comment.
- The Initiatives section of the Jarvis guide (`docs/guide/jarvis.md`): Run autonomously and its three doors, the
  kickoff and Hand off, what the conductor does, what reaches you, and that closing its tab stops it and Run
  autonomously reopens it. `docs/guide/agent-integration.md` lists the skill.

## Checks

- Go:
  - `pkg/conductor`: the line queue (never twice, held while working or asking), the compaction rule, the launch
    prompt.
  - `wshserver`:
    - `EffortAutoCommand` refusals;
    - the hand-off and its refusals;
    - `createRun` from a conductor (quick refused, Autonomous forced, effort defaulted);
    - EC-CHUNK-BUSY;
    - the unsettled-approve refusal;
    - a Gatekeeper escalation from a conductor's worker becoming a line.
  - `brainstormcheck.ApproveBlocker` against the TS cases.
- Frontend: `kickoffReady` and the bar's model (`brainstormmodel.test.ts`).
- Live: the scenarios `conductor-kickoff` (the hand-off bar on a fixture kickoff brainstorm.json; Hand off calls the
  command, stubbed in the scenario) and `conductor-start` (Run autonomously on the initiative head and in the
  palette).
- By hand (`docs/hand-checks.md`): run a small real initiative autonomously from kickoff to its first landed run,
  before the conductor drives anything bigger (owner's condition); a worker's structured ask under a conductor; the
  compaction at 30% before a run's outcome, and the re-ground text after it.
