# Back on a long agent, Chat draws its earlier turns again

Initiative `effort:9e12d56c` chunk 2: `chat-switch-back` steps 2 and 3 fail in run 0b3a8217's round-3 Final. Back on the
long agent after drawing it far up with Show earlier, Chat draws 30 items / 15 questions instead of the 65 turns, though
the view is at its end (step 2) and the "1 new turn" rule is right (step 3). This spec gives the cause, the evidence, and
the decisions the fix makes. It changes nothing in the fold (spec `2026-12-16-chat-calm-work-design.md`; its Builder
decisions 10–16 still hold).

## Cause

Chat names an item by its entry's index in the window's current entries (`"you:12"`, `chatconversation.tsx` `keyIndex`).
A load of earlier lines puts entries in front, so every index moves; the reader's window (`railtranscript.tsx`) counts
those in `keyOffset`, and an entry's index less `keyOffset` names the same entry while the window lasts (the convention
`transcriptviewcache.ts`, the kept place and the fold store already use). Two pieces of Chat's window code compare names
across such a load without it.

1. **How far up the reader drew it (`drawnFrom`) is kept by an effect that only runs when the first drawn item's key
   changes.** `useEffect(..., [placeId, win.exact, win.reach, drawnFirst])` with `drawnFirst` the raw key. Show earlier
   reads exactly the 10 turns before the window (`beforeturns`, `transcriptindex.go` `turnWindow`), so the window it
   loads starts on a prompt, and with every loaded item drawn the first drawn item is that prompt: `"you:0"` after every
   press. The first press turns `exact` on and keeps its turn (76 of 90 in the fixture); presses 2 to 6 leave every dep
   as it was, so the kept anchor stays on turn 76. Back on the agent, the Chat mounts over the 2,000-line tail kept on
   leaving (turns 56–90), finds turn 76 in it and draws from there: 15 turns, 30 items, at the end, and nothing more
   to read. That is step 2's failure exactly.
2. **Telling an append from a prepend by the first entry's object (`win.head !== entries[0]`).** `readAppend` projects
   the whole window again (`project(next.lines)`), so every append gives new entry objects and reads as a prepend: the
   window keeps its count, and each new item drops one from the top. In step 3 the turn written while away is read on the
   return: 30 items from turn 76 become 30 from turn 77, and the drawn-from anchor follows to 77. That is step 3's
   numbers (topItem turn 90, the rule over Question 91, 15 questions). The code's own comment says the opposite is meant
   ("Entries arriving at the end are drawn on top of it, so the first drawn item stays put while the agent works").

The same raw key also feeds the scroll kept across Show earlier (`heightBeforeGrow.first` and the layout effect on
`firstKey`): when the first drawn item has the same raw key before and after a load ("you:0" in a window loaded from a
prompt, or any coincidence of offsets), the effect does not run and what the reader looked at is not held in place.

### Evidence

- Round 3's step 2 detail: `items 30, questions 15, earlier true, atEnd true`; its scroll log has only `pin` and
  `onScroll` writes, no write by the grow effect, so no earlier lines were read after the mount: the window was 30 items
  from the first frame.
- Round 3's step 3 log line `[chat-read] … ends agent:1035`: the window held ~1,064 entries (35.5 turns of 30 entries,
  the 2,000-line tail plus turn 91), yet 30 items were drawn, so `win.exact` was true with `shown` 30.
- A replay in vitest of the scenario's fixture (90 turns × 28 tool calls) through the repo's own `projectTranscript`,
  `chatItems`, `earlierTurnStart`, `anchorOf`/`anchorIndex` and `keyOffsetAfter`, with the window rules and the effect's
  deps (`Object.is`, as React compares them) copied from `chatconversation.tsx` at HEAD: after 6 presses the kept
  anchor is turn 76, and the remount over the 2,000-line tail draws `{ items: 30, questions: 15 }`; appending turn 91
  keeps 30 items and moves the anchor to turn 77. With the dep keyed by `keyIndex − keyOffset` the anchor is turn 26
  and the remount draws 130 / 65; the append still drops turn 26 until the window tells an append by `keyOffset`.
  (The replay was a scratch file; Task 1's test is the committed form of it, against the extracted code.)

### Not a regression of the fold

- The same code is at `91a2234` (the commit before run 0b3a8217): the effect and its deps, the turn-bounded Show
  earlier read and the head check. Both came in on 2026-12-09 (`2d85d78fc`, `328af4a47`).
- The scenario's own commit (`2029f7dd9`, 2026-12-09) says step 2 failed when it was written: "the drawn turns are not
  drawn back in the harness". Round 3 was its first run in a Final (round 1 failed in arrange).
- No live run on `91a2234`: an agent an Arc run started runs no CDP. The code and the scenario's commit are the proof.
- The goal's two leads, checked: there is no window sized by height (the window counts items; a folded turn is one
  item as before), and `foldsDrawn` (`chatfold.ts`) reads the items already chosen for drawing, so it cannot change how
  many are drawn.

## Decisions

1. **An entry is named by its index less `keyOffset` wherever the window code compares names across loads.** One helper,
   `entryKey(key, keyOffset)`. Why: it is the convention the window, the kept place and the fold store already share; a
   uuid anchor is not on every record (Codex, Pi, older Claude), and an object compare breaks on every re-projection.
2. **The drawn-from effect runs on `entryKey` of the first drawn item.** Its body is unchanged (it still keeps
   `anchorOf(entries, keyIndex(drawnFirst))`). Why: the dep must change whenever the first drawn entry does, which
   `entryKey` does across loads and the raw key does not.
3. **A prepend is told from an append by `keyOffset`, not by the first entry's object.** The window state keeps
   `offset` (the `keyOffset` it was fitted to) in place of `head`; an ask outlasts appends while `keyOffset` is the same.
   Why: `keyOffset` moves exactly when entries are put in front (`keyOffsetAfter`) and never on an append; an entry
   object is new on every read. For the two callers that pass no `keyOffset` (an ended transcript, a subagent's
   interior; both live streams with no earlier loads) every change now reads as an append, which is what they are; a
   trim in front of such a stream (it keeps 4,000 lines) adds no items, so the count drawn stays as it was.
4. **The scroll kept across Show earlier compares `entryKey` of the first visible item that is not a side chat's link**,
   in `heightBeforeGrow.first` and in the layout effect's dep. Why: the same defect as 2, in the same few lines; left,
   it would keep two ways of naming an entry in the window code, one of them wrong.
5. **The window rules move to a pure module, `chatwindow.ts`, with a test beside it.** `keyIndex` and `itemHolding` move
   with them; `chatconversation.tsx` keeps the state hook and the effects and calls the module. Why: AGENTS.md's
   "testable logic is extracted"; the bug lived in rules no test could reach while they were inline.
6. **The scenario gains steps, no step changes.** Steps 2 and 3 are right as written (they ask for what the spec of
   `drawnFrom` promised and the code's comment says). New steps show the two other behaviours this fix changes, each
   failing on HEAD's logic: Show earlier pressed at the top with the whole loaded window drawn keeps the turn that headed
   the view in place (decision 4), and a turn that ends while the agent is drawn far up adds a turn and drops none
   (decision 3).
7. **Path: architectural, fast track, two tasks side by side.** The goal names a Final, the Final exists only in the
   engine's DAG, and an agent an Arc run started runs no CDP; the code task and the scenario task share no file.
8. **The Final leaves out `chat-unread-unfocused`.** Its step C fails for chunk 3's cause, whose fix (run e690b339) is
   done but not landed; this change touches neither its rule nor the catching up it fixes. It runs in the done line's
   last Final on main.

## Rounds 2 and 3 (what the Finals showed)

Round 1's Final passed 131 of 135 steps; round 2's 135 of 135; round 3's 136 of 136 (`final-shots/682da901-…/1..3`).

9. **The unread rule names its turn by entry** (round 2). In round 1, back on the agent with one turn unread, the earlier
   turns came back (132 items from Question 26) and the jump put the rule at the top, but the reach then read earlier
   lines in front and the rule's raw key named no item (`rule: null`). The rule holds `entry: number | null`, and
   `itemAtEntry` finds its item.
10. **No row arrives in a render where `keyOffset` moved** (round 2, `chatarrival.ts` `drawnStill`). In round 1 the
    second press of step 4 moved Question 16 by 3,950 px. `tailArrivals` compared raw keys, and a press from a window
    that starts on a prompt loads whole turns (300 entries, 30 a turn), which realign every raw key: the last 10 turns'
    rows read as arrivals and opened from 0 or their last 320 px, so the page was ~4,000 px short when the hold measured
    it (a vitest replay of the fixture: 0 arrivals on press 1, 20 on press 2). This was the old out-of-scope note.
11. **chat-judge-reply's band reads wait for the band**, up to 5 s after the 600 ms nap; the assertions are unchanged. In
    round 1 the band was read during frames 1.2–1.6 s apart (`[stall]` lines), and the shot just after showed the
    expected band.
12. **agent-chat step 15's arrange seeds t-1 done** on its stand-in run, re-seeding until it holds, instead of waiting
    for the engine's 30 s tick to move it (round 1: "the engine left t-1 running after 240000ms"); the step asserts what
    it did.
13. **Opened stretches and the quote jump are named by `stableKey`** (the index less `keyOffset`, kind and suffix kept),
    `keyIndex` reads `you:N.ran<k>` as N, and an item with no index (`you:btw:…`, `you:lost:…`) is passed over wherever
    an entry is named (`startsAtEntry`) (round 3). A stretch the reader opened closed across a load of whole turns, and
    the same stretch ten turns up opened; chat-switch-back step 6 shows it fixed.

## Out of scope (noted, not fixed)

- Rows are still keyed by the raw entry index. After a load of whole turns React keeps a row's element for another
  entry, so a stretch open below the turn heading the view opens anew in another element, and the hold (which measures
  `scrollHeight`) can fall short by about its height: step 6's shot shows the view on turns 3–4 after the press, with
  turn 6 heading it before. No step asserts that press's hold. Keying rows by `stableKey`, or holding by the head row's
  offset, would fix it. Done since, both of them, and step 6 asserts the hold:
  `2026-12-17-chat-show-earlier-hold-design.md`.
- A kept place over a "Ran while asleep" row (`you:N.ran<k>`) comes back on the message's bubble below it: a place
  names an entry and an offset, and those rows share their message's entry.
