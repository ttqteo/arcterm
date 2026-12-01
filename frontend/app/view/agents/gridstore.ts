// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Agent surface's grids, one per project, persisted (localStorage "agent.grids", the atomWithStorage convention
// of railstore.ts and projectfoldstore.ts), and the operations the drop overlay, the cell bars and the menus run. The
// rules are in agentgrid.ts; this file only reads and writes atoms.
//
// getOnInit is load-bearing: without it the stored value arrives one render after the
// first read and the surface would paint, and reconcile against, an empty grid first.

import { globalStore } from "@/app/store/jotaiStore";
import { atom, type Atom, type PrimitiveAtom } from "jotai";
import { atomWithStorage } from "jotai/utils";
import { migrateBoardSplits } from "../boards/boardbubbles";
import { boardBubblesAtom, stageShownAtom } from "../boards/boardbubblesstore";
import { boardCellId } from "../boards/boardcell";
import { parseBoardKey } from "../boards/boardentries";
import { showTerminal } from "./agentcenter";
import {
    addCell,
    collapseToFocused,
    EMPTY_PROJECT_GRIDS,
    MAX_CELLS,
    normalizeGrid,
    onScreenGrid,
    parseProjectGrids,
    reconcileProjectGrids,
    removeCell,
    shownGrid,
    withShownGrid,
    type DropZone,
    type GridState,
    type ProjectGrids,
} from "./agentgrid";
import { HOME_PROJECT } from "./agentsidebarmodel";
import { projectOf, type AgentVM } from "./agentsviewmodel";

// The cast is the one the other getOnInit atoms carry (railstore.ts railVisibleAtom): with `undefined` for the
// storage argument jotai 2.9.3 resolves the async overload, which would type the atom as a promise. The single grid
// every project shared was stored under "agent.grid"; it is not read, so a split saved before goes once.
const storedGridsAtom = atomWithStorage<unknown>("agent.grids", EMPTY_PROJECT_GRIDS, undefined, {
    getOnInit: true,
}) as PrimitiveAtom<unknown>;

// Read through parseProjectGrids so whatever is in storage (a hand edit, an older shape) is repaired, not trusted.
export const projectGridsAtom = atom(
    (get) => parseProjectGrids(get(storedGridsAtom)),
    (_get, set, next: ProjectGrids) => set(storedGridsAtom, next)
);

// A board is no cell of a grid any more: it shows alone on the stage (boardbubbles.ts), its bubbles in its corner. A split
// saved with a board cell opens as that board alone, the split's other cells its bubbles and the grid its focused tab
// (boardbubbles.ts migrateBoardSplits). Run once on load, before anything reconciles the grids: a reconcile prunes a board
// cell like any cell with no tab behind it, and the board's bubbles would go with it.
function migrateSavedBoardSplits(): void {
    const migrated = migrateBoardSplits(globalStore.get(projectGridsAtom), globalStore.get(boardBubblesAtom));
    if (migrated.changed) {
        globalStore.set(boardBubblesAtom, migrated.bubbles);
        globalStore.set(projectGridsAtom, migrated.grids);
    }
}

migrateSavedBoardSplits();

// The grid on screen: the shown project's. Written, it replaces that project's grid (Home's while none is shown).
export const agentGridAtom = atom(
    (get) => shownGrid(get(projectGridsAtom)),
    (get, set, next: GridState) => set(projectGridsAtom, withShownGrid(get(projectGridsAtom), next, HOME_PROJECT))
);

export type GridTab = { id: string; blockId?: string } & Partial<Pick<AgentVM, "project" | "transcriptPath">>;

// What the operations need of AgentsViewModel; spelled out so they can be tested without one.
export interface GridModel {
    focusIdAtom: PrimitiveAtom<string | undefined>;
    agentsAtom: Atom<ReadonlyArray<GridTab>>;
    terminalsAtom: Atom<ReadonlyArray<GridTab>>;
}

// The tabs that can be cells: agents and plain terminals that have a terminal (pass both rosters, agents first). The
// one place that rule lives (the surface and the tree reuse it).
export function eligibleIds(roster: ReadonlyArray<{ id: string; blockId?: string }>): Set<string> {
    return new Set(roster.filter((a) => a.blockId != null).map((a) => a.id));
}

// Each tab's project, whose grid it can be a cell of: the sidebar folder it sits in, Home for one that names none.
export function gridProjects(roster: ReadonlyArray<GridTab>): Map<string, string> {
    return new Map(roster.map((a) => [a.id, projectOf(a as AgentVM) || HOME_PROJECT]));
}

// The tabs that can be cells, and each one's project. A grid holds only agents and terminals: a board is no cell, so a
// board cell left in a stored grid is no tab and the reconcile prunes it. The second parameter is read by no one and
// goes with the last caller (removed by Task 5).
export function gridEligibility(
    tabs: ReadonlyArray<GridTab>,
    _openBoards?: unknown
): { eligible: Set<string>; projectOf: Map<string, string> } {
    return { eligible: eligibleIds(tabs), projectOf: gridProjects(tabs) };
}

function roster(model: GridModel): GridTab[] {
    return [...globalStore.get(model.agentsAtom), ...globalStore.get(model.terminalsAtom)];
}

// Every project's grid as the surface would show it right now: pruned against the live roster (agents and
// terminals), the focused tab's project's shown, with the tab in focus applied. Operations start from this, never
// from the raw stored value. `seeded: true` assumes the operations run on a fully loaded roster, which holds: they
// are user actions on rows and cells that are already on screen. Before the roster is seeded they would prune the
// cells whose agents have not arrived yet (the surface itself passes the real flag and waits).
function currentGrids(model: GridModel): ProjectGrids {
    const { eligible, projectOf } = gridEligibility(roster(model));
    return reconcileProjectGrids(globalStore.get(projectGridsAtom), {
        focusId: globalStore.get(model.focusIdAtom),
        eligible,
        projectOf,
        seeded: true,
    });
}

// The grid on screen: the board alone (its cell id, which no stored grid ever holds) while a stage shows
// (boardbubbles.ts stageOnScreen, via stageShownAtom), else the shown project's grid as currentGrids has it, or the
// focused tab alone when it is no cell of that project's split (onScreenGrid). A drop or Open in split from there starts a
// new grid, which replaces the split. The split itself is kept aside while a board stands over it.
export function currentGrid(model: GridModel): GridState {
    const stage = globalStore.get(stageShownAtom(model));
    const board = stage != null ? parseBoardKey(stage) : undefined;
    if (board != null) {
        const id = boardCellId(board);
        return { ids: [id], focused: id };
    }
    const { eligible } = gridEligibility(roster(model));
    return onScreenGrid(shownGrid(currentGrids(model)), globalStore.get(model.focusIdAtom), eligible);
}

// The grids the sidebar draws its split rows from, as the surface reconciles them: the docked terminal is no cell.
// Takes the values rather than the atoms so the tree (hooks) and activeNavOrder (globalStore) read it alike.
export function treeSplits(
    grids: ProjectGrids,
    input: {
        focusId: string | undefined;
        agents: ReadonlyArray<GridTab>;
        terminals: ReadonlyArray<GridTab>;
        dockedId: string | null | undefined;
        seeded: boolean;
    }
): ProjectGrids {
    // a docked terminal is no cell, so it is left out of the roster (its project is only read for a cell)
    const { eligible, projectOf } = gridEligibility([
        ...input.agents,
        ...input.terminals.filter((t) => t.id !== input.dockedId),
    ]);
    return reconcileProjectGrids(grids, {
        focusId: input.focusId,
        eligible,
        projectOf,
        seeded: input.seeded,
    });
}

// The project whose split (2+ cells) `id` is a cell of, shown or not.
function splitProject(grids: ProjectGrids, id: string): string | undefined {
    return Object.keys(grids.grids).find((p) => grids.grids[p].ids.length > 1 && grids.grids[p].ids.includes(id));
}

// `next` as `project`'s grid when that project is not the one shown: focus and the centre stay as they are.
function commitHidden(grids: ProjectGrids, project: string, next: GridState): void {
    const all = { ...grids.grids };
    const settled = normalizeGrid(next);
    if (settled.ids.length > 0) {
        all[project] = settled;
    } else {
        delete all[project];
    }
    globalStore.set(projectGridsAtom, { project: grids.project, grids: all });
}

// Whether `id` can be a cell of the grid on screen: it is live and of the shown project. Another project's tab is
// chosen instead, which shows its own project's grid.
function fitsShownGrid(model: GridModel, id: string): boolean {
    const { eligible, projectOf } = gridEligibility(roster(model));
    if (!eligible.has(id)) {
        return false;
    }
    const project = currentGrids(model).project;
    return project == null || projectOf.get(id) === project;
}

// Focus first, then the grid: a reader that sees the grid change while focusIdAtom still names the old focused
// agent would read that agent as "not in the grid" and put it back in a cell. Within one JS turn only a
// synchronous store subscriber could observe the gap, so this order costs nothing and is simply the safe one.
// Choosing an agent also puts the terminal back over History or a transcript (showTerminal), as every route that
// writes focusIdAtom does. `next` is the shown project's grid; the other projects' stay as they are.
function commit(model: GridModel, grid: GridState): void {
    const grids = currentGrids(model);
    const next = normalizeGrid(grid);
    if (next.focused != null) {
        globalStore.set(model.focusIdAtom, next.focused);
        showTerminal();
    }
    globalStore.set(projectGridsAtom, withShownGrid(grids, next, HOME_PROJECT));
}

// The split on screen laid out again (gridlayouts.ts): the same cells in new places, focus where it was. A grid of one
// cell is no split and is left alone.
export function relayoutGrid(model: GridModel, next: (grid: GridState) => GridState): boolean {
    const s = currentGrid(model);
    if (s.ids.length < 2) {
        return false;
    }
    commit(model, next(s));
    return true;
}

// A drop on the cell at `targetIndex` of the current grid (drop overlay): an index into the grid as currentGrid
// sees it, which is the grid the surface draws. The dropped agent is focused. Another project's tab is not dropped:
// a split holds one project's tabs, and a board (no tab) is not dropped at all. While a board stands on the stage the grid
// on screen is the board alone, and a drop on it makes a bubble (boardbubblesstore.ts attachToBoard), never a cell.
export function dropAgentOnGrid(model: GridModel, id: string, targetIndex: number, zone: DropZone): void {
    if (!fitsShownGrid(model, id) || globalStore.get(stageShownAtom(model)) != null) {
        return;
    }
    commit(model, addCell(currentGrid(model), id, targetIndex, zone));
}

// The x on a cell's bar: the agent keeps running, it just has no cell. An agent with no cell is left alone, so
// the call neither moves focus nor changes what the centre shows.
export function removeFromGrid(model: GridModel, id: string): void {
    const s = currentGrid(model);
    if (!s.ids.includes(id)) {
        return;
    }
    commit(model, removeCell(s, id));
}

// Whether `id` is a cell of a split of any project's (a grid of one cell is no split): its row's menu then offers
// Remove from split and End split where it would offer Open in split.
export function isInSplit(model: GridModel, id: string): boolean {
    return splitProject(currentGrids(model), id) != null;
}

// "End split" (a split cell's row menu): the other cells go and the focused agent fills the area. Their agents keep
// running. A grid that is not split is left alone, so the call does not reach for the centre either.
export function endSplit(model: GridModel): void {
    const s = currentGrid(model);
    if (s.ids.length < 2) {
        return;
    }
    commit(model, collapseToFocused(s));
}

// Remove from split, for a cell of any project's split (its row in the sidebar's split row, its menu): on the split on
// screen it is removeFromGrid; on one not on screen (another project's, or this project's while a tab outside it shows
// alone) it changes that grid only.
export function removeFromSplit(model: GridModel, id: string): void {
    const grids = currentGrids(model);
    const project = splitProject(grids, id);
    if (project == null) {
        return;
    }
    if (currentGrid(model).ids.includes(id)) {
        removeFromGrid(model, id);
        return;
    }
    commitHidden(grids, project, removeCell(grids.grids[project], id));
}

// End split, for the split `id` is a cell of: that project's grid keeps only its focused cell.
export function endSplitOf(model: GridModel, id: string): void {
    const grids = currentGrids(model);
    const project = splitProject(grids, id);
    if (project == null) {
        return;
    }
    if (currentGrid(model).ids.includes(id)) {
        endSplit(model);
        return;
    }
    commitHidden(grids, project, collapseToFocused(grids.grids[project]));
}

// False while a board stands on the stage: the grid on screen is the board alone, which takes no cell (the caller then
// focuses the agent, which is a plain focus: it shows its own cell, or its board when it is that board's bubble).
export function canOpenInSplit(model: GridModel, id: string): boolean {
    if (!fitsShownGrid(model, id) || globalStore.get(stageShownAtom(model)) != null) {
        return false;
    }
    const s = currentGrid(model);
    return !s.ids.includes(id) && s.ids.length < MAX_CELLS;
}

// "Open in split": the agent becomes a new cell split off the focused one, right of it (or below, for `zone`
// "bottom"; a cell too narrow or too short for that edge splits along the other). False when it cannot (it already
// has a cell, the grid is full, it is not live, it is another project's); the caller then falls back to plain focus,
// which for another project's tab shows that project's grid.
export function openInSplit(model: GridModel, id: string, zone: "right" | "bottom" = "right"): boolean {
    if (!canOpenInSplit(model, id)) {
        return false;
    }
    const s = currentGrid(model);
    const at = s.focused == null ? 0 : s.ids.indexOf(s.focused);
    commit(model, addCell(s, id, at, zone));
    return true;
}

// A terminal opened "in a split" (the tool picker's Mod+Enter) is launched without focus and has no block yet, so it
// cannot be a cell; its id waits here until the roster has it live. Session-scoped: one pending at a time, the latest.
export const pendingSplitAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;

// Ask for `id` to take a cell under the agent in view as soon as it is live (at once when it already is).
export function openInSplitWhenLive(model: GridModel, id: string): void {
    globalStore.set(pendingSplitAtom, id);
    settlePendingSplit(model);
}

// Run on every roster change (agentsurface.tsx): the pending terminal, once live, gets a cell below the focused one;
// with no room for it (a full grid, another project's) it takes the centre instead, so it never stays out of sight.
export function settlePendingSplit(model: GridModel): void {
    const id = globalStore.get(pendingSplitAtom);
    if (id == null || !eligibleIds(roster(model)).has(id)) {
        return;
    }
    globalStore.set(pendingSplitAtom, null);
    if (!openInSplit(model, id, "bottom")) {
        globalStore.set(model.focusIdAtom, id);
        showTerminal();
    }
}
