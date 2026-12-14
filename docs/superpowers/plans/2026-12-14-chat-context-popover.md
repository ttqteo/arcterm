# Chat: context popover, footer branch and total tokens

**Spec:** `docs/superpowers/specs/2026-12-14-chat-context-popover-design.md` (read its last section, "Decisions made at planning": each task below implements some of those decisions)
**Verify:** `node scripts/verify.mjs`
**Setup:** `node scripts/worktree-junctions.mjs prepare`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs chat-context-popover rail-context-breakdown study-toggle agent-account`
**Prototype:** .superpowers/design/chat-context-popover/project/Main.dc.html

### Task 1: Share the context drawing between the rail and the popover, with a window-percent helper
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/app/view/agents/ctxbreakdown.ts`, `frontend/app/view/agents/ctxbreakdown.test.ts`, `frontend/app/view/agents/ctxbreakdownview.tsx`, `frontend/app/view/agents/sessionsection.tsx`

Goal: lift the bar, the group rows (with their fold state and "+N more") and the cache line out of `sessionsection.tsx`
`ContextPart` into a new `ctxbreakdownview.tsx`. Both the rail and the popover draw these same pieces (spec decision 1).

Interface that Task 3 uses (keep these names and props):
- `ctxbreakdown.ts`: `ofWindow(groups: CtxGroup[], windowTokens: number): CtxGroup[]` returns copies with
  `pct = tokens / windowTokens × 100` (0 when the window is 0 or less), and leaves its input unchanged.
- `ctxbreakdownview.tsx` exports:
  - `type CtxLayout = "rail" | "popover"`.
  - `CtxBar({ groups, layout, windowTokens })`: the rail fills to 100% on the `bg-border` track; the popover passes
    `total={windowTokens}` to `StackedMeter`, so the bar fills only as far as the context is used.
  - `CtxGroupList({ groups, layout, onOpenFile?, dim? })`: it owns the open and show-all state. Rail layout: the tag
    under the name, ChevronDown/ChevronUp, file rows open through `onOpenFile`. Popover layout: the tag inline, a
    ChevronRight that turns 90° on open, "≈" after an `estimate` group's label, and rows that are never buttons. The
    fold uses `foldReveal`. `dim` mutes the figures. Keep `data-ctx-group`, `data-ctx-rows`, `data-ctx-row`,
    `data-ctx-more` and `data-ctx-open-file`.
  - `CtxCacheLine({ cache, liveTokens, windowTokens, className? })`: it renders nothing when `cacheMinutes(cache)` is
    null. Keep `data-ctx-cache-line`.

Acceptance:
- `npx vitest run frontend/app/view/agents/ctxbreakdown.test.ts` passes, with new `ofWindow` cases:
  - On a 1M window, Messages 100.8k → 10.08 and System tools 21.6k → 2.16, whatever the context in use.
  - A window of 0 gives every group 0.
  - The input array and its groups are left unchanged.
- The rail draws exactly as before, and every step of scenario `rail-context-breakdown` still passes. Its step 2
  (seven groups, none clipped, Messages 143k) and step 3 (Memory files open in the File tab) prove the shared list
  in the rail layout.
- `sessionsection.tsx` keeps no copy of the lifted pieces.

### Task 2: Branch and total tokens at the footer's left, and the shorter English chip
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/app/view/agents/chatfootermodel.ts`, `frontend/app/view/agents/chatfootermodel.test.ts`, `frontend/app/view/agents/chatfooter.tsx`, `frontend/app/view/agents/chatcomposer.tsx`, `frontend/app/view/study/studytoggle.ts`, `frontend/app/view/study/studytoggle.test.ts`, `frontend/app/view/study/studytogglechip.tsx`
**Files:** `scripts/cdp/scenarios-study-toggle.mjs`, `scripts/cdp/scenarios-agent-account.mjs`, `scripts/cdp/scenarios-chat-context-popover.mjs`, `scripts/cdp/scenarios.mjs`, `docs/hand-checks.md`, `docs/hand-checks-15.md`

Goal: Chat's footer line reads `[branch · total] … [account] [model] [mode] [ring]` (spec §3; decisions 7, 9 and 10).
The English pill reads "English" (spec §3b).
- Branch: `liveBranches(sessionsArchiveAtom, [agent]).get(agent.id)`, memoized. Any branch shows, `main` included.
- Total: `liveTokensAtom` for the agent.
- Pure `footerLeft({ branch, total, quiet, compact })` in `chatfootermodel.ts` returns null or
  `{ branch?, total?: { text, title } }`.
- `ChatFooter` reads `useFallingAsleep` itself and passes `quiet = asleep || dozing`.
- Rename `noAccount` to `compact` (the one caller is `chatcomposer.tsx`). It now also drops the left part.
- The part folds in with `foldX` / `usePartMotion`, as the account does.
- Layout (spec decision 10, as revised): the left part is `flex-[1000_1_0%] max-w-max min-w-min`, and inside it is a
  grid, `grid-cols-[auto_minmax(0,max-content)_auto_auto]`: the icon, the branch name (`truncate`), the `·` and the
  total. With no branch it is the total alone. Do not make it a flex row: a `nowrap` truncating child adds its full
  text to the parent's min-content, `min-w-min` then keeps the whole branch, and the right group wraps instead of the
  branch truncating.
- `ENGLISH_ON_TEXT` becomes "English". The tooltip and the off texts stay. Fix the old words in
  `studytogglechip.tsx`'s header comment, and in every open `- [ ]` line of `docs/hand-checks*.md` that quotes them
  (`docs/hand-checks.md:398` and `docs/hand-checks-15.md:46`). Leave checked lines as they are.

Acceptance:
- `npx vitest run frontend/app/view/agents/chatfootermodel.test.ts frontend/app/view/study/studytoggle.test.ts` passes.
  - `footerLeft` covers: branch and total; no branch (total only, no `·`); a total of 0 or none (branch only);
    neither (null); `quiet` (null); `compact` (null); `main` shown.
  - The total's text is "1.6M tokens" for 1,612,408, and its title is
    "1,612,408 tokens processed this session, cache reads included".
  - `studytoggle.test.ts` expects "English" and "English · until 18:00".
- Create scenario `chat-context-popover` in `scripts/cdp/scenarios-chat-context-popover.mjs` and register it in
  `scenarios.mjs` beside `agentAccountScenarios(CR_KIT)`.
  - Model it on `scenarios-agent-account.mjs`: a real tab, a mock roster with a Claude agent (`usage.contextpct` 20,
    `contextmax` 1,000,000, a `transcriptPath` and a `cwd`), and Chat mode.
  - Set atoms through `AC.agentPage` and `mod(...)`. `useLiveTokens` drops an id that is not in `watchOf(agents)` on each
    roster change, so set `liveTokensAtom` after the last roster change, or give the fixture a transcript it reads. Set
    `sessionsArchiveAtom` with an entry whose `transcriptpath` matches.
  - Take a screenshot at each step, and restore every atom and the roster in teardown.
  - Steps:
    1. The footer's left reads "feat/chat-context-popover · <total> tokens", with the branch icon and the exact-count
       title. It sits on the same line as the right group and left of it. No folder name.
    2. With the archive entry's branch empty, only the total shows, with no `·` (States board, "no git repo").
    3. Narrow the Chat to about 420 px. Pick the width from measured widths if needed: narrow enough that the full
       branch cannot fit beside the right group, wide enough that the icon, `·`, total and right group can. The branch
       name is truncated (`scrollWidth > clientWidth`), the total is whole, the account is gone, and the right group
       stays on the line's first row, its top level with the left part's (States board, "Narrow Chat").
    4. With the roster agent asleep (`sleeping` set), the left part is gone and the moon words show. Awake again, it
       comes back.
    5. With the agent's bubble window open (`bubbleOpenAtom`), the footer has no left part.
- `scenarios-agent-account.mjs` finds the model chip through `[data-chat-footer-group]`, not by sibling position.
  Scenario `agent-account` still passes.
- `scenarios-study-toggle.mjs`'s `ON_TEXT` / `ON_UNTIL_TEXT` and its comments use the new words, and scenario
  `study-toggle` passes.

### Task 3: The context popover from the ring
**Depends on:** Task 1 (uses `ofWindow`, `CtxBar`, `CtxGroupList` and `CtxCacheLine`), Task 2
**Model:** sonnet
**Files:** `frontend/app/view/agents/chatfooter.tsx`, `frontend/app/view/agents/chatcontextpopover.tsx`, `frontend/app/view/agents/chatcontextmodel.ts`, `frontend/app/view/agents/chatcontextmodel.test.ts`, `frontend/app/view/agents/cachestatusstore.ts`, `frontend/app/view/agents/cachestatusstore.test.ts`
**Files:** `scripts/cdp/scenarios-chat-context-popover.mjs`, `CHANGELOG.md`, `docs/hand-checks.md`

Goal: the ring becomes a button that opens the popover (spec §1, §2, §4 and §5; decisions 2 to 8 and 12 to 14).
- The ring keeps its `data-chat-context*` attributes and its `title`. It gets `aria-haspopup="dialog"`,
  `aria-expanded`, and the chip hover fill while open.
- `ChipMenu` gains a `role` and a panel class. The panel is `role="dialog" aria-label="Context"`, about 360 px wide,
  uses the `MENU` frost, and reveals from the bottom right.
- The body lives in `chatcontextpopover.tsx`. Its pure logic lives in `chatcontextmodel.ts`:
  - which view to show (breakdown or unreadable);
  - the head ("**20%** used" and "195.7k of 1M"; asleep "**20%** at last turn" with no figure);
  - the note for a non-Claude runtime;
  - whether Compact shows;
  - `readOnOpen` (readable and `idle` only).
- Messages is recomputed every render with `contextGroups(data, liveTokens)` and then `ofWindow`.
- Rows never open files.
- Under the groups: "Free … · autocompact keeps …", then Compact, "Read N min ago" and Refresh. Refresh and Try again
  call `readCtxBreakdown(cwd, true)`.
- The skeleton crossfades to the data with `microFade`.
- `cachestatusstore.ts` adds `agentCacheStatusIdAtom`. Set it to the agent's id at both places that write
  `agentCacheStatusAtom`: `showCacheStatus`, and the remembered-status write in `loadCacheStatusForAgent`.
- `CHANGELOG.md` gets one `### Added` line under `## Unreleased`, written for the user, ending
  `<!-- big --> <!-- shot: none -->`.
- `docs/hand-checks.md` gets `(arcterm)` lines for the motions nobody watches in a run: the popover reveal and close,
  the group fold, the skeleton-to-data crossfade, and the footer left part folding in. Add one for a real `/context`
  read from the popover.

Acceptance:
- `npx vitest run frontend/app/view/agents/chatcontextmodel.test.ts frontend/app/view/agents/cachestatusstore.test.ts`
  passes.
  - Claude with a folder and a window: readable, with live tokens `round(pct / 100 × window)`.
  - pi: unreadable, with "pi does not report what fills its context.".
  - Claude without a folder or without a window: unreadable, with no note.
  - Asleep: the head says "at last turn", with no figure and no Compact. Dozing: no Compact.
  - `readOnOpen` is false for `failed`, `ready` and `reading`.
  - The id atom names the agent each status write belongs to, the remembered status shown on a switch back included.
- Scenario `chat-context-popover` gains these steps, each with a screenshot.
  - Seed with `window.__arcCtxBreakdown.seed` before the first open: an open on an `idle` Claude folder starts a real
    headless claude. Set `railCwdsAtom[<id>]` to the scenario's folder so the key matches.
  - Never click Refresh or Try again.
  - Seed the cache countdown through `agentCacheStatusAtom` and `agentCacheStatusIdAtom`.
  - The ready breakdown: `ctxRailBreakdown` is a private function in `scripts/cdp/scenarios.mjs` (about line 17789), so
    copy it into the new module. Do not import it.
  - Step 15 observes Compact through a stub. The fixture block is a real shell, so stub `ControllerInputCommand` with
    `RpcApi.setMockRpcClient`, as `scenarios-study-toggle.mjs` does, and restore the previous client in teardown.
  - Steps:
    6. The ring is a button with `aria-haspopup="dialog"`. A click opens `[role=dialog][aria-label=Context]` above the
       ring, with their right edges within 8 px and a width of about 360 px. The ring reads `aria-expanded="true"`. The
       head reads "20% used" and "200k of 1M". Take `h.whatsnewShot("chat-context-popover", { selector })` here
       (Main board).
    7. With a ready breakdown, the groups come in the order of
       `contextGroups`, Messages first with "≈". Each percent is of the window (Messages "16%"), and the bar's
       segments fill about 20% of its track (0.17 to 0.23).
    8. Memory files folds open: three rows, none a button or link, and the chevron turned.
    9. The cache line reads "Cache warm …m · after that the next turn rewrites these 200k". Then come
       "Free 800k · autocompact keeps 3k", Compact, "Read 2 min ago" and Refresh.
    10. Escape closes the popover and puts focus on the ring. Reopened, a press outside closes it.
    11. Reading with no previous data: a skeleton bar and rows, "Reading what fills the 200k from Claude Code's
        /context… about 30 s. …", "Reading…" at the bottom right, and Compact shown (States board).
    12. Failed: "Couldn't read /context: <error>." with Try again, and no groups (States board).
    13. A pi roster agent: the head, a plain bar, "pi does not report what fills its context." and Compact, and its
        folder's store state stays `idle` (States board).
    14. Asleep: "20% at last turn", the groups dimmed, no Compact and no cache line (States board).
    15. A click on Compact closes the popover. The `ControllerInputCommand` calls the stub caught for the agent's
        block, decoded from `inputdata64` and joined, start with `/compact`.
- `npx vitest run frontend/app/cockpit/whatsnew.test.ts` passes with the new CHANGELOG line.
