// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Why an agent's row moved in the sidebar tree: a log line per row that changed place between two layouts, with what
// changed in the inputs that place it. The tree's order is anchored only as far as orderAtom reaches, and rows also
// nest (waits, quick runs), gather into a folder's asleep group and join splits, so a row that jumps has several
// possible causes; these lines name the one that acted. Pure; agenttree.tsx snapshots each layout and sends the lines to
// waveapp.log.

// the row fields the snapshot reads (ProjectTreeRow's, structurally)
export interface TreeRowLike {
    kind: string;
    project?: string;
    agent?: { id: string; name?: string };
    nested?: boolean;
    depth?: number;
    asleep?: true;
    ids?: string[];
    open?: boolean;
    cells?: { id: string }[];
}

// what placed one agent, beside the rows: read from the tree's inputs
export interface TreeInputs {
    anchored: boolean; // has a slot in orderAtom
    rosterAt: number; // index in the roster (the session sidebar's visual order: pinned tabs, then by cwd folder)
    waitsOn?: string; // the agent it waits on (agentwaits.ts)
    pinned: boolean;
    focused: boolean;
    sleeping: boolean;
}

export interface TreeSpot {
    project: string;
    nested: boolean;
    depth: number;
    asleep: boolean; // gathered into its folder's asleep group (shown open or folded away)
    split: boolean; // a cell of its folder's split row
}

export interface TreeSnapshot {
    order: string[]; // agent ids in the order drawn; a folded asleep group's sleepers at its row
    spots: Map<string, TreeSpot>;
    names: Map<string, string>;
    inputs: Map<string, TreeInputs>;
    anchorSize: number;
}

const AGENT_KINDS = new Set(["parent", "lead", "worker", "stage", "check"]);

export function treeSnapshot(
    rows: readonly TreeRowLike[],
    inputs: Map<string, TreeInputs>,
    names: Map<string, string>,
    anchorSize: number
): TreeSnapshot {
    const order: string[] = [];
    const spots = new Map<string, TreeSpot>();
    const put = (id: string, spot: TreeSpot) => {
        if (!spots.has(id)) {
            order.push(id);
            spots.set(id, spot);
        }
    };
    for (const r of rows) {
        const project = r.project ?? "";
        if (AGENT_KINDS.has(r.kind) && r.agent != null) {
            put(r.agent.id, {
                project,
                nested: r.nested === true,
                depth: r.depth ?? 0,
                asleep: r.asleep === true,
                split: false,
            });
        } else if (r.kind === "split") {
            for (const c of r.cells ?? []) {
                put(c.id, { project, nested: false, depth: 0, asleep: false, split: true });
            }
        } else if (r.kind === "asleep" && !r.open) {
            for (const id of r.ids ?? []) {
                put(id, { project, nested: false, depth: 0, asleep: true, split: false });
            }
        }
    }
    return { order, spots, names, inputs, anchorSize };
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
    if (a.asleep !== b.asleep) {
        out.push(b.asleep ? "gathered into the asleep group" : "left the asleep group");
    }
    if (a.split !== b.split) {
        out.push(b.split ? "joined the folder's split" : "left the folder's split");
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
    // a row whose own place changed (nested, gathered, another folder) moved for that; the rest keep their order but
    // for the fewest rows, found among them alone so a swap is not pinned on the row that has a reason
    const plain = bCommon.filter((id) => flags.get(id)!.length === 0);
    const keptIdx = lisIndices(plain.map((id) => aAt.get(id)!));
    const kept = new Set(plain.filter((_, i) => keptIdx.has(i)));
    // the roster's own order of the common agents, before and after: a change there is a cause by itself
    const rosterOrder = (s: TreeSnapshot) =>
        [...common].sort((x, y) => (s.inputs.get(x)?.rosterAt ?? 0) - (s.inputs.get(y)?.rosterAt ?? 0));
    const rosterA = rosterOrder(a);
    const rosterB = rosterOrder(b);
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
            if ((ia?.focused ?? false) !== (ib?.focused ?? false) && (ib?.sleeping || ia?.sleeping)) {
                reasons.push(ib?.focused ? "focused while asleep: shown above its group" : "unfocused while asleep");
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
