# Long replies: sections stand apart

Date: 2026-12-15 · Brainstorm: `.superpowers/brainstorm/chat-prose-clarity/brainstorm.json`

**Prototype:** D:\work\arcterm\.superpowers\design\chat-prose-clarity\project

The canvas holds one board, `Spacing.dc.html`: one real reply drawn twice, today's spacing on the left and the new
spacing on the right.

## Goal

An agent's long reply splits into sections you can see, the way Claude Desktop draws a reply. Today a section title
sits about 6px under the text above it, the same gap as between two paragraphs, so a reply reads as one block.

## What exists today

- Agent text is drawn by `MarkdownMessage` (`frontend/app/view/agents/markdownmessage.tsx`) with the `.agent-md`
  rules in `frontend/tailwindsetup.css`. In Chat the reply is 14px on a 1.65 line (`PROSE` in `chatconversation.tsx`,
  passed through `CouncilText` in `councilchat.tsx`).
- A paragraph has 0.4em below it (about 6px). A heading (`#` to `####`) is 15px, weight 600, with 0.3em above and
  below (about 5px). A list is indented 1.1em with no gap between items. A link is accent-coloured and underlined only
  on hover.
- Agents almost never write `#` headings. In the long replies (400+ characters) of the last 40 arcterm sessions,
  1 of 80 replies had a heading. 33 used a line that is only bold text as a title instead, 71 such lines in all, from
  `**Checks**` (8 characters) to 71 characters. 57 of the 71 are followed right away by a list. So a rule that
  spaces only `#` headings would change almost no reply.

## Design

### 1. What starts a section

A section starts at a Markdown heading (`#` to `####`) or at a line that is only bold text, such as `**Checks**`.

A bold-only line is a top-level paragraph whose only content is one bold span, with an optional colon after it
(`**Done:**` and `**Done**:` both count). A bold line inside a list item or a quote is not a section title, and
neither is a paragraph that has bold words and plain words on the same line.

A paragraph whose first line is only bold text, with the text under it on the next line (a line break, no blank
line), counts too: Chat and the council draw it as a line of its own (`whitespace-pre-wrap` in `CouncilText`,
`councilchat.tsx:375`), so it looks like a title. 2 of 65 bold-only lines in the recon were written this way
("**Next step**", "**What I tested and ruled out**"). Agent's call (builder check).

### 2. The space

- A section title gets 20px of space above it, like Claude Desktop (board `Spacing.dc.html`).
- The first line of a reply gets no space above it, title or not.
- The space under a title stays as today (about 6px).
- Paragraph gaps, the list indent, the gap between list items and the link style stay as they are.
- 20px is the gap at Chat's 14px text. Some places draw replies at other sizes (12.5px to 15px). The builder picks
  a fixed 20px or an em value (about 1.43em) and says which in the plan.

### 3. Where it applies

Every long reply gets the new space:

- Chat: an agent's reply (`chatconversation.tsx`).
- The council: `councilchat.tsx`, `councildiscussion.tsx`, `councilsummary.tsx`.
- The pair view: `pairpane.tsx`, `peerpane.tsx`, `chatpairrelay.tsx`.
- The rail's side chat: `railaskpane.tsx`, `railcouncilpane.tsx`.
- The compact transcript: `compacttranscript.tsx`.
- The two agent feeds drawn by `NarrationTimeline` (an agent's reply at 13px, `narrationtimeline.tsx:981`): the
  cockpit's agent card (`agentrow.tsx:603`) and the Jarvis lead's transcript (`leadcard.tsx:984`). Builder
  question 1: the person said yes to both.

Small cards keep today's spacing: the memory card, plan preview, launcher peek, the pet's peek, Jarvis notes, the
palette's notes view, Study's read view, the office dialog's step feed (`officedialog.tsx:385`, the third
`NarrationTimeline` caller) and the rest of the 24 files that render `MarkdownMessage` or `CouncilText`.

Long replies opt in through `MarkdownMessage` (a prop or a class, passed on by `CouncilText`, and by
`NarrationTimeline` to the agent reply it draws). A place that sets nothing looks as it does today.

## Build notes

- The "is this a section title" test is a pure function in its own `.ts` file with a `.test.ts` beside it
  (heading, bold-only line, bold with a colon inside and outside, a bold first line with a line break and text under
  it, bold words mixed with plain words on one line, bold inside a list item, bold inside a quote, the first block of
  a reply).
- Colors and sizes follow `DESIGN.md`; no raw hex.
- A CDP scenario step shows a Chat reply with two bold titles and one `#` heading, and checks the 20px gap above each
  title and no gap above the first line.
- One `CHANGELOG.md` line under Changed, written for the user.

## Out of scope

- Paragraph spacing, list indent and spacing, link underlines, text size: the person chose sections only.
- A neutral "graphite" theme like Claude Desktop's flat grey (an idea from the 2026-11-18 session): not decided here.
- Asking agents to write `##` headings instead of bold lines.
