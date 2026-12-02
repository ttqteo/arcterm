# Quote block and command pills in Chat

Date: 2026-12-02
Brainstorm: `.superpowers/brainstorm/quote-pill-redesign/brainstorm.json`
Canvas: `.superpowers/design/quote-pill-redesign/project/` (`Composer.dc.html`, `Command.dc.html`)

## Problem

1. **The quote in Chat's box reads as a stray token.** A Reply's passage folds into a 20 px inline chip
   (`chateditorquotepill.tsx`): accent left border, Quote icon, first words, "N lines". It has the same chip shape as the
   file pill (`chateditorpill.tsx`) and sits in the line like one, so it does not look like a passage being answered.
2. **A slash command or skill you sent looks like a code block.** Chat draws every sent command as a grey bubble in
   mono (`chatconversation.tsx:686`), with no icon and no difference between a skill and a built-in. In the box the same
   command was an accent pill (`chateditorcmdpill.tsx:47`), so sending it jumps from a pill to a code block.
   `chatmodel.ts` `commandItem` flattens the command into one string (`commandText`) and drops `isSkill`.

## Background

- The quote's text stays the `> ` lines the agent receives; the pill is only how the box draws a `QuoteNode`
  (`DecoratorNode`). Only a quote set from outside (Reply, `q`) folds into one (`quotespans.ts`).
- Quote, ask, quote, ask keeps each question next to its passage (CHANGELOG, "it has, the whole passage on hover").
  Shapes that move the quote out of the text were built before and replaced: a bar above the box, and a block above the
  box capped at three lines. Drawing raw `>` lines as a styled region was also tried and dropped.
- The box grows to `ChatMaxH` = 200 px (`chatcomposer.tsx:164`).
- `CommandChip` (`narrationtimeline.tsx:658`) already colours a skill with the `skill` tokens and a ✦. Only pi reports
  `isSkill` (`pitranscriptprojection.ts:297`); Claude's transcript only has `<command-name>`
  (`transcriptprojection.ts` `parseCommand`).

## Design

### 1. The quote is a full-width block where it stands

Board: `Composer.dc.html`.

- `QuoteNode` stays where it is in the text and keeps its text, but draws as a block that takes the box's whole width
  instead of an inline chip: a 2 px `accent` bar on the left, `bg-surface` background, 8 px radius, the passage in
  12.5 px `text-secondary` clamped to **2 lines**, and "N dòng"/"N lines" (`text-muted`, tabular) on the right when the
  passage has more lines than shown. Text typed after it goes on the line below.
- Unchanged: the text sent (the `> ` lines), click selects it, Backspace/Delete beside it takes the passage whole,
  ← / → into it or a double-click unfolds it to its `> ` lines, the hover shows the whole passage.
- Text never stays beside the block on its own line. **Agent's call (builder question 3):** typing in the slot right
  after a `QuoteNode` on the same Lexical line (reachable once the line break under it is deleted) first puts a line
  break after the node, then the typed text, so the sent text has the question on its own line under the `> ` lines,
  as the box shows it. The node's own text is unchanged; the break is ordinary text before the typed character
  (a node transform or a key/beforeinput handler in the quote plugin, with tests).
- It no longer shares the file pill's chip classes.
- Several quotes with questions between them still fit the 200 px box at 2 lines each, and the box scrolls past it.

### 2. A sent command is the box's pill, purple for a skill

Board: `Command.dc.html`.

- A sent command stays your bubble on the right (`bg-surface-raised`, 16 px radius), but not in mono: it opens with the
  same pill the box drew, followed by the args as plain sans text in `text-primary`. The bubble wraps when the args are
  long.
- Built-in command: the box's accent pill (`SquareSlash` icon, `text-accent`, `bg-accent/8`, `border-accent/30`).
- Skill (see 3): the pill in the `skill` tokens (`border-skill/30`, `bg-skill/8`, `text-skill-soft`) with a ✦ in
  `text-skill` in place of the icon, as `CommandChip` does.
- Chat's `you` item for a command carries `name`, `args` and `isSkill` separately instead of the joined string
  (`chatmodel.ts` `commandText` / `commandItem`). The context menu still copies `/name args`.
- A slash command that printed output, or whose panel showed on Claude Code's screen (`terminal`), is drawn by
  `CommandCard` (`chatconversation.tsx:463`). Its header opens with the same pill and sans args in place of the mono
  line (builder question 2, your answer); the output under the rule, the "Opens in Terminal" row and the `!` bash
  header stay as they are. `CommandCard` takes `name`, `args` and `isSkill` for a slash command, and its Copy text is
  still `/name args` plus the output. The CDP scenario adds a built-in that printed output.
- The `!` bash and `/btw` branches of `chatconversation.tsx` are untouched.

### 3. What counts as a skill

- A command that is not one of Claude Code's built-ins is drawn purple: skills, plugin commands and user commands
  alike. A command reported with `isSkill` (pi) is purple too. Built-ins stay accent.
- **Agent's call (builder question 1):** "built-in" is a name set of its own in `slashcommands.ts`, not
  `BUILTIN_COMMANDS` alone: `BUILTIN_NAMES` = the names of `BUILTIN_COMMANDS` ∪ `PANEL_NAMES` (which holds
  `TUI_NAMES`) ∪ the built-ins neither list carries, copied from the newest installed binary (2.1.334; 2.1.319 is gone from the machine) (at least
  `exit`, `fast`, `vim`, `ide`, `statusline`, `release-notes`, `terminal-setup`, `agents`). `BUILTIN_COMMANDS`, and so
  what the `/` menu offers with no live list, stays as it is.
- **Agent's call (builder question 1):** `/review` is no built-in (the header of `slashcommands.ts` says so), so it is
  purple. The board drew it as the accent pill by mistake; `Command.dc.html` now shows `/compact` with args as the
  sent built-in, and the CDP scenario uses that one.
- One pure function next to that set (for example `commandIsSkill(name, isSkill?)`), with tests: it strips a leading
  `/`, needs no RPC and no live list, so it holds for old transcripts and removed skills. In the box, a command the
  live list reports with `source: "builtin"` is accent even when the set lacks it.

### 4. The box's command pill follows the same rule

- `chateditorcmdpill.tsx` uses the same function: a skill's pill in the box is purple with ✦, a built-in stays accent
  with `SquareSlash`. Typing and sending look the same.

## Left to the builder

- `CommandChip` in the timeline may read the same function so Claude's skills turn purple there too.
- The pending copy of a sent command (`chatpending.ts`) draws like the sent bubble, so nothing jumps when the transcript
  records it.
- Check the caret around the quote block: ← / →, Backspace and Delete just before and after it, and a box with several
  quotes scrolling inside `ChatMaxH`. An inline decorator drawn as a block can misplace the caret; if it does, fix it in
  the node, not by changing what text it writes.
- Colours come from `@theme` tokens only (`DESIGN.md`).
- One `Changed` line in `CHANGELOG.md` for each user-visible change.
- A CDP scenario that shows a box with two quotes and a question between them, and a Chat with a sent skill and a sent
  built-in command; run `arc:ux-check` once at the end.

## Builder's calls (plan stage, 2026-12-02)

- **The `you` item keeps `command` and adds `slash`.** A slash command or skill's item carries
  `slash: { name, args, isSkill }` (name without the `/`, `isSkill` already resolved through `commandIsSkill`) beside
  `command`, which stays the copy text `/name args`. Why: `command` is also the `! cmd` and `/btw` branches' text and
  the `"command" in item` test in eight files (chatitemeq, unreadturns, chatbrainstormwire, chatsleepbash, chatlostbash…);
  dropping it would rewrite branches this design leaves untouched. Nothing parses `command` to draw the pill.
- **One badge component.** `commandbadge.tsx` draws the pill (accent with `SquareSlash`, or the `skill` tokens with ✦)
  for the box, the sent bubble, `CommandCard`'s header and the pending bubble, so the four cannot drift.
- **The live list's `builtin` reaches the box pill through React context**, provided by the composer around the editor
  and read by the pill's decorator, not by a new field on `CommandNode`: the node's text and JSON stay as they are.
- **`CommandChip` in the timeline is left as it is** (optional in this spec; no Chat scenario draws it).
- **No blank line under the quote block:** the line break after it must not draw an empty line; the node's DOM closes
  the gap to the board's 4 px.
- **`$breakAroundQuotes` (chateditor.tsx) already puts a line break between a quote and text typed against it**; the
  quote task keeps it and adds the test the spec asks for.
