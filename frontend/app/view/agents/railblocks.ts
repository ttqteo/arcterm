// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// What the rail needs to draw and drive By work's blocks, as pure functions: the sets the list is fed (the effort
// titles, the agents kept out of the asleep row), what a grouping turn is asked, where a dragged item or divider may
// land, and what a divider's menu offers. No React and no jotai: agenttree.tsx draws it, activenav.ts reads the same
// inputs, and agentgroupstore.ts does the writes.

import { LABEL_PREFIX, OTHER_BLOCK, ungrouped, type BlockDrop, type BlockItem, type BlockPlaces } from "./agentblocks";
import type { GroupingSession } from "./agentgroupstore";
import { laterKey } from "./latermodel";
import { canDrop, type DropGap, type TreeMode } from "./treeorder";

/** Pure: effort oid -> title, from the Brief's initiative summaries (each `oref` carries its `effort:` prefix). An effort
 *  the Brief is not holding is not in the map, and its block falls back to the oid. */
export function effortTitleMap(
    efforts: readonly { oref: string; title: string }[] | null | undefined
): Map<string, string> {
    return new Map((efforts ?? []).map((e) => [e.oref.replace(/^effort:/, ""), e.title]));
}

/** Pure: the agents that keep their row however long they sleep: those with an unread turn (a count above 0) and those
 *  marked for later. What projectTree takes as `keptAgents`. */
export function keptAgentIds(unread: ReadonlyMap<string, number>, later: ReadonlySet<string>): Set<string> {
    const kept = new Set(later);
    for (const [id, count] of unread) {
        if (count > 0) {
            kept.add(id);
        }
    }
    return kept;
}

/** Pure: what a grouping turn is handed: the drawn `items` whose session has no place and no initiative, each with the two
 *  lines the model reads of its head agent: its task (the session's title; the row's name when it has none yet) and its
 *  activity line. An item whose head agent is not in `agents` is left out. */
export function groupingSessions(
    items: readonly BlockItem[],
    agents: readonly { id: string; name: string; task?: string; activity?: string }[],
    places: BlockPlaces
): GroupingSession[] {
    const ids = new Set(ungrouped(items, places));
    const byId = new Map(agents.map((a) => [a.id, a]));
    const out: GroupingSession[] = [];
    for (const item of items) {
        if (item.sessionId == null || !ids.delete(item.sessionId)) {
            continue;
        }
        const head = byId.get(item.agentIds[0] ?? "");
        if (head != null) {
            out.push({ item, title: head.task || head.name, activity: head.activity ?? "" });
        }
    }
    return out;
}

/** Pure: whether the session behind `transcriptPath` was put in its block by hand (the row carries the arrows marker). */
export function movedByHand(places: BlockPlaces, transcriptPath: string | undefined): boolean {
    const key = laterKey(transcriptPath);
    return key != null && places[key]?.by === "hand";
}

/** The rows the helpers below read: a block divider carries its block, anything else none. */
type DividerRow = { kind: string; block?: { key: string; label: string } };

/** Pure: the non-Other block keys as the divider rows draw them, top to bottom: what `moveBlock` seeds its order from. */
export function shownBlockKeys(rows: readonly DividerRow[]): string[] {
    return rows.flatMap((r) =>
        r.kind === "divider" && r.block != null && r.block.key !== OTHER_BLOCK ? [r.block.key] : []
    );
}

/** A dragged item as the drop gaps read it: its key, whether it is a pinned agent, its folder, and in By work the session
 *  id that files it (`session`: absent for an item with no transcript yet, a run with no lead, a board) and the block it
 *  is drawn under (`block`: absent for a pinned item and for an item that is no agent's, a board). */
export interface DraggedItem {
    key: string;
    pinned: boolean;
    project: string;
    session?: string;
    block?: string;
}

/** The verdict on a drop in a gap: whether it is taken, and the block the item is filed into by hand when it crosses
 *  into another one. */
export interface ItemDropPlan {
    ok: boolean;
    into?: string;
}

/** Pure: whether a dragged item may land in a gap, and where it is filed. `canDrop` (pinned beside pinned, and in By
 *  project the item's own folder) comes first. Under By work (`drop` is the gap against the blocks) an item that is no
 *  agent's (a board) lands only among the others that are none, above the first divider; a pinned agent lands in the
 *  pinned block only; every other agent lands inside a block's rows, and into a block other than its own only when it
 *  has a session to file: that is `into`, which the caller hands to `moveToBlock`. Other modes pass no `drop`. */
export function itemDropPlan(drag: DraggedItem, gap: DropGap, mode: TreeMode, drop?: BlockDrop): ItemDropPlan {
    if (!canDrop(drag, gap, mode)) {
        return { ok: false };
    }
    if (mode !== "work" || drop == null || drag.pinned) {
        return { ok: true };
    }
    if (drag.block == null) {
        return { ok: drop.inside == null };
    }
    if (drop.inside == null) {
        return { ok: false };
    }
    if (drop.inside === drag.block) {
        return { ok: true };
    }
    return drag.session != null ? { ok: true, into: drop.inside } : { ok: false };
}

/** Pure: whether a block's divider offers Rename and Merge into…: only a label block (the model's or the person's) has
 *  places behind it to move. An initiative's title is the initiative's, and Other has no name. */
export function isLabelBlock(key: string): boolean {
    return key.startsWith(LABEL_PREFIX);
}

/** Pure: the blocks a block can be merged into: every other block the rows draw, Other left out (folding a block into
 *  the catch-all is not a merge). In drawn order. */
export function mergeTargets(rows: readonly DividerRow[], from: string): { key: string; label: string }[] {
    return rows.flatMap((r) =>
        r.kind === "divider" && r.block != null && r.block.key !== from && r.block.key !== OTHER_BLOCK
            ? [{ key: r.block.key, label: r.block.label }]
            : []
    );
}

/** The id a divider's rename box goes by in `renamingRowAtom`, apart from every tab id. */
export function blockRenameId(key: string): string {
    return `block:${key}`;
}

/** Pure: the key a rename to `typed` files the label block under, or null when the text is empty or changes nothing. */
export function renamedBlockKey(from: string, typed: string): string | null {
    const text = typed.trim();
    const to = `${LABEL_PREFIX}${text}`;
    return text === "" || to === from ? null : to;
}
