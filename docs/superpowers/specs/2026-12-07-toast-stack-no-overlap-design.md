# Toasts arriving together never draw over each other

Initiative: Kael sync 12-04 (`effort:e6cc6bed-4af4-40ca-897f-3fcddc3e8ba2`), chunk 45 "(follow-up) Drawer toasts
arriving together draw over each other", found in run a1319b25 (chunk 9's report, open issues). Kael's 8b12cc744 is read
as a reference only.

## The bug

`frontend/app/cockpit/notificationtoasts.tsx` draws the stack as a `fixed` box anchored by its `bottom`, `flex-col
gap-2`, toasts in `toastsAtom` order (oldest first, so the newest sits nearest the corner and older ones are pushed up;
`pushToast` keeps the last `MAX_TOASTS` = 5). Each toast is a `motion.div` with `layout` and `cardVariants` (opacity +
scale) inside `<AnimatePresence mode="popLayout">`. Two ways it draws one toast over another:

1. **Entering.** A push grows the stack upward, so every older toast's layout box moves up at once. `layout` FLIPs
   them: each is drawn at its old place and slides up on a transform, while the new toast already fades in at its final
   place, which is where the older one is still drawn. Two or three toasts pushed in one frame move the older ones
   further and fill more slots that are still drawn.
2. **Leaving.** `popLayout` takes a leaving toast out of flow and pins it by its `top` inside a box anchored at the
   bottom. The box shrinks from the top, so the pinned toast drops onto its neighbour while it fades; a toast pushed in
   the same frame (a dismiss and a push, or `MAX_TOASTS` evicting the oldest) enters into a slot still drawn.

## Decisions

1. **Main's order stays.** Oldest on top, newest nearest the corner, DOM order = `toastsAtom` order. Kael reversed the
   stack (`flex-col-reverse`, newest on top) so nothing below moves; that changes the order of every toast in the app,
   which the kickoff rules out (main's shape wins). Why: the fix belongs in how a slot opens, not in which end a toast
   joins.
2. **A toast's slot opens and closes on `springReveal` (height 0 → auto, opacity on `durMicro`), the token DESIGN.md
   names for anything that changes shape.** Older toasts are then pushed up by a real layout box that grows, frame by
   frame, never by a transform, so every toast is always drawn inside its own in-flow box and no two boxes share a
   pixel. Why: overlap becomes impossible by construction instead of tuned away by timing, and it reuses main's own
   token instead of a new variant.
3. **No `layout` prop, no `popLayout`.** `AnimatePresence` runs in its default (sync) mode: a leaving toast stays in
   flow while its slot closes, and its neighbours follow the closing height down. Why: both were the cause; with
   heights animating in flow there is nothing for a layout animation to do.
4. **The slot is a wrapper around the toast's card** (`motion.div` with `data-notification-slot`, holding the
   existing card that keeps `data-notification-item` and its children unchanged). The slot clips (`overflow: hidden`)
   exactly while it is shorter than what it holds (its card plus the card's `mt-2`, with 0.5px of tolerance for
   sub-pixel layout), and is `overflow: visible` once it is as tall, so the card's `shadow-popover-md` is not cut off.
   The slot decides this from its own measurement: a `ResizeObserver` on the slot and its card sets or clears a
   `data-notification-clip` attribute (the class turns it into `overflow: hidden`) after layout and before paint, and
   the slot renders with it set, so it clips at height 0 before any callback runs. The reduced-motion path mounts the
   slot open and its first callback clears the attribute. It is not `transitionEnd: { overflow: "visible" }`: motion
   applies `transitionEnd` only once every animation of the call has resolved, and an animation that is stopped (a
   toast pushed in the middle of the spring) never resolves, so a slot cut short kept clipping for good.
   Why: other scenarios (`agent-start-failed`, `overlays-frost/toast`, `notification-toasts`) find the toast by
   `data-notification-item` / `data-notification-toast` and read the panel as the body's parent; those stay true.
5. **Spacing lives inside the slot**, not as the stack's `gap`: the stack drops `gap-2` and the card carries `mt-2`
   (margin inside an `overflow: hidden` box is part of its auto height and does not collapse out of it). Why: a `gap`
   is drawn beside a 0-height slot at once, so the older toasts would jump 8px before the slot grows.
6. **The card loses its own `cardVariants` scale entrance.** Opacity rides the slot. Why: one motion per toast
   (KISS); a scale under a growing clip adds nothing the eye follows.
7. **Reduced motion: the slot spreads `usePartMotion(springReveal-based variants)`** (`element/springbatch.ts`), so it
   mounts open and leaves at once. Why: `MotionConfig reducedMotion="user"` drops only transform and layout, and a
   height animation would still play.
8. **No batch rule.** Three toasts in one frame each open their slot together, not "at once" as `springbatch`'s
   3-or-more rule does for a surface's list. Why: a toast is a thing to notice, not a new picture of a list; the stack
   grows by their sum and nothing overlaps.
9. **One stack.** No second toast stack, no change to `notificationstore.ts` (order, `MAX_TOASTS`, timers). The
   stack's own `animate={{ bottom }}` spring above the hologram is untouched.

## Verification

Extend the existing `notification-toasts` scenario (`scripts/cdp/scenarios.mjs`), not a new one, with steps that
make one change in one task (so it lands in one frame), then sample every animation frame for 1200 ms:

- **A.** two toasts pushed together onto an empty stack;
- **B.** three toasts pushed together onto a stack holding one;
- **C.** one toast dismissed and two pushed together onto a stack of two;
- **D.** two toasts pushed together onto a full stack of five (the two oldest are evicted and leave).

At each frame every toast still drawn (its effective opacity, the product down from the stack, above 0.01) is reduced
to its visible rect: its `data-notification-item` rect, clipped by its `data-notification-slot` rect only when the
slot's computed `overflow` that frame is not `visible` (a slot that does not clip draws the card past it). No two visible
rects may share 1px or more in both axes at any frame. The frame math is a pure function in a small module with its own
vitest test, so the browser returns raw rects and Node judges them. Each swap must have sampled frames, and unless
the page reports `prefers-reduced-motion: reduce`, at least one frame with a slot mid-way (above 0 and below the
largest height that slot reached in the sample), so a vacuous pass (nothing moved) fails. After it settles, the toasts' titles read top to bottom are main's order: oldest first, the newest
nearest the corner, every settled slot's computed `overflow` is `visible`, and every settled slot is as tall as its card plus its margin.

Final runs `notification-toasts` (and `agent-start-failed`, which reads toast roots). The feel of the spring and the
shadow once a slot opens go to `docs/hand-checks.md`. CHANGELOG gets one `Fixed` line.
