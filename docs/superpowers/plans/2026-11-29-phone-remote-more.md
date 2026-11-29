# Phone: new agent and a smooth chat

**Spec:** `docs/superpowers/specs/2026-11-29-phone-remote-more-design.md` (the "Builder's calls" below settle its "Left to the builder" list; tasks cite them by number)
**Verify:** `node scripts/verify.mjs ./pkg/remotemode/... ./pkg/jarvis ./pkg/wshrpc/wshserver ./cmd/remotepreview`
**Check:** `go vet ./pkg/remotemode/... ./pkg/jarvis ./cmd/remotepreview && npx vitest run pkg/remotemode/web`
**Final:** `node scripts/cdp/final-verify.mjs remote-phone remote-phone-new remote-phone-stream`
**Prototype:** D:\work\arcterm\.superpowers\design\phone-new-agent\project\Sheet.dc.html

Boards (same folder): `Main` and `Sheet`, `Sheet-notice`, `Sheet-failed`, `Empty` are each shown by a step of scenario
`remote-phone-new` (Task 8). The phone page is plain JS under `pkg/remotemode/web/static/` with vitest tests beside it in
`pkg/remotemode/web/`; it is not the cockpit, so no `task check:ts` and no Tailwind. Every string from the server or an
agent goes into the DOM as text (the `h()` helper), never as markup. Colors only from the `var(--color-…)` tokens
`phone.css` already uses (`tokens.css`, generated); no raw hex. No agent in this run runs CDP: Tasks 6 and 7 write the
code, Task 8 writes the scenario steps that show it and the `docs/hand-checks.md` lines for what only a real phone
shows, and the run's Final runs the scenarios. Never run prettier on `scripts/**/*.mjs`. Commits carry no attribution
trailer.

## Builder's calls

1. **wavesrv opens the agent itself** (Go), not by asking the open cockpit: the phone's owner is away from the desk, and
   the run-worker path already makes a tab, sets its meta and starts its process headless
   (`pkg/jarvis/runexec.go:355-466`). The new `jarvis.SpawnPlainAgent` reuses those seams but writes the block meta the
   desk's `buildLaunchMeta` writes (`frontend/app/view/agents/launch.ts:182-235`): no `ARC_RUN_AGENT`, no low priority,
   no `--dangerously-skip-permissions`, no run marks. The command is plain `claude`, as the cockpit's own launches use
   (`runtimeStartupCommand("claude")`); the desk dialog's per-machine command and flags live in the browser's storage
   and are not reachable from Go.
2. **Window:** the client's first window (`client.WindowIds[0]`), as `pkg/wshrpc/wshserver/wshserver_blocks.go:142-153`
   and `pkg/services/real.go:261-274` pick it. With none, the create fails with the Sheet-failed board's text:
   `arcterm has no window open on the PC. Open a window there, then press Start agent again.`
3. **A project not registered yet** is registered the way the desk's New project picker does it
   (`CreateProjectCommand`, `pkg/wshrpc/wshserver/wshserver_projects.go:39-80`, factored into a helper both call), which
   also makes its channel. When the picker's name is already registered at another path, the agent starts without
   registering (its tab still carries the name).
4. **Models** come from `runroute.ModelsForRuntime(ctx, "claude")` (`pkg/runroute/catalog.go:238`). A project's default
   is, in order: its channel's override route (`jarvis.OverrideFromMeta(ch).Route`) when its runtime is claude and it
   names a model; the app's preferred route (`harness:preferredruntime` = claude, `harness:preferredmodel`); the
   catalog's `Default` entry; else none picked (claude's own default, no `--model`).
5. **`GET /api/projects`** answers `{projects, models, quota}` in one call: the projects from `PickerProjects` with each
   one's default model, the model choices, and the quota line ("" when none).
6. **Quota line:** shown when the 5-hour window is at least 70% used and its reset is ahead:
   `5-hour window 72% used, resets at 18:40. This agent starts anyway.` (`claudequota.Get`). Informative only.
7. **Take after create:** `POST /api/agents/new` waits up to 60 s, trying `remoteTake` every second, for the new tab to
   be eligible (claude's control stream open), then marks it acted (`handMarkActed`). Past the wait it still answers
   200 with the tab and `taken: false`; the phone then offers **Open this agent** and never posts a second create.
8. **Only listed projects:** the create takes a path only when it is one `GET /api/projects` lists, so the phone cannot
   start an agent in an arbitrary folder. The goal is required and at most 16 KiB (`jarvis.maxInlinePromptBytes`, so it
   goes on the command line and claude titles the session from it).
9. **Chat item keys** are content signatures (`JSON.stringify` of the fields a row draws), and `drawPlan(oldKeys,
   newKeys)` keeps the longest common prefix and suffix: an append keeps every old node, a reply growing replaces only
   the last, an older page inserts above. The DOM order always equals the new list, so a repeated signature is never
   wrong, only less reused. No projector change and no per-line byte offsets.
10. **Scrolling:** the chat sets `overflow-anchor: none` on its body (with nodes kept, Chrome's own scroll anchoring
    would double the manual anchor). It follows the end only while the reader is within 48 px of it and no finger is
    down; a finger lifting at the end catches up. An older page that arrives while a finger is down waits, undrawn,
    until the finger lifts, then goes in above with the anchor kept, so a swipe never has `scrollTop` set under it.
    The next older page loads by itself once the reader is less than one screen (`clientHeight`) from the top.
11. **Asks in the chat:** a handed agent carries its block's oref (`HandedAgent.ORef`); while it is asking, the chat
    reads `/api/waiting` for the question with that oref. One question, single-select, with options (a Token burn card
    is one) is answered in the chat with a tap; any other ask keeps today's "Back to the list" link. An answer that
    goes through marks the handed tab acted, as an action does, so leaving the chat afterwards does not release it.
12. **The wire shapes** (Task 2 defines them in Go; Tasks 5 and 7 build on them without waiting for Go code):
    - `GET /api/projects` → 200 `{"projects":[{"name","path","lastactive":<unix ms>,"model":"<id or empty>"}],
      "models":[{"id","label"}],"quota":"<line or empty>"}`, arrays `[]` and never null; 500 `{"error":"<reason>"}`
      when the list cannot be read; 501 with no dep.
    - `POST /api/agents/new` with `{"path","goal","model"}` → 200 `{"tab":"<tab id>","taken":<bool>,"reason":"<why not
      taken, omitted when taken>"}`; 400 `{"error":"<what is wrong>"}` for a blank goal, a malformed body, an unlisted
      path or model, or a goal over 16 KiB; 500 `{"error":"not started","reason":"<why>"}` for a failed create; 501 with
      no dep.
    - `GET /api/waiting`'s `handed[]` rows gain `"oref":"block:<block id>"`.
13. **The sheet's project list loading** (spec "The sheet"): while `GET /api/projects` is in flight the Project section
    reads `Loading projects…`; a failure (network or non-200) reads `arcterm is not reachable.` with a **Try again**
    button that reads it again; an empty list reads `No projects yet. Run Claude Code in a folder at the desk once, and
    it shows here.` In all three, Start agent stays disabled and the Goal box is usable.

### Task 1: jarvis.SpawnPlainAgent: a plain claude agent tab from Go
**Depends on:** none
**Model:** sonnet
**Files:** `pkg/jarvis/plainagent.go`, `pkg/jarvis/plainagent_test.go`

Builder's call 1.
- `PlainAgentSpec{WorkspaceId, ProjectName, Cwd, Goal, Model string}`.
- `PlainAgentArgs(model, goal string) (args, baseArgs []string)`: `baseArgs` is `[]string{}` or `["--model", model]`;
  `args` is `baseArgs` then the trimmed goal, as `buildLaunchMeta` does for claude.
- `plainAgentBlockMeta(cwd string, args, baseArgs []string) waveobj.MetaMapType`: exactly `view: term`,
  `controller: cmd`, `cmd: claude`, `cmd:args`, `agent:baseargs` (non-nil), `cmd:shell: false`, `cmd:jwt: true`,
  `cmd:cwd`. A comment names `buildLaunchMeta` as the shape it mirrors.
- `var SpawnPlainAgent = func(ctx, spec) (tabId, blockId string, err error)`: refuse a blank goal, an empty cwd or
  workspace, and a goal over `maxInlinePromptBytes` (`goal is too long: N bytes, at most 16384`);
  `ensureClaudeDirTrusted(cwd)`; collect updates and flush them with `sendWorkerTabUpdates` as `SpawnRunWorker` does;
  `createWorkerTab(ctx, ws, projectName, false, false)`; remove the tab on any later failure (`deleteWorkerTab`); tab
  meta `session:agent: claude`, `session:project`; `persistWorkerBlockMeta`; `startWorkerController`; publish
  `initialWorkerStatusEvent(blockId, "claude", now)` so the roster lists it before its hooks report.
- Acceptance: `go test ./pkg/jarvis -run 'PlainAgent'` with `stubWorkerSpawn` (`runexec_test.go:319`) and a temp
  `claudeConfigPath` (`claudetrust_test.go:28`): the block meta equals the map above for no model and for `opus`; the
  tab meta; a failing persist removes the tab; a blank or over-long goal creates nothing.

### Task 2: remotemode: the new-agent types, hooks and Deps fields, and the oref on a handed agent
**Depends on:** none
**Model:** sonnet
**Files:** `pkg/remotemode/newagent.go`, `pkg/remotemode/newagent_test.go`, `pkg/remotemode/handler.go`, `pkg/remotemode/agents.go`, `pkg/remotemode/agents_test.go`, `pkg/remotemode/handler_test.go`

The small interface Tasks 3, 4 and 5 build on, so they start in parallel. Builder's calls 6, 12. No routes here.
- Types with the json tags of call 12: `ProjectChoice{Name "name", Path "path", LastActive int64 "lastactive", Model
  "model"}`, `ModelChoice{Id "id", Label "label"}`, `NewAgentOptions{Projects "projects", Models "models", Quota
  "quota"}`, `NewAgentRequest{Path "path", Goal "goal", Model "model"}`, `NewAgentResult{Tab "tab", Taken "taken",
  Reason "reason,omitempty"}`. `var ErrNewAgentInput = errors.New(...)`: a request the phone got wrong (a 400); any
  other error from a create is a failed create (a 500 with the error's text as `reason`).
- Hooks set by wshserver (as `AgentsHook` is), nil until set: `var ProjectsHook func(ctx context.Context)
  (NewAgentOptions, error)` and `var NewAgentHook func(ctx context.Context, req NewAgentRequest, projectName string)
  (tab string, err error)`; `projectName` is the listed project's name for `req.Path`.
- `Deps` fields, each with a comment in the style of the others: `Projects func(ctx context.Context) (NewAgentOptions,
  error)` and `NewAgent func(ctx context.Context, req NewAgentRequest) (NewAgentResult, error)` (a nil dep answers
  501; Task 3 adds the routes and wires both in `remoteDeps`).
- `NewAgentQuotaLine(fiveHourPct *float64, reset *int64, now time.Time, loc *time.Location) string` (call 6), pure:
  "" for nil inputs, under 70%, or a reset not ahead.
- `HandedAgent.ORef string "oref"` = `block:<BlockId>` ("" with no block), set in `handedAgent`
  (`pkg/remotemode/agents.go:103`); update the tests that compare `HandedAgent` values or their JSON
  (`handler_test.go:407-411`).
- Acceptance: `go test ./pkg/remotemode -run 'QuotaLine|HandedAgent|Handed'`: the quota line at 69/70/90% and with a
  past reset; the oref on a handed agent and in the waiting JSON; `go test ./pkg/remotemode` passes.

### Task 3: remotemode: the create and projects routes, the take after create, answers mark the take acted
**Depends on:** Task 2 (its types, hooks and Deps fields)
**Model:** sonnet
**Files:** `pkg/remotemode/newagent.go`, `pkg/remotemode/newagent_test.go`, `pkg/remotemode/handler.go`, `pkg/remotemode/handler_test.go`, `pkg/remotemode/remote.go`, `pkg/remotemode/take.go`, `pkg/remotemode/take_test.go`, `pkg/remotemode/waiting_test.go`

Builder's calls 5, 7, 8, 11, 12.
- `remoteNewAgent(ctx, req)`: reads `ProjectsHook` (nil: a failed create), refuses a path not listed or a model not
  listed (`""` allowed) with `ErrNewAgentInput`, calls `NewAgentHook` with the listed name, then the take loop of call
  7 (`newAgentTakeWait`, `newAgentTakePoll` as vars for tests; a refusal other than `ErrRefused` ends the loop with that
  reason; ctx end stops it). `remoteProjects(ctx)` calls `ProjectsHook`.
- Routes `GET /api/projects` and `POST /api/agents/new` (behind `handlerPost`), answering exactly as call 12, wired in
  `remoteDeps` (`Projects: remoteProjects`, `NewAgent: remoteNewAgent`). The handler refuses a blank goal and a goal
  over 16 KiB with 400 before calling the dep.
- An answer that `remoteAnswer` delivers marks acted the handed tab whose agent's block is the oref's
  (`handMarkActedBlock(blockId)` in `take.go`, beside `handMarkActed`), so leaving the chat after an inline answer does
  not release the take (call 11).
- `waiting_test.go`: a held ask whose question is `tokengate.Question(...)` comes out of `BuildWaiting` with header
  `Token burn` and its four options in order (Allow, Allow this turn, Allow this session, Don't spawn).
- Acceptance: `go test ./pkg/remotemode` covers: a listed path starts and is taken and acted (leaving does not release
  it); an unlisted path and an unknown model are 400 and call no hook; a create error is 500 with the reason; a tab that
  never becomes eligible answers `taken: false` with the tab after the (shortened) wait and calls the create once; a
  cross-origin or non-JSON post is refused; a failing projects hook is 500 `{error}`; the projects answer with empty
  lists has `[]`; an answer delivered for a handed tab's oref marks it acted and a release afterwards keeps it.

### Task 4: wshserver: the projects and new-agent hooks
**Depends on:** Task 1 (calls SpawnPlainAgent and PlainAgentArgs), Task 2 (implements its ProjectsHook and NewAgentHook)
**Model:** sonnet
**Files:** `pkg/wshrpc/wshserver/wshserver_remotenewagent.go`, `pkg/wshrpc/wshserver/wshserver_remotenewagent_test.go`, `pkg/wshrpc/wshserver/wshserver_projects.go`, `pkg/wshrpc/wshserver/wshserver_agents.go`, `cmd/server/main-server.go`

Builder's calls 2–4, 6.
- One helper for the picker list (`ScanClaudeProjectsCommand`'s `PickerProjects` call with its skip dirs), used by both.
- `RemoteProjects(ctx) (remotemode.NewAgentOptions, error)`: the picker list; each project's default model by call 4
  (a pure `projectDefaultModel(route *waveobj.RoutePin, prefRuntime, prefModel string, catalog []runroute.ModelEntry)`);
  `modelChoices(catalog)` (aliases in catalog order, label capitalized, a `Default` id not among them listed first with
  the id as its label, no duplicates); the quota line from `claudequota.Get` through `remotemode.NewAgentQuotaLine`.
- `RemoteNewAgent(ctx, req, projectName)`: the workspace of call 2; register the project by call 3 through the helper
  factored out of `CreateProjectCommand`; run `agentsync.Apply(defaultPaths(), false)` and only log a failure (the desk
  shows it as a warning and launches anyway); `jarvis.SpawnPlainAgent`; return the tab id.
- `main-server.go`: set both hooks beside `remotemode.AgentsHook`.
- Acceptance: `go test ./pkg/wshrpc/wshserver -run 'RemoteProjects|RemoteNewAgent|ProjectDefaultModel|ModelChoices'`:
  each rung of call 4; model choices from a fixture catalog; no window gives the call 2 text; a create with
  `SpawnPlainAgent` stubbed gets the args for the picked model and the project's path as cwd.

### Task 5: remotepreview: fixtures for the sheet, a streaming chat and asks in the chat
**Depends on:** Task 2 (fills its Deps.Projects, Deps.NewAgent and HandedAgent.ORef)
**Model:** sonnet
**Files:** `cmd/remotepreview/main.go`, `cmd/remotepreview/main_test.go`

What Task 8's scenarios drive; keep `main`, `empty` and `input` as they are for `remote-phone`. Answers follow call 12
(the routes land in Task 3; this task fills the deps and tests them directly).
- Projects in every fixture, newest first, 13 in all: `arcterm` (2 min ago, model opus), `cuscofi-app` (yesterday,
  sonnet), `template` (3 days ago), `oki_backend_public` (Nov 2), `arcterm-vault` (Nov 6), then `api-gateway`,
  `docs-site`, `mobile-app`, `notes`, `infra`, `billing`, `design-kit`, `scratch` (none contains `arc`); models opus,
  sonnet, haiku. Fixture `quota` is `main` plus the quota line `5-hour window 72% used, resets at 18:40. This agent
  starts anyway.` Fixture `noprojects` is `main` with an empty project list; fixture `projectsdown` is `main` whose
  projects dep fails (`arcterm is not reachable.` on the sheet).
- The fake create waits 600 ms (so `Starting…` can be seen), then records `newagent` with the request
  `{path, goal, model}`. `cuscofi-app` fails with the call 2 text; `template` creates `fx-new-late`, answers
  `taken: false` with a reason, and lists that tab as takeable; any other creates `fx-new-<n>`, hands it over as a phone
  take already acted on (`phone-chat.jsonl` as its transcript) and answers `taken: true`.
- Fixture `chat`: a takeable listed agent `fx-stream` (lab-notes.jsonl) whose first connection's backlog leaves out the
  last 12 lines and then sends them one per 800 ms (a reconnect resumes at `from` as now); a handed agent `fx-asking`
  in state asking, oref `block:fx-asking`, with a pending question built by `tokengate.Question` in the waiting list;
  and a handed agent `fx-asking-gone` (oref `block:fx-asking-gone`, the same kind of question) whose answer the fake
  refuses with `ErrAskGone` (409).
- Update the file's header comment (fixtures and record lines).
- Acceptance: `go test ./cmd/remotepreview` covers the three create outcomes, the `quota`, `noprojects`,
  `projectsdown` and `chat` fixtures, the gone answer, and the stream sending the held lines after the backlog.

### Task 6: The chat draws only what changed, loads older messages by itself, and answers asks
**Depends on:** none
**Model:** sonnet
**Files:** `pkg/remotemode/web/static/chat.js`, `pkg/remotemode/web/static/chatmodel.js`, `pkg/remotemode/web/chatmodel.test.js`

Builder's calls 9–12. Shown by `remote-phone-stream` steps 1–8 (Task 8). No CSS edit: `phone.css` belongs to Task 7.
- `chatmodel.js`: `chatItems(entries, prevTrees, nextTrees)` gives each item a `key` (call 9) and a reply its `text`;
  a reply's tree comes from `prevTrees` when its text is there, else `replyTree`, and lands in `nextTrees`.
  `drawPlan(oldKeys, newKeys)` returns `{ head, tail }` (non-overlapping common prefix and suffix lengths).
  `chatAskCard(waiting, agent)` returns the question for `agent.oref` and whether it is answered inline (call 11), or
  null. `composerFor(agent, { askInline })`: the asking note reads `Asking you · pick an answer above` with an inline
  card, as now without. Export `ASK_GONE_NOTICE` with the same text as `phone.js`'s `GONE_NOTICE` (`phone.js:38`), with
  a comment naming it.
- `chat.js`: the body keeps `[earlier line?] + item nodes + [permission or ask card?] + [notice?]` as direct children
  (the scenarios read `[data-chat-body]`'s children); only item nodes go through `drawPlan`; the extra rows are swapped
  in place. A live action row's draw key adds `|live`. No `body.replaceChildren` of the items. Scrolling by call 10:
  touch listeners (passive) on the body, `overflow-anchor: none` set from JS, the held older page drawn on touchend,
  `TOP_PX` replaced by `clientHeight`.
- The ask card (`[data-chat-ask]`), built with the permission card's existing `.perm` and `.option` classes: header
  chip, the question's paragraphs as text, one button per option (`[data-chat-ask-option]`, label and description); a
  tap posts `/api/answer` with `buildAnswers` from `model.js`; 200 shows `Sent` until the next agent event, 409
  `ASK_GONE_NOTICE` as the notice, any other failure (network included) the chat's send-error line. `/api/waiting` is
  read on each agent event that is asking and not on a timer.
- Acceptance: `npx vitest run pkg/remotemode/web/chatmodel.test.js`: keys equal across two projections of the same
  lines; `drawPlan` for append, last item grown, older page prepended, a reconnect resending nothing new (all kept),
  and a list with repeated keys; reply trees reused for unchanged text; `chatAskCard` inline for a Token burn ask, not
  inline for two questions or multiselect, null for another oref; `composerFor`'s asking note with and without an inline
  card. `npx vitest run pkg/remotemode/web` passes.

### Task 7: The New agent sheet on the phone page
**Depends on:** none
**Model:** sonnet
**Files:** `pkg/remotemode/web/static/phone.js`, `pkg/remotemode/web/static/phone.css`, `pkg/remotemode/web/static/newagentmodel.js`, `pkg/remotemode/web/newagentmodel.test.js`, `pkg/remotemode/web/static/sw.js`

Spec "The sheet" and "Start", boards `Main`, `Sheet`, `Sheet-notice`, `Sheet-failed`, `Empty`; the answers it reads are
call 12's shapes, the loading states call 13. Shown by `remote-phone-new` steps 1–12 (Task 8).
- `newagentmodel.js` (pure): `filterProjects(projects, query)` (name, case-insensitive); `visibleProjects(list,
  pickedPath, expanded)` → `{ rows, more }` with 4 rows before `Show N more`, the picked one always shown;
  `modelFor(project, models)`; `modelCaption(project, models)` (`arcterm's saved route is Opus.`, "" with none);
  `projectAge(ts, now)` (`2 min ago`, `yesterday`, `3 days ago`, `Nov 2`); `canStart(sheet)`;
  `startOutcome(status, body)` → `{ kind: "taken" | "open" | "failed", tab, message }`, a network failure reading
  `arcterm is not reachable. Try again.`; `projectsState(status, body)` → `{ kind: "ready" | "empty" | "failed",
  options }` for call 13.
- `sw.js`: add `/newagentmodel.js` to `SHELL` (`sw.js:5-20`), so the page still loads offline and draws Unreachable.
- `phone.js`: a `+ New` button (`[data-new-agent]`) at the right of the Agents heading; a `New agent` button
  (`[data-new-agent]`) under the empty view's text, above Computer, and in the main view above Computer when it lists
  no agents. The sheet (`[data-new-sheet]`, `role="dialog"`, `aria-label="New agent"`) is a sibling of `#app`, so the
  list stays behind it; `refresh()` and `reloadIfOutdated()` leave the page alone while it is open. Layout, labels and
  placeholders as the `Sheet` board: Close (44 px), Project (filter `type="search"`, radio rows with a check on the
  picked one and the age on the right, `Show N more`, and call 13's three states with **Try again**), Goal
  (`rows="4"`, `What should the agent do?`), Model (radio buttons in a 3-column grid, picked one
  `--color-surface-selected`, caption), the quota line (`Sheet-notice`), the failure block (`role="alert"`, `The agent
  did not start.` and the reason, `Sheet-failed`), and **Start agent** (the page's only accent button; `Starting…` and
  disabled while it waits). On `taken` the sheet closes and `#agent/<tab>` opens; on `open` the button becomes **Open
  this agent**, which runs the existing `takeAgent(tab)`; on `failed` the sheet stays with the goal kept. Escape, the
  scrim and Close close it.
- Motion (CSS transitions; the phone page has no `springReveal`): the sheet slides up from below and the scrim fades
  in; closing reverses from where it is (a close mid-open goes back down from there) and removes the nodes on
  `transitionend`, at once under `prefers-reduced-motion: reduce`.
- Acceptance: `npx vitest run pkg/remotemode/web/newagentmodel.test.js` covers every helper (filter, 3/4/13 projects
  with and without expanded, a picked row beyond the fourth, each `startOutcome` and `projectsState` kind). `npx vitest
  run pkg/remotemode/web` passes.

### Task 8: Scenarios, changelog and hand checks
**Depends on:** Task 3 (the routes the fixtures answer through), Task 5 (the fixtures it drives), Task 6 (the chat it checks), Task 7 (the sheet it checks)
**Model:** sonnet
**Files:** `scripts/cdp/scenarios-remote.mjs`, `CHANGELOG.md`, `docs/hand-checks.md`, `pkg/remotemode/web/static/tokens.css`

No CDP here: write the steps by reading the page code and the fixtures; the run's Final runs them.
- `remote-phone-new` (built like `remote-phone`: `go build ./cmd/remotepreview`, headless Chrome at 390×844), a step and
  a shot each: 1. `main`: `+ New` at the right of Agents (board `Main`). 2. The sheet after its slide: four rows and
  `Show 9 more`, arcterm checked, Opus picked, `arcterm's saved route is Opus.`, Start agent disabled until a goal is
  typed (board `Sheet`). 3. `Show 9 more` pressed: 13 rows. 4. `quota` fixture, filter `arc`: arcterm and
  arcterm-vault only, the quota line (board `Sheet-notice`). 5. cuscofi-app with a goal: Start agent reads `Starting…`
  and is disabled right after the press; then `The agent did not start.` and the call 2 text, the goal kept, one
  `newagent` record with model sonnet (board `Sheet-failed`). 6. arcterm, Sonnet, Start: the chat opens on `fx-new-1`,
  the `newagent` record's model is `sonnet`, and Back records no `release`. 7. template: **Open this agent**, one
  `newagent` record; pressing it records one `take` of `fx-new-late` and opens its chat. 8. Close pressed mid-slide:
  the sheet is gone and the list unchanged. 9. With `prefers-reduced-motion: reduce` emulated, Close removes
  `[data-new-sheet]` at once (no `transitionend` wait). 10. `noprojects`: `No projects yet…`, Start agent disabled.
  11. `projectsdown`: `arcterm is not reachable.` and **Try again**; pressing it reads `/api/projects` again. 12.
  `empty`: `New agent` under the blank text, above Computer (board `Empty`). Then `captureWhatsnewShot(page,
  "phone-new-agent", { selector: "[data-new-sheet]", root: PHONE_REPO })` (`scripts/cdp/whatsnewshot.mjs`) on the
  step 2 sheet.
- `remote-phone-stream` on fixture `chat`: 1. open `fx-stream`, scroll to the middle, tag the item nodes; after three
  appends every tagged node is still connected and `scrollTop` moved by at most 1 px. 2. at the end, an append keeps
  the end in view. 3. a touchstart at the end, an append: `scrollTop` unchanged; touchend: at the end. 4. scroll to
  half a screen from the top: one `transcript` record, and the item that was on top is still in view once it lands.
  5. open `fx-asking`: the card with header `Token burn` and its four options, and the composer note `Asking you · pick
  an answer above`. 6. tap Allow: an `answer` record with index 0 for `block:fx-asking`, and the card reads Sent.
  7. open `fx-asking-gone`, tap Allow: the notice reads the gone text. 8. open `fx-asking` again with the page offline
  (`page.setOfflineMode(true)`), tap Allow: the send-error line shows; back online after.
- `remote-phone`: read its steps that count buttons or sections (step 1's sections) or depend on when the older page
  loads (step 13's load at the top), and change the expectations the new `+ New` and the within-a-screen load predict,
  by inspection; say which in the commit message. The Final runs it; a failure of anything else is a bug in Task 6 or 7.
- `task sync:remoteweb` once; commit what it changes (likely nothing; drop `tokens.css` from the commit if unchanged).
- `CHANGELOG.md` Unreleased `Added`: one line for the user, e.g. "Start a new agent from the phone page: pick a
  project, type a goal, pick a model, and chat with it there. The phone chat no longer jumps while an agent streams,
  loads older messages as you scroll up, and answers a Token burn card in place." with `<!-- big -->` and
  `<!-- shot: none -->` (the shot is written only by the Final's `captureWhatsnewShot`; a hand check swaps it in).
- `docs/hand-checks.md`: under the landing day's `## YYYY-MM-DD` heading (the file's header says where), `- [ ]
  (arcterm) …` lines, each with what to do, what to see and the commit: commit
  `public/whatsnew/1.14.0-phone-new-agent.webp` from the Final's capture and change the line's `shot: none` to it; and
  for a real phone over the tunnel: a new agent starts in its project and the desk shows its tab with **On phone · Take
  back**; the sheet's slide on iOS Safari; an older page landing during a momentum scroll on iOS; a real Token burn card
  reaching the chat and Allow letting the spawn run.
- Acceptance: `npx vitest run frontend/app/cockpit/whatsnew.test.ts` passes with the new line; `node --check
  scripts/cdp/scenarios-remote.mjs`; `node scripts/cdp/final-verify.mjs remote-phone remote-phone-new
  remote-phone-stream` is the run's Final.
