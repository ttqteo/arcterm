# New agent, the task as a card

Date: 2026-12-17. A new look for the New dialog: the projects in a list at the left, the task in a card at the right with
Launch inside it, like a chat box. Every way to start something stays (agent, terminal, resume, Quick run, Orchestrate,
Tool, Council), and so does every key unless section 9 says otherwise.

- Canvas: `.superpowers/design/new-agent-look/project/` (27 boards, not committed). It replaces the canvas `new-agent-next`.
- Specs this one changes: `2026-12-01-new-agent-slim-design.md` (layout), `2026-12-01-launcher-model-pick-design.md` (the
  model menu), `2026-11-16-run-start-choice-design.md` (only where the When row sits).
- "Agent's call" marks a choice the person did not make themselves.

## Why

The person finds the dialog not pretty. The same box holds a label, a long hint, icons and agent chips; the projects wrap
in rows of uneven chips; the footer holds five routes with their keys, a status text and the button. Nothing leads the eye.

## Approaches

- A, one box with everything in it; C, tabs over rows. Not picked.
- B, the projects in a list at the left. Picked, then drawn four ways: agents below, agents on top, **the task as a card
  (B3, picked)**, kinds on top.
- The model label: under the card (M1), **inside the card beside Launch (M2, picked)**, under the card with one `+` for
  files, flags, worktree and command (M3).
- A CVP tag per account was drawn and dropped: Claude Code gives an account's status only with a refusal, so it would have
  to be set by hand.

## Design

Changed after it shipped (2026-12-17, the person's call): the project list, and the sessions that take its place, are at the
**right** and the card at the left. The title row runs over both columns, so × keeps the corner, and the Tool list's keys
are mirrored (`←` from the projects into it, `→` back). Where the sections below say left and right, read it so.

### 1. Frame (`Main`)

- `ModalShell`, `w-[min(780px,93vw)]`, `max-h-[86vh]`, one surface (`bg-modalbg`): no header rule, no footer bar.
- Two columns. Left, 226px: the list. Right: title row, card, agent row, route row.
- The title row holds the title (`launcherTitle`), "draft restored / Clear", and ×. The account's name shows there too, but
  only when it is not the account this launch would use anyway (`usualAccount`).
- The dialog is as tall as its content. When it would pass `max-h`, the left list scrolls inside its column, and the card's
  text or the fields under the card scroll inside theirs. The card's button row and the route row are never cut off.

### 2. Projects (`Main`, `ProjectSearch`, `ManyProjects`, `NoProjects`)

- One project per row: its digit, its name (truncated, the path in the tooltip), a green dot and the count of awake agents.
  The picked row is grey (`surface-selected`).
- Which projects show does not change (`projectChips`): those in use, at most nine, plus the picked one when it is older,
  with no digit. "N more" is the last row and opens the search, as the magnifier and `/` do.
- No folder (key `0`) stands alone at the column's foot, under a thin rule.
- With no project: "No projects yet. Agents and runs start in a project folder." and Register a project. No folder still
  works. Until something is picked, Launch is off and the card reads "Pick a project".
- A tool that runs in its own folder dims the list and says why, as today.

### 3. The card (`Main`, `Filled`, `FlagMenu`, `BranchList`, `CommandOpen`)

From top to bottom:

1. **The text.** Placeholder "What should the agent do?" (15px), no TASK label. The editor, its growth up to 240px and its
   `@` and `/` lists stay. The long hint becomes the box's tooltip (`Shift+Enter`, paste or drop files, `@`, `/`).
2. **Chips**, only when there are some: attachments, long pastes, flags.
3. **Branch row**, only with Worktree on: the branch field and what will happen (`worktreeOutcome`). The field stays one you
   can type in; the board draws it closed as a button. Its list opens under it, or over it when there is no room.
4. **Command strip**, only with Command on, editable as today (read-only for a resume).
5. **Status line**, only when there is something to say (section 5).
6. **Button row**: Attach, Flags, Worktree, Command; then the model label (section 4); then Launch.

- The flag list becomes a popover under its button, with "Remember these flags for the next agent". Ticking does not close it.
- Dragging files over the card dashes its border in accent, as today. The card has no accent border on focus: the caret
  shows where typing goes (agent's call, as drawn).

### 4. Model, effort and account (`ModelMenu`, `AccountMenu`)

- One label, `Opus 5.5 High ⌄`: the model in primary text, the effort in muted. Only for a Claude Code launch, new or resumed.
- **The word "Default" is gone.** With no pick, the label and the menu show what the launch will really use:
  - the model from `~/.claude/settings.json`, checked in the list with the note `settings.json`. A model that is not one of
    the four current ones gets a row of its own at the top;
  - no model in the file: a first row "Claude Code decides", which is also the label's word, with no effort beside it;
  - the effort Claude Code would use for that model (below).
- **The effort belongs to the model.** Until the person picks one, the label and the row show the first of:
  1. the level saved for this model: `modelSettings.<model>.effortLevel` in `settings.json`, which `/effort` writes;
  2. the file's top-level `effortLevel`, for an older model only: Claude Code ignores it in that file for Opus 5.5,
     Sonnet 5.5, Haiku 5.5, Fable 5.2 and newer;
  3. the model's own default: medium for those four, extra high for Opus 4.7, high for the other models that have levels.

  So picking another model can change the effort shown. A level the person picks stays when the model changes. On a model that does
  not take it, the label and the flag are the highest level below it that the model takes, which is what Claude Code would run; the
  pick itself is kept for the next model.
- **A resume runs on the model its session was saved on**, not on the one `settings.json` names. So there, with no pick, the label and
  the checked row show the session's model, noted "this session", and that model's effort. A session that names no model shows what a
  new launch would.
- A model with no levels (Haiku 4.5) shows no effort and no effort row. Opus 4.6 and Sonnet 4.6 have no Extra. A model whose
  default arcterm does not know (Mythos) shows its saved level, else no effort, with nothing checked in the row.
- There is no Auto: Claude Code always has a level for a model, so the menu names it.
- The menu, top to bottom: the models (`1`–`4`), More models (a submenu), the effort as one row (Low, Med, High, Extra, Max),
  then Account with its submenu. Full effort names and their notes are the tooltips; the label says "Extra high" in full.
- **A pick does not close the menu**: model, More models, effort or account. The check and the label change at once. Esc, a
  click outside or the label closes it; Esc closes a submenu's menu before the dialog. Keys `1`–`4` keep it open too.
- Account: each account with its "project" or "active" note. With one account the row is plain text. With none known there
  is no row.
- On a new launch, picking the model `settings.json` already names, or the effort the model already has, adds no flag. Any other pick
  adds `--model` or `--effort` for this launch only. On a resume every pick adds its flag. A model with no levels
  never gets `--effort`. How a flag typed in the Command strip wins stays as it is (`applyLaunchModel`, `applyLaunchEffort`).
- The board chat's draft window uses the same picker (`chatbubbledraftview.tsx`). It gets the same label and menu, opening
  upward, without the Account row (agent's call: one picker, one behavior).

### 5. Status line (`LaunchError`, `Held`)

One line of its own above the button row, because the row has no room beside the model label. It shows the first of:

1. an error, in `error`, wrapping to as many lines as it needs. The task stays;
2. "RAM high · will be held", in `warning`, the full reason in the tooltip;
3. the low-memory line for a launch that is not held (`newAgentRamWarning`).

What blocks a start ("Pick a project", "Write the goal", "Pick a run to wait for", a file still attaching) stays in the
button row beside the button, which is off.

### 6. Agents and routes (`Main`, `Terminal`)

- Under the card: the agent chips. Under them: Resume…, a rule, Quick run, Orchestrate, Tool, Council.
- Their `Alt` keys are in the tooltips only. The Enter hint stays on the main button.
- A terminal has no task: the card says what it opens and holds the command strip. No model label.
- With a run, tool or council picked, the agent row goes and the route row starts with ‹ Agent.
- Resume… is off when this agent has no session in this project; its tooltip says so.

### 7. Resume (`Resume`, `ResumeReading`, `ResumeError`)

- The sessions take the project list's place at the left: New session first, the search as today, older pages on scroll.
- The agent and the project are in the title row. A click on either, Back, `Alt+←`, `←` or New session returns.
- The agent chips are not drawn in the step, for any agent: the title row names the agent. The route row stays, Resume… pressed.
- For Claude Code the picked session's last messages show above the card, like a chat, and scroll on their own.
- The card asks "Write the next message, or leave it empty" and holds Back and Resume agent. No Worktree button.
- Reading, an error and an empty session show where the messages go, with today's words and today's delay before "Reading…".
- Codex and the others have no messages to show: the card keeps its normal height there.

### 8. Runs, tools, council

- **Quick run** (`QuickRun`, `RunModel`, `AfterRun`, `AfterRunEmpty`): the card asks "What should it do?". Under it, one
  labelled row each: Model, When. After run… shows its list under the choices: ticks, shared files, a held run that cannot be
  ticked. The button reads as `startLabel` says ("Queue after 2 runs").
- **Orchestrate** (`Orchestrate`, `OrchestratePlan`): "A goal / A plan file" is a switch at the card's foot. A plan file puts
  its path and task table in the card; a plan that will not run shows its error there. Under the card: the models, Approvals,
  Workers at once with its capacity warning, When.
- The Prototype chip of a canvas's Build this… sits in the card with the other chips.
- The run pickers stay `RoutePicker`, since a run can also use Codex. Its selected row and filter chips turn from accent to
  grey, everywhere it is used (agent's call: DESIGN.md's rule for selection). In this dialog "Sonnet (default)" reads "Sonnet"; a
  project's profile and the run sheet keep it, beside their "Same as global".
- **Tool** (`Tool`, `ToolReading`, `ToolError`): the list at the card's left, the picked tool's text and command at its right,
  "All tools in Setup" last. Loading and error text stand in the list; the button is off.
- **Council** (`Council`): one text in the card, and Set up council.

### 9. Keys

| Key | Change |
|---|---|
| `↑` `↓` | Walk the projects (`←` `→` today) |
| `→` / `←` | With Tool picked: from the projects to the tool list, and back (`↓` today to enter it) |
| `Alt+M` | Steps through the models in the menu's order: the row of its own first, if there is one, then the four |
| `1`–`4` in the open model menu | Pick and keep it open |

Every other key stays: Enter, Shift+Enter, Mod+Enter, `Alt+1`–`9`, `Alt+R`, `Alt+←`, digits and `0` in the projects, `/`, the
tool letters, Tab, a letter that starts the task, `Ctrl+U`. Tab still goes from the text to the projects.

The focused list shows focus as today: an inset ring on its picked row.

## Motion (`Motion`)

All from `element/motiontokens.ts`, all honoring reduced motion.

| Change | Motion |
|---|---|
| Dialog opens and closes | `ModalShell`'s own, unchanged |
| Resume opens or closes; another kind is picked | The parts that change fade in (`viewFade`); the dialog's height rides `MOTION.spring`. The card stays mounted, so the text keeps its caret and draft |
| Branch row, command strip, status line, the After list | `springReveal` |
| Flag, branch, model and account menus | `PopoverReveal`, from the button's corner |
| A session's messages land | Today's micro fade |
| Picking a project, agent, session, tool, model or effort | None: done often, often by key |

## Code

- `launchermodal.tsx` is about 2,000 lines. The new parts go in files of their own: `launcherprojects.tsx` (the left list),
  `launchercard.tsx` (the card's frame, status line and button row), `launcherroutes.tsx` (agent chips and routes). The modal
  keeps the state, the launches and the key handler.
- `launchermodel.ts` (pure): the label, the model rows, the effort choices, and the command with the flags the picks add, each taking what
  `settings.json` names and, on a resume, the session's model. `launchermodelpicker.tsx` draws them, the Account submenu included. `launcherAccountMenuAtom` goes:
  the account is a submenu now.
- `launcher.ts`: `launcherKey` for section 9, and the order of the status line as a pure function.
- Go: `runroute.ClaudeSettingsModel` gains a sibling that also reads the efforts, in one read of the file. The command returns
  all three (`GetClaudeSettingsModelCommand` becomes `GetClaudeSettingsCommand`: `model`, `effortlevel`, and `modelefforts`, a map
  from model id to level), then `task generate`. A level that is not one Claude Code saves reads as none.
- The models' own default levels are a small table beside `MODEL_CHOICES` in `chatfootermodel.ts`, from Claude Code's
  model-config page (read 2026-12-17). A new model needs its line there.
- The `data-*` attributes the CDP scenarios read keep their names where the part still exists.
- The Christmas decor keeps its places: hats on the agent chips and the routes, lights on the dialog's top edge.

## Not in this work

- The `@` and `/` lists and the session search keep their look and behavior.
- No CVP tag, no effort for runs, no new way to start anything.
- Other places can set the model or effort: a project's own `.claude/settings.json`, managed settings, an organization's cap,
  `CLAUDE_CODE_EFFORT_LEVEL`. The dialog does not read them, as today, so there the label can differ from the real level.
- Claude Code has a few exceptions to a resume keeping its model (an alias variable, a retired model, `haiku` or `opusplan` as the
  `model` setting). The label does not follow them; a pick always does what it says.

## Checks

- Unit tests (`launcher.test.ts`, `launchermodel.test.ts`, a Go test beside `TestClaudeSettingsModel`): the keys of section 9;
  the label and rows with a current model, an older one and none; the effort from a saved level, from the top-level key (older models only) and from the model's default; a model with no levels; when a pick adds
  a flag, on a new launch and on a resume; a picked level kept through a model change; which line the status line shows.
- CDP, on the dev app: update `launcher`, `launcher-empty`, `launcher-resume`, `launcher-session-peek`,
  `launcher-resume-older`, `launcher-images`, `tools-launcher`, `session-search-launcher`, `run-start-choice*`, the parked-launch and
  new-agent-background scenarios, and the launcher steps of the council and overlays-frost ones, the route menu's `route-picker-flat`,
  and a new `draft-model-menu` for the board's draft window. Together they show every board of the canvas.
- One look at the narrowest rows: the Resume card with "Extra high" beside Back and Resume agent, and the dialog at 1100px wide
  and 700px high.
- Docs in the same change: the New dialog section of `docs/keyboard-shortcuts.md` (it still describes the three columns), and a
  line under Changed in `CHANGELOG.md`.
