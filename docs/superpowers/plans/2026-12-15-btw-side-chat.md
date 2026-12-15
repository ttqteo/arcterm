# /btw as a side chat

The spec's "Builder decisions" section holds every call this plan makes beyond the brainstorm, with why. In short: a
/btw starts a chat of its own in the rail's Ask tab (one chat per question, chips to switch, a follow-up box); wavesrv
answers it with the arc mod's fork of the live session, sonnet where there is no fork, and a headless fork of the
session file for "Ask the whole session" on a sleeping agent; Chat keeps a one-line link where the /btw was typed.

**Spec:** `docs/superpowers/specs/2026-12-15-btw-side-chat-design.md`
**Verify:** `node scripts/verify.mjs ./pkg/sidechat/... ./pkg/agentctl/... ./pkg/wshrpc/... ./cmd/wsh/... ./claude/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs rail-ask-side-chat btw-side-chat`
**Prototype:** D:\work\arcterm\.superpowers\design\btw-side-chat\project\AskThreads.dc.html

Go tests on Windows need `CGO_ENABLED=1 CC="zig cc -target x86_64-windows-gnu"` before `go test` (AGENTS.md). Never
hand-edit generated files: change the Go definitions and run `task generate`; only Tasks 1 and 6 run it, and no other
task changes a wire type. `pkg/remotemode/web/static/projectors.js` is a committed bundle of `chatmodel.ts`,
`chatsteplist.ts`, `slashcommands.ts`, `transcriptprojection.ts` and `claude/arc-mod/hooks/btw-core.ts` (with what they
import): a task that changes one of them runs `task sync:remoteweb` and commits the bundle, or
`pkg/remotemode/web/projectors.test.js` ("the committed bundle is current") fails. No CDP in a run: each task writes
the scenario steps that show its UI, and Final runs them.

### Task 1: The wire for chats, engines and the mod's hand-back
**Depends on:** none
**Model:** sonnet
**Files:** `pkg/wshrpc/wshrpctypes_sidechat.go`, `pkg/wshrpc/wshrpctypes_agents.go`, `pkg/agentctl/agentctl.go`, `pkg/agentctl/agentctl_test.go`, `pkg/wshrpc/wshserver/wshserver_agents.go`, `pkg/wshrpc/wshserver/agentcontrol_test.go`, `pkg/wshrpc/wshserver/wshserver_sidechat.go`, `pkg/wshrpc/wshserver/wshserver_sidechat_test.go`, `frontend/app/store/wshclientapi.ts`, `frontend/types/gotypes.d.ts`, `pkg/wshrpc/wshclient/wshclient.go`, `frontend/app/view/agents/sidechatstore.ts`, `frontend/app/view/agents/sidechatstore.test.ts`, `frontend/app/view/agents/sidechatmodel.test.ts`

The contract every later task builds on. It lands the types and the commands with the thinnest bodies that keep the
build and the tests green; Task 2 gives them their real behaviour.

`pkg/wshrpc/wshrpctypes_sidechat.go`, exactly these names and JSON tags:

- `SideChatCommands`: `SideChatAskCommand(ctx, CommandSideChatAskData) (*SideChatThread, error)` (answers the chat the
  question went into), `SideChatListCommand(ctx, CommandSideChatListData) ([]SideChatThread, error)` (a block's chats,
  newest first by when each started, never nil), `SideChatEndCommand(ctx, CommandSideChatEndData) error` (the mod hands
  back a fork's answer). `SideChatGetCommand` and `CommandSideChatGetData` go.
- consts `SideChatEngine_Session = "session"`, `SideChatEngine_Sonnet = "sonnet"`, `SideChatEngine_Resumed = "resumed"`;
  `SideChatFallback_Asleep = "asleep"`, `SideChatFallback_NoMod = "nomod"`, `SideChatFallback_Fork = "fork"` (a fork
  failure is written `"fork: <why>"`).
- `CommandSideChatAskData` adds `ChatId string "chatid,omitempty"` ("" starts a new chat), `Btw bool "btw,omitempty"`,
  `Anchor string "anchor,omitempty"`, `Engine string "engine,omitempty"` ("" lets wavesrv pick; `resumed` is the
  button's).
- `CommandSideChatListData{BlockId "blockid"}`; `CommandSideChatEndData{BlockId "blockid", Key "key", Text
  "text,omitempty", Error "error,omitempty", Tokens int "tokens,omitempty"}`.
- `SideChatThread` adds `Id string "id"`, `Btw bool "btw,omitempty"`, `Anchor string "anchor,omitempty"`.
- `SideChatMessage` adds `Fallback string "fallback,omitempty"`; `Model` now holds the engine.
- `SideChatUpdateData` adds `ChatId string "chatid"`, `Model string "model,omitempty"`, `Fallback string
  "fallback,omitempty"`, `Tokens int "tokens,omitempty"`.

`AgentControlMsg` adds `SideKey string "sidekey,omitempty"` and `SidePrompt string "sideprompt,omitempty"`; `agentctl.Msg`
adds `SideKey`, `SidePrompt`, and `isPrompt` is false when `SideKey` is set; `AgentControlCommand` forwards both. `Btw`
and `AgentBtwCommand` stay until Task 6.

Interim bodies in `wshserver_sidechat.go`: List answers the block's one stored thread as a list (with `Id` = block id),
End answers `errors.New("side chat: the fork hand-back is not built yet")`. `sidechatstore.ts` reads List in place of
Get (the newest chat stands as the block's thread; its DEV fake keeps its `get` name until Task 4) and the test
fixtures gain `id`/`chatid`.

Acceptance: `task generate` output committed; `task check:ts` clean; `go test ./pkg/agentctl` (a side message is no
prompt: `LastSubmit` is unchanged, beside `TestWhatIsNoPromptIsNoSubmit`) and `go test ./pkg/wshrpc/wshserver -run
'TestAgentControlStreams|TestSideChat'` (the control stream carries `sidekey`/`sideprompt`; List answers what Get did)
pass; `npx vitest run frontend/app/view/agents/sidechatstore.test.ts frontend/app/view/agents/sidechatmodel.test.ts`
passes.

### Task 2: wavesrv keeps chats and picks who answers
**Depends on:** Task 1
**Model:** sonnet
**Files:** `pkg/sidechat/sidechat.go`, `pkg/sidechat/store.go`, `pkg/sidechat/store_test.go`, `pkg/sidechat/chats.go`, `pkg/sidechat/chats_test.go`, `pkg/sidechat/prompt.go`, `pkg/sidechat/prompt_test.go`, `pkg/sidechat/fork-prompt.md`, `pkg/sidechat/sidechat-prompt.md`, `pkg/wshrpc/wshserver/wshserver_sidechat.go`, `pkg/wshrpc/wshserver/wshserver_sidechat_test.go`, `cmd/wsh/cmd/wshcmd-sidechat.go`, `cmd/wsh/cmd/wshcmd-sidechat_test.go`

Decisions (spec "Builder decisions"): the store keys chats by id; a stored thread with no id becomes a chat whose id
is its block id; `MaxThreads` counts chats; a block's chats go with the block. No close, no title field.

- Store: `List(blockID)` newest first by the first message's `Ts` (tie by id); `Chat(chatID)`; `Start(blockID, btw,
  anchor, msg)` makes a chat with a fresh uuid; `Append(blockID, chatID, msg)` refuses a chat of another block;
  `Update(chatID, msgID, fn)`; `Prune(alive)` by block. Queued/answering messages still read back failed on open.
- `ForkPrompt(earlier, quote, question)`: `<system-reminder>` + `fork-prompt.md` (the rules of `btwPrompt` in
  `claude/arc-mod/hooks/btw-core.ts`, moved here and adapted: the text may open with a passage the person selected and
  this side chat's earlier questions and answers; answer the last question) + `BuildPrompt(nil, earlier, quote,
  question)`. Used for the mod's fork and by Task 8. `sidechat-prompt.md` (sonnet's) no longer assumes a passage.
- `Chats` takes a forker (`Has(blockID) bool`, `Send(blockID, key, prompt string) bool`: agentctl in wavesrv) and an
  `asleep func(blockID string) bool` (`blockAsleep`). `Ask` with `Engine` "": a stream → the message is `session`,
  answering at once, the prompt sent with `SideKey` = message id; it waits for `End` up to `Timeout`. No stream →
  sonnet with fallback `asleep` or `nomod`. A fork that ends with an error or runs out its wait becomes a sonnet turn on
  the same message (`Model` sonnet, `Fallback` `"fork: <why>"`, queued for a slot, prompt `BuildPrompt(turns, earlier,
  quote, question)`). Earlier exchanges come from the asked chat only. Every publish carries `ChatId`, `Model`,
  `Fallback`; the log line names the engine.
- `Engine` `resumed` runs on a `Resumed` field of `Chats`, `type ResumedRunner func(ctx context.Context, blockID, prompt
  string, env []string, onText func(string)) (text string, tokens int, err error)`, on one of sonnet's slots, with
  `ForkPrompt` as its prompt; a runner error fails the message like a sonnet error. While the field is nil (until
  Task 8 sets it) such an ask is refused with a clear error.
- `End(blockID, key, text, errText, tokens)`: an unknown key or another block's is an error; a late End after the
  fallback is an error and changes nothing.
- `wsh sidechat end --key <id> [--error <why>] [--tokens <n>]`, hidden, block from `RpcContext`, the answer on stdin
  (capped 1 MiB, not read with `--error`), as `wshcmd-chatsuggest.go` does.
- The three commands get their real bodies; Ask validates as today and passes `ChatId`, `Btw`, `Anchor`, `Engine`.

Acceptance (focused tests): `go test ./pkg/sidechat -run
'TestStore|TestAsk|TestEnd|TestForkPrompt|TestBuildPrompt|TestSystemPrompt|TestLogLine'` covering: two chats of one
block listed newest first; a follow-up lands in its chat and its prompt holds only that chat's exchanges; an old
one-thread file opens as one chat; MaxThreads counts chats; a block with a stream answers through the fork (`End` →
done, `Model` session, tokens kept); no stream → sonnet with `asleep`/`nomod`; fork error and fork timeout → sonnet on
the same message with the fork's reason; unknown and late `End` refused; `resumed` refused while no runner is set and
run through a stub runner when one is. `go test ./pkg/wshrpc/wshserver -run 'TestSideChat'` including a round trip:
with an agentctl stream registered for the block, `SideChatAskCommand` puts `sidekey`/`sideprompt` on the stream,
`SideChatEndCommand` with that key makes the message done with `Model` session and the answer, and List shows it.
`go test ./cmd/wsh/cmd -run 'TestSideChat'` passes.

### Task 3: The arc mod forks a side question and hands the answer back
**Depends on:** none
**Model:** sonnet
**Files:** `claude/arc-mod/hooks/control-core.ts`, `claude/arc-mod/hooks/control-core.test.ts`, `claude/arc-mod/hooks/btw-core.ts`, `claude/arc-mod/hooks/btw-core.test.ts`, `claude/arc-mod/hooks/register.ts`, `pkg/remotemode/web/static/projectors.js`

Contract (fixed by Task 1, nothing to wait for): a control line `{"sidekey":"<id>","sideprompt":"<prompt>"}`, and the
hand-back `wsh sidechat end --key <id>` with the answer on stdin, or `--error <why>`, plus `--tokens <n>`.

- `controlMsg` reads it as `{ side: { key, prompt } }` (both filled); the `btw` branch goes. `Session.btw` becomes
  `side(key, prompt)`; `deliver` runs it at once, never held behind a turn, as `btw` was.
- `register.ts` `answerSide($, key, prompt)` replaces `answerBtw`: `$.model.fork({ prompt })` verbatim (wavesrv wrote
  the whole prompt), then the `wsh` call (`$.process.run`, 10 s); a fork that did not answer sends `forkFailure(r)`, a
  throw sends its message; a non-zero exit is logged to debug. Never throws; writes nothing into the session.
- `btw-core.ts`: `btwPrompt` and `btwNotice` go (`parseBtwNotice` stays: `transcriptprojection.ts` reads old notices);
  add pure `sideEndArgs(key, outcome)` and `forkTokens(usage)` (input + cache read + cache write + output).
- Mod rules (AGENTS.md "Claude Code mods"): no `setTimeout`; `claude plugin validate claude/arc-mod` passes.
- `btw-core.ts` is in the phone page's bundle: `task sync:remoteweb`, and commit `projectors.js`.

Acceptance: `npx vitest run claude/arc-mod/hooks/control-core.test.ts claude/arc-mod/hooks/btw-core.test.ts
pkg/remotemode/web/projectors.test.js` covers the side line parsed (and a line with only one of the two fields
ignored), `deliver` sending it to `side` mid-turn, the end args for an answer, an error and tokens, the token sum,
`parseBtwNotice` still reading an old notice, and the bundle current; `task check:ts` (which checks the mods) is clean.

### Task 4: The frontend store keeps a block's chats and the open one
**Depends on:** Task 1
**Model:** sonnet
**Files:** `frontend/app/view/agents/sidechatstore.ts`, `frontend/app/view/agents/sidechatstore.test.ts`, `frontend/app/view/agents/sidechatmodel.ts`, `frontend/app/view/agents/sidechatmodel.test.ts`, `frontend/app/view/agents/railaskpane.tsx`, `frontend/app/view/agents/agentdetailsrail.tsx`

The API Tasks 5, 6 and 7 build on, exactly:

- `useSideChats(blockId): SideChatThread[]` (newest first, `[]` for none); `useOpenSideChat(blockId): SideChatThread |
  undefined` — undefined while a passage is staged (new-chat mode), else the chat opened, else the newest;
  `openSideChat(blockId, chatId)` opens it and takes a staged passage back; `loadSideChats(blockId)` (List, once per
  block per app life, never rejects).
- `askSideChat(blockId, ask: { question, turns, chatId?, btw?, anchor?, engine? }): Promise<SideChatThread>`: a staged
  passage goes with a non-btw ask and makes it a new chat (`chatId` dropped); a `btw` ask never takes the staged passage
  (it stays staged); the answered chat is kept and becomes the open one; a failure puts a taken passage back and rejects.
- `showSideChat(agentId, blockId, chatId)`: `openSideChat`, then `openRailAsk(agentId)` (`agentrailstore.ts`), then the
  caret in the Ask box on the next frame, as `chatquotemenu.tsx`'s `ask` puts it there today.
- `sidechat:update` folds by `chatid` + `msgid` (late updates held as today), taking `model`, `fallback`, `tokens`.
- DEV hooks: `window.__sideChatFake(cmd: "ask" | "list", data)` returning a chat / a list, `__sideChatPush(update)`,
  `__sideChatReset()`.
- `sidechatmodel.ts` adds pure `engineLabel(model)` ("session fork", "sonnet", "resumed session"), `fallbackText(fallback)`,
  `chatBusy(chat)` / `anyBusy(chats)`, `chipTitle(chat)` (first question on one line), `canAskWholeSession(chat, msg,
  harness)` (the chat's last message, done, sonnet, fallback `asleep`, a Claude agent) and `btwAnchor(entries)` (the uuid
  of the last entry that has one, "" for none).
- Consumers keep building: the rail's `hasAsk` reads "has a chat, a staged passage or a send on its way" and the tab dot
  `anyBusy`; `railaskpane.tsx` draws the open chat with today's look and DOM (Task 5 redraws it).

Acceptance: `npx vitest run frontend/app/view/agents/sidechatstore.test.ts frontend/app/view/agents/sidechatmodel.test.ts`
covers list load newest first, ask into a new chat vs the open chat, a staged passage forcing a new chat, a btw ask
leaving the staged passage staged, `openSideChat` taking the passage back, an update folding into the right chat, the
busy dot over several chats, each label and fallback text, the button's condition and the anchor pick; `task check:ts`
clean. The tab coming back from List after a reload is the `rail-ask-side-chat` reload step, which Task 5 rewrites for
chats (the scenario reads the old store shape until then; Final runs after both).

### Task 5: The Ask tab: chips, the open chat, Follow up
**Depends on:** Task 4
**Model:** sonnet
**Files:** `frontend/app/view/agents/railaskpane.tsx`, `scripts/cdp/scenarios-rail-ask.mjs`, `docs/keyboard-shortcuts.md`, `docs/superpowers/specs/2026-12-08-ask-in-side-chat-design.md`

Draw the board (Prototype) in `railaskpane.tsx`, with DESIGN.md's tokens:

- Head: a row of chips, newest first, scrolling sideways when it overflows, the open chip marked (`aria-selected`,
  `[data-rail-ask-chip="<chatId>"]`, `[data-open]`), none marked in new-chat mode; under it "Nothing is sent to the agent"
  and, right, the open chat's engine (`[data-rail-ask-model]`, `engineLabel` of its latest message, `fallbackText` as its
  tooltip). A chip press is `openSideChat`.
- Feed: the open chat's turns as today; the first question of a /btw chat wears a mono `/btw` tag; a `session` message
  still answering shows its "Answering · N s" line and no streaming text or caret (a fork does not stream); an answer
  whose engine differs from the head's wears a small label (`[data-rail-ask-turn-model]`); under an answer that
  `canAskWholeSession` allows, an "Ask the whole session" button (`[data-rail-ask-whole]`) that asks the same question in
  the same chat with `engine: "resumed"`.
- Box: "Follow up…" with a chat open, "Ask about this passage…" with a passage staged, "Waiting for the answer…" while the
  open chat runs a turn or a send is on its way; a turn running in another chat does not lock it. The caret goes to the
  box when the open chat changes. Esc with nothing typed: takes a staged passage back (today's), else
  `focusChatBox(agent.id)`. `docs/keyboard-shortcuts.md` (its Ask lines) says so and drops "sonnet only".
- A one-line note at the top of the 2026-12-08 Ask spec: two of its decisions are replaced by the 2026-12-15 spec.

Acceptance: scenario `rail-ask-side-chat` (`scripts/cdp/scenarios-rail-ask.mjs`) rewritten for chats: its fake answers
`ask`/`list` with chats, its store helpers (they read `sideChatAtom` as one thread per block) read the chats, and its
steps show: a passage question starting its chat and chip (step 1 onward as today); the old step 7 now "a second passage
starts a second chat: two chips newest first, the open one marked; pressing the older chip shows its turns"; enough
chats to overflow the head, which scrolls sideways with the open chip in view; a follow-up landing in the open chat; a
`session` message answering with no streamed text, then done with the head reading "session fork"; a sonnet answer's
own label with its fallback; the box locked while the open chat's turn runs and free while only another chat's runs;
an asleep fallback answer showing "Ask the whole session", whose press sends `engine: "resumed"` with the chat's id and
draws the new turn under it; Esc in the empty box putting the caret in Chat's box; the reload step bringing the tab and
its chips back. Run the `arc:ux-check` code steps and report the motions you could not watch (the chip switch, the
head's label change at a fallback) in your commit message: Task 7 writes their hand-check lines. `task check:ts` clean.

### Task 6: Composers send /btw to a side chat; the old /btw path goes
**Depends on:** Task 4 (uses `askSideChat`, `showSideChat` and `btwAnchor`)
**Model:** sonnet
**Files:** `frontend/app/view/agents/agentcomposer.tsx`, `frontend/app/view/agents/sleepingtranscript.tsx`, `frontend/app/view/agents/chatcomposer.tsx`, `frontend/app/view/agents/agentsubmit.ts`, `frontend/app/view/agents/chatpending.ts`, `frontend/app/view/agents/chatpending.test.ts`, `frontend/app/view/agents/chatlive.test.ts`, `frontend/app/view/agents/chattakeback.test.ts`, `frontend/app/view/agents/chatpane.tsx`, `pkg/wshrpc/wshrpctypes_agents.go`, `pkg/wshrpc/wshserver/wshserver_agents.go`, `pkg/wshrpc/wshserver/agentcontrol_test.go`, `pkg/agentctl/agentctl.go`, `pkg/agentctl/agentctl_test.go`, `frontend/app/store/wshclientapi.ts`, `frontend/types/gotypes.d.ts`, `pkg/wshrpc/wshclient/wshclient.go`

- `useAgentSend`'s `send` catches `/btw <question>` before both sleeping branches: `askSideChat(blockId, { question,
  turns: turnLines(entries), btw: true, anchor: btwAnchor(entries) })`. The box lets go of the text as a send does; a
  failed ask puts it back with an error toast. Nothing is typed into the terminal, no agent is woken, no pending bubble.
- Where the chat shows (spec "Chat"): a new `onBtwAsked(chat)` option of `useAgentSend`. Chat's composer
  (`chatcomposer.tsx`) and the sleeping transcript's (`sleepingtranscript.tsx`, through an `AgentComposer` prop) pass
  `showSideChat`; without it (an agent row, the idle section, a lead card) the chat starts and an info toast says it is
  in that agent's Ask tab.
- `askBtw`, `onBtwTyped`, the `btw` pending kind (and its uses in the tests listed) and `PendingCommand`'s /btw card go
  (`BtwCard` stays for old notices).
- `AgentBtwCommand`, `CommandAgentBtwData`, `AgentControlMsg.Btw`, `agentctl.Msg.Btw` and their tests go;
  `task generate`.

Acceptance: `npx vitest run frontend/app/view/agents/chatpending.test.ts frontend/app/view/agents/chatlive.test.ts
frontend/app/view/agents/chattakeback.test.ts` (a /btw has no pending kind and pends no bubble); `go test
./pkg/wshrpc/wshserver -run 'TestAgentControl'` and `go test ./pkg/agentctl` pass; `task check:ts` clean. The UI this
changes is shown by the `btw-side-chat` scenario Task 7 writes: the /btw opening its chat in the rail, nothing typed
into the agent, the failed ask's toast with the /btw back in Chat's box, and a sleeping agent not woken.

### Task 7: Chat's one-line link, the btw-side-chat scenario, and the notes
**Depends on:** Task 4 (reads `useSideChats` and calls `showSideChat`), Task 3
**Model:** sonnet
**Files:** `frontend/app/view/agents/chatbtwlink.ts`, `frontend/app/view/agents/chatbtwlink.test.ts`, `frontend/app/view/agents/chatmodel.ts`, `frontend/app/view/agents/chatitemeq.ts`, `frontend/app/view/agents/chatitemeq.test.ts`, `frontend/app/view/agents/chatsteplist.ts`, `frontend/app/view/agents/chatsteplist.test.ts`, `frontend/app/view/agents/unreadturns.ts`, `frontend/app/view/agents/unreadturns.test.ts`, `frontend/app/view/agents/chatconversation.tsx`, `frontend/app/view/agents/slashcommands.ts`, `pkg/remotemode/web/static/projectors.js`, `scripts/cdp/scenarios-btw-side-chat.mjs`, `scripts/cdp/scenarios.mjs`, `CHANGELOG.md`, `docs/hand-checks.md`

- `withBtwLinks(items, chats)` in `chatbtwlink.ts` adds, for each /btw chat, a `you` command item carrying `sideChat: {
  chatId, question }` after the top-level item holding its anchor (after a whole agent group when the anchor is one of
  its parts), at the head when the anchor is empty, and nowhere when the anchor is gone. `ChatConversation` merges it
  beside `withLostBash`, reading `useSideChats`, and draws it as the board's pill (`[data-chat-btw-link="<chatId>"]`,
  aria-label "Open the side chat: <question>"), whose press is `showSideChat`. `chatitemeq.ts`, `chatsteplist.ts` and
  `unreadturns.ts` treat a `sideChat` item as they treat a /btw card (no turn boundary, no unread boundary, compared by
  chat). `slashcommands.ts`'s comment on /btw says where it goes now. `task sync:remoteweb`, commit `projectors.js`.
- CHANGELOG: one `Changed` line for the person (a /btw opens its own side chat in the Ask tab, answered from the whole
  session, with follow-ups; Chat keeps a link), `<!-- big -->`, `<!-- shot: none -->` (a run has no CDP to make the
  picture), and the scenario calls `h.whatsnewShot("btw-side-chat", { selector })` so a retake has it.
- `docs/hand-checks.md`, `(arcterm)` lines: a real /btw mid-turn answered by the session fork in the Ask tab; a /btw to a
  sleeping agent answered by sonnet without waking it; "Ask the whole session" on a real sleeping Claude agent; a /btw
  from a Cockpit row's box (toast, chat in the Ask tab); the link press, the chip switch and the head's label change at
  a fallback (motion).

Acceptance: `npx vitest run frontend/app/view/agents/chatbtwlink.test.ts frontend/app/view/agents/chatsteplist.test.ts
frontend/app/view/agents/unreadturns.test.ts frontend/app/view/agents/chatitemeq.test.ts
pkg/remotemode/web/projectors.test.js` (link after its anchor, after a group holding it, at the head, dropped; it starts
no turn and is no unread boundary; two links of different chats differ; the bundle current); `task check:ts` clean.
New scenario `btw-side-chat` (registered in `scripts/cdp/scenarios.mjs`, Task 4's fake protocol) on a fixture Claude
agent in Chat, with steps that show: typing `/btw Which tests cover the TTL change?` opens the rail on Ask with one
chip, marked, the `/btw` tag on the question and the caret in the Ask box, nothing typed into the agent's block and no
pending bubble; the link drawn after the last message; a second /btw making a second chip, newest first; the board's
state (two chats, the open one answered by the session fork, a follow-up answered, the head reading "session fork",
the link in Chat), shot for the Prototype; pressing the first link in Chat opening the first chat; a failed ask (the
fake rejects) showing the toast with the /btw back in Chat's box and no chip added; a /btw to a sleeping fixture agent
sending no wake and showing the sonnet answer's "asleep" fallback.

### Task 8: "Ask the whole session" reads a sleeping agent's session file
**Depends on:** Task 2
**Model:** sonnet
**Files:** `pkg/sidechat/resumed.go`, `pkg/sidechat/resumed_test.go`, `pkg/wshrpc/wshserver/wshserver_sidechat.go`, `pkg/wshrpc/wshserver/wshserver_sidechat_test.go`

Decision (spec): no wake; one headless fork of the sleeping agent's session file, answered from the whole session.

- `pkg/sidechat/resumed.go`: pure `ResumedArgs(session, model string) []string` = `--resume <session> --fork-session
  --no-session-persistence --setting-sources= --disable-slash-commands` (`consult.RunClaude` adds `--tools ""
  --strict-mcp-config` itself when `Tools` is empty, and `--model` from `CallOpts.Model`; no sonnet `--system-prompt`).
- `wshserver_sidechat.go`: before `Ask`, an ask with `Engine` `resumed` is refused for a block that is no Claude agent
  or has no session to resume. The session is the `--resume` value in the sleeping block's command line (`sleepAgent`
  writes it into `cmd:args`, `wshserver_agentsleep.go:421`; `agentobserve.SessionRef` reads one from a command line),
  the folder its `cmd:cwd`, the model its args' `--model` when they name one. Set `Chats.Resumed` to a runner that
  re-reads those and calls `consult.RunClaude` in that folder on the ask's env with `OnText` (it streams); an error there
  fails the message.
- Run the flag set once against a throwaway session (`claude -p` in a temp folder that runs one tool, then the
  resume-fork with these args) and confirm it answers and leaves no new session file; if a flag is refused, use the
  nearest set that answers with no tools, and say which in the commit message.

Acceptance: `go test ./pkg/sidechat -run 'TestResumed'` (the args) and `go test ./pkg/wshrpc/wshserver -run
'TestSideChat'` (session, folder and model read from a block's meta; refusals for a non-Claude block and one with no
session; a resumed ask appended to its chat with `Model` resumed through a stub `consult` call) pass.
