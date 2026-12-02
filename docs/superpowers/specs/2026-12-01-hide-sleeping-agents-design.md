# Fold sleeping agents per project folder

Date: 2026-12-01 · Brainstorm: `.superpowers/brainstorm/hide-sleeping-agents/brainstorm.json`

## Why

The Agent tree grows long because sleeping agents sit among the working ones. Today the only way to get a sleeper off
the tree is Close agent, and reading it again then means resuming it from History. A sleeper keeps its tab, output and
conversation (block meta `agent:sleeping`, `agentsviewmodel.ts:185`): opening it shows its Chat at once, with no
resume. The person wants sleepers tucked away in a group that folds, and still one click from opening.

## What runs today

- The tree's project folders come from `projectTree` in `frontend/app/view/agents/agentsidebarmodel.ts`, which places
  the rows `buildAgentTree` (`agenttreemodel.ts`) makes; `agenttree.tsx` draws them.
- A sleeping plain agent is a row like any other in its folder: name, transcript size, the Mark for later bookmark.
- Project folders remember fold state across launches in localStorage (`collapsedProjectsAtom`,
  `"agent.tree.collapsed"`, `projectfoldstore.ts`); run folds (`treeFoldsAtom`) live only for the session.

## Design

### Which agents are gathered

Every folder gathers its sleeping agents by itself into one group row at the folder's foot. Nothing is pressed per
agent: falling asleep puts an agent in the group, waking takes it out.

All sleepers are gathered, including those marked Mark for later; the bookmark still shows on the row inside the group.

Except a sleeper that still waits on the person (put to sleep while asking: `sleeping.asking`, block meta
`agent:sleepasking`) or whose last wake failed (`sleeping.wakeFailed`): it stays in the folder as today, and joins the
group once answered or woken. A folded group so never hides work waiting on the person, and needs no attention mark.

### Fold state

A group starts folded. Opening or folding a folder's group is remembered per project across app launches, the same way
project folders remember theirs.

### The group row

The group row sits at the foot of the folder, after the working agents and councils: a moon icon, "N asleep" (the
count of sleepers in it), and a chevron that folds and unfolds it, in the muted tone sleepers use today. Unfolded, the
sleepers show one level indented under it, each drawn exactly as a sleeper row is today (name, transcript size,
bookmark). Clicking a sleeper in the group opens its Chat as it does now: no resume.

### The open sleeper while its group is folded

When the agent open on the surface is a sleeper of a folder whose group is folded (opened before folding, by Alt+digit,
from Jarvis, through `openref.ts`), its row shows just above the group row, lit as the selected row. Moving to another
agent sends it back into the group.

### Left to the builder (confirmed)

- Only plain sleeping agents are gathered (`plainAgent` in `agenttreemodel.ts`). A run's lead, its workers, a pair's
  judge and a sleeping service stay where they are today.
- A waking agent (Wake pressed, `isWaking`) leaves the group; an agent that just fell asleep joins it.
- A folder with no sleeper has no group row.
- The fold state is a list of project names in localStorage, like `"agent.tree.collapsed"`.
- Alt+digit and arrow-key navigation skip the sleepers inside a folded group, except the open one shown outside it.
- The gathering is a pure function in `agentsidebarmodel.ts` with tests beside it (`agentsidebarmodel.test.ts`); the
  group row is drawn in `agenttree.tsx` and folds with the same motion as a project folder.
- A CDP scenario draws a folder with its group folded and unfolded, and the open-sleeper-outside case.
- `CHANGELOG.md` gets a line under `Added`.

### From the builder check

- **Agent's call:** only top-level sleepers with nothing nested under them are gathered. A sleeping parent with rows
  under it (`waits`, a quick run's `startedBy`), a sleeper carrying a pair's ⚖ line, or one with builder-check or judge
  rows (`checks`) stays outside the group. A sleeper nested under an awake agent stays nested. So the gathering is a
  filter over the top-level plain rows `projectTree` receives, run after `buildAgentTree`.
- **Agent's call:** when the tree is filtered to one project (no folder, `agentsidebarmodel.ts:587-588`), the group
  still shows, at the foot of the list, its fold remembered under that project's name.
- **Agent's call:** the group row stands after the councils and before the divider that leads services and terminals.
  A sleeper that is a cell of a grid split stays in its split row (`foldSplit`), never in the group; the gathering runs
  after `foldSplit`, so no sleeper is drawn twice.
- **Agent's call:** a collapsed project folder's `count` still counts the gathered sleepers. Shift+click ranges and
  multi-select Close / Discuss together skip the sleepers inside a folded group (they take only drawn rows,
  `treeNavIds`), as Alt+digit and arrow keys do.
