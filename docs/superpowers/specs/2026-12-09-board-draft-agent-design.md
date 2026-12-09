# Board +: a draft chat window before the agent starts

Date: 2026-12-09
Status: design, from brainstorm `.superpowers/brainstorm/board-draft-agent/`

## Intent

Today the + at the end of a board's bubble stack starts a Claude agent at once: `NewBubbleButton`
(`frontend/app/view/agents/chatbubbleview.tsx`) calls `newBubbleAgent` (`chatbubblestore.ts`), which finds the board's
project folder (`newAgentFolder`), runs `launchAgent({ runtime: "claude", task: "" })` with the flags New agent
remembers (`naFlagsAtom`), holds the board on the stage, waits for the tab on the roster and `attachToBoard`s it. The
surface then opens its window (`chatbubble.ts windowToOpen`) on "Starting Claude Code…".

The person wants the + to open the input first and start nothing: the agent launches only when they send the first
message.

## Background

- A bubble's chat window is the agent's own cell, restyled in place (`agentsurface.tsx`, `chatbubble.ts cellLook`):
  hidden as a bubble, absolutely placed as a window, or a column in split mode. Before an agent exists there is no cell,
  so the draft needs a frame of its own placed where the window stands.
- The New agent dialog already has a Model/Effort picker that applies to one launch only and never changes a default:
  `LauncherModelPicker` (`launchermodelpicker.tsx`) with `launchermodel.ts` (`applyLaunchModel`, `applyLaunchEffort`,
  `LaunchModel`, `LaunchEffort`), applied in `launchermodal.tsx` (`withModel`).

## Decisions

### What + opens

Pressing + opens a draft chat window over the board, at the place and size of a bubble's window (or as the split
column when split mode is on). Its body is an empty state reading "New agent in <project>", and it has a composer with
Model/Effort. No Claude process runs while it is a draft.

The composer is a light box of its own that looks like Chat's composer (the same frame, font size, placeholder and send
button), not `ChatComposer` itself, which is built around a live agent. It takes text and pasted images, with
`LauncherModelPicker` on the row under it. It has no slash menu, `@` files or history. When the agent is up, the
agent's real composer takes its place in the same spot. `chatfooter.tsx` is not touched.

### Model/Effort in the draft

The draft opens on New agent's defaults (`naFlagsAtom` flags; Model/Effort at "default"). A Model/Effort pick in the
draft applies to this one launch only and is never written to the shared defaults (the launcher's "this launch only"
behaviour, reused).

### Sending

Enter in the draft's composer launches Claude in the board's project, as `newBubbleAgent` does today, with the message
as `task` and the picked Model/Effort applied to the startup command; the board's draft is cleared. The draft window
stays where it is and shows the sent message as pending until the agent is on the roster and becomes the board's bubble;
then the agent's window opens in that same place (no fold and reopen). A launch failure shows the toast it shows today
and puts the text back in the draft. A board with no project folder shows today's "No folder for the project" toast on
send and keeps the draft.

### Folding without sending

Fold (−) keeps the typed text, per board. While a board has a draft, its + wears a dot that says so, and pressing it
opens the draft with the old text. Folding a draft whose text was cleared leaves no draft.

### Left to the builder

- The draft window's bar: a "draft" state dot, the name "New agent", the board's project; Split and Fold, no Dock (there
  is no agent to dock).
- The draft lives in a jotai atom keyed by board key (`boardKey(board)`), in memory only: it does not survive an app
  restart.
- One window at a time: opening the draft folds an open bubble window, and opening a bubble's window folds the draft.
  The board leaving the stage folds the draft (its text is kept).
- Images attached in the draft go with the task if `launchAgent` can carry them; otherwise they are sent as soon as the
  agent is up.
- Ctrl+N and the New agent dialog stay as they are.
- `CHANGELOG.md`: one `Changed` line. The CDP scenario for `[data-bubble-new]` (`scripts/cdp/scenarios-boards-chat.mjs`)
  is updated: + opens a draft and launches nothing; sending launches and the window becomes the agent's.
- Pure logic (draft per board, which window is open) goes in a `.ts` beside a `.test.ts`, as the frontend convention
  asks; `chatbubblestore.test.ts` covers `newBubbleAgent` taking a task and Model/Effort.
