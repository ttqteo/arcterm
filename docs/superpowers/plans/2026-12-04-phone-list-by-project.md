# Phone list by project, a question answered in its agent's row

**Effort:** effort:e6cc6bed-4af4-40ca-897f-3fcddc3e8ba2
**Spec:** `docs/superpowers/specs/2026-12-04-phone-list-by-project-design.md`
**Verify:** `node scripts/verify.mjs ./pkg/remotemode/... ./pkg/jarvis ./cmd/remotepreview/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs remote-phone remote-hand`

Main keeps hand-over: an agent row is one of three kinds (handed, takeable, listed), and only a handed agent's row
answers a permission prompt. Kael's 2ed7c8004 (`git show 2ed7c8004`, on `kael/main`) built a version on a model with
no hand-over; its `pkg/remotemode/list.go` join and ordering, its `AskORef` and its in-row question block are worth
reading, but its `PhoneList` answer that replaces `questions/handed/agents/runs`, its rows that always open the chat,
and its initiative rows are not taken (spec "Not in scope"). Go tests on Windows need
`CGO_ENABLED=1 CC="zig cc -target x86_64-windows-gnu"`. Phone JS tests run with `npx vitest run pkg/remotemode/web/<file>`.

### Task 1: An escalated question is a question
**Depends on:** none
**Chunk:** Phone list grouped by project, a question answered in its agent's row
**Files:** `pkg/wshrpc/wshrpctypes_channels.go`, `pkg/jarvis/attention.go`, `pkg/jarvis/attention_ask_test.go`, `pkg/remotemode/waiting.go`, `pkg/remotemode/waiting_test.go`, `pkg/remotemode/pusher.go`, `pkg/remotemode/pusher_test.go`, `frontend/types/gotypes.d.ts`
Spec "Escalated questions".
- `wshrpc.AttentionItem` gains `AskORef string \`json:"askoref,omitempty"\``. `BuildAttention` (`pkg/jarvis/attention.go:330-365`; the escalation cards already carry `card.AskORef`, `:344`) sets it on every `ask` item (the asking block's oref) and on each `escalation` item whose card names an ask. Run `task generate` (never hand-edit `gotypes.d.ts`).
- `BuildWaiting` (`pkg/remotemode/waiting.go:65`): an `escalation` item whose `AskORef` has a pending ask in the registry list becomes a `WaitingQuestion` for that ask (as an `ask:` item would), not a Shown row; its `Key` is `"ask:" + AskORef`. An escalation with no pending ask stays Shown.
- `pusher.go`: a question's push id stays `Key + "\0" + AskId` (`:60-62`), so an ask that escalates keeps its id and does not buzz again. Prove it in `pusher_test.go`.
- Acceptance: `go test ./pkg/jarvis -run 'Attention'` (AskORef on ask and escalation items), `go test ./pkg/remotemode -run 'Waiting|Push'` (escalation with and without a pending ask; no second push).

### Task 2: The server joins questions to agents and groups by project
**Depends on:** Task 1
**Chunk:** Phone list grouped by project, a question answered in its agent's row
**Files:** `pkg/remotemode/list.go`, `pkg/remotemode/list_test.go`, `pkg/remotemode/agents.go`, `pkg/remotemode/waiting.go`, `pkg/remotemode/handler.go`, `pkg/remotemode/handler_test.go`
Spec "The list" (Order, Which project, Joining).
- `ListedAgent` (`agents.go:136`) gains `ORef string \`json:"oref"\`` = `"block:"+BlockId` ("" with no block), set in `BuildAgentList` (`agents.go:220`) as `handedAgent` does (`agents.go:113`).
- New `list.go`: `ListProject{Project string; Rows []ListRow}`, `ListRow{Kind string ("handed"|"takeable"|"listed"); Handed *HandedAgent; Agent *ListedAgent; Question *WaitingQuestion}` (JSON lower-case names), and pure `BuildList(questions []WaitingQuestion, handed []HandedAgent, agents []ListedAgent) (projects []ListProject, orphans []WaitingQuestion)`. A listed agent that is also handed appears once, as handed. Join by oref; a joined question takes the agent's project; rows ordered by `listedStateOrder` (`agents.go:160`), longest wait, name; groups by their first row in that order, then project name. A handed agent's state for ordering is its `State`.
- `WaitingList` gains `Projects []ListProject \`json:"projects"\`` and `Orphans []WaitingQuestion \`json:"orphans"\`` (always arrays); `handleWaiting` (`handler.go:164-208`) fills them from what it already gathered. `questions`, `handed`, `agents`, `runs` stay exactly as they are (the chat's `readAsk` and New agent read them).
- Acceptance: `go test ./pkg/remotemode -run 'List|Waiting|Handler'`: join (handed and listed), orphan, handed-wins dedupe, joined question takes the agent's project, row order, group order; `/api/waiting` carries `projects` and `orphans` and still every question in `questions`.

### Task 3: The phone draws the project list
**Depends on:** Task 2 (draws the `projects` and `orphans` /api/waiting gains there)
**Chunk:** Phone list grouped by project, a question answered in its agent's row
**Files:** `pkg/remotemode/web/static/phone.js`, `pkg/remotemode/web/static/model.js`, `pkg/remotemode/web/model.test.js`, `pkg/remotemode/web/static/chatmodel.js`, `pkg/remotemode/web/chatmodel.test.js`, `pkg/remotemode/web/static/phone.css`
Spec "A row", "The question in the row", "A permission prompt in the row", "The header", "Keeping the reader's place".
- `mainView` (`phone.js:705`): sections become Questions (from `orphans`, drawn by `questionCard` as today), one group per `projects` entry (a header with the project name, then its rows), Waiting at the desk (`shownRow`), Runs, Computer, off footer. The Handed over and Agents sections go; `emptyView` shows when there are no orphans, no project rows, no Shown and no runs.
- A row draws as `handedRow` (handed, marked "On phone", tap opens `#agent/<tab>`), `agentRow` takeable (tap `takeAgent`, refusal on the row) or muted. Each row keeps the `data-` attributes the scenarios read, and gains `data-phone-row-kind` and the row's project on its group (`data-phone-project`).
- The question block in the row: when the inline predicate holds (the one `chatAskCard`, `chatmodel.js:256`, uses: export it from `chatmodel.js` and use it in both; do not write a second), option buttons post `/api/answer` as `sendAnswer` (`phone.js:945`) does, options disabled while posting, list refresh on success, `GONE_NOTICE` in the row on 409; otherwise an Answer button opens `answerView` (`phone.js:846`). Presses on the block do not reach the row's own tap. A double-tap guard ignores a press while one posts.
- A handed agent in the permission state draws Approve and Deny posting `/api/agents/<tab>/approve|deny` with `{permid}` (as `chat.js` does since 6e852ca4e); a 409 shows its reason in the row and refreshes. Takeable and listed rows only show the prompt's line.
- `countsLine` (`model.js:146`) reads "N waiting": questions plus agents in the permission or input state.
- The scroll offset survives a refresh redraw; a notice stays on its row while the row exists.
- Styles in `phone.css` from the page's tokens only (`tokens.css`); no raw colours.
- Acceptance: `npx vitest run pkg/remotemode/web/model.test.js pkg/remotemode/web/chatmodel.test.js` (the exported predicate, the count line, any pure grouping/draw helper you add). Shown by `remote-phone` steps (Task 5).

### Task 4: Preview fixture with agents that own their questions
**Depends on:** Task 2 (its fixture is served through BuildList and ListedAgent.ORef)
**Chunk:** Phone list grouped by project, a question answered in its agent's row
**Files:** `cmd/remotepreview/main.go`, `cmd/remotepreview/main_test.go`
- `mainFixture` (`cmd/remotepreview/main.go:991`): agents and questions that share orefs (as `chatFixture`, `:973`, does), across two projects: a takeable agent asking a single-select question, a takeable agent asking a multi-select one, a handed agent in the permission state (with a queued permission request so its `permid` is set), a working and an idle agent, and one orphan question (no listed agent). Keep a Shown item and the runs. Answering (`answer`, `:673`) removes the question from both `questions` and its row.
- `main_test.go` exact-list tests (`TestFixtureMain` `:27`, `TestFixtureAgents` `:311`) follow.
- Acceptance: `go test ./cmd/remotepreview/...`.

### Task 5: Scenarios, docs and changelog
**Depends on:** Task 3 (its steps read the rows Task 3 draws), Task 4 (its steps open the fixture Task 4 builds)
**Chunk:** Phone list grouped by project, a question answered in its agent's row
**Files:** `scripts/cdp/scenarios-remote.mjs`, `docs/remote-phone.md`, `docs/hand-checks-9.md`, `docs/hand-checks.md`, `CHANGELOG.md`
- `remote-phone` (`scripts/cdp/scenarios-remote.mjs:568`): step 1 asserts the new section list (Questions, the two project groups by name, Waiting at the desk, Runs, Computer) and that each fixture agent sits in its project's group once; shot. New steps: the single-select question is drawn inside its agent's row; tapping an option answers it and the row loses its question; shot. The multi-select row shows Answer, which opens the answer view. The handed agent's row shows On phone, Approve and Deny; shot. The header reads "N waiting". `PHONE_READ` (`:360`) reads the new markup. `remote-hand` still passes (update its readers if they read the old sections).
- `docs/remote-phone.md`: intro (1-10), "The Agents list" (102-147) becomes the project list, "Hand an agent to the phone" (187-216). The phone-list hand check in `docs/hand-checks-9.md` (585-590) is replaced by a new line under today's heading in `docs/hand-checks.md` (questions answered in their row on a real iPhone, an escalated question answered from the phone).
- `CHANGELOG.md` Unreleased `Changed`: the phone lists agents by project and answers a question in its agent's row; `Fixed`: an escalated question can be answered from the phone and no longer buzzes twice.
- Acceptance: `node --check scripts/cdp/scenarios-remote.mjs`; `node scripts/cdp/final-verify.mjs remote-phone remote-hand` (Final).
