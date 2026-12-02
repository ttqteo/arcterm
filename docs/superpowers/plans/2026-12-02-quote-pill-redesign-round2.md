# Quote block and command pills in Chat: round 2

**Spec:** `docs/superpowers/specs/2026-12-02-quote-pill-redesign-design.md`
**Verify:** `node scripts/verify.mjs`
**Check:** `task check:ts`
**Prototype:** .superpowers/design/quote-pill-redesign/project/Composer.dc.html

### Task 1: A sent command no longer looks like the `/` menu, and the panel card lands in place
**Depends on:** none
**Files:** `frontend/app/view/agents/chatconversation.tsx`, `frontend/app/view/agents/chatpane.tsx`, `scripts/cdp/scenarios-chat-quote-command.mjs`
Round 1 gave `SlashLine` (`chatconversation.tsx` ~465) the attribute `data-chat-slash`, which the `/` menu's list already carries (`slashmenu.tsx:215`). The older `agent-chat` steps in `scripts/cdp/scenarios.mjs` find the menu with an unscoped `document.querySelector("[data-chat-slash]")` (e.g. lines 45808, 47153, 48200: step 51 waits for it to be gone, which a pending `/model` panel card now prevents).
- Rename `SlashLine`'s attribute to `data-chat-slash-line` (keep `data-chat-slash-args`, which no menu uses) and update `chat-command-pill` step 4's selector. Afterwards the only element in `frontend/` that renders a bare `data-chat-slash` attribute is the `/` menu's list. `scenarios.mjs` is not edited.
- `chat-command-pill` step 5 also asserts that, while the pending panel card for `/theme` is up and the `/` menu is closed, `document.querySelector("[data-chat-slash]")` is null.
- New step 6 in `chat-command-pill`. Make `/theme`'s row land: append its raw `<command-name>/theme</command-name>` user record (and a `<local-command-stdout>` record if the card needs one) to the fixture transcript, the way the scenario already writes command records. Then assert:
  - `[data-chat-pending-kind="panel"]` is gone, and a sent card holds a `[data-command-badge]` named `theme`;
  - that badge's left and top are within 2 px of where the pending card's badge was, measured just before the record lands (so the swap does not jump);
  - take a shot.
  If the badge does jump, fix `PendingCommand`'s panel wrapper in `chatpane.tsx` so it matches the landed card's box (width, padding, alignment). Do not change the landed card.
- Acceptance: `node --check scripts/cdp/scenarios-chat-quote-command.mjs`; `chat-command-pill` steps 4–6 pass in Final; and `grep -rn 'data-chat-slash[^-]' frontend/app` lists only `slashmenu.tsx`.

### Task 2: Keys beside the quote block do what they do beside any pill, in one press
**Depends on:** Task 1
**Files:** `scripts/cdp/scenarios-chat-quote-command.mjs`, `frontend/app/view/agents/chateditor.tsx`, `frontend/app/view/agents/chateditornodes.ts`, `frontend/app/view/agents/chateditornodes.test.ts`, `frontend/app/view/agents/chateditorquotepill.tsx`, `docs/hand-checks.md`
Spec §1: around the block, the caret moves as it does around any pill (see `adjacentPill` and `$deletePill` in `chateditor.tsx`). Round 1 hides Reply's second `<br>` after a quote with `QUOTE_BREAKS`, and its hand-check line admits two problems: the first Backspace under the block "removes a hidden blank line, so nothing seems to happen", and an arrow key may need an extra press to cross the hidden break. Each key press beside the block must do something visible.
- New steps 4–7 of `chat-quote-block` (in `scenarios-chat-quote-command.mjs`, after its step 3; the run’s Final already runs that scenario). Each fills the box with `replaceChatBox` in Reply's own shape (`withChatQuote`: `> passage\n\nquestion`). It presses real keys through CDP `Input.dispatchKeyEvent`, never synthetic DOM events, and after each press reads the editor text and the block's `data-selected`. Steps:
  4. With the caret at the start of the question, one ← reaches the block (selects or unfolds it, whichever the pill rule does) and one → from there puts the caret back at the question's start.
  5. With the caret at the start of the question, one Backspace reaches the block the same way, and a second Backspace deletes the quote. The editor text then has no `>` line and the question is intact.
  6. Starting again from a fresh draft, with the caret at the box's start (before the block), one Delete reaches the block and a second deletes it.
  7. A draft with nothing under the quote (the case where both breaks are deleted): typing `x` puts `x` on its own line under the block, and the editor text reads `> passage\nx`. Take a shot.
- If a step fails, fix it in the editor's key handling (`chateditor.tsx`, and pure helpers in `chateditornodes.ts` with a unit test). Do not change the text the box writes, and do not remove `QUOTE_BREAKS`'s no-blank-line result: `chat-quote-block` step 2's 12 px gap must still pass.
- `docs/hand-checks.md`: rewrite only the entry "A Reply's quote is a full-width block in Chat's box" so it states what still needs a hand (WKWebView on macOS, select-all highlighting) and no longer claims the press that does nothing.
- Acceptance: `npx vitest run frontend/app/view/agents/chateditornodes.test.ts`; `node --check scripts/cdp/scenarios-chat-quote-command.mjs`; in Final, `chat-quote-block` steps 1–7 pass and `chat-quote` still passes.
