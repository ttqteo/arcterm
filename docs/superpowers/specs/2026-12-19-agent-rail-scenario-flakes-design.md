# Three agent-rail scenario flakes: rail-verify's reset, rail-pinned's settle wait, agent-rail-tabs' Cockpit card

Initiative `effort:89a478a6` (Flaky tests), chunks 30, 35 and 18. The kickoff: each open chunk ends with a landed fix that
names the race it removes, or with a note that today's code no longer has it; a run changes only the step, wait or test
that flakes; a raised timeout, an added sleep or a retry with no race named is a failure. Line numbers are of this run's
base (`e84915f1d`).

| chunk | scenario, step | verdict |
|---|---|---|
| 30 | `rail-verify`, `reset()` (every step that resets) | race found: fixed in the step's helper |
| 35 | `rail-pinned` step 1's settle wait | race found (not the one the chunk names): fixed in the wait |
| 18 | `agent-rail-tabs` steps 2-8 | already fixed on main: no change |

No app code changes, no assertion or bound changes, no step is removed, no CHANGELOG line (nothing a user sees changes).

## Chunk 30: rail-verify's `reset()` takes the index lock wavesrv's read holds

### The race

- `reset()` restores the fixture's watched file with `ctx.git("checkout", "--", X_REL)`
  (`scripts/cdp/scenarios-rail-verify.mjs:342`). `git checkout -- <path>` writes the index, so it must create
  `.git/index.lock`, and git gives up at once (exit 128, "Unable to create '…/index.lock': File exists") when the file
  is there.
- wavesrv reads the same repo for the tile: every `getverifystate` runs `WatchedChanges`, whose
  `git status --porcelain -z --untracked-files=all --no-renames` (`pkg/verifyruns/gitchanges.go:99`) has no
  `--no-optional-locks`. Such a status refreshes a stale index in place, taking `index.lock` while it runs. The fixture
  makes the index stale on purpose (each `dirty()` rewrites `frontend/x.tsx` and sets its mtime).
- The page starts those reads by itself, unasked by the step: on mount, on each `verify:changed` (every
  `verifyreport` and skip of the previous step), on each agent state change (`useVerify`). So a read is often in
  flight when the next step's `reset()` runs, and on a loaded machine a status can take seconds.
- A read cut at its deadline (`gitBudget`, 20 s, `gitchanges.go:23`; `exec.CommandContext` kills git outright) leaves
  `index.lock` behind for good, and then every later `reset()` throws: that is how one run failed all 11 steps at once
  (steps 2-5 build on step 1's state, and 6-11 each call `reset()`).

Measured on this machine's git (2.45.1.windows.1), in a scratch repo: with the index stale, the Verify read's status
rewrote `.git/index` (02:34:26 → 02:34:28), while `--no-optional-locks status` left it untouched; with `index.lock`
present, `git checkout -- frontend/x.tsx` exited 128 with "File exists"; writing the committed text back with a plain
file write needed no lock, and `git status --porcelain` then listed nothing.

### Decision 1: `reset()` restores x.tsx with a file write, never git

`reset()` writes the file's committed text back (`export const x = 0;\n`, one constant shared with the arrange's seed
write, so the two cannot drift) instead of running `git checkout`. Git reads a file whose content equals its index
entry as unchanged whatever its mtime, so wavesrv lists no change, which is what `reset()` promises ("no run, no skip,
no change"). After the arrange no fixture command takes `index.lock` at all: `init`, `add` and `commit` run in
"making the repo", before the tab exists and so before any Verify read of the repo. A lock wavesrv holds, or one a
killed read left behind, can then no longer fail a step. The `ctx.git` helper and its stderr capture stay for the
arrange.

Considered and left out:

- **`--no-optional-locks` on the Verify read** (`gitchanges.go:99`), as `pkg/gitinfo` already does for the same reason
  (`gitinfo.go:181-186`). It would remove the lock from the read side, but it is app code around the step, which the
  kickoff rules out for this run. It is an app bug of its own: the rail's Verify read can make an agent's own
  `git commit`/`git add` in that checkout fail on `index.lock`. Reported as an open issue for the Agent surface
  initiative, not done here.
- **Retrying the checkout, or waiting for the lock to go.** A retry is a failure under the kickoff, and a lock left by a
  killed read never goes.

## Chunk 35: rail-pinned's settle wait counts wall-clock time, not drawn frames

### The race

Step 1 waits for the pinned block to settle before reading its geometry (`scripts/cdp/scenarios-rail-pinned.mjs:215-229`):
it reads the block's height, naps 120 ms in node, reads it again, and stops at the first two equal reads.

- The chunk's own reading, a spring "sitting at its extremum" for two reads, cannot happen: `MOTION.spring` is
  `bounce: 0` (`frontend/app/element/motiontokens.ts:18`), critically damped, so the block's height never stands at a
  turning point on its way.
- The hole is frames. The block opens on `springFoldHeight` (`agenttree.tsx` `pinnedBlockMotion`), a height spring motion
  runs by JS frames, and its rows enter on a JS-driven scale. Two reads 120 ms apart are equal whenever the page drew no
  frame between them, however far the spring still has to go. The Final's window is off screen and draws 17-76 frames a
  second with stalls up to ~900 ms (`docs/superpowers/specs/2026-12-18-drawn-frame-waits-design.md`, "4. The window does
  draw that sparsely"), so the wait can return mid-spring and step 1 reads the block on its way: the failure run
  b101b66a's round-1 Final recorded (height 190 where the shot taken moments later shows 209).
- That spec names this exact pattern for three other helpers ("two reads 250 ms apart still, which a window that draws
  nothing also gives") and replaced each with its shared wait.

### Decision 2: step 1 waits with `waitDrawn`, on the block's geometry

The loop is replaced by `waitDrawn` (`scripts/cdp/drawn.mjs`, the repo's one definition of "the page has drawn and
holds still"): root the pinned block, so its rows' Web Animations hold the wait and nothing elsewhere on the page does;
`still` the geometry step 1 reads, the block's top and height and each pinned row's top and bottom, read so it never
throws (null when there is no block). It answers once the page has drawn 2 frames since the call, no finite animation
runs under the block, and the `still` value was the same on the last 3 drawn frames, so a stall with no frame can no
longer pass it. Its answer goes into the step's detail as `drawn1` in place of `settled1` (`frames`, `settled`, `ms`,
`running`), so a next failure says whether frames came.

- The step's reads, its assertions and their bounds stay as they are. Past `DRAWN_MAX_MS` the step reads anyway, so a
  block that never settles still fails on what it asserts.
- Only step 1's wait changes. The `SETTLE_MS` naps in the arrange and in steps 3-5 are not this chunk's step.

Considered and left out:

- **Comparing rounded heights, or more reads.** Still wall-clock reads: a window drawing nothing passes any number of
  them.
- **Waiting for motion's end marker** (the block's inline `overflow` turning `visible` at `transitionEnd`). It covers the
  block's own spring but not its rows' entrance, and ties the step to one variant's internals; `waitDrawn` is the shared
  wait the drawn-frame spec chose so there is one source for it.

## Chunk 18: agent-rail-tabs' Cockpit card on a profile with the Office on

Today's code no longer has it, so this run changes nothing for it.

- The chunk was written at `8cdc1c8cf` (2026-11-13). Two days later `644c71b15` (2026-11-15, "agent-rail-tabs gives its
  fixture agent a real terminal block and pins the Cockpit's view and project scope") made the arrange do what the chunk
  asks: before its reload it sets `cockpit.view` to `cards` and `agent.projectFilter` to `all`
  (`scripts/cdp/scenarios.mjs:42456-42457`), both read at boot (`officestore.ts:19` and `agents.tsx:162`, `getOnInit`),
  so a profile's Office view or project scope cannot keep the card off the grid.
- The idle fold: the same commit gives the fixture agent a real terminal block (`scenarios.mjs:42424`), so its pane's
  controller starts and the agent is not folded to idle as "failed to start"; since `4f1c0b1dd` (2026-11-17) and
  `246034eb6` (2026-11-26) a fixture roster's missing block never reads as failed to start either
  (`agentcontrollerstore.ts:169-189`, `fixtureBlockMissing`).
- Every other filter between the agent and its card is in memory and back at its default after the arrange's reload:
  the status tab (`chipFilterAtom`, `"all"`, `agents.tsx:126`), Live only (`liveOnlyAtom`, false, `agents.tsx:165`) and
  the backgrounded ids (`backgroundedIdsAtom`, empty, `agents.tsx:96`). No other persisted Cockpit key decides whether a
  working agent's card is drawn.
- The Final runs `agent-rail-tabs` (Windows profile); the Mac `dev:browser` profile is not run by this plan.

## Round 2: the two agent-rail-tabs steps the round-1 Final failed

Round 1's Final passed rail-verify 12/12 and rail-pinned 5/5, and failed agent-rail-tabs steps 6 and 7b
(`final-shots/3e138fc7-…/1`). Neither file this run changed is involved. Both steps passed in the four Finals of
2026-12-14 that ran them (runs 2f2f5d1e and fba4cafa, `w6min` 360, `toOverview7b` `[677,300]`). The round changes only
those two steps in `scripts/cdp/scenarios.mjs`.

### Step 7b reads a switch the app no longer makes

`3f9078637` (2026-12-18, "a tab switch never narrows the open Agent panel") holds the open panel's width across a tab
switch (`holdRailWidth`, `agentrailtabs.ts:571-583`). Files at 677 to Overview now keeps 677, so `toOverview7b` is `[677]`
and `toFile7b` `[677]` on every run, while the step still wants a snap to Overview's 300 and back. The commit updated step
4b for the hold and left 7b as it was. This is not a flake: the step fails every time.

Decision 3: step 7b reads the hold and still reads a snap between Overview's width and a wide tab's.

- Files to Overview: the width does not change (`toOverview7b` is one width, Files' `w7f`).
- A double-click on the held Overview's edge (`RailHoldEdge`, `48985e9f7`, its `title` "Double-click for this tab's own
  width") gives Overview its 300 back in one frame (`released7b`: snap to 300).
- Overview at 300 to Files: one frame to `w7f` (`toFile7b`: snap to `w7f`).
- Collapsing and opening, normal and reduced motion: as they are.

### Step 6 reads the grip's width after a nap, and the width lands on a drawn frame

The panel's width is motion's `animate={{ width }}` (`collapsiblerail.tsx:248-249`), and a change that is not an open or
a fold is a `duration: 0` animation. motion applies such an animation's final value in `frame.update`, its
`requestAnimationFrame` loop (`motion-dom` 12.40 `animation/interfaces/motion-value.mjs:89-96`), not when React commits.
Home sets the Files width to 360 at once, but the aside is 360 only from the next drawn frame. Step 6 reads it after
`railTabsKey`'s 300 ms nap, and the Final's off-screen window can draw no frame for 250-900 ms
(`2026-12-18-drawn-frame-waits-design.md`, table 1). With no frame in the nap the read sees 677. End then sets the target
back to 677 before the frame comes, so the frame applies 360 and then 677, and `w6max` reads 677. That gives
`w6min` 677, `w6max` 677 and `w6drag` 677, which is exactly the failed detail. Since `3f9078637` the panel's width also
goes through `useHeldRailWidth`, but on the same tab the hold follows the tab's own width down
(`holdRailWidth`: `prev.tab === tab && prev.own !== own`), so the hold does not stop Home.

Decision 4: after the drag, after Home and after End, step 6 calls `waitDrawn(h, RAIL_TABS_ASIDE, railTabsWidth)`
(`drawn.mjs`, already imported by `scenarios.mjs`) before it reads the width. The read, the assertion and its bounds stay
as they are. The detail gains `drawn6` (the three waits' results) and `focused6`, whether the grip held the focus when Home
was pressed. If the step fails again with every wait settled, `focused6` tells a key that went elsewhere from a width
that never changed.

## How it is checked

- Each task's Check: `node --check` on its scenario file.
- Verify: `node scripts/verify.mjs` (no Go package is touched; at a merge it runs the vitest tests related to the changed
  scenario files, in the final stage the frontend typecheck and every vitest test).
- Final: `node scripts/cdp/final-verify.mjs rail-verify rail-pinned agent-rail-tabs`: every step of the three passes,
  rail-pinned step 1's detail carries `drawn1`, agent-rail-tabs step 6's `drawn6` and step 7b's `released7b`.

## Open issue reported, not done here

- `pkg/verifyruns/gitchanges.go:99`: the Verify read's `git status` runs without `--no-optional-locks`, so on a stale
  index it takes `index.lock` in an agent's checkout while it runs, and a read killed at `gitBudget`
  leaves the lock behind. An agent committing in that checkout then fails on "index.lock: File exists". `pkg/gitinfo`
  guards its background reads against exactly this (`gitinfo.go:181-186`, `TestGetChangesLeavesAStaleIndexAlone`).
  For the Agent surface initiative.
