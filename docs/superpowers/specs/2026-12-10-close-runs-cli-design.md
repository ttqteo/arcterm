# Close finished runs from the CLI

Date: 2026-12-10. Brainstorm: `.superpowers/brainstorm/close-runs-cli/brainstorm.json`.

## Intent

The person asked an agent to close the runs that had landed. The agent could not: `wsh` has no command that closes a
run's sessions. `wsh runs ack` only clears the attention list; the run's rows stay in the Agent tree. An agent should
be able to close them when the person asks, the way the ✓ Close run on a landed row does.

## What exists today

- `wsh agents close <tab>` (`pkg/wshrpc/wshserver/wshserver_agentclose.go`) closes only the caller's own idle worker,
  and only tabs on the live roster. A tab whose agent exited is off the roster, so it cannot close a run's leftovers.
- The ✓ Close run (`frontend/app/view/agents/landedclose.tsx` → `confirmCloseRun` in `agentactions.ts`) closes the
  run's tabs one by one with CloseTab → `wcore.DeleteTab`. The run's tabs come from `runAgentsOf` and the lineage roles
  in `runlineage.ts`.
- Each tab names its own run in tab meta `jarvis:runoref` (`run:<oid>`). A task, reviewer or verifier run is a quick
  run carrying the lead run's `dagoref` (plus `taskid`, `stagerole` or `review`). So the tabs of run R are the tabs
  whose run is R, or whose run has R's `dagoref`.
- `wcore.ParkEndedRunTabs` (`pkg/wcore/parktabs.go`) moves tabs of runs that ended over 24 h ago from the workspace's
  `TabIds` into `ParkedTabIds`.
- `wsh runs ack <run-id>` (`cmd/wsh/cmd/wshcmd-runs.go`) acknowledges a finished run's outcome.
- Initiative "Misc: bugs and polish" chunk 10 asks for this gap (`wsh agents close --done-runs`).

## The command

`wsh runs close <run-id>...` closes every tab the named runs still hold: the lead, its workers, plan reviewers, end
reviewers and the verifier. It closes through `wcore.DeleteTab`, the same path as the ✓, so each conversation stays in
Library.

`wsh runs close --landed` closes the sessions of every landed run in the project (the cwd's project, as the other
`wsh runs` subcommands resolve it). Cancelled runs and runs that ended without landing are left alone; those close by
name or by their row. Naming run ids and `--landed` together is an error.

What counts as landed (builder question 1, the person's answer): a run whose `Land.State == "landed"`, or a run with
status `done` and no land at all (`Land == nil`): quick runs, and orchestrator runs in a checkout-landing project or an
unborn repo, whose work is already in the checkout. A done run whose land is held or failed is not landed.

Agent's call (builder question 2): `--landed` selects only landed runs that still hold at least one tab in `TabIds`.
Runs with only parked tabs or none are not listed and not acked, so one call never clears attention items for old
runs the person did not ask about. A run named by id that has nothing open prints one line and is still acked.

Agent's call (builder question 3): a named id that is a child run (task, reviewer, verifier, land-resolver: a run
carrying another run's `dagoref`) resolves to its lead run. "Over" is judged on the lead, and the lead's whole set of
tabs closes. The output names the lead it resolved to.

Output: one line per run, saying how many sessions it closed, and one line per run or tab it refused with the reason.
A run with nothing left to close prints that it had nothing open. The exit code is non-zero when anything was refused.

## Which tabs close

- Only tabs in the workspace's `TabIds` (the rows the tree shows). Tabs in `ParkedTabIds` stay parked and untouched.
- A tab belongs to run R when its `jarvis:runoref` is R, or names a run whose `dagoref` equals R's.
- The session that started the run (`origintabid`) is not one of its sessions and stays open.
- Tabs of other runs are never touched.

## What it refuses

- A run that is not over: refused whole, nothing of it closes. Agent's call (builder question 4): "not over" is
  `Run.Status` planning, awaiting-review, executing, blocked or paused, and also a `done` run whose land is pending,
  queued or resolving (a resolver may be merging). Only done and cancelled runs with no land in flight are over.
  A run-queue entry id (`q-…`) is refused as a run not started. `--yes` never overrides a run-level refusal.
- Inside an ended run, a tab whose agent still works or waits on a question is refused unless `--yes`. A sleeping or
  exited session closes.

## Ack

Closing a run also acks its outcome, as `wsh runs ack` does, so it leaves the attention list. A run with nothing to
ack is not an error.

Agent's call (builder question 5): close acks the verification only (`AckRun` without `Land`). A held land is not
dismissed: its attention item stays, because it is about work that is not on the base yet.

## Tests and docs

Go tests in `pkg/wshrpc/wshserver` (or beside the lookup, if it lives in `pkg/wcore`):

- a run's tabs are found by its own id and by shared `dagoref`;
- parked tabs and tabs of other runs are untouched; the origin tab stays;
- a running run is refused;
- a working or asking tab is refused without `--yes` and closed with it;
- `--landed` picks only landed runs, not cancelled or unlanded ones.

Docs: the `arc:runs` skill (`skills/`) names the command; one CHANGELOG line under Added; close chunk 10 of
"Misc: bugs and polish" (`c4b3b0cb-337d-4e17-85d4-4c77a8efd31c`) with a note.

## Left to the builder

The RPC name and types (run `task generate` after), the exact output lines, and where the tab lookup lives
(`wshserver` beside agentclose, or `wcore` beside parktabs).
