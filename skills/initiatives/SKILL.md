---
name: initiatives
description: Use when a task is too big for one run, when tracking multi-part work, or when brainstorming a large effort — creates and updates Wave effort trackers via `wsh effort`.
---

# Effort Tracking

Big efforts — a migration, an enablement rollout, a multi-week refactor — are too large for one
Run. Wave effort trackers hold the phase list with statuses, owners, and dated note trails, and the
cockpit's briefing surfaces them as cards with an inline chunk tracker.

## When to create

At design approval (or when a task decomposes into 3+ ordered phases), create one tracker:

```bash
wsh effort create "<title>" --chunk "<phase 1>" --chunk "<phase 2>" [--project X] [--ticket T] [--parent <oid>] [--proposed]
```

Seed chunks from the plan's phase list — one `--chunk` per line is the CLI form of the cockpit's
paste-and-tick list. Ticked lines become `done`; chunks you plan but have not started stay
`pending` (never pre-mark done). `--proposed` seeds them as proposals instead (they count once the
person accepts them), as `chunk add --proposed` does: for chunks nobody asked for.

The project defaults to the arcterm project holding the current directory; pass `--project` only when
the effort belongs to another one.

Put it under its topic: `wsh effort list --topics` lists the efforts others are linked under (Chat,
Council, …), and `--parent <oid>` files the new one there, where the Brief nests it. Leave `--parent`
out only when no topic fits; a run's follow-ups never go to the top level when one does.

## When the route is still unclear

An effort too foggy to name its phases gets a tracker of decisions first, not build steps:

- **`Decide: <question>`** — one chunk per question you can state precisely now, even if it cannot be
  answered yet. Order it after the decisions it hangs on (`chunk move`).
- **`Fog: <area>`** — one chunk per area you can tell is coming but cannot yet phrase as a question,
  set `deferred` so it still counts as remaining. Do not pre-slice fog into decisions.
- **Resolve one decision per session.** The answer is the done note:
  `wsh effort chunk status <effort> "Decide: ..." done --note "<answer and why>"`. The note trail is
  the decision record; do not copy it elsewhere.
- **A decision waiting on the user is `blocked`** (`--note "needs: <question>"`), so it reaches the
  briefing's attention banner. **Out of scope is `skipped`** with the reason as the note.
- **Graduate fog as answers land:** add the `Decide:` chunks it now yields (`chunk add --at N`), then
  rename or remove the `Fog:` chunk.
- The route is clear when no `Decide:` or `Fog:` chunk is open. Add the build chunks then.

## Command reference

| Command | What it does |
|---|---|
| `wsh effort list [--project P \| --here] [--archived] [--topics]` | efforts: oid, title, status, done/total, next chunk (the active one, else the first in the order of work); archived hidden unless `--archived`; `--here` keeps the project holding the current directory; `--topics` keeps only the efforts others are linked under |
| `wsh effort show <effort>` | full detail: chunks in plan order with statuses, owners, due days, priorities, note trails, and for each open chunk the commit it was written at and the commits since; an `Order of work:` line under the title numbers the open chunks in the order they open, and `← next` marks the first; a chunk saved for later reads `· later`, is left out of the done/total and of the order of work, and is never next |
| `wsh effort rename <effort> <title>` | retitle |
| `wsh effort project <effort> <project\|"">` | set/clear project |
| `wsh effort ticket <effort> <ticket\|"">` | set/clear ticket |
| `wsh effort status <effort> <active\|paused\|done\|archived>` | effort-level status |
| `wsh effort unarchive <effort>` | restore an archived effort to the status it held when archived |
| `wsh effort pin <effort> [--replace-oldest]` / `unpin <effort>` | pin to (or unpin from) the Brief's cards, at most 6; at the cap `pin` fails naming the oldest pin, and `--replace-oldest` unpins it to make room. A view preference: no note, no event, the effort's updated time is kept. Archiving unpins |
| `wsh effort link <effort> --parent <effort>` / `unlink` | parent link (e.g. sub-migration under the rollout) |
| `wsh effort delete <effort> [--force]` | delete (refuses unless archived or `--force`) |
| `wsh effort advance <effort> [--note "..."]` | active chunk → done; marker moves to the next chunk in the order of work: the pending chunk with the highest priority (ties by position; unset ranks as medium, `information` last), and only when none is pending the best blocked or deferred one |
| `wsh effort reopen <effort> <chunk>` | undo an advance (done → active, previous active back to pending) |
| `wsh effort chunk add <effort> "<label>" [--at N] [--owner X] [--due YYYY-MM-DD\|+Nd] [--priority critical\|high\|medium\|low\|information] [--proposed] [--later]` | add a chunk; `--proposed` leaves it for the person to accept or drop; `--later` saves it for later (below) |
| `wsh effort chunk later <effort> <chunk> [--off]` | save a chunk for later, or with `--off` take it back into the plan |
| `wsh effort chunk rename <effort> <chunk> "<label>"` | rename a chunk (its commit moves to today's HEAD) |
| `wsh effort chunk recheck <effort> <chunk> [--note "..."]` | mark an open chunk still right for today's code: its commit moves to the project's HEAD |
| `wsh effort stale [effort]` | list open chunks whose named files changed or went away since they were written (all active initiatives without an argument) |
| `wsh effort chunk backfill-base [effort]` | stamp a commit on old open chunks that have none (wavesrv also does it on its own) |
| `wsh effort chunk move <effort> <chunk> <at>` | reorder (1-based target position) |
| `wsh effort chunk remove <effort> <chunk>` | remove a chunk |
| `wsh effort chunk status <effort> <chunk> <pending\|active\|done\|deferred\|blocked\|skipped> [--note "..."]` | set a chunk's status |
| `wsh effort chunk note <effort> <chunk> --note "..."` | append an annotation to the chunk's trail |
| `wsh effort chunk owner <effort> <chunk> <owner\|"">` | set/clear the chunk's owner |
| `wsh effort chunk due <effort> <chunk> <YYYY-MM-DD\|+Nd\|"">` | set/clear the day the chunk comes due |
| `wsh effort chunk priority <effort> <chunk> <critical\|high\|medium\|low\|information\|"">` | set/clear the chunk's priority: it decides which open chunk `advance` opens next, and never changes its position or number |
| `wsh effort chunk attach <effort> <chunk> --run <oid> \| --agent <tabid>` | record that a run/agent is working this chunk |
| `wsh effort chunk detach <effort> [chunk] --run <oid> \| --agent <tabid>` | remove a workref |

All read commands accept `--json` for scriptable output. `<effort>` accepts an oid or `effort:<oid>`.
Chunks are always referenced by exact label, never index.

## Ticking conventions

- **Claim a chunk** when you start work on it: `wsh effort chunk attach <effort> "<chunk>" --agent <tabid>`
  (or `--run <oid>` for a run). The cockpit's effort detail shows who is working where.
- **Tick a chunk `done` only when the work is actually complete** — not when you start, not when you
  think you are close: `wsh effort chunk status <effort> "<chunk>" done --note "..."`.
- **Annotate every significant state change** with `--note` — the note becomes the chunk's dated
  trail entry. Status changes auto-stamp; your notes add the why.
- **Advance** moves the active marker: `wsh effort advance <effort>` — use it at completion
  handoffs, or set the next chunk `active` explicitly. It opens by priority, not position: to make a chunk come
  sooner or later, `wsh effort chunk priority <effort> "<chunk>" <level>` instead of `chunk move`, which renumbers
  the chunks that notes and answers cite. A priority never takes the active slot from the chunk that holds it.
- **Reopen undoes**: `wsh effort reopen <effort> "<chunk>"` when a done chunk turns out not to be.
- **Blocked is a state, not a note**: `wsh effort chunk status <effort> "<chunk>" blocked --note "why"`.
  The briefing's attention banner folds blocked chunks in, so a stuck effort stays visible.
- **A decision to revisit gets a date**: a re-measure, or a call deferred until there is evidence, is a chunk
  with a due day: `wsh effort chunk add <effort> "Re-measure: <what>" --due +14d`, plus a chunk note saying
  what to measure and what each result decides. From that day it waits in the cockpit's Needs you until the
  chunk is done, deferred or skipped, or its date moves on (`wsh effort chunk due`). Nothing runs at the
  date; the person picks it up.
- **Propose, don't add, what nobody asked for.** Chunks you add on your own (scope you found, a split you
  suggest, a whole plan for an idea) go in with `--proposed` and a `--priority` (below). The person accepts or drops
  them on your rail; a proposed chunk is not progress and `advance` never starts it. Once you have proposed a plan,
  stop and say so.
- **A chunk not yet done goes stale when the code moves under it.** Each chunk keeps the commit its text was written
  at (set on `chunk add`, `chunk rename` and `chunk recheck`; a chunk older than that gets the commit HEAD was at
  when it was added). `wsh effort show` prints it beside every open chunk with how many commits ago that was, and
  names the files the chunk mentions that changed or went away since ("councilstore.ts changed 4 times", "IMAGE.md
  deleted"). `wsh effort stale` lists every such chunk across the active initiatives. So:
  - **After you tick a chunk done**, reread the chunks still open in that initiative. One your work has changed
    the premise of gets rewritten (`chunk rename`), or a note saying what changed and what it now needs
    (`chunk note`); one your work made pointless is `skipped` with the reason.
  - **Before you pick up an open chunk**, check it still holds: `git log --oneline <commit>..HEAD -- <file>` for
    each file `show` names, from the commit it prints. A named file that was deleted or moved almost always means
    the chunk needs rewriting or skipping. If the code has moved past it, say so and rewrite it instead of
    following it.
  - **Once it is right for today's code**, `wsh effort chunk recheck <effort> "<chunk>" [--note "what you checked"]`
    moves its commit to the project's HEAD, and the chunk card stops counting.
- **A chunk saved for later is not the initiative's work.** `chunk add --later` (or `chunk later <effort> <chunk>` on
  an existing one) marks a task or a question that can wait: it waits in the Brief's Later section until it is done,
  skipped or deferred, never in Needs you. It is left out of done/total, and `advance`, Work on and runs never pick it
  up, so do not tick it as plan progress or claim it. `chunk later <effort> <chunk> --off` makes it plan work again.
- **Skipped shrinks the denominator**: an effort that finishes by skipping still reads 100%.
- Run↔chunk links detach automatically when the run's evidence seals; session workrefs detach at
  session end. Nothing auto-ticks — completion is always a deliberate action.

## In a Claude agent's Chat: write it yourself

When the person reads you in arcterm's Chat, you write to initiatives with `wsh effort` yourself, as everywhere else.
The person does not add chunks or notes by hand, so never hand them a card or a block to add (one exception, the
last bullet below):

- **Your own work:** progress notes and status on the chunk you hold, claiming it, ticking it done, as above.
- **What the person asked for** ("bỏ vào initiative đi", "add that as a chunk", or a yes to a chunk you offered):
  `chunk add` with no `--proposed`, since they decided.
- **A chunk nobody asked for** (scope you found, a split you suggest, the next step you see): `chunk add --proposed
  --priority <level>`. The level is its severity, which the person reads on the Plan to review row before deciding:
  critical for a guard that does nothing, data loss or a crash, high for a wrong result the person sees, medium for
  most defects, low for polish, information for a note to keep. `effort create --proposed` takes no level: set each
  with `chunk priority` after.
  It waits on the initiative (the agent header's popover, the Brief) for the person to accept or drop. A yes in the
  conversation is the accept: `wsh effort chunk status <effort> "<chunk>" pending`.
- **A note on a chunk you do not hold:** `chunk note`, saying in the note what it comes from.
- **A new initiative nobody asked for:** name it and its first chunks in one line and ask; `create` it on a yes,
  under its topic (`--parent`).
- **When the person tells you to leave things for later** ("leave these for later", "để đó làm sau", "keep these for
  later"): write one later block listing every item, and add nothing yourself with `wsh effort`. It is the one case
  where you write a block. Chat draws it as a card with a row per item; the person removes the rows they do not want
  and presses Add, which saves each remaining row as a later chunk on the initiative you are linked to (or on the one
  they pick). The block is a fenced code block whose info string is `arc-initiative`, holding one JSON object:

  ````
  ```arc-initiative
  {"kind":"chunk","later":true,"text":"Left for later","chunks":["Push DEV","Delete the backup branch","Check where branch X stands","Decide which parser takes audit: logs"]}
  ```
  ````

  `text` is the card's heading and is required; `chunks` is the list, one short line per item (it becomes the chunk's
  label, so write each as a task or a question that still makes sense days later, not "that one"). You need not name
  an initiative: the card targets the one you are linked to, or the person picks. List every item you were asked to
  keep and nothing else.

Then say in one line what you wrote where. Chat still draws the `arc-initiative` blocks of older replies as cards, and
a line `initiative: added …`, `created …` or `dismissed …` opening a message is the outcome of one of those: nothing to
act on, and never write a new block (the later block above is the only one you write).

A line `initiative: switched you to chunk <n> <label> (effort:<oid>)` opening a message is different: the person moved
you to that chunk in the initiative's band. Work on it from now on, as if you had been attached to it; there is nothing
to write and no block to answer with. The person already set it active, so don't run `wsh effort attach` or
`advance` for the move.

## Statuses

`pending` (not started) · `active` (in progress — one at a time) · `blocked` (needs eyes) ·
`deferred` (parked, counts as remaining) · `done` · `skipped` (not doing it) · `proposed` (your suggestion,
waiting on the person; counts in neither done nor total).
