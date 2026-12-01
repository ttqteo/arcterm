# Detached commands under the agent that ran them

Fast track (3 tasks). Task 1 (Go store, RPC, generated bindings) and Task 2 (the pure tree model) run side by side;
Task 3 wires the poll, the rows, the peek, the scenario and the changelog. Every design call is in the spec's
"Decisions made while planning" section; a task names the decisions it carries out.

**Spec:** `docs/superpowers/specs/2026-12-01-detached-in-tree-design.md`
**Verify:** `node scripts/verify.mjs ./pkg/devservers/... ./pkg/wshrpc/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs detached-tree monitor-tasks`

### Task 1: The store and the wire: stop detection, tail, dismiss, cap, migration, two RPCs
**Depends on:** none
**Model:** sonnet
**Files:** `pkg/devservers/detached.go`, `pkg/devservers/detached_test.go`, `pkg/devservers/devservers_os.go`, `pkg/wshrpc/wshrpctypes_devservers.go`, `pkg/wshrpc/wshserver/wshserver_devservers.go`, `pkg/wshrpc/wshserver/wshserver_devservers_test.go`, `pkg/wshrpc/wshclient/wshclient.go`, `frontend/app/store/wshclientapi.ts`, `frontend/types/gotypes.d.ts`

Spec decisions 1–8. Interface Task 3 relies on (names exact):
- `DetachedLaunch` gains `StopMs` (`stopms`), `Tail []string` (`tail`), `Dismissed` (`dismissed`), all omitempty.
- `type ProcProbe struct { Alive func(int32) bool; CreateMs func(int32) (int64, bool) }`;
  `ListDetached(path string, probe ProcProbe, nowMs int64) ([]DetachedLaunch, error)` (not dismissed, oldest first,
  writes the file when a stop or the migration changed it); `DismissDetached(path string, pid int32, startMs int64) error`;
  an OS probe constructor in `devservers_os.go`.
- RPC `ListDetachedCommand(ctx) (*CommandListDetachedRtnData, error)` → `{launches: DetachedLaunch[]}` and
  `DismissDetachedCommand(ctx, CommandDismissDetachedData{pid, startms}) error`, then `task generate` (never hand-edit
  the generated files). `DetachedLaunches` and `readMachineHolders` keep working on both file versions.

Acceptance (`go test ./pkg/devservers -run 'Detached'` and `go test ./pkg/wshrpc/wshserver -run 'Detached'`):
- a running launch lists with `stopms` 0; a launch whose pid is gone, and one whose pid's creation time was read
  outside the slack, list stopped with `stopms` = now and the log's tail; an unread creation time leaves it running;
- the stop time and tail survive a re-read with a later `nowMs` (unchanged), and a stopped launch never reads running;
- a dismissed launch drops out of the list; dismissing a running launch errors; dismissing an unknown one is nil;
- `RecordDetached` keeps an earlier record of the same pid; the cap drops dismissed oldest first, then stopped oldest
  first, and passes 64 rather than drop a running launch (the old `...OneRecordPerPid` test is rewritten to this);
- a version-1 bare array file: on the first list, stopped launches are written dismissed, running ones list, the file
  becomes `v: 2`, and a second list does not migrate again;
- the handler test: `ListDetachedCommand` renames the owner to the block's current name.

### Task 2: The pure model: which detached rows a tree row shows, and their words
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/app/view/agents/treedetached.ts`, `frontend/app/view/agents/treedetached.test.ts`

Spec decisions 9, 10 and 11 (the synthesized task). Define its own structural input type (as `treeservers.ts` does with
`TreeServer`), so it needs nothing generated: `TreeDetached = { pid; startms; cmd?; log?; owner?: { tabid? }; stopms?;
tail? }`. Exports Task 3 relies on (names exact):
- `rowDetached<L extends TreeDetached>(launches: readonly L[] | null, tabId: string, now: number): DetachedTreeRow<L>[]`
  — the launches whose `owner.tabid` is `tabId`, oldest `startms` first, each as
  `{ key: "detached:<pid>:<startms>", launch, label, sub, lastLine: string | null, stopped: boolean }`;
- `detachedPeekTask(launch: TreeDetached): BackgroundTask` — the synthesized task of decision 11.

Acceptance (`npx vitest run frontend/app/view/agents/treedetached.test.ts`): rows attach by `tabid` only (another tab's
and an ownerless launch are left out; null input gives none); order is by `startms` and does not change when one stops;
running sub `detached · running · 5m`; stopped sub `detached · stopped · <clockTime>` with `lastLine` the tail's last
non-empty line (null with no tail); empty command reads `detached command`; the peek task's ids, status, output file and
times.

### Task 3: The rows in the tree, the peek, dismiss, the scenario
**Depends on:** Task 1 (uses `RpcApi.ListDetachedCommand`, `DismissDetachedCommand` and the generated `DetachedLaunch`), Task 2 (uses `rowDetached` and `detachedPeekTask`)
**Model:** sonnet
**Files:** `frontend/app/view/agents/detachedstore.ts`, `frontend/app/view/agents/agenttree.tsx`, `frontend/app/view/agents/backgroundtaskpeek.tsx`, `scripts/cdp/scenarios-detached-tree.mjs`, `scripts/cdp/scenarios.mjs`, `CHANGELOG.md`

Spec decisions 10–13 and the spec's "Where it shows", "While it runs", "When it ends" and "Actions on the row".
- `detachedstore.ts`: `detachedReadingAtom`, `loadDetached()`, `useDetachedPoll()` (one poll, mounted once where the
  Agent surface always is), `dismissDetached(launch)` (optimistic, logs and reloads on failure).
- `agenttree.tsx`: `BackgroundTaskRows` takes the detached rows too (after the task rows, never folded, not counted
  toward `TASK_FOLD_AT`, shown for a sleeping agent); the peek lookup and orphan clearing cover both kinds, so a detached
  peek is not cleared as an orphan. The agent row passes `rowDetached(…, agent.id, now)`; `TerminalRow` gets the same
  band with no task rows. A stopped row has a dismiss button (`aria-label="Dismiss"`, `data-testid="detached-row-dismiss"`)
  that does not open the peek and closes the row's peek if open. Rows carry `data-testid="detached-row"`,
  `data-detached-state="running|stopped"`. No stop button, no copy-path item. Agent row state is untouched.
- `backgroundtaskpeek.tsx`: the optional `detached` prop of decision 11.
- `CHANGELOG.md`: one `Added` line (not big).

Acceptance: scenario `detached-tree` in `scripts/cdp/scenarios-detached-tree.mjs`, registered in `scenarios.mjs`, with
steps that each assert and screenshot: (1) a running row under the fixture agent shows the command and
`detached · running · …`; (2) a click opens the peek showing the log's first line, and a second click closes it;
(3) after the process exits (it runs ~6 s; trigger `loadDetached` or wait for the poll), the row reads
`detached · stopped · …` with the log's last line on its third line; (4) dismiss removes the row and a fresh list does
not bring it back. Teardown dismisses whatever it recorded and stops the process. `monitor-tasks` still passes (the
shared band and peek).
