# Agent-rail scenario flakes: rail-verify's reset and rail-pinned's settle wait

**Effort:** effort:89a478a6-0fc9-4697-98af-6a75f924fb9e
**Spec:** `docs/superpowers/specs/2026-12-19-agent-rail-scenario-flakes-design.md`
**Verify:** `node scripts/verify.mjs`
**Check:** `node --check scripts/cdp/scenarios-rail-verify.mjs && node --check scripts/cdp/scenarios-rail-pinned.mjs`
**Final:** `node scripts/cdp/final-verify.mjs rail-verify rail-pinned agent-rail-tabs`

Fast track. Chunk 18 (agent-rail-tabs' Cockpit card) has no task: `644c71b15` already makes the arrange set
`cockpit.view` and `agent.projectFilter` and give the agent a real block (spec, "Chunk 18"). The Final still runs
`agent-rail-tabs`. Change only the step, wait or helper named below: no app code, no assertion or bound, no other step,
no CHANGELOG line. `scripts/*.mjs` are hand-formatted: never run prettier on them.

### Task 1: rail-verify's reset() restores x.tsx without git
**Depends on:** none
**Model:** sonnet
**Chunk:** rail-verify failed all 11 steps once: git checkout -- frontend/x.tsx in the fixture repo threw in reset(); did not recur, git's stderr is now in the detail (run de501e59 t-9)
**Files:** `scripts/cdp/scenarios-rail-verify.mjs`

Goal: remove the race between `reset()`'s `git checkout -- frontend/x.tsx` (needs `.git/index.lock`) and wavesrv's
Verify read, whose `git status` without `--no-optional-locks` (`pkg/verifyruns/gitchanges.go:99`) holds that lock while it
refreshes the stale index, or leaves it behind when killed at its deadline (spec, Decision 1).

- `reset()` restores `frontend/x.tsx` by writing its committed text with `writeFileSync`, not `ctx.git("checkout", …)`.
  One module constant holds that text (`export const x = 0;\n`), used by both the arrange's seed write and `reset()`.
- After the change, no `ctx.git(...)` call remains outside the arrange's "making the repo" section (init, add, commit).
  The `ctx.git` helper and its stderr capture stay. Update the comments that mention the checkout or a lock so they say
  why `reset()` runs no git.

Acceptance:
- `grep -n 'ctx.git(' scripts/cdp/scenarios-rail-verify.mjs` lists only the three arrange calls.
- Check passes.
- Final: every step of `rail-verify` (1-12) passes.

### Task 2: rail-pinned step 1 waits for drawn frames, not two equal reads
**Depends on:** none
**Model:** sonnet
**Chunk:** rail-pinned step 1's settle wait compares two raw float heights for equality, so a spring sitting at its extremum for two reads 120 ms apart could pass it early. If the step flakes, settled1 in its detail tells an early return (true) from a timeout (false) (run b101b66a t-11)
**Files:** `scripts/cdp/scenarios-rail-pinned.mjs`

Goal: remove the race where step 1's settle loop (two height reads 120 ms apart, `scenarios-rail-pinned.mjs:215-229`)
passes whenever the off-screen Final window draws no frame between the reads, with the block's height spring or its rows'
entrance still mid-way (spec, Decision 2).

- Replace the `settled1` loop with `waitDrawn` from `./drawn.mjs` (import it; do not copy its logic): root
  `document.querySelector("[data-agent-pinned-block]")`; `still` an expression that never throws and returns null with
  no block, else the block's `getBoundingClientRect()` top and height plus the top and bottom of each
  `[data-agent-row]` inside it.
- The step's detail carries the wait's answer as `drawn1` in place of `settled1`. Update the comment above the wait.
- No other change: the GEOMETRY read, step 1's assertions and bounds, the arrange and every other step (their
  `SETTLE_MS` naps included) stay as they are.

Acceptance:
- `grep -n "settled1" scripts/cdp/scenarios-rail-pinned.mjs` finds nothing; `waitDrawn` is imported from `./drawn.mjs`.
- Check passes.
- Final: every step of `rail-pinned` (1-5) passes, and step 1's detail holds `drawn1` with `settled: true`.
