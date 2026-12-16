# Chat's new-turns rule after a surface switch, and launcher-resume's prompt read (initiative 9e12d56c, chunks 3 and 8)

This is a bug pass on run 0b3a8217 (Calmer work lines in Chat). Its spec is
`docs/superpowers/specs/2026-12-16-chat-calm-work-design.md`. This pass changes nothing in that design: not the fold,
its look, its motion or its rules.

**Path: architectural, fast track (2 tasks).** The lead of this run was started by an Arc run (`ARC_RUN_AGENT`), so it
runs no CDP. Both chunks need a live check:
- chunk 3: `chat-unread-unfocused` step C;
- chunk 8: `launcher-resume` step 6b.

Only the engine's Final can run those checks, and a bounded run has no Final. The two tasks share no file, so they run
side by side.

## Chunk 3: `chat-unread-unfocused` C reads count 2, rule 1

### What the Final saw

Run 0b3a8217's Final, round 3 (`final-shots/26defed2-…/3`):
- The step read `{"count":2,"items":22,"rule":1,"ruleTop":61,"below":3527,"atEnd":false,"away":{"count":2,"items":18,…}}`.
- The waveapp.log line was `[chat-unread] opens at 1 of 2 unread turns (seq 5, …unfocused.jsonl)`.
- `cdp-shots/chat-unread-unfocused-c.png` shows the rule "1 new turn" over **Question 9: walk me through part 9.**
  The pinned band reads "8/10", so 10 questions of yours were drawn by the time of the shot.

Question 9 is a turn of step B. It was read before the agent left the screen, since B leaves the agent's Chat at the
end and `leftAtEnd` reads its turns. The two turns that ended while it was away are Question 10 and the wake that
follows it (turn 11).

Round 1 ran the base's version of the step, where both away turns are questions:
- It read `rule: 1`, `below: 3528`.
- Its shot shows the same rule over the same Question 9, with the band at "8/11".

So t-8's change to the step (round 2) did not cause the failure, and did not fix it: both rounds fixed the rule over
the same old turn.

### Cause, in the code

1. The Agent surface stays mounted while another surface shows. Its Chat stops reading the transcript then:
   `chatpane.tsx` sets `streaming = surface === "agent"`, and the effect that starts the stream and calls
   `requestAppend` runs only while it is true.
2. Back on the Agent surface, `useAgentOnScreen` (`unreadagentsstore.ts:277`) makes the agent shown in the same
   render, since it reads the same `surfaceAtom`. `ChatPaneBody` then takes the on-screen snapshot (`onScreen`, the
   count 2, a new `seq`) during that render, so `unreadOpen` is set at once.
3. `ChatConversation` fixes the rule during render (`chatconversation.tsx` ~1975), as soon as three things hold:
   `items.length > 0`, `!catchingUp` and `!unreadShort`.
   - `catchingUp` comes from `useTranscriptWindow` (`railtranscript.tsx`): `path !== "" && caughtUp !== path`. It is
     true only after a path change or a remount, when a kept window is read again. The Chat here stayed mounted with
     the same path, so it is false.
   - The read that brings the two away turns is still to come: the streaming effect asks for it after this render.
4. So the rule is fixed on the window as it was when the agent left, which ends at turn 9:
   - `sinceYourLast` bounds it to the turn of Question 9;
   - `unreadTurns([t9], 2)` is one turn, so `n = 1` and the key is Question 9's.
   - `unreadShort` cannot hold it back: the whole file is loaded (`onLoadEarlier` is null), and loading earlier lines
     cannot bring turns that come after.

The race is deterministic: the append is an RPC, so it never lands inside the render that shows the agent.

### The step is right; the code is wrong

- With the window caught up, the items hold Question 10, its reply, the task notification (a `marker` of kind
  `notification`) and its reply.
- `chatTurns` makes them two turns. The wake follows a question, so it is not merged: `woke && lastWoke` is false.
- `sinceYourLast` keeps both, from Question 10 on.
- `unreadTurns(…, 2)` is both, so the rule reads 2 over Question 10, which is what the step expects.

A vitest in `unreadturns.test.ts` pins this on the pure turn logic (Task 1).

The step is not changed. The base's version of the step (two questions) was wrong too:
- `sinceYourLast` (6896af820, 2026-12-02) came the day after the step (b770a7a47, 2026-12-01).
- Under it, a second question of yours leaves only the last turn under the rule. That is why t-8 made the second
  away turn a wake, and that reading holds.

### On 91a2234 (main before run 0b3a8217)

It fails there too.
- `git diff 91a2234 HEAD` shows nothing changed on this path:
  - `railtranscript.tsx`, `unreadturns.ts`, `unreadagentsstore.ts` and `chatunread.ts`'s turn hook are untouched;
  - `chatpane.tsx` changed only a class name and a `key`;
  - the rule block in `chatconversation.tsx` is unchanged.
- Its step also expected 2 from two questions, which `sinceYourLast` makes 1 even with a caught-up window.

So on the base the step fails twice over, and round 1's shot shows it fail the same way on the base's step.

### Decisions

1. **A window whose reader comes back is catching up until a read started since then lands.**
   - `useTranscriptWindow(path, runtime, live = true)` gains `live`: whether its reader reads the agent now.
   - The render in which `live` turns true marks the window behind. This uses React's "adjust state when a prop
     changes" pattern, so `ChatConversation` sees `catchingUp` in that very render, before the rule can be fixed.
   - It stays behind until a read (an append or a tail) that started after the return has landed, or failed. A read
     already in flight from before does not count.
   - `catchingUp` is `path !== "" && (caughtUp !== path || behind)`.
   - *Why:* the rule already waits on `catchingUp` for a kept window shown again. This is the same situation, a window
     shown again behind on what the agent wrote, except that the Chat stayed mounted. Fixing the signal keeps the
     rule's own code as it is (`unreadturns.ts`, `chatunread.ts`, the rule block), which matters while run 531db0e1
     (chunk 1) edits `chatunread.ts`.
2. **The hook reads at once on the return.**
   - On the return it resets the append throttle and asks for a read (`latest.current()`, the throttled
     `requestAppend`, which serializes with a read in flight). The window is therefore never behind for want of a
     read, nor for up to `APPEND_INTERVAL_MS` (3 s).
   - The streaming effect in `chatpane.tsx` stays as it is. Its own `requestAppend` in the same commit finds the read
     in flight and is absorbed by the throttle, as a stamp that arrives mid-read is today (one follow-up append).
   - A window with no path is never behind.
3. **Only Chat's own window passes `live`**, the same `streaming` value that gates its stream (one source).
   - The fork window keeps the default: it shows a source transcript that the stream does not follow, and no read
     would ever catch it up.
   - `RailTranscript` keeps the default: it unmounts when hidden, and reads afresh on mount.
4. **Rows that land on the return draw at once**, not on the spring: `ChatConversation`'s `still` holds while catching
   up. *Why:* the calm-work spec's decision 10 says "Catching up and reduced motion draw at once". The reader did not
   watch those rows arrive.
5. **No change to the turn logic or to the step.** `unreadturns.ts`, `chatunread.ts` and the scenario stay as they are.
   A vitest pins the expectation the step reads (decision above).
6. **CHANGELOG:** one `Fixed` line. Coming back to the Agent surface after turns ended there, Chat now opens at the
   first of them under the rule; it used to open at a turn already read, and count one turn too few.

## Chunk 8: `launcher-resume` compares `[data-chat-you]` whole

### Cause

- Since 09185f60a (2026-12-15) your bubble holds `BubbleCopy` (`chatconversation.tsx` ~913).
- `BubbleCopy` is always rendered: it is `opacity-0` until hover, never unmounted. When the message has a time it
  starts with `SentAgo`.
- The fixture's record has a `timestamp` (now), so the label reads "just now" from the first frame, then "N minutes
  ago".
- So `[data-chat-you]`'s `textContent` is never the bare task text:
  - The wait at `scenarios.mjs` ~29614 runs out its 30 s.
  - Step 6b's `cell.bubble === LAUNCHER_RESUME_TASK` fails every time, not only once time has passed.

No Final has named `launcher-resume` since run 2c5d7a8b (2026-11-17), before the stamp, so no run has seen this fail.
The lead cannot run it (no CDP). The Final is its first run.

### Decision

7. **Read the bubble's words with the row cut out.**
   - The wait and `cell.bubble` read `[data-chat-you]` through `acWords` (`AC_WORDS_OF`, `scenarios.mjs` ~47498). It
     removes `[data-chat-copy]` from a clone, so the page's own element is not touched.
   - The compare to `LAUNCHER_RESUME_TASK` stays exact.
   - The stamp stays in the product.
   - *Why the step is wrong:* it compares the copy row's label along with the prompt, and the step means the prompt.
     `agent-chat` reads its bubbles the same way since run 0b3a8217.

## Final

`node scripts/cdp/final-verify.mjs chat-unread-unfocused launcher-resume chat-calm-work chat-unread-turns study-chat`
(5 of the 8 allowed):
- `chat-unread-unfocused`: the failing step C, and A and B, which also go away and back.
- `launcher-resume`: chunk 8, named by the goal.
- `chat-calm-work`: named by the goal. Its "open survives a surface switch" and step 8 go through the changed return.
- `chat-unread-turns`: its `openWith` leaves the Agent surface, sets the count and comes back. That is the same rule on
  the same return, with nothing written meanwhile: the rule must still be fixed once the read lands.
- `study-chat`: its step 12 switches surface and back on a mounted Chat.

`agent-chat` and the other Chat scenarios leave the surface only in teardown.

`chat-calm-work` step 8 ("place kept over folded rows") is chunk 1's bug. Run 531db0e1 is fixing it and was still
executing when this plan was written. If that run has not landed, the step fails here for that reason alone, and the
lead records it rather than changing it.

## Not in this pass

- `chat-switch-back` 2–3 (chunk 2), `chat-pair-worker` 3 (chunk 4), the fold rows (chunks 5–6) and the rect readers
  (chunk 7) belong to other runs.
- Run 0b3a8217's t-8 named two items this pass also leaves alone:
  - the 22 `GetObject` calls with no retry;
  - `wokeLast` having no CDP step.
