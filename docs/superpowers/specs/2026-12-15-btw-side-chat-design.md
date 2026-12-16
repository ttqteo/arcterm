# /btw as a side chat

**Date:** 2026-12-15
**Brainstorm:** `.superpowers/brainstorm/btw-side-chat/brainstorm.json`
**Prototype:** `.superpowers/design/btw-side-chat/project/AskThreads.dc.html` (static board: the Ask tab with a side
side chats in one scroll, and the one-line link in Chat)

## Intent

A side question in arcterm should feel like Claude Desktop's side chat: a chat of its own beside the main Chat, drawn
like a chat, with a box to follow up.

Typing /btw in Chat opens the side chat in the right panel and answers there, not as a card in Chat. *(answer 1)*

## Today

- **/btw.** Chat's composer sends it to the session's arc mod (`askBtw`, `frontend/app/view/agents/agentsubmit.ts:118`
  → `AgentBtwCommand`, `pkg/wshrpc/wshserver/wshserver_agents.go:600` → `agentctl.Send(... Msg{Btw})`). The mod runs one
  tool-less `$.model.fork` with `btwPrompt(question)` and writes the answer into the session as a system notice the
  model never reads (`answerBtw`, `claude/arc-mod/hooks/register.ts:439`; `claude/arc-mod/hooks/btw-core.ts`). Chat
  draws it as a `BtwCard` in Claude's column (`chatconversation.tsx:641`). One answer, no follow-up. A pi agent, or a
  mod that is not running, makes `AgentBtwCommand` fail, and Chat types `/btw …` into the terminal instead.
- **Ask.** Select text in Chat and press `a` (`chatquotemenu.tsx`). The rail's Ask tab (`railaskpane.tsx`) opens with
  the passage staged. Each question is one fresh `claude -p` on sonnet in wavesrv (`pkg/sidechat`), with no tools and
  no session, carrying the passage, the thread so far and the agent's last 20 Chat turns cut to 4,000 characters in
  all (`prompt.go` `CapTurns`). Answers stream (`Event_SideChatUpdate`). There is **one thread per agent block**
  (`store.go`, `chats.go:87`), kept across restarts. The tab widens with the shared wide grip (`wideTabOf`,
  `agentrailtabs.ts`). Finished answers are drawn as Markdown (`MarkdownMessage`). Spec:
  `docs/superpowers/specs/2026-12-08-ask-in-side-chat-design.md`.
- **Claude Desktop** (the person's screenshot): the right pane has tabs, one per side chat (titled by its question)
  plus files, and a `+`. A side chat is drawn like the main chat, with copy and pin under an answer and a
  "Follow up…" box at the bottom.

## Decisions

### Who answers *(answer 2, the judge's pick)*

A /btw and every follow-up go to the mod's fork of the session, with the earlier side questions and answers of that
side chat folded into its prompt, and the answer is written into the Ask thread. A pi agent, a mod that isn't running,
or a session with no finished turn yet gets Ask's sonnet call instead of /btw typed into the terminal. Each answer's
model label says which one answered.

Why (the judge): Ask's sonnet call sees at most 4,000 characters of the agent's turns in all, while the fork reads the
whole session from the cache (`register.ts:436`). Moving /btw onto sonnet would answer from far less than it does
today. The judge dropped: a side agent of its own (a live process with tools), a headless `claude -p --resume
--fork-session` (likely misses the prompt cache, ~470 MB a call), and keeping the card in Chat (answer 1 rules it out).

### A passage question uses the fork too *(answer 3)*

A question on a selected passage also goes to the session fork, with the passage at the top. Sonnet answers only where
there is no fork.

This overrides the Ask spec's choice of a cut transcript (2026-12-08, "Side chat chạy bằng gì").

### One tab per side chat *(changed 2026-12-16; this replaces every "one scroll" below)*

The person saw Claude Desktop's side chat tabs and asked for tabs here. The Ask tab shows one chat at a time under a strip
of tabs (`railasktabs.tsx`), one per chat, named by its first question, oldest first:

- The box adds to the chat shown and locks only for that chat's turn, so two tabs can each run a question. Each tab keeps
  its own draft and its own place in the scroll. A tab whose chat is being answered wears the green dot.
- The New side chat tab (one per agent) has no chat yet: the `+` opens it, and so does staging a passage, which waits there
  while another tab is shown. Its question starts a chat, whose tab takes its place. A /btw opens its own tab.
- Closing a tab (the × on the one shown, a middle click, Delete) deletes nothing. The `⌄` menu, there once the tabs do not
  fit or one is closed, lists every chat and opens a closed one again; so do a link in Chat, a question in it, and the
  empty new tab's Reopen button. Closed tabs are remembered over a restart, in localStorage (`agent.sidechat.closed`).
- The pane is drawn in Chat's own styles: its prose, its bubble and its box.

### One side chat per question, drawn as one scroll *(answer 4; changed after the run, replaced by tabs 2026-12-16)*

Each /btw starts its own side chat, named by its question. Answer 4 had chips in the Ask tab's head switch between
them. After the run, the person asked for no parts: "just a scroll chat is ok". So the Ask tab draws every chat of the
agent in one scroll, oldest first, with a faint rule where a chat starts after another, and no chips. The box
("Follow up…") adds to the newest chat, the one at the end of the scroll. A link in Chat opens the tab scrolled to
where its chat starts.

*Agent's call:* the chats stay apart underneath, so each fork's prompt still carries only its own chat's questions and
answers: a /btw or a passage starts a new topic, and its follow-ups continue it.

This overrides the Ask spec's one thread per agent.

### A passage starts a new chat *(answer 5)*

Pressing `a` on a passage always starts a new side chat, named by your question, with the passage at its top.

### Chat keeps a one-line link *(answer 6; board)*

A small line where you typed the /btw, with the question. Clicking it opens that side chat. It replaces the `BtwCard`
for new /btw questions.

## How it fits together

1. **Chat.** A /btw typed in the composer no longer waits for a notice. It asks the side chat (a new chat, no passage)
   and writes the one-line link into Chat at the place it was typed. Pressing `a` on a passage stages it as today; the
   question asked from the Ask box starts a new chat with that passage.
2. **wavesrv (`pkg/sidechat`).** The store keeps several chats per agent block. Each ask either starts a chat or adds
   to one (by chat id). For an ask, wavesrv picks the engine: the fork when the block has a session mod stream, else
   sonnet. For the fork it sends the mod the question, the passage and the chat's earlier answered exchanges over the
   control stream (`agentctl`), as `AgentBtwCommand` does today; for sonnet it runs the call it runs today.
3. **The mod.** The side-question handler runs `$.model.fork` with a prompt built from Claude Code's /btw rules, the
   passage, the chat so far and the question. It hands the answer, or why there is none, back to wavesrv (for example
   through a `wsh` subcommand, as the mod already hands chat suggestions back with `wsh chatsuggest`), not into the
   session as a notice. `$.model.fork` returns the whole answer at once, so a fork answer does not stream: the message
   stays "answering" until it lands.
4. **The Ask tab.** One scroll of every chat, oldest first. The box at the bottom ("Follow up…") adds to the newest
   chat; with a passage staged it starts a new one.

## Left to the builder *(confirmed)*

- **Opening:** a /btw opens the rail on the Ask tab when it is hidden, and puts the caret in the side chat's box, as
  Ask does when it opens (`railaskpane.tsx:97`). Esc goes back to Chat.
- **Storage:** the sidechat store keeps several chats per agent block, not one (`store.Get(blockID)` today). A chat is
  named by its first question, kept across restarts, and pruned with its block; `MaxThreads` counts chats.
- **One scroll** (changed after the run): no chips; every chat in one feed, oldest first. Closing a chat is the
  builder's call.
- **The fork:** its prompt carries only that chat's earlier questions and answers (and the passage, for a passage
  chat). How many forks may run at once is the builder's call; sonnet keeps its limit of 2.
- **Fallback to sonnet:** a pi agent, a mod that is not running, a session with no finished turn, or a fork that cannot
  answer while the agent works (below). Each answer's label says which one answered.
- **A sleeping agent** *(builder question 1, your answer; its button's wake is replaced: see "Builder decisions",
  "Ask the whole session" reads the session file)*: sonnet answers at once, and the agent stays asleep. A
  sonnet answer for a sleeping Claude agent has an "Ask the whole session" button: it wakes the agent, waits for its
  mod's control stream, and asks the fork again in the same chat, so the chat then holds both answers. Today's /btw
  wakes the agent first (`agentcomposer.tsx:200` runs before the /btw branch at `:250`); the new /btw is caught ahead
  of the wake branch. Sleeping agents are common: idle agents sleep after the person's "After" setting, or after 1
  minute when one holds 1.5 GB or more (`pkg/agentsleep/agentsleep.go:23`).
- **Old /btw cards:** transcripts that already hold a /btw notice still draw it as a card. A new /btw writes no notice
  into the session.
- **Claude Code's own /btw**, typed in the terminal, does not change.
- This changes two decisions of the Ask spec (2026-12-08): the cut transcript becomes the fork, and one thread per
  agent becomes one chat per question.
- A CDP scenario shows a /btw opening its side chat in the scroll, and the one-line link in Chat.

## Risk: the mod path while the agent works

The Ask spec dropped the mod path because it did not run while the agent was answering: 27 of 27 turns, from the
2026-11-19 council on chat suggestions. That finding was about chatsuggest's headless call through the mod. /btw is
most useful while the agent works, so the builder checks first that `$.model.fork` answers mid-turn through the
control stream. Where it does not, the question falls back to sonnet, and the label says so.

## Out of scope

- A split pane beside Chat at half the window (Desktop's layout). The rail's wide grip stays as it is.
- Copy and pin buttons under a side answer.
- The brainstorm pane sending an option label that starts with `/` as a slash command (found during this brainstorm;
  a separate bug).

## Builder decisions (2026-12-15, autonomous run)

The run that builds this had nobody at the cockpit, so the builder made the calls left to it, and one the code forced.
Each is here with why.

### "Ask the whole session" reads the session file; it does not wake the agent *(changes builder answer 1)*

The answer to builder question 1 asks the button to wake the agent, wait for its mod's control stream, and ask the
fork again. That cannot answer: `$.model.fork` replays the main thread's last request, and returns `nothing-to-fork`
"before the first request" (the engine's `ModelForkResult`; `btw-core.ts` `forkFailure` already words it "this session
has not finished a turn since it started"). A woken agent resumes with no request made, and an agent slept idle is woken
with no nudge (`wakeText`, `wshserver_agentsleep.go`), so the fork would fail every time and fall back to sonnet again.

So the button runs one headless fork of the sleeping agent's own session file instead: `claude -p --resume <session>
--fork-session --no-session-persistence` in the agent's folder, on the agent's account and model, with no tools, no MCP
servers, no settings and no slash commands (the flag set `pkg/boarddrawer` and `pkg/memhygiene` already use), and the
same /btw rules and prompt as the mod's fork. It answers from the whole session, as the person asked, and the agent
stays asleep, which their answer also asked for (no relaunch, no RAM back). It costs what the wake would have: a
resumed session's first request writes the whole conversation to the cache either way. Its answer is labelled
"resumed session". Its calls share sonnet's two slots, since each is a claude process too.

### The /btw rules move to wavesrv

wavesrv builds the whole fork prompt (`pkg/sidechat`: the /btw rules of `btwPrompt`, adapted to a passage and a chat's
earlier exchanges, then `BuildPrompt` with no turns) and sends it to the mod, which forks it verbatim and hands the
answer back. Why: the resumed fork needs the same rules, and one copy in Go is the single source; the mod becomes a pipe
with no prompt of its own.

### The wire

- The control stream carries a side question as `{"sidekey": <message id>, "sideprompt": <the prompt>}`, new fields
  rather than `btw`: a session still running an older mod ignores a line it does not know, and its question falls back
  to sonnet when the fork's wait runs out, where reusing `btw` would have written a stray notice into that session.
- The mod hands the answer back with `wsh sidechat end --key <id>` (the answer on stdin; `--error <why>` when the fork
  gave none; `--tokens <n>`, the fork's input + cache read + cache write + output, as the 2026-11-19 council counts), the
  way chat suggestions come back through `wsh chatsuggest end`.
- `AgentBtwCommand`, `agentctl.Msg.Btw` and the mod's notice-writing `answerBtw` go. `parseBtwNotice` and `BtwCard`
  stay, for the notices old transcripts hold.

### Picking who answers, and falling back

- No mod control stream for the block (`agentctl.Has`): sonnet at once. Its reason is "asleep" when the block sleeps
  (`blockAsleep`), else "no session mod" (a pi or codex agent, a mod that is not running).
- A stream: the fork. The message is "answering" from the send. A fork that fails for any reason (`nothing-to-fork`
  for a session with no finished turn, an API error) or does not answer within `sidechat.Timeout` (120 s, the same
  ceiling for a hang that sonnet's call has) becomes a sonnet call on the same message, its reason the fork's.
- A message records the engine that answered (`model`: `session`, `sonnet` or `resumed`) and, for sonnet in place of
  the fork, why (`fallback`). The pane shows the open chat's engine in its head, as the board does ("session fork"),
  and a small label under any answer whose engine differs from the head's, so every answer says who answered.
- No ack from the mod before the fork runs. The spec's risk (does the fork answer mid-turn?) is retired by evidence: a
  /btw asked mid-turn was answered by the fork, and its answer once also drafted the running request, which commit
  24ece2d5b fixed (CHANGELOG "A /btw asked while the agent is still working answers only your side question"). The mod
  runs a side question without holding it behind the turn, as it ran /btw. The only case an ack would speed up is a
  session on an older mod, which waits out the 120 s once per question until it restarts.
- How many forks at once: no cap beyond one running turn per chat (its box locks). Each fork is asked by hand and reads
  the session's own cache; sonnet keeps its 2 slots.

### Chats

- The store keeps chats, each with its own id, its block, whether /btw started it, and for a /btw chat its anchor (the
  uuid of the last Chat entry that has one when the /btw was sent). A thread kept from before becomes one chat with the
  block id as its id. `MaxThreads` (200) counts chats, the oldest by last activity going first; a block's chats go with
  the block.
- A chat's name is its first question: no title field, nothing to keep in step.
- The store keeps chats newest first, by when the chat started; the pane draws them reversed, oldest first, so they do
  not reorder as chats get answers.
- No closing a chat: the scroll holds them all, and a close would also take its link out of Chat.
- A staged passage (`a`) puts the box in "new chat" mode: the box says "Ask about this passage…", and the question starts
  a new chat at the end of the scroll. A link in Chat scrolls to its chat and leaves the staged passage staged.
- The open chat is per agent block and survives tab switches: it is where the scroll goes (a link in Chat, the last ask),
  never where the box adds. With none chosen it is the newest chat.
- A follow-up in a passage chat carries the passage through the chat's earlier exchanges (`BuildPrompt` writes each
  exchange's own passage), not again at the top.

### Chat

- A /btw is caught ahead of the composer's wake branch, so a sleeping agent is not woken; it starts a new chat (no
  passage, with Chat's recent turns for sonnet). No pending bubble: the ask returns at once with the chat queued, and
  the link draws from the store.
- A /btw never takes a passage staged with `a`: a /btw chat has no passage, and the staged one stays for its own
  question.
- Where the chat shows: the catch is in `useAgentSend`, which every agent composer shares. The Agent surface's two
  (Chat's box, and a sleeping agent's transcript box) open the rail on the Ask tab with the new chat open and the caret
  in its box. The Cockpit's composers (an agent row, the idle section, a lead card), which have no rail beside them,
  start the chat and say so in a toast naming the agent; the chat waits in that agent's Ask tab. Why: one place handles
  /btw for every box, and no box opens a panel the person cannot see.
- The one-line link is drawn after the top-level Chat item holding the chat's anchor, at the head of the conversation
  when the anchor is empty (the /btw was the first thing typed), and not at all when the anchor is gone (a /clear, a
  compaction that cut it). An anchor inside an agent group (a reply's uuid sits on its prose part) puts the link after
  the whole group, so a /btw asked mid-turn sits at the end of that turn while it runs; splitting a group around a link
  would reflow the turn under the reader. The link is a `you` command item carrying the chat, so every place that
  already passes over a /btw's card (turn boundaries, unread turns) passes over it too.
- Esc in the Ask box with nothing typed and no passage staged puts the caret back in Chat's box.
- A failed ask (wavesrv unreachable) puts the /btw back in Chat's box with a toast; it is never typed into the terminal.
