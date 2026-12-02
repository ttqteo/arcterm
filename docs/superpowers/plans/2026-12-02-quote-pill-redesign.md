# Quote block and command pills in Chat

**Spec:** `docs/superpowers/specs/2026-12-02-quote-pill-redesign-design.md` (its "Builder's calls" section holds the plan-stage decisions)
**Verify:** `node scripts/verify.mjs`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs chat-quote chat-quote-block chat-command-pill`
**Prototype:** .superpowers/design/quote-pill-redesign/project/Composer.dc.html

### Task 1: What counts as a skill, and the one command badge
**Depends on:** none
**Files:** `frontend/app/view/agents/slashcommands.ts`, `frontend/app/view/agents/slashcommands.test.ts`, `frontend/app/view/agents/commandbadge.tsx`, `frontend/app/view/agents/chateditorcmdpill.tsx`, `frontend/app/view/agents/chatcomposer.tsx`
Spec §3 and §4. `CommandChip` (narrationtimeline.tsx) stays as it is: the spec makes it optional and no Chat scenario draws it.
- `slashcommands.ts`: export `BUILTIN_NAMES` (names of `BUILTIN_COMMANDS` ∪ `PANEL_NAMES` ∪ the spec's eight `exit`, `fast`, `vim`, `ide`, `statusline`, `release-notes`, `terminal-setup`, `agents`, plus any other built-in read from the newest installed binary, `~/.local/share/claude/versions/2.1.334` (2.1.319 is no longer on the machine), and the `BUILTIN_NAMES` comment names 2.1.334 as its source; `review` is not in it) and `commandIsSkill(name: string, isSkill?: boolean): boolean` (strips a leading `/`; `isSkill === true` → true; otherwise true when the name is not in `BUILTIN_NAMES`). `BUILTIN_COMMANDS` is unchanged.
- New `commandbadge.tsx`: `CommandBadge({ name, skill, selected?, className? })`, the pill alone (no wrapper bubble): built-in = `SquareSlash` 12 px, `text-accent`, `bg-accent/8`, `border-accent/30`; skill = ✦ in `text-skill`, `text-skill-soft`, `bg-skill/8`, `border-skill/30`; `selected` = the box's selected look. Renders `data-command-badge` and `data-command-skill="true"|"false"`. Also exports `CommandKindContext` (a React context holding `(name) => boolean | undefined`, the live list's verdict: `false` for a `source: "builtin"` entry) and its provider. `@theme` tokens only.
- `chateditorcmdpill.tsx`: `CommandPill` draws `CommandBadge`, skill = `commandIsSkill(name)` unless the context says the live list calls it built-in. Keeps `data-chat-command`, `data-command-selected`, `title`, the node's text and JSON.
- `chatcomposer.tsx`: provides `CommandKindContext` from `slash.commands` around the editor.
- Acceptance: `npx vitest run frontend/app/view/agents/slashcommands.test.ts` covers `commandIsSkill` for `/compact`, `compact`, `exit`, `review` (skill), `superpowers:brainstorming` (skill), a pi `isSkill: true` built-in name, and that `BUILTIN_COMMANDS` is unchanged. Shown by `chat-command-pill` step 1 (Task 4); `CommandPill` keeps its badge in step 5's box before the send.

### Task 2: The quote is a full-width block where it stands
**Depends on:** none
**Files:** `frontend/app/view/agents/chateditorquotepill.tsx`, `frontend/app/view/agents/quotespans.ts`, `frontend/app/view/agents/quotespans.test.ts`, `frontend/app/view/agents/chateditor.tsx`, `frontend/app/view/agents/chateditornodes.ts`, `frontend/app/view/agents/chateditornodes.test.ts`
Spec §1. Board: `Composer.dc.html`.
- `QuoteNode` draws as a block the box's whole width (2 px `accent` left bar, `bg-surface`, 8 px radius, passage 12.5 px `text-secondary` clamped to 2 lines, "N lines" `text-muted` tabular on the right only when the passage has more lines than shown); no longer the file pill's chip classes. Keeps `data-chat-quote-pill`, `data-selected`, click-select, double-click unfold, the hover title, its text and `isInline()`; fix any caret misplacement in the node (DOM it creates), never in the text it writes.
- `quotespans.ts` `quoteFace` (or a sibling) gives the first two non-empty lines' text and the line count; update its tests.
- The text-after-a-quote rule (`$breakAroundQuotes` in `chateditor.tsx`) already puts a line break between a quote and text typed against it: keep it, and prove it with a test (Lexical `createEditor` with no root in vitest if it runs; otherwise extract the rule to a pure helper in `chateditornodes.ts` and test that).
- No blank line under the block: the `<br>` that follows it (from `$breakAroundQuotes`, and Reply's `> p\n\n`) must not draw an empty line between the block and the question typed under it; the board has a 4 px gap. Fix it in the node's DOM (e.g. an inline-block of width 100%, or a negative bottom margin), not in the text.
- Check ←/→, Backspace, Delete before and after the block, and several quotes scrolling inside `ChatMaxH`.
- Acceptance: `npx vitest run frontend/app/view/agents/quotespans.test.ts frontend/app/view/agents/chateditornodes.test.ts`. Shown by `chat-quote-block` steps 1–3 (Task 4); `chat-quote` still passes.

### Task 3: A sent command is the box's pill
**Depends on:** Task 1 (uses `CommandBadge` and `commandIsSkill`)
**Files:** `frontend/app/view/agents/chatmodel.ts`, `frontend/app/view/agents/chatmodel.test.ts`, `frontend/app/view/agents/chatitemeq.ts`, `frontend/app/view/agents/chatitemeq.test.ts`, `frontend/app/view/agents/chatconversation.tsx`, `frontend/app/view/agents/chatpane.tsx`, `frontend/app/view/agents/chatbrainstormwire.test.ts`
Spec §2 and "Left to the builder" (pending copy).
- `chatmodel.ts`: only a slash command or skill's `you` item gets `slash`; the `!` bash item (name `!`) and the `/btw` item that `commandItem` also builds get none, and the exact-match tests (`chatmodel.test.ts` around lines 177–233) add `slash` only to the slash/skill items. That item gains `slash?: { name: string; args: string; isSkill: boolean }` (name without `/`, `isSkill` from `commandIsSkill(name, c.isSkill)`); `command` stays `/name args` (copy text, `!`/btw branches). `chatitemeq.ts` compares `slash`.
- `chatconversation.tsx`: the plain command bubble (`bg-surface-raised`, 16 px radius, right) is `CommandBadge` + args as sans `text-primary`, wrapping; context menu still copies `/name args`. `CommandCard` takes optional `slash` and, when given, its header is the badge + sans args instead of the mono line; Copy text unchanged; `!` bash header, output, "Opens in Terminal" unchanged. `/btw` and `!` branches untouched. `chatsleepbashrows.tsx` callers keep working unchanged.
- `chatpane.tsx` `PendingCommand` (panel kind) draws the same badge header as the sent card, so nothing jumps when the row lands.
- Acceptance: `npx vitest run frontend/app/view/agents/chatmodel.test.ts frontend/app/view/agents/chatitemeq.test.ts` cover a Claude `/compact x` (built-in), a Claude `/review` and `/superpowers:brainstorming` (skill), a pi `isSkill` command, and a panel `terminal` item carrying `slash`. Shown by `chat-command-pill` steps 2–5 (Task 4).

### Task 4: Scenarios and changelog
**Depends on:** Task 2 (its scenario checks the quote block Task 2 draws), Task 3 (its scenario checks the sent pills and `slash` Task 3 adds)
**Files:** `scripts/cdp/scenarios-chat-quote-command.mjs`, `scripts/cdp/scenarios.mjs`, `CHANGELOG.md`
- New `scenarios-chat-quote-command.mjs` (pattern of `scenarios-chat-code-box.mjs`, registered in `scenarios.mjs`) with two scenarios:
  - `chat-quote-block`: 1. a box holding two Reply quotes (one of 5+ lines) with a question between them: each `[data-chat-quote-pill]` spans the editor's width, shows at most 2 lines, the long one shows "N lines"; shot. 2. the question sits on its own line between the blocks (editor text is `> …\n\nquestion\n> …`), and the question line's top is within 12 px of the first block's bottom (no blank line drawn under the block). 3. with more quotes than fit, the box stops at `ChatMaxH` and scrolls; shot.
  - `chat-command-pill`: the fixture's command list (what `slash.commands` holds, so `isCommand` badges a name) includes the skill used in step 1 and `compact`. scripts/cdp has no helper for command records: the scenario writes the transcript's `<command-name>` user records raw (Claude's names carry the `/`: `<command-name>/compact</command-name>` with `<command-args>`), plus a `<local-command-stdout>` record for the command that printed output. A fixture transcript with a sent skill (`/superpowers:brainstorming idea`), a sent built-in with args (`/compact keep the API notes`) and a built-in that printed output. 1. typing `/compact ` and a skill name + space in the box draws `[data-command-badge]` with `data-command-skill` false / true; shot. 2. the sent skill bubble holds a skill badge and sans args (computed font-family not monospace); 3. the sent `/compact` bubble holds a built-in badge; 4. the output card's header holds the badge, its output under the rule; shot. 5. sending a bare `/theme` from the box (a panel command, whose row never lands in the fixture transcript) leaves `[data-chat-pending][data-chat-pending-kind="panel"]` holding a `[data-command-badge]`; shot.
- `CHANGELOG.md` `Unreleased`: one `Changed` line for the quote block, one for sent commands drawn as pills (purple for skills, box included).
- Acceptance: `node scripts/cdp/final-verify.mjs chat-quote chat-quote-block chat-command-pill` (Final); `node --check scripts/cdp/scenarios-chat-quote-command.mjs`.
