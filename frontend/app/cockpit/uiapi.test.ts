// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import type { CommandItem } from "@/app/cockpit/palette-commands";
import type { SurfaceKey } from "@/app/view/agents/agents";
import { parseAddress } from "@/app/view/jarvis/address";
import { describe, expect, it } from "vitest";
import {
    brainstormCloseVerdict,
    BUSY_POLL_MS,
    BUSY_WAIT_MS,
    callerName,
    closeSelfText,
    isBusy,
    parseSurfaceAddress,
    resolveAction,
    revealError,
    revealLeavesTrail,
    revealWaitsForUser,
    selectionFor,
    surfaceRevealAction,
    toUiActions,
    USER_IDLE_MS,
    waitUntilIdle,
    type SelectionSnapshot,
} from "./uiapi";

const empty: SelectionSnapshot = {
    focusId: undefined,
    subject: null,
    activeRunIds: {},
    peekRecordId: null,
};

const item = (key: string, over: Partial<CommandItem> = {}): CommandItem => ({
    key,
    title: key,
    group: "Global",
    run: () => {},
    ...over,
});

describe("selectionFor", () => {
    it("reports the focused terminal on the Agent surface", () => {
        expect(selectionFor("agent", { ...empty, focusId: "t1" })).toEqual(["agent:t1"]);
        expect(selectionFor("agent", empty)).toEqual([]);
    });

    it("reports a jarvis channel subject with its own active run", () => {
        const s = { ...empty, subject: { kind: "channel", id: "c1" }, activeRunIds: { c1: "r1", c2: "r9" } };
        expect(selectionFor("jarvis", s)).toEqual(["channel:c1", "run:r1"]);
    });

    it("reports a channel with no active run as the channel alone", () => {
        expect(selectionFor("jarvis", { ...empty, subject: { kind: "channel", id: "c1" } })).toEqual(["channel:c1"]);
    });

    it("reports effort and dossier subjects in the address dialect", () => {
        expect(selectionFor("jarvis", { ...empty, subject: { kind: "effort", id: "e1" } })).toEqual(["effort:e1"]);
        expect(selectionFor("jarvis", { ...empty, subject: { kind: "dossier", id: "d1" } })).toEqual(["task:d1"]);
    });

    it("omits subjects that have no address", () => {
        expect(selectionFor("jarvis", { ...empty, subject: { kind: "briefing", id: "x" } })).toEqual([]);
    });

    it("adds an open record peek, once", () => {
        expect(selectionFor("jarvis", { ...empty, peekRecordId: "d2" })).toEqual(["task:d2"]);
        const same = { ...empty, subject: { kind: "dossier", id: "d1" }, peekRecordId: "d1" };
        expect(selectionFor("jarvis", same)).toEqual(["task:d1"]);
    });

    it("reports nothing for the removed Radar surface, whatever a stale snapshot still holds", () => {
        const stale = { ...empty, radarReportId: "rr1" } as SelectionSnapshot;
        expect(selectionFor("radar" as string as SurfaceKey, stale)).toEqual([]);
    });

    it("reports nothing on surfaces without an addressed selection, whatever else is set", () => {
        const s = { ...empty, focusId: "t1" };
        expect(selectionFor("usage", s)).toEqual([]);
        expect(selectionFor("cockpit", s)).toEqual([]);
    });
});

describe("toUiActions", () => {
    it("maps palette items to the wire shape, carrying destructive only when set", () => {
        expect(toUiActions([item("a", { title: "Do A", group: "G" }), item("b", { destructive: true })])).toEqual([
            { id: "a", label: "Do A", group: "G" },
            { id: "b", label: "b", group: "Global", destructive: true },
        ]);
    });
});

describe("resolveAction", () => {
    it("finds an available action by id", () => {
        const r = resolveAction([item("a"), item("b")], "b", "usage");
        expect("item" in r && r.item.key).toBe("b");
    });

    it("rejects an id that is not available now, pointing at the actions list", () => {
        const r = resolveAction([item("a")], "code:save", "usage");
        expect("error" in r && r.error).toBe(
            '"code:save" is not an available action on usage right now; see wsh ui actions'
        );
    });
});

describe("parseSurfaceAddress", () => {
    it("is null for a non-surface address, leaving it to the shared router", () => {
        expect(parseSurfaceAddress("run:r1")).toBeNull();
    });

    it("accepts rail surfaces, setup and settings", () => {
        expect(parseSurfaceAddress("surface:usage")).toEqual({ surface: "usage" });
        expect(parseSurfaceAddress("surface:setup")).toEqual({ surface: "setup" });
        expect(parseSurfaceAddress("surface:settings")).toEqual({ surface: "settings" });
    });

    it("rejects an unknown surface and lists the valid ones", () => {
        const r = parseSurfaceAddress("surface:nope");
        expect(r != null && "error" in r && r.error).toMatch(/^unknown surface "nope"; one of cockpit, /);
    });

    it("refuses surface:radar as an unknown surface, not a blank one", () => {
        const r = parseSurfaceAddress("surface:radar");
        expect(r != null && "error" in r && r.error).toMatch(/^unknown surface "radar"; one of cockpit, /);
        expect(r != null && "error" in r && r.error).not.toMatch(/radar.*radar/);
    });

    it("refuses a radarreport: address as unsupported", () => {
        expect(parseAddress("radarreport:rr1").kind).toBe("unsupported");
        expect(parseAddress("radarreport:rr1", { anchor: "f1" }).kind).toBe("unsupported");
    });

    it("takes surface:library to Library plain, on the tab it was left on", () => {
        expect(parseSurfaceAddress("surface:library")).toEqual({ surface: "library" });
    });

    it("takes surface:history, and its old name sessions, to Library's Conversations tab", () => {
        expect(parseSurfaceAddress("surface:history")).toEqual({ surface: "library", tab: "conversations" });
        expect(parseSurfaceAddress("surface:sessions")).toEqual({ surface: "library", tab: "conversations" });
    });

    it("takes surface:canvases and surface:boards to their Library tabs", () => {
        expect(parseSurfaceAddress("surface:canvases")).toEqual({ surface: "library", tab: "canvases" });
        expect(parseSurfaceAddress("surface:boards")).toEqual({ surface: "library", tab: "boards" });
    });

    it("takes surface:councils to Conversations, with the Council chip asked for", () => {
        expect(parseSurfaceAddress("surface:councils")).toEqual({
            surface: "library",
            tab: "conversations",
            councils: true,
        });
    });

    it("lists the names that open a Library tab among the valid surfaces in its error, councils no longer a tab", () => {
        const r = parseSurfaceAddress("surface:nope");
        expect(r != null && "error" in r && r.error).toMatch(
            /, files, library, study, setup, settings, history, canvases, boards$/
        );
    });
});

describe("surfaceRevealAction", () => {
    // what handle_uireveal does with a parsed surface address, said apart from the stores it acts on
    const action = (address: string) => {
        const target = parseSurfaceAddress(address);
        if (target == null || "error" in target) {
            throw new Error(`${address} is not a surface address`);
        }
        return surfaceRevealAction(target);
    };

    it("opens Conversations with the Council chip for surface:councils", () => {
        expect(action("surface:councils")).toEqual({ kind: "councils" });
    });

    it("opens Library on the tab for a tab address", () => {
        expect(action("surface:boards")).toEqual({ kind: "library", tab: "boards" });
        expect(action("surface:canvases")).toEqual({ kind: "library", tab: "canvases" });
        expect(action("surface:history")).toEqual({ kind: "library", tab: "conversations" });
    });

    it("switches the surface for any other surface address", () => {
        expect(action("surface:library")).toEqual({ kind: "surface", surface: "library" });
        expect(action("surface:jarvis")).toEqual({ kind: "surface", surface: "jarvis" });
    });
});

describe("revealError", () => {
    it("names a superseded landing for what it is", () => {
        expect(revealError("run:r1", "superseded", "")).toBe("superseded by a newer navigation");
    });

    it("points an unsupported address at the grammar", () => {
        expect(revealError("bogus", "unsupported", "This item can't be opened")).toBe(
            'unsupported address "bogus"; see wsh ui reveal --help'
        );
    });

    it("passes the router's own message through otherwise", () => {
        expect(revealError("run:r1", "unavailable", "That run no longer exists")).toBe("That run no longer exists");
    });
});

describe("isBusy", () => {
    it("is busy just inside the idle window and idle at its edge", () => {
        expect(isBusy(10_000, 10_000 - USER_IDLE_MS + 1, false)).toBe(true);
        expect(isBusy(10_000, 10_000 - USER_IDLE_MS, false)).toBe(false);
    });

    it("is busy whenever a modal is open", () => {
        expect(isBusy(10_000, 0, true)).toBe(true);
    });
});

function fakeClock(start: number) {
    let t = start;
    return {
        now: () => t,
        sleep: async (ms: number) => {
            t += ms;
        },
    };
}

describe("waitUntilIdle", () => {
    it("returns at once when the user is idle", async () => {
        const c = fakeClock(10_000);
        expect(await waitUntilIdle({ ...c, lastKeyTs: () => 0, modalOpen: () => false })).toBe(true);
        expect(c.now()).toBe(10_000);
    });

    it("waits out a recent keystroke, then proceeds", async () => {
        const c = fakeClock(10_000);
        expect(await waitUntilIdle({ ...c, lastKeyTs: () => 10_000, modalOpen: () => false })).toBe(true);
        expect(c.now()).toBeGreaterThanOrEqual(10_000 + USER_IDLE_MS);
        expect(c.now()).toBeLessThan(10_000 + USER_IDLE_MS + BUSY_POLL_MS);
    });

    it("gives up after BUSY_WAIT_MS while a modal stays open", async () => {
        const c = fakeClock(10_000);
        expect(await waitUntilIdle({ ...c, lastKeyTs: () => 0, modalOpen: () => true })).toBe(false);
        expect(c.now()).toBeGreaterThanOrEqual(10_000 + BUSY_WAIT_MS);
    });
});

describe("revealWaitsForUser", () => {
    it("lets an agent attach its canvas while the user is busy", () => {
        expect(revealWaitsForUser("canvas:dag-activity-rail", "b1")).toBe(false);
        expect(revealWaitsForUser("canvas:t/States", "b1")).toBe(false);
    });

    it("lets an agent attach its brainstorm while the user is busy", () => {
        expect(revealWaitsForUser("brainstorm:consumer-lag-alerts", "b1")).toBe(false);
    });

    it("waits when the reveal moves the user", () => {
        // with no caller a canvas or brainstorm reveal jumps to the agent that has it open
        expect(revealWaitsForUser("canvas:dag-activity-rail", undefined)).toBe(true);
        expect(revealWaitsForUser("brainstorm:consumer-lag-alerts", undefined)).toBe(true);
        expect(revealWaitsForUser("run:abc", "b1")).toBe(true);
        expect(revealWaitsForUser("surface:files", "b1")).toBe(true);
    });
});

describe("revealLeavesTrail", () => {
    it("announces a canvas the caller did not have attached", () => {
        expect(revealLeavesTrail("canvas:t", {})).toBe(true);
        expect(revealLeavesTrail("canvas:t", { canvas: "other" })).toBe(true);
    });

    it("stays quiet when the caller reveals the canvas it already has", () => {
        expect(revealLeavesTrail("canvas:t", { canvas: "t" })).toBe(false);
        expect(revealLeavesTrail("canvas:t/States", { canvas: "t" })).toBe(false);
    });

    it("announces a brainstorm the caller did not have attached", () => {
        expect(revealLeavesTrail("brainstorm:t", {})).toBe(true);
        expect(revealLeavesTrail("brainstorm:t", { brainstorm: "other" })).toBe(true);
        // a canvas of the same name is not the brainstorm
        expect(revealLeavesTrail("brainstorm:t", { canvas: "t" })).toBe(true);
    });

    it("stays quiet when the caller reveals the brainstorm it already has", () => {
        expect(revealLeavesTrail("brainstorm:t", { brainstorm: "t" })).toBe(false);
    });

    it("announces every other move", () => {
        expect(revealLeavesTrail("run:t", { canvas: "t", brainstorm: "t" })).toBe(true);
        expect(revealLeavesTrail("agent:t", { canvas: "t", brainstorm: "t" })).toBe(true);
    });
});

describe("callerName", () => {
    const roster = [{ blockId: "b1", name: "claude · waveterm" }];

    it("names the calling agent by its block", () => {
        expect(callerName(roster, "b1")).toBe("claude · waveterm");
    });

    it("falls back when the caller is unknown or absent", () => {
        expect(callerName(roster, "zz")).toBe("An agent");
        expect(callerName(roster, undefined)).toBe("An agent");
    });
});

describe("brainstormCloseVerdict", () => {
    const attached = { topic: "lag", path: "C:\\p\\.superpowers\\brainstorm\\lag\\brainstorm.json" };

    it("closes the brainstorm the caller has attached, the path compared as a path", () => {
        expect(brainstormCloseVerdict(attached, "C:/p/.superpowers/brainstorm/lag/brainstorm.json")).toEqual({
            kind: "close",
            topic: "lag",
            message: "Closed the brainstorm lag. The file stays; writing it again reopens the pane.",
        });
    });

    it("refuses a path naming another brainstorm", () => {
        const v = brainstormCloseVerdict(attached, "C:/p/.superpowers/brainstorm/other/brainstorm.json");
        expect(v.kind).toBe("error");
        expect(v.message).toContain("not C:/p/.superpowers/brainstorm/other/brainstorm.json");
    });

    it("has nothing to do with none attached, which is no failure", () => {
        expect(brainstormCloseVerdict(null, "C:/p/x/brainstorm.json").kind).toBe("none");
    });
});

describe("closeSelfText", () => {
    it("names the route the close came by, and the reopen chord", () => {
        expect(closeSelfText("Docker", "endconversation").toast).toBe(
            "Docker ended its conversation and closed · {Mod:Shift:t} reopens it"
        );
        expect(closeSelfText("Docker", "command").toast).toBe("Docker closed itself · {Mod:Shift:t} reopens it");
    });
    it("tells the agent its conversation is kept", () => {
        expect(closeSelfText("Docker", "command").reply).toContain("stays in Library");
    });
});
