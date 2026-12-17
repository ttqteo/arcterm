# New agent, the task as a card

**Spec:** `docs/superpowers/specs/2026-12-17-new-agent-task-card-design.md`
**Verify:** `node scripts/verify.mjs ./pkg/runroute/... ./pkg/wshrpc/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs launcher launcher-empty launcher-resume launcher-session-peek tools-launcher run-start-choice run-start-choice-live parked-launch route-picker-flat draft-model-menu`
**Prototype:** D:\work\arcterm\.superpowers\design\new-agent-look\project

**Goal:** the New dialog becomes a project list at the left and a task card at the right, with Launch, the model and the
effort inside the card.

**Architecture:** `launchermodal.tsx` keeps the state, the launches and the key handler. What it draws moves to small
files: the left list, the card, the agent and route rows. The words of the model label are pure functions in
`launchermodel.ts`, fed by what `~/.claude/settings.json` names, which Go reads in one call.

**Decisions beyond the spec, with why**

1. `launcherModelAtom` and `launcherEffortAtom` hold what the person picked, as a real model id and level; `"default"` means no pick.
   Picking a row stores that row's id, the one `settings.json` names included, and picking a level stores that level, so a picked
   level stays when the model changes. Whether a pick becomes a flag is decided once, at launch, by `launchCommand` (Task 2).
2. A resume runs on the model its session was saved on, not on `settings.json` (Claude Code's model-config page). So on a resume, no
   pick shows the session's model (`SessionInfo.model`) and that model's effort, and every hand pick sends its flag.
3. The model menu is a popover portaled to the body, as today: the dialog clips what overflows. The flag and branch lists
   become portaled popovers too (`PopoverReveal`), flipped above their button when the room below is short.
4. The account is a submenu of the model menu. The draft chat window passes no accounts, so it draws no Account row.
5. `data-*` names that stay: `data-launcher`, `data-start-row`, `data-project-row`, `data-launcher-home`,
   `data-launcher-column="project"` and `"third"` (the Tool list and the session list), `data-launcher-task-row` (the card),
   `data-launcher-agents`, `data-launcher-footer` (`line`, `held`, `error`), `data-launcher-primary`, `data-launcher-back`,
   `data-launcher-resume-open`, `data-launcher-step="resume"`, `data-launcher-model*`, `data-launcher-submenu`. New:
   `data-launcher-status` (the status line; it also carries `data-launcher-footer` `held` or `error`), `data-launcher-submenu="account"`.
   `data-launcher-route` stays on ‹ Agent. Gone: `data-launcher-account-menu`.
6. Final names 10 scenarios, two over the usual 8, because the plan changes views in three places: the dialog (8 scenarios), the
   route menu in Settings (`route-picker-flat`) and the board's draft window (`draft-model-menu`, new and small: `boards-chat` itself has
   26 steps and only one is about this window). `launcher-images`, `launcher-resume-older`, `session-search-launcher`,
   `new-agent-background`, `boards-chat`, overlays-frost and the council and brainstorm steps show views these 10 already show; Task 7
   fixes their selectors, and they run when someone next works there.
7. `RoutePicker`'s grey selection applies everywhere, since it is one menu component; `L-runmodel` shows it in the dialog and
   `RP-settings` outside it. "Sonnet (default)" changes to "Sonnet" in this dialog only: in a project's profile and the run sheet the
   word tells it from "Same as global".
8. Task 3 lands the card and the slots first, so Tasks 5 and 6 (the insides of runs, tools and resume) run beside Task 4 (the frame).
   Until Task 7 nobody deletes an export of `launcherrows.tsx`, `launcherrunfields.tsx` or `launchertoolfields.tsx`: another lane may
   still import it. Task 7 deletes what nothing imports.

Workers run no CDP (AGENTS.md): Final is the only live pass. Task 7 writes the steps the other tasks name. Each step's text
starts with the id used below (`L-main`, `R-resume`…).

### Task 1: What settings.json says about the model and the effort
**Depends on:** none
**Files:** `pkg/runroute/catalog.go`, `pkg/runroute/catalog_test.go`, `pkg/wshrpc/wshrpctypes_jarvis.go`, `pkg/wshrpc/wshserver/wshserver_jarvis.go`, `pkg/wshrpc/wshclient/wshclient.go`, `frontend/app/store/wshclientapi.ts`, `frontend/types/gotypes.d.ts`, `frontend/app/view/agents/launcherstore.ts`, `frontend/app/view/agents/launcherstore.test.ts`, `frontend/app/view/agents/launchermodelpicker.tsx`

Goal: one call gives the dialog the model and every effort `~/.claude/settings.json` names. Nothing looks different yet.

Interface Task 2 relies on:

```go
// pkg/runroute/catalog.go
type ClaudeSettings struct {
	Model        string            // "model", trimmed
	EffortLevel  string            // top-level "effortLevel"
	ModelEfforts map[string]string // modelSettings.<model>.effortLevel, by model id as written
}
func ReadClaudeSettings() ClaudeSettings // zero value for no file, or one that does not parse
func ClaudeSettingsModel() string        // stays: ReadClaudeSettings().Model, for the catalog
```

```go
// pkg/wshrpc/wshrpctypes_jarvis.go: GetClaudeSettingsModelCommand becomes
GetClaudeSettingsCommand(ctx context.Context) (*CommandGetClaudeSettingsRtnData, error)
type CommandGetClaudeSettingsRtnData struct {
	Model        string            `json:"model,omitempty"`
	EffortLevel  string            `json:"effortlevel,omitempty"`
	ModelEfforts map[string]string `json:"modelefforts,omitempty"`
}
```

```ts
// launcherstore.ts: claudeSettingsModelAtom and loadClaudeSettingsModel become
export interface ClaudeSettings { model: string; effortLevel: string; modelEfforts: Record<string, string> }
export const claudeSettingsAtom: PrimitiveAtom<ClaudeSettings>
export async function loadClaudeSettings(): Promise<void>
// DEV only: window.__setClaudeSettings(s: ClaudeSettings | null) fills the atom and makes loadClaudeSettings keep it; null lets it read again
```

Steps:
1. Write `TestReadClaudeSettings` beside `TestClaudeSettingsModel`, with the same temp home. Cases: no file; a file that does
   not parse; `{"model":" claude-opus-5-5 ","effortLevel":"xhigh","modelSettings":{"claude-opus-5-5":{"effortLevel":"high"},"claude-sonnet-5-5":{"autoCompactWindow":1000000}}}`
   gives the trimmed model, `xhigh`, and a map with the one Opus entry; `"effortLevel":"ultra"` and `"max"` read as `""`
   (Claude Code saves only `low`, `medium`, `high`, `xhigh`); a `modelSettings` of the wrong type leaves the model readable.
   Decode `modelSettings` as `json.RawMessage` in a second step for that last case.
2. Run `go test ./pkg/runroute -run 'ClaudeSettings'` and see it fail (Windows: prefix `CGO_ENABLED=1 CC="zig cc -target x86_64-windows-gnu"`).
3. Write the code, run it again, see it pass.
4. Rename the command, run `task generate`, and fix its one caller in `launcherstore.ts` and the one reader in
   `launchermodelpicker.tsx`, which keeps its look: it reads `.model`.
5. A store test: a load that fails leaves an empty settings object, and the DEV seam's value survives a load.
   `npx vitest run frontend/app/view/agents/launcherstore.test.ts`.
6. Commit: `feat(launcher): read the saved effort of each Claude model from settings.json`.

### Task 2: The model label and its menu
**Files:** `frontend/app/view/agents/launchermodel.ts`, `frontend/app/view/agents/launchermodel.test.ts`, `frontend/app/view/agents/chatfootermodel.ts`, `frontend/app/view/agents/chatfootermodel.test.ts`, `frontend/app/view/agents/launchermodelpicker.tsx`, `frontend/app/view/agents/chatbubbledraftview.tsx`, `frontend/app/view/agents/chatbubblestore.ts`, `frontend/app/view/agents/chatbubblestore.test.ts`

Goal: `Opus 5.5 High ⌄` and the one menu of spec section 4, in the dialog's title row for now and in a board's draft window.
Runs after Task 1 and uses its `ClaudeSettings`.

Interface Task 4 relies on:

```ts
// chatfootermodel.ts
export function modelEffortLevels(id: string): EffortLevel[] | null   // [] takes none (Haiku 4.5); no xhigh for Opus 4.6 and Sonnet 4.6; null for a model the table does not know
export function modelDefaultEffort(id: string): EffortLevel | null    // medium: Fable 5.2, Opus 5.5, Sonnet 5.5, Haiku 5.5; xhigh: Opus 4.7; high: the other models with levels; null: Haiku 4.5, Mythos, unknown
// launchermodel.ts (launchModelLabel, defaultModelNote, launchEffortLabel and LAUNCH_MODELS go)
export interface LaunchBasis { settings: ClaudeSettings; session?: string } // session: the resumed session's SessionInfo.model ("" when it names none); left out for a new launch
export interface ModelRowModel { id: LaunchModel; label: string; note: string; on: boolean; digit?: number } // id is "default" only on "Claude Code decides"
export function modelRows(pick: LaunchModel, b: LaunchBasis): ModelRowModel[]
export function moreModelRows(pick: LaunchModel, b: LaunchBasis): ModelRowModel[]
export function ownEffort(pick: LaunchModel, b: LaunchBasis): EffortLevel | null      // spec section 4's three steps, for the picked model, else the basis one
export function launchEffort(effort: LaunchEffort, pick: LaunchModel, b: LaunchBasis): EffortLevel | null // the level the launch runs at: the pick, else ownEffort, lowered to what the model takes; null when it takes none
export function effortChoices(pick: LaunchModel, effort: LaunchEffort, b: LaunchBasis): { level: EffortLevel; label: string; title: string; on: boolean }[]
export function launchLabel(pick: LaunchModel, effort: LaunchEffort, b: LaunchBasis): { model: string; effort: string }
export function nextLaunchModel(pick: LaunchModel, b: LaunchBasis): LaunchModel // the rows of modelRows, in order, wrapping; no pick starts from the checked row
export function launchCommand(command: string, pick: LaunchModel, effort: LaunchEffort, b: LaunchBasis): string // the command with the flags the picks add
// launchermodelpicker.tsx
interface LaunchAccounts { choices: AccountChoice[]; current: string; active: string; projectOwn: string | null; label: string; onPick: (pick: string) => void }
LaunchModelPicker(props: { current; effort; open; session?: string; onModel?; onEffort?; onOpenChange?; chord?: string; above?: boolean; accounts?: LaunchAccounts }) // chordDrawn goes: the key is in the title only
```

`launchermodal.tsx` calls `nextLaunchModel(modelPick)`, passes `chordDrawn` and builds its command with `applyLaunchModel` and
`applyLaunchEffort` today. So this task compiles without editing the modal, give `nextLaunchModel`'s second parameter a default of
empty settings, keep `chordDrawn?` as an ignored prop, and keep both `applyLaunch*` exported; Task 4 moves the modal to `launchCommand`
and removes the first two.

Acceptance, each with a test first (`npx vitest run frontend/app/view/agents/launchermodel.test.ts frontend/app/view/agents/chatfootermodel.test.ts frontend/app/view/agents/chatbubblestore.test.ts`):
- `launchLabel` with no pick, for settings like the person's (model `claude-opus-5-5`, top-level `xhigh`, saved `high` for Opus
  5.5 and `xhigh` for Sonnet 5.5): `Opus 5.5` / `High`. Picking Sonnet 5.5: `Extra high`. Picking Fable 5.2: `Medium`, never the
  top-level key. Picking Opus 5 with no saved level: `Extra high`, from the top-level key.
- A picked level stays through a model change: High picked on Opus 5.5 reads `High` on Fable 5.2 and on Sonnet 5.5. On a model that
  does not take it, the label, the checked button and the flag are the highest level below it that the model takes (Extra high is
  `High` on Opus 4.6 and Sonnet 4.6, as Claude Code itself runs it), and back on Opus 5.5 it reads Extra high again. Haiku 4.5 shows
  no effort and sends no `--effort`. A saved or top-level `xhigh` is lowered the same way.
- The same settings on a resume whose session ran on Sonnet 5.5: with no pick, `Sonnet 5.5` / `Extra high`, its row noted `this session`
  and no row noted `settings.json`. A session with no model in its transcript shows what a new launch would.
- `launchCommand`, new launch: no pick adds nothing; the model `settings.json` names adds no `--model`, also when it is an alias there;
  a level equal to `ownEffort` adds no `--effort`; any other pick adds its flag; a flag already in the command wins; and when the
  command has its own `--model`, a picked level is always added, as picked. Resume: no pick adds nothing, every pick adds its flag (the
  `settings.json` model, the session's own model and the model's own level included) in place of the command's.
- `chatbubblestore.ts` builds the draft's command with `launchCommand` and `claudeSettingsAtom`, and its test covers a pick of the
  `settings.json` model (no flag) beside the existing ones.
- An alias, a `[1m]` id and a dated id (`claude-haiku-4-5-20251001`, as transcripts write it) in `model`, in `modelSettings` and in
  `session` find their model through `currentModelId`. A dated id does not match today: drop a trailing `-YYYYMMDD` in `modelKey`.
  With two keys for one model in `modelSettings`, the exact id wins.
- `modelRows`: the four models with digits 1–4; the one `settings.json` names has the note `settings.json` and is
  checked when nothing is picked; a settings or session model outside the four is a first row with no digit, its id as written when no
  list has it; no model at all gives a first row "Claude Code decides" with id `"default"`, whose effort is `null`, so the label shows
  no effort until a level is picked. No row or label holds the word "Default".
- `applyLaunchModel` and `applyLaunchEffort` keep their tests unchanged.
- `nextLaunchModel` walks the rows and wraps; from a More models pick it goes to the first row.
- The menu, top to bottom: Model rows, More models (submenu), a rule, the effort as one row of small buttons (Low, Med, High, Extra,
  Max; the full name and note in the title), a rule, Account (submenu; plain text with one account; nothing without one). The effort
  row is absent for a model with no levels. Selection is grey.
- **No pick closes the menu**: `pickLaunchModel`, the picker's own `pickModel` and `pickEffort` stop closing it, so the keys 1–4, which
  the modal sends through `pickLaunchModel`, keep it open too. Esc, a press outside, focus leaving, or the label closes it. Step `L-model`.
- The label: model in `text-primary`, effort in `text-muted`, title naming the key and the account.
- The draft window shows the same menu upward, without Account. Step `D-menu`, in `draft-model-menu`, opens it. `boards-chat` 7k still
  finds `[data-bubble-draft-model] [data-launcher-model]`.
- Motion: `PopoverReveal` from the label's corner, as today; picks have none.
- Commit: `feat(launcher): the model label names the model and its effort, and its menu stays open`.

### Task 3: The card and its slots
**Depends on:** none
**Files:** `frontend/app/view/agents/launchercard.tsx`, `frontend/app/view/agents/launcherrunfields.tsx`, `frontend/app/view/agents/launchertoolfields.tsx`, `frontend/app/view/agents/launcher.ts`, `frontend/app/view/agents/launcher.test.ts`

Goal: the pieces Tasks 4, 5 and 6 share exist and compile. The dialog does not use them yet and looks as before.

```tsx
// launchercard.tsx: the card every kind uses; the modal builds it once, so the Task editor never remounts
LauncherCard(props: {
    children: ReactNode;                    // the text, or what stands in its place
    status: StatusLine | null;
    tools?: ReactNode;                      // left of the button row: the agent's icons, Orchestrate's goal/plan switch
    blocker?: string;                       // muted words beside the button
    picker?: ReactNode;                     // the model label, agents only
    back?: ReactNode;
    primary: ReactNode;
    drop?: ...box.dropProps; dragging?: boolean;
})
// launcherrunfields.tsx
RunCardBody(props: { projectPath: string; goalRef: RefObject<HTMLTextAreaElement>; planRef: RefObject<HTMLInputElement> }) // goal box or plan path and table, with the Prototype chip
RunStartSwitch()                                                        // "A goal" / "A plan file"
RunRows(props: { projectPath: string; channelId: string | null })       // the rows under the card: models, Approvals, Workers at once, When
// launchertoolfields.tsx
ToolCardBody(props: ToolListProps & { atHome: boolean })                // the list at the left, the tool's text and command at the right
// launcher.ts
export interface StatusLine { tone: "error" | "warning"; kind: "error" | "held" | "ram"; text: string; title?: string }
export function statusLine(input: { error: string | null; held: { short: string; full: string } | null; ram: string | null }): StatusLine | null
```

- `statusLine`, test first in `launcher.test.ts`: an error wins over held, held over ram, and none gives null.
- `LauncherCard` is finished here from the boards `Main` and `LaunchError`: the body scrolls, the status line (`data-launcher-status`, and
  `data-launcher-footer` `held` or `error`; an error wraps) opens with `springReveal`, the button row never leaves the card, its blocker
  text truncates first and then the picker. Steps `L-main`, `L-error`.
- The four others are put together from the parts these files already have (`PlanPane`, the goal box, `StartRows`, `RunModels`,
  `RunApprovals`, `WhenRow`, `ToolList`, the About text), with today's look: Tasks 5 and 6 restyle them. `RunFields`, `RunColumn`,
  `ToolFields` and `ToolList` stay as they are, so the dialog still works. The low-RAM line is not in the new parts: it is a status line.
- `npx vitest run frontend/app/view/agents/launcher.test.ts`. Commit: `feat(launcher): the card and the slots the New dialog's kinds fill`.

### Task 4: The frame, the project list and the routes
**Depends on:** Task 2, Task 3
**Files:** `frontend/app/view/agents/launchermodal.tsx`, `frontend/app/view/agents/launcherprojects.tsx`, `frontend/app/view/agents/launchercard.tsx`, `frontend/app/view/agents/launcherroutes.tsx`, `frontend/app/view/agents/launcheragentfields.tsx`, `frontend/app/view/agents/launcherrows.tsx`, `frontend/app/view/agents/launcherstore.ts`, `frontend/app/view/agents/launcherstore.test.ts`, `frontend/app/view/agents/launchermodel.ts`, `frontend/app/view/agents/launchermodelpicker.tsx`, `frontend/app/view/agents/launcher.ts`, `frontend/app/view/agents/launcher.test.ts`

Goal: the whole dialog stands in the new frame and every kind can still be started. Spec sections 1–3, 5, 6, 9 and the Council card are
finished here. Runs go in through `RunCardBody`, `RunStartSwitch` and `RunRows`, a tool through `ToolCardBody`, a resume through
`ResumeList` (left column) and `LauncherPeekPane` (above the card) with the props they have today. Tasks 5 and 6 change the insides of
those at the same time: do not edit their files.

Steps:
1. Tests first in `launcher.test.ts`, `launcherKey`: ↑ ↓ move in the projects; → goes to the
   tool list when Tool is picked and does nothing otherwise; ← from the tool list goes back; ← → no longer move the pick; every other
   case keeps its test. Run, fail, write, pass.
2. Build the frame: `w-[min(780px,93vw)]`, `max-h-[86vh]`, a 226px left column, the right column of title row, card, agent row, route
   row. No footer bar and no header rule. Copy sizes and classes from the boards' markup, colors as theme tokens only.
3. `launcherprojects.tsx`: rows, live dots, "N more", No folder at the foot, the search box, the empty state, the dimmed state for a tool
   with its own folder. `projectChips` and its tests stay. The list scrolls inside the column; the picked row stays in view.
4. `launcheragentfields.tsx` fills `LauncherCard`: the text with its short placeholder and the old hint as its title; chips; branch row;
   command strip; the button row's icons. Flags and branches are popovers (decision 3).
5. `launcherroutes.tsx`: the agent chips, then Resume…, a rule and the four routes, or ‹ Agent first for another kind. Keys in titles only.
   Council's card holds its one text (board `Council`).
6. Move the model label into the card beside Launch and pass it `accounts`. Delete `AccountPicker` and `launcherAccountMenuAtom`
   (`launcherKey` loses `accountMenuOpen`). The title row names the account only when it is not `usualAccount`.
7. The modal builds one `LaunchBasis`: the settings, and the picked session's `model` while a session is being resumed. `withModel` becomes
   `launchCommand` with it, for Launch and for a held launch; the picker gets `session`; Alt+M calls `nextLaunchModel` with it.
8. Run `npx vitest run frontend/app/view/agents/launcher.test.ts frontend/app/view/agents/launcherstore.test.ts`, then `task check:ts`
   (about 2 minutes), then `npx eslint` and `npx prettier --check` on these files. Commit.

Acceptance:
- Each part looks like its board: `Main`, `Filled`, `FlagMenu`, `BranchList`, `CommandOpen`, `LaunchError`, `Held`, `Terminal`,
  `ProjectSearch`, `ManyProjects`, `NoProjects`. Steps `L-main`, `L-filled`, `L-flags`, `L-branch`, `L-command`, `L-error`, `P-held`,
  `L-terminal`, `L-search`, `L-many`, `E-empty`. `Council`: step `L-council`. `AccountMenu`, in the label's menu here: step `L-account`.
- `L-model` holds in the card too: the keys 1–4 and Alt+M change the label, and the menu stays open.
- A resume's label names the session's model, and picking the `settings.json` model there sends `--model`. Step `R-resume`.
- Resume… is off when this agent has no session in this project, and its title says "No session of this agent here yet". Step `R-off`.
- A tool that runs in its own folder dims the project list, with "Not used: <tool> runs in its own folder." over it. Step `T-own`.
- Low memory on a launch that is not held shows `newAgentRamWarning`'s words in the status line, in `warning`. Step `L-ram`.
- The branch field can still be typed in. An error wraps and keeps the task. "Pick a project" stands beside a button that is off.
- At 1100×700 the button row and the route row are inside the dialog for every kind; the list, the text or the rows scroll. Step `L-small`.
- With "Extra high" in the label, nothing in the card's button row overlaps or leaves the card, Back and Resume agent included: the
  blocker text truncates first, then the label. Step `R-tight`.
- Motion, from `motiontokens.ts`: the branch row, strip and status line use `springReveal`; popovers use `PopoverReveal`; another kind or
  the resume step fades its parts in with `viewFade`; the dialog's height rides `MOTION.spring` and is set at once under reduced
  motion. The Task editor stays mounted through all of it: caret and draft survive. Picking a row has no motion. Step `L-motion`.
- The Christmas hats sit on the agent chips and routes and the lights on the dialog's top edge, as before. Step `L-decor`.
- Commit: `feat(launcher): projects at the left, the task in a card with Launch inside it`.

### Task 5: Quick run and Orchestrate
**Depends on:** Task 3
**Files:** `frontend/app/view/agents/launcherrunfields.tsx`, `frontend/app/view/agents/launcherwhenrow.tsx`, `frontend/app/view/agents/routepicker.tsx`

Goal: spec section 8's runs, inside Task 3's `RunCardBody`, `RunStartSwitch` and `RunRows`. It runs beside Task 4, which puts them in the
dialog. `RunFields` and `RunColumn` stay until Task 7.

Acceptance:
- The goal box asks "What should it do?". Under the card, one labelled row each (label 112px wide): Model and When for a Quick run; the four
  models in two columns, Approvals with its note, Workers at once with its capacity warning, and When for Orchestrate. Boards `QuickRun`,
  `Orchestrate`. Steps `L-quick`, `L-orchestrate`.
- "A goal / A plan file" is in the card's foot. A plan file puts its path field and task table in the card, and the parser's error in
  the same place. Board `OrchestratePlan`. Step `L-plan`.
- When: three buttons, the Jarvis tag on the suggested one, the reason under them, the After list with ticks, shared files and a held
  run that cannot be ticked, or its one line when there is no run. The list opens with `springReveal`. `launcherwhen.ts` does not change.
  Boards `AfterRun`, `AfterRunEmpty`. Steps `W-after`, `W-after-empty`.
- `RoutePicker`: a full-width trigger in these rows; in its menu the selected row and the active filter chip are grey
  (`surface-selected`, `text-primary`), the check `text-primary`. Nothing else in it changes, and every other place that uses it
  still compiles. Board `RunModel`. Steps `L-runmodel`, and `RP-settings` for the menu outside the dialog.
- The Light reviewers row in `launcherrunfields.tsx` reads "Sonnet", not "Sonnet (default)". The other three places that say it keep it
  (decision 7). Step `L-orchestrate`.
- `npx vitest run frontend/app/view/agents/launcherwhen.test.ts`. Commit: `feat(launcher): a run's goal and choices in the new card`.

### Task 6: Resume and Tool
**Depends on:** Task 3 (the `ToolCardBody` it restyles)
**Files:** `frontend/app/view/agents/launcherresumelist.tsx`, `frontend/app/view/agents/launcherpeekpanel.tsx`, `frontend/app/view/agents/launchertoolfields.tsx`

Goal: spec section 7 and section 8's tools, inside `ResumeList`, `LauncherPeekPane` and Task 3's `ToolCardBody`, whose props do not change.
It runs beside Task 4, which puts them in the dialog. `ToolFields` stays until Task 7.

Acceptance:
- Resume: the session list in the left column (New session first, title and age per row, the search, older pages on scroll), the picked
  session's title, meta line and messages above the card with no box of their own. Board `Resume`. Step `R-resume`.
- "Reading…" only after `PEEK_READING_DELAY_MS`; the error line in `error`; the empty line as today. The scroll rules (newest first, older
  pages keep the place) do not change. Boards `ResumeReading`, `ResumeError`. Steps `K-reading`, `K-error`.
- An agent whose sessions have no messages to show (Codex) has the list, and the card at its normal height. Step `R-codex`.
- Tool: the lettered list at the card's left with "All tools in Setup" last; name, text, where it runs and the command at its right.
  Loading and error text stand in the list. Boards `Tool`, `ToolReading`, `ToolError`. Steps `T-tool`, `T-reading`, `T-error`.
- `npx vitest run frontend/app/view/agents/launcherpeek.test.ts frontend/app/view/agents/launcherresume.test.ts`.
  Commit: `feat(launcher): resume and tools in the new frame`.

### Task 7: Scenarios, docs and leftovers
**Depends on:** Task 4, Task 5, Task 6
**Files:** `frontend/app/view/agents/launcherrows.tsx`, `frontend/app/view/agents/launcherrunfields.tsx`, `frontend/app/view/agents/launchertoolfields.tsx`, `scripts/cdp/scenarios.mjs`, `scripts/cdp/scenarios-parked-launch.mjs`, `scripts/cdp/scenarios-run-start-choice.mjs`, `scripts/cdp/scenarios-session-search-launcher.mjs`, `scripts/cdp/scenarios-new-agent-background.mjs`, `scripts/cdp/scenarios-boards-chat.mjs`, `scripts/cdp/scenarios-chat-brainstorm-review.mjs`, `scripts/cdp/overlays-frost/agents.mjs`, `scripts/cdp/overlays-frost/menus.mjs`, `scripts/cdp/council/fixtures.mjs`, `scripts/cdp/council/sheet.mjs`, `scripts/cdp/council/tree.mjs`, `docs/keyboard-shortcuts.md`, `docs/guide/agent.md`, `CHANGELOG.md`

Goal: every board has a step that shows it, no scenario looks for a part that is gone, the docs say what the dialog does, and the
parts nothing imports any more (`RunFields`, `RunColumn`, `ToolFields` and what only they used) are deleted after a grep.

Steps to write or rewrite. Each takes a screenshot and checks what the table says. Seeds go back in the step that set them, or in teardown:

| Step | Scenario | Board | Checks |
|---|---|---|---|
| `L-main` | `launcher` | `Main` | list left of the card; primary button inside the card; label has a model and an effort; focus in the text |
| `L-filled` | `launcher` | `Filled` | chips, branch row, "draft restored" |
| `L-model` | `launcher` | `ModelMenu` | settings seeded with `__setClaudeSettings`; pick Sonnet 5.5: menu still open, label "Extra high"; pick Low: still open; no text "Default"; High picked, then Fable 5.2: the label still says High; Esc closes the menu, not the dialog; key 2 picks and keeps it open |
| `L-account` | `launcher` | `AccountMenu` | identity seeded as overlays-frost does; a pick shows the account in the title row; both put back |
| `L-flags`, `L-branch`, `L-command` | `launcher` | `FlagMenu`, `BranchList`, `CommandOpen` | popover inside the window; a tick keeps it open; the branch text can be typed |
| `L-error` | `launcher` | `LaunchError` | `data-launcher-status` holds the error and the task is kept |
| `L-ram` | `launcher` | `Held` (the same line, other words) | `installCapacityMock` with little free RAM and the machine set calm (`window.__arcMachineBusy`): `data-launcher-status` holds the line; mock removed |
| `L-decor` | `launcher` | `Main` | Christmas picked with the christmas-theme scenario's helpers: a `[data-rail-hat]` on every agent chip and route, `[data-christmas-lights]` on the dialog; the preset put back |
| `L-terminal`, `L-council` | `launcher` | `Terminal`, `Council` | no model label; card text |
| `L-search`, `L-many` | `launcher` | `ProjectSearch`, `ManyProjects` | filter count; nine digits, an older pick without one, "N more" (register ten temp projects, remove them in teardown) |
| `L-quick`, `L-runmodel`, `L-orchestrate`, `L-plan` | `launcher` | `QuickRun`, `RunModel`, `Orchestrate`, `OrchestratePlan` | rows under the card; the picker open; the table in the card |
| `L-motion` | `launcher` | `Motion` | the dialog's height read on frames after Resume… or Worktree passes through a value between its start and end; the Task editor is the same DOM node before and after |
| `L-small` | `launcher` | `Main` | at 1100×700, for each kind, the button row and route row are inside the dialog |
| `E-empty` | `launcher-empty` | `NoProjects` | Register a project; "Pick a project"; No folder turns Launch on |
| `R-resume`, `R-tight` | `launcher-resume` | `Resume` | the fixture session gets a reply from `claude-sonnet-5-5` and the settings name Opus 5.5: sessions left, Back and Resume agent in the card, label "Sonnet 5.5", its row noted "this session"; a pick of Opus 5.5 changes the label; with `xhigh` seeded, no two parts of the button row overlap |
| `R-off` | `launcher-resume` | `Main` | the project with no session: Resume… is off and its title says why |
| `R-codex` | `launcher-resume` | `Resume` (no messages) | two Codex sessions answered in the page for `getrecentsessions` (`RpcApi`'s mock client, as `installCapacityMock` does): list at the left, no message pane, the card as tall as for a new agent |
| `K-reading`, `K-error` | `launcher-session-peek` | `ResumeReading`, `ResumeError` | the line where the messages go |
| `T-tool`, `T-reading`, `T-error` | `tools-launcher` | `Tool`, `ToolReading`, `ToolError` | set `toolsStatusAtom` and `toolsErrorAtom` for the last two, then read the tools again |
| `T-own` | `tools-launcher` | `Tool` (list dimmed) | a user tool with its own `dir`, through `ttArrange`'s overrides: the project list is dimmed and says why |
| `W-after-empty` | `run-start-choice` | `AfterRunEmpty` | the one line, the button off |
| `W-after` | `run-start-choice-live` | `AfterRun` | a second run on the same file is seeded with `liveRunData`, so two can be ticked beside the held one: both ticked, "Queue after 2 runs", the held one cannot be ticked |
| `P-held` | `parked-launch` | `Held` | the amber line above the button row |
| `RP-settings` | `route-picker-flat` | `RunModel` (its menu, in Settings) | the selected row and the active filter chip are not accent; the check is there |
| `D-menu` | `draft-model-menu` | `ModelMenu` (no Account) | + on a board opens the draft; its label has a model and an effort; the menu opens above the label, inside the window, with no Account row and no text "Default"; a pick keeps it open and changes the label |

- `draft-model-menu` is a scenario of its own in `scenarios-boards-chat.mjs`, returned beside `boards-chat`. It reuses that file's arrange,
  stubs and teardown and has this one step; it sends nothing, so nothing launches.
- Old steps about chips in rows, the band under them, Alt keys drawn on chips, ← → in the projects and the title row's account are
  rewritten for the new layout or removed. A step that still holds keeps its number and text.
- `node --check` on every changed `.mjs`. Hand-formatted files: no prettier.
- `docs/keyboard-shortcuts.md`, "The New dialog": rewrite its text and table. It still describes three columns and the old Alt+M cycle.
- `docs/guide/agent.md` (Vietnamese): the New agent passage and the words of its picture, which still name a Start column.
- `CHANGELOG.md`, Changed: "New agent has a new look: projects in a list at the left, and the task in a card with Launch, the model and the
  effort inside it. The model menu stays open while you pick, and shows the effort you saved for each model."
- After the deletions: `task check:ts`, then `npx vitest run frontend/app/view/agents/launcher.test.ts`.
- Commit: `test(launcher): the New dialog's scenarios and docs follow the task card`.
