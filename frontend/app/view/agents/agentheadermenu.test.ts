// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { headerMenu, type HeaderMenuEntry, type HeaderMenuFacts } from "./agentheadermenu";
import { runLink, runMenuSections } from "./headermodel";

// a working agent in the "arcterm" project: an initiative at 2/3, one run it started, a live terminal it drives
const WORKING: HeaderMenuFacts = {
    project: "arcterm",
    held: false,
    initiative: { title: "Compact header", count: "2/3" },
    canLink: false,
    link: runLink({ started: [{ oid: "ab12cd34ef56", goal: "Ship it", status: "running" }] }),
    runStatus: "running",
    runs: [],
    closeRuns: null,
    hideRuns: 0,
    live: true,
    drives: true,
    turn: true,
    ship: false,
    fork: true,
    splitInHeader: false,
    fullscreen: false,
    details: true,
    phone: null,
    brainstorm: false,
    canDelete: true,
    closeAccel: "Mod:Shift:w",
    mac: false,
};

const facts = (over: Partial<HeaderMenuFacts> = {}): HeaderMenuFacts => ({ ...WORKING, ...over });

// one word per entry, so a test reads like the menu: "-" is a separator, "# x" a heading, "x ›" a submenu
function outline(entries: HeaderMenuEntry[]): string[] {
    return entries.map((e) => {
        switch (e.type) {
            case "separator":
                return "-";
            case "head":
                return `# ${e.label}`;
            case "submenu":
                return `${e.label} ›`;
            default:
                return e.label;
        }
    });
}

const rowOf = (entries: HeaderMenuEntry[], label: string) => {
    const e = entries.find((x) => x.type !== "separator" && x.type !== "head" && x.label === label);
    if (e == null || e.type === "separator" || e.type === "head") {
        throw new Error(`no row "${label}" in ${JSON.stringify(outline(entries))}`);
    }
    return e;
};

const submenuOf = (entries: HeaderMenuEntry[], id: "run" | "split" | "view" | "more") => {
    const e = entries.find((x) => x.type === "submenu" && x.id === id);
    if (e == null || e.type !== "submenu") {
        throw new Error(`no submenu "${id}" in ${JSON.stringify(outline(entries))}`);
    }
    return e;
};

// every row and submenu of a menu, at any depth
function everyEntry(entries: HeaderMenuEntry[]): HeaderMenuEntry[] {
    return entries.flatMap((e) => (e.type === "submenu" ? [e, ...everyEntry(e.rows)] : [e]));
}

describe("headerMenu, working (Menus-working)", () => {
    it("lists the project, the initiative with its progress, the run with its status, then the actions, then Close", () => {
        const menu = headerMenu(facts());
        expect(outline(menu)).toEqual([
            "# arcterm",
            "Compact header",
            "run ab12cd34",
            "-",
            "Interrupt turn",
            "Fork",
            "Split ›",
            "Open a tool…",
            "View ›",
            "More ›",
            "-",
            "Close",
        ]);
        expect(rowOf(menu, "Compact header")).toMatchObject({
            action: { kind: "initiative" },
            meta: "2/3",
            enabled: true,
        });
        expect(rowOf(menu, "run ab12cd34")).toMatchObject({
            action: { kind: "run", runId: "ab12cd34ef56" },
            meta: "running",
            enabled: true,
        });
        expect(rowOf(menu, "Interrupt turn")).toMatchObject({ action: { kind: "interrupt" }, enabled: true });
        expect(rowOf(menu, "Open a tool…")).toMatchObject({ action: { kind: "tool" }, accel: "Mod:Shift:o" });
        expect(rowOf(menu, "Close")).toMatchObject({ action: { kind: "close" }, accel: "Mod:Shift:w", enabled: true });
    });

    it("keeps Interrupt for a turn that asks, and shows no Interrupt when nothing runs or it cannot be driven", () => {
        expect(outline(headerMenu(facts({ turn: false })))).not.toContain("Interrupt turn");
        expect(outline(headerMenu(facts({ drives: false })))).not.toContain("Interrupt turn");
    });

    it("names the initiative itself, 'Initiative' until it has loaded, with no progress when it has none", () => {
        const loading = rowOf(headerMenu(facts({ initiative: { title: "", count: null } })), "Initiative");
        expect(loading).toMatchObject({ action: { kind: "initiative" }, enabled: true });
        expect("meta" in loading).toBe(false);
    });

    it("gives the split submenu no rows: the header fills in its own", () => {
        expect(submenuOf(headerMenu(facts()), "split")).toMatchObject({ rows: [], enabled: true });
    });
});

describe("headerMenu, idle with no initiative (Menus-idle)", () => {
    const idle = facts({
        initiative: null,
        canLink: true,
        link: null,
        runStatus: null,
        turn: false,
        ship: true,
    });

    it("offers the link row with its key, and Ship in Interrupt's place", () => {
        const menu = headerMenu(idle);
        expect(outline(menu)).toEqual([
            "# arcterm",
            "Link to an initiative…",
            "-",
            "Ship",
            "Fork",
            "Split ›",
            "Open a tool…",
            "View ›",
            "More ›",
            "-",
            "Close",
        ]);
        expect(rowOf(menu, "Link to an initiative…")).toMatchObject({ action: { kind: "link" }, accel: "i" });
        expect(rowOf(menu, "Ship")).toMatchObject({ action: { kind: "ship" }, accel: "Alt:s", enabled: true });
    });

    it("keeps Commit only in More, first", () => {
        const more = submenuOf(headerMenu(idle), "more");
        expect(outline(more.rows)[0]).toBe("Commit only");
        expect(more.rows[0]).toMatchObject({ type: "row", action: { kind: "commit" }, enabled: true });
    });

    it("shows no link row when the agent cannot be linked", () => {
        expect(outline(headerMenu({ ...idle, canLink: false }))).not.toContain("Link to an initiative…");
    });

    it("shows Interrupt, not Ship, when a turn runs", () => {
        const names = outline(headerMenu({ ...idle, turn: true }));
        expect(names).toContain("Interrupt turn");
        expect(names).not.toContain("Ship");
    });
});

describe("headerMenu, a worker (Menus-worker)", () => {
    const worker = (leadName?: string) =>
        facts({
            initiative: null,
            canLink: false,
            link: runLink({ lineage: { kind: "worker", leadName, runTitle: "Fix the build" }, started: [] }),
            runStatus: null,
            ship: false,
            canDelete: false,
        });

    it("goes to the lead, with no link row, no Ship and no Delete", () => {
        const menu = headerMenu(worker("Lead one"));
        const names = outline(menu);
        expect(names).toContain("Go to the lead");
        expect(names).not.toContain("Link to an initiative…");
        expect(names).not.toContain("Ship");
        expect(outline(submenuOf(menu, "more").rows)).not.toContain("Delete");
        expect(rowOf(menu, "Go to the lead")).toMatchObject({
            action: { kind: "lead" },
            enabled: true,
            title: "Go to the lead, Lead one",
        });
    });

    it("switches the row off, with the link's tooltip, when the lead is not open", () => {
        const row = rowOf(headerMenu(worker(undefined)), "Go to the lead");
        expect(row).toMatchObject({ enabled: false, title: "Fix the build: the run's lead is not open" });
    });
});

describe("headerMenu, ended (Menus-ended)", () => {
    it("is the first group only for a finished worker or a stage session", () => {
        const ended = facts({
            live: false,
            link: runLink({ lineage: { kind: "stage", leadName: "Lead one" }, started: [] }),
            runStatus: null,
        });
        expect(outline(headerMenu(ended))).toEqual(["# arcterm", "Compact header", "Go to the lead"]);
    });

    it("is the project's heading alone when nothing else is in the first group", () => {
        const bare = facts({ live: false, initiative: null, canLink: false, link: null, runStatus: null });
        expect(headerMenu(bare)).toEqual([{ type: "head", label: "arcterm" }]);
    });
});

describe("headerMenu, the run submenu (Menus-run)", () => {
    const own = { oid: "ab12cd34ef56", goal: "Ship it", status: "running" };
    const sections = runMenuSections(own, { kind: "live", tabId: "t1", name: "Parent session" }, [
        own,
        { oid: "99887766aabb", goal: "Second run\nmore", status: "done" },
    ]);
    const withRuns = (over: Partial<HeaderMenuFacts> = {}) =>
        facts({
            initiative: null,
            link: runLink({ ownRunId: own.oid, started: [] }),
            runStatus: null,
            runs: sections,
            ...over,
        });

    it("lists the sections as headings with their rows", () => {
        const run = submenuOf(headerMenu(withRuns()), "run");
        expect(run).toMatchObject({ label: "run ab12cd34", enabled: true });
        expect(outline(run.rows)).toEqual([
            "# This run",
            "run ab12cd34 · Ship it",
            "# Started from",
            "Parent session",
            "# Started runs",
            "Second run",
        ]);
        expect(run.rows[1]).toMatchObject({
            action: { kind: "run", runId: "ab12cd34ef56" },
            meta: "running",
            enabled: true,
        });
        expect(run.rows[3]).toMatchObject({
            action: { kind: "origin", origin: { kind: "live", tabId: "t1", name: "Parent session" } },
            meta: "session",
        });
    });

    it("makes a closed session a row with no action, off", () => {
        const gone = runMenuSections(own, { kind: "gone" }, []);
        const run = submenuOf(headerMenu(withRuns({ runs: gone })), "run");
        expect(rowOf(run.rows, "a closed session")).toMatchObject({ action: null, enabled: false, meta: "closed" });
    });

    it("ends with Close the finished runs and Hide the finished runs, each only when there is one", () => {
        const both = submenuOf(headerMenu(withRuns({ closeRuns: "Close the 2 finished runs", hideRuns: 2 })), "run");
        expect(outline(both.rows).slice(-4)).toEqual([
            "Second run",
            "-",
            "Close the 2 finished runs",
            "Hide the 2 finished runs",
        ]);
        expect(rowOf(both.rows, "Close the 2 finished runs")).toMatchObject({
            action: { kind: "close-runs" },
            enabled: true,
        });
        expect(rowOf(both.rows, "Hide the 2 finished runs")).toMatchObject({
            action: { kind: "hide-runs" },
            enabled: true,
        });

        const one = submenuOf(headerMenu(withRuns({ hideRuns: 1 })), "run");
        expect(outline(one.rows).slice(-3)).toEqual(["Second run", "-", "Hide the finished run"]);

        const closeOnly = submenuOf(headerMenu(withRuns({ closeRuns: "Close the finished run" })), "run");
        expect(outline(closeOnly.rows).slice(-2)).toEqual(["-", "Close the finished run"]);

        const none = submenuOf(headerMenu(withRuns()), "run");
        expect(outline(none.rows).at(-1)).toBe("Second run");
    });

    it("leaves out a run row whose submenu would be empty", () => {
        const menu = headerMenu(withRuns({ runs: [] }));
        expect(menu.some((e) => e.type === "submenu" && e.id === "run")).toBe(false);
    });

    it("opens one run directly: a row with its status, not a submenu", () => {
        const menu = headerMenu(facts({ initiative: null }));
        expect(rowOf(menu, "run ab12cd34")).toMatchObject({ meta: "running" });
        expect(menu.some((e) => e.type === "submenu" && e.id === "run")).toBe(false);
    });
});

describe("headerMenu, held (Menus-held)", () => {
    const held = headerMenu(facts({ held: true, ship: true, turn: false, phone: "hand", brainstorm: true }));

    it("keeps the first group working", () => {
        expect(rowOf(held, "Compact header").enabled).toBe(true);
        expect(rowOf(held, "run ab12cd34").enabled).toBe(true);
    });

    it("switches every row and submenu after it off, at any depth", () => {
        const after = held.slice(held.findIndex((e) => e.type === "separator") + 1);
        let seen = 0;
        for (const e of everyEntry(after)) {
            if (e.type === "row" || e.type === "submenu") {
                seen++;
                expect(e.enabled, e.label).toBe(false);
            }
        }
        expect(seen).toBeGreaterThan(8);
    });

    it("keeps the same rows as an agent that is not held", () => {
        const on = headerMenu(facts({ ship: true, turn: false, phone: "hand", brainstorm: true }));
        expect(outline(held)).toEqual(outline(on));
    });
});

describe("headerMenu, View and More (Menu-submenus)", () => {
    it("lists Fullscreen, Float window and the details toggle in View", () => {
        const view = submenuOf(headerMenu(facts()), "view");
        expect(outline(view.rows)).toEqual(["Fullscreen", "Float window", "Hide details"]);
        expect(view.rows[0]).toMatchObject({ action: { kind: "fullscreen" }, accel: "f" });
        expect(view.rows[1]).toMatchObject({ action: { kind: "float" }, accel: "Shift:f" });
        expect(view.rows[2]).toMatchObject({ action: { kind: "details" } });
    });

    it("says Exit fullscreen when it is on, Show details when the panel is hidden, and leaves details out for null", () => {
        expect(outline(submenuOf(headerMenu(facts({ fullscreen: true })), "view").rows)[0]).toBe("Exit fullscreen");
        expect(outline(submenuOf(headerMenu(facts({ details: false })), "view").rows)).toEqual([
            "Fullscreen",
            "Float window",
            "Show details",
        ]);
        expect(outline(submenuOf(headerMenu(facts({ details: null })), "view").rows)).toEqual([
            "Fullscreen",
            "Float window",
        ]);
    });

    it("lists View also when the same buttons are in the header", () => {
        // Split is the one button left out of the menu while it is in the header: View always has Fullscreen and Float
        const menu = headerMenu(facts({ splitInHeader: true }));
        expect(outline(submenuOf(menu, "view").rows)).toContain("Fullscreen");
        expect(outline(submenuOf(menu, "view").rows)).toContain("Float window");
    });

    it("leaves Split out while its button is in the header", () => {
        expect(outline(headerMenu(facts({ splitInHeader: true })))).not.toContain("Split ›");
        expect(outline(headerMenu(facts({ splitInHeader: false })))).toContain("Split ›");
    });

    it("lists More in order: Commit only, the phone, Redraw, Close brainstorm, then Delete under a separator", () => {
        const menu = headerMenu(
            facts({ ship: true, turn: false, phone: "hand", brainstorm: true, mac: true, canDelete: true })
        );
        const more = submenuOf(menu, "more");
        expect(outline(more.rows)).toEqual([
            "Commit only",
            "Hand to phone",
            "Redraw terminal",
            "Close brainstorm",
            "-",
            "Delete",
        ]);
        expect(more.rows[1]).toMatchObject({ action: { kind: "phone" }, accel: "p" });
        expect(more.rows[2]).toMatchObject({ action: { kind: "redraw" }, accel: "Mod:r" });
        expect(more.rows[3]).toMatchObject({ action: { kind: "close-brainstorm" } });
        expect(more.rows[5]).toMatchObject({
            action: { kind: "delete" },
            meta: "to trash",
            danger: true,
            enabled: true,
        });
    });

    it("takes the agent back from the phone when it is on it", () => {
        const more = submenuOf(headerMenu(facts({ phone: "take" })), "more");
        expect(rowOf(more.rows, "Take back from the phone")).toMatchObject({ action: { kind: "phone" }, accel: "p" });
    });

    it("gives Redraw its key on a Mac only", () => {
        const win = rowOf(submenuOf(headerMenu(facts({ mac: false })), "more").rows, "Redraw terminal");
        expect("accel" in win).toBe(false);
        const mac = rowOf(submenuOf(headerMenu(facts({ mac: true })), "more").rows, "Redraw terminal");
        expect(mac).toMatchObject({ accel: "Mod:r" });
    });

    it("leaves Redraw out when the terminal cannot be driven (asleep)", () => {
        const more = submenuOf(headerMenu(facts({ drives: false })), "more");
        expect(outline(more.rows)).not.toContain("Redraw terminal");
    });

    it("has no separator in More when Delete is all there is, and no More when it would be empty", () => {
        const onlyDelete = submenuOf(headerMenu(facts({ drives: false })), "more");
        expect(outline(onlyDelete.rows)).toEqual(["Delete"]);
        const nothing = headerMenu(facts({ drives: false, canDelete: false }));
        expect(nothing.some((e) => e.type === "submenu" && e.id === "more")).toBe(false);
        // a turn is still set, but without a process to type into there is no Interrupt either
        expect(outline(nothing)).toEqual([
            "# arcterm",
            "Compact header",
            "run ab12cd34",
            "-",
            "Fork",
            "Split ›",
            "Open a tool…",
            "View ›",
            "-",
            "Close",
        ]);
    });

    it("leaves Fork out when the agent cannot fork", () => {
        expect(outline(headerMenu(facts({ fork: false })))).not.toContain("Fork");
    });
});

describe("headerMenu, the shape of every menu", () => {
    // every combination of the facts that switch rows on and off
    const FLAGS = [
        "held",
        "live",
        "drives",
        "turn",
        "ship",
        "fork",
        "splitInHeader",
        "fullscreen",
        "brainstorm",
        "canDelete",
        "mac",
        "canLink",
    ] as const;
    const links = [
        null,
        runLink({ lineage: { kind: "worker", leadName: "Lead one" }, started: [] }),
        runLink({ lineage: { kind: "worker" }, started: [] }),
        runLink({ started: [{ oid: "ab12cd34ef56", status: "running" }] }),
        runLink({ ownRunId: "ab12cd34ef56", started: [] }),
    ];
    const sections = runMenuSections({ oid: "ab12cd34ef56", status: "running" }, null, []);

    function* allFacts(): Generator<HeaderMenuFacts> {
        for (let bits = 0; bits < 1 << FLAGS.length; bits++) {
            const flags = Object.fromEntries(FLAGS.map((f, i) => [f, (bits & (1 << i)) !== 0]));
            for (const link of links) {
                for (const initiative of [null, { title: "Compact header", count: "2/3" }]) {
                    for (const phone of [null, "hand", "take"] as const) {
                        yield facts({
                            ...flags,
                            link,
                            initiative,
                            phone,
                            details: bits % 3 === 0 ? null : bits % 3 === 1,
                            runs: sections,
                            closeRuns: bits % 2 === 0 ? "Close the finished run" : null,
                            hideRuns: bits % 5 === 0 ? 1 : 0,
                        });
                    }
                }
            }
        }
    }

    it("covers every combination of the facts below (the rules after it would pass on none)", () => {
        // 12 flags, 5 links, 2 initiatives, 3 phone states
        expect([...allFacts()].length).toBe(4096 * 5 * 2 * 3);
    });

    // the facts that break a rule, as a count: a failing run prints the first one, not 120 000 expects
    function breaking(rule: (f: HeaderMenuFacts, menu: HeaderMenuEntry[]) => boolean): {
        count: number;
        first?: string;
    } {
        let count = 0;
        let first: string | undefined;
        for (const f of allFacts()) {
            if (!rule(f, headerMenu(f))) {
                count++;
                first ??= JSON.stringify(f);
            }
        }
        return { count, first };
    }

    it("has at most nine rows at the top level, the heading not counted", () => {
        const bad = breaking((_, menu) => menu.filter((e) => e.type === "row" || e.type === "submenu").length <= 9);
        expect(bad).toEqual({ count: 0, first: undefined });
    });

    it("never has an empty submenu (Split's rows are the header's) or a separator with nothing on one side", () => {
        const sound = (entries: HeaderMenuEntry[]): boolean =>
            entries.every((e, i) => {
                if (e.type === "separator") {
                    return i > 0 && i < entries.length - 1 && entries[i - 1].type !== "separator";
                }
                if (e.type === "submenu") {
                    const filled = e.id === "split" || e.rows.some((r) => r.type === "row" || r.type === "submenu");
                    return filled && sound(e.rows);
                }
                return true;
            });
        expect(breaking((_, menu) => sound(menu))).toEqual({ count: 0, first: undefined });
    });

    it("starts with the project heading, and with no live terminal is the first group only", () => {
        const bad = breaking((f, menu) => {
            const head = menu[0].type === "head" && menu[0].label === "arcterm";
            if (f.live) {
                return head;
            }
            const submenus = menu.filter((e) => e.type === "submenu").length;
            const closeRow = menu.some((e) => e.type === "row" && e.label === "Close");
            return (
                head &&
                submenus === (f.link?.click.kind === "menu" ? 1 : 0) &&
                !menu.some((e) => e.type === "separator") &&
                !closeRow
            );
        });
        expect(bad).toEqual({ count: 0, first: undefined });
    });

    it("keeps Close alone at the bottom of a live agent's menu, off only while held", () => {
        const bad = breaking((f, menu) => {
            if (!f.live) {
                return true;
            }
            const last = menu.at(-1);
            return (
                menu.at(-2)?.type === "separator" &&
                last?.type === "row" &&
                last.label === "Close" &&
                last.enabled === !f.held
            );
        });
        expect(bad).toEqual({ count: 0, first: undefined });
    });

    it("puts only a count, a run's status or 'to trash' at the right of a row", () => {
        const words = new Set(["2/3", "running", "to trash"]);
        const bad = breaking((_, menu) =>
            // the run submenu's own rows carry what runMenuSections gives them ("session", "closed")
            everyEntry(menu.filter((e) => !(e.type === "submenu" && e.id === "run"))).every(
                (e) => e.type !== "row" || e.meta == null || words.has(e.meta)
            )
        );
        expect(bad).toEqual({ count: 0, first: undefined });
    });
});
