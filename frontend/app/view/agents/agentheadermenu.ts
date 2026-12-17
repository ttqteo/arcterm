// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Pure: what the agent header's ⋯ menu shows, from the facts of one agent (docs/superpowers/specs/
// 2026-12-17-agent-header-compact-design.md, section 4). The ⋯ button and a right-click on the header open the same
// rows, in the window's top bar and in a split's active cell. agentheader.tsx only maps a row to its icon and its click.
//
// Three groups with a separator between them, never more than nine rows at the top level (the heading is not one):
//   1. where it works: the project's name, the initiative (or the way to link one), the run;
//   2. act: Interrupt turn or Ship, Fork, Split ›, Open a tool…, View ›, More ›;
//   3. Close, alone.
// A submenu with nothing in it is left out, and so is a separator with nothing on one side. No React, no Wave runtime:
// the labels of Close and Delete are the words of sessiondelete.ts's CLOSE_AGENT_LABEL and DELETE_AGENT_LABEL, which that
// file would drag the RPC client in for.

import type { RunLink, RunMenuSection } from "./headermodel";
import type { RunOrigin } from "./runorigin";

export interface HeaderMenuFacts {
    project: string;
    held: boolean; // waking or falling asleep: every row under the first group is off
    initiative: { title: string; count: string | null } | null;
    canLink: boolean; // with no initiative: the link row shows
    link: RunLink | null; // headermodel.runLink
    runStatus: string | null; // the status of the one run a `link` of click "open" names
    runs: RunMenuSection[]; // headermodel.runMenuSections, for a `link` of click "menu"
    closeRuns: string | null; // closeFinishedRunsLabel, or null with none to close
    hideRuns: number; // the finished started runs that can be hidden
    live: boolean; // it has a terminal and has not ended: without it, the first group is the whole menu
    drives: boolean; // canDrive
    turn: boolean; // it works or asks
    ship: boolean; // canShip
    fork: boolean; // canForkInChat
    splitInHeader: boolean;
    fullscreen: boolean;
    details: boolean | null; // the details panel shows; null: nothing to show or hide
    phone: "hand" | "take" | null;
    brainstorm: boolean;
    canDelete: boolean;
    closeAccel: string; // closeAgentChord()
    mac: boolean; // Redraw's key is a Mac's only
}

export type HeaderMenuAction =
    | { kind: "run"; runId: string }
    | { kind: "origin"; origin: RunOrigin }
    | { kind: "initiative" | "link" | "lead" | "close-runs" | "hide-runs" }
    | { kind: "interrupt" | "ship" | "fork" | "tool" | "fullscreen" | "float" | "details" }
    | { kind: "commit" | "phone" | "redraw" | "close-brainstorm" | "delete" | "close" };

export type HeaderMenuEntry =
    | { type: "head"; label: string }
    | { type: "separator" }
    // action null: a row that only says something (a closed session)
    | {
          type: "row";
          action: HeaderMenuAction | null;
          label: string;
          meta?: string;
          accel?: string;
          title?: string;
          enabled: boolean;
          danger?: boolean;
      }
    // "split" comes with no rows: the header fills in its own, built when the menu opens
    | {
          type: "submenu";
          id: "run" | "split" | "view" | "more";
          label: string;
          title?: string;
          enabled: boolean;
          rows: HeaderMenuEntry[];
      };

type Row = Extract<HeaderMenuEntry, { type: "row" }>;

const SEPARATOR: HeaderMenuEntry = { type: "separator" };

// a row with only the fields it has: an absent meta, accel or title is no key at all
function row(
    action: HeaderMenuAction | null,
    label: string,
    enabled: boolean,
    more: Partial<Pick<Row, "meta" | "accel" | "title" | "danger">> = {}
): HeaderMenuEntry {
    const out: Row = { type: "row", action, label, enabled };
    for (const k of ["meta", "accel", "title", "danger"] as const) {
        if (more[k] != null) {
            (out as Record<string, unknown>)[k] = more[k];
        }
    }
    return out;
}

// something a person can pick, as against a heading or a separator
const pickable = (e: HeaderMenuEntry) => e.type === "row" || e.type === "submenu";

// a separator at the start, at the end or beside another says nothing: dropped
function tidy(entries: HeaderMenuEntry[]): HeaderMenuEntry[] {
    const out: HeaderMenuEntry[] = [];
    for (const e of entries) {
        if (e.type === "separator" && (out.length === 0 || out[out.length - 1].type === "separator")) {
            continue;
        }
        out.push(e);
    }
    while (out.length > 0 && out[out.length - 1].type === "separator") {
        out.pop();
    }
    return out;
}

function submenu(
    id: "run" | "split" | "view" | "more",
    label: string,
    enabled: boolean,
    rows: HeaderMenuEntry[],
    title?: string
): HeaderMenuEntry {
    return title != null
        ? { type: "submenu", id, label, title, enabled, rows }
        : { type: "submenu", id, label, enabled, rows };
}

// the run menu's rows: the sections as headings, then what closes or hides the finished ones
function runRows(f: HeaderMenuFacts): HeaderMenuEntry[] {
    const rows: HeaderMenuEntry[] = [];
    for (const section of f.runs) {
        rows.push({ type: "head", label: section.head });
        for (const r of section.rows) {
            const target = r.target;
            // the menu cuts a long goal to one line: the whole of it on hover
            rows.push(
                row(
                    target == null
                        ? null
                        : target.kind === "run"
                          ? { kind: "run", runId: target.runId }
                          : { kind: "origin", origin: target.origin },
                    r.label,
                    target != null,
                    { meta: r.meta, title: r.label }
                )
            );
        }
    }
    rows.push(SEPARATOR);
    if (f.closeRuns != null) {
        rows.push(row({ kind: "close-runs" }, f.closeRuns, true));
    }
    if (f.hideRuns > 0) {
        rows.push(
            row(
                { kind: "hide-runs" },
                f.hideRuns === 1 ? "Hide the finished run" : `Hide the ${f.hideRuns} finished runs`,
                true
            )
        );
    }
    return tidy(rows);
}

// the one run row: what the run link does today (headermodel.runLink), or null for nothing to show
function runEntry(f: HeaderMenuFacts): HeaderMenuEntry | null {
    const link = f.link;
    if (link == null) {
        return null;
    }
    const click = link.click;
    if (click.kind === "lead" || click.kind === "none") {
        // a worker's way back; off, with the link's own tooltip, when its lead is not open
        return row({ kind: "lead" }, "Go to the lead", click.kind === "lead", { title: link.title });
    }
    if (click.kind === "open") {
        return row({ kind: "run", runId: click.runId }, link.text, true, {
            meta: f.runStatus ?? undefined,
            title: link.title,
        });
    }
    const rows = runRows(f);
    return rows.some(pickable) ? submenu("run", link.text, true, rows, link.title) : null;
}

function viewRows(f: HeaderMenuFacts, on: boolean): HeaderMenuEntry[] {
    const rows: HeaderMenuEntry[] = [
        row({ kind: "fullscreen" }, f.fullscreen ? "Exit fullscreen" : "Fullscreen", on, { accel: "f" }),
        row({ kind: "float" }, "Float window", on, { accel: "Shift:f" }),
    ];
    if (f.details != null) {
        rows.push(row({ kind: "details" }, f.details ? "Hide details" : "Show details", on));
    }
    return rows;
}

function moreRows(f: HeaderMenuFacts, on: boolean): HeaderMenuEntry[] {
    const rows: HeaderMenuEntry[] = [];
    if (f.ship) {
        rows.push(row({ kind: "commit" }, "Commit only", on));
    }
    if (f.phone != null) {
        rows.push(
            row({ kind: "phone" }, f.phone === "hand" ? "Hand to phone" : "Take back from the phone", on, {
                accel: "p",
            })
        );
    }
    if (f.drives) {
        // ⌘R is a Mac key only: on Windows Ctrl+R stays the shell's reverse search (bindings.ts agent:redraw)
        rows.push(row({ kind: "redraw" }, "Redraw terminal", on, f.mac ? { accel: "Mod:r" } : {}));
    }
    if (f.brainstorm) {
        rows.push(row({ kind: "close-brainstorm" }, "Close brainstorm", on));
    }
    if (f.canDelete) {
        // it cannot be undone, so it sits last, under a separator and in red
        rows.push(SEPARATOR, row({ kind: "delete" }, "Delete", on, { meta: "to trash", danger: true }));
    }
    return tidy(rows);
}

export function headerMenu(f: HeaderMenuFacts): HeaderMenuEntry[] {
    // 1. where it works
    const first: HeaderMenuEntry[] = [{ type: "head", label: f.project }];
    if (f.initiative != null) {
        // the initiative itself, "Initiative" until it has loaded
        const title = f.initiative.title.trim();
        first.push(
            row({ kind: "initiative" }, title !== "" ? title : "Initiative", true, {
                meta: f.initiative.count ?? undefined,
            })
        );
    } else if (f.canLink) {
        first.push(row({ kind: "link" }, "Link to an initiative…", true, { accel: "i" }));
    }
    const run = runEntry(f);
    if (run != null) {
        first.push(run);
    }
    // with no terminal (a finished worker, a stage session) that is the whole menu, the heading alone when it is all
    if (!f.live) {
        return first;
    }

    // waking or falling asleep: the first group works, everything after it is off
    const on = !f.held;

    // 2. act. A turn that asks is a turn that runs, so Interrupt shows for both; Ship is what an idle agent offers in
    // its place. Interrupt types into a process, so it needs one that can be driven (an asleep agent has none).
    const act: HeaderMenuEntry[] = [];
    if (f.turn && f.drives) {
        act.push(row({ kind: "interrupt" }, "Interrupt turn", on));
    } else if (f.ship) {
        act.push(row({ kind: "ship" }, "Ship", on, { accel: "Alt:s" }));
    }
    if (f.fork) {
        act.push(row({ kind: "fork" }, "Fork", on));
    }
    if (!f.splitInHeader) {
        // its rows are the header's own, built when the menu opens (the grid's other agents)
        act.push(submenu("split", "Split", on, []));
    }
    act.push(row({ kind: "tool" }, "Open a tool…", on, { accel: "Mod:Shift:o" }));
    act.push(submenu("view", "View", on, viewRows(f, on)));
    const more = moreRows(f, on);
    if (more.some(pickable)) {
        act.push(submenu("more", "More", on, more));
    }

    // a heading with no row under it is a title with nothing to separate from
    const out = [...first];
    if (first.some(pickable)) {
        out.push(SEPARATOR);
    }
    out.push(...act, SEPARATOR, row({ kind: "close" }, "Close", on, { accel: f.closeAccel }));
    return tidy(out);
}
