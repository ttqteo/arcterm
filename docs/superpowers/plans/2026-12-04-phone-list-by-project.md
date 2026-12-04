# Phone list by project, a question answered in its agent's row

**Effort:** effort:e6cc6bed-4af4-40ca-897f-3fcddc3e8ba2
**Spec:** `docs/superpowers/specs/2026-12-04-phone-list-by-project-design.md`
**Verify:** `node scripts/verify.mjs ./pkg/remotemode/... ./pkg/jarvis ./cmd/remotepreview/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs remote-phone remote-phone-new remote-phone-stream remote-hand`

Main keeps hand-over: an agent row is one of three kinds (handed, takeable, listed), and only a handed agent's row
answers a permission prompt. Kael's 2ed7c8004 (`git show 2ed7c8004`, on `kael/main`) built a version on a model with
no hand-over; its `pkg/remotemode/list.go` join and ordering, its `AskORef` and its in-row question block are worth
reading, but its `PhoneList` answer that replaces `questions/handed/agents/runs`, its rows that always open the chat,
and its initiative rows are not taken (spec "Not in scope"). Go tests on Windows need
`CGO_ENABLED=1 CC="zig cc -target x86_64-windows-gnu"`. Phone JS tests run with `npx vitest run pkg/remotemode/web/<file>`.

The `/api/waiting` additions every task codes against (spec "Joining a question to its agent"), exactly:
`"projects": [{"project": "<name>", "rows": [row]}]` and `"orphans": [WaitingQuestion]`, both always arrays; a row is
`{"kind": "handed"|"takeable"|"listed", "handed"?: HandedAgent, "agent"?: ListedAgent, "question"?: WaitingQuestion}`
(`handed` on a handed row, `agent` on the others, absent fields omitted); `ListedAgent` gains `"oref"`.

### Task 1: An escalated question is a question
**Depends on:** none
**Chunk:** Phone list grouped by project, a question answered in its agent's row
**Files:** `pkg/wshrpc/wshrpctypes_channels.go`, `pkg/jarvis/attention.go`, `pkg/jarvis/attention_ask_test.go`, `pkg/remotemode/waiting.go`, `pkg/remotemode/waiting_test.go`, `pkg/remotemode/pusher.go`, `pkg/remotemode/pusher_test.go`, `frontend/types/gotypes.d.ts`
Spec "Escalated questions".
- `wshrpc.AttentionItem` gains `AskORef string \`json:"askoref,omitempty"\``. `BuildAttention` (`pkg/jarvis/attention.go:330-365`; the escalation cards already carry `card.AskORef`, `:344`) sets it on every `ask` item (the asking block's oref) and on each `escalation` item whose card names an ask. Run `task generate` (never hand-edit `gotypes.d.ts`).
- `BuildWaiting` (`pkg/remotemode/waiting.go:65`): an `escalation` item whose `AskORef` has a pending ask in the registry list becomes a `WaitingQuestion` for that ask (as an `ask:` item would), not a Shown row; its `Key` is `"ask:" + AskORef`. An escalation with no pending ask stays Shown.
- `pusher.go`: a question's push id stays `Key + "\0" + AskId` (`:60-62`), so an ask that escalates keeps its id and does not buzz again. Prove it in `pusher_test.go`.
- New tests, named so the acceptance commands select them: `TestAskItemCarriesAskORef`, `TestEscalationCarriesAskORef` (jarvis); `TestWaitingEscalationWithPendingAskIsAQuestion`, `TestWaitingEscalationWithoutAskStaysShown` (waiting); `TestPushEscalatedAskDoesNotBuzzAgain` (pusher).
- Acceptance: `go test ./pkg/jarvis -run 'AskORef'`, `go test ./pkg/remotemode -run 'Escalat'`.

### Task 2: The server joins questions to agents and groups by project
**Depends on:** Task 1 (both edit `pkg/remotemode/waiting.go`; nothing else of Task 1 is used)
**Chunk:** Phone list grouped by project, a question answered in its agent's row
**Files:** `pkg/remotemode/list.go`, `pkg/remotemode/list_test.go`, `pkg/remotemode/agents.go`, `pkg/remotemode/waiting.go`, `pkg/remotemode/handler.go`, `pkg/remotemode/handler_test.go`
Spec "The list" (Order, Which project, Joining).
- `ListedAgent` (`agents.go:136`) gains `ORef string \`json:"oref"\`` = `"block:"+BlockId` ("" with no block), set in `BuildAgentList` (`agents.go:220`) as `handedAgent` does (`agents.go:113`).
- New `list.go`: `ListProject{Project string \`json:"project"\`; Rows []ListRow \`json:"rows"\`}`, `ListRow{Kind string \`json:"kind"\`; Handed *HandedAgent \`json:"handed,omitempty"\`; Agent *ListedAgent \`json:"agent,omitempty"\`; Question *WaitingQuestion \`json:"question,omitempty"\`}` (the wire shape above), and pure `BuildList(questions []WaitingQuestion, handed []HandedAgent, agents []ListedAgent) (projects []ListProject, orphans []WaitingQuestion)`. Kind: `handed` for a handed agent, else `takeable` when `ListedAgent.Takeable`, else `listed`. A listed agent that is also handed (same tab) appears once, as handed. Join by oref; a joined question takes the agent's project; rows ordered by `listedStateOrder` (`agents.go:171`), longest wait, name; groups by their first row in that order, then project name. A handed agent's state for ordering is its `State`.
- `WaitingList` gains `Projects []ListProject \`json:"projects"\`` and `Orphans []WaitingQuestion \`json:"orphans"\`` (always arrays, never null); `handleWaiting` (`handler.go:164-208`) fills them from what it already gathered. `questions`, `handed`, `agents`, `runs` stay exactly as they are (the chat's `readAsk` and New agent read them).
- Acceptance: `go test ./pkg/remotemode -run 'List|Waiting|Handler'`: join (handed and listed), orphan, handed-wins dedupe, joined question takes the agent's project, row order, group order, kind from Takeable; `/api/waiting` carries `projects` and `orphans` as arrays (empty ones too) and still every question in `questions`.

### Task 3: The phone draws the project list
**Depends on:** none
**Chunk:** Phone list grouped by project, a question answered in its agent's row
**Files:** `pkg/remotemode/web/static/phone.js`, `pkg/remotemode/web/static/model.js`, `pkg/remotemode/web/model.test.js`, `pkg/remotemode/web/static/chatmodel.js`, `pkg/remotemode/web/chatmodel.test.js`, `pkg/remotemode/web/static/phone.css`
Codes against the wire shape above, not against Task 2; Task 5's scenarios show it once Tasks 2 and 4 land. Spec "A row", "The question in the row", "A permission prompt in the row", "Keeping the reader's place". Reads from `/api/waiting` only `projects[].project`, `projects[].rows[].{kind, handed, agent, question}`, `orphans`, `shown`, `runs`; `questions`/`handed`/`agents` stay for the header counts and the chat.
- `mainView` (`phone.js:705`): sections become Questions (from `orphans`, drawn by `questionCard` as today), one `<section data-phone-project="<name>" aria-label="<name>">` per `projects` entry (an `h2` with the project name, then its rows), Waiting at the desk (`shownRow`; still "Held runs" when every item is held, as today), Runs, then `newAgentButton()` (`phone.js:1022`) always, then Computer and the off footer. The Handed over and Agents sections go, and so does `plusNewButton` (`phone.js:1007`) with its CSS. The empty/main choice (`model.js:40-46`) reads `orphans`, `projects`, `shown`, `runs`.
- A row is a wrapper (`data-phone-row-kind="<kind>"`) holding a head and, outside the head, an optional block. The head is today's element: `handedRow` (handed, marked "On phone", tap opens `#agent/<tab>`), `agentRow` takeable (tap `takeAgent`, refusal on the row) or muted, keeping its `data-handed-row` / `data-agent-row` and every child the scenarios read (`.meta-agent`, `.state-chip`, `.agent-line`, `.meta-project`, `.lead-dot`, `[data-take-error]`). No button is nested in another.
- The question block (`data-row-question="<oref>"`, not the `.card` class, which stays the Questions section's): header and question text. When the inline predicate holds (the one `chatAskCard`, `chatmodel.js:256`, uses: export it from `chatmodel.js` and use it in both; do not write a second), option buttons (`data-row-option`) post `/api/answer` as `sendAnswer` (`phone.js:945`) does, options disabled while posting, list refresh on success, `GONE_NOTICE` in the row (`data-row-notice`) on 409; otherwise an Answer button (`data-row-answer`) opens `answerView` (`phone.js:846`). A double-tap guard ignores a press while one posts.
- A handed agent in the permission state draws Approve and Deny (`data-row-approve`, `data-row-deny`) in its block, posting `/api/agents/<tab>/approve|deny` with `{permid: handed.permid}` (as `chat.js` does since 6e852ca4e); a 409 shows its reason in the row (`data-row-notice`) and refreshes. Takeable and listed rows only show the prompt's line.
- The header (`needYouTitle`, `countsLine`) is unchanged (spec "The header").
- The scroll offset survives a refresh redraw; a notice stays on its row while the row exists.
- Styles in `phone.css` from the page's tokens only (`tokens.css`); no raw colours.
- Acceptance: `npx vitest run pkg/remotemode/web/model.test.js pkg/remotemode/web/chatmodel.test.js` (the exported predicate, the empty/main choice from `orphans`/`projects`, any pure helper you add). In the app, Task 5's `remote-phone` steps show: the section list, an option answered in its row, the Answer button, the 409 notice in a row, Approve on a handed row reaching the preview, and the scroll offset kept across a poll.

### Task 4: Preview fixture with agents that own their questions
**Depends on:** Task 2 (its fixture is served through BuildList and ListedAgent.ORef)
**Chunk:** Phone list grouped by project, a question answered in its agent's row
**Files:** `cmd/remotepreview/main.go`, `cmd/remotepreview/main_test.go`
- `fixtureAgents` (`cmd/remotepreview/main.go:841`) sets `ORef: blockORef(tab)` on every listed agent, as `fixtureHanded` does for hand-overs.
- `main` and its variants (`mainBased`) keep their questions, hand-overs, agents, runs and Shown exactly: none of their three questions (`fx-remote-port`, `fx-remote-checks`, `withdrawnORef`) has a listed agent, so all three stay orphans and the existing `remote-phone`, `remote-phone-new` steps that count `.card` keep their numbers.
- New fixture `joined` (a `fixtureJoined` const, listed in `-fixture`'s help, the package comment and `fixtureList`'s error; `mainBased` includes it so hand-overs, runs and Shown are main's): `fixtureAgents` adds three asking, takeable claude agents whose tabs own main's questions: `fx-remote-port` (project `waveterm`, single-select), `fx-remote-checks` (project `waveterm`, two questions, so Answer), `fx-remote-withdrawn` (project `arc_vault`, single-select whose answer is always gone); and `fixtureList` adds one orphan question on `block:fx-run-worker-ask` (source "run worker", project `waveterm`, one single-select question). Its handed `fx-siem-deploy` stays in the permission state.
- `answer` (`:673`): on success, a listed agent whose oref is the answered question's moves to `PhoneWorking`, so its row loses the question and its asking chip.
- `main_test.go`: tests that list fixtures or their orefs follow (`TestFixtureAgents` `:311`, `TestFixtureHandedORefs` `:1176`, `TestFixtureFlags` `:1206`); add `TestFixtureJoined` (each question but the orphan has its agent by oref; served `/api/waiting` puts them in rows, the orphan in `orphans`) and an answer case (the agent moves to working).
- Acceptance: `go test ./cmd/remotepreview/...`.

### Task 5: Scenarios, docs and changelog
**Depends on:** Task 3 (its steps read the rows Task 3 draws), Task 4 (its steps open the fixtures Task 4 builds)
**Chunk:** Phone list grouped by project, a question answered in its agent's row
**Files:** `scripts/cdp/scenarios-remote.mjs`, `docs/remote-phone.md`, `docs/hand-checks-9.md`, `docs/hand-checks.md`, `CHANGELOG.md`
- `remote-phone` (`scripts/cdp/scenarios-remote.mjs:568`), on `main`: step 1's section list (`:627`) becomes Questions, the project groups in `list.projects` order, Held runs, Runs, Computer, and each fixture agent sits in its project's group once; the scroll targets that name the old sections (`:605` Handed over, `:647` Agents) aim at the groups holding the same rows. `PHONE_READ` (`:360`) also reads `data-phone-project`, `data-phone-row-kind` and the row blocks. Steps counting `.card` or `[data-handed-row]` (`:597`, `:704`, `:838`, `:869`, `:927`, `:950`, `:1096`, `:1183`) keep their numbers on the unchanged main fixture; check each still passes.
- New `remote-phone` steps at its end, on a preview restarted on `joined` (count records relative to before each press): the port question is drawn in `fx-remote-port`'s row; tapping an option records one `answer` and the row loses its question; shot. The checks row shows Answer, which opens the answer view. The withdrawn row's option shows the gone notice in that row. `fx-siem-deploy`'s row shows On phone, Approve and Deny; pressing Approve records one `input` `{tab: "fx-siem-deploy", action: "approve"}`; shot. The orphan sits in Questions as a `.card`. Scroll the list to a set offset, wait past one poll (`REFRESH_MS`, 10 s, `phone.js:39`), the offset is unchanged within 2 px.
- `remote-phone-new` (`:1343`): step 1 (`:1383-1410`) asserts + New sits above Computer, is the only `[data-new-agent]` and draws as `newAgentButton`; `MAIN_READY` (`:1366`) stays.
- `remote-phone-stream` (`:1841`): its readers (`LIST_READY` `:1859`, `openAsking` clicks `[data-handed-row]`) still hold since the heads keep their attributes; the chat fixture's two asking hand-overs now carry their question in their row. Check it passes. `remote-hand` still passes (update its readers if they read the old sections).
- `docs/remote-phone.md`: intro (1-10), "The Agents list" (102-147) becomes the project list (+ New above Computer), "Hand an agent to the phone" (187-216). The phone-list hand check in `docs/hand-checks-9.md` (585-590) is replaced by a new line under today's heading in `docs/hand-checks.md` (questions answered in their row on a real iPhone, an escalated question answered from the phone, a Deny whose request changed showing its 409 reason in the row).
- `CHANGELOG.md` Unreleased `Changed`: the phone lists agents by project and answers a question in its agent's row; `Fixed`: an escalated question can be answered from the phone and no longer buzzes twice.
- Acceptance: `node --check scripts/cdp/scenarios-remote.mjs`; `node scripts/cdp/final-verify.mjs remote-phone remote-phone-new remote-phone-stream remote-hand` (Final).
