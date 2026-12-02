# An agent that handed its work to a run: into the asleep group, out again when the run ends

Date: 2026-12-02 · Brainstorm: `.superpowers/brainstorm/run-origin-asleep/brainstorm.json`

## Why

An agent that handed its work to a run (an orchestrator run it started, or the run its brainstorm's Approve started)
usually falls asleep while the run works. Today it keeps its row in the Agent tree for 5 minutes before its folder
gathers it, and it never comes back out on its own when the run ends, so the person misses that the run it started is
done. The person also cannot tell, looking at a run's row, which agent started it.

## What runs today

- `sleeperIds` (`frontend/app/view/agents/agentsidebarmodel.ts`) gathers a sleeping agent into its folder's asleep
  group `ASLEEP_GATHER_MS` (5 minutes) after it fell asleep (commit 776710b72). It never gathers an agent that is asking
  while asleep, crashed, waking, whose last wake failed, that is pinned, or that has a row nested under it.
  `gatherSleepers` then draws the group row ("N asleep").
- A quick run an agent starts with `wsh runs start` is nested one level under that agent's row (`lineage.origins`,
  `Run.origintabid`, `buildAgentTree` in `agenttreemodel.ts`), so that agent is never gathered.
- An orchestrator run is a row of its own at the top level. Its origin agent shows only a run chip (`originLinks`,
  `runorigin.ts`) or, for a run from a brainstorm's Approve, the "final check · run …" line read from the `run` field in
  the agent's `brainstorm.json` (`BrainstormTreeLine`, `agenttree.tsx`).
- A run started from the brainstorm launcher carries no `origintabid`: Approve sends only the `brainstorm` field
  (`createRunPayload` in `runactions.ts`, `pkg/wshrpc/wshserver/wshserver_runs.go:406`).
- When a run with an `origintabid` ends, wavesrv tells the origin agent (`notifyOrigins`, `wshserver_originnotify.go`)
  and wakes it if it sleeps (`runs:wakeorigin`, on by default). Waking takes it out of the asleep group. The brainstorm
  agent behind an Approve run is not woken when its run ends.
- `unreadagentsstore.ts` keeps per-agent state in localStorage (`agent.unread`), seeded after the roster's first read
  (`rosterSeededAtom`): the model for remembering a per-agent fact across reloads.

## Design

### Which runs are an agent's

A run is an agent's when its `origintabid` equals the agent's tab (`wsh runs start`), or it is the run named in the
`run` field of the `brainstorm.json` the agent has open (Approve). A run is running while it is not terminal (not done,
failed or cancelled: `isTerminal` in `runmodel.ts`). A run still waiting in the queue does not count.

Agent's call: which runs the rule ignores is decided by the tree, not by the kind of run. A run that nests under the
agent's row (`lineage.origins`, `buildAgentTree`) is ignored, both for gathering and for the end mark; every other run
of the agent counts. Deciding by kind would be wrong: Approve can start a quick run, which has no `origintabid`, never
nests, and must count.

Agent's call: an agent with several runs. While any of its runs ended after the agent was last opened, it is out (the
finished result wins over the work still running). Otherwise, while any of its runs is running, it is gathered at
once. A run that ends after the agent was opened brings it out again, so each run's end counts.

### Who joins the asleep group at once

An agent that is already asleep and has a running run joins its folder's asleep group at once, without waiting
`ASLEEP_GATHER_MS`. Every other exception of `sleeperIds` still holds (asking, crashed, waking, wake failed, pinned).

An agent that is awake stays out, as today. arcterm puts no agent to sleep because of its run: the rule only moves
rows.

### An agent with a quick run nested under it

Unchanged. An agent with a quick run nested under its row stays out as the run's parent row, as today. The rule above
applies only to runs that are not nested: orchestrator runs and runs from a brainstorm's Approve. The tree's shape
does not change with a run's state.

### Coming back out when the run ends

When the agent's run ends (done, failed or cancelled), the agent leaves the asleep group and stays out, even though it
is still asleep and has slept past `ASLEEP_GATHER_MS`, until the person opens it. After that it is a normal sleeper
again and its folder gathers it under the usual rule.

The agent counts as opened when it becomes the open agent on the Agent surface (`focusIdAtom`), in Chat or Terminal,
after the moment its run ended. Opening it before the run ended does not count. arcterm keeps which agents wait to be
opened in localStorage, as `unreadagentsstore.ts` does, so a reload or a restart keeps them out. Like the unread
store, nothing is added or dropped before the roster's first read.

Agent's call: the mark is a comparison of times, not a transition the app has to see. arcterm stores, per agent, when
it was last opened, and the agent is out while one of its runs ended (`completedts`, or `cancelledts`) after that
time. A run that ended while arcterm was closed or overnight so still brings its agent out. To keep the first launch
after this change from lifting every sleeper with an old ended run, arcterm stores the moment the feature first ran,
and a run that ended before it marks nothing.

Agent's call: an agent that is already the open agent when its run ends counts as opened at that moment, if the window
has the focus, as the unread store reads "seen". With the window unfocused it counts once the window gets the focus
while the agent is still open. Either way the person does not have to switch away and back.

The mark holds for every agent whose run ended, whatever it did in between. A run with an `origintabid` wakes its
agent when it ends (`runs:wakeorigin`), and the agent often reads the notice and falls asleep again before the person
looks: it still stays out until opened, and is not gathered again after `ASLEEP_GATHER_MS`. The same holds for an
agent that was awake when its run ended and fell asleep later. The agent reading the notice is not the person seeing
the result (builder question 1).

### Hovering a run highlights its origin

Hovering a run's row lights the row of the agent that started it (the same mapping as above). When that agent is
hidden, the row that holds it lights instead: its folder's "N asleep" row when the group is folded, or the folder's
row when the folder is folded. The tree does not move while hovering: nothing unfolds, nothing is lifted out of a group.

A run with no origin agent on the roster lights nothing.

Agent's call: the rows that light the origin are a run's own row (an orchestrator run's lead row, a top-level quick
run's row, a nested quick run's row) and its starting and queued entries (`startingrun`, `queuedentry`, which carries
`origintabid`). The worker and stage rows under a lead do not: hovering inside a run's tree is for that tree.

### What the lit row looks like

The lit row takes the same background the tree gives a row under the pointer, from the theme's tokens (no raw colour).
It lights and clears with the pointer at once, with no motion, so moving across several runs leaves no trail.

## Left to the builder

- Names of the functions and atoms.
- Where the run → origin agent map is computed, from lineage (`origintabid`) and the brainstorm store (`run` field).
- How `sleeperIds` takes the agents with a running run and the agents not yet opened since their run ended (new
  parameters or a wrapper), keeping it pure and unit-tested beside `agentsidebarmodel.test.ts`.
- A step in the asleep-group scenario (`scripts/cdp/scenarios-asleep-group.mjs`) covering all three cases: an asleep
  agent joins at once when its run is running, comes out when the run ends and stays out until opened, and lights when
  its run's row is hovered (its own row, and the "N asleep" row while the group is folded).

## Testing

- Unit tests for the pure parts: the run → origin map (origintabid and brainstorm `run`, queued and terminal runs), the
  new `sleeperIds` cases (gathered at once while running, kept out after the end until opened, nested quick run
  unchanged, the old exceptions still win), and the "opened after the run ended" bookkeeping (opening before the end
  does not count; seeding waits for the roster).
- The scenario step above, run with `task verify:ui -- asleep-group`.
- `CHANGELOG.md`: one line under Changed (agents with a running run fold away at once and come back when it ends) and
  one under Added (hovering a run lights the agent that started it).
