# Review the sidebar: close or keep each agent

Date: 2026-12-14. Status: design, from a brainstorm (`.superpowers/brainstorm/sidebar-review/`).
Mockup: `.superpowers/design/sidebar-review/project/B-review-page.dc.html` (clickable: the Close / Keep switches work).

## Why

Agents pile up in the Agent sidebar. Today you close them one by one (row menu, the header's X), pick several rows and
Close N, or wait for the ✓ Close chip an agent gets after it commits (`2026-10-08-done-close-suggestion-design.md`).
Nothing goes through every agent, reminds you what each one did, and lets you decide close or keep in one pass.

## What it is

A model reads each agent in the sidebar and writes a short summary: what it did and what is left. It suggests Close or
Keep. You confirm or flip each one, then one button closes the ones you picked.

- **Scope:** every agent in the sidebar, working and asking ones too. **Agent's call:** asleep agents (process gone,
  state idle) and Background-lane agents are in, since they are agents you would close; plain terminals
  (`kind: "terminal"`) and dismissed agents are out. **The page follows the project filter** (builder question 2, the
  person's answer): with a project picked, it reads only that project's agents (`filterAgents`,
  `agentsviewmodel.ts:1308`), so Close N never reaches an agent the sidebar is hiding.
- **Layout:** a review page on the Agent surface's stage (the mockup). The sidebar does not change.

## Starting it

A **Review** button opens the page and shows pressed while it is open.

The person chose "a button in the sidebar header", on the claim that the project filter and the grouping switch sit
there. They do not: both are the app bar's split button on the Agent surface (`projectswitcher.tsx` `joined` +
`railmodebutton.tsx`, mounted at `frontend/app/cockpit/app-bar.tsx:158`). **The Review button goes in the app bar
beside that split button** (builder question 4, the person's answer), shown only on the Agent surface, as
`RailModeButton` is. The mockup draws it in a header over the list; the placement follows this section, not the mockup:
there is no new header over the list.

**Moved 2026-12-17:** the person folded Review into the list-mode half, which now opens a Sidebar panel drawn like
Settings (Group by, Auto sort, Row shows, Hidden apps), with Review sidebar as the button at its foot
(`railmodebutton.tsx`). The app bar has no Review button. What the button said at rest the panel's trigger says:
`data-rail-review` is `shown` while the page shows and `waiting`, with a dot, while a review waits behind an opened agent;
the foot then reads Back to review, and Close review while the page shows. Decision 2 below stands with "the Review
button" read as that foot button.

## The page

Groups, top to bottom:

1. **Suggested to close** (count).
2. **Suggested to keep** (count).
3. **Still reading** (count): agents haiku has not answered yet, `Reading…` as their summary.
4. **Kept earlier, no new turn** (count), folded: agents you kept in an earlier review that have had no turn since.

Each row: status glyph (`·` idle in `ink-faint`, `✳` working in `working`, `?` asking in `asking`), the agent's title,
`project · state · age`, the summary (`secondary`, 13px), and a **Close / Keep** switch (a two-button segmented control;
the picked half `surface-selected`, the other transparent `muted`). Each switch starts on the suggestion. A row's
title dims to `secondary` while it is set to Close.

Header: the title "Review the sidebar", a line like `6 of 7 read · 2 skipped, kept earlier`, and **Read again**.

Footer (sticky): `N agents will close. Their conversations stay in Conversations.`, then **Cancel** and the primary
**Close N agents** (`bg-accent`, the page's one accent). With nothing set to Close it reads **Close nothing** and does
nothing but leave.

Colors are `@theme` tokens only (DESIGN.md); the mockup's hex values are the Claude defaults of those tokens.

## Reading each agent

- **Rules decide where they are sure:** asking or working → Keep; idle, last turn ended on a git commit and read
  (`doneSuggestion`, `frontend/app/view/agents/donesuggest.ts:56`) → Close.
- **Haiku reads every agent once** and writes its summary, and the suggestion where the rules are not sure. Its input is
  the transcript tail (`ClaudeTailMessages`, `pkg/agentsessions/tailmessages.go:75`) plus the agent's facts: state, age,
  last commit, unread count.
- **Calls run from wavesrv, two at a time.** `study.RunHeadless` (`pkg/study/headless.go:83`) starts its one-minute
  timeout before it waits for one of its two slots, so wavesrv must feed it two calls at a time, never all at once.
  `chatsuggest.RunClaude` (`pkg/chatsuggest/chatsuggest.go:294`) shows the call shape: no tools, no MCP, no settings,
  an empty work folder.
- **Cache by transcript size:** a result is kept per session id and transcript size. Read again re-reads only agents
  whose transcript grew; opening the page again costs nothing for unchanged agents.
- Results stream to the page as they land.
- **Agent's call: only Claude agents are read.** `ClaudeTailMessages` reads Claude transcripts only. A codex or pi agent
  gets the rules' suggestion (Keep when it has none) and the summary line `No summary: only Claude agents are read for
  now.` in `ink-faint`; it never sits in Still reading.

## Keep

Keep means do not close now. In the next review a kept agent sits in the folded **Kept earlier** group, is not read
again, until it has a new turn; then it is read and judged like any agent. The kept mark is stored per session id with
the transcript size at the time of Keep.

**When the mark is written** (builder question 3, the person's answer): pressing Close N, or Close nothing, marks every
row still on Keep, whether you pressed Keep or left the suggestion. Cancel, Esc and leaving the page mark nothing.

## Closing a busy agent

You may switch a working or asking agent to Close. The footer then says it plainly, before the click, in a
`warning-soft` line with an `asking` dot: `<title> is still working and will be stopped.` or
`<title> is asking you; its question will be dropped.` Close N closes it with the rest, no extra confirm.

**Runs (builder question 1, the person's answer):** engine sessions (`AgentVM.runId` set: a run's lead, workers,
reviewers) are not on the page; the engine closes them at merge, and runs keep their own Close run and bulk close. An
agent that started a run with `wsh runs start` is on the page, and closing it closes only that agent, never its landed
run's sessions (no `startedRunTabIds`, and no `runs` argument to `confirmCloseAgents`).

## Where the page lives

A stage view of the Agent surface, opened by the Review button the way the Canvas gallery opens. Opening an agent from a
row or from the sidebar shows its Chat; a **Back to review** button returns to the page with the picks kept (a jotai atom,
since only the Agent surface stays mounted). Esc closes the page; Cancel does too.

## Loading, empty and errors

- The page opens at once with every agent as a row: rule-decided rows carry their suggestion, the rest sit in Still
  reading until haiku answers.
- A read that fails or times out shows `Could not read this agent.` with Keep; Read again retries it.
- With no agents: `No agents to review.`
- Closing goes through the normal close path (`confirmCloseAgents`, `agentactions.ts`, without its own confirm); a row
  whose close fails stays, with the error line under it.

## Motion

- Opening the page is a surface change: shown at once, no motion.
- A summary that arrives fades in on the Fluid ease at `durMicro`; its row moves to its group on the layout spring.
- The Close / Keep switch is a press: no motion.
- After Close N, closed rows fold away on `springReveal` (height to 0); the sidebar rows leave as they do today.
- Kept earlier opens and folds on `springReveal`.
- Reduced motion: every one of these shows at its end state.

## Left to the builder

- The haiku prompt and how many tail messages it reads.
- The cache key (session id + transcript size) and where it is kept, and where the kept marks are kept.
- A pure `reviewmodel.ts` (grouping, rules, counts, footer and warning text) with `reviewmodel.test.ts` beside it.
- The wshrpc command that reads the agents and streams results (`task generate` after adding it).
- A CDP scenario that opens the page, flips a switch, sees the warning for a busy pick, and closes.
- A `CHANGELOG.md` line under Added (`<!-- big -->` with its shot).

## Decisions made at planning

Made by the run's lead (autonomous run, nobody at the cockpit), 2026-12-14. Each says why. Where one differs from a line
above, this section stands.

1. **The page is a centre mode of the Agent surface, `"review"`** (`agentcenter.ts` `CenterMode`), drawn by
   `AgentCenterPane` beside council, project, held and pair. The spec's "the way the Canvas gallery opens" is out of
   date: the gallery moved to Library. A centre mode keeps the terminal grid mounted and hidden, as the Agent surface
   rules require. It shows with no agent focused too, since `AgentCenterPane` covers that branch.
2. **One button carries both Review and Back to review.** The app bar's Review button reads **Back to review** while a
   review is open behind an agent the person opened (from a row or from the sidebar), and shows pressed while the page
   is on screen. Pressing it while pressed closes the page as Cancel does. Why: the spec asks for a Back to review
   button but gives it no place, and one control in one place leaves nothing to find.
3. **The picks belong to a review session**, a module-level jotai atom (`reviewstore.ts`) holding the review's row ids,
   the answers, the person's flips and the close errors. Opening an agent keeps the session (Back to review). Cancel, Esc,
   Close N and Close nothing end it. Why: the spec's "picks kept" plus "Esc and Cancel mark nothing". A session that
   outlived Cancel would bring old picks back unasked.
4. **A row's pick is the person's flip, else its suggestion.** Only flips are stored. An untouched row follows its live
   suggestion (an agent that starts working moves to Keep), and a flipped row stays as flipped. **Rows sit in the group of
   their suggestion, not of their pick**, so flipping a switch never moves the row under the pointer.
5. **The rows are fixed when the page opens and narrowed by the live roster.** Rows are the review's ids that are still
   in the review roster now. An agent closed elsewhere, or hidden by a new project filter, leaves the page, so Close N
   never reaches a row the sidebar hides. An agent that appears later joins at **Read again**.
6. **The review roster** is `model.agentsAtom` less: plain terminals and detached claude jobs (`kind` `"terminal"` or
   `"background"`: a detached job has no tab for the close path and has its own Dismiss); engine sessions (`runId` set);
   ended workers and final-stage rows (`isEndedWorkerId`, `isFinalStageId`: rows with no tab); launches still pending
   (`model.pendingLaunchesAtom`); dismissed agents (`dismissKey` in `model.dismissedAtom`). Then
   `filterAgents(…, projectFilter, false)`.
7. **The harness is `(agent.agent || "claude").toLowerCase()`**, as `chatCapable` reads it. Only `"claude"` is read.
8. **Rules:** asking, working, or asleep while asking (`sleeping.asking`) → Keep. Idle, awake and `doneSuggestion` true →
   Close, with doneSuggestion's inputs as the sidebar row reads them: `unreadAgentsAtom`, `model.lineageAtom`'s runs,
   `runningBackgroundTasks(backgroundTasksAtomFor(id))` and `runQueueAtom`. Asleep → no rule (the tree never offers ✓
   Close on an asleep agent). Where a rule decides, haiku's suggestion is not used; its summary still is.
9. **Cache and kept marks are keyed by the cleaned transcript path**, not the bare session id. A Claude transcript's file
   name is its session id, so for Claude this is the spec's key. The path is also the one id codex and pi sessions have,
   so a kept mark works for every runtime. **Both live in one file**, `<wave data dir>/sidebar-review.json`
   (`{"reads": {path: {size, summary, suggest, at}}, "kept": {path: {size, at}}}`). It is written atomically (temp file and
   rename), and each write drops entries untouched for 30 days. Why a file: reopening the page after a restart also costs
   nothing for unchanged agents, and the file stays small (one short entry per session).
10. **"A new turn" means the transcript grew.** A kept agent stays in Kept earlier while its transcript size is at most the
   size marked at Keep.
11. **What wavesrv answers, per agent** (`SidebarReviewResult.status`): `read` (summary and suggestion, fresh or cached),
   `kept` (Kept earlier, with the cached summary when one exists for that size, else `Kept earlier.` in `ink-faint`),
   `skipped` (not Claude: never read),
   `empty` (no transcript yet: "No conversation yet." in `ink-faint`, suggestion from the rules else Keep) and `failed`
   (error text). Every agent that needs no call is answered first, in input order. The haiku reads follow as they land.
   A failed read is not cached, so Read again retries it. **Read again** is the same command sent again: cached answers
   come back at once and only grown transcripts are read.
12. **Two at a time:** two worker goroutines each run one `study.RunHeadless` call at a time, so the one-minute clock of
   at most two calls is running while they wait for a slot. Cancelling the stream (the page closes, Read again)
   cancels its context: queued reads are dropped and calls in flight end.
13. **The haiku call reads the last 12 messages** (`ClaudeTailMessages(path, 12)`, about six turns, each clipped at 1,500
   characters), with the facts: title (name and task), project, state with its age, whether the last turn ended on a git
   commit, and the unread count. It answers two tagged lines, `SUMMARY:` (at most two short sentences: what the agent did
   and what is left, in English) and `SUGGEST: close` or `SUGGEST: keep`. An answer with no summary is a failed read. A
   suggestion other than `close` reads as Keep. The summary is clipped to 300 characters. Why 12: enough to see the last
   few asks and answers, and a short prompt keeps the 60 s haiku call well inside its limit.
14. **Close N** writes the kept marks first (`ReviewSidebarKeepCommand`, the rows D17 marks), then
   closes the Close rows one by one through `closeTabLogged`, carrying on past a failure (`closeSessionsEach` in
   `agentactions.ts`, beside `confirmCloseAgents`). The closed rows go on the reopen stack. There is no confirm, and no
   `startedRunTabIds` or `runs` argument. A failed keep-mark write is logged and does not stop the closes. With no
   failure the closed rows fold away and the page then leaves; with one, the page stays and the failed rows keep their
   error line. **Close nothing** writes the kept marks and leaves.
15. **Copy:** the footer reads `1 agent will close. Its conversation stays in Conversations.` for one, and
   `Nothing will close.` for none (the canvas's line). The button reads `Close 1 agent` / `Close N agents` /
   `Close nothing`. The header line is `<read> of <to read> read`, with
   `· <k> skipped, kept earlier` when k > 0. "To read" counts the Claude rows with a transcript that are not kept
   earlier. A row's age is since its state began (`stateSince`, `idleSince`, `sleeping.since`), and an asleep agent's
   state reads `asleep`.
16. **The changelog picture** comes from the Final run: the scenario calls `h.whatsnewShot("sidebar-review", …)`, and the
   line says `<!-- shot: none -->` until the lead swaps in `<!-- shot: 1.19.0-sidebar-review.webp -->` and commits the
   picture, because `whatsnew.test.ts` fails a `shot:` file that does not exist yet (the council-figures plan did the
   same).
17. **Kept earlier rows carry the Close / Keep switch too**, starting on Keep. Set to Close, one closes with the rest.
   Left on Keep, its mark is written again at Close N (same size, fresh date, so the 30-day prune keeps it). **Which
   Keep rows get a mark:** rows whose answer is `read`, `kept` or `skipped`, and any row the person flipped to Keep
   themselves, each when it has a transcript path. A row still reading, or whose read failed, gets no mark unless the
   person flipped it. This narrows the line in "Keep" above ("marks every row still on Keep"). Why: a row nobody has
   read would otherwise fold away, unread, into the next review's Kept earlier, which is the very thing that group must
   not hide.
18. **A global binding, `review-sidebar` ("Review the sidebar"), with no chord**, lands on the Agent surface and opens the
   page (`openReview`). It serves the palette and the changelog line's `<!-- try: review-sidebar -->`. Why no chord: each
   open can start haiku calls, as New council costs tokens and has none (`new-council` in `bindings.ts`). Why not
   `agent:review`, as planned: that id is already the document review's `r` binding (and a cockpit action), and What's
   new's Try it finds a binding by its id, so two bindings on one id could run the wrong one (settled while building).
