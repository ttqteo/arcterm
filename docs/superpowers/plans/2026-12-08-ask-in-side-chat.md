# Ask in side chat: the right rail's Ask tab

Select a passage in Chat, press `a`, and ask about it in a side chat on the right rail. The main agent is sent
nothing. Each question is one fresh `claude -p` call on sonnet with no tools, no MCP, no settings and no session,
carrying the passage, the thread so far and a capped tail of the agent's own turns. The spec settles the behaviour;
the canvas settles the layout.

**The calls made beyond the spec and the canvas, and why:**

- **UI strings are English** ("Ask privately", the tab "Ask", "Nothing is sent to the agent", "Answering · 4 s",
  "Waiting for a slot", and the failure line "claude exited before it answered. Ask again in the box below; if it
  keeps failing, this agent is out of quota."). The canvas is written in Vietnamese because its reader is, but every
  string the app itself ships is English (the Council pane's "Open the full Discussion", "Waiting for you", "Send to
  the others"), and one Vietnamese pane would be the only one. The canvas's layout, spacing and tones are followed as
  drawn.
- **No Stop button**, as the canvas draws it: a turn is 5–7 s, the pane is 300px wide, and a stop would need a
  command, a fourth state and a row the canvas has no room for. The spec left this to the builder.
- **No `--effort` flag**: chatsuggest uses `--effort low` because its call is a short pick, while this one reasons
  over a passage and a conversation ("why did it choose that"), which is the kind of work the default effort is for.
  chatjudge, the other sonnet caller, passes no effort flag either.
- **Streaming needs `--include-partial-messages`, and the spec was wrong about it.** Measured 2026-12-08 against
  claude 2.1.337: without the flag a toolless answer arrives as one `assistant` event after 5–7 s, which is what
  `claudeParseLine` reads, so nothing would flow; with it, `stream_event` → `content_block_delta` → `text_delta`
  events carry a few words each. Task 1 teaches `pkg/consult` to read those deltas as a field of their own, so the
  `assistant` event's text is never counted twice, and the final answer still comes from the `result` event as it
  does for every other claude call. The spec is amended with this.
- **The call's own env wins over the ambient one.** `startCmd` appends `ExtraEnvFor(bin, cwd)` after `spec.Env`, so
  the project-of-the-cwd account would override a per-call account. The order is swapped (`ExtraEnvFor` first,
  `spec.Env` last) so a call that names its account gets it. The two key sets are disjoint today, so nothing else
  changes; a test pins it.
- **"The agent's own Claude account" reaches as far as the agent has one**, which the spec is amended with: the call
  is always `claude`, so a Claude agent gets its block's pick, a codex or pi agent in a project that names a Claude
  account gets that, and a codex or pi agent in a project that names none falls back to the active account, as
  chatjudge and chatsuggest do. The money lands where the failure line says in each of those cases; only the words
  "this agent's clock" are loose in the last one, and the code says so where it reads the env.
- **The call runs in an empty temp folder**, not the agent's cwd, as chatsuggest does: ~1.9k tokens before the reply
  against 10–15k with a project `CLAUDE.md` and auto memory. The account therefore cannot come from the cwd, which is
  the whole reason the env is per call.
- **Caps**: 20 turns / 4000 characters for the conversation (consult's own numbers, which the spec names as the
  starting point) and 2000 characters for one passage, cut at the head with an ellipsis. The cut is in Go, in one
  place, and the thread stores the cut passage, so the pane shows what was actually sent.
- **The thread is cleaned up by a prune, not by a hook on agent close**: the wshserver drops threads whose block is
  gone when the store opens and after each ask, and the store keeps at most 200 threads (oldest last-activity first),
  as chatjudge keeps `MaxRecords`. Nothing new has to be wired into the close path.
- **The answer goes into the chat box as an append, not a replace**: the person may already have a draft, and
  replacing it would throw their words away. The button is off when the agent has no chat box (`hasChatBox`).
- **Streaming is published, not polled**: the runner coalesces the deltas and publishes `sidechat:update` at most
  every 200 ms with the whole answer so far (never a delta), so a subscriber that missed an event is still right, and
  the answer keeps flowing while the person is on another rail tab.
- **`pkg/sidechat`'s constants land in Task 2, before the package is written.** Verify names `./pkg/sidechat`, and
  `planVerify` tests only packages inside the patterns it was given (`scripts/verify.mjs:106`), so dropping the
  pattern would stop the package's own tests running at its merge as well as in the final stage. Landing the package
  early instead makes the pattern resolve from the first merge, and the constants are the real ones, not stubs.
- **No stub API for `pkg/sidechat`.** Task 5 (the wshserver half) could start beside Task 4 if Task 2 landed empty
  `Store`/`Chats` signatures, but that is dead code on `main` for a lane that is not the critical path: the chain
  through the frontend is longer either way.
- **The CHANGELOG line is `<!-- big -->` with `<!-- shot: none -->`** and a `docs/hand-checks.md` line to make the
  real picture: nobody in a run can run the dev app to produce `public/whatsnew/<version>-rail-ask.webp`, and a big
  line naming a file that is not committed fails `whatsnew.test.ts`.

**Spec:** `docs/superpowers/specs/2026-12-08-ask-in-side-chat-design.md`
**Verify:** `node scripts/verify.mjs ./pkg/consult ./pkg/sidechat ./pkg/claudeaccount ./pkg/wshrpc/wshserver`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs rail-ask-side-chat save-later chat-quote`
**Prototype:** .superpowers/design/rail-ask-side-chat/project/AskTab.dc.html

### Task 1: consult learns a per-call environment and real text streaming
**Depends on:** none
**Model:** sonnet
**Files:** `pkg/consult/consult.go`, `pkg/consult/exec.go`, `pkg/consult/consult_test.go`, `pkg/consult/exec_test.go`, `pkg/claudeaccount/claudeaccount.go`

Two additions to `consult.CallOpts`, both of which must leave every caller that sets neither behaving exactly as it
does today (`chatjudge.sonnetOpts`, the council, runroute).

- `Env []string` — KEY=value entries, the shape `RuntimeSpec.Env` already takes. `RunClaude` appends them to the
  spec's `Env` after `SpecFor("claude")`. In `startCmd` (`exec.go:413-416`), put `ExtraEnvFor(spec.Bin, cwd)`
  **before** `spec.Env` rather than after, so a call that names its account wins over the account of the project
  holding its cwd; `cmd.Env` still appends to `os.Environ()`, and a later entry wins.
- `OnText func(string)` — the reply's text as it arrives. When it is set, `ClaudeArgs` adds
  `--include-partial-messages`, and `claudeParseLine` reads a `stream_event` whose `event.type` is
  `content_block_delta` and whose `event.delta.type` is `text_delta` into a new `ParsedEvent.Delta` field (a
  `thinking_delta` or any other delta type is ignored). `Delta` is deliberately not `Text`: `runPipe` writes `Text`
  into the captured reply, and the whole `assistant` event that follows the deltas already carries that text, so
  counting both would double the answer. `runClaudeSpec`'s parser wrapper, which already watches tools and tokens,
  calls `OnText` with each `Delta`. The answer `RunClaude` returns is unchanged: the `result` event's text.

Measured 2026-12-08 on claude 2.1.337 with `-p --output-format stream-json --verbose --tools "" --model haiku`:
without the flag the whole reply came as one `assistant` event; with it, `text_delta` events of a few words each
arrived first, then the same `assistant` event, then `result`.

Also export `claudeaccount.EnvList` (today's unexported `envList`, renamed, its one caller in `HeadlessEnv`
updated), so a caller can turn a launch-env map into those entries.

**Acceptance.** `go test ./pkg/consult -run 'TestCallOptsEnv|TestClaudeArgs|TestClaudeParseLine|TestExtraEnvFor'`: a
`CallOpts.Env` entry reaches the spawned command's environment and an entry of `spec.Env` wins over an `ExtraEnvFor`
entry of the same key; `ClaudeArgs` adds `--include-partial-messages` only when `OnText` is set and is otherwise
byte-for-byte what it is today; `claudeParseLine` gives a `text_delta` as `Delta` with no `Text`, ignores a
`thinking_delta`, and still reads the `assistant` and `result` events as it does now; a fake runtime whose stdout
holds deltas then the assistant event then the result calls `OnText` once per delta and returns the result's text
once, not twice.

### Task 2: The wire: the side chat's rpc types, its event, the generated bindings, and the package it fills
**Depends on:** none
**Model:** sonnet
**Files:** `pkg/wshrpc/wshrpctypes_sidechat.go`, `pkg/wshrpc/wshrpctypes.go`, `pkg/wps/wpstypes.go`, `pkg/tsgen/tsgenevent.go`, `pkg/sidechat/sidechat.go`, `pkg/wshrpc/wshclient/wshclient.go`, `frontend/app/store/wshclientapi.ts`, `frontend/app/store/services.ts`, `frontend/types/gotypes.d.ts`, `frontend/types/waveevent.d.ts`, `pkg/waveobj/metaconsts.go`, `pkg/wconfig/metaconsts.go`

The shape both halves build on, which is why it lands early and alone in its lane.

A new `pkg/wshrpc/wshrpctypes_sidechat.go` holding:

- `SideChatCommands` interface with `SideChatAskCommand(ctx, CommandSideChatAskData) (*SideChatThread, error)` and
  `SideChatGetCommand(ctx, CommandSideChatGetData) (*SideChatThread, error)`, added to `WshRpcInterface`.
- `CommandSideChatAskData{BlockId, Quote, Question string; Turns []string}` — `Turns` is the agent's recent turns as
  Chat draws them, oldest first, which the frontend sends the way chatsuggest sends `Recent`.
- `CommandSideChatGetData{BlockId string}`.
- `SideChatThread{BlockId string; Messages []SideChatMessage; Ts int64}` (`Ts`: last activity, UnixMilli).
- `SideChatMessage{Id, Question string; Quote, Answer, Error, Model string; State string; Ts, StartTs, EndTs int64;
  Tokens int}`, with `SideChatState_Queued|Answering|Done|Failed` constants ("queued", "answering", "done",
  "failed").
- `SideChatUpdateData{BlockId, MsgId, State string; Answer, Error string; StartTs, EndTs int64}` — the whole answer
  so far, never a delta.

Add `Event_SideChatUpdate = "sidechat:update"` to `pkg/wps/wpstypes.go` (in the list below the constants too) and
its type to `pkg/tsgen/tsgenevent.go`, then run `task generate` and commit what it wrote; never hand-edit a
generated file.

`pkg/sidechat/sidechat.go` is the package's doc comment and its constants, which Task 4 then writes the package
around: `Role = "side-chat"` (what the waveapp.log line is counted by), `Model = consult.MidModel`, `Timeout = 120 *
time.Second`, `MaxTurns = 20`, `MaxTurnChars = 4000`, `MaxQuoteChars = 2000`, `Parallel = 2`, `MaxThreads = 200`,
`PublishEvery = 200 * time.Millisecond`. Each carries the one-line reason it has that value (this plan's header has
them). It lands here because Verify names `./pkg/sidechat` and `planVerify` only tests packages inside its patterns.

**Acceptance.** `go build ./...` and `go vet ./pkg/sidechat ./pkg/wshrpc/...` pass, `task check:ts` passes with the
regenerated bindings (`SideChatThread`, `SideChatMessage`, `SideChatUpdateData` and `RpcApi.SideChatAskCommand` exist
in the TS types), and `go test ./pkg/sidechat` reports no test files rather than a missing package.

### Task 3: The docs a user reads: CHANGELOG, the key, the RAM watch row and the hand check
**Depends on:** none
**Model:** sonnet
**Files:** `CHANGELOG.md`, `docs/keyboard-shortcuts.md`, `docs/open-issues.md`, `docs/hand-checks.md`

Written from the spec and this plan's header; it touches no code, so it runs beside everything.

- `CHANGELOG.md`, under `## Unreleased` → `### Added`, one line for the person: selecting a passage in Chat and
  pressing `a` (or the menu's Ask privately) opens an Ask tab on the right rail where you can ask about that passage
  on sonnet without sending the agent anything, and one button puts the answer into the agent's chat box. End it
  `<!-- big --> <!-- shot: none -->`.
- `docs/keyboard-shortcuts.md`, beside the `q` and `c` rows of the selection menu (around line 292): a row for `a` —
  in an agent's Chat, with text selected in the conversation and its button bar up, open the Ask tab and put the
  selection on its box as a quote; not while typing in a box, and not in a council's chat or the File tab.
- `docs/open-issues.md`, a new row at the top of `## 5 · (arcterm) RAM watch`: "(arcterm) Ask in side chat", the
  measurement not taken, the bound named — at most 2 live calls at once (the limiter), each a headless claude holding
  ~470 MB while it answers (measured 2026-11-18 for chatsuggest), nothing held between questions, and the thread
  store one JSON file capped at 200 threads. Say how to measure it: wavesrv and the claude children in the compact
  RAM popup while two side chats answer at once.
- `docs/hand-checks.md`, a `- [ ]` line under today's `## 2026-12-08` heading (open the heading if the top one is
  older), prefixed "(arcterm)": the What's new picture for this feature is still `shot: none` — run
  `node scripts/whatsnew-shot.mjs rail-ask --selector 'aside[aria-label="Agent details"]'` with the Ask tab open on
  an answered question in the dev app and replace the comment in `CHANGELOG.md` with the one it prints.

**Acceptance.** `npx vitest run frontend/app/cockpit/whatsnew.test.ts` passes (the big line's shot comment is
accepted, the release still has at most 5 big lines). The keyboard row is in the same table as `q` and `c` and says
the same three things each of those rows says.

### Task 4: pkg/sidechat: the prompt, the capper, the thread store and the runner
**Depends on:** Task 1 (calls `consult.RunClaude` with the `Env` and `OnText` it adds), Task 2
**Model:** sonnet
**Files:** `pkg/sidechat/sidechat.go`, `pkg/sidechat/prompt.go`, `pkg/sidechat/prompt_test.go`, `pkg/sidechat/store.go`, `pkg/sidechat/store_test.go`, `pkg/sidechat/chats.go`, `pkg/sidechat/chats_test.go`, `pkg/sidechat/sidechat-prompt.md`

Modelled on `pkg/chatjudge` (store and runs) and `pkg/chatsuggest` (the headless call's shape). It owns no rpc and no
events: it is given a `publish` callback and a `Runner`.

**Prompt** (`prompt.go`): `CapTurns([]string) []string` keeps the last `MaxTurns` and then drops whole lines from the
front until the joined text is within `MaxTurnChars`; `CapQuote(string) string` keeps the head and adds an ellipsis
past `MaxQuoteChars`; `BuildPrompt(turns []string, thread []wshrpc.SideChatMessage, quote, question string) string`
writes the capped conversation, then every earlier question with its own quote and its answer in thread order, then
the new quote and question. `SystemPrompt` is the embedded `sidechat-prompt.md`: it answers about the quoted passage
using only what it is given, reads no files and proposes no edits, answers in the language of the question, keeps it
short because the pane is 300px wide, and says plainly when what it was given does not show enough (tool results
reach it only as the one-line summaries Chat draws).

**Store** (`store.go`), the shape of `chatjudge.Store`: one JSON file written whole through a temp file and a rename,
safe for concurrent use. `OpenStore(path)` never returns nil, logs and starts empty on a file it cannot read, and
turns a message left `queued` or `answering` by a dead wavesrv into `failed` with "Arc restarted while it answered".
`Get(blockId)`, `Append(blockId string, msg) (SideChatThread, error)`, `Update(blockId, msgId string, fn
func(*SideChatMessage)) (SideChatThread, error)`, `Prune(alive func(blockId string) bool) error`. `Append` drops the
oldest threads by `Ts` past `MaxThreads`.

**Runner** (`chats.go`): `type Runner func(ctx context.Context, prompt string, env []string, onText func(string))
(text string, tokens int, err error)`, and the production `RunSonnet`, which is one `consult.RunClaude` call in
`WorkDir()` (a `sync.OnceValues` over `<temp>/arc-sidechat`, as chatsuggest's) with
`consult.CallOpts{Model: Model, Env: env, OnText: onText, ExtraArgs: {"--setting-sources=", "--system-prompt",
SystemPrompt, "--no-session-persistence", "--disable-slash-commands"}}` and no tools; its `Usage.TotalTokens` is the
turn's token count. `Chats` holds the store, the runner, a `chan struct{}` of size `Parallel` shared by every side
chat, the publish callback and the timeout. `Ask(blockId, quote, question string, turns []string, env []string)
(wshrpc.SideChatThread, error)` appends the question as `queued`, returns the thread at once and runs the turn on its
own clock: it waits for a slot, moves to `answering` with `StartTs` set, coalesces `onText` into at most one publish
per `PublishEvery` carrying the whole answer so far, and ends `done` (the returned answer, tokens, `EndTs`) or
`failed` (the error's text). Every state change is stored and published, and the last publish of a turn always
carries its final text. One line goes to waveapp.log at each turn's end, the way `chatjudge.judgeLogLine` does:
`sidechat: block=<first 8> role=side-chat state=<state> model=sonnet tokens=N took=<d>`.

**Acceptance.** `go test ./pkg/sidechat -run 'TestCapTurns|TestCapQuote|TestBuildPrompt|TestStore|TestAsk'`:
`CapTurns` keeps the newest turns and cuts whole lines at the character cap; `CapQuote` cuts the head with an
ellipsis and leaves a short quote alone; `BuildPrompt` carries every earlier quote in thread order, not only the
newest, and the capped conversation; a store reopened with a message left `answering` reads it as `failed`;
`Append` past `MaxThreads` drops the oldest thread and `Prune` drops a thread whose block is not alive; `Ask` with a
stub runner publishes `queued` → `answering` → `done` in that order with the whole answer each time and never a bare
delta, a stub runner that calls `onText` ten times in a burst publishes fewer times than that and still ends on the
full text, a third ask while two are in flight stays `queued` until a slot frees, and a runner that errors leaves the
message `failed` with its text and no answer.

### Task 5: wavesrv owns the calls: the rpc commands, the agent's own Claude account, the prune
**Depends on:** Task 4 (uses the store, the runner and the `Chats.Ask` it adds)
**Model:** sonnet
**Files:** `pkg/wshrpc/wshserver/wshserver_sidechat.go`, `pkg/wshrpc/wshserver/wshserver_sidechat_test.go`

The thin server half, modelled on `wshserver_chatjudge.go`.

- `sideChatStore`, a `sync.OnceValue` over `sidechat.OpenStore(filepath.Join(wavebase.GetWaveDataDir(),
  "sidechat.json"))`, a read error logged and the store started empty.
- `sideChats`, a `sync.OnceValue` wiring the store, `sidechat.RunSonnet`, `sidechat.Timeout` and a publish that
  sends `wps.Event_SideChatUpdate` through `wps.Broker` (as `publishBoardUpdate` does).
- `SideChatAskCommand`: refuses an empty `BlockId` or a blank `Question`; resolves the call's env; prunes; calls
  `Ask` and answers with the thread. `SideChatGetCommand`: prunes, then answers the thread (an empty one, not an
  error, when the block has none).
- The account, which is the point of the per-call env: read the block, take
  `claudeaccount.PickedLaunchEnv(meta["agent:claudeaccount"])` (`blockcontroller.MetaKey_ClaudeAccount`) and fall
  back to `claudeaccount.ProjectLaunchEnv(<the tab's session project>, <the block's cmd:cwd>, config projects,
  home)`, then `claudeaccount.EnvList` — the same order `makeSwapToken` uses
  (`pkg/blockcontroller/blockcontroller.go:610-652`), so the question's cost lands on the clock the person is
  watching on that agent. Put the choice in a pure helper, `sideChatEnvFrom(meta waveobj.MetaMapType, project, cwd
  string, projects map[string]wconfig.ProjectKeywords, home string) []string`, with the DB reads around it, and give
  it the comment the spec's amendment asks for: the call is always `claude`, so a codex or pi agent gets its
  project's Claude account if it has one and otherwise runs on the active account, like chatjudge.
- The prune drops threads whose block id no longer names a block (`wstore.DBGetObjsShared[*waveobj.Block]`, or a
  `DBGet` per thread); a DB error prunes nothing rather than dropping a live thread.

**Acceptance.** `go test ./pkg/wshrpc/wshserver -run 'TestSideChatEnvFrom|TestSideChat'`: `sideChatEnvFrom` gives a
block's picked account's entries when the meta names one, the project's when it does not, and nothing when neither
has an account; an ask with no block id or a blank question is an error that names what is missing. Run it on
Windows with `CGO_ENABLED=1 CC="zig cc -target x86_64-windows-gnu"`.

### Task 6: The frontend's model and store for the side chat
**Depends on:** Task 2 (uses the generated `SideChat*` types, `RpcApi.SideChat*` and the `sidechat:update` event)
**Model:** sonnet
**Files:** `frontend/app/view/agents/sidechatmodel.ts`, `frontend/app/view/agents/sidechatmodel.test.ts`, `frontend/app/view/agents/sidechatstore.ts`, `frontend/app/view/agents/sidechatstore.test.ts`

Pure logic apart from the thing that renders it, as this repo's frontend convention asks. Runs beside Tasks 4 and 5.

`sidechatmodel.ts` (pure, no React, no Wave runtime):

- `turnLines(entries: AgentEntry[], max = 20): string[]` — the agent's recent turns as Chat draws them, oldest first,
  one line each: the person's messages, the agent's messages, and its tool calls as `ran: <verb> <target>`
  (`recentPrompts` in `chatsuggest.ts` is the shape to follow). This is what makes an agent of any runtime askable
  without a transcript reader in Go.
- `quotePill(text: string): string` — a passage folded to one line for the pill over the box.
- `stateLine(msg: SideChatMessage, now: number): { dot: boolean; text: string } | null` — "Waiting for a slot" for
  `queued` (never a clock standing still), "Answering · N s" counted from `StartTs` for `answering`, null otherwise.
- `threadBusy(thread): boolean` — a turn is queued or answering, which is the tab's green dot.
- `canInsert(msg, hasBox: boolean): boolean` — any answered message, and only while the agent has a chat box.

`sidechatstore.ts`: a `Record<blockId, SideChatThread>` atom with a per-id read slice, a `pendingQuote` atom keyed by
block id (one at a time, a new selection replacing the old, never written to the store), `loadSideChat(blockId)`
(`SideChatGetCommand`, which Task 7's rail calls for its agent so a thread survives a restart),
`askSideChat(blockId, question, turns)` which takes the pending quote and clears it, and one module-level
`waveEventSubscribeSingle({ eventType: "sidechat:update" })` that folds an update into the thread — module level, not
in the pane, because the rail's panes unmount when the person switches tabs and the answer must keep arriving. A
DEV-only `window.__sideChatFake(cmd, data)` seam and a `window.__sideChatPush(update)` seam, as
`window.__chatJudgeFake` is used by `scenarios-chat-judge.mjs`, so a scenario can drive the three states with no
model call.

**Acceptance.** `npx vitest run frontend/app/view/agents/sidechatmodel.test.ts
frontend/app/view/agents/sidechatstore.test.ts`: `turnLines` keeps the newest turns in order with the person's and
the agent's messages and the tool lines; `stateLine` says "Waiting for a slot" with no seconds while queued and
counts from `StartTs` once answering; `threadBusy` is true only while a turn is queued or answering; `loadSideChat`
puts a thread the command answers with into the atom and an empty answer leaves none; an update event for an unknown
block adds nothing, one for a known message replaces its answer whole and a later `done` leaves the final text; the
fake seam answers in place of `RpcApi` in DEV.

### Task 7: The Ask tab and its pane in the right rail
**Depends on:** Task 6 (the pane reads its atoms and calls `loadSideChat`, `askSideChat` and `stateLine`)
**Model:** sonnet
**Files:** `frontend/app/view/agents/agentrailtabs.ts`, `frontend/app/view/agents/agentrailtabs.test.ts`, `frontend/app/view/agents/agentrailstore.ts`, `frontend/app/view/agents/agentrailpanel.tsx`, `frontend/app/view/agents/agentdetailsrail.tsx`, `frontend/app/view/agents/railaskpane.tsx`, `scripts/cdp/scenarios-rail-ask.mjs`, `scripts/cdp/scenarios.mjs`

The Council tab is the precedent throughout: a conditional tab whose body replaces Agent details, at the rail's own
300px (Ask is **not** a wide tab, so `wideTabOf` must not learn it and the rail must not resize when it opens).

- `agentrailtabs.ts`: `"ask"` in `RailTab`, `ask` in `RailHas` and `RAIL_HAS_NONE`, `visibleTabs` pushing it after
  `transcript` and before `council` (the canvas's order), `panelFor` never taking it as a stored default, `shownTab`
  falling back to Overview when the agent has no side chat. Every `RailHas` literal in the repo is in this task's
  files (`agentdetailsrail.tsx:930,939`, `agentrailstore.ts`, `agentrailtabs.test.ts`).
- `agentrailstore.ts`: `openRailAsk(agentId)`, the twin of `openRailCouncil` (`agentrailstore.ts:126-129`) —
  `selectTab(p, "ask", { ...RAIL_HAS_NONE, ask: true })` **and** `globalStore.set(railVisibleAtom, true)`, since
  Task 8 opens it from Chat with the rail possibly hidden.
- `agentrailpanel.tsx`: the tab button, a `MessageCircleQuestion` icon, `aria-label` and title "Ask privately", that
  fades in as the Council tab does and wears the green `bg-working` dot (`railTabDotClass`) while a turn runs, so the
  person on another tab can see it answering.
- `agentdetailsrail.tsx`: `has.ask` is true when the agent's block has a thread **or** a pending quote; an effect
  calls `loadSideChat(agent.blockId)` when the agent or its block changes, so a thread kept over a restart brings its
  tab back; the body is `<RailAskPane agent={agent}>` when the Ask tab is shown. An agent with no `blockId` (a
  subagent's interior, an ended session) never has one.
- `railaskpane.tsx`, following the canvas: a head with "Ask", "sonnet" at its right and "Nothing is sent to the
  agent" under it; the conversation, each question preceded by its own quote (a left rule, clamped to three lines)
  with the question in an accent bubble on the right; an answer as plain text with one button under it, "Into the
  chat box" (`appendToChatBox`, off while the agent has none), a caret while it streams and the state line under it;
  a failed turn as the red box with the spec's sentence and no Retry; the pending quote above the box; the box at the
  bottom with an `Enter` chip at its right, "Ask about this passage…" as its placeholder and "Waiting for the
  answer…" while a turn runs, when it is locked. Enter sends: the turns it sends are read fresh at that moment from
  `entriesAtomFor(agent.id)` (`livetranscriptatoms.ts`, the entries Chat itself draws) through
  `sidechatmodel.turnLines`, never frozen at the first question. The list opens at the newest message and follows new
  text while the reader is at the end (`RailCouncilPane`'s `NEAR_END_PX`). `data-rail-ask`, `data-rail-ask-feed`,
  `data-rail-ask-input`, `data-rail-ask-insert` and `data-rail-ask-error` for the scenario.
- A new scenario `rail-ask-side-chat` in `scripts/cdp/scenarios-rail-ask.mjs`, registered in `scenarios.mjs`, over a
  fixture Claude agent on Chat as `scenarios-chat-judge.mjs` makes one (`agent-page-fixtures.mjs`), driven through
  the DEV seams so no model runs. This task writes steps 2 to 6; Task 8 adds steps 1 and 7 to the same file.

**Acceptance.** `npx vitest run frontend/app/view/agents/agentrailtabs.test.ts`: the strip shows Ask after Transcript
and before Council only when `has.ask`, a panel left on Ask falls back to Overview when the side chat is gone, Ask is
never a stored default, and `selectTab(p, "ask", { ...RAIL_HAS_NONE, ask: true })` — what `openRailAsk` calls —
selects it from any tab and keeps the one before it as `prevTab`. The scenario `rail-ask-side-chat` shows, in the
running app: **step 2**, a question sent, the quote and the question drawn and the answer arriving in pieces with
"Answering · N s" and a green dot on the tab while the person is on another rail tab; **step 3**, a question held by
the limiter showing "Waiting for a slot" and no clock; **step 4**, an answered message with exactly one button, which
puts the answer's text into the agent's chat box; **step 5**, a failed turn drawing the red line with the quota
sentence, no Retry button, and the box ready for another question; **step 6**, after a page reload the Ask tab is
there with the thread as it was, loaded from wavesrv. The pane is 300px wide in every one of them.

### Task 8: Ask privately in Chat's selection menu, and the `a` key
**Depends on:** Task 7 (opens the tab it adds, through `openRailAsk`, and adds steps to its scenario)
**Model:** sonnet
**Files:** `frontend/app/view/agents/chatask.ts`, `frontend/app/view/agents/chatask.test.ts`, `frontend/app/view/agents/chatquotemenu.tsx`, `frontend/app/view/agents/chatconversation.tsx`, `scripts/cdp/scenarios-rail-ask.mjs`, `scripts/cdp/scenarios-save-later.mjs`, `scripts/cdp/scenarios.mjs`

The way in, and the only way in: there is no button that opens an empty side chat.

- `chatask.ts` (pure): `barWidth(buttons: number)` for the floating bar, which is two buttons wide today
  (`BAR_W = BTN_W * 2 + BTN_GAP`) and three when Ask is offered, and `askQuote(selection: string)`, the selection
  trimmed and folded the way it is staged.
- `chatquotemenu.tsx`: `QuoteMenu` takes an optional `ask?: (text: string) => void`. With it, the bar draws a third
  button (the canvas's message-circle-question icon with its `a` hint, the same `BTN_CLASS`), the `a` key fires it
  under exactly the guards `q` and `c` already have (never from a field being typed in, never while the right-click
  menu is open, capture before the cockpit's own letters), and the right-click menu gains an "Ask privately" item
  with accel `a` under Copy, above the Save separator. Without it nothing changes, so the shared `QuoteMenu` of a
  council's chat and the File tab is untouched, as the spec requires. `ChatQuoteMenu` takes the agent's `blockId` and
  passes `ask` only when it has one: it stages the passage as the pending quote, opens the Ask tab
  (`openRailAsk`, which also shows a hidden rail), and puts the caret in the pane's box — and writes nothing to the
  store, so pressing `a` and then changing your mind leaves no tab after a restart.
- `chatconversation.tsx`: pass `blockId={agent.blockId}` to `ChatQuoteMenu`.
- Two scenarios assert the menu's exact five items and both use fixture agents that have a `blockId`, so both must
  learn the sixth: `scripts/cdp/scenarios-save-later.mjs` (its `FIVE` list, asserted in steps 1 and 3) and the
  `chat-quote` scenario's step 10 in `scripts/cdp/scenarios.mjs` (~line 51690, an inline list). Update both lists and
  both step descriptions rather than loosening the assertion: the order of that menu is the thing they pin.
- Steps 1 and 7 of `rail-ask-side-chat`.

**Acceptance.** `npx vitest run frontend/app/view/agents/chatask.test.ts`: `barWidth` grows by one button's width and
gap for the third button, and `askQuote` folds and trims a selection. In the running app, the scenario
`rail-ask-side-chat`: **step 1**, with a passage selected in Chat the bar shows three buttons (↩ `q`, Copy `c`, Ask
`a`), the right-click menu lists Ask privately after Copy, and pressing `a` opens the Ask tab — showing the rail if
it was hidden — with that passage on the box and the caret in it while the store still holds no thread; **step 7**,
selecting a second passage after an answer and sending it adds a new message to the same thread (no second thread, no
thread list), and the tab is still there after switching to Overview and back. The `save-later` and `chat-quote`
scenarios pass with the six-item menu.
