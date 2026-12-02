# Close many runs at once

Date: 2026-11-29. Status: design, from a brainstorm (`.superpowers/brainstorm/bulk-close-runs/`).

## Why

One agent that starts many quick runs (`wsh runs start`) leaves a session per run in the Agent tree, finished or not.
Today the only way to clear them is one run at a time: Close run on the run row, or Close agent on each. The tree
already has multi-select (Ctrl/Shift+click, right-click → "Close N agents"), but that Close skips every agent that
belongs to a run, so run agents can be picked and never closed together.

Two ways in, both wanted:

1. **Close on picked rows covers run agents.** Picking several rows and choosing Close also closes the runs they
   belong to.
2. **"Close the N finished runs" in the agent header's run chip menu.** One entry that clears every finished run the
   agent started.

## What exists today

- Multi-select: `rowSelectionAtom` (`agenttree.tsx:351`), `toggleRow` / `extendRow` (`agenttreemodel.ts:876`, `:892`).
  Only `parent` and `lead` rows are selectable (`selectableRowIds`, `agenttreemodel.ts:869`).
- The picked rows' right-click menu (`agenttree.tsx:~4043`) offers Pair, Discuss together and Close, labelled by
  `closePickedLabel` (`consumers.ts:389`) and run through `confirmCloseAgents` (`agentactions.ts:180`).
- `closablePicked` (`agenttreemodel.ts:920`) drops every agent with a `runId` ("a run's lead or worker is closed from
  its run").
- Closing a run: `confirmCloseRun(title, tabIds)` (`agentactions.ts:130`) always asks first. Its tab ids come from
  `runAgentsOf(lineage, agents, runId)` (`runlineage.ts:271`), as `RunRow`'s Close run does (`agenttree.tsx:1898`).
  `leadRunTabIds` (`runlineage.ts:307`) and `startedRunTabIds` (`donesuggest.ts:39`) are the same walk for a lead and
  for an agent's landed started runs.
- `confirmCloseAgents` closes at once when nothing is working, else confirms naming the working ones
  (`closePickedConfirm`, `consumers.ts`); then a toast ("Closed N agents") and `done()` clears the selection. Closed
  sessions go on the reopen stack (`closeSessions` → `noteClosed`), conversations stay in Conversations.
- The header run chip (`agentheader.tsx:~420–503`): `runMenuSections(own, origin, started)` (`headermodel.ts:186`)
  builds the menu of runs this agent started (`useRunsStartedBy`, `runoriginstore.ts:152`). Its hover × only hides
  finished started runs from the chip (`hideStartedRuns`); it closes nothing. A finished run is
  `finishedRun({ status, land, landPath })` (`runorigin.ts:69`).

## Design

### 1. Close on picked rows closes the runs of picked run agents

- When two or more rows are picked, Close takes every picked row, run agents included.
- A picked agent with a `runId` (a lead, or a quick run's agent) closes **every session its run still holds**: lead,
  workers, reviewers. A picked plain agent closes just itself.
- **Agent's call (builder question 1):** a run's sessions are `runAgentsOf(lineage, agents, runId)` joined with every
  roster agent whose `runId` is that run's id. A quick run's agent has no lineage role (`runRoleOf` returns null for a
  non-orchestrator run with no dag, `runlineage.ts:127`), so `runAgentsOf` alone returns nothing for it. One new pure
  helper does the join; `lineageOf` is not changed. Runs that a quick-run agent started in turn (nested under it
  through `lineage.origins`) are separate runs and do not close with it.
- The sessions are deduplicated (two picked rows of one run close it once).
- **Agent's call (builder question 3):** Close on picked rows closes the whole run, the open session included when it
  is one of that run's workers or stage sessions, as Close run does. No run is left with a session under a lead-less
  row.
- Mixed picks close in one go. The label counts runs and agents apart: "Close 3 runs and 2 agents", "Close 3 runs",
  "Close 2 agents", with "· N working" when any session in the set is working (Agent's call, from the builder part).
- Selectable rows stay as today (`parent`, `lead`). A `run` row with no lead is still closed by its own Close run.

### 2. "Close the N finished runs" in the run chip menu

- The run chip's menu (`click.kind === "menu"`) gains one entry, after the run sections: "Close the N finished runs"
  ("Close the finished run" when N = 1).
- N counts the runs this agent started (`useRunsStartedBy`) that are finished (`finishedRun`) **and** still hold at
  least one open session (the run-sessions helper above non-empty). The entry is absent when N = 0.
- **Agent's call (builder question 4):** N includes finished runs already hidden from the chip with ×. Hiding never
  closed anything, and the entry's job is to free sessions; otherwise those sessions could not be reached from the
  header.
- **Agent's call (builder question 5):** the entry shows on any agent's chip that has finished started runs with open
  sessions, a lead's or a quick-run agent's included. The × rule (`back == null && ownRunId == null`) stays for the ×
  only: it is about not hiding the agent's own run.
- It closes every open session of those runs, and only those: runs another agent started are cleared from that
  agent. The agent itself is never in the set.
- Once closed, those runs also leave the chip, as `hideStartedRuns` does. **Agent's call (builder question 5):** runs
  closed from picked rows leave their origin agent's chip the same way.

### 3. Confirm only when something is working

Both entries follow `confirmCloseAgents`' rule, not `confirmCloseRun`'s:

- Nothing in the set is working: close at once, toast what closed ("Closed 12 runs", "Closed 3 runs and 2 agents").
- Something is working: a confirm names the working sessions (`closePickedConfirm`'s wording), its confirm button is
  the same label as the menu entry.
- **A picked run that is not finished also confirms** (builder question 2, your answer), even when every session in
  it is idle: an orchestrator lead between wakes, or a run waiting on a land or on you, reads idle. The confirm names
  each such run as still going. `closePickedConfirm` then takes runs as well as sessions. The chip path only takes
  finished runs, so this never fires there.
- Conversations stay in Conversations to resume; closed sessions go on the reopen stack as `closeSessions` does.
- After Close on picked rows, the selection clears (`done`).

## Left to the builder (confirmed)

- Mixed selection closes all at once; the label counts runs and agents apart.
- Selectable rows unchanged; a lead-less `run` row keeps its own Close run.
- "Finished" is `finishedRun`; the chip entry is hidden at N = 0 and counts only runs with open sessions.
- Closed runs leave the chip; picked rows are unselected.
- One `CHANGELOG.md` line under Added.

## Shape of the change

- Pure logic, tested beside it (no render tests):
  - `agenttreemodel.ts`: `closablePicked` stops dropping run agents and returns, per pick, the sessions it closes
    plus a run id when it is a run's; dedup across picks. Update `agenttreemodel.test.ts:1852+` (the test at `:1878`
    that expects run agents to be dropped flips).
  - `consumers.ts`: a label and toast for runs + agents (keep `closePickedLabel`'s output for the plain-agent case so
    the Resource Manager is unchanged). Tests in `consumers.test.ts`.
  - A pure "finished runs with open sessions" helper for the chip (in `headermodel.ts` or `runorigin.ts`), tested.
- Wiring: `agentactions.ts` (a close-runs path reusing `closeSessions` / `closePickedConfirm`), `agenttree.tsx` (the
  picked menu), `agentheader.tsx` (the chip menu entry).
- `CHANGELOG.md`: one Added line, e.g. "Close several runs at once: pick their rows and Close, or Close the finished
  runs from an agent's run chip."

## Checks

- `npx vitest run frontend/app/view/agents/agenttreemodel.test.ts frontend/app/view/agents/consumers.test.ts` plus
  the helper's test file; `task check:ts`.
- Live: pick two quick-run agents and a plain agent → right-click shows "Close 2 runs and 1 agent", closes at once
  with a toast; with one working → confirm names it. Header chip of an agent with finished runs → "Close the N
  finished runs" closes them and they leave the chip; entry gone when none remain. `arc:ux-check` once at the end
  (menu entry appearing/disappearing, toast, selection clearing).
