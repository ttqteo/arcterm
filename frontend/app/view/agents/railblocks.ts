// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// What the rail needs to draw and drive By work's blocks, as pure functions: the sets the list is fed (the effort
// titles, the agents kept out of the asleep row), what a grouping turn is asked, where a dragged item or divider may
// land, and what a divider's menu offers. No React and no jotai: agenttree.tsx draws it, activenav.ts reads the same
// inputs, and agentgroupstore.ts does the writes.

import {
    BOARDS_BLOCK,
    isBoardsBlock,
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
import { waitsOnYou } from "./askingjump";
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

// How deep a row's block sits: flatlist.ts blockRows sets `blockDepth` on a nested block's divider and on every row of that
// block's own items, and leaves it off at the top level, so absent is 0 (No grouping and By project rows never carry it).
type Depth = { blockDepth?: number };

function depthOf(r: Depth): number {
    return r.blockDepth ?? 0;
}

// the rows that close a block's run of rows: the next divider, the services and terminals of the list's tail, and in By
// project the next folder (a folder's Boards divider is the only block there). Of a nested list a divider closes only the
// run of a block at its own depth or deeper (endsRun)
const ENDS_BLOCK = new Set(["divider", "service", "terminal", "group"]);

// whether `r` ends the run of the block whose divider sits at `depth`: a divider at that depth or above (one with no block
// ends every run), a row of a shallower block (the parent's own agents, drawn after its child blocks), a folder, a service
// or a terminal. What follows a block's divider while none of that holds is its run: its child blocks and its own items.
function endsRun(r: Depth & { kind: string; block?: unknown }, depth: number): boolean {
    if (r.kind === "divider") {
        return r.block == null || depthOf(r) <= depth;
    }
    return ENDS_BLOCK.has(r.kind) || depthOf(r) < depth;
}

/** Pure: the agents drawn under a block the person made by hand (a divider whose block's source is "hand"), up to the next
 *  divider or folder. Their rows carry no moved mark: the divider's hand already says each of them was put there by hand,
 *  and a mark on every row would only repeat it. An agent's row is judged by its own block, the one whose divider sits at
 *  its depth (a parent's own agents, drawn after its child blocks, by the parent's mark, not the last child's). */
export function handBlockAgents(
    rows: readonly { kind: string; blockDepth?: number; block?: { source: string }; agent?: { id: string } }[]
): Set<string> {
    const out = new Set<string>();
    // the divider above, one per depth: whether its block was made by hand
    const hand: boolean[] = [];
    for (const r of rows) {
        const d = depthOf(r);
        if (r.kind === "divider" && r.block != null) {
            hand.length = Math.min(hand.length, d);
            hand[d] = r.block.source === "hand";
        } else if (ENDS_BLOCK.has(r.kind)) {
            hand.length = 0;
        } else {
            // a row at a depth closes the blocks deeper than it: its own block's child blocks came before it
            hand.length = Math.min(hand.length, d + 1);
            if (hand[d] === true && r.agent != null) {
                out.add(r.agent.id);
            }
        }
    }
    return out;
}

/** The rows the helpers below read: a block divider carries its block (and how deep it sits), anything else none. */
type DividerRow = { kind: string; blockDepth?: number; block?: { key: string; label: string } };

// a work block's divider: one the person merges into, which a Boards divider (agentblocks.ts BOARDS_BLOCK) and Other are
// not
function isWorkBlock(key: string): boolean {
    return key !== OTHER_BLOCK && !isBoardsBlock(key);
}

/** Pure: whether a block's divider drags to reorder the blocks: a work block, Other, and By work's Boards block. A
 *  folder's Boards divider in By project closes its folder and stays put. */
export function isOrderedBlock(key: string): boolean {
    return key === BOARDS_BLOCK || !isBoardsBlock(key);
}

/** Pure: the keys of the blocks that take a place in the order (isOrderedBlock), as the divider rows draw them, top to
 *  bottom: what `moveBlock` seeds its order from. */
export function shownBlockKeys(rows: readonly DividerRow[]): string[] {
    return rows.flatMap((r) =>
        r.kind === "divider" && r.block != null && isOrderedBlock(r.block.key) ? [r.block.key] : []
    );
}

// the kinds of row that head an item besides an agent's own top-level row; mirrors treeorder.ts treeItemKey, which needs
// a whole row to name the item and so is not called here. A lead or a run heads one only at the top level: nested under
// a conductor's row (`depth` above 0) it belongs to the conductor's item (headsItem)
const ITEM_HEADS = new Set(["lead", "run", "board", "split", "council", "queuedentry", "startingrun", "parked"]);

/** What foldMarks reads of a row: its kind, the block a divider opens, how deep its block sits (`blockDepth`: absent at the
 *  top level), of an agent's row how deep it sits under another agent, its id and state, and whether it sleeps
 *  (`sleeping`, AgentVM's; one asleep while it waits on you, `asking`, still counts as awake), of a run's head row (a lead,
 *  or a run with no lead in the roster) the run's status, and of a board's row the board (`boardProject`, `boardId`). */
export type FoldRow = {
    kind: string;
    block?: { key: string };
    blockDepth?: number;
    depth?: number;
    nested?: boolean;
    agent?: { id?: string; state?: string; question?: boolean; sleeping?: { asking?: boolean } };
    run?: { status?: string };
    boardProject?: string;
    boardId?: string;
};

// the head row of a paused run's item: the pause ended its processes, so its agents work on nothing whatever state they
// last reported, and none of them sleeps either. Only a row that heads its item (headsItem) counts: foldMarks and
// foldedFolderRows ask it of every row of an item, and a paused run nested under a conductor's row is a row of the
// conductor's item, so without this one paused nested run would make the conductor's whole item a paused run, and a fold
// would hide a working or unread conductor, and Other would count the item as a paused run. A conductor's item is judged
// as any agent's, whatever its runs' status: the agents of a paused nested run count by the state they last reported, so
// one that still reads working keeps the item drawn (a fold shows too much there, never too little)
function headsPausedRun(r: FoldRow): boolean {
    return (r.kind === "lead" || r.kind === "run") && r.run?.status === "paused" && headsItem(r);
}

/** Pure: the boards a folded Boards divider keeps drawn, by `<project>/<boardId>` key: the one on the stage
 *  (stageShownAtom) and those with a drawing you have not seen (boardUnreadAtom's keys). */
export function boardsKept(stage: string | null | undefined, unread: Readonly<Record<string, unknown>>): Set<string> {
    return new Set([...(stage != null ? [stage] : []), ...Object.keys(unread)]);
}

/** Pure: the agents a fold keeps drawn by id, besides those asking you and those working: the one open (`focusId`),
 *  those with a finished turn you have not read (unreadAgentsAtom's keys), and the idle ones whose row reads working
 *  from a background command (`busy`, bgactivity.ts busyInBackground). */
export function agentsKept(
    focusId: string | null | undefined,
    unread: ReadonlyMap<string, number>,
    busy: Iterable<string> = []
): Set<string> {
    return new Set([...(focusId != null ? [focusId] : []), ...unread.keys(), ...busy]);
}

// whether a row heads an item, the answer treeorder.ts treeItemKey gives: an agent's row at the top level, a lead or a
// run at the top level (not one nested under a conductor), and the kinds of ITEM_HEADS
function headsItem(r: FoldRow): boolean {
    // agenttreemodel.ts rowDepth, written out so this file stays clear of that module's imports
    const topLevel = (r.depth ?? (r.nested ? 1 : 0)) === 0;
    return r.kind === "parent" || r.kind === "lead" || r.kind === "run" ? topLevel : ITEM_HEADS.has(r.kind);
}

function sleeps(r: FoldRow): boolean {
    return r.agent?.sleeping != null && r.agent.sleeping.asking !== true;
}

// an agent a fold never hides: one waiting on you (askingjump.ts waitsOnYou: asking, put to sleep on its question, or idle
// on a question its last message wrote), one working, and one of `kept` (agentsKept: the one open, the unread ones, the
// idle ones a background command keeps at work)
function keepsOpen(r: FoldRow, kept: ReadonlySet<string> | undefined): boolean {
    const a = r.agent;
    return (
        a != null &&
        (waitsOnYou(a) ||
            (a.state === "working" && a.sleeping == null) ||
            (kept != null && a.id != null && kept.has(a.id)))
    );
}

// an agent of a paused run a fold never hides: one waiting on you, and the one open (`open`). Its working state is
// stale, and a turn it left unread does not keep it either (Other's folded divider counts the paused runs it shut).
function keepsPausedOpen(r: FoldRow, open: string | null | undefined): boolean {
    const a = r.agent;
    return a != null && (waitsOnYou(a) || (open != null && a.id === open));
}

// a board a fold never hides: one of `boards` (boardsKept)
function keepsBoard(r: FoldRow, boards: ReadonlySet<string> | undefined): boolean {
    return r.kind === "board" && boards != null && boards.has(`${r.boardProject}/${r.boardId}`);
}

/** Pure: the rows with the blocks in `collapsed` folded, as the tree draws them: every row is kept, a folded block's
 *  divider is marked `folded`, and `shut[i]` is true for each row in its run, up to the next divider at its own level or
 *  above, folder or the tail: the rows the tree closes (foldmotion.ts shutVariants). The blocks are By work's, and the
 *  Boards dividers of every mode. A fold shuts its whole run, the child blocks' dividers and rows too, and a fold inside a
 *  folded run changes nothing more; a fold of a child block alone ends at its parent's own items. It shuts whole items, and
 *  never one holding an agent asking you or working, or one of `keptAgents` (agentsKept: the one open, the unread ones),
 *  nor a board of `boards` (boardsKept: the one on the stage, the unread ones): those stay drawn under the folded
 *  divider, flattened to its level, with no child divider drawn for them. Other folds only its sleepers besides: an item
 *  there is shut when it holds agents and every one of them is asleep, and its divider counts what it shut (`asleep`). A
 *  block not drawn is ignored.
 *
 *  A paused run (its head row's run reads paused) folds as a sleeper does, in Other too, whatever state its agents last
 *  reported and whether its lead is in the roster or not: only an agent of it waiting on you, or the one open (`open`, the
 *  focus id agentsKept took), keeps it drawn. Other's divider counts the paused runs it shut apart (`paused`, left out at
 *  none).
 *
 *  `levels[i]` is the depth row `i` is drawn at: its own `blockDepth` (absent: 0), and for a row kept under a fold, the
 *  folded divider's. The rows themselves keep their `blockDepth`, so a kept agent's drag still knows its real block. */
export function foldMarks<R extends FoldRow>(
    rows: readonly R[],
    collapsed: readonly string[],
    keptAgents?: ReadonlySet<string>,
    boards?: ReadonlySet<string>,
    open?: string | null
): { rows: R[]; shut: boolean[]; levels: number[] } {
    const out: R[] = [];
    const shut: boolean[] = [];
    const levels: number[] = [];
    // the folded block being read: the index of its divider in `out` (-1 for none), its depth and whether it is Other,
    // which counts the sleepers it shut
    let fold = -1;
    let foldDepth = 0;
    let other = false;
    let asleep = 0;
    let pausedRuns = 0;
    // the item being read: its rows, how many agents it holds, whether one is awake, whether one keeps it open (`kept`
    // for any item; `pausedKept`, the narrower rule, for a paused run's), and whether it is a paused run
    let item: number[] = [];
    let agents = 0;
    let awake = false;
    let kept = false;
    let pausedKept = false;
    let paused = false;
    const closeItem = () => {
        if (item.length > 0) {
            const close = paused ? !pausedKept : !kept && (!other || (agents > 0 && !awake));
            if (close) {
                for (const i of item) {
                    shut[i] = true;
                }
                if (paused) {
                    pausedRuns++;
                } else {
                    asleep++;
                }
            } else {
                // an item the fold keeps is drawn right under the folded divider, at its level
                for (const i of item) {
                    levels[i] = foldDepth;
                }
            }
        }
        item = [];
        agents = 0;
        awake = false;
        kept = false;
        pausedKept = false;
        paused = false;
    };
    const closeFold = () => {
        closeItem();
        if (fold >= 0 && other) {
            const div = out[fold];
            out[fold] = { ...div, block: { ...div.block, asleep, ...(pausedRuns > 0 ? { paused: pausedRuns } : {}) } };
        }
        fold = -1;
        foldDepth = 0;
        other = false;
        asleep = 0;
        pausedRuns = 0;
    };
    for (const r of rows) {
        const depth = depthOf(r);
        if (fold >= 0 && endsRun(r, foldDepth)) {
            closeFold();
        }
        if (r.kind === "divider" && fold >= 0) {
            // a child block's divider inside the folded run: shut with it, whatever its own fold says, and never kept on
            // its own. It parts the items, and what its block keeps is drawn under the folded divider, not under it.
            closeItem();
            out.push(r);
            shut.push(true);
            levels.push(depth);
            continue;
        }
        if (r.kind === "divider" && r.block != null && collapsed.includes(r.block.key)) {
            fold = out.length;
            foldDepth = depth;
            other = r.block.key === OTHER_BLOCK;
            out.push({ ...r, block: { ...r.block, folded: true } });
            shut.push(false);
            levels.push(depth);
            continue;
        }
        if (fold >= 0) {
            if (headsItem(r)) {
                closeItem();
            }
            item.push(out.length);
            kept ||= keepsBoard(r, boards);
            paused ||= headsPausedRun(r);
            if (r.agent != null) {
                agents++;
                awake ||= !sleeps(r);
                kept ||= keepsOpen(r, keptAgents);
                pausedKept ||= keepsPausedOpen(r, open);
            }
        }
        out.push(r);
        shut.push(false);
        levels.push(depth);
    }
    closeFold();
    return { rows: out, shut, levels };
}

/** Pure: foldMarks's rows without the shut ones: what the keys (j/k, the digits) step through. */
export function foldBlocks<R extends FoldRow>(
    rows: readonly R[],
    collapsed: readonly string[],
    keptAgents?: ReadonlySet<string>,
    boards?: ReadonlySet<string>,
    open?: string | null
): R[] {
    const { rows: marked, shut } = foldMarks(rows, collapsed, keptAgents, boards, open);
    return marked.filter((_, i) => !shut[i]);
}

// the rows that end a folder's items: what comes after them is its terminals and apps, which a fold always hides
const ENDS_FOLDER_ITEMS = new Set(["group", "divider", "service", "terminal"]);

/** Pure: what a folded By project folder keeps drawn under its row, out of its `rows` (projectTree's body of it): the
 *  whole items a By work fold keeps (foldMarks: one holding an agent asking you or working, or one of `keptAgents`, the
 *  one open and the unread ones; of a paused run only an agent of it waiting on you, or the one open, `open`), and the
 *  pinned agents' items (`pinnedAgents`, by the head row's agent id). Every other row goes: the items not kept, the
 *  divider, the terminals and the apps. */
export function foldedFolderRows<R extends FoldRow>(
    rows: readonly R[],
    keptAgents: ReadonlySet<string> | undefined,
    pinnedAgents: ReadonlySet<string> | undefined,
    open?: string | null
): R[] {
    const out: R[] = [];
    let item: R[] = [];
    let kept = false;
    let pausedKept = false;
    let paused = false;
    const closeItem = () => {
        if (item.length > 0 && (paused ? pausedKept : kept)) {
            out.push(...item);
        }
        item = [];
        kept = false;
        pausedKept = false;
        paused = false;
    };
    for (const r of rows) {
        if (ENDS_FOLDER_ITEMS.has(r.kind)) {
            break;
        }
        if (headsItem(r) || item.length === 0) {
            closeItem();
            // a pinned agent is kept whatever it does, its run's pause too
            const pinned = r.kind === "parent" && r.agent?.id != null && pinnedAgents?.has(r.agent.id) === true;
            kept = pinned;
            pausedKept = pinned;
        }
        item.push(r);
        paused ||= headsPausedRun(r);
        if (r.agent != null) {
            kept ||= keepsOpen(r, keptAgents);
            pausedKept ||= keepsPausedOpen(r, open);
        }
    }
    closeItem();
    return out;
}

/** A dragged item as the drop gaps read it: its key, whether it is a pinned agent, its folder, in By work the session id
 *  that files it (`session`: absent for an item with no transcript yet, a run with no lead, a board), and the block it is
 *  drawn under (`block`: absent for a pinned item and for one drawn in no block; a board's is its Boards divider's, in
 *  every mode). */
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
 *  project the item's own folder) comes first. `drop` is the gap against the blocks: a board lands only among the boards
 *  of its Boards divider, and nothing else lands there, in every mode. Under By work besides, an item drawn in no block
 *  lands only among the others that are in none, above the first divider; a pinned agent lands in the pinned block only;
 *  every other item lands inside a block's rows, and into a block other than its own only when it has a session to
 *  file: that is `into`, which the caller hands to `moveToBlock`. A council is drawn in no block. */
export function itemDropPlan(drag: DraggedItem, gap: DropGap, mode: TreeMode, drop?: BlockDrop): ItemDropPlan {
    if (!canDrop(drag, gap, mode)) {
        return { ok: false };
    }
    if (drop != null && isBoardsBlock(drop.inside) !== isBoardsBlock(drag.block)) {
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

/** Pure: the blocks a block can be merged into: every other work block the rows draw, Other and Boards left out
 *  (folding a block into the catch-all is not a merge, and Boards holds no agent). In drawn order. */
export function mergeTargets(rows: readonly DividerRow[], from: string): { key: string; label: string }[] {
    return rows.flatMap((r) =>
        r.kind === "divider" && r.block != null && r.block.key !== from && isWorkBlock(r.block.key)
            ? [{ key: r.block.key, label: r.block.label }]
            : []
    );
}

/** Pure: the blocks a block can be moved into (spec D9): every work block the rows draw, shut ones included, but `from` and
 *  the blocks in its run (its child blocks, at any depth: a block never lands inside itself), Other and Boards left out.
 *  The block it sits in now is listed, as the board shows. In drawn order. A `from` the rows do not draw excludes only
 *  itself, which is not there. */
export function moveIntoTargets(rows: readonly DividerRow[], from: string): { key: string; label: string }[] {
    const out: { key: string; label: string }[] = [];
    // the depth of `from`'s divider while the rows being read are its run, -1 outside it
    let inside = -1;
    for (const r of rows) {
        if (inside >= 0) {
            if (!endsRun(r, inside)) {
                continue;
            }
            inside = -1;
        }
        if (r.kind !== "divider" || r.block == null || !isWorkBlock(r.block.key)) {
            continue;
        }
        if (r.block.key === from) {
            inside = depthOf(r);
        } else {
            out.push({ key: r.block.key, label: r.block.label });
        }
    }
    return out;
}

// the block whose divider the divider of `key` sits right under (its parent, one step shallower), null at the top level or
// when the rows do not draw `key`
function drawnParent(rows: readonly DividerRow[], key: string): string | null {
    const index = rows.findIndex((r) => r.kind === "divider" && r.block?.key === key);
    if (index < 0) {
        return null;
    }
    const depth = depthOf(rows[index]);
    for (let j = index - 1; j >= 0 && depth > 0; j--) {
        const r = rows[j];
        if (r.kind === "divider" && r.block != null && depthOf(r) < depth) {
            return r.block.key;
        }
        if (r.kind !== "divider" && ENDS_BLOCK.has(r.kind)) {
            return null;
        }
    }
    return null;
}

/** Pure: whether the divider of block `dragged`, dropped on the divider of block `target`, moves it into `target` (the drop
 *  that does Move into…): `target` is one of its moveIntoTargets, and not the block it sits in now, where the drop would
 *  change nothing. Other and Boards never move into a block, so a drag of theirs takes no such drop. */
export function canMoveInto(rows: readonly DividerRow[], dragged: string, target: string): boolean {
    if (!isWorkBlock(dragged) || target === drawnParent(rows, dragged)) {
        return false;
    }
    return moveIntoTargets(rows, dragged).some((t) => t.key === target);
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
