# Fix plan: the one Final step that failed in round 1

**Effort:** effort:8f41bb36-176f-475a-8ea4-78d8c892bc52
**Spec:** `docs/superpowers/specs/2026-12-10-large-answers-fixups-design.md`
**Verify:** `node scripts/verify.mjs ./pkg/wshrpc/... ./pkg/council/... ./pkg/waveobj/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs run-sheet-done palette-goal council-tree chat-council rail-council-tab`

60 of the Final's 61 steps passed, every step this run added or changed included (`run-sheet-done`'s Stage and land-line
steps, `palette-goal`'s Open the diff, `council-tree` 8b). One step failed: `council-tree` step 16, "a plain click on an
agent row clears the picks, and the menu of that one selected agent offers no Discuss together", with `cleared: false`
and every other part passing.

**What I checked before calling it a scenario race, not a product defect**

- A plain click on an agent row calls `selectAgentRow(model, id, true)` (`frontend/app/view/agents/agenttree.tsx:1872`,
  `:1880`). That clears the picks with `globalStore.set(rowSelectionAtom, selectOnly(id))` inside the `apply` it hands
  to `switchFocus` (`agenttree.tsx:402-416`).
- With `waitForChat`, `switchFocus` runs `apply` only after the agent's Chat is read or a 1,500 ms cap passes
  (`frontend/app/view/agents/focusswitch.ts:24`, `:44-60`), then inside `startTransition`. This deferral was added by
  d0a41b164 ("a switch to an agent not kept waits for its Chat's first read instead of a skeleton"), after step 16 was
  written (058fd08a5). The picks are part of that one switch, on purpose.
- Step 16 (`scripts/cdp/council/tree.mjs:1300-1301`) reads `PICKED` once, right after `mouseOn`, with no wait. The
  fixture agents' Chats are not kept, so the switch waits for the read or the cap, and the read comes first.
- t-2 saw the step fail with this run's toast code reverted, and nothing this run changed touches agent-row selection.

So the app does what d0a41b164 decided, and the step reads before the switch lands. The fix is in the scenario. It keeps
the end state the step asks for and does not weaken it: the picks must still be empty, within the scenario's
`UI_WAIT_MS` (5 s, over three times the cap), before the right-click.

### Task 1: council-tree step 16 waits for the plain click's switch before it reads the picks
**Depends on:** none
**Model:** sonnet
**Files:** `scripts/cdp/council/tree.mjs`

- In step 16, replace the single read `const cleared = sameIds(await h.ev(PICKED), []);` with a wait on the same
  condition, using the step's existing `until` (`tree.mjs:340`): until `document.querySelectorAll("[data-agent-picked]")`
  is empty. Keep `mouseOn`'s return in the record as `clicked`, so a click that missed the row shows as such.
- Add one comment line above it saying why: a plain click's switch, picks included, waits for the agent's Chat (capped
  at 1.5 s, `focusswitch.ts`).
- Change nothing else in the step, and no other step. Do not change `agenttree.tsx` or `focusswitch.ts`.
- Write `scripts/cdp/*.mjs` by hand in its 4-space style: never run prettier on it. `node --check
  scripts/cdp/council/tree.mjs` must pass.
- This agent runs no CDP (`ARC_RUN_AGENT` is set). The round's Final runs `council-tree`.

Acceptance: step 16 still fails when the picks never clear, and its record still carries `cleared`, `rightClicked`,
`single`, `singleItems` and `menuGone`. The diff is in step 16 only.
