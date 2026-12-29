import { describe, expect, it } from "vitest";
import { addPage, dayGroup, groupByDay, manageNotice, menuItems, routeOf, sessionMeta } from "./static/managemodel.js";

const HOUR = 3600 * 1000;
// local noon, so the day edges hold in any time zone
const NOW = new Date(2026, 11, 30, 12, 0, 0).getTime();

describe("menuItems", () => {
    it("offers Sleep to an agent that is awake and Wake to one asleep", () => {
        expect(menuItems({ state: "idle" }).map((i) => i.key)).toEqual(["rename", "sleep", "close"]);
        expect(menuItems({ state: "asleep" }).map((i) => i.key)).toEqual(["rename", "wake", "close"]);
    });

    it("asks before Close", () => {
        expect(menuItems({ state: "idle" }).at(-1)).toMatchObject({ key: "close", asks: true, danger: true });
    });
});

describe("manageNotice", () => {
    it("quotes the refusal, with one full stop", () => {
        expect(manageNotice(409, { reason: "it is in the middle of a turn" })).toBe(
            "Not done: it is in the middle of a turn."
        );
        expect(manageNotice(409, { reason: "It has work left." })).toBe("Not done: It has work left.");
    });

    it("words a gone agent, a server error and no answer", () => {
        expect(manageNotice(410, null)).toBe("Not done: it is no longer on this computer.");
        expect(manageNotice(500, { reason: "x" })).toBe("Not done: arcterm answered 500.");
        expect(manageNotice(null, null)).toBe("Not done: arcterm is not reachable.");
    });
});

describe("routeOf", () => {
    it("reads an agent, a past conversation and the history", () => {
        expect(routeOf("#agent/a%2Fb")).toEqual({ kind: "agent", tab: "a/b" });
        expect(routeOf("#session/s1")).toEqual({ kind: "session", id: "s1" });
        expect(routeOf("#history")).toEqual({ kind: "history" });
    });

    it("is null for anything else", () => {
        for (const hash of ["", undefined, "#agent/", "#other/x", "#agent/%E0%A4%A"]) {
            expect(routeOf(hash)).toBeNull();
        }
    });
});

describe("the history's days", () => {
    it("names the day a conversation was last used", () => {
        expect(dayGroup(NOW - HOUR, NOW)).toBe("Today");
        expect(dayGroup(NOW - 13 * HOUR, NOW)).toBe("Yesterday");
        expect(dayGroup(NOW - 3 * 24 * HOUR, NOW)).toBe("This week");
        expect(dayGroup(NOW - 9 * 24 * HOUR, NOW)).toBe("Earlier");
    });

    it("groups rows in the order they came", () => {
        const rows = [1, 2, 20].map((h) => ({ id: String(h), lastactive: NOW - h * HOUR }));
        expect(groupByDay(rows, NOW).map((g) => [g.title, g.rows.length])).toEqual([
            ["Today", 2],
            ["Yesterday", 1],
        ]);
    });
});

describe("addPage", () => {
    it("lists a conversation that moved between two pages once", () => {
        const rows = addPage([{ id: "a" }, { id: "b" }], { sessions: [{ id: "b" }, { id: "c" }] });
        expect(rows.map((r) => r.id)).toEqual(["a", "b", "c"]);
        expect(addPage([{ id: "a" }], null)).toHaveLength(1);
    });
});

describe("sessionMeta", () => {
    it("says the project and how long ago, or that an agent has it open", () => {
        expect(sessionMeta({ project: "arc", lastactive: NOW - 2 * HOUR }, NOW)).toBe("arc · 2h ago");
        expect(sessionMeta({ project: "arc", lastactive: NOW, tab: "t" }, NOW)).toBe("arc · open now");
        expect(sessionMeta({ project: "", lastactive: 0 }, NOW)).toBe("");
    });
});
