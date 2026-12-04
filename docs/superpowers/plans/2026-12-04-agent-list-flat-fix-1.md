# Agent list Flat: final-stage fix, round 1

**Spec:** `docs/superpowers/specs/2026-12-04-agent-list-flat-design.md`
**Verify:** `node scripts/verify.mjs`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs agent-list-flat`
**Prototype:** .superpowers/design/agent-sidebar-numbers/project

The round-1 Final passed steps 1, 2 and 2b of `agent-list-flat`, then stopped at step 3 with
`SyntaxError: Identifier 'nap' has already been declared`. Cause: `AC.agentPage(h, body)`
(`scripts/cdp/agent-page-fixtures.mjs:51`) wraps every body in `(async () => { ${LIB} ${body} })()`, and `LIB` already
declares `const nap` (`agent-page-fixtures.mjs:30`). The scenario's `ALF_DND` helper string (`scripts/cdp/scenarios.mjs`,
`const ALF_DND = \``, about line 54927) declares `const nap` again, so every body that starts with `${ALF_DND}` (steps 3,
7 and the `finish` calls after them) fails to parse. Steps 3 to 9 have never run.

### Task 1: Make the agent-list-flat page bodies parse
**Depends on:** none
**Files:** `scripts/cdp/scenarios.mjs`

- Remove the `const nap = …` line from `ALF_DND`; its helpers use the `nap` that `LIB` declares (same signature).
- Then check every other page body the `agent-list-flat` scenario sends through `AC.agentPage` (including
  `alfSampleBody(...)`, `alfSeed` and the inline bodies of steps 3 to 9) for the same fault: a top-level `const`/`let`/
  `function` whose name `LIB` already declares (`mod`, `globalStore`, `WOS`, `nap`, `until`, `flat`, `agentsModel`, and
  any other top-level name in `LIB`), or a name declared both in `ALF_DND` and in the body that follows it. Rename or
  drop each clash. Prove it with a throwaway Node script (not committed) that builds each body string as the scenario
  builds it, prefixes `LIB`, and parses it with `new (Object.getPrototypeOf(async function () {}).constructor)(...)`;
  every body must parse. Name in your report the bodies you checked.
- Do not change what any step asserts. A worker in this run runs no CDP; the round's Final runs the scenario.

Acceptance: the Final's `agent-list-flat` runs past step 2b with no SyntaxError, so steps 3 (Motion-Drag refused) through
9 report their own pass or fail.
