# Kael sync 12-04, chunk 13: Cockpit picks into main's cards view (with chunk 38)

Initiative `effort:e6cc6bed-4af4-40ca-897f-3fcddc3e8ba2`, chunk 13 ("Cockpit picks into main's cards view") with chunk
38 folded in ("Cockpit's Needs-you strip under a one-project filter hides the conductor's check-in, paused and done
cards (they name no project); give an initiative item its project").

The owner's call (2026-12-04): keep main's Cockpit (cards + Office) and port only the named picks. Main's shape wins.
Where main already has its own version of a pick, the pick is folded into it or skipped with a reason. Main never ends
up with two of something. Not ported: Span board, zoom, ambient motion, the conductor tile.

Kael wrote the picks against Kael's tile board (`cockpitsessionmodel.ts`, `cockpitsessionstore.ts`,
`cockpitthumbnail.tsx`, `conductortile.ts`, `workspacerungraph.tsx`, `workspacerunfocuscard.tsx`). None of those files
exist on main. On main, a run is a run card (`leadcard.tsx`, `leadcardmodel.ts`), a plain agent is an `AgentRow` card,
and `cardgridlayout.ts` lays the cards out. Each pick below says where it lands on main.

## Pick by pick

| Kael commit | What it does there | On main |
|---|---|---|
| 88c23fdfe re-render only what changed | Its derived atoms (sessions, waits, outward list) keep their value when the content is equal, and the tiles are memoized | **Mostly in main already.** `rostershare.ts` (9776f5039, measured 271 → 53 renders per roster event) keeps the roster, the lineage and the terminals. `AgentRow` is `memo`. Ported here: the part main lacks. The attention poll keeps its array when the server's list is unchanged, and the new outward atom (pick 2) keeps its value the same way, both through `rostershare.ts`'s `keepSameData`. Not ported: memoizing `LeadCard`, which no measurement on main asks for (see Decisions). |
| 82f1696c5 run waits reach you only past the lead | A run's wait pops and flashes for the person only once the session above the run cannot take it | **Ported** as a pure wait-owner rule and an outward attention atom. They gate the taskbar flash and the attention notices (the pet's bubble when focused, an OS notification when not). The in-app lists do not change. |
| 038d29a64 the lead keeps its card + whose turn | A lead's tile stays on the board while its run is live and says Your turn when the run waits on you | **Folded into main's run card.** Main already keeps a live dag run's card (`withActiveRunLeads`). Ported: the card also stays while its land is pending or held, and the card says whose turn each run wait is. The conductor half (Kael's conductor tile and footer) is excluded by the owner. |
| 895e77648 idle cards keep their stream | A session with a tile keeps its transcript stream past the idle grace | **Ported for main's cards that outlive the grace**: the lead of a run whose card the grid keeps. The Go half (a stopped conductor resumed by a message, under Kael's `conductor.Message` / `deliver.go`) is skipped. Main's conductor is an ordinary agent tab, and main's own sleep/wake path (`agentsleep`, `wshserver_agentmsg.go`, origin notices) already carries messages to it. |
| c95d87ef3 the Focus card's live worker diff stat | The run graph's Focus card shows a running worker's diff stat before its evidence seals | **Folded into main's run card.** Main has no run graph or Focus card. Each live worker row of the run card shows its worker's live `+a −d` from `diffStatsByIdAtom`. A press opens that worker's own diff, as the lead's chip already does. |
| f20f05440 fillEntries | Fills a fixed-height tile's cut of the transcript (8 entries) to its top by measured height | **Skipped**: main has this already. Main's cards draw the whole live stream in a scroller that sticks to the bottom (`NarrationTimeline` with `entriesToShow`), not a cut of N entries, so there is no empty space to fill. The commit's other half is ambient motion, which the owner excluded. |
| 301371c9b ask box, bf43894d9 narrow footer | The tile's amber ask box and a footer (run title · stage · count) that drops the title when narrow | **Skipped**: main has these already. Main's `AgentRow` already draws the ask inside the card (the `part("ask")` block with its questions and answer). Main's agent cards have no run footer, because runs are cards of their own, so the narrow-footer fix has nothing to fix. The rest of 301371c9b (glyph-first header, Preview selection, Idle chips, grip) is the Kael tile face, which main's cards replace. |
| chunk 38 | Initiative items on the strip name no project | **Fixed for every item read off an initiative**: the four conductor kinds, plus `chunk-due` and `plan-review`. All six had the same hole. |

## Design

### 1. Wire: two fields on `AttentionItem` (Go, `pkg/wshrpc/wshrpctypes_channels.go`)

- `Project string json:"project,omitempty"`: the registry name of the project an item belongs to when the item has no
  channel to scope it by. It is set on every item built from an initiative: `initiative-checkin`, `-done`, `-paused`,
  `-review` (`attentioninitiative.go`), `chunk-due` and `plan-review` (`attention.go`). Its value is `Effort.Project`,
  which `wsh effort create` already sets to a registry name (`effortCreateProject` → `runsProjectAt`). An unscoped
  initiative (`""`) leaves it empty.
  - Why a new field and not `ProjectPath`: `Effort.Project` is already a registry name, and the strip's filter
    compares registry names. Going through a path would turn a name into a path in Go only for the frontend to turn
    it back into the same name (`projectsByPath`), with a registry read in a pure builder for nothing.
- `OriginTabId string json:"origintabid,omitempty"`: on every item that names a run (`RunId` set), the run's
  `OriginTabId`, the tab of the session that started it with `wsh runs start`. It is filled in one place: a last pass
  in `BuildAttention` over the items, keyed by run id from `in.Channels`' runs. A second path per item kind is not
  needed.
  - Why on the wire: the attention list names a run only by id. The frontend holds a run's `origintabid` only for
    the runs the lineage store loaded for roster agents (`runlineage.ts`), which misses a run whose lead is not in
    the roster. The server already holds the run.
- `task generate` regenerates `frontend/types/gotypes.d.ts`.

### 2. The strip scopes an initiative item by its project (chunk 38, `needsyoustripmodel.ts`)

`buildNeedsYouRows` reads `a.project` first. In order: an orphaned worker's own project, then the item's `project`,
then its folder (`projectpath`, a council), then its channel. `needsyou.ts` is the only caller, so the Cockpit strip
and the project Overview both get the fix.

### 3. Who a run's wait belongs to (pick 82f1696c5): new pure module `runwaits.ts`

"Past the lead" on main means the session that started the run (`origintabid`). Main's orchestrator lead already
stands before the person for its workers' questions: a worker's ask goes to the lead first (`toLead`), and what
reaches the attention list is already past that lead (`escalation`, `dag-gate`, a held land). The remaining hop is the
session that started the run, which is what Kael's commit adds. For a conductor's run that session is the conductor's
own tab.

A *run wait* is an attention item with a `runid` whose kind is not `ask`. An `ask` is an agent's own question: it
belongs to the asking agent's card and is not held on anyone's behalf. Main's lead already handles its workers' asks
(`toLead`), and what passes the lead reaches the list as an `escalation`.

Until the roster has been read once (`rosterSeededAtom`), every run wait that names an origin is held without an owner.
It is left out of the outward list and gets no chip, and it is not marked as the person's. Why: before the seed, every
origin would read as "not in the roster" and would turn the person's for good.

The rule, for a run wait:

- **No origin** (`origintabid` empty, a run started from the cockpit), or the origin tab is not in the roster
  (closed), or the origin is **asleep**, or **asking**: the wait is the person's at once.
- Origin **idle with no background work** (at its prompt, `shownState(...)` is plain `idle`): the person's at once.
  The session ended its turn with the wait open, so it will not act on it.
- Origin **working**: held (the origin "has it"). No timer runs while it works. Its turn will end, and then the rule
  above or below decides.
- Origin **idle with background work still running** (`backgroundActivity(...)` is `working` or `waiting`: a Monitor,
  a `wsh agents wait`, a loop that sleeps): held for **5 minutes** from when the wait was first seen, then the
  person's. Why 5 minutes: Kael's `WAIT_TIMER_MS`, which the owner picked. Why from first sight and not Kael's
  accumulated watching time: on main it gives the same answer in the common case and needs no per-tick bookkeeping
  (KISS). The only difference is that a session that worked for a while and then went back to watching is not given
  a fresh share of its 5 minutes.
- **Once the person's, it stays the person's** until the item leaves the attention list. This keeps a notice from
  firing twice when the origin starts working again.
- The background work comes from `backgroundTasksByIdAtom` (`subagentsstore.ts`), which the shell already tracks
  for its streamed agents. An idle origin whose tasks are not known reads as having none, so the wait goes to the
  person. On doubt, the person is told.

API (names other tasks rely on):

```ts
// untilMs: when a wait held by an idle origin with background work comes to the person (first sight + 5 min);
// absent while the origin works, since no timer runs then
export type WaitOwner = { kind: "you" } | { kind: "origin"; tabId: string; name: string; untilMs?: number };
// pure: the owner of one run wait now; `firstSeenMs` is when this item key was first seen, `yours` its sticky flag
export function isRunWait(item: AttentionItem): boolean;
export function waitOwner(item: AttentionItem, origin: AgentVM | undefined, originActivity: "working" | "waiting" | null,
    firstSeenMs: number, yours: boolean, now: number): WaitOwner;
export interface RunWaitAtoms {
    // item key -> owner, for every run wait in attentionAtom once the roster is seeded (other items are absent)
    owners: Atom<ReadonlyMap<string, WaitOwner>>;
    // attentionAtom minus the run waits not (yet) the person's; keeps its value while its content is unchanged
    outward: Atom<AttentionItem[]>;
}
// one instance per model (memoized in a WeakMap keyed by the model), so the poller, NotifySync and the cards view
// share one memory of first sight and of "the person's"
export function runWaitAtomsFor(model: AgentsViewModel): RunWaitAtoms;
```

The atoms read `model.agentsAtom` for the origin, `backgroundTasksByIdAtom` for its activity, `rosterSeededAtom`, and
the shell's coarse structural clock (`model.structuralNowAtom`, about 15 s) for the 5 minutes. The sticky "the
person's" flag and the first-sight time live in the instance's memory, keyed by item key, and are pruned when the key
leaves the list.

**What reads it.** `AttentionPoller` builds its outward list (the taskbar flash) from `outward` plus the brainstorm
items. `NotifySync` snapshots `outward` for its new-item events. `routeNotify` (`notifyevents.ts`) sends an attention
event to the pet's bubble (`petEventsAtom`, id `needs:<key>`) while the window is focused and to an OS notification
while it is not. It never sends one to a toast. A held wait that becomes the person's then appears in the outward
list for the first time, so the flash and the pet or OS notice come at that moment. Nothing in-app changes: the Needs-you strip, the Brief, the palette, the Sidecar, the
tray, the nav badges and `stillWaiting` / `openNotifyTarget` keep reading `attentionAtom`. Why: Kael gated only what
interrupts (pop and flash). An in-app list that hid a real wait would be the lie `attentionstore.ts`'s header warns
about.

### 4. The run card says whose turn (pick 038d29a64)

Run waits are the items of `attentionAtom` whose `runid` is the card's run. For each, the card's header chip row
(where "N asking you" sits) draws one chip per run (the oldest wait, with a count when there are more):

- the person's: `<word> · your turn`, warning tone. The card's `needsYou` becomes true: warning border, it shows
  under the Asking tab, and it un-backgrounds (`isBackgroundedRun` already takes needsYou).
- held by the origin: `<word> · <origin name> has it`, muted tone, with a `title` that says it comes to you when
  `<name>` ends its turn, or in N min while it watches. `needsYou` stays as it was.

`<word>` is the strip's own label for the item's kind, through `kindLabel(kind, fallback)` exported from
`needsyoustripmodel.ts`, with the item's `action` as the fallback for a kind the strip has no label for. A wait is
then named the same on the strip and on the card. Why: one source for the words.

The card also **stays on the grid while its run's land is under way or waiting**: `pending`, `queued`, `resolving`,
or `held` and not dismissed (`pkg/orchestrate/land.go`'s states), not only while its dag is unfinished. Kael's `isLiveRun` counts a held land as live, since it still waits on the person. Main's
`withActiveRunLeads` dropped a done run whose land was held. This rule is exported as one predicate,
`runCardKept(run: RunInfo): boolean` in `cardgridlayout.ts`, so the stream rule (5) reads the same one. Autonomous
runs keep their cards, unlike Kael's `leadHasTile`, because main keeps every live run's card and its Background lane
is how a person hides one.

### 5. A kept card keeps its stream (pick 895e77648)

`streamableTranscriptAgents(agents, now, { focusId, keptIds })` also streams an agent in `keptIds`. The shell
(`cockpitshell.tsx` `AgentStreams`) passes the lead tab ids of the runs `runCardKept` keeps, read off the lineage atom
the cards view reads (`runlineagestore.ts`). An idle lead past the 5-minute grace then keeps its transcript in
`LeadTranscript` instead of falling back to `previousInfo`. Plain idle agents park in the Idle section after the grace
on main and have no card, so they gain nothing and are not streamed.

**RAM.** This is a long-lived addition: one transcript stream (and its git tracking) per lead of a kept run past the
grace, ended when the run finishes and its land settles. Workers in an Arc run cannot run the app, so the task adds a
row to `docs/open-issues.md` "5 · (arcterm) RAM watch" with the bound: the count (the live runs' leads, usually 0–3)
times the per-stream cost that `livetranscript.ts`'s caps set. It also says what to measure in the dev app: the heap
with 3 kept idle leads streamed against unstreamed. This meets the goal's "RAM measured or a line in RAM watch".

### 6. A live worker row shows its live diff stat (pick c95d87ef3)

On a run card, a `live` task row whose worker has an entry in `diffStatsByIdAtom` draws a compact `+a −d` button at
the row's end, in the shape the lead's chip has. A press focuses that worker and opens its diff, through the same
`onOpenDiff(id)` the lead's chip calls. Done rows are unchanged.

### 7. The attention poll keeps its array (pick 88c23fdfe, the part main lacks)

`loadAttention` sets `attentionAtom` only when the new list differs from the current one (`keepSameData`, or
`sameData`, from `rostershare.ts`). Why: every 10 s poll sets a fresh array, and that wakes every reader (strip,
nav rail, Brief, Sidecar bridge, tray, pet, NotifySync, AttentionPoller, agent tree) for nothing. This is provable by
identity in a unit test, so it needs no live measure. The outward atom (3) keeps its value the same way.

## Decisions (the run is autonomous; each call is the lead's)

1. **Architectural path**: the engine runs the plan. There are six independent pieces over Go, the wire, and four
   frontend areas, and each needs its own scenario step.
2. **"The lead" in 82f1696c5 is the run's origin session** (`origintabid`). Why: main's orchestrator lead already
   comes before the person for worker asks, and the escalation is how it passes a wait on. The origin is the hop
   main lacks.
3. **No "Arc wakes it" hold for an idle conductor or lead** (Kael 038d29a64's `arcWakes`). Why: Kael's backend woke
   those sessions on a run wait. Main tells an origin only of a run's final outcome
   (`wshserver_originnotify.go`), so holding a wait for an idle session that is never told would only delay the
   person.
4. **5 minutes from first sight**, not accumulated watching time (see 3, why).
5. **Outward only.** The in-app lists keep showing every wait (see 3, why).
6. **Wire fields over frontend joins** for both the project and the origin (see 1, why).
7. **No `LeadCard` memo.** Main's cards view was not measured, and the run's agents cannot run the app. The
   attention-array fix removes the one re-render source that is provable without a measurement. The rest of
   88c23fdfe's targets on main (roster, lineage, rows) are 9776f5039's, already measured.
8. **Conductors do not get a held card.** The owner named the lead and excluded the conductor tile. Main shows a
   conductor through `conductorLine` on its card and the Jarvis conductor band.
9. **Autonomous runs keep their run card** (see 4, why).
10. **fillEntries, ask box, and narrow footer are skipped** (see the table, why).
11. **The Go half of 895e77648 is skipped** (see the table, why).
12. **Plan review round 1 revisions:**
    - A held origin carries `untilMs`, which drives the chip's "in N min".
    - The atoms are one instance per model (`runWaitAtomsFor`).
    - `ask` is not a run wait.
    - Waits are held until the roster is seeded.
    - `kindLabel` takes a fallback.
    - The land states `queued` and `resolving` keep the card.
    - The notices are the pet's bubble and the OS, never a toast.
    - The scenarios raise real waits from fixture runs, never a value written into `attentionAtom`.

## Scenarios (the Final runs them)

- `conductor-waiting` gains a step: under a one-project filter set to the initiative's project, the strip still shows
  its check-in and paused cards, and under another project it does not.
- `cockpit-run-picks` (new, `scripts/cdp/scenarios-cockpit-run-picks.mjs`, registered with `JARVIS_KIT`). The
  wait is a real one: a fixture run from `arrangeFixtureRun` with `origintabid` set to a fixture origin agent's tab,
  raised to a `dag-gate` the way `lead-card-merge-gate` raises it. The server then sends it with `origintabid`, and
  the 10 s poll keeps it, where a value written into `attentionAtom` by hand would be overwritten.
  - Outward: while the origin works, no pet event `needs:<key>` is raised. Once the origin is idle at its prompt, the
    event is raised.
  - Card: the held chip reads `… has it`, then the person's chip reads `… · your turn` with the warning border. A run
    with a held land keeps its card.
  - Worker row: a live worker with a diff stat shows `+a −d`, and a press opens its diff.
- `cockpit-lead-stream` (new, `scripts/cdp/scenarios-cockpit-lead-stream.mjs`, registered with `JARVIS_KIT`): an idle
  lead past the grace, whose run's card is kept, still draws its transcript entries in the card's lead transcript.

## Out of scope

- Span board, zoom, ambient motion, conductor tile (the owner).
- Kael's tile face, Idle chips, Preview selection, `TileBar` / `cockpittilefooter.tsx` (main's cards replace them).
- A server push for the origin on a run wait (Decision 3). If it is wanted later, it is its own chunk.
