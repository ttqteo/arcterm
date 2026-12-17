// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Agent list's hand-set order, as pure functions. An "item" is whatever a drop moves as one: an agent, a run with
// its workers, a board, a split, a council, a queued plan, a starting run, a parked launch (a board's bubbles are agents
// of their own). Each has a key (treeItemKey) on the row that heads it; the rows that belong to it (workers, checks, a
// nested agent, the runs nested under a conductor) have none. The order is a list of those keys (`agent.tree.order`) that only ever grows at the front
// (reconcileOrder) and is read back with applyOrder, so a key that is hidden for now (a project filter) keeps its place.

import type { ProjectTreeRow } from "./agentsidebarmodel";
import { rowDepth } from "./agenttreemodel";

export type TreeMode = "work" | "flat" | "project";

const ORDER_CAP = 500;

/** Pure: the key of the item a row heads, or undefined for a row that belongs to an item or stands apart from them. A
 *  lead or a run nested under a conductor's row (`depth` above 0) heads none: it belongs to its conductor's item, so it
 *  moves with the conductor. Railblocks.ts headsItem gives the same answer. */
export function treeItemKey(row: ProjectTreeRow): string | undefined {
    switch (row.kind) {
        case "parent":
            return rowDepth(row) === 0 ? `agent:${row.agent.id}` : undefined;
        case "lead":
        case "run":
            return rowDepth(row) === 0 ? `run:${row.run.runId}` : undefined;
        case "board":
            return `board:${row.boardProject}/${row.boardId}`;
        case "split":
            return `split:${row.project}`;
        case "council":
            return `council:${row.id}`;
        case "queuedentry":
            return `queuedentry:${row.entry.id}`;
        case "startingrun":
            return `starting:${row.id}`;
        case "parked":
            return `parked:${row.parked.id}`;
        default:
            return undefined;
    }
}

/** Pure: `stored` with the keys of `seen` it does not hold added. A new key goes right before the first of its `anchors`
 *  the order holds (orderAnchors: an item that takes in agents keeps the place they had); one with none goes in front,
 *  in `seen`'s order, so a board just drawn heads its Boards block. Returns `stored` itself when nothing is new, and
 *  holds at most 500 keys (capOrder: keys `seen` does not hold go first, from the end). */
export function reconcileOrder(
    stored: readonly string[],
    seen: readonly string[],
    anchors?: ReadonlyMap<string, readonly string[]>
): string[] {
    const known = new Set(stored);
    const front: string[] = [];
    const out = [...stored];
    for (const key of seen) {
        if (known.has(key)) {
            continue;
        }
        known.add(key);
        const at = (anchors?.get(key) ?? []).map((a) => out.indexOf(a)).find((i) => i >= 0);
        if (at != null) {
            out.splice(at, 0, key);
        } else {
            front.push(key);
        }
    }
    if (out.length === stored.length && front.length === 0) {
        return stored as string[];
    }
    return capOrder([...front, ...out], new Set(seen));
}

/** Pure: `order` cut to 500 keys. The keys `live` does not hold (closed agents, finished runs, a launch long gone) go
 *  first, from the end; only when they are not enough do the oldest live keys go. Cutting a key the list still draws
 *  makes it new on the next layout, and a new key goes in front: an old agent you never wrote to jumped to the top of
 *  its block each time any new item came, once the order was full of dead keys. Returns `order` itself when it fits. */
export function capOrder(order: readonly string[], live?: ReadonlySet<string>): string[] {
    if (order.length <= ORDER_CAP) {
        return order as string[];
    }
    let excess = order.length - ORDER_CAP;
    const drop = new Set<number>();
    for (let i = order.length - 1; i >= 0 && excess > 0 && live != null; i--) {
        if (!live.has(order[i])) {
            drop.add(i);
            excess--;
        }
    }
    return order.filter((_, i) => !drop.has(i)).slice(0, ORDER_CAP);
}

// rows that end the item before them: nothing after one belongs to that item
const ENDS_ITEM = new Set<ProjectTreeRow["kind"]>(["group", "divider", "service", "terminal"]);

/** Pure: for each item the list shows (treeItemKey), the keys a new one takes its place by, first first (reconcileOrder):
 *  its nested agents' own keys (the places they had before they nested). A board has none: it stands in its Boards
 *  block, apart from its chat's item, so a new one goes in front and heads that block. */
export function orderAnchors(rows: readonly ProjectTreeRow[]): Map<string, string[]> {
    const members = new Map<string, string[]>(); // item key -> its nested agents
    let current: string | undefined;
    for (const r of rows) {
        const key = treeItemKey(r);
        if (key != null) {
            current = key;
            if (r.kind !== "board") {
                members.set(key, []);
            }
        } else if (ENDS_ITEM.has(r.kind)) {
            current = undefined;
        }
        if (r.kind === "parent" && key == null && current != null && rowDepth(r) > 0) {
            members.get(current)?.push(r.agent.id);
        }
    }
    const out = new Map<string, string[]>();
    for (const [key, ids] of members) {
        out.set(
            key,
            [...new Set(ids.map((id) => `agent:${id}`))].filter((a) => a !== key)
        );
    }
    return out;
}

/** Pure: for each agent the rows show, the key of the item that moves with it (treeItemKey): its own for an agent on its
 *  own, its run's for a lead, and the item it sits in for a nested agent (a worker, a board's bubble, the lead of a run
 *  nested under a conductor, which sits in the conductor's item). */
export function agentItemKeys(rows: readonly ProjectTreeRow[]): Map<string, string> {
    const out = new Map<string, string>();
    let current: string | undefined;
    for (const r of rows) {
        const key = treeItemKey(r);
        if (key != null) {
            current = key;
        } else if (ENDS_ITEM.has(r.kind)) {
            current = undefined;
        }
        if (r.kind === "lead") {
            const item = key ?? current;
            if (item != null) {
                out.set(r.agent.id, item);
            }
        } else if (r.kind === "parent") {
            if (key != null) {
                out.set(r.agent.id, key);
            } else if (current != null) {
                out.set(r.agent.id, current);
            }
        }
    }
    return out;
}

/** Pure: `stored` with `key` moved to the front (a message you sent to the agent, treeviewstore.ts bumpAgentInTree); a
 *  key it does not hold yet goes in front too, and the cut spares the keys of `live`, the items the list draws (capOrder).
 *  Returns `stored` itself when `key` already leads it, or when `held` holds it: a pinned agent keeps its place among the
 *  pinned ones, which only a drag changes. */
export function bumpKey(
    stored: readonly string[],
    key: string,
    live?: ReadonlySet<string>,
    held?: ReadonlySet<string>
): string[] {
    if (stored[0] === key || held?.has(key)) {
        return stored as string[];
    }
    return capOrder([key, ...stored.filter((k) => k !== key)], live);
}

/** Pure: `keys` sorted by their place in `stored`; a key `stored` does not hold goes first, in its input order. */
export function applyOrder(keys: readonly string[], stored: readonly string[]): string[] {
    const place = new Map<string, number>();
    stored.forEach((k, i) => {
        if (!place.has(k)) {
            place.set(k, i);
        }
    });
    const unknown = keys.filter((k) => !place.has(k));
    const known = keys.filter((k) => place.has(k)).sort((a, b) => (place.get(a) as number) - (place.get(b) as number));
    return [...unknown, ...known];
}

/** Pure: `stored` with `key` taken out and put back right before `before`; with no `before`, right after `lastVisible`,
 *  or at the end when that is null (or not stored) too. Keys the list does not show keep their places. */
export function moveKey(
    stored: readonly string[],
    key: string,
    before: string | null,
    lastVisible: string | null
): string[] {
    const rest = stored.filter((k) => k !== key);
    if (before != null) {
        const at = rest.indexOf(before);
        if (at >= 0) {
            rest.splice(at, 0, key);
            return rest;
        }
    }
    if (before == null && lastVisible != null) {
        const at = rest.indexOf(lastVisible);
        if (at >= 0) {
            rest.splice(at + 1, 0, key);
            return rest;
        }
    }
    rest.push(key);
    return rest;
}

/** The gap above a row: `before` is the item head just below it in the same folder (By project) or list (No grouping), null at
 *  the end; `after` the head just above it, null at the top; `project` the gap's folder; `pinnedAbove` / `pinnedBelow`
 *  say whether the item on that side is a pinned agent, and are left out when there is no item on that side. */
export type DropGap = {
    before: string | null;
    after: string | null;
    project: string;
    pinnedAbove?: boolean;
    pinnedBelow?: boolean;
};

// rows that end a folder (and the list's item run): they are no item and belong to none
function endsFolder(row: ProjectTreeRow): boolean {
    return row.kind === "group" || row.kind === "divider" || row.kind === "service" || row.kind === "terminal";
}

function isPinned(row: ProjectTreeRow, pinnedAgents: ReadonlySet<string>): boolean {
    return row.kind === "parent" && pinnedAgents.has(row.agent.id);
}

/** Pure: the gap above row `index` (`rows.length` is the gap after the last row), or null when it lies inside an item
 *  or touches no item head on either side. In By project a folder ends at its first non-item row or the next folder
 *  row, so `before` and `after` never cross one. */
export function dropTarget(
    rows: readonly ProjectTreeRow[],
    index: number,
    pinnedAgents: ReadonlySet<string>
): DropGap | null {
    const below = index < rows.length ? rows[index] : undefined;
    let belowKey: string | undefined;
    if (below != null) {
        belowKey = treeItemKey(below);
        if (belowKey == null && !endsFolder(below)) {
            return null; // a row that belongs to the item above
        }
    }
    let aboveRow: ProjectTreeRow | undefined;
    let aboveKey: string | undefined;
    for (let j = index - 1; j >= 0; j--) {
        const k = treeItemKey(rows[j]);
        if (k != null) {
            aboveRow = rows[j];
            aboveKey = k;
            break;
        }
        if (endsFolder(rows[j])) {
            break;
        }
    }
    if (belowKey == null && aboveKey == null) {
        return null;
    }
    const gap: DropGap = {
        before: belowKey ?? null,
        after: aboveKey ?? null,
        project: (below != null && belowKey != null ? below.project : aboveRow?.project) ?? "",
    };
    if (aboveRow != null) {
        gap.pinnedAbove = isPinned(aboveRow, pinnedAgents);
    }
    if (below != null && belowKey != null) {
        gap.pinnedBelow = isPinned(below, pinnedAgents);
    }
    return gap;
}

/** Pure: whether a dragged item may land in a gap: a pinned agent only beside a pinned one, an unpinned item only
 *  beside an unpinned one (the seam between the two counts for both), and in By project only inside its own folder. */
export function canDrop(drag: { pinned: boolean; project: string }, gap: DropGap, mode: TreeMode): boolean {
    if (drag.pinned !== gap.pinnedAbove && drag.pinned !== gap.pinnedBelow) {
        return false;
    }
    return mode !== "project" || drag.project === gap.project;
}

/** Pure: the stored order after a drop in a gap. A drag that matches the item below lands right before it; one that
 *  does not (a pinned agent at the pinned/unpinned seam) lands right after the item above, so the pinned items keep
 *  the order they were set in. A drop beside the item itself leaves it where it is. */
export function applyDrop(stored: readonly string[], drag: { key: string; pinned: boolean }, gap: DropGap): string[] {
    const intoSeam = gap.pinnedBelow !== drag.pinned;
    if (gap.before === drag.key || gap.after === drag.key) {
        // dropped on its own edge: the one it sits beside is itself, so go by the item on its other side
        if (gap.before === drag.key && gap.after != null) {
            return moveKey(stored, drag.key, null, gap.after);
        }
        return stored.slice();
    }
    if (intoSeam) {
        return moveKey(stored, drag.key, null, gap.after);
    }
    return moveKey(stored, drag.key, gap.before, gap.after);
}

/** Pure: the gap a drag over the list means, given each gap's line height on screen (`y`) and the pointer's: the nearest
 *  one, so every point of the list means a gap, a row's body and the rows under an item (its workers, its terminal)
 *  included, and the person never has to hit a thin line. The first of two at the same height wins. Null for no gaps. */
export function nearestGap<T extends { y: number }>(gaps: readonly T[], y: number): T | null {
    let best: T | null = null;
    let bestDist = Infinity;
    for (const g of gaps) {
        const d = Math.abs(g.y - y);
        if (d < bestDist) {
            best = g;
            bestDist = d;
        }
    }
    return best;
}
