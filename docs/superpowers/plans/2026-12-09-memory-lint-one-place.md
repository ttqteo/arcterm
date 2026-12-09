# Gom memory lint về một chỗ — plan

Chat stops drawing a memory lint card per agent. Lint warnings become memhygiene Reviews counted by the existing Setup
badge, a code-only pass refreshes them at session start, and the Memory tab gets Fix all (one headless model call,
applied as one change with backup and Undo). The spec's "Builder's decisions" section (numbered 1–12) settles every
call this plan refers to as "decision N".

**Spec:** `docs/superpowers/specs/2026-12-09-memory-lint-one-place-design.md`
**Verify:** `node scripts/verify.mjs ./pkg/memhygiene ./pkg/wshrpc/... ./pkg/remotemode/... ./claude/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs setup-memory setup-memory-lint chat-memlint-gone`

### Task 1: Wire types and the Fix all command
**Depends on:** none
**Model:** sonnet
**Files:** `pkg/wshrpc/wshrpctypes_memhygiene.go`, `pkg/wshrpc/wshserver/wshserver_memhygiene.go`, `pkg/memhygiene/fix.go`, `pkg/wshrpc/wshclient/wshclient.go`, `frontend/app/store/wshclientapi.ts`, `frontend/types/gotypes.d.ts`

Land the interface every other task builds on (decisions 1, 2, 7, 9). In `wshrpctypes_memhygiene.go`:
- `MemEvidence.Rule string \`json:"rule,omitempty"\`` with the five rule values as exported constants
  (`MemRule_Unindexed = "unindexed"`, `MemRule_DeadIndexLink = "dead-index-link"`, `MemRule_FileGone = "file-gone"`,
  `MemRule_NoName = "no-name"`, `MemRule_TaskGone = "task-gone"`).
- `MemChange.Lint bool \`json:"lint,omitempty"\``; add `fix` to the `Kind` comment.
- `MemBatch.Kind string \`json:"kind,omitempty"\`` ("" routine, `MemBatch_Fix = "fix"`).
- `MemHygieneProject.Fixing *MemAsk \`json:"fixing,omitempty"\`` (Fix all running; `ChangeId` empty).
- `MemOp.Writes []MemWrite \`json:"writes,omitempty"\`` and `type MemWrite struct { Name string \`json:"name"\`; Body string \`json:"body"\`; Remove bool \`json:"remove,omitempty"\` }` (names relative to `Op.Folder`; `MEMORY.md` may be one).
- `FixMemoryLintCommand(ctx, CommandFixMemoryLintData) error` on `MemHygieneCommands`, with `CommandFixMemoryLintData{Project string \`json:"project"\`}`; comment: starts Fix all and returns at once.

`wshserver_memhygiene.go` implements it as `return memhygiene.StartFix(data.Project)`. Create `pkg/memhygiene/fix.go`
holding only `func StartFix(project string) error` that returns an error saying Fix all is not built yet; Task 3
replaces the body. Run `task generate`; never hand-edit the generated files.

Acceptance: `go build ./...` passes (Windows: CGO_ENABLED=1 CC="zig cc -target x86_64-windows-gnu"), `task generate`
leaves no further diff on a second run, and `go test ./pkg/wshrpc/... -run 'XXX_none'` compiles.

### Task 2: Lint rules, lint Reviews, Still true record, code-only pass at session start
**Depends on:** Task 1 (uses `MemEvidence.Rule`, `MemChange.Lint`, `MemHygieneProject.Fixing`)
**Model:** sonnet
**Files:** `pkg/memhygiene/evidence.go`, `pkg/memhygiene/evidence_test.go`, `pkg/memhygiene/review.go`, `pkg/memhygiene/review_test.go`, `pkg/memhygiene/reason_test.go`, `pkg/memhygiene/check.go`, `pkg/memhygiene/check_test.go`, `pkg/memhygiene/types.go`, `pkg/memhygiene/entry.go`, `pkg/memhygiene/entry_test.go`, `pkg/memhygiene/quick.go`, `pkg/memhygiene/quick_test.go`, `pkg/memhygiene/session.go`, `pkg/memhygiene/session_test.go`, `pkg/wshrpc/wshserver/wshserver.go`

Decisions 1–6.
- evidence.go: set `Rule` on the three existing lint warnings (`:88` unindexed, `:94` dead index link, `:255` file
  gone). Add `no-name` (frontmatter has no `name`) and `task-gone` (a `` `task X` `` / `` `! task X` `` the
  project's `Taskfile.yml` at `projectPath` no longer has; skipped with no Taskfile; port `taskNames` and
  `referencedTasks` from `claude/arc-mod/hooks/memlint-core.ts`). Both are `evidenceToneWarn`, worded like the
  existing warnings (e.g. `"Has no name: in its frontmatter"`, `"Names a task Taskfile.yml no longer has: "` +
  code `task X`). `GatherEvidence`'s signature stays.
- types.go: `State.LintKept map[string]LintKeep \`json:"lintkept"\`` and `type LintKeep struct { Sha256 string \`json:"sha256"\`; Warns []string \`json:"warns"\` }` (key: lowercased absolute memory path; warn key `rule+"\x00"+code`).
- review.go: `ReviewChanges` gains a trailing `kept map[string]LintKeep` parameter (update every caller: check.go,
  review_test.go, reason_test.go). A memory with a `Rule` warning always gets a Review with `Lint: true`, judged or
  not, unless taken by another pending change or held by `kept` (hash equal and every current lint warn key in
  `Warns`). The Note of a Lint Review says Still true hides these findings until the file changes. Export a helper
  `LintWarnKeys(m Memory) []string` for Task 3 and quick.go.
- entry.go: `Decide` apply on an open `Lint` Review records `st.LintKept[path] = {hash after apply, its warn keys}`;
  undo of that Review deletes the entry.
- types.go/entry.go/check.go: an old state file loads `LintKept` nil: `make` it before any write into it.
- check.go: pass `prev.LintKept` / `st.LintKept`. `checkMerge` drops an open `Lint` Review the fresh set lacks even
  when its file is unchanged (MEMORY.md changes clear unindexed/dead-index-link warnings, which a Review's `Files`
  does not cover).
- quick.go: `func QuickCheck(project string) error`, the code-only pass of decision 3, merging open Reviews by
  memory exactly as decision 3 lists: same `Id` → update in place (keep `AskReason`/`AskError`/`AskedAt`);
  different `Id` → replace; no fresh Review → drop it if `Lint`, keep it otherwise. No model call; leaves `Seen`,
  `NextCheckAt`, `CheckedAt`, decided changes, agent proposals and every non-Review change untouched. It reads
  `SharedWith` and `Skip` from `Discover`, not from the state, and is a no-op (nil) when the project is unregistered,
  `Checking`, `Fixing`, skipped, or sharing its folder. Writes through `Update` (which publishes
  `memhygiene:update`).
- session.go: `func NoteSessionStart(cwd string)` per decision 5. It returns at once; the registry match, the
  `git rev-parse --git-common-dir` fallback and the per-project 3 s timer (one pass per window) all run in its
  goroutine, with panichandler; `quickFn` is a seam for tests. wshserver.go `publishEvent`: after the publish, for
  `data.Event == wps.Event_AgentStatus`, ReUnmarshal `data.Data` into `baseds.AgentStatusData` (as `outOfTurnStatus`
  does) and call `memhygiene.NoteSessionStart(st.Cwd)` when `st.Hook == baseds.AgentHook_SessionStart` and
  `st.Cwd != ""`.

Tests (focused, with the package's existing seams; no real ~/.claude): `go test ./pkg/memhygiene -run 'TestEvidence|TestReview|TestQuickCheck|TestNoteSessionStart|TestDecide'`, covering: each of the five rules sets its `Rule` and the two new ones fire or stay quiet (no Taskfile → no task rule; an alias counts; a glob is skipped); a judged check still raises the lint Review; a taken memory gets none; Still true on a lint Review holds it while the file and warnings are unchanged and raises it again on a new warning or an edited file, and Undo clears the record; QuickCheck keeps the judge's open changes and `Seen`/`NextCheckAt` byte-for-byte, adds a new lint Review, drops one whose warning is gone, keeps an existing one's `AskReason`, upgrades an open stale (non-Lint) Review in place to `Lint` when the unchanged memory gains a lint warning (one change, same `Id`, no duplicate), keeps a stale Review with `Lint=false` when its lint warnings go, does nothing while `Checking`, and does nothing for a project `Discover` reports sharing even when its state says otherwise; `go test ./pkg/memhygiene -run 'TestCheckMerge'` shows a full check dropping an open Lint Review whose warning cleared through a MEMORY.md edit; NoteSessionStart maps a subdir and a worktree (a real `git worktree add` in a temp repo) to the parent project, ignores an unregistered cwd, and runs one pass for three starts inside the window.

### Task 3: Fix all
**Depends on:** Task 2 (uses `QuickCheck`, `LintWarnKeys`, lint Reviews and `entry.go`)
**Model:** sonnet
**Files:** `pkg/memhygiene/fix.go`, `pkg/memhygiene/fix_test.go`, `pkg/memhygiene/apply.go`, `pkg/memhygiene/apply_test.go`, `pkg/memhygiene/auto.go`, `pkg/memhygiene/auto_test.go`, `pkg/memhygiene/entry.go`, `pkg/memhygiene/ask.go`, `pkg/memhygiene/sweep.go`, `pkg/memhygiene/sweep_test.go`

Decisions 7–9. `StartFix(project string) error` (fix.go, keeps Task 1's signature) refuses, before it returns, as
decision 7 says (incl. discovery `Skip` and `SharedWith` from `Discover`), sets `Fixing` and runs off the rpc context
with `checkTimeout`: `checkInventory`, pick the memories of open `Lint` Reviews no other pending change takes, build
the prompt and call `runModel` once, parse the JSON reply strictly (decision 8), build one `MemChange{Kind: "fix",
Title: "Fix all", Op.Folder, Op.Memories (memory files written or deleted), Op.Writes, Files with the hashes read for
the prompt, Diffs per file}`, and in one `Update` call `Apply` on it. Applied: append the change as `applied` (with
`ApplyId`, `BackupUntil`) and record a `MemBatch{Kind: "fix"}`. Conflict: store no change, set `LastError` to decision
9's text naming the file. Either way clear `Fixing`; then `QuickCheck`. A model or parse error writes no file, clears
`Fixing` and sets `LastError`; a fix that applied clears `LastError`. A panic is recorded like `entryRun`'s.
- apply.go: `applyBuild` case `fix`: put or remove `filepath.Join(op.Folder, w.Name)` for each write; no
  `applyIndexEdit`.
- entry.go / auto.go: undo of a `fix` change (Decide undo and `UndoBatch`) removes the change from `st.Changes` after
  restoring the backup, prunes its batch, and starts `QuickCheck` in a goroutine after the state write. `entryBegin`
  refuses while `Fixing`.
- ask.go: `StartAsk` refuses while `Fixing`.
- sweep.go: `sweepClearStale` clears a `Fixing` left by a previous process and sets `LastError` to
  `sweepInterrupted`.

Tests with `runModel` replaced: `go test ./pkg/memhygiene -run 'TestFix|TestApplyFix|TestUndoBatch|TestSweepClearStale'`, covering: a good reply writes the files, deletes the listed one and rewrites MEMORY.md, with a backup and one `fix` batch; Undo of the batch restores every byte and removes the change; a memory edited on disk between prompt and apply (edit it inside the fake `runModel`) writes nothing, stores no `fix` change (nothing pending, no batch), leaves the lint Reviews open and sets `LastError` naming that file; a second StartFix while one runs is refused; a malformed reply, an unknown name, a path separator, a write+delete of one file, and a model error each write nothing and set `LastError`; a memory taken by a judge change is not sent and that change is untouched; a sharing project is refused; Check and Ask are refused while fixing; a stale `Fixing` is cleared at startup.

### Task 4: Memory tab — Fix all, its states, the fix batch, the lint scenario
**Depends on:** Task 1 (uses the generated `FixMemoryLintCommand`, `fixing`, `lint`, `rule` and batch `kind`)
**Model:** sonnet
**Files:** `frontend/app/view/agents/memorymodel.ts`, `frontend/app/view/agents/memorymodel.test.ts`, `frontend/app/view/agents/memorystore.ts`, `frontend/app/view/agents/memorystore.test.ts`, `frontend/app/view/agents/setupmemory.tsx`, `frontend/app/view/agents/memorycard.tsx`, `scripts/cdp/memory-fixtures.mjs`, `scripts/cdp/memory-fixtures.test.mjs`, `scripts/cdp/scenarios.mjs`, `CHANGELOG.md`, `docs/hand-checks.md`

Read DESIGN.md and use `@theme` tokens. memorymodel.ts (pure, tested): `lintCount(p)` = open `lint` Reviews;
`fixAllState(p)` → hidden (no lint, or sharing), `ready` with label `Fix all · N`, `fixing` (`p.fixing` set: label
`Fixing…`, disabled), disabled while `checking` or an ask is live. `autoBatch` (and so `checkResult`'s "Arc applied
N") skips a batch with `kind === "fix"`; a new `fixBatch(p)` returns the newest fix batch that still has its change
applied, drawn as its own strip beside the routine one: `batchLine` for it reads `Fix all changed N files` (N = the
fix change's `files` length) with `Undo`. The change kind label for `fix` is `Fix all`. Tests in memorymodel.test.ts:
a routine and a fix batch side by side give two strips and the right check result. The badge needs no change: open
lint Reviews are pending, so `projectsToReview` counts them. A fix change is never pending (applied, or not stored). memorystore.ts:
`fixMemoryLint(project)` calls `RpcApi.FixMemoryLintCommand` through `busy`, then reloads; an error goes to
`memoryErrorAtom` (`Could not start Fix all in <project>: …`). setupmemory.tsx: the button sits beside Check now in
the project pane header (`data-memory-fix-all`, `data-memory-fix-state`), with motion per DESIGN.md; the fix strip
carries `data-memory-fix-batch`. memorycard.tsx draws an applied `fix` change's per-file diffs when it is opened from
the decided list.
CHANGELOG: one `Changed` line: the memory lint card no longer shows in each agent's Chat; memory problems are counted
on the Setup badge, and the Memory tab's Fix all fixes them with headless Claude, with Undo (not `<!-- big -->`).

Scenario `setup-memory-lint` (new, in scenarios.mjs; fixtures in memory-fixtures.mjs as new `lint`, `lintGone` and
`fixed` projects, with real hashes and backups like the others; `lintGone` holds an open lint Review but is registered
on a missing path, so the backend refuses its Fix all before any model call):
1. the nav rail's Setup badge shows a count that includes the `lint` project;
2. the `lint` project's pane shows `Fix all · N` and its lint Review row (its Still-true note);
3. a state with `fixing` set shows `Fixing…` disabled (rewrite the state file, wait for the update);
4. on `lintGone`, clicking Fix all shows the `Could not start Fix all in …` error and the button back to ready;
5. a state with `lasterror` set to a Fix all conflict text shows it in the pane the way a failed check does;
6. the `fixed` project shows the `Fix all changed N files` strip beside its routine strip; pressing its Undo takes
   shots at 0, 120 and 300 ms through the strip's fold, then the strip is gone and the fixture file's bytes are back.
Keep `setup-memory` passing. Run ux-check's code steps; as an Arc-run agent, run no CDP and add a `- [ ]` line to
`docs/hand-checks.md` for the Fix all button's state change, whose motion no step traces.

Tests: `npx vitest run frontend/app/view/agents/memorymodel.test.ts frontend/app/view/agents/memorystore.test.ts scripts/cdp/memory-fixtures.test.mjs`.

### Task 5: Remove the Chat card, the snooze, and the in-arcterm mod branch
**Depends on:** Task 1 (shares the generated files)
**Model:** sonnet
**Files:** `claude/arc-mod/hooks/register.ts`, `claude/arc-mod/hooks/memlint-core.ts`, `claude/arc-mod/hooks/memlint-core.test.ts`, `frontend/app/view/agents/memlintcard.ts`, `frontend/app/view/agents/memlintcard.test.ts`, `frontend/app/view/agents/memlintcardview.tsx`, `frontend/app/view/agents/transcriptprojection.ts`, `frontend/app/view/agents/transcriptprojection.test.ts`, `frontend/app/view/agents/chatmodel.ts`, `frontend/app/view/agents/chatmodel.test.ts`, `frontend/app/view/agents/chatconversation.tsx`, `frontend/app/view/agents/compacttranscript.tsx`, `frontend/app/view/agents/narrationtimeline.tsx`, `frontend/app/view/agents/agentsviewmodel.ts`, `pkg/memlintsnooze/memlintsnooze.go`, `pkg/memlintsnooze/memlintsnooze_test.go`, `pkg/wshrpc/wshrpctypes_memlint.go`, `pkg/wshrpc/wshrpctypes.go`, `pkg/wshrpc/wshserver/wshserver_memlint.go`, `pkg/wshrpc/wshserver/wshserver_memlint_test.go`, `pkg/wshrpc/wshclient/wshclient.go`, `frontend/app/store/wshclientapi.ts`, `frontend/types/gotypes.d.ts`
**Files:** `pkg/remotemode/web/static/projectors.js`, `pkg/remotemode/web/static/chatstepsmodel.js`, `pkg/remotemode/web/static/chat.js`, `pkg/remotemode/web/chatstepsmodel.test.js`, `scripts/cdp/scenarios-chat-memlint.mjs`, `docs/hand-checks-14.md`

Decisions 10–12. Housekeeping means deleting: grep every import (incl. `import type`, re-exports) before deleting a file.
- register.ts: inside arcterm (`active`) `lintMemoryDir` returns before linting: no notice, no toast. Outside arcterm
  stays as today (`lintContext` row). Delete `snoozeTextOf` and the imports it leaves unused; update the comment.
- memlint-core.ts: delete `memlintNotice`, `shouldShowCard`, `memlintFixPrompt`, `MemlintSnooze`, `liveSnoozes`,
  `unsnoozed`, `snoozedBy`, `isSnooze`, `snoozesOf` and their tests; keep `parseMemlintNotice` (its test builds the
  text inline) and everything the outside-arcterm path uses. Update the file's header comment.
- transcriptprojection.ts: a system record that `parseMemlintNotice` accepts is skipped (no entry). Remove the
  `memlint` kind from agentsviewmodel.ts, chatmodel.ts (`newest` marking), chatconversation.tsx (`MemlintCard`,
  `memlintActionable`, its memo key), compacttranscript.tsx, narrationtimeline.tsx; delete memlintcard.ts, its test
  and memlintcardview.tsx.
- Go: delete `pkg/memlintsnooze`, `wshrpctypes_memlint.go`, `wshserver_memlint.go` and its test; drop
  `MemlintSnoozeCommands` from `wshrpctypes.go`; run `task generate`. `~/.arc/memlint-snooze.json` is left on disk.
- remotemode: run `node scripts/sync-remote-web.mjs` to regenerate projectors.js; remove the `memlint` handling and
  comments from chatstepsmodel.js and chat.js and the marker test from chatstepsmodel.test.js.
- Rewrite `scripts/cdp/scenarios-chat-memlint.mjs` (its default export and the import in scenarios.mjs stay; do not
  edit scenarios.mjs) as one scenario `chat-memlint-gone`: a fixture agent whose transcript holds an old
  `[arc memory lint]` system notice between two replies; step 1 shows Chat drawing both replies and no memory lint
  card or row (no `[data-chat-memlint]`, no notice text in the conversation).
- `docs/hand-checks-14.md`: delete the open `- [ ]` entry for the memory lint card (it starts "The memory lint card
  shows at the top of a session in Chat"); the card is gone.

Tests: `npx vitest run frontend/app/view/agents/transcriptprojection.test.ts frontend/app/view/agents/chatmodel.test.ts claude/arc-mod/hooks/memlint-core.test.ts pkg/remotemode/web/chatstepsmodel.test.js pkg/remotemode/web/projectors.test.js`, `go build ./...`, and `claude plugin validate claude/arc-mod`. A transcript-projection test proves an old notice yields no entry.
