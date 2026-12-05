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
  - `Harness`.
  - `Done`, `NotDoing`, `FailedIf`: the kickoff's three answers.
  - `Landing`: `branch` or `main` (spec 3).
  - `Baseline`: the chunk count at hand-off (spec 2).
  - `HandoffTs`.
  - `Pending []string`: lines owed to the conductor.
  - `PausedTs`, `CheckIn`, `Finished`: spec 2.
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
  - refuse an initiative that already has one.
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
  - calls `EffortHandoffCommand`, which fills `Done`, `NotDoing`, `FailedIf`, `Landing`, `Baseline` and `HandoffTs`;
  - with the branch landing, opens the initiative branch (spec 3);
  - sends `brainstorm: approved`.
- **Refused** (EC-CONDUCTOR-KICKOFF) for an empty done line, no chunks, or a landing that is neither `branch` nor
  `main`.
- The kickoff skips the builder check, which judges a design a run builds, not intent.

**Lines Arc owes the conductor.**

- Every line starts `initiative: ` so the skill can tell them from the person's. Lines owed while the conductor
  cannot take them queue in `Conductor.Pending`. They are sent joined in one message, never twice.
- They are sent by a pass beside `notifyOrigins` and `notifyWorkerParents`, in the run queue's loop, with the same
  rules:
  - held while the conductor is working or asking;
  - a sleeping conductor is woken for them (`wakeAgent`);
  - a conductor whose tab is gone is replaced by a new one on the same initiative, which gets the lines as its first
    turn.
- Which events owe a line:
  - **A run's outcome** needs nothing new: a run the conductor starts has `OriginTabId` = its tab, so
    `notifyOrigins` already tells it how the run ended and wakes it.
  - **A worker's notice** needs nothing new: chunk 15.
  - **New lines** (Kael's wording):
    - `chunk unblocked: <label>` when the person moves a blocked chunk back (the effort mutate path, skipped when
      the conductor made the change itself);
    - `chunk due: <label>` when a chunk's due day comes (`main`'s chunk-due rule);
    - `resumed`, `check-in: keep going`, `check-in: stop`, `usage limit reset` (spec 2);
    - `restarted`, when a conductor mid-turn was replaced.
- **Not taken:** Kael's own resume and restart (`ResumeSession`, `RestartSession`, `settleAtBoot`). `main`'s wake,
  agentsleep and agentrestore already bring an agent back, and chunk 15 uses them for workers.

**Runs and workers the conductor starts.**

- A run whose origin tab is a conductor (`session:conductor` on `OriginTabId`'s tab) gets these at `createRun`:
  - orchestrator mode; a quick run is refused, since it has no task review, Verify or Final;
  - Approvals = Autonomous, whatever the profile says;
  - `--effort` = the conductor's initiative when left out.
  `--chunk` is still required, as `main` requires it now. `wsh runs start` passes `OriginTabId` already.
- **EC-CHUNK-BUSY** (Kael `f14319383`): a run on a chunk another run is still working (planning, plan review,
  executing) is refused for every caller. A held run does not count, so a retry after a hold still starts.
  `jarvis.RunWorking` is the one test.
- **Workers' questions:**
  - A conductor's worker asks in its terminal and ends its turn. The question reaches the conductor as chunk 15's
    notice, and the conductor answers with `wsh agents send`.
  - A worker that raises a structured ask instead (AskUserQuestion, `wsh ask`) is routed to the project's
    Gatekeeper: `ResolveAskOwner` resolves a worker whose parent is a conductor to the initiative's project channel.
    A routine ask is answered there.
  - A fork the Gatekeeper escalates goes to the conductor as a line (`ask from worker <tab8>: <question>`) rather
    than to the person. The conductor answers it or parks the chunk (spec 2).
  - Why: the owner's decision. The Gatekeeper is `main`'s answer to routine asks, and the conductor holds the
    kickoff the fork is judged against.
- **An unsettled approve is refused** (Kael `f14319383`): `wsh agents send` refuses `brainstorm: approved` to a tab
  whose attached brainstorm.json the pane's Approve would hold back (EC-NOT-SETTLED, naming the parts and the lines
  that settle them). `brainstormcheck.ApproveBlocker` ports the pane's `approveBlocker` rule
  (`brainstormmodel.ts:1876`), so the two cannot drift, and a Go test runs the same cases as the TS test.

**Context.**

- **Compaction at a chunk boundary:** when a run-outcome line is owed and the conductor's context share
  (`AgentUsage.ContextPct`) is at 30% or more, Arc compacts it before sending. It uses agentsleep's compaction send
  (`sendCompact`) with the conductor's own keep/drop text: keep the kickoff, the chunks' state, the calls and why;
  drop file contents and run logs. At 40% it compacts at any prompt. Claude only.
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
  - Every brief names `wsh effort show <oid> --kickoff`.
  - Run independent chunks side by side.
  - The workflow menu:
    - a worker with brainstorm or design;
    - a one-task run;
    - a bounded run;
    - a run from a spec the conductor writes itself (its in-process fork where the harness has one).
  - No quick runs.
  - One retry, then park the chunk as blocked with both reports.
  - Log every call as a chunk note.
  - The check-in is Arc's.
  - Finish with `wsh effort finish --report <file>` (spec 2).
  - The table of `initiative:` lines.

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

- `CHANGELOG.md` `Added`, `<!-- big -->` with a shot of the kickoff's hand-off bar: an initiative can run on its own.
  After a short kickoff, its conductor splits it, works each chunk through workers and autonomous runs, and asks you
  only at the check-in, a parked chunk and the end.
- `docs/guide/initiatives.md` (or the initiatives section of the Jarvis guide): Run autonomously, the kickoff, what
  the conductor does, what reaches you.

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
- Live: a scenario shows the hand-off bar on a fixture kickoff brainstorm.json, and Hand off calls the command
  (stubbed in the scenario).
- By hand (`docs/hand-checks.md`): run a small real initiative autonomously from kickoff to its first landed run,
  before the conductor drives anything bigger (owner's condition).
