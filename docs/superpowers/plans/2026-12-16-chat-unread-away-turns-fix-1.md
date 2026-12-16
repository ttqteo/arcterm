# Chat's new-turns rule after a surface switch: fix round 1

**Effort:** effort:9e12d56c-2528-489a-ae4c-80e8cb95261d
**Spec:** `docs/superpowers/specs/2026-12-16-chat-unread-away-turns-design.md`
**Verify:** `node scripts/verify.mjs ./skills/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs chat-unread-unfocused launcher-resume chat-calm-work chat-unread-turns study-chat`

Round 1's Final passed 54 of 55 steps. The goal's two items pass: `chat-unread-unfocused` C (rule 2, 15 px under the
band, `opens at 2 of 2 unread turns`) and `launcher-resume` 6b (`bubble: "verify resume session"`).

The one failure is `chat-calm-work` step 8, "place kept over folded rows": before `agent:11` at −8 px, after `agent:34`
at +10 px. It is the initiative's chunk 1, not this run's change:
- The Final's log reads `[chat-unread] opens at 1 of 1 unread turns (seq 5, …chat-calm-work.jsonl)` at the step's
  return: the unread jump moves the view off the kept place. `returnsToKeptPlace` (`unreadturns.ts`) names a turn only
  by its record's uuid, and the fixture's records carry none, so Chat jumps instead of going back to the place (run
  531db0e1's spec, `2026-12-16-chat-place-over-folds-design.md`, "What failed and why").
- The base fails the same way: run 0b3a8217's round 3 read `agent:11` at −8 → `agent:34` at +16, on code without this
  run's change. This run did not touch the jump block, `returnsToKeptPlace` or the place code.
- Run 531db0e1 owns that fix. Its Final passed every step, step 8 (`agent:11` at −8 before and after) and its new 8b
  included; its land was still pending. The goal keeps this run off chunk 1, so the lead merged that run's own tip
  (beab5113b, the commit its Final checked plus its wrap-up doc) into this run before this round: 87d555b75, no
  conflicts, its vitests and `task check:ts` pass. A merge, not a copy, so both lands share the commits. This round's
  Final runs step 8 again on it. No step changes.

### Task 1: A hand-check line for rows that land on the return to the Agent surface
**Depends on:** none
**Model:** sonnet
**Files:** `docs/hand-checks.md`

Goal: the motion of spec decision 4 (rows that land on the return draw at once, not on the spring) has no scenario
step, and an agent an Arc run started adds a `- [ ]` line for each motion it could not watch (AGENTS.md "Verifying
UI"). The plan's reviewer named this gap.

Acceptance:
- One new line at the top of the `## 2026-12-16` section of `docs/hand-checks.md`, in the file's form: `- [ ] (arcterm)`
  then a bold title, the code in parentheses (`railtranscript.tsx` `useTranscriptWindow`'s `live`, `chatpane.tsx`
  `streaming`; commit 228f8e890), then what to do and what to see:
  - with an agent's Chat open on the Agent surface, go to another surface (Cockpit) while the agent ends one or two
    turns, then come back;
  - the rows written while away appear at once, with no spring or slide-in;
  - Chat opens under the "N new turns" rule over the first of those turns, and the view does not move again after.
- Wrap at 120 columns like its neighbours. No other line of the file changes.
- No CHANGELOG line (a doc only).
