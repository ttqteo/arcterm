# Three scenario steps that failed the done-line check on main

Initiative `effort:9e12d56c` chunk 15. On main at `439765a87`, 357 of 360 steps passed; `chat-switch-back` 3,
`rail-transcript-tab` 9 and `agent-chat` 42 failed. This spec gives each cause with its proof, and what changes. The app is
right in all three. No app code changes, and no check is removed or loosened.

## How it was measured

A run's agent may not drive the app, so the real components (`ChatPane` with its composer and visuals, `CompactTranscript`)
were mounted on a throwaway page over a faked backend, in headless Edge and Chrome driven over CDP. The page is deleted.
Numbers marked "Final" come from the `shots.json` and `waveapp.log` of the two done-line runs and of the earlier Finals in
`dev.arc.app/data/final-shots`.

## 1. chat-switch-back 3: the new turn is shorter than the pane

`71e62fd64` removed the footer, a 28 px bar (`h-7`). The run that passed last (fd9b320d) did not have that commit.

| | pane | content under the rule's top | rule's top |
|---|---|---|---|
| Final fd9b320d, before the footer went | 748 | 683 | 65 |
| Final on main, both runs | 775 | 683 | 92 |

The view is at its end in every one of them, so the rule's top is the pane less what is under it: 27 px more pane put it
27 px lower. Chat scrolled as far as there was content. On the test page:

| new turn | pane | rule's top (band ends at 44) |
|---|---|---|
| 12 lines | 748 / 775 | 98 / 125 |
| 40 lines | 748 / 775 / 1,300 | 60 / 60 / 60 |

**Decision 1.** The turn that ends while the agent is away (Question 101) gets 40 lines. Every other turn keeps its 12. The
step's checks and its 40 px bound stay as they are.

What else counts on that turn's height: nothing. A reply is one transcript line however long it is, so the windows, read in
lines, hold the same turns. Step 4 reads at the top, step 5 counts turns, steps 6 and 7 read at the top. Question 102 (step
5) stays at 12 lines. `chat-unread-turns` and `chat-unread-unfocused` do not share this: their rules stand at 60 to 75 px
with the view short of its end.

**Decision 2.** `seen` also returns the pane's height (`clientHeight`), as detail only: it had to be worked out here.

## 2. rail-transcript-tab 9: the step reads the band on its way out

A jump swaps the pinned band: the old prompt's leaves on `springPop` while the new one's arrives, each its own row
(`PinnedPromptBar`). With frames drawn steadily, over 24 jumps:

- two bands are drawn until 415 to 432 ms after the jump (median 425), then one, every time;
- after 60 quick jumps that cut exits short, one band is left;
- 300 ms after the jump the leaving band is at opacity 0. It keeps the props of its last render, so it stands at 28 px when
  the jump came within about 8 ms of the padding, and at 0 px when the new padding had been drawn first.

Those are the two readings of the done-line runs (28, then 0, with two nodes). The step took the first band in the document
300 ms after its first poll that found a band at the top. In the four older Finals that poll missed once, which costs
another 250 ms: their shots are 0.60 to 0.67 s after the one before, against 0.42 and 0.45 s now. By then the old band had
gone, so they read one node.

No scroller in the app changes its top padding as the reader jumps; the step sets it. Nothing to fix in the app.

**Decision 3.** The step waits for the band that stays: one band drawn, standing for the last prompt above the view (its
counter's first number equals the probe's `above`). Then it reads as before. One band drawn is also a condition of the pass,
so a band that never leaves now fails the step; before, it could pass. On the test page the new reading passed 40 of 40, the
old one 39 of 40, and with a copy of a band left in the scroller the new wait answers no.

## 3. agent-chat 42: the first click never reached the visual

Neither reading in the goal holds: the bubble was not held back, and the page was not busy.

- **Final:** in all 12 runs that passed, `[chat-send] enter-unechoed` follows the first click by 142 to 385 ms. In the failing
  run nothing follows it for 3.4 s, and the line comes 146 ms after the **second** click. The first click sent nothing; the
  second one was the first send, so it was right to send. The page's 1.5 s `Stat` poll kept its time throughout.
- The same run lost a second click, in step 85, which clicks again: `tries: [{clicked: true, box: "", frameFocused: true}]`.
  No other run on disk has one.

**Cause.** A visual is a page of another origin, in another process, and Chromium routes a press by the last frame it drew.
`acClickFrame` scrolls the visual to the middle, reads its box from layout until two reads 80 ms apart agree, and presses.
When no frame is drawn in between, the press is routed by the picture from before the scroll and goes to the outer page. The
visual gets the release but not the press, so there is no click. On the test page, with step 42's sequence:

| | clicks | lost | frames drawn between the scroll and the press |
|---|---|---|---|
| as the helper is | 48 | 6 | 0 or 1 in each lost one (the last 115 to 460 ms before); 6 or 7 in the 4 others logged |
| two drawn frames awaited before the press | 60 | 0 | at least the 2 awaited; 3 to 8 in the 4 logged |

In each lost one the outer page took the press, and no long task ran. It leaves what step 85 recorded: the active element
reads as the frame, and the window reports focus at the click (the extra `agentedits` read 7 ms after it in the log).

A person clicks what they see, which is the drawn frame, so this cannot happen to them.

**Decision 4.** `acClickFrame` waits for drawn frames between the settled box and the press: 3 (two were enough in 60 of 60,
one more for a real window), at most 5 s, then presses anyway. Its answer says whether they came (`drawn`). Steps 41, 42, 44
and 85 click through it; the retries of 44 and 85 stay.

**Decision 5.** Step 42 keeps every check. Its detail gains `bubble42` (whether the pending bubble showed within the 3 s wait)
and `why`, which tells a stall from a wrong result:

- no bubble and `drawn` false: the page drew nothing, the click may not have landed;
- no bubble and `drawn` true: the click landed and nothing was sent;
- the second click 1.5 s or more after the first: past the app's gap (`PROMPT_GAP_MS`), where sending is right, so the pair
  did not test the rule.

Considered and left out: clicking the pair again after a stall. The cause is fixed, and a retry could hide a send that
really is slow.

## Not covered

- The timings come from headless browsers, not WebView2. The Final is the first live run of all three changes.
- The failing run's log has one more `agentedits` read, 140 ms before the second click, whose trigger was not found. It only
  rereads the rail.
