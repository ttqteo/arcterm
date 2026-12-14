# Chat: context popover and footer branch + total tokens

Date: 2026-12-14. Brainstorm: `.superpowers/brainstorm/chat-context-popover/brainstorm.json`.
Prototype: `.superpowers/design/chat-context-popover/project/Main.dc.html` (clickable), `States.dc.html`.

## Intent

From Chat, see how full the context is and what fills it (Messages, Memory files, System tools, MCP, Skills, …), the
way Claude Desktop's Context popover shows it. Also show the git branch and the session's total tokens at the bottom
left of Chat's footer.

## What exists today

- **Chat footer** (`frontend/app/view/agents/chatfooter.tsx`): one right-aligned group — account, study toggle,
  model chip, permission-mode chip, `ContextRing` (`chatfooter.tsx:702`). The ring is a plain `div` with a `title`
  tooltip; it has no click. The left side of the line holds only the asleep words.
- **Agent details rail** (`sessionsection.tsx:333`, `ContextPart`): stacked bar, one row per group with lists folded
  under, cache line, free space, autocompact buffer, read time and Refresh. Read on click only.
- **Pure logic**: `ctxbreakdown.ts` (`contextGroups`, `fmtTok`, `freeTokens`, `compactBuffer`, `readAgo`,
  `cacheMinutes`, `rewriteNow`), tested in `ctxbreakdown.test.ts`.
- **Store**: `ctxbreakdownstore.ts` keeps one state per folder (`idle | reading | ready | failed`), with
  `readCtxBreakdown(cwd, refresh)` and a DEV seed hook `window.__arcCtxBreakdown.seed`.
- **Backend**: `pkg/ctxbreakdown/read.go` runs `claude -p --no-session-persistence /context` in the folder: ~30 s,
  one run in flight per folder, cached 30 min (errors 1 min). It measures a fresh session, so it knows what loads every
  turn, not this conversation's Messages.
- **Live percent**: arrives every turn from the statusline (`cmd/wsh/cmd/wshcmd-statusline.go`,
  `context_window.used_percentage`) as `agent.usage.contextpct` / `contextmax`; Chat uses `contextPctNow(...)`.
- **Branch**: `liveBranches(archive, agents)` in `agentsidebarmodel.ts:1011` (agent id → branch, from the session
  archive); the rail has `railState.branch`.
- **Total tokens**: `liveTokensAtom` in `livetokensstore.ts` (agent id → session token total, cache reads included —
  the figure the sidebar row shows, e.g. 1.6M), formatted by `formatTokens` (`rowcols.ts`).

## Design

### 1. Where it opens

A click on the context ring in Chat's footer opens a popover over the composer. It opens upward, right-aligned to
the ring, frosted like the model and mode menus (`MENU` classes in `chatfooter.tsx:268`: `rounded-[10px] border
border-edge-mid frost shadow-popover`), about 360 px wide. Esc and a click outside close it; the ring is a real
`button` with `aria-expanded` and `aria-haspopup="dialog"`, and shows the hover fill while the popover is open.

Contents, top to bottom (Main.dc.html):

- Head: "Context", then "**20%** used" and "195.7k of 1M". *Agent's call (builder question 5): the window is
  always `agent.usage.contextmax` (live, the agent's own model), as the rail uses; `CtxBreakdownData.windowtokens`
  (the headless run's default model) is ignored. When the fixed groups exceed the live context, Messages is already
  clamped to 0 (`contextGroups`) and the bar is drawn from `max(live, fixed)`, so it may fill a little past the head's
  percent; no note.*
- Stacked bar. **As in Claude Desktop, the bar fills only as far as the context is used** (segments are each group's
  tokens over the window, on the `bg-border` track), not to 100% as the rail's bar does.
- One row per group from `contextGroups`: swatch, label (+ count), tag ("Compact shrinks" / "every turn"), tokens,
  percent, chevron when it has rows or a note. **Each row's percent is of the whole window** (Messages 10%), not of
  the context in use as `CtxGroup.pct` is today. Messages carries "≈" (it is an estimate).
- A group row folds open to its note and rows (memory files, skills with "+N more", custom agents, MCP servers).
  Rows do not open files.
- Cache line ("Cache warm 43m · after that the next turn rewrites these 195.7k"), only while the cache has a
  countdown (`cacheMinutes(...) != null`), as in the rail.
- "Free 801k · autocompact keeps 3k".
- Bottom row: **Compact** (sends `/compact`, as `chatlocalcards.tsx` does), then "Read 4 min ago" and **Refresh**.

### 2. When the breakdown is read

Opening the popover calls `readCtxBreakdown(cwd, false)` when the folder's state is `idle`. A `failed` state stays
until Try again; opening does not retry it. A cached `ready` shows at once;
the backend's per-folder dedupe and 30 min cache make every later open instant, and the rail and the popover share
one read. Refresh calls `readCtxBreakdown(cwd, true)`.

Messages stays live: every render recomputes `contextGroups(data, liveTokens)` with `liveTokens` from the turn's
live percent × window, so Messages moves every turn while the every-turn groups come from the last read.

### 3. Branch and total tokens (footer, bottom left)

The left of Chat's footer line shows the git branch (lucide `GitBranch` 12 px, name in `text-secondary`), a `·`,
then the session's total tokens in `text-muted`, e.g. "main · 1.6M tokens". No folder name. The total's `title`
gives the exact count ("1,612,408 tokens processed this session, cache reads included").

- Branch: `liveBranches(...)` for the agent; any branch shows, the default one included (not `notableBranch`).
  None known (not a git repo, scan not loaded yet): the branch and its `·` are left out.
- Total: `liveTokensAtom` for the agent; absent or 0: left out.
- Layout: the line reads `[branch · total] … [account] [model] [mode] [ring]`. *Agent's call (builder question 3):
  the account keeps today's rule and is cut to nothing first (`flex-[1_1000_0%]`); next the branch name truncates
  (`min-w-0`, shrink weight 1); the total and the right group never shrink.*
- *Agent's call (builder question 2): in a bubble's window (`noAccount={inBubble}`) the left part is left out, like
  the account, so the bubble's one line keeps to model, mode and context. ChatFooter's opt-out prop covers both
  (rename it, e.g. `compact`).*

- While asleep or falling asleep (`asleep || dozing` in `chatcomposer.tsx`), the branch and total are hidden: the
  left shows only the moon and its words, as today, and branch · total come back on wake (builder question 1, your
  answer). No data source for sleeping agents is needed.

### 3b. Shorter English chip

The English chip in the footer's right group drops "only · all agents" (answer 5): `ENGLISH_ON_TEXT` in
`frontend/app/view/study/studytoggle.ts` becomes "English", so the pill reads "English · until 18:00" inside the
English hours and "English" outside them, with the level pill beside it as today. The tooltip keeps "English only is
on for every agent …" unchanged. The off texts ("English: off", "English: off for today", "English: off in <project>")
and the study agent's "English · tutor" pill stay. Update `studytoggle.test.ts` and any CDP scenario that asserts the
old words (grep `English only · all agents` in `scripts/cdp/`).

### 4. States (States.dc.html)

- **First open, reading**: head and percent at once; skeleton bar and rows; "Reading what fills the 195.7k from Claude
  Code's /context… about 30 s. It runs beside the agent and adds nothing to the conversation."; cache line and
  Compact still shown; bottom right says "Reading…". A refresh while data exists keeps the data (`reading.prev`) and
  shows "Reading…" in place of the read time.
- **Read failed**: the error ("Couldn't read /context: <error>."), red dot + words, **Try again** (refresh).
- **Non-Claude agent (pi)**: no `/context`; the popover shows only the head, a plain bar and "pi does not report what
  fills its context.", and Compact. No read is started. *Agent's call (builder question 6): Compact shows for every
  awake agent, as Chat's `/compact` card already sends it with no runtime check (`chatlocalcards.tsx:541`); no
  capability flag.*
  *Revised during the build (decision 5): Chat is drawn only for Claude agents (`chatCapable`, `chatmode.ts`), so no
  pi agent ever opens this popover, and the pi words were dropped. The reachable view of this kind is a Claude agent
  that reports no window: head, plain bar, Compact.*
- **Asleep**: the figures dimmed; head says "20% at last turn"; no Compact, no cache line. Otherwise it behaves as
  awake: opening it reads the folder when `idle`, and Refresh works. *Agent's call (builder question 4): the read
  measures the folder in a headless session, not the sleeping agent, so sleep is no reason to skip it, and an asleep
  agent after a restart (store `idle`) then needs no state of its own.*
- **Footer, no git repo**: only the total. **Narrow Chat**: the branch truncates first.

### 5. Motion

- Popover open/close: `PopoverReveal` / `popoverReveal` from `motiontokens.ts`, origin bottom-right (the ring), as
  the model and mode menus open.
- Group fold: `foldReveal` as in the rail's `CtxGroupRow`; chevron rotates 90°.
- Skeleton → data: crossfade (`microFade`); bar segments do not animate in from zero.
- Footer left part appearing on first read: `foldX` / `usePartMotion` like the account part.
- All respect reduced motion.

## Build notes (left to the builder)

- Share the drawing with the rail: lift the bar, group rows and footer out of `sessionsection.tsx` `ContextPart` so
  both places draw the same pieces, rather than a second copy. The rail keeps its own percent basis (of context in
  use) and full-width bar; the popover passes "of window". Add the window basis as a pure helper in
  `ctxbreakdown.ts` with a test.
- The `/chat context` card (`chatlocalcards.tsx` `ContextBody`) may reuse the same view.
- Pure logic goes in `.ts` with tests beside it (e.g. which footer-left parts show, window-percent rows).
- Verify with a CDP scenario that seeds the breakdown with `window.__arcCtxBreakdown.seed` (no headless claude): the
  footer's left side, the popover open with groups, one group folded open, and the reading and failed states.
- `CHANGELOG.md`: one `Added` line, `<!-- big -->` with its `<!-- shot: … -->`.
- `docs/keyboard-shortcuts.md` only if a key opens it (none planned).

## Decisions made at planning (autonomous run, 2026-12-14)

Nobody was at the cockpit for this run, so the lead made these calls. Each one says why.

1. **Shared pieces take a `layout: "rail" | "popover"` prop.** They live in a new `ctxbreakdownview.tsx`: the bar,
   the group list with its fold state, and the cache line. The rail keeps what it draws today: the tag under the name
   (its 300 px width needs that), ChevronDown/ChevronUp, percent of the context in use, a full-width bar, and file rows
   that open in the File tab. The popover follows Main.dc.html: the tag inline, a ChevronRight that turns 90° on open,
   "≈" after Messages, percent of the window, a bar filled only as far as the context is used, and plain rows. Why:
   one drawing, and the rail's look and its `rail-context-breakdown` scenario stay as they are.
2. **The ring's `title` stays as today** ("Context 42%", plus the tokens and note past the warn line). Why: the
   `agent-chat` scenario's step 30 asserts that exact title, and the button's hover fill and `aria-haspopup="dialog"`
   already say that it opens something.
3. **The popover reuses `ChipMenu` / `useChipMenu`, not a second copy.** `ChipMenu` gains `role` (`"menu"` by default,
   or `"dialog"`) and a panel class, so the popover keeps all of the menu's handling: close on a press outside, on
   Escape and on Tab out; close when the chip loses its box; `data-owns-keys`; the body portal; placement `top-end`
   with offset 8. On open, focus moves to the panel (`tabIndex={-1}`), so Tab walks its buttons. Escape puts focus back
   on the ring. Why: the hard part (closing, and not stealing Escape from the Agent surface) is already solved there.
4. **The folder the breakdown is read in** is `railCwdsAtom[agent.id] ?? agent.cwd`, the same key the rail uses, so
   the two share one read. When neither is known, the first open resolves it with
   `resolveCwd(agent.transcriptPath, agent.blockId)` (`agentcwdresolve.ts`, as `shipstore.ts` does). Why: Chat alone
   has no resolved folder for an agent the rail has not shown.
5. **When the breakdown can be read.** It is read only for a Claude agent (`(agent.agent || "claude") === "claude"`)
   with a known folder and a known `usage.contextmax`. Any other case is the "unreadable" view: the head, a plain bar
   filled to the percent, and Compact while awake. It shows no words of its own. No read starts in the unreadable
   view. Why: Messages needs the window, and the read needs a folder. *Revised during the build:* the first version also
   gave a non-Claude runtime the words "`<runtime>` does not report what fills its context." (§4, pi). They were
   dropped because Chat renders only for `chatCapable` (Claude) agents, so no page could ever show them. The runtime
   check on the read stays.
6. **The cache line belongs to one agent.** `agentCacheStatusAtom` holds the status of the agent the rail loaded
   last. A new `agentCacheStatusIdAtom` in `cachestatusstore.ts` records which agent that is, and the popover shows
   the cache line only when it is the Chat's own agent. It is set at both places the store writes the status
   (`showCacheStatus`, and the remembered-status write in `loadCacheStatusForAgent`). With no status there is no cache
   line. While the popover is
   open, its countdown and "Read N min ago" redraw once a minute. Why: a bubble Chat of another agent, or a hidden
   rail, must never show another agent's countdown.
7. **Falling asleep.** `ChatFooter` reads `useFallingAsleep(agent.id, asleep)` itself (`fallasleepstore.ts`).
   `asleep || dozing` hides the footer's left part and Compact. The asleep look (dimmed, "at last turn", no cache
   line) is for `asleep` only. Why: `chatcomposer.tsx` then changes by one line (the prop rename).
8. **Asleep lists every group, dimmed.** The spec says asleep "otherwise behaves as awake"; the board's "+4 more groups"
   is short for the board. The asleep head reads "**20%** at last turn" with no tokens figure, as on the board.
9. **The total keeps the word "tokens" at every width** ("1.6M tokens"). The narrow board's bare "1.6M" is not
   followed: that would need width measuring, and the branch truncating is what keeps the line on one row.
   - Text: `formatTokens(n)` (`agentsviewmodel.ts`) + " tokens".
   - Title: `${n.toLocaleString("en-US")} tokens processed this session, cache reads included`.
10. **The footer's left part flexes as `flex-[1000_1_0%] max-w-max min-w-min`, and inside it is a grid.** The
    columns are `grid-cols-[auto_minmax(0,max-content)_auto_auto]`: the icon, the branch name (`truncate`), the `·`
    and the total. The account keeps `flex-[1_1000_0%]`.
    - Why the basis of 0: the line's wrap never pushes the right group to a second line for the sake of the branch.
    - Why the grow weight of 1000 and `max-w-max`: the left part gets its full width first, and the account takes what
      is left. Narrowing, the account goes to nothing first, then the branch truncates.
    - Why the grid: `min-w-min` must keep the icon, the `·` and the total whole without counting the branch text. A
      flex row would not do that: a `nowrap` truncating child adds its full text to the parent's min-content, whatever
      the child's own `min-w-0`, and the right group would wrap at 420 px. A `minmax(0, max-content)` column adds 0 to
      the min-content and still grows to the full name when there is room.
    - *Revised after the plan review*. The first version used a flex row and would not have truncated.
11. **The `/chat context` card (`ContextBody`) is left as it is.** The spec says "may", and nothing asks for it (YAGNI).
12. **Compact** closes the popover, then sends `/compact` with `submitToAgent(blockId, "/compact")`, as
    `chatlocalcards.tsx` does.
13. **CHANGELOG picture.** The big line lands with `<!-- big --> <!-- shot: none -->`, because `whatsnew.test.ts`
    fails a `shot:` file that does not exist. The scenario calls
    `h.whatsnewShot("chat-context-popover", { selector: <the popover> })`, so the run's Final leaves
    `public/whatsnew/1.19.0-chat-context-popover.webp` behind. At wrap-up the lead swaps in
    `<!-- shot: 1.19.0-chat-context-popover.webp -->` and commits the picture.
14. **Motion is a hand check.** Nobody watches motion in a run. The popover reveal, the group fold, the
    skeleton-to-data crossfade and the left part folding in each get a `- [ ]` line in `docs/hand-checks.md`.
