# Save an approved design for later, without running it

Date: 2026-12-17
Brainstorm: `.superpowers/brainstorm/save-to-initiative/brainstorm.json`
Canvas: `.superpowers/design/save-to-initiative/` (boards `Handoff.dc.html`, `Around.dc.html`)

## Problem

A design or a plan is finished, and the person does not want to build it yet. Both cards that wait for them only lead to
building it:

- The brainstorm's Approve card (`ReviewActions`, `chatbrainstormcheck.tsx`; `ApproveBar`, `brainstormcheck.tsx`) has
  Keep talking and Approve. Approve sends `brainstorm: approved` and opens New run (`approveAndOpenRun`,
  `brainstormsend.ts`). Keep talking reopens the design.
- The plan Handoff card (`ChatHandoffCard`, `chathandoffcard.tsx`) has four fixed choices (`HANDOFF_CHOICES`,
  `chathandoff.ts`), each a way to build.

Today the person has to ask the agent in words to note it on an initiative, and nothing opens New run from there later.

## What is there to reuse

- Save for later in Chat writes later chunks (`savelater.ts`, `laterchunk.ts`), picks the initiative
  (`initiativepicker.tsx`) and shows a toast with Undo and Move to….
- `NewRunPrefill` (`newrun.ts`) already carries the goal, shape, prototype, spec path, brainstorm and chunks;
  `runPrefill` (`brainstormmodel.ts`) builds one from a brainstorm. A prefill always starts from a goal
  (`prefillToLaunch` returns `start: "goal"`); it cannot prefill a plan yet.
- A run started with `CommandCreateRunData.Chunks` takes those chunks once it has really started (`applyRunChunks`,
  `wshserver_runchunks.go`). It was written for proposed chunks.
- The sleep 15 seconds after an approved run (`wshserver_agentsleepafterrun.go`) arms on a run id.
- A chunk records the project's HEAD it was written at (`EffortChunk.BaseCommit`), and its panel shows the drift
  (`chunkDriftLine`, `chunkview.tsx`).

## Design

### The action: Save for later

The button is named **Save for later**, as the Later section and Chat's own Save for later are. It is a button of Arc's,
not an option of the agent's: Claude Code's `AskUserQuestion` takes at most four options and the handoff uses all four.

**On the Handoff card** (board `Handoff.dc.html`): under the four choices, a rule, the line "Not building it yet?" and one
row, Save for later, with a bookmark icon in place of a letter. Its detail names where the plan goes: "Keeps the plan in
<initiative>. Nothing starts until you open it there."

**On the Approve card**, in Chat and in the Brainstorm pane (board `Around.dc.html`): a secondary button between Keep
talking and Approve. It is off under the same conditions as Approve (`approveBlocker`) and shows the same reason. A kickoff
(Hand off) does not get it.

**Which initiative.** An agent linked to an initiative saves straight into it. One that is not linked gets the initiative
picker, which can also make a new initiative. The toast after the save has Undo and Move to…, as Save for later in Chat
has.

### What is saved

One chunk with the later mark, labelled with the design's or the plan's title. `EffortChunk` gains one optional field that
holds the approved design: the spec path, the plan path, the board, the run shape, the source brainstorm (its tab and
its `brainstorm.json`) and when it was saved. Each part is optional: a plan from the Handoff card may have no brainstorm. `EffortOp`'s `addChunk`
takes the field, so the chunk and its design land in one write. Renaming or moving the chunk, and editing its notes, leave
the field alone. `wsh effort show` and `wsh read` print it, so an agent can see it.

Only paths are kept, not the files' text. Saving commits nothing to git.

### After the save

Arc writes the chunk first and tells the agent second.

- **Approve card:** the agent gets one line, `brainstorm: saved <initiative>`, so it knows to stop. It writes nothing to
  `brainstorm.json`. The card folds into one row, "Saved for later · <initiative>", with Open.
- **Agent's call: the saved state is read from the chunk, not from `brainstorm.json`.** The row shows while an open later
  chunk holds a design from this brainstorm and `brainstorm.json` has not changed since that save (the rule
  `isDismissed` uses for its marker). The row names the initiative the chunk is on now, so Move to… needs no line to the
  agent.
- **Handoff card:** the agent's ask is answered in words that say the plan was saved to the initiative and is not to be
  built. The card folds into its ✓ row, with the same wording.
- The agent sleeps 15 seconds later, under the rules of the sleep after an approved run, and wakes when the person writes
  to it.
- The `arc:brainstorm` and `arc:handoff` skills (`skills/`) teach the agent both lines: write nothing, start nothing, stop.

**Undo** removes the chunk. On a brainstorm the Approve card is then open again, with no line to the agent (**Agent's
call**); a sleep still pending is cancelled, and an agent already asleep wakes when Approve or Keep talking writes to it. The Handoff's ask is already answered, so
there Undo only removes the chunk, and the person writes to the agent to choose again.

**Going back to a saved brainstorm (Agent's call).** When the person talks on and the agent changes the file, Approve and
Save for later come back once the design is ready again. A second Save for later updates the chunk this brainstorm already
has: it adds no second one. Approve hands that chunk to New run, so a design that is built does not stay in Later. The save
therefore needs an op that updates the design on an existing chunk, beside `addChunk`.

### Coming back to it

An open chunk that holds a design and has no live or queued run shows **New run**: beside Ask agent on its row in the
Brief's Later section, and as the main button on its chunk panel, whether the chunk is in Later or in the plan. Chunks
without a design are unchanged.

New run opens filled in:

- saved from a brainstorm: the goal, spec, board and run shape that Approve would have opened with;
- saved from the Handoff card: a start from the plan, with the plan's path.

Nothing runs until the person presses Start. When the run exists, the chunk drops its later mark, becomes the initiative's
work and has the run attached. Closing New run without starting leaves the chunk as it was.

- **Queued:** the chunk stays in Later until the queue starts the run, so nothing else picks it up meanwhile. Its New run is
  replaced by the queued state. An entry that is removed leaves the chunk in Later with New run back.
- **Cancelled:** the chunk stays in the plan, pending, as a cancelled run leaves its chunks today, and shows New run again.

When the source brainstorm's agent tab still exists, that agent hears the run's id as it does after Approve. When the tab
is gone the run starts all the same.

### When something is wrong

- The save fails: the card stays as it is, the agent hears nothing, and the error shows on the card.
- The spec or the plan file is gone: New run on the chunk is off and names the missing file.
- Only the board is gone: New run opens without it and says so in one line.
- The code has moved since the save: the chunk panel shows the drift as it does today. It does not block the run.

### Motion

No new motion. The cards fold into their row as an answered card does today, and the Later section's rows come and go with
its existing `RevealRows`.

## Out of scope

- An agent that checks the saved spec against today's code before the run.
- Reopening the brainstorm from the chunk.
- Saving from the terminal's own handoff question: there the person types it to the agent.

## Left to the builder

- The new field's name and shape, and how `wsh effort show` prints it.
- The exact words that answer the Handoff ask.
- How the picker and the toast of Chat's Save for later are shared.
- Tests: pure logic beside its `.ts`, the Go ops in `pkg/jarvis`, and one CDP scenario per board.
