# Phone chat draws the desk's Chat steps

Date: 2026-12-04. Initiative: Kael sync 12-04 (`effort:e6cc6bed`), chunk "Phone chat draws the desk's Chat steps".
The idea comes from Kael's fork (494bb9173), which bundled its desk's transcript layout (`transcriptlayout.ts`) into
the phone. Main's desk has no such file: its Chat is built by `chatItems` (`frontend/app/view/agents/chatmodel.ts:374`)
and the step model in `chatsteps.ts`, `chatstepsummary.ts` and `compacttimeline.ts`. This spec bundles those.

## Why

A handed agent's chat on the phone shows only three things (`chatItems`, `pkg/remotemode/web/static/chatmodel.js:200`):
your prompts, replies, and every tool call as its own line (`actionRow`, `chat.js:275`). It drops slash commands and
skills, `!` commands, compactions, interrupts and finished-subagent notices, and it has no folds, so a working turn of
forty reads and edits is forty lines on a phone screen, and the reply the person wants is far below them. The desk's
Chat already solves this: one step row per stretch of work with a summary ("Read 6 files, edited 2"), slash commands as
chips, a subagent step named by its type, dividers for compaction and interrupts. The phone should read the same.

## What changes

1. The phone builds its chat items with the desk's own code: `projectors.js` bundles `chatItems` and the step model,
   so the phone and the desk cannot drift apart.
2. The phone draws those items: prompts (with slash command, skill and `!` cards), Arc's messages, replies, steps with
   folds and summaries, subagent steps, and the dividers.
3. Edits, reads and searches stay one line on the phone: no diffs and no file contents. A command step opens to its
   output; a subagent step shows its outcome.

## Bundling the desk's model

- `frontend/app/view/agents/remoteprojectors.ts` (the bundle's entry, `scripts/sync-remote-web.mjs:17`) gains
  `chatItemsFor(runtime, lines)`: project the lines (`projectFor`, claude and pi, as today) once and return
  `{ entries, items }`: the entries (the phone's permission card reads them) and `chatItems` of them; with the step
  helpers the phone draws from: `groupCompact` (`compacttimeline.ts:86`), `stepRows`, `foldOf` and `stepOf`
  (`chatsteps.ts:188`, `:211`, `:248`), `stepSummary` and `stretchTime` (`chatstepsummary.ts:199`, `:236`).
- `chatmodel.ts` reaches React-free code everywhere but two import edges, which this work cuts in the desk code
  (behaviour unchanged):
  - `chatmodel.ts:40` → `chatdocreview.ts` → `docreview.ts`, which imports jotai (`docreview.ts:12`) for two atoms.
    `parseDocReview` (`docreview.ts:69`, pure) moves to a new pure module that `docreview.ts` re-exports, and
    `chatdocreview.ts` imports it from there.
  - `chatmodel.ts:43` → `chatruncards.ts` → `normPath` from `agentsidebarmodel.ts:60`, whose imports reach jotai, the
    store and RPC (`boardentries`, `councilopened`, `sessionsarchivestore`). `normPath` moves to a pure module that
    `agentsidebarmodel.ts` re-exports, and `chatruncards.ts` imports it from there.
- **A test keeps the bundle clean**: built with esbuild's metafile, the bundle's inputs include no `react`, `jotai`,
  `motion`, `lucide-react`, `@tauri-apps/*` or `frontend/app/store/*` module. It fails naming the import chain that
  brought one in, so a later desk change that pulls the store into `chatmodel.ts` is caught before it ships a broken
  phone page.
- **The Taskfile's sources follow the bundle**: `sync:remoteweb`'s `sources` (`Taskfile.yml:347-369`) is already stale
  (it misses ansitext, webresult, btw-core, memlint-core and lists a type-only file). It becomes the bundle's real input
  list, and a test (beside `projectors.test.js:11`) checks that every module in the metafile's inputs is a source, so a
  stale bundle cannot ship.
- `projectors.test.js` keeps comparing the rebuilt bundle with the committed `projectors.js`.

## What the phone draws

Items are the desk's `chatItems` kinds (`chatmodel.ts:104`): `you`, `sent`, `agent`, `marker`.

- **`you`**: the prompt bubble, as today. A slash command or skill (`commandItem`, `chatmodel.ts:282`) is a chip with
  the command's name and its arguments, as the desk's `CommandCard` (`chatconversation.tsx:489`) reads; a `!` command
  is a card with the command, its output folded under it (a tap opens it).
- **`sent`** (a message Arc typed into the agent, `readSent`, `chatmodel.ts:207`): a small card marked as Arc's, as
  the desk's `SentCard` (`chatconversation.tsx:793`), so the person does not read it as their own prompt.
- **`agent`**: its parts in order.
  - Prose: the reply, drawn with the phone's markdown (`replyTree`) as today.
  - Work: the desk's steps. A finished stretch folds into one row with the desk's summary (`stepSummary`) and its time
    (`stretchTime`); a tap opens it to its step rows. The live stretch (the agent is working) is open and its last step
    shows as running. Step rows read as the desk's: verb, target, and the tail the phone has today (elapsed, `+adds
    −dels`, the summary).
  - A command step (Bash, PowerShell) opens to its output, as the desk's step does when opened; a tool the projection
    keeps no output for does not open.
  - Edits, reads, searches and every other tool stay one line and do not open: no diffs, no file contents.
  - A subagent step (verb `spawned` with a `subagent`, `stepOf`, `chatsteps.ts:248`) reads the subagent's type and
    description.
  - Any other part: one line naming its kind and what it holds (listed below), so nothing the desk shows goes missing;
    the ask part is drawn by the existing inline ask card (`chatAskCard`), unchanged.
- **`marker`**: the compaction divider and the interrupted divider, one line each, as the desk's; a finished-task
  notice (`notification`, `chatmodel.ts:101`) is a one-line row with the outcome. The memory-lint marker is skipped.
- The other `you` variants: a `terminal` command is its chip; a `/btw` is its chip with the side answer under it; a
  `chunk` is a one-line divider over the bubble; a `switchNote` message is drawn as Arc's card, not the person's
  bubble. A `!` command that ran while the agent slept (`asleep`, which `chatItems` reads from the message text,
  `chatmodel.ts:448-456`, keyed `you:<i>.ran<n>`) is drawn as the `!` card with its "Ran while asleep" line; its stable
  key keeps the `.ran<n>` suffix so it and the bubble do not share open state. `lost` comes from a desk store the
  phone does not have and never appears.
- Parts the phone has no card for (a verdict, a handoff, a run or council start, a board draw, an agent send or
  answer, a Doc review) are one line each naming the kind and what it holds (the verdict's outcome, the run's or
  council's name, the board's name), so nothing the desk shows goes missing.

Out of the bundle's reach, and out of scope: live narration thinking (the desk reads it from a live-reply file the
phone does not get, `chatlive.ts:26`), queued prompts (a desk store, `chatpending.ts:33`, not in the transcript), and
memory-lint cards.

## Keys, place and what is open

- The phone keeps the history it has paged in before the tail (`transcriptpages.js`, capped at 2000 lines), so the
  desk's item keys (`kind:entryIndex`, `chatmodel.ts:167`) shift whenever an older page lands or the cap trims. The
  phone gives each item a key that does not depend on position: the record uuid of its first entry (prompts and
  replies carry one), else its first tool-use id, else today's content signature. The draw's node reuse keys each item
  by that key plus a signature of what it holds (its steps, prose and open folds), so an item that grows or has a fold
  toggled is redrawn while the others keep their nodes.
- What the reader opened (a fold, a command's output, a `!` card) is kept by that key in the chat's state, so it stays
  open when new lines arrive, a page is prepended or the view redraws. It resets when the chat is left (as today, `st`
  is rebuilt on each open).
- The reader's place keeps today's rules (`anchorNode`, `chat.js:577`; follow the end only within `STICK_PX`, never
  while a finger is down). Opening or closing a fold above the reader does not move what the reader is looking at.

## Cost

`chat.js:604` projects every line on every draw today. With `chatItems` and folds on top, the phone projects and
builds items only when its lines change (a new `lines` event or a page), and a draw that only toggles an open fold
reuses them.

## Files on the phone

The drawing of items and steps goes in a new `pkg/remotemode/web/static/chatsteps.js` (plain DOM with the page's `h`
helper, like `chat.js`), its pure parts (which items open, item keys, the fold row's text) in a module the vitest
tests import. New files go in the service worker's `SHELL` list (`sw.js:5-21`); styles in `phone.css` after the chat
rules (`phone.css:848`), from the page's tokens (`tokens.css`, generated from `@theme`).

## Tests

- vitest, `pkg/remotemode/web/`: `chatItemsFor` over a new fixture transcript
  `cmd/remotepreview/testdata/transcript-kinds.jsonl` (a slash command, a skill, a `!` command with output, a long turn
  of reads and edits that folds, a Bash step with output, a subagent spawn and its finish notice, a compaction, an
  interrupt, a message Arc typed, a reply) gives the items and step rows the desk gives for the same lines; the stable
  key survives prepending a page and trimming at the cap; the open state keyed by it survives a redraw.
- The bundle purity test and the Taskfile sources test above.
- Desk: the moved `parseDocReview` and `normPath` keep their tests passing where they are; nothing else in the desk
  changes.
- CDP: `scripts/cdp/scenarios-remote.mjs` gains a scenario (`remote-chat-steps`) on the preview's chat fixture, which
  gains a takeable agent `fx-kinds` showing `transcript-kinds.jsonl` (a `tabTranscripts` entry,
  `cmd/remotepreview/main.go:121`) and holding its last lines back so they land after the take, as `fx-stream` does.
  It is a listed agent the phone takes, not a hand-over, so the chat fixture keeps its two hand-overs. Steps: the folded
  stretch reads its summary; tapping it opens the step rows; an edit row is one line with no diff; the Bash step opens
  to its output; the slash command chip, the `!` card (opened by a tap), the subagent row, the finished-task row, Arc's
  message card and both dividers are there; lines arriving keep an opened fold open and the reader's place; toggling
  a fold above the reader keeps the reader's place. `remote-phone-stream`'s item reader (`PHONE_CHAT_ITEMS`, `:2159`)
  and `remote-phone`'s chat reader (`PHONE_CHAT_READ`, `:507`, its steps 8–10: folded actions, the live step, the
  permission card) are updated to the new markup. `cmd/remotepreview/main_test.go`'s chat-fixture tests
  (`TestFixtureChat`, the embedded transcript count) follow the new fixture.

## Docs

`docs/remote-phone.md`'s "Hand an agent to the phone" section (it has no chat section) says what the chat shows and that edits stay one line. A hand check in
`docs/hand-checks.md` for reading a real long session on an iPhone (folds, opening a command, scrolling while it works).
