# Chat's new-turns rule after a surface switch, and launcher-resume's prompt read

**Effort:** effort:9e12d56c-2528-489a-ae4c-80e8cb95261d
**Spec:** `docs/superpowers/specs/2026-12-16-chat-unread-away-turns-design.md`
**Verify:** `node scripts/verify.mjs ./skills/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs chat-unread-unfocused launcher-resume chat-calm-work chat-unread-turns study-chat`

### Task 1: A Chat back on the Agent surface catches up before its new-turns rule is fixed
**Depends on:** none
**Model:** sonnet
**Chunk:** chat-unread-unfocused C: count 2 but the rule covers 1 turn (your question, then a background wake)
**Files:** `frontend/app/view/agents/railtranscript.tsx`, `frontend/app/view/agents/chatpane.tsx`, `frontend/app/view/agents/unreadturns.test.ts`, `CHANGELOG.md`

Goal: back on the Agent surface after turns ended there, Chat opens at the first of them under a rule that counts them
all. The spec's decisions 1–6 govern this task, and its "Cause, in the code" section says why.

Interface: `useTranscriptWindow(path: string, runtime: string | undefined, live = true)`. The `catchingUp` field it
returns keeps its name and meaning, now also true while the window is behind after `live` turned true.

Acceptance:
- The window is behind from the render in which `live` turns true: render-time state, not an effect, so
  `ChatConversation` sees `catchingUp` in that same render.
- It stays behind until a read (an append or a tail) that started after the return has landed or failed. A read in
  flight from before the return does not clear it.
- On the return the hook resets the append throttle and asks for a read itself, through the throttled path, so the
  read starts at once and never runs beside another.
- A window with an empty path is never behind.
- Leaving (`live` false) clears it.
- `chatpane.tsx` passes its existing `streaming` value as `live` to the own window only: declare it once, before
  `useTranscriptWindow`, and use it in both places.
  - The fork window keeps the default.
  - `RailTranscript` keeps the default.
  - The streaming effect is unchanged.
- The rule's own code stays as it is: `unreadturns.ts`, `chatunread.ts`, and the rule and jump blocks in
  `chatconversation.tsx`.
- The scenario `scripts/cdp/scenarios-chat-unread-unfocused.mjs` is unchanged.
- New vitest in `unreadturns.test.ts`: with your question, its reply, a task notification and its reply after it:
  - `sinceYourLast(items, chatTurns(items))` is both turns;
  - `unreadTurns(…, 2)` starts at your question.
  
  Run: `npx vitest run frontend/app/view/agents/unreadturns.test.ts`.
- `CHANGELOG.md`: one line under `### Fixed` in `## Unreleased`, written for the user (spec decision 6).
- Scenario steps:
  - `chat-unread-unfocused` "C. turns that end off screen" passes: rule 2, not at the end, the rule just under the
    pinned band; its shot shows the rule over "Question 10".
  - A and B still pass.
  - `chat-unread-turns`, `study-chat` step 12 "remount", and `chat-calm-work` "open survives a surface switch" still
    pass.

### Task 2: launcher-resume reads your bubble's words without the row's time stamp
**Depends on:** none
**Model:** sonnet
**Chunk:** launcher-resume scenario compares [data-chat-you] whole; the '1 hour ago' stamp likely breaks it
**Files:** `scripts/cdp/scenarios.mjs`

Goal: step 6b of `launcher-resume` checks the asleep cell's prompt bubble against the session's prompt, without the
"just now" / "N minutes ago" label of the bubble's copy row. Spec decision 7 governs this task.

Acceptance:
- Change only the two reads of `[data-sleeping-transcript="…"] [data-chat-you]` in `launcherResume.assert`:
  - the `bubbleUp` wait (~29614);
  - `cell.bubble` (~29629).
- Both go through the file's existing `acWords` / `AC_WORDS_OF` helper (~47498), which cuts `[data-chat-copy]` from a
  clone.
- Both still compare exactly with `LAUNCHER_RESUME_TASK`.
- No other step's check changes.
- Do not run prettier on the file. Keep its formatting.
- Scenario step: `launcher-resume` "6b. Open asleep …" passes with `cell.bubble === "verify resume session"`.
  - If another `launcher-resume` step fails in the Final, the lead reads it; this task does not touch it.
