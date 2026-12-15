# Brainstorm in the right rail

Date: 2026-12-14. Canvas: `.superpowers/design/brainstorm-in-right-rail/` (board `A-wide-tab.dc.html`).

## Goal

While an agent brainstorms, the person should answer its questions beside Chat, not instead of it. Today the
Brainstorm view takes the center in place of Chat or the terminal, and the rail's Brainstorm tab is a fixed 300px
read-only list. This change moves the talking part of the brainstorm into a wide, resizable rail tab, and keeps the
center for the long review at the end.

## Background (what exists today)

- The Brainstorm view replaces the terminal/Chat in the center (`frontend/app/view/agents/brainstormpane.tsx`). With
  the details rail open, its side column (Boards, Decided so far) is portaled into the rail's place
  (`BrainstormRailSlot`, `agentsurface.tsx:1565`). That column opens at 32% of the pane (`RAIL_DEFAULT_FRAC`), min
  280px, and its drag is kept in `localStorage` (`brainstorm.railWidth`).
- The rail's Brainstorm tab (`railbrainstormpane.tsx`) is a read-only timeline at the shared fixed width of 300px
  (`RAIL_OVERVIEW_PX`, `agentrailtabs.ts:146`); `b` opens the full view.
- Rail widths: `wideTabOf` (`agentrailtabs.ts`) maps File, Council, Ask, Summary and Changes to one dragged width
  (`"file"`), Transcript to its own (`"transcript"`); `RAIL_WIDE_DEFAULT_PX` 520, `RAIL_WIDE_MIN_PX` 360.
  `wideWidthMax` caps any wide tab so Chat keeps `CHAT_MIN_PX` (420). Every other tab is 300px.
- The rail already opens on the Brainstorm tab while a brainstorm is attached and the person has not picked a tab
  (`contextPanel` over `panelFor`, `agentrailtabs.ts`).
- Chat draws the open question as a card (`chatbrainstormcard.tsx`, without pros and cons) and the end-of-design
  Confirm the design card (`chatbrainstormconfirm.tsx`).
- A new brainstorm attaches in terminal mode (`attachBrainstorm`, `brainstormstore.ts`): nothing moves on screen.

## Decisions

1. **What moves to the rail.** The whole brainstorm (question, answers, decisions) lives in the right rail. Chat or
   the terminal stays in the center.
2. **The big view.** While the agent asks questions, the brainstorm lives in the rail. When the design is done, the
   review (Confirm the design) and the builder check open in the center, at full width. From Review the design on,
   everything stays in the center: the review, the builder's questions (`f.check.yours`), any talk question during the
   check, the run step and the kickoff's approve bar (`checkMain`, `brainstormmodel.ts:1193`). Chat's check card
   (`ChatBrainstormCheck`) shows only when the center is not on the brainstorm. Only the design-phase question view
   (`QuestionMain`, `JudgingMain`, `WorkingMain`) gets a narrow version for the rail. (Builder question 1.)
3. **How it sits in the rail.** Brainstorm becomes a wide rail tab. The tab strip stays, so Files, Changes and Ask are
   one click away. The open question (options, pros and cons, answer box) sits on top; Decided so far and Boards sit
   below and fold when they need the height. Board: `A-wide-tab.dc.html`. Before the design is done, the links in the
   rail (part links in the options via `goTo`, the findings link) still open the design in the center, over Chat, as
   today (`designOpen`), with its `LineBar` and boards widened in their dialog over the center. Esc goes back to Chat;
   the rail keeps the question. (Builder question 2.)
4. **The tab's width.** The Brainstorm tab keeps its own dragged width, like Transcript, with its own grip on its left
   edge, and opens wider by default (about 600px). Dragging it leaves File's width as it was. Switching tabs may change
   the rail's width. `wideWidthMax` still caps it so Chat keeps 420px.
5. **The question card in Chat.** Chat shows the question card only when the rail is closed or shows another tab.
   While the rail shows Brainstorm, Chat shows one line that points to it.
6. **From rail to review.** When the design is done, the Brainstorm tab shows a Review the design button. Chat shows
   its Confirm the design card only when the rail is closed or on another tab (the same rule as 5). The center
   switches to the review only when the person clicks it (or presses `b`).
   - *Changed 2026-12-15 (the person's call):* the Confirm the design card stays in Chat even while the rail shows
     Brainstorm, beside the tab's Review the design. Only the question card gives way to a pointer line (P7).
   - *Agent's call (builder question 3):* while a question is open, `b` opens the rail if closed and moves focus to the
     Brainstorm tab. The option letters, Esc and `[` / `]` work only while focus is in the tab (its root owns the keys,
     as `railbrainstormpane.tsx` already does for `b`), so they never collide with typing in Chat or the terminal. The
     global brainstorm bindings stay gated on the center's brainstorm mode (`inBrainstorm` in `bindings.ts`).
7. **When a brainstorm starts.** When the first question of a brainstorm arrives, the rail opens (if it was closed)
   and shows the Brainstorm tab. This happens once per brainstorm. After that, the tab the person picks and the rail
   they close stay as they left them.
   - *Agent's call (builder question 4):* `railVisibleAtom` is shared by every agent, so this happens only for the
     focused agent on the Agent surface. Another agent's first question sets a pending flag on its brainstorm, and the
     rail opens when the person next focuses that agent. "Once" is kept in memory by the brainstorm.json path, so a
     restart may open it once more.

## Left to the builder

- Split the question view out of `brainstormpane.tsx` into one narrow column the rail tab uses; the center keeps only
  the review and the builder check.
- Add a `brainstorm` entry to `RAIL_WIDTHS` (about 600px default, 360px min) and its own `RailResizeGrip`.
- What the tab shows with no question open (the timeline in `railbrainstormpane.tsx`, plus Review the design when
  done).
- How Chat learns the rail shows Brainstorm (`railVisibleAtom` and the shown tab).
- Motion of the first open.
- CDP scenarios for the tab, the grip and the Chat card.

## Decisions made at planning

Made by the planning agent of an autonomous run. Each says why.

P1. **The talk phase is one pure rule.** `talkInRail` (`brainstormmodel.ts`) is true while the pane's view is the design
    (`paneView` "design": no check, no run, not exited, removed or unreadable) and the main view under it is a question,
    the judge's wait or the agent writing (`mainView(f, false, linePending)` is not "design"). While it is true, the
    question lives only in the rail tab. *Why:* the rail tab, the center, the keys, the doors and the first open all ask
    the same question, so it has one answer.

P2. **`mode: "brainstorm"` keeps its meaning: the center shows the brainstorm.** In the design phase the center draws
    only the design: `DesignMain`, the `LineBar` and the kickoff bar. It never draws `QuestionMain`, `JudgingMain` or
    `WorkingMain` there; the builder check keeps its own wide ones (`checkMain`). During the talk phase the center on
    the brainstorm means "the design opened over Chat". The agent surface then keeps the details rail
    (`AgentDetailsRail`) instead of `BrainstormRailSlot`, so the rail keeps the question. With no slot mounted,
    `RailRow` draws the design's own Boards and Decided column beside the design, inside the center, as it already
    does where the details rail has no place. Its tiles open boards large in its dialog over the center, as today.
    Outside the talk phase the slot stays as today. *Why:* a mode with one meaning leaves the header, the tree, the keys
    and their many tests as they are; a derived mode would have to be threaded through six readers. Keeping `RailRow`
    keeps the widened board, its marking and its pick bar, all with no new code.

P3. **One door.** Every "show the brainstorm" entry goes through `showBrainstorm(agent)` (new `brainstormroute.ts`):
    during the talk phase it opens the rail on the Brainstorm tab and gives the tab the focus; otherwise it puts the
    brainstorm in the center (`setAgentView`). The entries are `b`, Ctrl+Shift+B, the header's Brainstorm option, the
    tree's brainstorm chip, Chat's Open in Brainstorm, the tab's own Open and Review the design, the board dialog's `b`,
    and Jarvis's `brainstorm:` addresses. `setAgentView` stays the raw "put it in the center" step. Alt+C
    (`agent:view-cycle`, over `cellViewOptions`) skips Brainstorm during the talk phase, since the rail holds it.
    `b` in the center during the talk phase (`agent:brainstorm-close`) leaves the design. The header's "Hide details"
    stays offered while the design is over Chat, since the details rail is there then. *Why:* one place decides, so no
    entry can bring the question back into the center.

P4. **Links in the tab open the design in the center.** `openDesignAt(agentId, partIds)` puts the brainstorm in the
    center and asks the design, through a per-agent nonce atom, to open those rows and scroll to the first.
    `leaveDesign(agentId)` returns to Chat or the terminal (the agent's chat mode decides) and clears `designOpen`.
    During the talk phase the design's back chip reads "Close the design", and Esc (`paneBack` "leave") takes the same
    step. Both key on `talkInRail`, with the pending line, and not on `designOpen`, which `openDesignAt` does not set. *Why:* the link and the design are now in
    different places, so they need a channel; a nonce lets the same link work twice.

P5. **Width.** `brainstorm` becomes a `ResizableTab` with its own stored width (`agent.rail.brainstormWidth`), 600px
    by default and `RAIL_WIDE_MIN_PX` (360) at least. The existing `RailResizeGrip` and `useWideWidth` do the rest, and
    `wideWidthMax` still keeps Chat at 420px. *Why:* this follows the rail's own pattern; nothing new to maintain.

P6. **How Chat learns what the rail shows.** `AgentDetailsRail` publishes the tab it draws, and whose rail it is, to
    `railShownAtom` (`{ owner, tab }`). It clears the atom on unmount, but only while the atom still holds its own
    value. Chat asks the pure `railShows(shown, railVisible, agentId, "brainstorm")`. *Why:* Chat reads what is drawn.
    A rail replaced by a board's panel, a pair or the brainstorm's slot then never hides a card.

P7. **Chat's cards.** While the rail shows Brainstorm for the agent, two cards give way to one line that names the
    step and points to the tab:
    - a question card (waiting, the judge weighing, or working) while the brainstorm is in the talk phase;
    - the Confirm the design card (dropped 2026-12-15: it stays a card, see decision 6).
    A static card (the agent exited) stays a card. A talk question asked during the builder check stays a card too,
    since that phase belongs to the center. The line is a button that focuses the tab. It is keyed apart from the card
    in the conversation's card slot, so the two swap with the slot's motion. The check and run cards are unchanged.
    *Why:* decisions 5 and 6, with one rule for both. Gating on the talk phase keeps the line from pointing at a tab
    that only holds the timeline.

P8. **What the tab draws.** The pure `railBrainstormBody` (`railbrainstorm.ts`) gives one of three bodies:
    - "talk" (the talk phase): the narrow question, judge's wait or working note on top, scrolling on its own, with the
      Decided so far and Boards folds pinned below it. Decided so far starts open and Boards closed. The fold state is
      per agent and outlives tab switches. The fold block takes at most 45% of the tab's height and scrolls inside.
    - "review" (the design is done and the center is not on it): a Review the design button over today's timeline.
    - "timeline" (reading, the check, the run, an exited agent, an error, a removed file): today's timeline with its
      Open button.
    The talk view's root is `[data-brainstorm-talk]`, and inside it the center's data attributes stay the same
    (`data-brainstorm-question`, `-option`, `-answer`, `-why`, `-judging`, `-working`, `-new-findings` and the rest).
    *Why:* the canvas (board A); the timeline the spec asks for; selectors the scenario kit can keep.

P9. **The narrow question is the same component.** `QuestionMain`, `JudgingMain` and `WorkingMain` (and `MainBody`,
    `QuestionHead` and `Track`) take a `narrow` prop. Narrow drops the third-of-the-way spacers, uses 16px side padding,
    a 16px semibold question and a 13px why, as on the canvas, and its design button is a small "Open the design" link
    (`openDesignAt(agentId, [])`). *Why:* one component for each view, so the rail's question and the check's question
    never drift apart.

P10. **Boards in the tab.** The Boards fold lists the open question's part's boards when it has some, else every board.
     It draws them with the tab's existing `BoardChip`. A click goes through `openTabBoard(agent, name)`
     (`brainstormbandview.tsx`):
     - With Chat or the terminal in the center, it opens the board in the dialog over the agent's cell
       (`openChatBoard`).
     - With the design open in the center (the cell grid is hidden then), it asks the design, through the same nonce
       atom as P4 (`designFocusAtom`, with `board` set), to open that board large in its own dialog over the center.
       This is `BrainstormRail`'s `BoardDialog`, with the rail switched to Boards.
     *Why:* the tab already has this card and these dialogs. A dialog in a hidden cell would show nothing.

P11. **Keys in the tab.** Its root owns the keys (`data-owns-keys`):
     - `a`–`d` focus that answer (as many as `talkOptions` gives).
     - `b` picks B when B is an answer. Otherwise it opens the center: the review when the design is done, the design
       over Chat during the talk phase.
     - `[` / `]` open the last / first board of the Boards fold in the dialog. The dialog then owns ← / →.
     - Esc gives the focus back to Chat's box (`focusChatBox`), or blurs.
     The global brainstorm bindings stay gated on the center's mode. `pickableOptions` loses its design-phase branch,
     because the center no longer draws those answers. *Why:* builder question 3 (decision 6).

P12. **First open.** The pure `firstRailOpen(talk, f, alreadyOpened)` is true when the talk phase shows a question
     whose brainstorm path has not opened the rail yet. A hook in the agent surface runs it for the focused agent
     while the Agent surface is shown, whenever that agent, its brainstorm file or the surface changes. It opens the
     rail on Brainstorm and adds the path to an in-memory set (`railOpenedPathsAtom`). The set is the pending flag:
     an unfocused agent's question opens nothing until the person focuses that agent. There is no new motion: the
     rail's own open and width transitions play. *Why:* decision 7. A set by path needs no flag on the brainstorm
     state.

P13. **CHANGELOG.** This change is one `Changed` line, not a big one. *Why:* it moves an existing view and adds no
     feature, and a big line needs a picture that only a Final run could make.
