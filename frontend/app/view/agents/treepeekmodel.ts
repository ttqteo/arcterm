// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Pure model for the folded Agent tree's peek: the 20px strip it folds to shows a dot per agent and terminal (a mark per
// board the tree lists), and a
// small card opens beside it (a pause on the strip, or Alt held) listing them by project, name and state only, to pick
// one without unfolding the tree. Rows and digits follow the tree's own order (activeNavRows), so the card's numbers are
// the Alt+1..9 the tree shows. No React, no Wave runtime imports.

import { AGENT_DIGITS, projectLabel, treeNavIds, type ProjectTreeRow } from "./agentsidebarmodel";
import type { AgentVM } from "./agentsviewmodel";

// a pause on the strip before the card opens, so a pointer crossing from the rail to the terminal never opens it
export const PEEK_OPEN_DELAY_MS = 180;
// the time the pointer has to cross from the strip to the card (or back) before it closes
export const PEEK_CLOSE_GRACE_MS = 150;

// unread: it finished turns you have not read (unreadAgentsAtom), drawn in the accent the tree's unread count wears
export type PeekDot = "asking" | "unread" | "working" | "idle";

export interface PeekRow {
    id: string;
    name: string;
    dot: PeekDot;
    terminal: boolean;
    unread?: number; // its finished turns not read yet, when there are any
    digit?: number; // its Alt digit, for the first AGENT_DIGITS of the tree's order
    // the split it is a cell of (the split's project), with whether that split is the one on screen: the card frames a
    // split's rows together and the strip joins its dots, as the tree draws a split as one row
    split?: { key: string; shown: boolean };
    // a board the tree lists (its row shows only the name): the card names it and a click opens it on the stage, the
    // strip draws its mark. It takes no digit, as the tree's board row is no nav id.
    board?: PeekBoard;
}

export interface PeekBoard {
    key: string; // its boardKey, what stageShownAtom answers while it is the board in front
    project: string;
    boardId: string;
    chatId: string; // the chat it reads, "" for none
}

export interface PeekGroup {
    project: string;
    label: string;
    rows: PeekRow[];
    // a folded folder: no rows, but a header naming what it holds (its agents, terminals and services) and how many of
    // them wait on you, so folding a project never makes it vanish from the card. A folded block of By work keeps the
    // rows foldBlocks keeps (the open agent, one asking you) under its header.
    folded?: { count: number; attn: number };
    // the block of the list this group is (By work's blocks, the Boards block): its key, which its fold is kept under
    // (collapsedBlocksAtom); TERMINALS_GROUP for the terminals that close the list
    block?: string;
    // how many blocks deep the block sits (By work's nested blocks), absent at the top level
    depth?: number;
}

// the group of the terminals and services that close a list with no folders (By work, No grouping)
export const TERMINALS_GROUP = "*terminals";

/** Pure: whether a group's header folds and unfolds it, as its row in the tree does: a project's folder and a block, not
 *  the terminals that close a list (a plain divider in the tree) nor a group with no header. */
export function peekFolds(g: Pick<PeekGroup, "label" | "block">): boolean {
    return g.label !== "" && g.block !== TERMINALS_GROUP;
}

function dotOf(vm: AgentVM, unread: number): PeekDot {
    if (vm.kind === "terminal") {
        return vm.running ? "working" : "idle";
    }
    // a sleeping agent that kept its question (sleeping.asking) still waits on you; one asleep without the mark has no
    // process to ask with, so it reads like any sleeper
    if (vm.state === "asking" && (!vm.sleeping || vm.sleeping.asking)) {
        return "asking";
    }
    if (unread > 0) {
        return "unread";
    }
    if (vm.sleeping) {
        return "idle";
    }
    return vm.state;
}

/** Pure: the card's groups, a group per project folder in the tree's order holding the rows it lists there, or per block
 *  in By work (the Boards block too, and the terminals after the blocks), named as the block. Rows before any folder
 *  or block (the pinned agents, or all of No grouping's agents) open a group with no project and no label. An id the
 *  roster no longer knows (a service's tab) is left out but keeps its place in the digit count, so a row's digit is
 *  always the Alt+N that reaches it. A folded project folder lists no rows (the tree's order skips it too) and takes no
 *  digit: it is kept as a `folded` header while it holds anything, and left out when empty. A run nested under the agent
 *  that started it and a brainstorm's check session are left out too, keeping their digits. A board lists a row of
 *  its own where the tree has it (its name, no digit), and its bubbles are listed like any other agent. `unread` is each agent's count of finished turns not read
 *  (unreadAgentsAtom). `labels` names a folder's group by the project's display name, as the tree's folder row does. */
export function peekGroups(
    rows: readonly ProjectTreeRow[],
    byId: ReadonlyMap<string, AgentVM>,
    nameOf: (vm: AgentVM) => string,
    unread: ReadonlyMap<string, number> = new Map(),
    labels?: ReadonlyMap<string, string>
): PeekGroup[] {
    const groups: PeekGroup[] = [];
    const seen = new Set<string>();
    let current: PeekGroup | undefined;
    let index = 0;
    // a row the tree numbers that the card does not list: its id is counted, so the digits after it stay the tree's
    const skipRow = (id: string) => {
        if (!seen.has(id)) {
            seen.add(id);
            index += 1;
        }
    };
    const tabRow = (id: string, split?: PeekRow["split"]) => {
        if (seen.has(id)) {
            return;
        }
        seen.add(id);
        index += 1;
        const vm = byId.get(id);
        if (vm == null || current == null) {
            return;
        }
        const unreadCount = unread.get(id) ?? 0;
        current.rows.push({
            id,
            name: nameOf(vm),
            dot: dotOf(vm, unreadCount),
            terminal: vm.kind === "terminal",
            ...(unreadCount > 0 ? { unread: unreadCount } : {}),
            digit: index <= AGENT_DIGITS ? index : undefined,
            ...(split != null ? { split } : {}),
        });
    };
    for (const r of rows) {
        // By work and No grouping cut their list with dividers, not folders: a block's divider opens a group named as
        // the block, and the plain divider before the terminals one of its own, so the card reads as the tree does. In
        // a folder (By project) a divider only splits the folder's rows, so they stay in its group.
        if (r.kind === "divider" && current?.block == null && current?.project) {
            continue;
        }
        if (r.kind === "divider" && r.block?.source !== "machine") {
            const b = r.block;
            const count = b?.count ?? 0;
            current = {
                project: "",
                label: b?.label ?? "Terminals",
                rows: [],
                block: b?.key ?? TERMINALS_GROUP,
                ...(r.blockDepth ? { depth: r.blockDepth } : {}),
                ...(b?.folded && count > 0 ? { folded: { count, attn: 0 } } : {}),
            };
            groups.push(current);
            continue;
        }
        if (r.kind === "group") {
            const count = r.agents + r.terminals + r.services;
            current = {
                project: r.project,
                label: projectLabel(r.project, labels),
                rows: [],
                ...(!r.open && count > 0 ? { folded: { count, attn: r.attn } } : {}),
            };
            groups.push(current);
            continue;
        }
        if (current == null) {
            // a row before any folder: the No grouping list has none (and a project filter shows one folder without its
            // row), so its rows are one group with no name, in the list's order
            current = { project: "", label: "", rows: [] };
            groups.push(current);
        }
        if (r.kind === "board") {
            const key = `${r.boardProject}/${r.boardId}`;
            const id = `board:${key}`;
            if (!seen.has(id)) {
                seen.add(id);
                current.rows.push({
                    id,
                    name: r.name,
                    dot: "idle",
                    terminal: false,
                    board: { key, project: r.boardProject, boardId: r.boardId, chatId: r.chatId },
                });
            }
            continue;
        }
        if (r.kind !== "split") {
            // a run nested under an agent (its row `depth` in) and a brainstorm's check or judge session are that
            // agent's helpers: the card lists none, but each keeps its Alt digit
            const helper = r.kind === "check" || (r.kind === "parent" && r.depth != null);
            treeNavIds([r]).forEach((id) => (helper ? skipRow(id) : tabRow(id)));
            continue;
        }
        // a split's cells in its grid's order
        const split = { key: r.project, shown: r.shown };
        for (const c of r.cells) {
            tabRow(c.id, split);
        }
    }
    // a split left with one row (its other cells unknown to the roster) is no split to frame
    for (const g of groups) {
        const count = new Map<string, number>();
        g.rows.forEach((row) => row.split != null && count.set(row.split.key, (count.get(row.split.key) ?? 0) + 1));
        g.rows = g.rows.flatMap((row) => {
            if (row.split == null || (count.get(row.split.key) ?? 0) > 1) {
                return [row];
            }
            const { split: _split, ...alone } = row;
            return [alone];
        });
    }
    return groups.filter((g) => g.rows.length > 0 || g.folded != null);
}

export interface PeekStripDot {
    id: string;
    dot: PeekDot;
    gapBefore: boolean;
    board?: string; // a board's mark in place of a dot: its boardKey
}

// the strip's dots, grouped: one dot alone, or a split's dots together, which the strip draws joined
export interface PeekStripItem {
    key: string;
    split?: { key: string; shown: boolean };
    gapBefore: boolean;
    dots: PeekStripDot[];
}

/** Pure: the strip's dots, one per row in order, a gap where a new project starts, each alone except a split's, which
 *  run together into one item (they are consecutive in their group, peekGroups). */
export function peekStripItems(groups: readonly PeekGroup[]): PeekStripItem[] {
    const out: PeekStripItem[] = [];
    groups.forEach((g) =>
        g.rows.forEach((r, ri) => {
            // a folded group before this one drew no dots, so the gap is only between dots
            const dot = {
                id: r.id,
                dot: r.dot,
                gapBefore: out.length > 0 && ri === 0,
                ...(r.board != null ? { board: r.board.key } : {}),
            };
            const last = out[out.length - 1];
            if (r.split != null && ri > 0 && last?.split?.key === r.split.key) {
                last.dots.push(dot);
                return;
            }
            out.push({
                key: r.split != null ? `split:${g.project}:${r.split.key}` : r.id,
                ...(r.split != null ? { split: r.split } : {}),
                gapBefore: dot.gapBefore,
                dots: [dot],
            });
        })
    );
    return out;
}

/** Pure: whether the card shows. Only on a folded tree; Alt held shows it at once (the digits are what it is for),
 *  a pointer only after its pause (hoverOpen, set by the timer). */
export function peekShown(input: { folded: boolean; hoverOpen: boolean; altHeld: boolean }): boolean {
    return input.folded && (input.hoverOpen || input.altHeld);
}
