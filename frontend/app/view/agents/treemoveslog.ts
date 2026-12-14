// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The sidebar tree's move log: each layout of the tree is snapshotted, and a row that changed place since the last one
// writes a `[tree-move]` line to waveapp.log with why (treemoves.ts). A diagnostic, to find what makes rows jump.

import { getApi } from "@/app/store/global";
import { useEffect, useRef } from "react";
import type { AgentVM } from "./agentsviewmodel";
import {
    treeMoveLogLines,
    treeMoves,
    treeSnapshot,
    type TreeInputs,
    type TreeRowLike,
    type TreeSnapshot,
} from "./treemoves";

export function useTreeMoveLog(
    rows: readonly TreeRowLike[],
    agents: AgentVM[],
    order: string[],
    waits: ReadonlyMap<string, string>,
    pinned: ReadonlySet<string> | readonly string[],
    // the hand-set order the rows were drawn with (treeOrderAtom), and the item each agent moves with (agentItemKeys)
    handOrder: readonly string[],
    items: ReadonlyMap<string, string>
): void {
    const prev = useRef<TreeSnapshot | null>(null);
    const anchored = new Set(order);
    const pins = new Set(pinned);
    const inputs = new Map<string, TreeInputs>();
    const names = new Map<string, string>();
    agents.forEach((a, i) => {
        names.set(a.id, a.name);
        inputs.set(a.id, {
            anchored: anchored.has(a.id),
            rosterAt: i,
            waitsOn: waits.get(a.id),
            pinned: pins.has(a.id),
            item: items.get(a.id),
        });
    });
    const snap = treeSnapshot(rows, inputs, names, order.length, handOrder);
    // the layout as far as a move reads it: the order and each row's place
    const key = snap.order
        .map((id) => {
            const s = snap.spots.get(id)!;
            return `${id}:${s.project}:${s.nested ? 1 : 0}:${s.depth}:${s.split ? 1 : 0}:${s.block}`;
        })
        .join(",");
    const snapRef = useRef(snap);
    snapRef.current = snap;
    useEffect(() => {
        const next = snapRef.current;
        if (prev.current != null) {
            for (const line of treeMoveLogLines(treeMoves(prev.current, next), next)) {
                getApi().sendLog(line);
            }
        }
        prev.current = next;
    }, [key]);
}
