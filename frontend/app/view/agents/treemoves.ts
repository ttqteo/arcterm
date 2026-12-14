// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Why an agent's row moved in the sidebar tree: a log line per row that changed place between two layouts, with what
// changed in the inputs that place it. A list item's place is the hand-set order (treeOrderAtom: a send puts the item
// first, a drag moves it, a new item takes its anchor's place); in By work its block's place among the blocks (a block
// with an agent asking you rises, a drag moves one) and which block it is in (a hand move, Auto sort, a block that forms
// or goes); inside an item the order is the tree's, anchored only as far as orderAtom reaches; and rows also nest
// (waits, quick runs) and join splits. A row that jumps has several possible causes; these lines name the one that
// acted. Pure; agenttree.tsx snapshots each layout and sends the lines to waveapp.log.

// the row fields the snapshot reads (ProjectTreeRow's, structurally)
export interface TreeRowLike {
    kind: string;
    project?: string;
    agent?: { id: string; name?: string };
    nested?: boolean;
    depth?: number;
    cells?: { id: string }[];
    blockDepth?: number; // how many blocks deep the row sits (By work's nested blocks; absent at the top level)
    block?: { key: string }; // a block divider's block (By work's, and the Boards dividers)
}

// what placed one agent, beside the rows: read from the tree's inputs
export interface TreeInputs {
    anchored: boolean; // has a slot in orderAtom
    rosterAt: number; // index in the roster (the session sidebar's visual order: pinned tabs, then by cwd folder)
    waitsOn?: string; // the agent it waits on (agentwaits.ts)
    pinned: boolean;
    item?: string; // the key of the list item it moves with (treeorder.ts agentItemKeys), absent for a run's worker
}

export interface TreeSpot {
    project: string;
    nested: boolean;
    depth: number;
    split: boolean; // a cell of its folder's split row
    block: string; // the key of the block it is drawn in, "" for none
    container: string; // what its item is placed among: its block, else its folder (`folder:<project>`), else "" (one list)
}

export interface TreeSnapshot {
    order: string[]; // agent ids in the order drawn
    spots: Map<string, TreeSpot>;
    names: Map<string, string>;
    inputs: Map<string, TreeInputs>;
    anchorSize: number;
    handOrder: readonly string[]; // the item keys in the hand-set order the list was drawn with (treeOrderAtom)
    blocks: string[]; // the block keys of the divider rows, top to bottom
}

const AGENT_KINDS = new Set(["parent", "lead", "worker", "stage", "check"]);
// rows that end every block's run: a folder, a service, a terminal (and a divider with no block, read where it comes)
const ENDS_BLOCKS = new Set(["group", "service", "terminal"]);

export function treeSnapshot(
    rows: readonly TreeRowLike[],
    inputs: Map<string, TreeInputs>,
    names: Map<string, string>,
    anchorSize: number,
    handOrder: readonly string[] = []
): TreeSnapshot {
    const order: string[] = [];
    const spots = new Map<string, TreeSpot>();
    const blocks: string[] = [];
    // the block dividers above the row, one per depth (a nested block's divider sits at its depth), and the folder row
    // above it (By project's)
    const chain: string[] = [];
    let folder: string | undefined;
    const put = (id: string, spot: TreeSpot) => {
        if (!spots.has(id)) {
            order.push(id);
            spots.set(id, spot);
        }
    };
    for (const r of rows) {
        const project = r.project ?? "";
        const d = r.blockDepth ?? 0;
        if (r.kind === "divider") {
            if (r.block == null) {
                chain.length = 0;
            } else {
                chain.length = Math.min(chain.length, d);
                chain.push(r.block.key);
                blocks.push(r.block.key);
            }
            continue;
        }
        if (r.kind === "group") {
            folder = project;
        }
        if (ENDS_BLOCKS.has(r.kind)) {
            chain.length = 0;
        } else {
            // a row closes the blocks deeper than its own: its block's child blocks came before it
            chain.length = Math.min(chain.length, d + 1);
        }
        const block = chain[chain.length - 1] ?? "";
        const container = block !== "" ? block : folder != null ? `folder:${folder}` : "";
        if (AGENT_KINDS.has(r.kind) && r.agent != null) {
            put(r.agent.id, {
                project,
                nested: r.nested === true,
                depth: r.depth ?? 0,
                split: false,
                block,
                container,
            });
        } else if (r.kind === "split") {
            for (const c of r.cells ?? []) {
                put(c.id, { project, nested: false, depth: 0, split: true, block, container });
            }
        }
    }
    return { order, spots, names, inputs, anchorSize, handOrder, blocks };
}

// the keys among `keys` that both `a` and `b` hold and that changed sides with another such key from `a` to `b`: what
// moved in that order. A key that jumped over others and the keys it jumped over all count, since which of them a row
// move is pinned on is the row LIS's pick; the cause is the same.
function shifted(keys: readonly string[], a: readonly string[], b: readonly string[]): Set<string> {
    const inA = new Set(a);
    const inB = new Set(b);
    const both = new Set(keys.filter((k) => inA.has(k) && inB.has(k)));
    const seqA = a.filter((k) => both.has(k));
    const atB = new Map(b.filter((k) => both.has(k)).map((k, i) => [k, i] as const));
    const out = new Set<string>();
    for (let i = 0; i < seqA.length; i++) {
        for (let j = i + 1; j < seqA.length; j++) {
            if (atB.get(seqA[i])! > atB.get(seqA[j])!) {
                out.add(seqA[i]);
                out.add(seqA[j]);
            }
        }
    }
    return out;
}

// indices (into seq) of one longest strictly increasing subsequence
function lisIndices(seq: number[]): Set<number> {
    const tails: number[] = []; // index into seq of the smallest tail of each length
    const prev: number[] = new Array(seq.length).fill(-1);
    for (let i = 0; i < seq.length; i++) {
        let lo = 0;
        let hi = tails.length;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (seq[tails[mid]] < seq[i]) {
                lo = mid + 1;
            } else {
                hi = mid;
            }
        }
        prev[i] = lo > 0 ? tails[lo - 1] : -1;
        tails[lo] = i;
    }
    const keep = new Set<number>();
    for (let i = tails.length > 0 ? tails[tails.length - 1] : -1; i >= 0; i = prev[i]) {
        keep.add(i);
    }
    return keep;
}

export interface TreeMove {
    id: string;
    name: string;
    from: { project: string; at: number };
    to: { project: string; at: number };
    reasons: string[];
}

function flagReasons(a: TreeSpot, b: TreeSpot, nameOf: (id?: string) => string, inA?: TreeInputs, inB?: TreeInputs) {
    const out: string[] = [];
    if (a.project !== b.project) {
        out.push(`folder ${a.project || "Home"} -> ${b.project || "Home"}`);
    }
    if (a.nested !== b.nested) {
        out.push(
            b.nested
                ? `nested: waits on ${nameOf(inB?.waitsOn)}`
                : `unnested: ${inB?.waitsOn ? `still waits on ${nameOf(inB.waitsOn)}, cannot nest` : "wait ended"}`
        );
    }
    if (a.depth !== b.depth) {
        out.push(`depth ${a.depth} -> ${b.depth} (quick-run or board nesting)`);
    }
    if (a.split !== b.split) {
        out.push(b.split ? "joined the folder's split" : "left the folder's split");
    }
    if (a.block !== b.block) {
        out.push(
            `block ${a.block || "none"} -> ${b.block || "none"} (a hand move, Auto sort, or a block that formed or went)`
        );
    }
    return out;
}

/** The rows that moved from `a` to `b`, each with why. Rows only in one layout (opened, closed, folded away) are not
 *  moves; among the rest, the fewest rows whose moving explains the new order are (the others kept their order). */
export function treeMoves(a: TreeSnapshot, b: TreeSnapshot): TreeMove[] {
    const inB = new Set(b.order);
    const common = a.order.filter((id) => inB.has(id));
    const inCommon = new Set(common);
    const bCommon = b.order.filter((id) => inCommon.has(id));
    const aAt = new Map(common.map((id, i) => [id, i] as const));
    const nameOf = (id?: string) => (id == null ? "?" : (b.names.get(id) ?? a.names.get(id) ?? id.slice(0, 8)));
    const flags = new Map(
        bCommon.map(
            (id) =>
                [
                    id,
                    flagReasons(a.spots.get(id)!, b.spots.get(id)!, nameOf, a.inputs.get(id), b.inputs.get(id)),
                ] as const
        )
    );
    // a row whose own place changed (nested, gathered, another folder or block) moved for that; the rest keep their order but
    // for the fewest rows, found among them alone so a swap is not pinned on the row that has a reason
    const plain = bCommon.filter((id) => flags.get(id)!.length === 0);
    const keptIdx = lisIndices(plain.map((id) => aAt.get(id)!));
    const kept = new Set(plain.filter((_, i) => keptIdx.has(i)));
    // the roster's own order of the common agents, before and after: a change there is a cause by itself
    const rosterOrder = (s: TreeSnapshot) =>
        [...common].sort((x, y) => (s.inputs.get(x)?.rosterAt ?? 0) - (s.inputs.get(y)?.rosterAt ?? 0));
    const rosterA = rosterOrder(a);
    const rosterB = rosterOrder(b);
    // the items whose place in the hand-set order changed against another item drawn in the same block, folder or list
    // (only those move its row), and the blocks whose place among the blocks changed: what places an item, and a block
    const itemOf = (s: TreeSnapshot, id: string) => s.inputs.get(id)?.item;
    const byContainer = new Map<string, Set<string>>();
    for (const id of bCommon) {
        const item = itemOf(b, id);
        if (item != null && itemOf(a, id) === item) {
            const c = b.spots.get(id)!.container;
            byContainer.set(c, (byContainer.get(c) ?? new Set()).add(item));
        }
    }
    const movedItems = new Set(
        [...byContainer.values()].flatMap((items) => [...shifted([...items], a.handOrder, b.handOrder)])
    );
    const movedBlocks = shifted(b.blocks, a.blocks, b.blocks);
    const moves: TreeMove[] = [];
    for (const id of bCommon) {
        const sa = a.spots.get(id)!;
        const sb = b.spots.get(id)!;
        const ia = a.inputs.get(id);
        const ib = b.inputs.get(id);
        const reasons = [...flags.get(id)!];
        if (kept.has(id)) {
            continue;
        }
        if (reasons.length === 0) {
            if (sb.block !== "" && movedBlocks.has(sb.block)) {
                reasons.push(
                    "its block moved among the blocks (an agent in it, or another block, began or stopped asking; a drag)"
                );
            }
            const item = itemOf(b, id);
            if (item != null && movedItems.has(item)) {
                reasons.push(
                    "its item moved in the hand-set order (you sent it a message, a drag, or a new item's anchor)"
                );
            }
        }
        // what is left moved inside its item, which the tree orders by orderAtom's anchors, then the roster
        if (reasons.length === 0) {
            if ((ia?.anchored ?? false) !== (ib?.anchored ?? false)) {
                reasons.push(ib?.anchored ? "got an anchor slot (Cockpit synced orderAtom)" : "lost its anchor slot");
            }
            if (rosterA.indexOf(id) !== rosterB.indexOf(id)) {
                reasons.push(
                    `roster order changed (#${rosterA.indexOf(id)} -> #${rosterB.indexOf(id)}: pinned tab or cwd folder)`
                );
            }
            if ((ia?.pinned ?? false) !== (ib?.pinned ?? false)) {
                reasons.push(ib?.pinned ? "pinned" : "unpinned");
            }
            if (a.anchorSize !== b.anchorSize) {
                reasons.push(`orderAtom ${a.anchorSize} -> ${b.anchorSize} ids`);
            }
            if (reasons.length === 0) {
                reasons.push("unexplained");
            }
        }
        moves.push({
            id,
            name: nameOf(id),
            from: { project: sa.project, at: a.order.indexOf(id) },
            to: { project: sb.project, at: b.order.indexOf(id) },
            reasons,
        });
    }
    return moves;
}

// at most this many lines per layout change; the rest are counted
export const TREE_MOVE_LOG_MAX = 8;

export function treeMoveLogLines(moves: TreeMove[], b: TreeSnapshot): string[] {
    const lines = moves.slice(0, TREE_MOVE_LOG_MAX).map((m) => {
        const where =
            m.from.project === m.to.project
                ? `${m.to.project || "Home"} #${m.from.at} -> #${m.to.at}`
                : `${m.from.project || "Home"} #${m.from.at} -> ${m.to.project || "Home"} #${m.to.at}`;
        const anchored = b.inputs.get(m.id)?.anchored ?? false;
        return `[tree-move] "${m.name}" (${m.id.slice(0, 8)}) ${where}; ${m.reasons.join("; ")}; anchored=${anchored} orderAtom=${b.anchorSize}/${b.order.length}`;
    });
    if (moves.length > TREE_MOVE_LOG_MAX) {
        lines.push(`[tree-move] ... and ${moves.length - TREE_MOVE_LOG_MAX} more rows moved in the same change`);
    }
    return lines;
}
