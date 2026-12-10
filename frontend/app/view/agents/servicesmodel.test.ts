// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { RAIL_FULL_TITLE } from "./railapps";
import {
    canRestart,
    canStart,
    canStop,
    hiddenFromTree,
    serviceHeaderLine,
    serviceMenuChoices,
    serviceRowWords,
    serviceTreeWords,
    treeServiceInput,
    upFor,
    withAutostart,
} from "./servicesmodel";

const NOW = 1_800_000_000_000;

function svc(state: string, extra: Partial<ServiceStatus> = {}): ServiceStatus {
    return {
        id: extra.id ?? `svc-${state}`,
        name: extra.name ?? `svc-${state}`,
        command: "npm run dev",
        dir: "~/proj",
        project: "proj",
        state,
        autostart: true,
        ...extra,
    };
}

describe("serviceRowWords", () => {
    it("stopped by the person (off): stopped, a hollow muted dot (Start is in its menu and card)", () => {
        expect(serviceRowWords(svc("sleeping", { off: true }), NOW)).toEqual({
            words: "stopped",
            tone: "muted",
            dot: "hollow",
        });
    });

    it("sleeping: a hollow muted dot and no action", () => {
        const w = serviceRowWords(svc("sleeping"), NOW);
        expect(w).toEqual({ words: "sleeping", tone: "muted", dot: "hollow" });
        expect(w).not.toHaveProperty("action");
    });

    it("a state it does not know reads as sleeping (an old wavesrv's stopped included)", () => {
        for (const state of ["stopped", "mystery"]) {
            const w = serviceRowWords(svc(state), NOW);
            expect(w).toEqual({ words: "sleeping", tone: "muted", dot: "hollow" });
            expect(w).not.toHaveProperty("action");
        }
    });

    it("starting: pulsing", () => {
        expect(serviceRowWords(svc("starting"), NOW)).toEqual({
            words: "starting…",
            tone: "working",
            dot: "pulse",
        });
    });

    it("running: the port and no words", () => {
        expect(serviceRowWords(svc("running", { port: 8386, startedms: NOW - 8_040_000 }), NOW)).toEqual({
            words: "",
            port: ":8386",
            tone: "working",
            dot: "solid",
        });
    });

    it("elsewhere: not started by arcterm, a hollow dot, the port", () => {
        expect(serviceRowWords(svc("elsewhere", { port: 8386 }), NOW)).toEqual({
            words: "not started by arcterm",
            port: ":8386",
            tone: "working",
            dot: "hollow",
        });
    });

    it("retrying: the seconds left to the retry", () => {
        expect(serviceRowWords(svc("retrying", { retryatms: NOW + 8_000 }), NOW)).toEqual({
            words: "crashed · retry in 8s",
            tone: "error",
            dot: "solid",
        });
    });

    it("retrying: rounds a part of a second up, and never goes below 0s", () => {
        expect(serviceRowWords(svc("retrying", { retryatms: NOW + 7_200 }), NOW).words).toBe("crashed · retry in 8s");
        expect(serviceRowWords(svc("retrying", { retryatms: NOW - 500 }), NOW).words).toBe("crashed · retry in 0s");
    });

    it("crashed: the exit code and Restart", () => {
        expect(serviceRowWords(svc("crashed", { exitcode: 1 }), NOW)).toEqual({
            words: "crashed · exit 1",
            tone: "error",
            dot: "solid",
            action: "restart",
        });
    });

    it("porttaken: names the holder", () => {
        expect(serviceRowWords(svc("porttaken", { port: 8386, holder: "python3" }), NOW)).toEqual({
            words: "8386 is held by python3",
            tone: "warning",
            dot: "solid",
        });
    });

    it("porttaken: another program when no holder is known", () => {
        expect(serviceRowWords(svc("porttaken", { port: 8386 }), NOW).words).toBe("8386 is held by another program");
    });

    it("nopage: warns", () => {
        expect(serviceRowWords(svc("nopage"), NOW)).toEqual({
            words: "running, no page after 30s",
            tone: "warning",
            dot: "solid",
        });
    });
});

describe("serviceHeaderLine", () => {
    it("stopped by the person (off): it waits for Start, not for being shown", () => {
        expect(serviceHeaderLine(svc("sleeping", { off: true }), NOW)).toBe("Stopped · starts when you press Start");
    });

    it("running: the address and how long it has been up", () => {
        const s = svc("running", { port: 8386, startedms: NOW - 8_040_000 });
        expect(serviceHeaderLine(s, NOW)).toBe("Running on 127.0.0.1:8386 · up 2h 14m");
    });

    it("starting: the address it waits for", () => {
        expect(serviceHeaderLine(svc("starting", { port: 41207 }), NOW)).toBe("Starting… waiting for 127.0.0.1:41207");
    });

    it("elsewhere", () => {
        expect(serviceHeaderLine(svc("elsewhere", { port: 8386 }), NOW)).toBe(
            "Not started by arcterm · 127.0.0.1:8386"
        );
    });

    it("retrying", () => {
        expect(serviceHeaderLine(svc("retrying", { retryatms: NOW + 8_000 }), NOW)).toBe("Crashed · retry in 8s");
    });

    it("crashed", () => {
        expect(serviceHeaderLine(svc("crashed", { exitcode: 1 }), NOW)).toBe("Crashed · exit 1");
    });

    it("porttaken", () => {
        expect(serviceHeaderLine(svc("porttaken", { port: 8386, holder: "python3" }), NOW)).toBe(
            "8386 is held by python3"
        );
    });

    it("nopage", () => {
        expect(serviceHeaderLine(svc("nopage"), NOW)).toBe("Running, no page after 30s");
    });

    it("sleeping", () => {
        expect(serviceHeaderLine(svc("sleeping"), NOW)).toBe("Sleeping · starts when shown");
    });

    it("a state it does not know reads as sleeping does", () => {
        expect(serviceHeaderLine(svc("stopped"), NOW)).toBe("Sleeping · starts when shown");
        expect(serviceHeaderLine(svc("mystery"), NOW)).toBe("Sleeping · starts when shown");
    });
});

describe("upFor", () => {
    it("seconds under a minute, minutes under an hour, then hours and minutes", () => {
        expect(upFor(40_000)).toBe("40s");
        expect(upFor(300_000)).toBe("5m");
        expect(upFor(8_040_000)).toBe("2h 14m");
    });

    it("never goes negative", () => {
        expect(upFor(-5_000)).toBe("0s");
    });
});

describe("what a state offers", () => {
    const states = ["starting", "running", "elsewhere", "retrying", "crashed", "porttaken", "nopage", "sleeping"];

    it("canStop: running, starting, retrying, nopage", () => {
        expect(states.filter((st) => canStop(svc(st)))).toEqual(["starting", "running", "retrying", "nopage"]);
    });

    it("canStart: crashed, porttaken, sleeping, elsewhere (Start probes again); a stopped service is not a state", () => {
        expect(states.filter((st) => canStart(svc(st)))).toEqual(["elsewhere", "crashed", "porttaken", "sleeping"]);
        expect(canStart(svc("stopped"))).toBe(false);
    });

    it("canRestart: running, starting, retrying, nopage, crashed", () => {
        expect(states.filter((st) => canRestart(svc(st)))).toEqual([
            "starting",
            "running",
            "retrying",
            "crashed",
            "nopage",
        ]);
    });

    it("sleeping offers Start only (a shown pane starts it); no stop, no restart", () => {
        const s = svc("sleeping");
        expect(canStart(s)).toBe(true);
        expect(canStop(s)).toBe(false);
        expect(canRestart(s)).toBe(false);
    });

    it("elsewhere offers Start only", () => {
        const s = svc("elsewhere");
        expect(canStart(s)).toBe(true);
        expect(canStop(s)).toBe(false);
        expect(canRestart(s)).toBe(false);
    });
});

describe("treeServiceInput", () => {
    const ids = (list: ServiceStatus[], selected: string | null, hidden: string[] = []) =>
        treeServiceInput(list, selected, new Set(hidden)).services.map((s) => s.id);

    it("lists a service that is up or in trouble, in the order given, and not a sleeping one never opened", () => {
        const list = [
            svc("running", { id: "run" }),
            svc("sleeping", { id: "sleep" }),
            svc("crashed", { id: "crash" }),
            svc("starting", { id: "start" }),
            svc("retrying", { id: "retry" }),
            svc("porttaken", { id: "port" }),
            svc("nopage", { id: "nopage" }),
            svc("elsewhere", { id: "else" }),
        ];
        expect(ids(list, null)).toEqual(["run", "crash", "start", "retry", "port", "nopage", "else"]);
    });

    it("keeps an opened service that went to sleep on its own, selected or not", () => {
        const list = [
            svc("sleeping", { id: "a", tabid: "tab-a" }),
            svc("sleeping", { id: "b", tabid: "tab-b", off: true }),
            svc("running", { id: "c", tabid: "tab-c" }),
        ];
        expect(ids(list, null)).toEqual(["a", "b", "c"]);
        expect(ids(list, "tab-c")).toEqual(["a", "b", "c"]);
    });

    it("leaves out a hidden service, up or sleeping, unless its tab is the selected row", () => {
        const list = [
            svc("sleeping", { id: "a", tabid: "tab-a" }),
            svc("running", { id: "b", tabid: "tab-b" }),
            svc("sleeping", { id: "c", tabid: "tab-c" }),
        ];
        expect(ids(list, null, ["a", "b"])).toEqual(["c"]);
        expect(ids(list, "tab-a", ["a", "b"])).toEqual(["a", "c"]);
    });

    it("lists a hidden service in trouble, which Hide does not apply to", () => {
        const list = [
            svc("crashed", { id: "crash", tabid: "tab-x" }),
            svc("porttaken", { id: "port" }),
            svc("elsewhere", { id: "else" }),
        ];
        expect(ids(list, null, ["crash", "port", "else"])).toEqual(["crash", "port", "else"]);
    });

    it("hands projectTree the fields it reads", () => {
        const list = [svc("running", { id: "web", name: "Web", project: "loom", tabid: "tab-web" })];
        expect(treeServiceInput(list, null).services).toEqual([
            { id: "web", name: "Web", project: "loom", tabId: "tab-web" },
        ]);
    });

    it("holds every service's tab, sleeping ones too, and none for a service with no tab", () => {
        const list = [
            svc("sleeping", { id: "a", tabid: "tab-a" }),
            svc("running", { id: "b", tabid: "tab-b" }),
            svc("sleeping", { id: "c" }),
            svc("running", { id: "d" }),
        ];
        expect([...treeServiceInput(list, null).serviceTabs].sort()).toEqual(["tab-a", "tab-b"]);
    });

    it("is empty for no services", () => {
        const none = treeServiceInput([], "tab-x");
        expect(none.services).toEqual([]);
        expect(none.serviceTabs.size).toBe(0);
    });
});

describe("hiddenFromTree", () => {
    const ids = (list: ServiceStatus[], selected: string | null, hidden: string[]) =>
        hiddenFromTree(list, selected, new Set(hidden)).map((s) => s.id);

    it("is the services Hide took out of the tree, the ones treeServiceInput leaves out", () => {
        const list = [
            svc("sleeping", { id: "a", tabid: "tab-a" }),
            svc("running", { id: "b", tabid: "tab-b" }),
            svc("sleeping", { id: "c", tabid: "tab-c" }),
        ];
        expect(ids(list, null, ["a", "b"])).toEqual(["a", "b"]);
        const shown = treeServiceInput(list, null, new Set(["a", "b"])).services.map((s) => s.id);
        expect([...shown, ...ids(list, null, ["a", "b"])].sort()).toEqual(["a", "b", "c"]);
    });

    it("leaves out the selected one, which the tree lists, and one in trouble, which Hide does not apply to", () => {
        const list = [svc("sleeping", { id: "a", tabid: "tab-a" }), svc("crashed", { id: "x", tabid: "tab-x" })];
        expect(ids(list, "tab-a", ["a", "x"])).toEqual([]);
    });

    it("leaves out a sleeping one never opened: showing it again would add no row", () => {
        expect(ids([svc("sleeping", { id: "a" })], null, ["a"])).toEqual([]);
    });

    it("forgets an id with no service", () => {
        expect(ids([svc("running", { id: "b", tabid: "tab-b" })], null, ["gone", "b"])).toEqual(["b"]);
    });
});

describe("serviceMenuChoices on the rail", () => {
    const url = "http://127.0.0.1:8386/";
    const rail = (s: ServiceStatus, hidden = false) =>
        serviceMenuChoices(s, { pinned: true, railFull: false, place: "rail", hidden });

    it("has the row's Stop, Restart, browser, Keep running and Edit, without Hide or Pin (the rail has Unpin)", () => {
        expect(rail(svc("running", { url })).map((c) => c.key)).toEqual([
            "stop",
            "restart",
            "separator",
            "browser",
            "keepRunning",
            "separator",
            "edit",
        ]);
    });

    it("offers Show in the Agent tree for a hidden service", () => {
        const keys = rail(svc("sleeping", { url, tabid: "tab-a" }), true).map((c) => c.key);
        expect(keys).toEqual(["stop", "restart", "show", "separator", "browser", "keepRunning", "separator", "edit"]);
        expect(rail(svc("sleeping", { tabid: "tab-a" }), true).find((c) => c.key === "show")).toMatchObject({
            label: "Show in the Agent tree",
            enabled: true,
        });
    });

    it("the tree's menu is as before: hidden or not, no Show", () => {
        const tree = serviceMenuChoices(svc("running", { url }), { pinned: false, railFull: false, hidden: true });
        expect(tree.map((c) => c.key)).toContain("hide");
        expect(tree.map((c) => c.key)).toContain("pin");
        expect(tree.map((c) => c.key)).not.toContain("show");
    });
});

describe("serviceMenuChoices", () => {
    const open = { pinned: false, railFull: false };
    const url = "http://127.0.0.1:8386/";
    const choice = (s: ServiceStatus, key: string, o = open) => serviceMenuChoices(s, o).find((c) => c.key === key);

    it("lists Stop, Restart, the browser, Keep running, Pin and Edit, with a separator between the groups", () => {
        expect(serviceMenuChoices(svc("running", { url }), open).map((c) => c.key)).toEqual([
            "stop",
            "restart",
            "hide",
            "separator",
            "browser",
            "keepRunning",
            "pin",
            "separator",
            "edit",
        ]);
    });

    it("has no browser entry for a service with no url", () => {
        expect(choice(svc("running"), "browser")).toBeUndefined();
        expect(choice(svc("running", { url }), "browser")).toMatchObject({
            label: "Open in the browser",
            enabled: true,
        });
    });

    it("never offers Start, whatever the state", () => {
        for (const st of [
            "starting",
            "running",
            "elsewhere",
            "retrying",
            "crashed",
            "porttaken",
            "nopage",
            "sleeping",
        ]) {
            expect(serviceMenuChoices(svc(st), open).map((c) => c.key)).not.toContain("start");
        }
    });

    it("enables Stop and Restart as the state allows", () => {
        for (const st of [
            "starting",
            "running",
            "elsewhere",
            "retrying",
            "crashed",
            "porttaken",
            "nopage",
            "sleeping",
        ]) {
            expect(choice(svc(st), "stop")).toMatchObject({ label: "Stop", enabled: canStop(svc(st)) });
            expect(choice(svc(st), "restart")).toMatchObject({ label: "Restart", enabled: canRestart(svc(st)) });
        }
    });

    it("hides a sleeping one, stops and hides an up one, and keeps one in trouble", () => {
        expect(choice(svc("sleeping"), "hide")).toMatchObject({ label: "Hide", enabled: true });
        expect(choice(svc("sleeping"), "hide")).not.toHaveProperty("title");
        for (const st of ["starting", "running", "retrying", "nopage"]) {
            expect(choice(svc(st), "hide")).toMatchObject({ label: "Stop and hide", enabled: true });
        }
        for (const st of ["crashed", "porttaken", "elsewhere"]) {
            expect(choice(svc(st), "hide")).toMatchObject({ label: "Hide", enabled: false });
            expect(choice(svc(st), "hide")).toHaveProperty("title");
        }
    });

    it("checks Keep running as autostart says", () => {
        expect(choice(svc("running", { autostart: true }), "keepRunning")).toMatchObject({
            label: "Keep running",
            enabled: true,
            checked: true,
        });
        expect(choice(svc("running", { autostart: false }), "keepRunning")).toMatchObject({ checked: false });
    });

    it("pins and unpins", () => {
        expect(choice(svc("running"), "pin")).toMatchObject({ label: "Pin to the rail", enabled: true });
        expect(choice(svc("running"), "pin", { pinned: true, railFull: false })).toMatchObject({
            label: "Unpin from the rail",
            enabled: true,
        });
    });

    it("disables Pin with the full-rail title when the rail is full and the service is not on it", () => {
        const pin = choice(svc("running"), "pin", { pinned: false, railFull: true });
        expect(pin).toMatchObject({ label: "Pin to the rail", enabled: false, title: RAIL_FULL_TITLE });
    });

    it("lets a pinned service unpin from a full rail, with no title", () => {
        const pin = choice(svc("running"), "pin", { pinned: true, railFull: true });
        expect(pin).toMatchObject({ label: "Unpin from the rail", enabled: true });
        expect(pin).not.toHaveProperty("title");
    });

    it("ends with the entry for Setup → Tools", () => {
        expect(serviceMenuChoices(svc("sleeping"), open).at(-1)).toMatchObject({
            key: "edit",
            label: "Edit in Setup → Tools",
            enabled: true,
        });
    });
});

describe("withAutostart", () => {
    const entry: ToolKeywords = { command: "npm", args: "run dev", url: "http://127.0.0.1:8386", dir: "~/proj" };

    it("on writes autostart true and keeps every other key", () => {
        expect(withAutostart(entry, true)).toEqual({ ...entry, autostart: true });
    });

    it("off drops the key and keeps every other key", () => {
        expect(withAutostart({ ...entry, autostart: true }, false)).toEqual(entry);
        expect(withAutostart(entry, false)).toEqual(entry);
    });

    it("does not change the entry it is given", () => {
        const given = { ...entry, autostart: true };
        withAutostart(given, false);
        expect(given.autostart).toBe(true);
    });
});

describe("serviceTreeWords", () => {
    it("says each state in a word or two that fits the narrow tree row", () => {
        expect(serviceTreeWords(svc("elsewhere", { port: 8386 }), NOW)).toBe("external");
        expect(serviceTreeWords(svc("retrying", { retryatms: NOW + 8_000 }), NOW)).toBe("retry in 8s");
        expect(serviceTreeWords(svc("crashed", { exitcode: 1 }), NOW)).toBe("crashed");
        expect(serviceTreeWords(svc("porttaken", { port: 8386, holder: "python3" }), NOW)).toBe("port taken");
        expect(serviceTreeWords(svc("nopage"), NOW)).toBe("no page");
    });
    it("keeps the row words that are already short", () => {
        expect(serviceTreeWords(svc("starting"), NOW)).toBe("starting…");
        expect(serviceTreeWords(svc("sleeping"), NOW)).toBe("sleeping");
        expect(serviceTreeWords(svc("sleeping", { off: true }), NOW)).toBe("stopped");
        expect(serviceTreeWords(svc("running", { port: 8386 }), NOW)).toBe("");
    });
});
