# Kael sync 12-04, chunk 7: subagents in the transcript

Chunk 7 of Kael sync 12-04 (effort e6cc6bed). The aim is to port what Kael built so a parent's transcript shows its
subagents live, onto main's own subagent stack. Per the kickoff, main ends with **one** subagent view, its own
`SubagentInterior` (`frontend/app/view/agents/subagentinterior.tsx`). Nothing from Kael's Rendered transcript comes in.
Every UI change below lands in a view main already draws: the Chat step row, the chat box's background line, the
interior's header, the rail and the tree.

Kael's commits (ref `kael/main`): dd7fe1d23, 23572340f, 186a88149, 7296c6e08, 813552c85, 01866bfd5 and b2ac2b9ca.
52b76bbf4 is already on main as 8a001941e.

## Calls, piece by piece

| Kael piece | Call | Where on main, and why |
|---|---|---|
| dd7fe1d23: facts on `SubagentFileInfo` | **Taken, renamed** | `pkg/wshrpc/wshrpctypes.go:239`. Kael's Go `SubagentCall` becomes `SubagentLiveCall`. The generated global `SubagentCall` would clash with main's own TS `SubagentCall` (`agentsviewmodel.ts:71`, the spawn on an action). Two fields change shape, see Data path. |
| 23572340f: incremental reader | **Folded** into `listSubagents` (`pkg/wshrpc/wshserver/transcript.go:1038`) | It keeps main's handback rule, model and `EndStatus` join (`lastRecordTerminal` :992, `parentSubagentEnds` in `subagentends.go:53`). Main tracks every agent in the roster (`cockpitshell.tsx:156`), so whole-file reads happen only for the watched parent. Everyone else keeps main's tail read, now cached. See Reader. |
| 186a88149: meta join, outcome precedence, VM facts, `openSubagent`, 2 s poll | **Folded** | `subagentcorrelate.ts:39,49` gains the meta `toolUseId` join and a `stopped` state. Main's async and `EndStatus` paths stay. `openSubagent` replaces the five inline `focusSubagentAtom` objects. The 2 s listing-only poll applies only to the watched parent (`subagenttracking.ts:143`). Kael's `subagentmodel.ts` and `subagentviewmodel.ts` become one pure `subagentline.ts`. |
| 7296c6e08: background now line | **Folded** into `ChatBgLine` (`chatbgline.tsx`, words in `chatbgtasks.ts:62`) | Main's chat box line already names the newest running background subagent, counts the rest and opens it. It gains the running call and the elapsed time. Kael's working-parent chip is **skipped**: `ChatBgLine` shows in both parent states. |
| 813552c85: full-size `SubagentView` | **Folded** into `SubagentInterior` | Main's interior already fills the centre column with the child drawn as Chat, has no message box, and has Esc back (`bindings.ts:1747`). Its header gains Kael's banner facts. **Skipped:** the new view, its own now line (Chat's open stretch already shows the running row), the invisible-Rendered trick (main's stack stays mounted, `agentsurface.tsx:991`) and the Ctrl+C probe (main's interrupt is already gated on `focusSubagentAtom`, `bindings.ts:1793`). |
| 01866bfd5: live line and Open on an Agent step | **Folded** into Chat's `StepRow` (`chatstepsview.tsx:331`) and `TaskNotificationRow` (`narrationtimeline.tsx:804`) | A second line plus Open on a linked Agent step, and Open on a subagent's finish notice. `subagentStepStatus` is **taken**: no spinner outlives its child. **Skipped:** `LayoutOpts.runningSubagents`, which holds a background step running and lifts it out of its fold. In main, running background work belongs to `ChatBgLine`. |
| b2ac2b9ca: type head | **Mostly on main already** | `chatsteps.ts:251` heads a spawn with its `subagent_type`. Folded remainder: a linked step with no `subagent_type` in its input takes the meta `agentType`. |

## Data path

**Go** (`pkg/wshrpc/wshrpctypes.go`). `SubagentFileInfo` keeps every current field and adds:

- `Stopped bool` (`stopped,omitempty`). Set by the user's interrupt marker or by meta `stoppedByUser`. `Done` stays
  true for these too, so `runningWork` (`wshserver_agentsleep.go:229`) and every other reader of `Done` is unchanged.
- `EndedAtMs int64` (`endedatms,omitempty`). The time of the last user or assistant record, once `Done`.
- `ToolUseId`, `AgentType`, `Description string`, `Background bool`, all `omitempty`. They come from
  `agent-<id>.meta.json`. On this machine, all 433 meta files carry `toolUseId`, `agentType`, `description` and
  `requestShape`; 123 carry `finished` and 2 carry `stoppedByUser`. Meta `finished` sets `Done`.
- `ToolCount *int` (`toolcount,omitempty`). Distinct tool calls, leaving out `SubagentHandback`. It is nil unless the
  listing asked for counts.
- `CurrentCall *SubagentLiveCall` (`currentcall,omitempty`). The latest call still waiting on its result, and only
  while the child is not `Done`. It is never the handback call.

`SubagentLiveCall{Name string; Input map[string]string; StartedAtMs int64}` is new. Kael sent the whole input map. Here
`Input` keeps only the keys step naming reads (`file_path`, `notebook_path`, `path`, `pattern`, `glob`, `url`,
`query`, `command`, `description`, `skill`, `subagent_type`), each cut to 300 runes. A running Write must not ship its
file body on every poll.

`CommandGetSubagentsData` gains `Counts bool` (`counts,omitempty`).

**`task generate` is needed**, for `gotypes.d.ts` and the client.

**TS.** `SubagentState` (`sessionviewmodel.ts:47`) gains `"stopped"`. `SubagentVM` (:49) gains `agentType?`,
`description?`, `endedAtMs?`, `toolCount?` and `currentCall?: AgentActionEntry`. `currentCall` is the live call run
through `projectTranscript` as one synthetic `tool_use` record, so `stepOf` names it exactly as a step row would.
`async` is set by the spawn or by meta `background`, so a background child whose spawn fell out of the 2,000-line
window still reaches `ChatBgLine`.

**Correlation** (`subagentcorrelate.ts`):

- **Join.** A file joins the spawn its meta `toolUseId` names. A spawn claimed that way is out of the prompt pool. Prompt
  match stays the fallback for a file with no meta.
- **State precedence:**
  1. `f.stopped` gives `stopped`.
  2. Main's current rules come next. A foreground spawn's result, or an async spawn's notification, gives
     `working`, `success` or `failure`. Then `EndStatus`: `completed` is `success`, `failed` is `failure`, and
     `killed` / `stopped` give `stopped` (see Open 1).
  3. `f.done` gives `done`.
  4. `parentEnded` gives `stopped`.
  5. Anything else is `working`.

  `parentEnded` is the parent asleep (`agent.sleeping != null`) or its block's `getProcExitAtom` set. The store reads it
  when it correlates.
- **Type.** The step head reads `agentType = spawn.subagentType || f.agenttype`. `type` keeps its prompt-label fallback
  for the tree.

**Store** (`subagentsstore.ts`):

- `openSubagent(parentId, sub)` replaces the inline focus objects in `agentdetailsrail.tsx:1446`, `agenttree.tsx:2188`,
  `chatbgline.tsx:90`, `chatlocalcards.tsx:335` and `chatverdictcard.tsx:92`.
- `refreshSubagents` keeps the last full read's spawns per parent and drops them in `dropSubagents`.
- `pollListing(id)` re-reads the listing alone and correlates it against those spawns.
- `subagentrefresh.ts` adds the pure `watchedParentIds(focusId, focusSub, agents, subs)`. A parent is watched when it is
  the focused agent, or the parent of the open subagent, and it has a working child.
- `useSubagentTracking` runs `pollListing` every `LIVE_LISTING_POLL_MS = 2000` for watched parents, with
  `counts: true` and a 30 s RPC timeout (a first counted read may take whole large files). The 15 s full refresh for
  everyone else stays. The poll is armed only after a read that is still current, so reads never overlap.

**Phone.** `stepOf` takes an optional third argument, so `remoteprojectors.ts` is unchanged. `chatsteps.ts` is in the
phone bundle, though, so the run regenerates `projectors.js` with `task sync:remoteweb`.

## Reader: lifetime and memory

The reader lives in a new `pkg/wshrpc/wshserver/subagentfacts.go`, beside `subagentends.go` and in the same shape: a
module-level map under a mutex, keyed by child path, for wavesrv's life.

**One record fold, two starting points.** One function folds records into facts: open calls, the handback id, terminal,
interrupted, model, first and last times, and the tool id set.

- **Tail entry.** Every listed child gets one. The fold runs over main's 40-line tail and holds no tool set. The entry
  also keeps `size` and `mtime`, so an unchanged child (every finished one) costs a stat and no read. Today each listing
  re-reads every tail, and a tail can hold multi-MB `api-request-blob` lines.
- **Counted entry.** A listing with `Counts` gets one. The fold runs from byte 0 and from then on reads only what was
  appended since the last listing. A file that shrank is rescanned. A record that is not user or assistant is skipped
  on its top-level `type` (Kael's `topLevelType`). Where Kael joined an over-buffer line before skipping it, a line whose
  first 64 KB chunk names another type is now discarded to its newline without being joined, so a blob line never sits
  whole in memory.

**Eviction.** Every listing runs a sweep, at most once a minute:

- A child's entries are dropped when its file is gone from a dir being listed (Kael's `prune`).
- An entry no listing touched for 30 min is dropped.
- A counted entry not asked for counts for 10 min goes back to a tail entry, so focus moving away frees its tool set.

`parentEndsCache` gets the same 30-minute sweep. Today it never evicts.

**Expected cost.** A tail entry is about 300 B plus its first prompt, which every listing already sends. The 431 child
files on this machine come to well under 2 MB. Counted entries exist only for the watched parent's children, at about
60 B per distinct tool id: around 30 KB for a 500-call child. Transient cost is one 64 KB read buffer.

**How the run measures it.** It runs `TestMeasureSubagentFacts` in `subagentfacts_test.go`. The test is skipped unless
`ARC_SUBAGENT_MEASURE=1` and follows the pattern of `digeststore_test.go:560`. It walks `~/.claude/projects/**/subagents`
and lists every parent twice: tail only, then with counts. For each pass it reports:

- files and bytes read;
- first-listing and repeat-listing time (a repeat must read 0 bytes);
- peak `HeapAlloc` while the pass runs, from a 10 ms `ReadMemStats` sampler;
- `HeapAlloc` retained after `runtime.GC()`, minus the baseline before the pass.

A second line covers one synthetic 60 MB child with blob lines (Kael's largest). The run writes the numbers as a row in
`docs/open-issues.md` §5 RAM watch (layer: arcterm (wavesrv)). If more than 20 MB is retained across every parent,
that row flags the feature for the person.

## What the person sees

All of this sits in main's existing places. There is no second view.

- **Chat, Agent step** (`StepRow`). A step linked by `action.subagent.toolUseId` to a `SubagentVM`:
  - its head is the type (falling back to `agentType`);
  - it has a second muted line starting `↳`, followed by the running call as `stepOf` words it ("Searching
    `parseplan`"). Once the child has stopped working, the line reads its outcome word instead (done, failed or
    stopped). After that come its elapsed time or duration (`fmtDuration`) and "N tools" when counted. A change of
    call cross-fades (`element/crossfade.tsx`);
  - an Open button (`data-subagent-open`) sits before the chevron and calls `openSubagent`;
  - the step spins only while its link is `working`. With no link the row is unchanged.

  `ChatConversation` passes its agent's id to `ChatSteps`, which reads `subagentsByIdAtom` once and builds a map by
  `toolUseId`.
- **Chat, finish notice.** `TaskNotificationRow` takes an optional `onOpen`. Chat passes it when the notice's
  `toolUseId` links a child.
- **Chat box background line** (`ChatBgLine`). A running background subagent's second line reads its live call and
  elapsed time ("Fetching apple.com · 1m 4s"). It falls back to today's "subagent · haiku".
- **Subagent interior header** (`subagentinterior.tsx:42`). The bar keeps "◂ parent › type" and adds:
  - a state dot;
  - the description, muted and truncating first;
  - right-aligned facts (outcome word · elapsed or duration · N tools), read from `subagentline.ts` against `nowAtom`.
- **Stopped** draws a muted dot and the word "stopped" in the four maps: `agentdetailsrail.tsx:191`,
  `agentrow.tsx:76`, `agenttree.tsx:352` and `chatlocalcards.tsx:288`. `visibleSubagents` leaves it out of the tree,
  as it does `done`.

Colors come from tokens only. Motion uses main's existing `CrossFade` and the interior's own fade. No new keys, so
`docs/keyboard-shortcuts.md` is unchanged. CHANGELOG gets one `Changed` line in the same commit, along the lines of "A
subagent's step in Chat shows what it is doing now and opens it".

## CDP scenario (Final)

**Fixture.** Kael's `transcript-subagents-fixture.mjs` is ported onto `agent-page-fixtures.mjs`, with a new
`writeSubagentMeta`. The parent "fix-plan-parse" has five children:

- a background guide check, finished and notified;
- a finished foreground Explore with 14 tools;
- two running background general-purpose children: research on a WebFetch, and audit, whose prompt differs from its
  spawn's, so only meta joins it;
- a running foreground Explore on a Grep with 9 tools.

A sixth child for the stopped case ends on the interrupt marker, with meta `stoppedByUser`.

**Scenario `agent-subagents-transcript`** (`scripts/cdp/scenarios-agent-subagents-transcript.mjs`, registered in
`scenarios.mjs`):

1. The rail's Subagents list holds all six children with their states (`data-subagent-state`). Audit reads
   general-purpose, not a prompt label.
2. The running Explore step is headed Explore and spins. Its `↳` line names its Grep and reads 9 tools, and it has
   Open. The finished Explore step reads "done · … · 14 tools" with no spinner.
3. The audit and research steps are headed general-purpose. Research's line names its WebFetch. The guide's finish
   notice has Open.
4. The collapsed `ChatBgLine` names the newest running background child with its call and "and 1 more". The open list
   gives each row its call and elapsed time.
5. Open on the running Explore step shows the interior. Its header names Explore, its description and "running · … · 9
   tools". There is no composer.
6. The fixture finishes that child. Within 6 s (the 2 s poll), the header reads done, and back in Chat the step's
   spinner is gone with its line reading done.
7. The parent's Chat is scrolled up, a child is opened from a step, and Esc returns to Chat with `scrollTop` within
   2 px of where it was.
8. The stopped child reads stopped (muted) in the rail and in its step line, and has no tree row.

**Final:** `node scripts/cdp/final-verify.mjs agent-subagents-transcript agent-subagents-background chat-bg-tasks
surface-smoke`. The two existing scenarios must pass unchanged. The cross-fade of the `↳` line, watched over one call
change, is the `arc:ux-check` motion step. If it is not watched, it gets a `- [ ]` line in `docs/hand-checks.md`.

## Tests

- **Go, `subagentfacts_test.go`:**
  - The fold: a text turn ends the child; a handback result ends it; an interrupt sets done and stopped; meta finished
    and stoppedByUser are read; the current call is the latest open one, never the handback, with its input trimmed.
  - Tail mode agrees with the existing `lastRecordTerminal` cases in `transcript_test.go`.
  - Counts: a second listing reads 0 bytes (a bytes-read counter), and an append reads only the new bytes. A shrink
    rescans. A deleted file is pruned. The 30-minute and 10-minute evictions run under an injected clock.
  - A 10 MB blob line between records is skipped without its bytes being joined.
  - `ToolCount` is nil without `Counts`.
  - `runningWork` still lists only children that are not `Done`.
  - `TestMeasureSubagentFacts`, env-gated.
- **TS:**
  - `subagentcorrelate.test.ts`: the meta join beats prompt match; a claimed spawn is not matched again by prompt;
    the precedence table row by row, including `parentEnded` and `EndStatus` killed; meta `background` sets `async`;
    `agentType`.
  - New `subagentline.test.ts`: outcome word, elapsed while running and duration once ended, live-call words through
    `stepOf`, and facts with and without a count.
  - `chatsteps.test.ts`: a link supplies the type when the input has none; a link that is not working stops the
    spinner; with no link, the output is the same as today.
  - `chatbgtasks.test.ts`: a subagent row with a live call, and one without.
  - `subagentrefresh.test.ts`: `watchedParentIds`.
- **Checks:** `task check:ts`, and `claude plugin validate` is not needed. `task sync:remoteweb` must leave
  `projectors.test.js` passing.

## Decided (conductor, 2026-12-06)

All three were open; the conductor took the recommendation on each, weighed against the kickoff (no second subagent view, no Kael shape where main has its own).

1. **`EndStatus` killed or stopped: stopped, or failure as today?** Today such a child stays in the tree as a failed
   row until it is dismissed. *Decided: stopped.* The person or a session end stopped it, so it is not a failure to
   chase. `failed` stays a failure.
2. **Tool counts only for the watched parent.** Counts need whole-file reads, so the tree, the rail and the `/tasks`
   card of a parent that is not focused show no count. *Decided: yes.* Counting the whole roster at launch would
   read every child file (about 500 MB on this machine).
3. **Kael's lifted running background steps in a folded turn.** *Decided: keep them skipped.* `ChatBgLine` already
   keeps running background work in view whatever the fold does.
