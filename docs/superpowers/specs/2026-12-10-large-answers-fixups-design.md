# Large answers: the fix-ups run 751945d9 left

Initiative 8f41bb36 (Lag: the installed app under agent load), after run 751945d9 (spec
`2026-12-09-large-launch-answers-design.md`). That run cut the run rows and council rows the page reads. Its cuts stay.
This spec fixes the five things the cuts broke or left behind.

Kickoff constraints this is weighed against: the not-doing line says nothing you see while the window is shown changes,
so the bar for 1-4 is "the view looks and behaves as it did before 751945d9". The failure criterion (an ask or a done
agent goes unnoticed, no toast fires) rules out any fix that can drop a toast. No launch answer grows back toward its old
size: every fix below reads one whole object where a view needs it, or adds a bit to a cut row, never a whole list.

## Decisions

### 1. Palette "Open the diff": a cut row says it had a report (`reported`)

`run:diff` applies when `doneBodyHasDiff(run)`: done, and a filed report or sealed evidence. The palette's rows are cut
(`cutRun`: no report), so a done run with a filed report and no evidence lost the action.

- `waveobj.Run` gets `Reported bool json:"reported,omitempty"`, set only by `cutRun` (wshserver_channels.go) on the
  copy it returns, when the report it leaves out is not blank (`strings.TrimSpace`). A stored or whole run never sets
  it. `cutRunListKeys` (runlists_test.go) gains `reported`.
- `doneBody` (runsheetmodel.ts) reads a cut row with `reported` as a run with a filed report, so `doneBodyHasDiff`, the
  palette and the run sheet keep one rule. The run sheet only ever gets whole runs, where `reported` is unset.
- **Why:** the palette's `applies` is synchronous over every run of every channel, so reading each run whole would
  mean thousands of `getobject` calls. Keeping some of the report text (a stub, a first line) would put cut text in
  `report`, where a reader could paint it as the report. One bool costs about 16 bytes per reported run.
- **Rejected:** loading run objects for the palette; a report stub on the cut row.

### 2. The Stage draws the run at once: the cut row until the whole run lands

`stageRunAtom` returns the run's WOS object, and is null until `getobject` answers. Meanwhile `sheetFace` says
"launcher", so the sheet flashed the launcher face for one round trip.

- `stageRunAtom` returns the WOS object when it is loaded, else the cut list row it resolved the id from. Reading the
  object atom still starts the load.
- From that row the face is "run" at once. The header (mode, status, id), the n/total position, the arrows and the ask
  keys all read fields a cut row keeps.
- The run sheet's body still draws only from the whole object: `RunSheet` keeps its `runAtom(id)` gate. So no cut goal
  and no wrong done body (evidence where the report belongs) is ever painted. For that one local round trip the body
  area is empty under the run's header, where it used to be the launcher face.
- **Why:** a cut row cannot draw the body truly (no report, no evidence sections, a cut goal). The visible break was
  the other face.
- **Rejected:**
  - Holding the channel's list until the resolved run's object is loaded: that would delay every reader of the list.
  - Drawing the body from the row with placeholders: that paints a body that then changes.
- `stageRunAtom`'s other readers (`briefsurface.tsx`) read only `id` and `status`, which a cut row keeps.

### 3. "In line to land: #N, behind <title>": the title is never cut

`sheetLandPlace` takes the ahead run's title from a cut row, so a first line over 300 characters showed cut.

- `channelruns.ts` gets `goalHeadWhole(goal)`: whether a list row's goal still holds its whole first line. It does when
  the goal has fewer than `RUN_GOAL_MAX` code points (Go counts runes; JS `[...s]` counts code points, the same), or
  when the trimmed goal has a line break, since `runTitle` takes `goal.trim().split("\n")[0]`.
- `sheetLandPlace` returns `aheadId`, and `aheadTitle` only when that row's first line is whole.
- When it is not, `LoadedRunSheet` reads the ahead run's WOS object (`runAtom(aheadId)`, one object for one run) and
  names it once it lands. Until then the line reads "In line to land: #N" with no "behind".
- The common case (a first line under 300 characters) draws at once, as before. The text only grows, never swaps from
  cut to whole.

### 4. The council-ended toast reads the whole council when it needs the text

`endedNotice` takes `summary.answer`, else `answerLine(summary.text)`, else the error, else the feature. A brief row's
text is cut to 1,000 runes, so when the line the toast reads lies past the cut, the body fell to the error or the
feature.

- When a notice's council has no answer and has summary text, `CouncilNotifySync` reads it whole
  (`CouncilGetCommand`) and draws the toast body from the whole council, by the same `endedNotice` rule. A row that
  arrived through the change event is already whole; the read then costs one more get, which happens only when a
  council with no answer ends.
- The unread dot is set at once, as now. A failed read is logged (`console.error`), and the toast fires with the row's
  body, so a toast is never lost (failure criterion).
- The decision and the body helper are pure, in `councilnotify.ts`. The sync only awaits the read.
- **Why:** one source for the toast rule (`answerLine` in TS). Making the brief keep "enough text for the toast" would
  copy `answerLine`'s line-skipping rules (fences, headings, quotes, list marks, links, emphasis) into Go, where they
  would drift.
- `BriefSummaryRunes` stays 1,000 and the brief list keeps its size. `brief.go`'s comment no longer says the toast
  depends on it.

### 5. `briefsheet.tsx`: no `liveRun`

`stageRunAtom` returns the stored run once it is loaded, and the cut row before that. The row comes from a list
refreshed on every channel bump, which every run write makes. So `liveRun` (`runAtom(run.id) ?? run`) and its
"snapshot" comment are redundant.

- The ask keys read `leadAsker(run, agents)` from `stageRunAtom`.
- `NO_RUN` and the `runAtom` import go if nothing else uses them (grep first).

## Checks

- **Go:**
  - `TestListedRunsCutLeavesOutReportAndEvidenceSections`: a filed report gives `Reported`, a blank one does not, and
    the stored run is unchanged.
  - `TestCutRunCarriesTheListFields`: the keys gain `reported`.
- **vitest:**
  - `doneBody` and `doneBodyHasDiff` on a `reported` row.
  - `goalHeadWhole`.
  - `sheetLandPlace`'s `aheadId`, and no `aheadTitle` for a cut first line.
  - `stageRunAtom`: an unloaded object gives the row, a loaded one gives the object.
  - The toast's whole-read helper.
- **CDP, in the Final:**
  - `palette-goal`: a done run with a filed report and no evidence offers Open the diff.
  - `run-sheet-done`: the Stage never shows the launcher face while it resolves a run whose object was not loaded,
    and the land line names a run whose first line is over 300 characters, whole.
  - `council-tree`: a council that ends with no answer and a long code block first, reaching the page as a brief row,
    toasts the same line as the whole council.
  - `chat-council` and `rail-council-tab` as 751945d9 ran them.
