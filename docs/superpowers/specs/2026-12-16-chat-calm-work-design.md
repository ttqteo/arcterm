# Calmer work lines in Chat

Date: 2026-12-16. Brainstorm: `.superpowers/brainstorm/chat-calm-work/brainstorm.json`.

**Taken out on 2026-12-29, the person's call:** the folded turn (sections 1 to 5, and Builder decisions 1 to 7, 9 to 11, 14
and 15) is gone from Chat. It made replies too short to follow: what the agent had said between its tools was hidden, and
a turn that a queued message cut short showed nothing but its "Worked for …" line. A finished turn now draws as it did
while it ran. What stays: the files, boards and canvas peek of a turn under its last agent item (decision 8,
`chatturnends.ts`), the bordered card of files (section 6 as reversed on 2026-12-17), and the compact transcript's own
"Worked for" line per stretch (section 7, `workedline.tsx`).

## Intent

A finished agent turn in Chat is too long. Today each stretch of tool calls is one muted step line ("Edited a.ts, ran
2 commands +5 −2 · 38s ›"), but the agent's short updates sit between them as normal prose, so a long turn reads as a
column of step lines and updates, and it ends with a bordered file card. The person wants the turn to read like a plain
answer, as Claude Desktop does: the whole work folded into one line, then the final answer.

## What Chat draws today (context)

- A turn is the agent's `AgentPart[]` between two of your messages (`frontend/app/view/agents/chatmodel.ts`,
  `AgentPart`, `chatItems`): `prose`, `work` (one stretch of tools, `WorkItem` in `compacttimeline.ts`), and card parts
  (`verdict`, `handoff`, `ask`, `docreview`, `runstart`, `councilstart`, `boarddraw`, `agentsend`, `agentanswer`).
- `chatconversation.tsx` renders the parts: a `work` part as `ChatSteps` (`chatstepsview.tsx`, line text from
  `chatstepsummary.ts`), which opens to one bordered box with a row per call.
- A finished turn ends with `ChatTurnFiles` (`chatturnfiles.tsx`, files from `chatsteps.ts` `turnFiles`): a bordered card,
  one row per edited file, each opening that file's Diff.
- Old transcripts (`compacttranscript.tsx`) already fold work into "Worked for 24s" (`workedFor` in
  `compacttimeline.ts`).

## Design

### 0. What a turn is

*Agent's call (builder check).* A turn is what `placeStepLists` already uses (`chatsteplist.ts` `startsTurn`): it starts
at one of your messages or an Arc `sent` card, and a compaction, an interruption or a `/btw` does not end it, so a turn
spanning several `agent` ChatItems folds as one. Two additions: a background task's `notification` marker also starts a
new fold, so a reply it wakes does not join the already-ended turn before it; and a message you queue mid-work starts a
new turn, so the finished work before it folds while the work after it stays live. The fold's key is the turn's first
entry index.

### 1. The finished turn folds into one line

When a turn ends, every `work` part and every `prose` part except the final answer fold into one line. Under it shows
only the final answer.

- **Final answer**: the `prose` after the last `work` part of the turn. If the turn ends on a tool (no prose after the
  last work), there is no answer text and only the folded line shows. *Agent's call.*
- A turn with no `work` at all (prose only) does not fold: there is nothing to fold.

### 2. While the agent works, nothing changes

During the live turn, step lines and short updates show exactly as today, so the person can watch and stop the agent.
When the turn ends, they fold on the spring (`springReveal`, `frontend/app/element/motiontokens`); the fold is the same
motion as opening and closing the line. *Motion: Agent's call.*

### 3. Cards that need you stay outside the fold

Cards that wait on or report to the person stay where they are, between folded lines; a turn with such a card shows one
folded line before it and one after it (each holding only the parts on its side).

- Stay outside: `ask`, `handoff`, `docreview`, `verdict`, and the brainstorm card.
- *Agent's call:* `runstart` and `councilstart` also stay outside: the run or council they show later waits on the
  person (confirm, land, report).
- The turn's step checklist (` ```arc-steps `, `placeStepLists` / `StepsPart`) stays outside too (builder question 1):
  it shows above the folded line with the turn's last state. It lives inside an early prose part today, so the pure
  fold rules lift it out of the prose that folds.
- Board cards (`wsh board draw`, `chatboardcard.tsx`) and the design-canvas peek card (`ChatCanvasPeekCard`), which are
  drawn below the turn's parts today, stay there (builder question 2): below the final answer, above the light file line
  (section 6), in that order. The newest board card keeps the board's Undo.
- Fold with the rest: inline pictures, visuals, `agentsend` / `agentanswer`, and long mid-turn prose. The person chose
  not to keep pictures or long text outside. *Changed 2026-12-23, the person's call:* a long reply that opens a turn of
  yours stays (decision 3); long text after the first tool still folds.

### 4. The folded line

Reads `Worked for 3m 12s  +225 −118 ›`, with `· 1 failed` (`· N failed`) when steps failed. *Agent's call (builder
check):* the time is the turn's wall clock, from its first entry to its last, using the timestamps on messages and prose
(the pure module carries them); a fold split by a card measures its own side. With no timestamps it falls back to the
summed tool time (`WorkItem.durationMs`); with neither, the line reads "Worked" with no time. The time is formatted by `workedFor`;
`+N −N` are the turn's summed edit counts; the `−N` is left out at 0, as today. No `+N −N` when nothing was edited.
Same muted style and chevron as today's step line.

### 5. Opening the folded line

Clicking the line brings the turn back as it was: the step lines and the short updates in their order, a little muted.
Each step line still opens to its calls as today. Clicking again folds it.

- An opened turn stays open while the person stays in that Chat, kept in a per-agent jotai atom (keyed by the turn's
  first entry index) so switching surfaces does not close it. *Agent's call.*

### 6. The file card becomes a light line

**Reversed on 2026-12-17:** the person asked for the bordered card back, as Claude Desktop shows a turn's output. The card
lists every changed file, and past five files the first four and "N more files" (`turnfilecard.ts`).

`ChatTurnFiles` loses its border and becomes one muted line under the final answer:
`Changed filetabdiff.tsx, chatsteps.ts  +24 −9 ›`. Each file name opens its Diff as the rows do today. With more files
than fit, the line names the first ones and "N more"; `›` opens the full list (the rows as today, unboxed). Where there
is nothing to open files in (an ended session's transcript), names are plain text, as today.

### 7. Where it applies

Every finished turn in every Chat folds. No setting.

*Agent's call (builder check):* `compacttranscript.tsx` (old transcripts, the rail's Transcript tab for live agents,
ended non-Claude workers, Conversation History's session detail with its find bar) gets only the new look: its existing
per-stretch "Worked for" line takes the new text and style. It does not get the whole turn fold (no hidden mid-turn
prose, no final-answer pick, no open-state atom), so its find bar keeps working as today.

## Build notes

- Pure logic in a `.ts` with tests beside it: which parts of a turn fold, which stay outside, which prose is the final
  answer, the folded line's text and counts. `chatconversation.tsx` stays a thin render of it.
- CDP: a scenario step (in `scripts/cdp/scenarios.mjs`) shows a folded turn, the same turn opened, and the light file
  line. Motion of the fold at turn end goes to `docs/hand-checks.md` if it cannot be watched.
- Colors from `@theme` tokens only. Follow `DESIGN.md`.
- `CHANGELOG.md`: one `Changed` line, e.g. "Chat folds a finished turn's work into one 'Worked for …' line, with the
  edited files as a light line under the answer."

## Builder decisions (autonomous run, 2026-12-16)

The run that builds this spec had nobody at the cockpit, so the calls below were made by its lead, each with why.

1. **A turn folds as one across items; what sits inside its span folds with it.** A fold spans from its first agent
   part to its last. A compaction or interruption marker, a `/btw` and its side-chat link that sit strictly inside that
   span fold with it (whole rows hidden); one before the span or after it (an `Interrupted` divider that ends the turn)
   stays in view. Why: the spec says a turn spanning several agent items folds as one, and a marker that ends the turn
   says how it ended. The turn's last agent row folds whole too when nothing is drawn under it
   (`2026-12-16-chat-fold-follow-ups-design.md`, decisions 1 and 2).
2. **The live turn is the last turn while Chat's `active` is true** (`liveTurn` in `chatlive.ts`: working or waiting
   on you). It folds nothing and shows no file line; every other turn is finished. Why: that is the notion Chat already
   uses to hold back the files card, and a turn waiting on an ask is not over. *Added 2026-12-29, the person's call:* the
   last turn also folds nothing while a background command or a subagent it started still works (`holdsTurnOpen` in
   `bgactivity.ts`), but it is over all the same, so its file card shows. A task that only watches does not hold it. Why:
   the agent goes on when that work ends, so its last words ("waiting for the browser run") are not the answer.
3. **The final answer is every prose part after the turn's last `work` part**, cards between them included as they
   are. A side (the parts between two outside cards) folds only when it holds a `work` part; a prose-only side stays
   in view. Why: a turn's closing words may be split over several replies; folding a side with no work would hide
   talk and save nothing. *Added 2026-12-23:* the prose that opens a turn of yours, before anything else, stays in view
   too when it is 400 characters or more (`LONG_REPLY_CHARS`, step lists not counted), and the line draws under it. Why:
   it answers your message, and a message queued mid-work ends its turn on a tool, which left that turn with no text.
4. **What splits a fold:** `verdict`, `handoff`, `docreview`, `ask`, and `runstart` when it draws a card. `councilstart`
   and `boarddraw` draw nothing where they sit (their cards are elsewhere), so they neither split nor show. Why: a
   split around a part that draws nothing would show two folded lines back to back.
5. **The folded line's time.** A fold runs from its start to its end. Start: the `at` of the item that opened the turn
   when it is the turn's first fold, else the earliest timestamp among its members. End: the latest timestamp among
   its members, and for the turn's last fold also the answer's. A member's timestamps: a prose part's `at`, a `you`
   item's `at`, a work action's `startedAt` and `startedAt + durationMs`. With no start or no end (or end ≤ start) the
   time is the summed `WorkItem.durationMs` of its work parts; with neither, "Worked". Formatted by `workedFor`.
6. **The folded line's counts** are the summed `editCounts` of the calls that `succeeded` in its work parts, as the
   step line sums them; `· N failed` counts calls with outcome `fail`, muted like the rest of the line (no red), since
   the step line keeps red off its folded line for the same reason.
7. **The step checklist is lifted for every finished turn's fold, open or not**, and drawn above the line with the
   turn's last state; the prose it was cut from draws no list, so an opened fold never shows it twice.
8. **Files, boards and the canvas peek are per turn**, drawn under the turn's last agent item in the order board
   cards, canvas peek, file line; a turn's earlier agent items draw none. Board cards still draw during the live turn
   (the drawer works while the call runs); the file line and the canvas peek wait for the turn to end. The newest board
   card (Undo) is the newest by turn. Why: with a compaction mid-turn, a per-item card would sit inside the fold.
9. **Opened turns are kept per conversation** in a module-level jotai atom family (scope: the agent's id, else the
   conversation's `placeId`), keyed by the turn's first entry index less `keyOffset` (the place-keeping convention),
   plus `.n` for the n-th side. Kept for the app's life, not stored.
10. **Motion without remounts.** Every part wrapper and row has the same element shape whether or not it is folded, so
    a turn ending or a fold opening never remounts a reply or a tool line. Closed members are `display: none` at rest
    (no flex gap, no client rects); closing and opening run height, the gap's negative margin and opacity on
    `MOTION.spring` / the micro ease imperatively, as `Arriving` does (no motion component per part). The line arrives
    on the spring at turn end. Catching up and reduced motion draw at once. Which members move is chosen once per
    commit, from one reading of the open layout: only those near the view when a fold opens, the others waiting hidden
    (`2026-12-16-chat-fold-follow-ups-design.md`, decisions 3-8).
11. **Opened members are "a little muted"** by the ink ramp, not opacity: their prose draws in `text-secondary`
    (DESIGN.md's contrast steps).
12. **The light file line** names files by their basename while the names fit in 48 characters (at least one, at most
    three), then "N more"; `›` shows with two files or more and opens the rows (icon, name, folder, counts, See all)
    unboxed. "N more" opens the same list. One file: its name and counts, no `›`.
13. **The compact transcript's line** reads "Worked for 24s +a −d · N failed ›" in Chat's muted step-line style through
    one shared `WorkedLine` component; the tool count leaves it. Its "N files changed" bar stays as it is, since it opens
    the stretch's inline diff, which the Chat file line does not do.
14. **A hidden row is measured as the row holding its fold's line.** Chat's kept place (`firstItemBelow` over the drawn
    rows' bottoms) and the unread count (`chatunread.ts` `endBottom`) read a folded row's bottom as the bottom of the
    nearest shown row above it, so the bottoms stay in order for the binary search and a turn whose last row folds whole
    counts as read when its line, not a zero rect, scrolls past. A place kept on a hidden row is kept on that shown row.
15. **A quote jump into a closed fold opens that fold** (it stays open, as a press would leave it), then centres and
    paints the passage as today. Why: a passage in a `display: none` member has a zero rect, and the source a quote
    names is most often a mid-turn reply, which is exactly what folds.
16. **The phone's Chat (`pkg/remotemode/web/static`) is out of scope.** It is a renderer of its own, which the spec does
    not name; it keeps its step lines as they are.
