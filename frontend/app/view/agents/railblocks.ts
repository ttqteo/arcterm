// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// What the rail needs to draw and drive By work's blocks, as pure functions: the sets the list is fed (the effort
// titles, the agents kept out of the asleep row), what a grouping turn is asked, where a dragged item or divider may
// land, and what a divider's menu offers. No React and no jotai: agenttree.tsx draws it, activenav.ts reads the same
// inputs, and agentgroupstore.ts does the writes.

import {
    LABEL_PREFIX,
    moveChoices,
    OTHER_BLOCK,
    ungrouped,
    type BlockDrop,
    type BlockItem,
    type BlockPlaces,
    type CutOptions,
    type MoveChoice,
} from "./agentblocks";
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

/** Pure: the agents drawn under a block the person made by hand (a divider whose block's source is "hand"), up to the next
 *  divider or folder. Their rows carry no moved mark: the divider's hand already says each of them was put there by hand,
 *  and a mark on every row would only repeat it. */
export function handBlockAgents(
    rows: readonly { kind: string; block?: { source: string }; agent?: { id: string } }[]
): Set<string> {
    const out = new Set<string>();
    let inHand = false;
    for (const r of rows) {
        if (r.kind === "divider" || r.kind === "group") {
            inHand = r.block?.source === "hand";
        } else if (inHand && r.agent != null) {
            out.add(r.agent.id);
        }
    }
    return out;
}

/** The rows the helpers below read: a block divider carries its block, anything else none. */
type DividerRow = { kind: string; block?: { key: string; label: string } };

/** Pure: the non-Other block keys as the divider rows draw them, top to bottom: what `moveBlock` seeds its order from. */
export function shownBlockKeys(rows: readonly DividerRow[]): string[] {
    return rows.flatMap((r) =>
        r.kind === "divider" && r.block != null && r.block.key !== OTHER_BLOCK ? [r.block.key] : []
    );
}

// the rows that close a block's run of rows: the next divider, and the services and terminals of the list's tail
const ENDS_BLOCK = new Set(["divider", "service", "terminal"]);

// the kinds of row that head an item besides an agent's own top-level row; mirrors treeorder.ts treeItemKey, which needs
// a whole row to name the item and so is not called here. "boards" (boardgroups.ts) heads no item there, but it starts one
// here so the Boards fold is never read as part of the item above it
const ITEM_HEADS = new Set([
    "lead",
    "run",
    "board",
    "boards",
    "split",
    "council",
    "queuedentry",
    "startingrun",
    "parked",
]);

/** What foldMarks reads of a row: its kind, the block a divider opens, and of an agent's row how deep it sits and whether
 *  it sleeps (`sleeping`, AgentVM's; one asleep while it waits on you, `asking`, still counts as awake). */
export type FoldRow = {
    kind: string;
    block?: { key: string };
    depth?: number;
    nested?: boolean;
    agent?: { sleeping?: { asking?: boolean } };
};

function headsItem(r: FoldRow): boolean {
    // agenttreemodel.ts rowDepth, written out so this file stays clear of that module's imports
    return r.kind === "parent" ? (r.depth ?? (r.nested ? 1 : 0)) === 0 : ITEM_HEADS.has(r.kind);
}

function sleeps(r: FoldRow): boolean {
    return r.agent?.sleeping != null && r.agent.sleeping.asking !== true;
}

/** Pure: By work's rows with the blocks in `collapsed` folded, as the tree draws them: every row is kept, a folded
 *  block's divider is marked `folded`, and `shut[i]` is true for each row under it, up to the next divider or the tail:
 *  the rows the tree closes (foldmotion.ts shutVariants). Other folds only its sleepers: an item there is shut when it
 *  holds agents and every one of them is asleep, the rest stay open, and its divider counts what it shut (`asleep`). A
 *  block not drawn is ignored. */
export function foldMarks<R extends FoldRow>(
    rows: readonly R[],
    collapsed: readonly string[]
): { rows: R[]; shut: boolean[] } {
    const out: R[] = [];
    const shut: boolean[] = [];
    let hiding = false;
    // folding Other: the index of its divider in `out`, the rows of the item being read and whether all its agents sleep
    let other = -1;
    let asleep = 0;
    let item: number[] = [];
    let agents = 0;
    let awake = false;
    const closeItem = () => {
        if (item.length > 0 && agents > 0 && !awake) {
            for (const i of item) {
                shut[i] = true;
            }
            asleep++;
        }
        item = [];
        agents = 0;
        awake = false;
    };
    const closeOther = () => {
        closeItem();
        if (other >= 0) {
            const div = out[other];
            out[other] = { ...div, block: { ...div.block, asleep } };
        }
        other = -1;
        asleep = 0;
    };
    for (const r of rows) {
        if (ENDS_BLOCK.has(r.kind)) {
            hiding = false;
            closeOther();
        }
        if (r.kind === "divider" && r.block != null && collapsed.includes(r.block.key)) {
            hiding = r.block.key !== OTHER_BLOCK;
            if (r.block.key === OTHER_BLOCK) {
                other = out.length;
            }
            out.push({ ...r, block: { ...r.block, folded: true } });
            shut.push(false);
        } else if (other >= 0) {
            if (headsItem(r)) {
                closeItem();
            }
            item.push(out.length);
            if (r.agent != null) {
                agents++;
                awake ||= !sleeps(r);
            }
            out.push(r);
            shut.push(false);
        } else {
            out.push(r);
            shut.push(hiding);
        }
    }
    closeOther();
    return { rows: out, shut };
}

/** Pure: for each folded block, the finished turns not read yet (`unread`, by agent id: unreadagentsstore's map) of the
 *  agents in its shut rows, so a folded divider still says a turn waits to be read. An agent drawn on two rows counts
 *  once; a block with none is left out. */
export function foldedUnread(
    rows: readonly { kind: string; block?: { key: string }; agent?: { id: string } }[],
    shut: readonly boolean[],
    unread: ReadonlyMap<string, number>
): Map<string, number> {
    const out = new Map<string, number>();
    const seen = new Set<string>();
    let block: string | undefined;
    rows.forEach((r, i) => {
        if (ENDS_BLOCK.has(r.kind)) {
            block = r.block?.key;
            return;
        }
        const id = r.agent?.id;
        if (block == null || !shut[i] || id == null || seen.has(id)) {
            return;
        }
        seen.add(id);
        const n = unread.get(id) ?? 0;
        if (n > 0) {
            out.set(block, (out.get(block) ?? 0) + n);
        }
    });
    return out;
}

/** Pure: foldMarks's rows without the shut ones: what the keys (j/k, the digits) step through. */
export function foldBlocks<R extends FoldRow>(rows: readonly R[], collapsed: readonly string[]): R[] {
    const { rows: marked, shut } = foldMarks(rows, collapsed);
    return marked.filter((_, i) => !shut[i]);
}

/** A dragged item as the drop gaps read it: its key, whether it is a pinned agent, its folder, and in By work the session
 *  id that files it (`session`: absent for an item with no transcript yet, a run with no lead, a board) and the block it
 *  is drawn under (`block`: absent for a pinned item and for one drawn in no block). */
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
 *  project the item's own folder) comes first. Under By work (`drop` is the gap against the blocks) an item drawn in no
 *  block lands only among the others that are in none, above the first divider; a pinned agent lands in the pinned
 *  block only; every other item lands inside a block's rows, and into a block other than its own only when it has a
 *  session to file: that is `into`, which the caller hands to `moveToBlock`. A board or a council is drawn in no block.
 *  Other modes pass no `drop`. */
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

/** The id the name box of a new block goes by in `renamingRowAtom`: the agent whose menu opened it, behind a prefix of its
 *  own, so it is apart from every tab id (a row's rename box goes by the bare id) and from `blockRenameId`. Opening another
 *  agent's box, or any rename box, replaces it, which closes it. */
export function newBlockId(agentId: string): string {
    return `newblock:${agentId}`;
}

/** What the "Move to block" submenu is built from, for one agent. */
export interface MoveMenu {
    /** The key that files the agent (`laterKey` of its transcript); null for an agent with no transcript yet, which
     *  cannot be filed. */
    sessionId: string | null;
    /** The blocks to list, in the order the rail draws them, Other last when anything falls into it. */
    choices: MoveChoice[];
    /** The block the agent is drawn in now (the `current` choice; Other when none is marked). */
    from: string;
    /** The block keys of `choices` in drawn order: what `moveToNewBlock` places the new block among. */
    shown: string[];
}

/** Pure: the "Move to block" menu of the agent `agentId` over the rail's `items` (`blockItems` of the drawn rows), or null
 *  when the agent heads no item: one nested under another agent, a worker, a sleeper in the asleep group. The item is the
 *  one whose first agent it is; the choices are `moveChoices` with the same cut options the rail draws with, so the list
 *  is what the dividers show, plus a hand-made block whose agents are all pinned. */
export function moveMenuOf(items: readonly BlockItem[], opts: CutOptions, agentId: string): MoveMenu | null {
    const item = items.find((it) => it.agentIds[0] === agentId);
    if (item == null) {
        return null;
    }
    const choices = moveChoices(items, opts, item.key);
    return {
        sessionId: item.sessionId ?? null,
        choices,
        from: choices.find((c) => c.current)?.key ?? OTHER_BLOCK,
        shown: choices.map((c) => c.key),
    };
}

/** Pure: the key a rename to `typed` files the label block under, or null when the text is empty or changes nothing. */
export function renamedBlockKey(from: string, typed: string): string | null {
    const text = typed.trim();
    const to = `${LABEL_PREFIX}${text}`;
    return text === "" || to === from ? null : to;
}
