# Save an approved design for later

**Spec:** `docs/superpowers/specs/2026-12-17-save-to-initiative-design.md`
**Verify:** `node scripts/verify.mjs ./pkg/jarvis ./pkg/jarvisstate ./pkg/effortstore ./pkg/wavevault ./pkg/waveobj ./pkg/wshrpc/... ./cmd/wsh/... ./skills/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs save-design-approve save-design-handoff save-design-run save-later later-section chat-brainstorm-review chat-verdict-handoff`
**Prototype:** .superpowers/design/save-to-initiative/project

Goal: a finished design or plan is kept as a later chunk of an initiative with one press (Save for later, on the
brainstorm's Approve card and the plan's Handoff card), and New run on that chunk opens the launcher filled in. Fast
track, 4 tasks: Task 1 lands the wire, the server side and the two frontend pieces both halves use; Tasks 2 and 4 then
run beside each other; Task 3 follows Task 2. The Final runs the three new scenarios and the four that read a view these
tasks change.

## Contracts (the tasks rely on these exactly)

**Go (Task 1 writes; `task generate` gives the TypeScript types of the same names):**

```go
// pkg/waveobj/wtype.go
type DesignBrainstorm struct {
	Tab  string `json:"tab"`  // the brainstorming agent's tab id
	Path string `json:"path"` // the absolute path of its brainstorm.json
}
type SavedDesign struct { // paths are absolute; every part but SavedTs is optional
	Title      string            `json:"title,omitempty"`   // the design's or the plan's own title: the chunk's label may be cut, numbered or renamed
	Project    string            `json:"project,omitempty"` // the agent's project name: the initiative may be another project's
	Spec       string            `json:"spec,omitempty"`
	Plan       string            `json:"plan,omitempty"`
	Board      string            `json:"board,omitempty"`
	Shape      string            `json:"shape,omitempty"` // quick | orchestrator
	Brainstorm *DesignBrainstorm `json:"brainstorm,omitempty"`
	SavedTs    int64             `json:"savedts"` // UnixMilli
}
// EffortChunk gains   Design *SavedDesign `json:"design,omitempty"`
// EffortOp gains      Design *waveobj.SavedDesign `json:"design,omitempty"`   (addChunk, and the new op setChunkDesign)
// EffortChunkSummary and EffortLaterItem gain Design *waveobj.SavedDesign; EffortLaterItem also gains WorkRefs []waveobj.ChunkWorkRef
// CommandAgentsSleepAfterSaveData{Tab string `json:"tab"`; Cancel bool `json:"cancel,omitempty"`}
// AgentsSleepAfterSaveCommand(ctx, data CommandAgentsSleepAfterSaveData) error
```

**TypeScript (Task 1 writes, Tasks 2 to 4 import):**

```ts
// agents/brainstormmodel.ts: the goal runPrefill writes, now shared. This file is in the phone page's bundle: no task adds a value import to it
export function designGoal(title: string, spec?: string): string;
// agents/brainstormsend.ts: what openRunLauncher's prefill hands back today, lifted out unchanged
export function brainstormHandback(agent: AgentVM, path: string, io?: PromptIO): RunHandback;
// jarvis/laterchunk.ts: pending, active or blocked, the statuses the Later section lists
export function isOpenChunk(status: string): boolean;
// jarvis/effortstore.ts: ChunkRowModel gains `design?: SavedDesign`, filled by effortChunkRows
```

**The DOM (Tasks 2 to 4 draw it, their scenarios read it):**

- Approve card in Chat `[data-chat-bscard-save]`, in the pane's bar `[data-brainstorm-save]`, on the Handoff card
  `[data-chat-hcard-save]` (its detail `[data-chat-hcard-save-detail]`, its error `[data-chat-hcard-save-error]`).
- The folded row, in Chat and in the pane: `[data-design-saved="<effort oref>"]` holding `[data-design-saved-open]`.
- New run: `[data-design-run="<chunk label>"]` with `data-state="new|off|queued|blocked"` (a button for `new` and `off`,
  text for the other two) and, when off, `[data-design-run-reason]`.
- The launcher's line about a missing board: `[data-launcher-prefill-note]`.

## Decisions beyond the spec

1. **`title` and `project` are on the field too.** New run must open with the goal and the project Approve would have
   used, and the label and the initiative can both differ from them.
2. **`SavedTs` is the server's clock unless the op brings one.** Move to… and Undo carry the old time, so a brainstorm
   that changed after the save does not read as saved again.
3. **Which chunk a save updates:** the open chunk, with no run attached, whose design names the same `brainstorm.json`
   (a later one first, then the newest). A plan with no brainstorm matches on the same plan path. An update goes to that
   chunk without a picker, even for an agent linked elsewhere, puts the later mark back, and moves the chunk's base
   commit to today's HEAD. The list is read again at the press, so a stale store never adds a second chunk.
4. **Undo of an update** puts back the design and the later mark the chunk had; only the save that made the chunk removes
   it. An initiative the picker made for the save stays, empty, as it does for Chat's Save for later today.
5. **A Handoff save carries the agent's brainstorm** only when that brainstorm is done, has no run and is no kickoff.
6. **A plan on the design means New run starts from the plan**, whatever else the design holds.
7. **The run's line goes to the source tab** unless that tab is gone or now has another brainstorm attached, which would
   write the run's id into the wrong file.
8. **The picker has one host in the cockpit root**, opened at a point. The card that saved has folded away by the time
   Move to… is pressed, so no picker of its own could open; Chat's Save for later moves to the same host.
9. **The save line is a notice,** as `brainstorm: run` is: its turn adds nothing to the unread count, and its message is
   hidden in Chat, since the folded row already says it.
10. **A run that finished leaves New run on its chunk** until the chunk is ticked: the spec's rule (an open chunk with a
    design and no live or queued run), taken as written.

### Task 1: The design on a chunk, and what the server does with it
**Depends on:** none
**Files:** `pkg/waveobj/wtype.go`, `pkg/wshrpc/wshrpctypes_effort.go`, `pkg/wshrpc/wshrpctypes_agents.go`, `pkg/wshrpc/wshrpctypes_runs.go`, `pkg/wshrpc/wshclient/wshclient.go`, `frontend/app/store/wshclientapi.ts`, `frontend/types/gotypes.d.ts`, `pkg/jarvis/effortops.go`, `pkg/jarvis/effortops_test.go`
**Files:** `pkg/effortstore/effortstore.go`, `pkg/effortstore/effortstore_test.go`, `pkg/wavevault/effortmerge.go`, `pkg/wavevault/effortmerge_test.go`, `pkg/jarvisstate/jarvisstate.go`, `pkg/jarvisstate/efforts_leg_test.go`, `pkg/jarvisstate/effortlink.go`, `pkg/jarvisstate/effortlink_test.go`, `pkg/wshrpc/wshserver/wshserver_runchunks.go`, `pkg/wshrpc/wshserver/wshserver_agentsleepafterrun.go`, `pkg/wshrpc/wshserver/wshserver_agentsleepafterrun_test.go`
**Files:** `cmd/wsh/cmd/wshcmd-effort.go`, `cmd/wsh/cmd/wshcmd-effort_test.go`, `cmd/wsh/cmd/wshcmd-agenthook-commit.go`, `cmd/wsh/cmd/wshcmd-agenthook-commit_test.go`, `frontend/app/view/agents/unreadturns.ts`, `frontend/app/view/agents/unreadturns.test.ts`, `frontend/app/view/agents/brainstormmodel.ts`, `frontend/app/view/agents/brainstormmodel.test.ts`, `frontend/app/view/agents/brainstormsend.ts`, `frontend/app/view/agents/brainstormsend.test.ts`, `frontend/app/view/jarvis/laterchunk.ts`, `frontend/app/view/jarvis/laterchunk.test.ts`, `frontend/app/view/jarvis/effortstore.ts`, `frontend/app/view/jarvis/effortstore.test.ts`
**Files:** `scripts/cdp/scenarios.mjs`, `scripts/cdp/scenarios-save-design-approve.mjs`, `scripts/cdp/scenarios-save-design-handoff.mjs`, `scripts/cdp/scenarios-save-design-run.mjs`

Goal: a chunk can hold a saved design, every store and reader of chunks keeps it, a run started on it takes it out of
Later, and an agent can be put to sleep after a save.

Acceptance:
- `addChunk` writes `Design` with the chunk in one op; `setChunkDesign` replaces the design of an existing chunk, leaves
  one trail note ("design updated") and stamps the base commit (`StampsBase`). `SavedTs` 0 becomes now, any other value
  is kept. A nil design on `setChunkDesign`, or a shape other than "", `quick` and `orchestrator`, is refused
  (`EC-INVALID-DESIGN`) and the batch changes nothing. Rename, move, note edits, status and later changes leave the
  design as it was: `go test ./pkg/jarvis -run 'Design'`.
- `effortstore`'s clone copies the design and its brainstorm (changing a clone changes nothing in the store), and the
  vault merge takes the side that changed the design, compared by value: `go test ./pkg/effortstore ./pkg/wavevault -run 'Design'`.
- `EffortSummaryOf` carries the design on a plan chunk's summary and on a later item, whose workrefs it carries too:
  `go test ./pkg/jarvisstate -run 'Design'`.
- `AttachRunToChunks` drops the later mark of a chunk the run takes, in the batch that attaches the run; a second call
  changes nothing; a proposed chunk still turns pending. A queued start touches no chunk until it starts, and a
  cancelled run leaves the chunk pending in the plan with its design: `go test ./pkg/jarvisstate -run 'AttachRunToChunks'`.
  The comments on `CommandCreateRunData.Chunks` and `applyRunChunks` say both uses.
- `AgentsSleepAfterSaveCommand` arms the agent's block in the map the sleep after a run uses. The 15 seconds start at the
  end of the first turn that began after the arming (a working report, then a turn's end), never at the arming itself.
  Everything after that is the run sleep's own path: a working report while it counts drops it, the setting turns it off,
  `autoSleepRefusal` applies, and 10 minutes with no such turn drops it. `Cancel` drops a save's entry and never a run's:
  `go test ./pkg/wshrpc/wshserver -run 'SleepAfter'`.
- `wsh effort show` (and so `wsh read`, and `--brief` for an open chunk) prints one line under a chunk with a design:
  when it was saved, then the spec, plan, board, run shape and brainstorm it has, leaving out what it has not:
  `go test ./cmd/wsh/cmd -run 'Design|TurnOutcome'`.
- `brainstorm: saved <any words>` is a notice in `arcNoticePrefixes` and in `ARC_NOTICE_RE`.
- `designGoal`, `brainstormHandback`, `isOpenChunk` and `ChunkRowModel.design` are as in the Contracts, and
  `runPrefill` and `openRunLauncher` behave as before: `npx vitest run frontend/app/view/agents/brainstormmodel.test.ts
  frontend/app/view/agents/brainstormsend.test.ts frontend/app/view/agents/unreadturns.test.ts
  frontend/app/view/jarvis/laterchunk.test.ts frontend/app/view/jarvis/effortstore.test.ts`.
- The three scenario files exist, each a default function of `kit` that returns `[]`, imported and spread in
  `scenarios.mjs` with `{ ...CBR_KIT, ...JARVIS_KIT }` (approve and handoff) and `{ ...JARVIS_KIT, ...RUN_START_KIT }`
  (run), so Tasks 2 to 4 fill their own file and never edit `scenarios.mjs`.
- `task generate` was run and its output is committed. This task draws nothing.

### Task 2: Saving a design, and Save for later on the plan Handoff card
**Depends on:** Task 1
**Files:** `frontend/app/view/jarvis/laterchunk.ts`, `frontend/app/view/jarvis/laterchunk.test.ts`, `frontend/app/view/agents/savelater.ts`, `frontend/app/view/agents/savelater.test.ts`, `frontend/app/view/agents/laterpickerstore.ts`, `frontend/app/view/agents/laterpickerstore.test.ts`, `frontend/app/view/agents/laterpickerhost.tsx`, `frontend/app/view/agents/latertoast.ts`, `frontend/app/view/agents/latertoast.test.ts`, `frontend/app/view/agents/chatquotemenu.tsx`, `frontend/app/cockpit/cockpit-root.tsx`
**Files:** `frontend/app/view/agents/saveddesign.ts`, `frontend/app/view/agents/saveddesign.test.ts`, `frontend/app/view/agents/saveddesignstore.ts`, `frontend/app/view/agents/saveddesignstore.test.ts`, `frontend/app/view/agents/conductorsummarystore.ts`, `frontend/app/view/agents/chathandoff.ts`, `frontend/app/view/agents/chathandoff.test.ts`, `frontend/app/view/agents/chathandoffcard.tsx`, `frontend/app/view/agents/handoffsave.ts`, `frontend/app/view/agents/handoffsave.test.ts`, `frontend/app/view/agents/chatpane.tsx`
**Files:** `skills/handoff/SKILL.md`, `scripts/cdp/scenarios-save-design-handoff.mjs`, `scripts/cdp/scenarios-save-later.mjs`

Goal: one action saves a design into an initiative, with its picker, its toast and its Undo, and the Handoff card is the
first to use it.

Interfaces Task 3 uses:

```ts
// saveddesign.ts, pure
export type SavedDesignRef = {
    oref: string; title: string; // the initiative
    label: string; status: string; later: boolean; running: boolean; // running: it carries a run: workref
    design: SavedDesign;
};
export function designFor(refs: readonly SavedDesignRef[], d: Pick<SavedDesign, "brainstorm" | "plan">): SavedDesignRef | null; // decision 3
// saveddesignstore.ts
export const savedDesignsAtom: PrimitiveAtom<SavedDesignRef[]>; // set by the one read loadConductorSummaries makes
export function useSaveTarget(agent: AgentVM, d: Pick<SavedDesign, "brainstorm" | "plan"> | null): string | null; // the initiative's title a save goes to; null: the picker opens
export function saveDesign(input: {
    agent: AgentVM;
    model: AgentsViewModel;
    design: Omit<SavedDesign, "savedts">;
    at: { x: number; y: number }; // where the picker opens when there is no target
    tell: (initiative: string) => Promise<void>; // what the agent hears, once the chunk is written and the sleep armed
}): Promise<boolean>; // false: the picker was closed. A failed write throws, and tell is not called
```

Acceptance:
- `saveDesign` writes one later chunk: its label is the design's title made to fit and unique, its first note is
  `savedBody` of the title with the agent's session and conversation (so Ask agent works on it). It updates the chunk
  of decision 3 when there is one. The order is the chunk, the sleep, `tell`; a `tell` that fails leaves the chunk saved
  and says so in a toast. A failed arm is only logged.
- The toast has Undo and Move to…. Move to… opens the shared picker and carries the design with its `savedts`
  (`moveOps`). The design is an optional field of `LaterItem` and an optional argument of `laterChunkOp`, so
  `saveLaterTo`'s other caller, `chatinitiativestore.ts`, stays as it is. Undo follows decision 4, cancels the pending sleep and tells the agent nothing.
- Chat's Save for later and its Move to… go through `LaterPickerHost` (in the cockpit root) and `latertoast.ts`; the two
  pickers and their guards leave `chatquotemenu.tsx`, and every step of the scenario `save-later` still holds.
- The Handoff card, under its four choices: a rule, "Not building it yet?" and one row, Save for later, with a bookmark
  icon in place of a letter. Its detail reads "Keeps the plan in <initiative>. Nothing starts until you open it there.",
  and "an initiative you pick" when the picker would open. Steps `H-card` (board Handoff), `H-unlinked`.
- The row is off for an exited agent, once the ask is answered, while a save runs (the four choices are off then too),
  and, with its reason as the detail, when the question names no plan file or its folder is not known. Step `H-off`.
- A press saves the plan: title from the plan's title (its file name when it has none), the plan's absolute path, the
  agent's project, shape `orchestrator`, and the brainstorm by decision 5. `tell` answers the ask in words through
  `answerAgentAsk`, bound to the ask the press was made on: `Saved for later in “<initiative>”. The plan is kept there
  and is not to be built now: write nothing, start nothing, and stop.` Steps `H-saved`, `H-pick`.
- An ask that was answered before the save lands (from the terminal, say, while the picker is open) saves nothing, and the
  card says so on its error line. Step `H-answered`.
- The answered card is the ✓ row "Saved for later · <initiative>", read back from that answer by a pure parser beside
  the function that writes it; any other typed answer still reads "Handoff · You replied". Step `H-done`.
- A failed save leaves the card waiting with its error and answers nothing. Undo removes the chunk and leaves the ✓ row;
  Move to… moves the chunk. Steps `H-fails`, `H-undo`, `H-move`.
- `skills/handoff/SKILL.md` says the answer is Arc's own button and no fifth option, and what the agent does on it: write
  nothing, start nothing, stop. `go test ./skills/...` passes.
- `npx vitest run frontend/app/view/agents/saveddesign.test.ts frontend/app/view/agents/saveddesignstore.test.ts
  frontend/app/view/agents/laterpickerstore.test.ts frontend/app/view/agents/latertoast.test.ts
  frontend/app/view/agents/savelater.test.ts frontend/app/view/agents/chathandoff.test.ts
  frontend/app/view/agents/handoffsave.test.ts frontend/app/view/jarvis/laterchunk.test.ts` passes.
- `scenarios-save-design-handoff.mjs` registers `save-design-handoff` with the steps named above, each with its shot, on
  a fixture agent and initiatives it deletes. The page's answer call is recorded and never forwarded, as
  `chat-verdict-handoff` does it; no agent is launched. `H-card` also calls
  `h.whatsnewShot("save-for-later", { selector })` on the card.

### Task 3: Save for later on the Approve card, in Chat and in the Brainstorm pane
**Depends on:** Task 2
**Files:** `frontend/app/view/agents/saveddesign.ts`, `frontend/app/view/agents/saveddesign.test.ts`, `frontend/app/view/agents/saveddesignstore.ts`, `frontend/app/view/agents/saveddesignstore.test.ts`, `frontend/app/view/agents/saveddesignrow.tsx`, `frontend/app/cockpit/cockpit-root.tsx`, `frontend/app/view/agents/brainstormmodel.ts`, `frontend/app/view/agents/brainstormmodel.test.ts`, `frontend/app/view/agents/brainstormstore.ts`, `frontend/app/view/agents/brainstormstore.test.ts`, `frontend/app/view/agents/brainstormsend.ts`, `frontend/app/view/agents/brainstormsend.test.ts`
**Files:** `frontend/app/view/agents/chatbrainstorm.ts`, `frontend/app/view/agents/chatbrainstorm.test.ts`, `frontend/app/view/agents/chatbrainstormcard.tsx`, `frontend/app/view/agents/chatbrainstormcheck.tsx`, `frontend/app/view/agents/chatconversation.tsx`, `frontend/app/view/agents/chatpane.tsx`, `frontend/app/view/agents/brainstormcheck.tsx`, `scripts/cdp/scenarios-save-design-approve.mjs`
**Files:** `skills/brainstorm/SKILL.md`, `docs/agents/brainstorm.md`, `CHANGELOG.md`, `docs/hand-checks.md`

Goal: one press keeps an approved design in an initiative, the card folds into its row, and the agent stops.

Acceptance:
- Save for later stands between Keep talking and Approve in Chat's card and in the pane's bar, in the secondary button's
  look, off whenever Approve is off and with the same reason. A kickoff has none. Steps `A-card` (board Around, first
  block), `A-blocked`, `A-pane`, `A-kickoff`.
- A press calls `saveDesign` with what `runPrefill` would open with (project, spec, board, shape), the design's title and
  the brainstorm. A linked agent saves at once; one that is not gets the picker at the button, with a new initiative as
  a choice. Steps `A-saved`, `A-pick`, `A-new`.
- `tell` sends `brainstorm: saved <initiative>`, one line, recorded as a hidden action. A failed write leaves the card,
  shows its error and sends nothing. Steps `A-saved`, `A-fails`.
- The card folds into one row, "Saved for later · <initiative>" with Open, in Chat's card slot and in place of the
  pane's bar (board Around, second block). It shows while an open later chunk holds this brainstorm's design with a
  `savedts` not older than the file's modified time, over a line still pending. Open shows the chunk on its initiative
  (`openAddress`, then `openInitiativeChunk`). While it shows, the brainstorm waits on nobody (`waitsOnUser` false) and
  the sidebar line reads "saved for later". Steps `A-saved`, `A-pane-saved`, `A-open`.
- After Move to… the row names the new initiative, with no line to the agent. After Undo the card is open again, with no
  line either. Steps `A-move`, `A-undo`.
- Once the file changes, the card is back when the design is ready; a second save updates the same chunk, and Approve
  (and Change) opens New run with that chunk in the prefill's `chunks`. Steps `A-again`, `A-approve-again`.
- The saved designs load with the first attached brainstorm, and again when a brainstorm is attached, its file changes,
  the run queue changes, the socket comes back, or the app writes an initiative.
- `skills/brainstorm/SKILL.md` teaches the line in its table and under The run: write nothing, start nothing, stop; the
  "write the file once" rule names it as an exception. `docs/agents/brainstorm.md` has its row.
- `CHANGELOG.md`, Unreleased, Added: one line for the person covering both cards and New run on the saved chunk, ending
  `<!-- big --> <!-- shot: none -->` (the lead swaps in the picture the Final takes). `docs/hand-checks.md`: one line for
  what no scenario shows, a real agent that hears each line, stops, and sleeps 15 seconds later.
- `npx vitest run frontend/app/view/agents/saveddesign.test.ts frontend/app/view/agents/saveddesignstore.test.ts
  frontend/app/view/agents/brainstormmodel.test.ts frontend/app/view/agents/brainstormstore.test.ts
  frontend/app/view/agents/brainstormsend.test.ts frontend/app/view/agents/chatbrainstorm.test.ts
  frontend/app/cockpit/whatsnew.test.ts` passes, and `go test ./skills/...`.
- `scenarios-save-design-approve.mjs` registers `save-design-approve` with the steps named above, each with its shot,
  on fixture agents and initiatives it deletes; it launches no agent.

### Task 4: New run on a saved design
**Depends on:** Task 1 (uses the design on chunks and later items, `designGoal`, `brainstormHandback` and `isOpenChunk`)
**Files:** `frontend/app/view/jarvis/designrun.ts`, `frontend/app/view/jarvis/designrun.test.ts`, `frontend/app/view/jarvis/designrunbutton.tsx`, `frontend/app/view/jarvis/newrun.ts`, `frontend/app/view/jarvis/newrun.test.ts`, `frontend/app/view/agents/launcherstore.ts`, `frontend/app/view/agents/launcherstore.test.ts`, `frontend/app/view/agents/launcherrunfields.tsx`, `frontend/app/view/jarvis/laterchunks.ts`, `frontend/app/view/jarvis/laterchunks.test.ts`, `frontend/app/view/jarvis/laterchunksregion.tsx`, `frontend/app/view/jarvis/chunkview.tsx`, `scripts/cdp/scenarios-save-design-run.mjs`, `scripts/cdp/scenarios-later-section.mjs`, `docs/guide/orchestrator.md`

Goal: an open chunk that holds a design opens New run filled in, and shows where its run stands until then.

Acceptance:
- New run shows on an open chunk with a design, no `run:` workref and no queue entry whose `data.chunks` names it: beside
  Ask agent on its row in the Brief's Later section, and in its panel's head as the accent button, with Work on (or Go to
  agent) beside it in the plain button's look, whether the chunk is later or in the plan. Other chunks draw as today.
  Steps `R-later` (board Around, third block), `R-panel`.
- It opens the launcher through `openLauncher` with the design's project and this chunk in `chunks`. Without a plan:
  `designGoal(title, spec)`, the spec, the board and the shape. With a plan: an orchestrator start from the plan with its
  path in the field and no goal; `NewRunPrefill` gains `planPath`, and `prefillToLaunch` and `applyLauncherPrefill` carry
  it. Steps `R-goal`, `R-plan`.
- The prefill carries the source brainstorm and `brainstormHandback` by decision 7, and neither when the tab is gone, when
  the run starts all the same. Steps `R-tab`, `R-tab-gone`.
- Nothing is written before Start: closing the launcher leaves the chunk as it was. Once a run exists (a deferred fixture
  run), the chunk has left Later, sits in the plan with the run attached and shows no New run; cancelled, it is pending in
  the plan with New run back on its panel. Steps `R-close`, `R-started`, `R-cancelled`.
- While an entry waits, New run is replaced by "Queued", or by "Queued, but blocked: <reason>" for a blocked one, and the
  chunk stays in Later; removing the entry brings New run back. Steps `R-queued`, `R-unqueued`.
- A spec or plan the design names that is not on disk turns New run off and names the file beside it, on the row and on
  the panel. The files are read when the button is drawn and again at the press; a read that fails counts as present. A
  board that is gone opens New run without it, with one line in the launcher that says so and goes with the draft. Steps
  `R-spec-gone`, `R-board-gone`.
- The panel's drift line reads as today and stops nothing. Step `R-panel` shows it on a chunk written before the fixture
  project's newest commit.
- The rows keep `RevealRows`; nothing new moves. Tokens only, DESIGN.md.
- `docs/guide/orchestrator.md` gains a short part, in the guide's Vietnamese, on starting a run from a saved design.
- `npx vitest run frontend/app/view/jarvis/designrun.test.ts frontend/app/view/jarvis/newrun.test.ts
  frontend/app/view/jarvis/laterchunks.test.ts frontend/app/view/agents/launcherstore.test.ts` passes.
- `scenarios-save-design-run.mjs` registers `save-design-run` with the steps named above, each with its shot, on fixture
  initiatives written through `effortmutate`, a fixture project and deferred runs; it launches no agent and deletes what
  it made. `later-section`'s own steps still hold.
