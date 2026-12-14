# Sub-blocks: the links survive a reload

**Spec:** `docs/superpowers/specs/2026-12-14-sub-blocks-design.md` (D5 and D6: what the links' prune reads and when it runs)
**Verify:** `node scripts/verify.mjs ./pkg/waveobj/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs sub-blocks rail-blocks`
**Prototype:** D:/work/arcterm/.superpowers/design/sub-blocks/project/Sidebar.dc.html

### Task 1: The links' prune waits for the roster the rail reads
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/app/view/agents/devmock.ts`, `frontend/app/view/agents/devmock.test.ts`, `frontend/app/view/agents/agenttree.tsx`, `frontend/app/view/agents/closetab.ts`, `frontend/app/view/agents/closetab.test.ts`, `docs/superpowers/specs/2026-12-14-sub-blocks-design.md`

Goal: Final failed `sub-blocks` step 8 (reload) and, as a result of it, step 9 (parent-no-own). After the reload the
page drew the fixture roster (every fixture agent is in the outline) but `session:blockparents` came back empty
(`links8: {}`), so evo-pov drew at the top level. In step 9 thesis has no own agent and no link to evo-pov any more, so it
had nothing to draw (`kept9: false`).

The cause is a race at boot:
- `rosterSeededAtom` (`liveagents.ts:140-169`) latches once the workspace and its terminals have loaded. In the verify
  app there are no terminals, so it latches at once.
- `loadDevMockRoster` (`devmock.ts:31`, started from the `AgentsViewModel` constructor at `agents.tsx:176`) is a fetch
  that lands later.
- In between, the rail's effect (`agenttree.tsx:5761-5772`) runs `syncBlockLinks` on `devRosterAtom` while that atom is
  still the live roster. The live roster is empty in the verify app (and is the person's real agents in their dev app),
  so every label link reads as dead and is written away.

A production build has no fixture, so there the race cannot happen. But the guard has to hold in a dev build, which is
where Final runs.

Acceptance:
- `devmock.ts` exports `devRosterReadyAtom: Atom<boolean>`.
  - It is true once `rosterSeededAtom` is true and, in a dev build, the boot fetch of the fixture has settled: a
    fixture loaded, no fixture served, or a body that is not a roster.
  - `loadDevMockRoster` marks the fetch settled after it sets the roster, on every path out (a `finally`), and the mark
    never goes back.
  - In a production build (`import.meta.env.DEV` false, where `loadDevMockRoster` is never called) the atom is
    `rosterSeededAtom` alone.
  - Its comment says what a reader may assume once it is true: `devRosterAtom` is the roster the page keeps.
- `agenttree.tsx`: the links' prune effect runs only while `devRosterReadyAtom` is true, read with `useAtomValue` and
  listed in the effect's deps. This replaces `seeded` in that effect only; `seeded` keeps its other uses. Update the
  comment above the effect to say why it waits for the fixture.
- `closetab.ts` `dropEmptyBlocks` waits on `devRosterReadyAtom` and reads `devRosterAtom`, as `judgesToClose` in the
  same file already does, in place of `rosterSeededAtom` and `liveAgentsAtom`. A close under a fixture roster then
  judges the roster the rail draws (t-4's "Found not fixed"). Keep the lazy import (the same cycle as
  `judgesToClose`'s) and update the comment.
- `closetab.test.ts`: its `./devmock` mock gains `devRosterReadyAtom`. No existing assertion changes.
- `devmock.test.ts` (new) stubs `fetch` and mocks `./liveagents` (a plain `rosterSeededAtom` and `liveAgentsAtom`) and
  `./agentcontrollerstore` (`setFixtureRoster`), the way `closetab.test.ts` mocks `./devmock`, because the real import
  graph is heavy. Tests, each named for what it proves:
  - the ready atom stays false while the roster has seeded but the fetch is pending;
  - it turns true after a fixture loads, with `devRosterAtom` then the fixture;
  - it turns true after a 404;
  - it turns true after a body that is not JSON (the dev server's index.html);
  - it stays false while the roster has not seeded, even with the fetch settled.
- Spec, D6 "Where it runs" (around line 183):
  - "once the roster has seeded" becomes "once the roster the rail reads is ready (`devRosterReadyAtom`: seeded, and in
    a dev build the fixture fetch settled)";
  - "The roster is `liveAgentsAtom` as `closetab.ts` reads it" becomes "The roster is `devRosterAtom` (the live roster,
    or a dev fixture standing in for it), as both the rail and `closetab.ts` read it".
  - Change nothing else in the spec.
- The scenario stays as written. `sub-blocks` step 8 ("reload: after a reload the rail is as step 7 left it … and the
  links are still stored") and step 9 ("parent-no-own: … thesis stays drawn with the hand mark, evo-pov inside it,
  count 2") are the steps that show this fix. Final runs them; there is no CDP in the run.
- Focused tests: `npx vitest run frontend/app/view/agents/devmock.test.ts frontend/app/view/agents/closetab.test.ts
  frontend/app/view/agents/agentgroupstore.test.ts`, then `task check:ts`.
