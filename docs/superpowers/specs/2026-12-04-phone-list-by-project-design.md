# Phone list by project, a question answered in its agent's row

Date: 2026-12-04. Initiative: Kael sync 12-04 (`effort:e6cc6bed`), chunk "Phone list grouped by project, a question
answered in its agent's row". The idea comes from Kael's fork (2ed7c8004), which built it on a model where hand-over
is gone and every live agent can be driven from the phone. arcterm keeps hand-over, so this spec takes the list's shape
and joins, and keeps main's three kinds of agent row.

## Why

The phone's main view (`mainView`, `pkg/remotemode/web/static/phone.js:705`) is a stack of sections: Questions,
Handed over, Waiting at the desk, Agents, Runs, Computer. A question sits in Questions, apart from the agent asking it,
which sits further down under Agents or Handed over; with several projects running, the person reads a question with
no idea which of the listed agents it belongs to, and the same agent shows up twice. An escalated question (the
Gatekeeper passed it to you) cannot be answered from the phone at all: it lands under "Waiting at the desk" with "Clear
it at the desk" (`BuildWaiting`, `pkg/remotemode/waiting.go:65`), and the phone buzzes a second time for it.

## What changes

1. **The list is grouped by project.** One group per project, headed by the project's name, holding that project's
   agents: handed over and not. The Handed over and Agents sections go; a handed agent is a row in its project's group
   marked "On phone".
2. **A question is in its agent's row.** The row of an agent that is asking draws the question under its line, and a
   question the phone can answer in place is answered there. A permission prompt shows in the row the same way.
3. **An escalated question is a question.** It is answerable from the phone like any other, and escalating it does not
   buzz the phone again.

Runs (read-only, run workers grouped per run), Waiting at the desk (held runs, gates, other attention the phone cannot
clear) and Computer stay as they are, after the projects.

## The list

### Order

- Sections, top to bottom: **Questions** (only questions no listed agent owns, below), the **project groups**,
  **Waiting at the desk** (Shown; titled "Held runs" when every item is a held run, as today), **Runs**, **+ New**,
  **Computer**, then the off footer.
- **+ New** loses its place at the right of the Agents heading (that section goes) and always sits above Computer, as
  `newAgentButton` (`phone.js:1022`) already does when there are no agents; it stays the page's only New agent button.
- Rows in a group: by state as today (`listedStateOrder`, `pkg/remotemode/agents.go:179`: asking, permission, input,
  working, idle), then longest wait first, then name.
- Groups: the group whose first row comes first in that order leads (a project with an asking agent before one whose
  agents only work), ties by project name. So the top of the list is always what waits longest on you.

### Which project a row is in

The agent's own project: `ListedAgent.Project` / `HandedAgent.Project` (the roster's). A question's own `Project`
(the channel name, else its block's cwd folder, `remoteBlockInfo`, `pkg/remotemode/remote.go:511`) is not used for a
question joined to an agent, since the two can differ; an orphan question keeps its own.

### Joining a question to its agent

- The join key is the block oref `"block:<id>"`. `WaitingQuestion.ORef` already carries it (`waiting.go:72`) and
  `HandedAgent.ORef` too (`agents.go:113`); `ListedAgent` gains an `ORef` field set the same way from `Agent.BlockId`.
- A question whose oref matches a listed or handed agent goes in that agent's row. One with no match (a run worker's
  ask, a channel-less ask whose tab is not listed) stays in the Questions section at the top, drawn as today
  (`questionCard`).
- The server joins and orders: a pure Go function (`BuildList` in a new `pkg/remotemode/list.go`) takes the questions,
  handed agents and listed agents and returns the groups and the orphan questions. The page only draws what it gets.
- `GET /api/waiting` gains `projects` (the groups) and `orphans` (the questions no agent owns, which the Questions
  section draws), both always arrays, and keeps `questions`, `handed`, `agents` and `runs` as they are:
  the chat's inline ask (`readAsk`, `chat.js:478`, matching `q.oref === agent.oref` in `chatAskCard`,
  `chatmodel.js:256`) and New agent's created-agent check read them. `questions` keeps every question, joined or not.

The wire shape, exactly: a group is `{"project": string, "rows": [row]}`; a row is
`{"kind": "handed"|"takeable"|"listed", "handed"?: HandedAgent, "agent"?: ListedAgent, "question"?: WaitingQuestion}`.
`handed` is set on a `handed` row and `agent` on the other two (`listed` is not takeable); `question` is the
WaitingQuestion joined to it, if any. Absent fields are omitted, not null.

## A row

Every row keeps what it shows today (name, state dot and chip, the second line), plus:

- **Handed** (`kind: handed`): marked "On phone"; a tap opens its chat (`#agent/<tab>`), as `handedRow` does.
- **Takeable**: a tap takes it and opens its chat (`takeAgent`, `phone.js:449`), as `agentRow` does; a refused take
  shows its reason on the row (`takeNotice`).
- **Listed, not takeable**: muted and not a button, as today.

### The question in the row

- Drawn under the row's line in the question card's look: header and question text.
- **Answered in place** when the chat would answer it inline: one question, single-select, with options
  (`chatAskCard`'s rule; reuse that predicate, do not write a second one). Each option is a button; a tap posts
  `/api/answer {oref, askid, answers}` as `sendAnswer` does (`phone.js:945`). While it posts the row's options are
  disabled; on success the list refreshes; a 409 shows the gone notice in the row (`GONE_NOTICE`) and refreshes.
- **Otherwise** (several questions, multi-select, free text only) the row shows an **Answer** button that opens the
  full-screen `answerView` (`phone.js:846`) for that question, as a Questions card does today.
- A press on an option or Answer does not also open or take the agent: a row is a head (the button `handedRow` and
  `agentRow` draw today, holding name, chip and line and the `data-handed-row` / `data-agent-row` the scenarios
  read) plus, below it and outside it, a block for the question or the permission buttons. Buttons are never nested.
  The block does not use the `.card` class, which stays the Questions section's cards.
- Double-tap guard: a second press while one posts is ignored (Kael's `state.pressed`).

### A permission prompt in the row

- Every agent in the permission state shows the prompt's line ("Wants approval: …", as its second line does today).
- A **handed** agent's row also draws **Approve** and **Deny**, which post `/api/agents/<tab>/approve|deny` with the
  row's `permid` (`HandedAgent.PermId`, shipped in 6e852ca4e). A 409 shows its reason in the row and refreshes.
- A takeable agent's row draws no buttons: tapping it takes it, and its chat shows the permission card. A not
  takeable agent's row only shows the line.

## Escalated questions

- `wshrpc.AttentionItem` gains `AskORef` (`json:"askoref,omitempty"`): the asking block's oref, set on `ask` items and
  on `escalation` items whose card names a still-pending ask (`BuildAttention`, `pkg/jarvis/attention.go:330-365`,
  which already knows that oref when it suppresses the ask). `task generate` after.
- `BuildWaiting` turns an `escalation` item whose `AskORef` has a pending ask into a `WaitingQuestion` for that ask,
  instead of a Shown row. Its push key is `"ask:" + AskORef` (the same key the ask had before it escalated), so
  `pusher.go`'s dedup (`pusher.go:60`) does not buzz again. An escalation with no pending ask stays a Shown row.
- An escalated question is usually a run worker's, so it lands in the Questions section (no listed agent owns it).

## The header

Unchanged. The title (`needYouTitle`, `model.js:80`) and the count line (`countsLine`, `model.js:146`) already count
every question (joined or not, from `questions`), the Shown items and each agent in the permission or input state once
per tab (`needYouTabs`), so they agree with the list without a new "N waiting" rule. (Revised 2026-12-04 in plan
review: an earlier draft's "N waiting" would have disagreed with the title.)

## Keeping the reader's place

A refresh (every poll, and after an answer) redraws the list; the page keeps its scroll offset across the redraw, and
an open notice stays on its row while the row is still there.

## Not in scope

- Kael's removal of hand-over, its single `PhoneList` answer replacing `questions/handed/agents/runs`, and its
  initiative rows and actions (Keep going, Stop, Acknowledge): main has no conductor.
- Driving a non-handed agent's permission from the list: take it first.
- The chat view, New agent, Runs rows and Computer section are unchanged.

## Tests

- Go, `pkg/remotemode/list_test.go`: the join by oref (handed and listed), an orphan question, group order by the
  first row, row order inside a group, a question joined to an agent takes the agent's project, an agent in two
  states is not listed twice (handed wins over listed, as `listedAgents` drops handed today).
- Go, `waiting_test.go`: an escalation with a pending ask becomes a question keyed `ask:<oref>`; one without stays
  Shown. `pkg/jarvis/attention_ask_test.go`: `AskORef` on ask and escalation items. `handler_test.go`:
  `/api/waiting` carries `projects` and still carries `questions` with every question.
- JS, `pkg/remotemode/web/model.test.js` and `chatmodel.test.js` (vitest): the exported row-question predicate, and
  which view shows (empty or main) from `orphans` and `projects`.
- CDP: `scripts/cdp/scenarios-remote.mjs` `remote-phone` step 1 asserts the new section list (Questions, the project
  groups, Held runs, Runs, Computer) on the `main` fixture, whose questions stay orphans so its question steps keep
  working. New steps on a new `joined` preview fixture (main plus asking agents that own its questions, and one
  orphan): a single-select question answered from its agent's row, the row losing it; a multi-select row's Answer
  opening the answer view; a withdrawn question's 409 notice in its row; Approve on a handed agent's row reaching the
  preview; the scroll offset kept across a poll. `remote-phone-new` step 1 finds + New above Computer.
  `cmd/remotepreview/main_test.go` follows.

## Docs

`docs/remote-phone.md`: the intro (lines 1-10), "The Agents list" (102-147) becomes the project list, and "Hand an agent
to the phone" (187-216) says a handed agent shows in its project marked On phone. The hand check for the phone list in
`docs/hand-checks-9.md` (585-590) is updated or replaced by a new line under today.
