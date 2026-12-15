# /btw as a side chat

**Date:** 2026-12-15
**Brainstorm:** `.superpowers/brainstorm/btw-side-chat/brainstorm.json`
**Prototype:** `.superpowers/design/btw-side-chat/project/AskThreads.dc.html` (static board: the Ask tab with a side
chat opened by /btw, its chips, and the one-line link in Chat)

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

### One side chat per question *(answer 4; board)*

Each /btw starts its own side chat, named by its question. Chips in the Ask tab's head switch between them, and a
follow-up stays in the open one.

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
4. **The Ask tab.** Its head shows one chip per chat, newest first, the open one marked. The feed shows the open chat;
   the box at the bottom ("Follow up…") adds to it.

## Left to the builder *(confirmed)*

- **Opening:** a /btw opens the rail on the Ask tab when it is hidden, and puts the caret in the side chat's box, as
  Ask does when it opens (`railaskpane.tsx:97`). Esc goes back to Chat.
- **Storage:** the sidechat store keeps several chats per agent block, not one (`store.Get(blockID)` today). A chat is
  named by its first question, kept across restarts, and pruned with its block; `MaxThreads` counts chats.
- **Chips:** newest first; when they overflow the tab's head, they scroll sideways. Closing a chat is the builder's
  call.
- **The fork:** its prompt carries only that chat's earlier questions and answers (and the passage, for a passage
  chat). How many forks may run at once is the builder's call; sonnet keeps its limit of 2.
- **Fallback to sonnet:** a pi agent, a mod that is not running, a session with no finished turn, or a fork that cannot
  answer while the agent works (below). Each answer's label says which one answered.
- **A sleeping agent** *(builder question 1, your answer):* sonnet answers at once, and the agent stays asleep. A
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
- A CDP scenario shows a /btw opening its side chat, the chips, and the one-line link in Chat.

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
