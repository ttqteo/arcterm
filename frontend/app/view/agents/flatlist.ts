// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Agent sidebar's three layouts as pure functions over the rows projectTree builds. Flat drops the folders: every
// item (treeorder.ts: an agent, a run with its workers, a board with its bubbles, a council …) in the order the person
// set, the sleepers of every folder gathered into one "N asleep" row, then the terminals. By work (the default) is Flat
// cut into labelled blocks (agentblocks.ts): the pinned agents, the items that are no agent, then each block under its
// divider, Other last. By project keeps the folders and orders the items inside each. sidebarRows is the one entry both
// the tree and the nav order call, so the digits and j/k follow the list that is drawn.

import { cutBlocks, type BlockItem, type BlockPlaces } from "./agentblocks";
import {
    ALL_PROJECTS,
    HOME_PROJECT,
    projectLabel,
    projectTree,
    rowProjectLabel,
    type ProjectTreeInput,
    type ProjectTreeRow,
} from "./agentsidebarmodel";
import type { AgentVM } from "./agentsviewmodel";
import type { RowWhere } from "./agenttreemodel";
import { laterKey } from "./latermodel";
import { applyOrder, treeItemKey, type TreeMode } from "./treeorder";

/** The project key of Flat's one asleep row, and the prefix of each project's line under it (`*:<project>`). */
export const FLAT_ASLEEP = "*";

/** The `project` key (the fold's name in openAsleepAtom) of the asleep line one project has under Flat's `*` row. */
export function flatAsleepKey(project: string): string {
    return `${FLAT_ASLEEP}:${project}`;
}

type ParentRow = Extract<ProjectTreeRow, { kind: "parent" }>;
type AsleepRow = Extract<ProjectTreeRow, { kind: "asleep" }>;

/** An item: the row that heads it (it has the key) and the rows that belong to it. */
type Item = { key: string | undefined; rows: ProjectTreeRow[] };

/** What By work cuts the blocks from: where each session was put (`session:groups`), the title of each initiative
 *  (effort oid -> title, which the caller supplies), the block order the person set (blockOrderAtom), the clock
 *  cutBlocks reads, and the blocks made by hand (`session:handblocks`, madeBlocksAtom), which stand with one item. */
export interface BlocksView {
    places: BlockPlaces;
    effortTitles: ReadonlyMap<string, string>;
    order: readonly string[];
    now: number;
    made?: ReadonlySet<string>;
}

/** What the Flat list reads besides the rows: the hand-set `order` (item keys), the asleep rows that are open (`*` and
 *  `*:<project>`), the agent open on the surface, the pinned agents, and whether a project filter is on. `blocks` is By
 *  work's: with it the items are cut into blocks, without it the list is Flat. */
export interface FlatView {
    order: readonly string[];
    asleepOpen: ReadonlySet<string>;
    focusId?: string | null;
    pinnedAgents: ReadonlySet<string>;
    filtered: boolean;
    blocks?: BlocksView;
}

function isPinnedAgentItem(item: Item, pinnedAgents: ReadonlySet<string>): boolean {
    const head = item.rows[0];
    return head.kind === "parent" && pinnedAgents.has(head.agent.id);
}

// the agents an item holds, at any depth: a run's lead and workers, an agent and what nests under it, a board's bubbles
function itemAgents(item: Item): AgentVM[] {
    const agents = new Map<string, AgentVM>();
    for (const r of item.rows) {
        if ("agent" in r && r.agent != null && !agents.has(r.agent.id)) {
            agents.set(r.agent.id, r.agent);
        }
    }
    return [...agents.values()];
}

// the item as the block model reads it, or undefined for one that is no agent's: a council, a board, a queued plan, a
// starting run, a parked launch, a split. A run whose lead is not in the roster has no head agent, so it has no session
// of its own and takes its initiative from the first of its agents that has one.
function asBlockItem(item: Item, pinnedAgents: ReadonlySet<string>): BlockItem | undefined {
    const head = item.rows[0];
    if (item.key == null) {
        return undefined;
    }
    const lead = head.kind === "parent" || head.kind === "lead" ? head.agent : undefined;
    if (lead == null && head.kind !== "run") {
        return undefined;
    }
    const agents = itemAgents(item);
    const asking = agents.filter((a) => a.state === "asking");
    return {
        key: item.key,
        sessionId: laterKey(lead?.transcriptPath),
        effortId: lead != null ? lead.effortId : agents.find((a) => a.effortId != null)?.effortId,
        agentIds: agents.map((a) => a.id),
        pinned: isPinnedAgentItem(item, pinnedAgents),
        ...(asking.length > 0 ? { askingMs: Math.max(...asking.map((a) => a.blockedMs ?? 0)) } : {}),
    };
}

// the items in `list` through the hand-set order; a key held twice keeps both, in their input order
function ordered(list: readonly Item[], order: readonly string[]): Item[] {
    const byKey = new Map<string, Item[]>();
    for (const item of list) {
        const k = item.key ?? "";
        byKey.set(k, [...(byKey.get(k) ?? []), item]);
    }
    return applyOrder(
        list.map((i) => i.key ?? ""),
        order
    ).map((k) => (byKey.get(k) as Item[]).shift() as Item);
}

// rows cut into items at each row that heads one (treeItemKey); a row with no key belongs to the item before it
function cutItems(rows: readonly ProjectTreeRow[]): Item[] {
    const items: Item[] = [];
    for (const r of rows) {
        const key = treeItemKey(r);
        if (key != null || items.length === 0) {
            items.push({ key, rows: [r] });
        } else {
            items[items.length - 1].rows.push(r);
        }
    }
    return items;
}

// the head row of an item with `where` set: where it lives, and the board it is a bubble of when the list does not show
// that board. With a project filter the project is left out ("" stays: the folder is the filter), and the row has no
// `where` at all unless it names a board.
function withWhere(row: ProjectTreeRow, filtered: boolean): ProjectTreeRow {
    if (row.kind !== "parent" && row.kind !== "lead") {
        return row;
    }
    const board = row.kind === "parent" ? row.bubbleOf : undefined;
    if (filtered && board == null) {
        return row;
    }
    const where: RowWhere = {
        project: filtered ? "" : rowProjectLabel(row.project),
        ...(!filtered && row.project === HOME_PROJECT ? { home: true as const } : {}),
        ...(board != null ? { board } : {}),
    };
    return { ...row, where };
}

// an item's rows, its head carrying `where`
function itemRows(item: Item, filtered: boolean): ProjectTreeRow[] {
    return [withWhere(item.rows[0], filtered), ...item.rows.slice(1)];
}

// The By work items as rows. Membership is read over every item, the pinned ones too, before they are lifted, so a pin
// never breaks a block. What is drawn: the pinned agents (the rail's pinned block), the items that are no agent's in the
// order they have, then each block under a divider with its items, Other last. The divider's `project` is "" like the
// trailing one's: the `block` field is what tells them apart.
function blockRows(items: readonly Item[], view: FlatView, blocks: BlocksView): ProjectTreeRow[] {
    const { pinnedAgents, filtered } = view;
    const out: ProjectTreeRow[] = [];
    const candidates: BlockItem[] = [];
    const itemOf = new Map<BlockItem, Item>();
    const loose: Item[] = [];
    const all = ordered(items, view.order);
    for (const item of all) {
        const blockItem = asBlockItem(item, pinnedAgents);
        if (blockItem != null) {
            candidates.push(blockItem);
            itemOf.set(blockItem, item);
        } else if (!isPinnedAgentItem(item, pinnedAgents)) {
            loose.push(item);
        }
    }
    for (const item of all.filter((i) => isPinnedAgentItem(i, pinnedAgents))) {
        out.push(...itemRows(item, filtered));
    }
    for (const item of loose) {
        out.push(...itemRows(item, filtered));
    }
    for (const { key, label, count, source, items: drawn } of cutBlocks(candidates, blocks)) {
        out.push({ kind: "divider", project: "", block: { key, label, count, source } });
        for (const blockItem of drawn) {
            out.push(...itemRows(itemOf.get(blockItem) as Item, filtered));
        }
    }
    return out;
}

function asleepRow(
    project: string,
    list: readonly ParentRow[],
    open: boolean,
    extra: Partial<AsleepRow> = {}
): AsleepRow {
    return { kind: "asleep", project, count: list.length, ids: list.map((r) => r.agent.id), open, ...extra };
}

/** Pure: projectTree's rows (built with `allOpen`) as the Flat list. The `group` rows go; the items come pinned agents
 *  first and then the rest, each part in the hand-set order; every folder's sleepers are one "N asleep" row (`*`), which
 *  opens into one line per project (`*:<project>`), each opening into its sleepers; the divider, services and terminals
 *  close the list, a terminal's `place` led by its project. Under a project filter there is no project to name, so a row's
 *  `where` holds at most its board and a terminal's place is left as it is. With `view.blocks` the items are By work's
 *  instead (blockRows): the pinned agents, the items that are no agent's, then each block under a `divider` row that
 *  carries its `block`; the asleep row, the trailing divider, services and terminals close the list as before. */
export function flatTree(rows: ProjectTreeRow[], view: FlatView): ProjectTreeRow[] {
    const { filtered } = view;
    const body: ProjectTreeRow[] = [];
    const sleepers = new Map<string, ParentRow[]>(); // by folder, in folder order
    const trail: ProjectTreeRow[] = [];
    let project = "";
    let onlySleepers = false; // the folder holds nothing but sleepers: its rows after the group row are those
    for (const r of rows) {
        switch (r.kind) {
            case "group":
                project = r.project;
                onlySleepers = r.sleepers != null;
                break;
            case "asleep":
                project = r.project;
                break;
            case "divider":
                break;
            case "service":
                trail.push(r);
                break;
            case "terminal": {
                const place = filtered ? r.place : [rowProjectLabel(r.project), r.place].filter(Boolean).join(" › ");
                trail.push({ ...r, place: place || undefined });
                break;
            }
            default:
                if (r.kind === "parent" && (r.asleep === true || onlySleepers)) {
                    sleepers.set(project, [...(sleepers.get(project) ?? []), r]);
                } else {
                    body.push(r);
                }
        }
    }
    const items = cutItems(body);
    const out: ProjectTreeRow[] = [];
    if (view.blocks != null) {
        out.push(...blockRows(items, view, view.blocks));
    } else {
        const pinned = items.filter((i) => isPinnedAgentItem(i, view.pinnedAgents));
        const rest = items.filter((i) => !isPinnedAgentItem(i, view.pinnedAgents));
        for (const item of [...ordered(pinned, view.order), ...ordered(rest, view.order)]) {
            out.push(...itemRows(item, filtered));
        }
    }

    const all = [...sleepers.values()].flat();
    if (all.length > 0) {
        const open = view.asleepOpen.has(FLAT_ASLEEP);
        // folded, the agent open on the surface stays in sight right above the row
        const shown = open ? undefined : all.find((r) => r.agent.id === view.focusId);
        if (shown != null) {
            out.push(withWhere({ ...shown, asleep: undefined }, filtered));
        }
        out.push(asleepRow(FLAT_ASLEEP, all, open));
        if (open) {
            for (const [p, list] of sleepers) {
                if (list.length === 0) {
                    continue;
                }
                const key = flatAsleepKey(p);
                const lineOpen = view.asleepOpen.has(key);
                out.push(asleepRow(key, list, lineOpen, { label: projectLabel(p), nest: 1 }));
                if (lineOpen) {
                    out.push(...list.map((r): ProjectTreeRow => ({ ...r, asleep: true })));
                }
            }
        }
    }
    if (trail.length > 0) {
        if (out.length > 0) {
            out.push({ kind: "divider", project: "" });
        }
        out.push(...trail);
    }
    return out;
}

// rows that end a folder's run of items
const ENDS_ITEMS = new Set<ProjectTreeRow["kind"]>(["group", "asleep", "divider", "service", "terminal"]);

/** Pure: the items of `rows` (flatTree's output, or projectTree's) as the block model reads them, in row order, with
 *  none for an item that is no agent's (a council, a board, a queued plan …). A row that ends the items (a divider, the
 *  asleep row, a service, a terminal) belongs to none of them, so a list with blocks and its tail reads as it was drawn.
 *  A sleeper is no item, wherever its row is drawn: every agent an `asleep` row (or an all-asleep folder's `group` row)
 *  names is left out, the one under an open group and the one open on the surface that flatTree draws as an ordinary
 *  row right above the folded asleep row alike, so this is exactly what blockRows cut into blocks.
 *  What a grouping turn asks about is `ungrouped` over this. */
export function blockItems(rows: readonly ProjectTreeRow[], pinnedAgents: ReadonlySet<string>): BlockItem[] {
    const sleeping = new Set<string>();
    for (const r of rows) {
        if (r.kind === "asleep") {
            r.ids.forEach((id) => sleeping.add(id));
        } else if (r.kind === "group" && r.sleepers != null) {
            r.sleepers.ids.forEach((id) => sleeping.add(id));
        }
    }
    const out: BlockItem[] = [];
    let run: ProjectTreeRow[] = [];
    const flush = () => {
        for (const item of cutItems(run)) {
            const blockItem = asBlockItem(item, pinnedAgents);
            if (blockItem != null) {
                out.push(blockItem);
            }
        }
        run = [];
    };
    for (const r of rows) {
        if (ENDS_ITEMS.has(r.kind)) {
            flush();
        } else if (!(r.kind === "parent" && sleeping.has(r.agent.id))) {
            run.push(r);
        }
    }
    flush();
    return out;
}

/** Pure: how many of flatTree's leading rows make up the pinned block: the pinned agent items with everything nested
 *  under them. 0 when nothing is pinned. The pinned agents come first in Flat and in By work, so the count is the
 *  rows up to the first item that is not one. */
export function pinnedRowCount(rows: readonly ProjectTreeRow[], pinnedAgents: ReadonlySet<string>): number {
    let inPinned = false;
    let count = 0;
    for (const r of rows) {
        if (treeItemKey(r) != null) {
            if (r.kind !== "parent" || !pinnedAgents.has(r.agent.id)) {
                break;
            }
            inPinned = true;
        } else if (!inPinned || ENDS_ITEMS.has(r.kind)) {
            break;
        }
        count++;
    }
    return count;
}

/** Pure: projectTree's rows (By project) with the items of each folder in the hand-set order: pinned councils, then
 *  pinned agents, then the rest, each part through the order. The items are the rows between a folder's `group` row and
 *  its first `asleep`, `divider`, `service` or `terminal` row, so those keep their places. Under a project filter
 *  projectTree gives one folder with no `group` row: the run of items the rows start with is that folder. A folder that
 *  holds nothing but sleepers (its `group` row has `sleepers`) is left as it is. */
export function orderFolders(
    rows: ProjectTreeRow[],
    order: readonly string[],
    pinnedAgents: ReadonlySet<string>
): ProjectTreeRow[] {
    const pinnedCouncil = (item: Item) => item.rows[0].kind === "council" && item.rows[0].pinned;
    const pinnedAgent = (item: Item) => isPinnedAgentItem(item, pinnedAgents);
    // the run of items from `from` to the folder's first non-item row, in the hand-set order
    const run = (from: number): { rows: ProjectTreeRow[]; end: number } => {
        let end = from;
        while (end < rows.length && !ENDS_ITEMS.has(rows[end].kind)) {
            end++;
        }
        const items = cutItems(rows.slice(from, end));
        const parts = [
            items.filter(pinnedCouncil),
            items.filter((item) => !pinnedCouncil(item) && pinnedAgent(item)),
            items.filter((item) => !pinnedCouncil(item) && !pinnedAgent(item)),
        ];
        return { rows: parts.flatMap((part) => ordered(part, order).flatMap((item) => item.rows)), end };
    };
    const out: ProjectTreeRow[] = [];
    let i = 0;
    if (rows.length > 0 && rows[0].kind !== "group") {
        const lead = run(0);
        out.push(...lead.rows);
        i = lead.end;
    }
    while (i < rows.length) {
        const r = rows[i];
        out.push(r);
        i++;
        if (r.kind !== "group" || r.sleepers != null) {
            continue;
        }
        const folder = run(i);
        out.push(...folder.rows);
        i = folder.end;
    }
    return out;
}

/** Pure: the rows the Agent sidebar draws and the nav order reads. Flat is `flatTree` over projectTree with every folder
 *  and asleep group open; By work is the same with `view.blocks` handed to it, so the items are cut into blocks (Flat is
 *  given none, even when the caller holds a block view, and By work with none is Flat); By project is projectTree with
 *  each folder's items in the hand-set order. `view.asleepOpen` stands in for the input's own when it names none. */
export function sidebarRows(
    input: ProjectTreeInput,
    view: { mode: TreeMode; order: readonly string[]; asleepOpen: readonly string[]; blocks?: BlocksView }
): ProjectTreeRow[] {
    const pinnedAgents = input.pinnedAgents ?? new Set<string>();
    if (view.mode !== "project") {
        return flatTree(projectTree({ ...input, allOpen: true }), {
            order: view.order,
            asleepOpen: new Set(view.asleepOpen),
            focusId: input.focusId,
            pinnedAgents,
            filtered: input.filter !== ALL_PROJECTS,
            ...(view.mode === "work" && view.blocks != null ? { blocks: view.blocks } : {}),
        });
    }
    return orderFolders(
        projectTree({ ...input, asleepOpen: input.asleepOpen ?? view.asleepOpen }),
        view.order,
        pinnedAgents
    );
}
