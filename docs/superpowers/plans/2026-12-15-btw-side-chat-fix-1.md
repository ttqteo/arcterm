# /btw as a side chat: fix round 1 (the Final's four failed steps)

The Final (`rail-ask-side-chat btw-side-chat`) failed 4 of 36 steps. All four are the scenarios' own reads, not the app:
the screenshots in `cdp-shots/` show the app doing what each step asks. One is on the base (a step stale since 1.18.9),
three are in this run's new `btw-side-chat` scenario. No app code changes in this round.

**Spec:** `docs/superpowers/specs/2026-12-15-btw-side-chat-design.md`
**Verify:** `node scripts/verify.mjs ./pkg/sidechat/... ./pkg/agentctl/... ./pkg/wshrpc/... ./cmd/wsh/... ./claude/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs rail-ask-side-chat btw-side-chat`
**Prototype:** D:\work\arcterm\.superpowers\design\btw-side-chat\project\AskThreads.dc.html

No CDP in a run: check the edited scenario files with `node --check <file>`; the Final runs them. Never run prettier on
`scripts/*.mjs` (hand-formatted 4-space files).

### Task 1: The scenarios read Chat's command badge, press the Ask tab without geometry, and expect the copy key's hint
**Depends on:** none
**Model:** sonnet
**Files:** `scripts/cdp/agent-page-fixtures.mjs`, `scripts/cdp/scenarios.mjs`, `scripts/cdp/scenarios-btw-side-chat.mjs`, `scripts/cdp/scenarios-rail-ask.mjs`

Four failed steps, one cause each.

1. **`btw-side-chat` steps 1 and 6 read Chat's box without the `/`.** A known command at the start of Chat's box is a
   badge (`chateditorcmdpill.tsx`) that draws its name without the slash, so `boxText` (`scenarios-btw-side-chat.mjs:87`,
   `innerText`) reads `btw Which tests cover the TTL change?`. Step 1's `sent.typed === "/btw …"` and step 6's `back`
   (the failed /btw is back in the box: `cdp-shots/btw-side-chat-6-failed.png` shows the badge and the text) are false
   for that reason alone. `scenarios.mjs:46819` already has the reader that puts the `/name` back, `acVal`, private to
   that file. Decision: move `acVal` (with its comment) into `agent-page-fixtures.mjs` as an export of the same name,
   make `scenarios.mjs` use the shared one (`const acVal = agentPageFixtures.acVal;` in place of its definition, so its
   68 call sites stay as they are), and build `boxText` in `scenarios-btw-side-chat.mjs` on `AC.acVal(chatBox(id))`.
   Keep `boxText`'s whitespace collapse and trim on top of it if a step relies on it. One reader, no copy.
2. **`btw-side-chat` step 8 presses the Ask tab at a point the rail has not reached yet.** The step folds the rail, goes
   to the Cockpit and back, sets the rail visible, waits only for the tab to exist, then sends a mouse press at the
   tab's centre while the rail is still sliding in: `cdp-shots/btw-side-chat-8-agent-ask.png` shows the rail on its
   first tab with the Ask tab unpressed, and the chat already made (its link heads Chat). Decision: press it as
   `scenarios-rail-ask.mjs` does (`${TAB}?.click()`, its lines 887, 1136, 1240), not by `mouse(...)` at `centerOf(TAB)`.
   The step's assertions stay.
3. **`rail-ask-side-chat` step 1 (the bar) expects Copy's `c` hidden, which it has not been since 1.18.9.** CHANGELOG
   1.18.9: "With text selected in Chat, `c` copies it, as `q` replies and `a` asks; you no longer hold Ctrl for the copy
   button's key." `chatquotemenu.tsx` draws the `c` hint on the Copy button always. The step still asserts hints
   `"q,,a"` and its title says "Copy's c only while Ctrl is held". Decision: assert `"q,c,a"` and say in the title that
   the three keys are hinted (q, c, a). Every other check of that step (widths, gaps, labels, icons, inside the window)
   stays. This failure is on the base; this run did not change the bar or that step.

Acceptance:

- `agent-page-fixtures.mjs` exports `acVal`; `scenarios.mjs` no longer defines its own and uses the shared one; no other
  call site in `scenarios.mjs` changes.
- `scenarios-btw-side-chat.mjs`'s `boxText` reads a box holding the `btw` badge and ` Which file sets the TTL?` as
  `/btw Which file sets the TTL?`, and an empty box as `""` (step 1 asserts `read.chatBox === ""`).
- Step 8 presses the Ask tab with a DOM `click()`, and no `mouse(h, …centerOf(TAB))` is left in that file.
- `scenarios-rail-ask.mjs` step 1 (the bar) asserts hints `"q,c,a"` and its title no longer says the `c` waits for Ctrl.
- `node --check` passes on all four files, and `node -e 'import("./scripts/cdp/scenarios.mjs")'` (or the repo's own
  scenario listing) still loads.
- No CHANGELOG line: nothing here is visible to the person.
