# New agent, the task as a card: round 3 fixes

**Spec:** `docs/superpowers/specs/2026-12-17-new-agent-task-card-design.md`
**Verify:** `node scripts/verify.mjs ./pkg/runroute/... ./pkg/wshrpc/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs launcher launcher-empty launcher-resume launcher-session-peek tools-launcher run-start-choice run-start-choice-live parked-launch route-picker-flat draft-model-menu`
**Prototype:** D:\work\arcterm\.superpowers\design\new-agent-look\project

**Goal:** the final stage passes. In round 2 the dialog was drawn live for the first time: 133 of 137 steps passed. Four failed, and the
shots show one thing that is not as the boards draw it.

**Causes**

1. `launcher-session-peek` step 2: a real defect. The messages pane scrolls to the newest message once, when the read lands. When the pane
   then gets shorter (the status line or the Command strip opens in the card, the text grows), it keeps its `scrollTop`, so the end of the
   newest message goes under the card. In the failed run the "CPU busy · will be held" line was still opening: 3px were cut.
2. `launcher-session-peek` steps 6 and 7: stale steps. They want the line "No messages in the last 8 MB…" and a capped note. No code
   has drawn them since the pane learned to read older pages: a pane its messages do not fill reads on by itself until they do, or to the
   session's start. The app is right.
3. `parked-launch` step 3a: a stale step. It wants the held row under the project's agent. The tree keeps a hand-set order
   (`treeorder.ts`), and a new item goes to the front of it; `treeorder.test.ts` says so for a held launch. So the held row heads its
   folder. The call, made by the lead: keep the app as it is, since every other new item lands there too, and correct the step.
4. Not a failed step: in the resume step the agent chips stay under the card. Boards `Resume`, `ResumeReading` and `ResumeError` draw
   none, since the title row names the agent.

The 10 scenarios are the first plan's, two over the usual 8, for the reason its decision 6 gives. Workers run no CDP (AGENTS.md): the
final stage is the only live pass.

### Task 1: The resume step keeps the newest message in view and drops the agent chips
**Depends on:** none
**Files:** `frontend/app/view/agents/launcherpeekpanel.tsx`, `frontend/app/view/agents/launchermodal.tsx`, `frontend/app/view/agents/launcherroutes.tsx`, `scripts/cdp/scenarios.mjs`

1. `launcherpeekpanel.tsx`: a pane that stands at the newest message stays there when its own height changes.
   - Keep in a ref whether the scroller is at its end: true when the effect that scrolls to the newest runs, and read again on every
     scroll. Use `isNearBottom` (`agentsviewmodel.ts`); add no helper of your own.
   - A `ResizeObserver` on the scroller sets `scrollTop` to the end when the ref is true, and does nothing when it is false: a person who
     scrolled up keeps their place. Disconnect it on unmount.
   - The older pages keep the place they keep today (`keepFromBottom`).
2. `launchermodal.tsx` and `launcherroutes.tsx`: in the resume step (`stepOn`), for every agent, do not draw `AgentRow`. `RouteRow` then takes
   the top padding it has when no agent row is above it (`pt-2.5`). `Alt+1`–`9` still picks a row there, as today. The chips come back
   with Back. The comment in the title row that says the step hides the chips is true then.
3. `scenarios.mjs`, `launcher-session-peek`:
   - Pin the machine as not busy for the whole scenario (`window.__arcMachineBusy?.set(null)` once the page is up, `set(undefined)` in
     teardown), so the card's height does not depend on this machine's load.
   - Step 2 stays as it is, its 2px tolerance included.
   - New step 2b, after step 2, on A: open the Command strip (`[data-launcher-command-toggle]`), wait for the spring, and check that the
     pane is at least 20px shorter than in step 2 and still at its end (`peekAtBottom`). Fold the strip again and check it is at its end there
     too. Read `s` again after that: step 3 takes `heightA` from it.
   - Step 6, D (a prompt, then over 8 MB of tool results): hold the reads back with `installPeekDelay` as K-reading does, so the moment is
     long enough to read. Once the first read lands the pane says "Reading older messages…" (`data-peek-top`) with no message, and its state
     is `capped`. Then remove the delay and wait: it has read on by itself to the session's start, with D's prompt "verify peek D" as its
     only message and "Start of the session" above it.
   - Step 7, E: wait until `data-peek-top` reads "Start of the session", then check state `ready`, the first message "verify peek E", the last two
     `E-ask-last` and `E-ans-last`, and the note above the oldest (`noteAboveOldest`).
   - Delete `PEEK_CAPPED_TEXT`, and correct the comments and step names that speak of the capped line, the scenario's header included.
4. `scenarios.mjs`, `launcher-resume`: step 1c also checks that the agent chips are not drawn in the step (`launcherBoxExpr` gives `agents`), and 3a that
   they are back after Back. `R-codex` checks it too, for an agent with no messages.
5. Grep `scripts/cdp` for every read of an agent chip (`[data-launcher-agents]`, `[data-start-row="<agent>"]`, `launcherPickStart`) that runs while the
   resume step is open, in scenarios the Final does not run as well (`launcher-resume-older`, `launcher-images`,
   `session-search-launcher`). Correct one that needs a chip there. If one is in another file, name it under For later tasks and leave it.

Acceptance:
- `launcher-session-peek` steps 2, 2b, 6 and 7, and `launcher-resume` steps 1c, 3a and `R-codex` show it in the Final.
- Compare every text the new steps match with what the component draws, hidden children included, and every size with the box it is
  measured from. This is what failed the earlier reviews.
- `npx vitest run frontend/app/view/agents/launcherpeek.test.ts frontend/app/view/agents/launcher.test.ts` passes; `node --check scripts/cdp/scenarios.mjs` is clean.

### Task 2: parked-launch reads where the tree puts a held agent
**Depends on:** none
**Files:** `scripts/cdp/scenarios-parked-launch.mjs`

Step 3a wants the held row under the project's agent. The tree puts a new item at the front of its folder (`reconcileOrder` in
`treeorder.ts`). Do not change the app.

1. `readRows` also gives the row right below (`below`), read as `above` is.
2. Step 3a: the row above is the project's folder row, so its text starts with `PROJECT`, and the row below is the agent's ("parked fixture
   agent"). Everything else the step checks stays: dashed, the words in full, the hover's buttons.
3. Correct what says "under the project's agent": the step's name, the comments above it and in `readRows`, and the line in the file's header.
   The name says where the row is: at the head of its project's folder, over the agent that was there first.

In the failed run `above` read `fx-parked`, the folder's row. The shot shows the agent's row right under the held one.

Acceptance:
- `parked-launch` step 3a shows it in the Final.
- `node --check scripts/cdp/scenarios-parked-launch.mjs` is clean.
