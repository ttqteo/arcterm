# Board + chat bubble Fix Plan (Final round 1)

**Spec:** `docs/superpowers/specs/2026-12-01-board-chat-bubble-design.md`
**Check:** `task check:ts`
**Verify:** `node scripts/verify.mjs`
**Final:** `node scripts/cdp/final-verify.mjs boards-chat`

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Make `boards-chat` step 7e pass on the merged tree; it is the one step of 15 the Final failed.

**Architecture:** No product change. The Final's own data shows the product doing what the spec asks. The link is
dotted at rest and solid once opened. The click docks the rail, and the board narrows from 1300.6 to 824.6 px. The
window stays left of the rail (its right edge is 862.6, the rail's left edge 934.5). Closing the rail gives the board
its full width back and the bubble stays. The step fails on its own rail test: the rail aside
(`RAIL_ASIDE`) stays drawn when the rail is hidden, as the collapsed 44 px tab strip. So `layout().railBox` is never
null, and three checks in 7e are wrong:

- `beforeOpen.railBox == null` is false.
- `until(... railBox != null)` passes before the click has opened anything.
- `until(... railBox == null)` after hiding the rail never comes true and only times out.

**Tech Stack:** Node CDP scenarios (`scripts/cdp/`).

**Rules every task keeps (AGENTS.md):** never run prettier on `scripts/*.mjs` (hand-formatted 4-space files); commits
carry no attribution trailer.

---

### Task 1: Step 7e reads the rail from its atom and its width, not from the aside's presence

**Depends on:** none
**Files:** `scripts/cdp/scenarios-boards-chat.mjs`

In step 7e (`scripts/cdp/scenarios-boards-chat.mjs`, the `run("7e. …")` block, about lines 1094–1180):

1. Add a helper beside `layout()`, or inline in 7e: `const railOpen = (l) => l.rail === true && l.railBox != null &&
   l.railBox.width > 60`.
   - A hidden rail is the 44 px strip (`railVisibleAtom` false).
   - A shown rail is the docked panel (300 px and wider in the Final's data).
2. The wait after the click becomes `until(async () => railOpen(await layout()))`.
3. The wait after `railVisibleAtom` is set to false becomes
   `until(async () => !railOpen(await layout()))`.
4. In `rec(...)`:
   - Replace `beforeOpen.railBox == null` with `!railOpen(beforeOpen)`. Keep `beforeOpen.rail === false`.
   - Replace `open.railBox != null` with `railOpen(open)`.
   - Add `!railOpen(closed)` next to `closed.rail === false`.
   - Keep every other condition as it is, `open.cell.right <= open.railBox.left + 1` included.
5. Search the file for any other `railBox == null` / `railBox != null` used to mean "rail hidden/shown". Step 7e holds
   the only ones today. Fix any other the same way.

Do not change product code: the Final shows its behaviour matches spec decision 6.

**Acceptance:** `node scripts/cdp/final-verify.mjs boards-chat` passes all 15 steps in the Final, 7e included. Its
record shows `beforeOpen` and `closed` with `rail:false` and a 44 px `railBox`, and `open` with `rail:true` and a
`railBox` wider than 60 px.
