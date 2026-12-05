// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Pure model for the folded Agent tree's peek: the 20px strip it folds to shows a dot per agent and terminal, and a
// small card opens beside it (a pause on the strip, or Alt held) listing them by project, name and state only, to pick
// one without unfolding the tree. Rows and digits follow the tree's own order (activeNavRows), so the card's numbers are
// the Alt+1..9 the tree shows. No React, no Wave runtime imports.

import { AGENT_DIGITS, projectLabel, treeNavIds, type ProjectTreeRow } from "./agentsidebarmodel";
import type { AgentVM } from "./agentsviewmodel";
import { rowDepth } from "./agenttreemodel";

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
    // the board it is a bubble of (nestBubbles moved its row under the board's): the card frames a board's bubbles
    // under the board's name and the strip joins their dots, as the tree nests them under the board's row
    board?: PeekBoard;
}

export interface PeekBoard {
    key: string; // <boardProject>/<boardId>
    name: string;
    boardProject: string;
    boardId: string;
    chatId: string; // the chat it reads, "" for none: opening the board opens it there
}

export interface PeekGroup {
    project: string;
    label: string;
    rows: PeekRow[];
    // a folded folder: no rows, but a header naming what it holds (its agents, terminals and services) and how many of
    // them wait on you, so folding a project never makes it vanish from the card
    folded?: { count: number; attn: number };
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

/** Pure: the card's groups, a group per project folder in the tree's order holding the rows it lists there. Rows before
 *  any folder row (the Flat list's, all of them) open a group with no project and no label. An id the
 *  roster no longer knows (a service's tab) is left out but keeps its place in the digit count, so a row's digit is
 *  always the Alt+N that reaches it. A folded project folder lists no rows (the tree's order skips it too) and takes no
 *  digit: it is kept as a `folded` header while it holds anything, and left out when empty. A run nested under the agent
 *  that started it and a brainstorm's check session are left out too, keeping their digits. A board lists no row of
 *  its own: its bubbles (the rows one level in under it, nestBubbles) carry it as `board`, so the card frames them
 *  under its name. `unread` is each agent's count of finished turns not read (unreadAgentsAtom). */
export function peekGroups(
    rows: readonly ProjectTreeRow[],
    byId: ReadonlyMap<string, AgentVM>,
    nameOf: (vm: AgentVM) => string,
    unread: ReadonlyMap<string, number> = new Map()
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
    const tabRow = (id: string, split?: PeekRow["split"], board?: PeekBoard) => {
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
            ...(board != null ? { board } : {}),
        });
    };
    // the board whose bubbles' rows follow, one level in, until a row at the top level ends them
    let board: PeekBoard | undefined;
    for (const r of rows) {
        const nested = (r.kind === "parent" && rowDepth(r) > 0) || r.kind === "check";
        if (!nested) {
            board = undefined;
        }
        if (r.kind === "group") {
            const count = r.agents + r.terminals + r.services;
            current = {
                project: r.project,
                label: projectLabel(r.project),
                rows: [],
                ...(!r.open && count > 0 ? { folded: { count, attn: r.attn } } : {}),
            };
            groups.push(current);
            continue;
        }
        if (current == null) {
            // a row before any folder: the Flat list has none (and a project filter shows one folder without its
            // row), so its rows are one group with no name, in the list's order
            current = { project: "", label: "", rows: [] };
            groups.push(current);
        }
        if (r.kind === "board") {
            board = {
                key: `${r.boardProject}/${r.boardId}`,
                name: r.name,
                boardProject: r.boardProject,
                boardId: r.boardId,
                chatId: r.chatId,
            };
            continue;
        }
        if (r.kind !== "split") {
            // under a board, a row one level in is one of its bubbles, listed in the board's frame. Any other run nested
            // under an agent (its row `depth` in) and a brainstorm's check or judge session are that agent's helpers:
            // the card lists none, but each keeps its Alt digit
            const bubble = board != null && r.kind === "parent" && rowDepth(r) === 1;
            const helper = !bubble && (r.kind === "check" || (r.kind === "parent" && r.depth != null));
            treeNavIds([r]).forEach((id) => (helper ? skipRow(id) : tabRow(id, undefined, bubble ? board : undefined)));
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
}

// the strip's dots, grouped: one dot alone, or a split's dots together, which the strip draws joined
export interface PeekStripItem {
    key: string;
    split?: { key: string; shown: boolean };
    board?: string; // the board's key, for a board's bubbles run together
    gapBefore: boolean;
    dots: PeekStripDot[];
}

/** Pure: the strip's dots, one per row in order, a gap where a new project starts, each alone except a split's or a
 *  board's bubbles', which run together into one item (both are consecutive in their group, peekGroups). */
export function peekStripItems(groups: readonly PeekGroup[]): PeekStripItem[] {
    const out: PeekStripItem[] = [];
    groups.forEach((g) =>
        g.rows.forEach((r, ri) => {
            // a folded group before this one drew no dots, so the gap is only between dots
            const dot = { id: r.id, dot: r.dot, gapBefore: out.length > 0 && ri === 0 };
            const last = out[out.length - 1];
            if (r.split != null && ri > 0 && last?.split?.key === r.split.key) {
                last.dots.push(dot);
                return;
            }
            if (r.board != null && ri > 0 && last?.board === r.board.key) {
                last.dots.push(dot);
                return;
            }
            out.push({
                key:
                    r.split != null
                        ? `split:${g.project}:${r.split.key}`
                        : r.board != null
                          ? `board:${g.project}:${r.board.key}`
                          : r.id,
                ...(r.split != null ? { split: r.split } : {}),
                ...(r.board != null ? { board: r.board.key } : {}),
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
