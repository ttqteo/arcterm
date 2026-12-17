# Decided so far, easy to see

Date: 2026-12-17
Brainstorm: `.superpowers/brainstorm/decided-in-rail/brainstorm.json`
Canvas: `.superpowers/design/decided-in-rail/` (board `A-switch.dc.html`)
Replaces the talk-phase layout of `docs/superpowers/specs/2026-12-14-brainstorm-in-right-rail-design.md` (P8: the two
folds under the question).

## Problem

In the agent rail's Brainstorm tab, while the agent asks its questions (`TalkView`,
`frontend/app/view/agents/railbrainstormpane.tsx`), Decided so far and Boards are two folds under the question, in one
scroll capped at 45% of the tab (`data-rail-brainstorm-folds`, `max-h-[45%]`). The person named four problems, all of
them real:

- **Too much per decision.** Each decided question lists every option it offered, its detail, Show the reasoning and
  Went into (`DecidedRail` / `RailQuestion` / `DecidedOptions`, `brainstormdecided.tsx`). Three questions fill the space.
- **Too little room.** The 45% cap.
- **Hidden under the question.** The folds sit at the bottom of the tab; a long Decided list pushed the Boards head out of
  view.
- **Hard to scan.** The picked answer does not stand out from the question and the other options.

The person reads the decisions on their own, between questions, not while answering. While they read, the question may
leave the screen.

## Design

### A switch at the top of the tab

In the talk phase the Brainstorm tab starts with a switch: **Question · Decided N · Boards N**. Each view takes the full
height of the tab under it. There is no fold and no 45% cap. The switch is the app's `Segmented` control
(`frontend/app/element/segmented.tsx`) with `role="tablist"`. Question is the default view.

The view is kept per agent in an atom (replacing `railBrainstormFoldsAtom`), so a tab switch (the pane unmounts) or a new
question leaves it as it was. The timeline and review bodies (not the talk phase) are unchanged.

`QuestionMain` (and the judging and working views) stay mounted while Decided or Boards shows, hidden, not removed:
`useAnswer` and `QuestionAnswers` in `brainstormui.tsx` keep a half-typed answer and ticked options in component state,
which unmounting would lose.

### A new question while you read

A new question that arrives while Decided or Boards shows does not switch the view. The switch's Question option gets a
dot (the accent dot boards use for new items) until the person opens Question.

Any door that asks for the question shows Question and clears the dot: Chat's "Question N is open in the Brainstorm tab"
line (`ChatBrainstormRailLine`, `chatbrainstormcard.tsx`), the `b` key, the header, the tree's chip and Jarvis's links
(`showBrainstorm`, `brainstormroute.ts`), and the rail opening by itself on a first question (`maybeOpenRailFirst`). The
doors set the view atom where they set `railBrainstormFocusAtom` today (`agentrailstore.ts`), so `a`-`d` work at once.
Unit tests cover the doors, and the scenario has a step for one.

A new brainstorm on the same agent starts on Question: the view atom resets when the brainstorm file changes (Agent's
call).

### Decided as short rows

Each decided question is one short row, newest first:

- line 1, small and muted: `Q3 · just now` and the question text, one line, truncated; a chevron on the right;
- line 2: a success check and the picked answer, bold (the answer in the person's own words when it was none of the
  options; several picked answers on a multi question each get their line).

A click (or Enter / Space on the focused row) opens the row to what today's row shows: the picked answer's detail, the
other options muted, Show the reasoning, and Agent's pick / Judge's pick with Went into. Recon rows stay as they are
today, under the decisions.

**Which rows start open.** Every row starts closed, except the person's latest answered question. "Just now" gets a new
rule: it marks the latest answered question (the newest `question` entry of `history` that is not superseded) until the
next answer lands, whether or not the agent is working (today's rule, `i === 0 && working` in `DecidedRail`, usually
marks the answer before the one just sent). That row starts open. A row that opened by itself stays open until the person
closes it: it never closes by itself, so the open state is recorded when the row first opens, not computed from the mark.
A row the person opens or closes stays that way for this brainstorm. The new mark applies in both places that draw
`DecidedRail`, with unit tests for the rule.

**Where.** Short rows show in the rail tab's Decided view and in the design view's Decided so far column in the center
(`brainstormpane.tsx`), since both draw `DecidedRail`. Chat's answered brainstorm card (`chatbrainstormcard.tsx`,
`DecidedOptions h={h} details`) keeps its full list.

### Boards view

The Boards view lists the board cards the Boards fold shows today (`BoardChip`), at the full height of the tab, with the
same "for this question" hint when they are scoped to it, and the same empty text.

### Keys

While the tab has the keyboard (its root is `data-owns-keys`):

- `1`, `2`, `3` pick Question, Decided and Boards;
- `a`-`d` act only while Question shows;
- `[` and `]` still open the last and the first board from any view;
- `b` and Esc keep their steps (`railEscStep`).

`docs/keyboard-shortcuts.md` lists the new keys.

## Old bugs fixed in the same run

Three chunks of the initiative "Brainstorm and canvases: bugs and polish" (`effort:ee34ea84`) touch the same tab, so this
run fixes them too. Added by the person after the builder check.

**The Decided list's padding (chunk 11).** `DecidedRail` keeps its 24px side padding inside the rail's tab, 8px right of
the question's 16px sides. In the rail's Decided view the rows use 16px, so they line up with the switch and the
question. The design view's column in the center keeps 24px.

**Hovering an answer does not light its board (chunk 9).** With the pointer on answer B in the tab, board B in the
center's column must be outlined and the row lit. Step 2l6 of `brainstorm-mode` fails on this: no tile and no row lights
up. The other direction (2l7: a board lights its answer) passes, and both use the same atom (`optionHoverAtom`,
`useOptionLink` in `brainstormui.tsx`), so find the cause first. It may be the app, or only where the step puts the
pointer, since it widens the window past its real size. Fix whichever is wrong; do not loosen what 2l6 checks.

**The gap after an answer (chunk 10).** Once the agent takes an answer, it can clear `question` before it writes
`working` or the next question. In that gap `mainView` says "design", so `talkInRail` is false: the tab falls back to the
timeline, and Chat draws the question it still holds (`holdCard`) as a full card. With the switch this would also take
the switch away and bring it back. While the agent is at work, the design is not done and no check or run exists, the gap
counts as the talk phase: the tab keeps the switch and the view the person is on, its Question view shows the writing
note, and Chat keeps a line that points to the tab instead of the card. An idle agent with no question is not in the gap,
so it reads as today. This was found by reading the code and never seen live: write the unit test that shows it first.

## Left to the builder

- Keep `QuestionMain` mounted while another view shows, so a typed answer and ticked options survive.
- Replace `railBrainstormFoldsAtom` with a per-agent view atom (Question, Decided or Boards); Question is the default.
- Remove the `Fold` component and the sticky fold heads added on 2026-12-17 (`6c6985a9b`): the
  switch replaces them.
- Update the `brainstorm-mode` CDP scenario steps that read the folds (`bsFolds`, steps 1b, 1c, 2b) and add steps that
  show the switch, a short row opened and closed, the Question dot, and the design column's short rows.
- Make step 2l6 pass, and add a scenario step or unit test for each of the other two old bugs.
- One `CHANGELOG.md` line under Changed, and one under Fixed for each old bug a user would notice.

## Not in scope

- Chat's brainstorm card, except that it gives way to the line in the gap after an answer.
- Chunks 6, 7 and 8 of the same initiative (canvas marks and the canvas keys).
- Tracking which decisions the person has seen (an earlier session's idea).
