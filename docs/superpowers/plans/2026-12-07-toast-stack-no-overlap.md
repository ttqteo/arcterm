# Toasts arriving together never draw over each other

**Effort:** effort:e6cc6bed-4af4-40ca-897f-3fcddc3e8ba2
**Spec:** `docs/superpowers/specs/2026-12-07-toast-stack-no-overlap-design.md`
**Verify:** `node scripts/verify.mjs`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs notification-toasts agent-start-failed`

### Task 1: Toast slots open and close on springReveal, in main's order
**Depends on:** none
**Chunk:** (follow-up) Drawer toasts arriving together draw over each other
**Files:** `frontend/app/cockpit/notificationtoasts.tsx`, `CHANGELOG.md`, `docs/hand-checks.md`

Goal: in `NotificationToasts`, wrap each toast's card in a slot `motion.div` carrying `data-notification-slot` (the
DOM contract Task 2's scenario reads) whose variants are `springReveal` (spec decisions 2-7): `AnimatePresence` in its
default mode (no `popLayout`), no `layout` prop, no `cardVariants` on the card, the stack drops `gap-2` and the card
gets `mt-2`. The slot's variants are a module-level const spreading `springReveal`
(`frontend/app/element/motiontokens.ts`) with `overflow: "hidden"` in `initial` and `exit` and
`transitionEnd: { overflow: "visible" }` in `animate`, so it clips while its height moves and not once open; it is
passed to `usePartMotion(...)`, called once in the component (not inside the map). Under reduced motion that path
mounts with `initial: false`, so the slot must still end `overflow: visible` (check it reads so). The card keeps `data-notification-item`, its
classes, pointer hold/release and children exactly; DOM order stays `toastsAtom` order. Rewrite the stale popLayout
comment to say why. No change to `notificationstore.ts`.

Acceptance:
- Once a slot has opened and settled its computed `overflow` is `visible` (read by Task 2's settle step).
- `task check:ts` clean; `npx eslint` and `npx prettier --check` clean on the touched `.tsx`.
- CHANGELOG `### Fixed` under `## Unreleased`: one user-facing line (toasts that arrive together, or arrive as one
  leaves, no longer draw over each other; each one's place opens and the older ones move up). Not big.
- `docs/hand-checks.md`, a `- [ ] (arcterm) …` line at the top of `## 2026-12-07`: raise three toasts at once and
  dismiss one while another arrives; each place opens on the spring with no jump, the older ones glide up, the shadow
  is not cut once open; with Windows animations off they appear and leave at once.
- Scenario steps that show it (added by Task 2): `notification-toasts` "toasts arriving together never overlap while
  they enter" (A-D) and "the stack settles in main's order, newest nearest the corner"; its existing steps (stack in the
  corner, tones, hologram gap, click dismisses, Sprout) still pass; `agent-start-failed` toast steps still pass.

### Task 2: notification-toasts samples frames of toasts arriving together
**Depends on:** none
**Files:** `scripts/cdp/scenarios.mjs`, `scripts/cdp/toaststack.mjs`, `scripts/cdp/toaststack.test.mjs`

Goal: extend the existing `notification-toasts` scenario in `scripts/cdp/scenarios.mjs` (no new scenario) with the
swaps A-D of the spec's Verification section, run in the hologram pass after the existing steps and before the reload
into Sprout. Each swap clears `toastsAtom`, sets up its starting toasts and lets them settle, then makes its change in
one task through `notificationstore.ts`'s `pushToast` / `dismissToast` (imported as the scenario's `toastsShown` already
does), and samples every `requestAnimationFrame` for 1200 ms: per toast, its title, its `data-notification-item` rect,
its `data-notification-slot` rect (null if absent), the slot's computed `overflow`, and its effective opacity (product
of computed opacity from the item up to the stack). Clear the atom at the end so the existing Sprout pass starts empty.

`scripts/cdp/toaststack.mjs` (pure, no DOM) exports:
- `visibleRect(item, slot, overflow)`: the item rect clipped by the slot rect only when `overflow` is not
  `"visible"`; the item rect itself when the slot is null or its overflow is `visible` (a slot that does not clip draws
  the card past it, and that must count);
- `frameOverlaps(frame)`: pairs of toasts with opacity > 0.01 whose visible rects share ≥ 1px in both axes;
- `swapVerdict(frames, { reduce })`: `{ frames, overlaps, first, moving }`, where `moving` counts frames with a slot
  whose height is above 0 and below the largest height seen for that toast's slot across the sample (a leaving toast
  has no final height); it fails when there are no frames, any overlap, or (not
  `reduce`) no moving frame;
- `readOrder(settled)`: titles sorted by visible rect top.

Steps (each through `checks()`, imported into `scripts/cdp/scenarios.mjs` from `./checks.mjs`, which it does not
import yet, so a failure names the swap and the first overlapping
pair and frame): "toasts arriving together never overlap while they enter" (all four swaps pass `swapVerdict`), and
"the stack settles in main's order, newest nearest the corner" (after swap B and after D settle, `readOrder` equals the
`toastsAtom` titles oldest first, the last one's rect bottom is the lowest, and every slot's computed `overflow` is
`visible`).

Acceptance: `npx vitest run scripts/cdp/toaststack.test.mjs` covers clipping by a slot with overflow `hidden`, a slot
shorter than its item with overflow `visible` overlapping the neighbour (and the same with `hidden` not), touching edges (0px) not
counting, a 1px overlap counting, a faded (opacity 0) toast not counting, a vacuous sample failing unless `reduce`, `moving` on a leaving slot
(measured against its largest seen height), and `readOrder`; `node --check scripts/cdp/scenarios.mjs`; `npx eslint` on the touched files. Never run prettier `--write` on
`scripts/` (hand-formatted 4-space files): match the surrounding style by hand. The scenario itself runs in Final.
