# Toasts arriving together never draw over each other: round 1

**Effort:** effort:e6cc6bed-4af4-40ca-897f-3fcddc3e8ba2
**Spec:** `docs/superpowers/specs/2026-12-07-toast-stack-no-overlap-design.md`
**Verify:** `node scripts/verify.mjs`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs notification-toasts agent-start-failed`

Final failed one step, "the stack settles in main's order, newest nearest the corner". The order checks passed. The
check that failed is overflow: after swap B the three toasts that had just arrived still read `overflow: hidden`, and
after swap D the two new ones did. The toasts set up before the swap read `visible`. The stack was at rest, a whole
second and more after the spring. The slot sets `overflow: visible` in `transitionEnd`, and motion applies
`transitionEnd` only once every animation that call started has resolved
(`node_modules/motion-dom/dist/es/animation/interfaces/visual-element-target.mjs`, `Promise.all(animations)`). A
`JSAnimation` that is stopped never resolves (`JSAnimation.mjs`: `stop` and `teardown` never call `notifyFinished`). So
a slot whose animation was cut short keeps clipping for good, and nothing in the page says why. The look shot
(`cdp-shots/look-notification-toasts.png`, 500 ms after three toasts) shows the newest card's bottom border cut by
about 1px, so a slot that stops a little short of its card is possible as well.

### Task 1: A toast's slot decides its own clip from its height, not from motion's transitionEnd
**Depends on:** none
**Files:** `frontend/app/cockpit/notificationtoasts.tsx`, `frontend/app/cockpit/toastslotclip.ts`, `frontend/app/cockpit/toastslotclip.test.ts`, `docs/superpowers/specs/2026-12-07-toast-stack-no-overlap-design.md`

Goal: the slot clips (`overflow: hidden`) exactly while it is shorter than what it holds (the card plus its `mt-2`),
and stops clipping (`overflow: visible`) once it is as tall. Its own measurement decides this, not the end of a motion
animation, so a cut-short animation can no longer leave it clipping.

- `toastslotclip.ts`, pure, exports `slotClips(slotHeight, contentHeight)`. It returns true when the slot is more than
  0.5px shorter than its content. The tolerance covers sub-pixel layout, so a slot at its full height never clips.
  `toastslotclip.test.ts` covers the slot at 0, mid-way, 0.4px short (no clip), 1px short (clip), at full height and
  taller.
- In `NotificationToasts`, each slot keeps `springReveal` through `usePartMotion` for height and opacity. Drop
  `overflow` from the variants: no `overflow` in `initial` or `exit`, and no `transitionEnd`. The module-level
  `toastSlot` const goes, and the slot uses `usePartMotion(springReveal)`, still called once outside the map.
- One `ResizeObserver` per slot, set up in a small component or hook for the slot so the map stays readable, watches
  both the slot and its card. On each callback, read the slot's height from its `getBoundingClientRect()`. Read its
  content as the card's `getBoundingClientRect().height` plus the card's computed `marginTop`. Set the slot's
  `data-notification-clip` attribute when `slotClips(...)` is true and remove it when false, directly on the element
  in the callback, so the change lands before that frame paints.
- The class carries the clip: `overflow-hidden` while `data-notification-clip` is set, `overflow-visible` otherwise.
  A slot renders with `data-notification-clip` set from its first render, so it clips at height 0 before any callback
  runs. Under reduced motion the slot mounts open, and the first callback clears the attribute.
- Nothing else changes: `data-notification-slot` and `data-notification-item` stay where they are,
  `AnimatePresence` stays in its default mode, there is no `layout`, the order is `toastsAtom` order, and
  `notificationstore.ts` is untouched. Update the comment above the slot to say why the slot measures itself:
  `transitionEnd` waits on every animation of the call, and a stopped one never ends.
- In the spec, rewrite decision 4's clip sentence to match (the slot clips while it is shorter than its card, decided
  by its own `ResizeObserver`, not `transitionEnd`, and why). Add one Verification sentence: every settled slot is as
  tall as its card plus its margin.

Acceptance:
- `npx vitest run frontend/app/cockpit/toastslotclip.test.ts` passes, and each case could fail.
- `task check:ts` clean. `npx eslint` and `npx prettier --check` clean on the touched `.ts` and `.tsx` files.
- Shown by `notification-toasts` "the stack settles in main's order, newest nearest the corner": every settled slot
  reads `overflow: visible` and is as tall as its card (Task 2 adds the height check). "Toasts arriving together never
  overlap while they enter" still passes A-D.

### Task 2: The settle step says why a slot still clips
**Depends on:** none
**Files:** `scripts/cdp/scenarios.mjs`, `scripts/cdp/toaststack.mjs`, `scripts/cdp/toaststack.test.mjs`

Goal: in `notification-toasts`, when the stack is at rest after swaps B and D, check that every slot has opened to its
card's full height, and give each slot's state in the failure text, so a Final that fails here names the cause.

- In `toastSwap`, add to each toast `read()` returns:
  - `content`: the card's `getBoundingClientRect().height` plus its computed `marginTop`, rounded like the rects;
  - `clip`: whether the slot has a `data-notification-clip` attribute (Task 1 sets it), or null with no slot;
  - `inline`: the slot's inline `style.height`, `style.overflow` and `style.opacity`;
  - `running`: the number of animations `slot.getAnimations()` still reports.

  The frames carry the same fields, and `toaststack.mjs` ignores the ones it doesn't use.
- `toaststack.mjs` exports `openShort(rest)`, pure: each settled toast whose slot height is more than 0.5px below
  `content`, as `{ title, slot, content }`. Add cases for it to `toaststack.test.mjs`: a slot at its full height
  (none), 0.4px short (none), 2px short (listed), and no slot (not listed, since the overflow check already names it).
- In the step "the stack settles in main's order, newest nearest the corner", add for B and D:
  `order.eq("<key>: every slot is open to its card's full height", openShort(rest), [])`.
- Keep the overflow check as it is. When the overflow check fails, its detail line carries each toast's title,
  overflow, `clip`, `inline` and `running`, so the failure reads on its own. Keep the order line as it is.
- `swapVerdict`'s `moving` may count a settled slot whose rounded height differs by 0.01 from its tallest. Count a
  frame as moving only when the slot is more than 0.5px below its tallest, and add a test where a 0.01px difference
  doesn't count.

Acceptance: `npx vitest run scripts/cdp/toaststack.test.mjs` passes, including the new cases. Run
`node --check scripts/cdp/scenarios.mjs` and `npx eslint` on the touched files. Never run prettier on `scripts/*.mjs`.
The scenario runs in Final.
