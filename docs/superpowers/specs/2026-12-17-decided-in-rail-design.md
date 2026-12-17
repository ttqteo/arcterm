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

## Left to the builder

- Keep `QuestionMain` mounted while another view shows, so a typed answer and ticked options survive.
- Replace `railBrainstormFoldsAtom` with a per-agent view atom (Question, Decided or Boards); Question is the default.
- Remove the `Fold` component and the sticky fold heads added on 2026-12-17 (uncommitted at the time of writing): the
  switch replaces them.
- Update the `brainstorm-mode` CDP scenario steps that read the folds (`bsFolds`, steps 1b, 1c, 2b) and add steps that
  show the switch, a short row opened and closed, the Question dot, and the design column's short rows.
- One `CHANGELOG.md` line under Changed.

## Not in scope

- Chat's brainstorm card.
- Tracking which decisions the person has seen (an earlier session's idea).
