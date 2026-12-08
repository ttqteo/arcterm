// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Agent sidebar's two layouts as pure functions over the rows projectTree builds. Flat (the default) drops the
// folders: every item (treeorder.ts: an agent, a run with its workers, a board with its bubbles, a council …) in the
// order the person set, the sleepers of every folder gathered into one "N asleep" row, then the terminals. By project
// keeps the folders and orders the items inside each. sidebarRows is the one entry both the tree and the nav order call,
// so the digits and j/k follow the list that is drawn.

import {
    ALL_PROJECTS,
    HOME_PROJECT,
    projectLabel,
    projectTree,
    rowProjectLabel,
    type ProjectTreeInput,
    type ProjectTreeRow,
} from "./agentsidebarmodel";
import type { RowWhere } from "./agenttreemodel";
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

/** What the Flat list reads besides the rows: the hand-set `order` (item keys), the asleep rows that are open (`*` and
 *  `*:<project>`), the agent open on the surface, the pinned agents, and whether a project filter is on. */
export interface FlatView {
    order: readonly string[];
    asleepOpen: ReadonlySet<string>;
    focusId?: string | null;
    pinnedAgents: ReadonlySet<string>;
    filtered: boolean;
}

function isPinnedAgentItem(item: Item, pinnedAgents: ReadonlySet<string>): boolean {
    const head = item.rows[0];
    return head.kind === "parent" && pinnedAgents.has(head.agent.id);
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
 *  `where` holds at most its board and a terminal's place is left as it is. */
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
    const pinned = items.filter((i) => isPinnedAgentItem(i, view.pinnedAgents));
    const rest = items.filter((i) => !isPinnedAgentItem(i, view.pinnedAgents));
    const out: ProjectTreeRow[] = [];
    for (const item of [...ordered(pinned, view.order), ...ordered(rest, view.order)]) {
        out.push(withWhere(item.rows[0], filtered), ...item.rows.slice(1));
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
 *  and asleep group open; By project is projectTree with each folder's items in the hand-set order. By work takes the
 *  Flat path until its blocks are cut. `view.asleepOpen` stands in for the input's own when it names none. */
export function sidebarRows(
    input: ProjectTreeInput,
    view: { mode: TreeMode; order: readonly string[]; asleepOpen: readonly string[] }
): ProjectTreeRow[] {
    const pinnedAgents = input.pinnedAgents ?? new Set<string>();
    if (view.mode !== "project") {
        return flatTree(projectTree({ ...input, allOpen: true }), {
            order: view.order,
            asleepOpen: new Set(view.asleepOpen),
            focusId: input.focusId,
            pinnedAgents,
            filtered: input.filter !== ALL_PROJECTS,
        });
    }
    return orderFolders(
        projectTree({ ...input, asleepOpen: input.asleepOpen ?? view.asleepOpen }),
        view.order,
        pinnedAgents
    );
}
