// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// moveFolds on fake elements: what it reads and writes, and in which order. The elements keep a log of every style write
// and every box read; the springs are fakes the test settles (or stops, as motion's stop() does: `finished` never settles).

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { moveFolds, type FoldMember } from "./chatfoldrun";

interface Anim {
    el: unknown;
    prop: string;
    from: number;
    to: number;
    settle: () => void;
}
const h = vi.hoisted(() => ({ anims: [] as Anim[] }));

vi.mock("@/app/element/stylerun", () => ({
    animateStyle: (el: unknown, prop: string, from: number, to: number) => {
        let settle = () => {};
        const finished = new Promise<void>((resolve) => {
            settle = () => resolve();
        });
        h.anims.push({ el, prop, from, to, settle });
        return { complete: () => settle(), stop: () => {}, finished };
    },
}));

type Op = { kind: "write"; id: number; prop: string; value: string } | { kind: "rect"; id: number } | { kind: "view" };
const log: Op[] = [];

const CSS_NAME: Record<string, string> = { marginTop: "margin-top" };
const CAMEL_NAME: Record<string, string> = { "margin-top": "marginTop" };

// an element's inline style: every write goes to the log, by its CSS name
function fakeStyle(id: number) {
    const values: Record<string, string> = {};
    return new Proxy(values, {
        get: (t, prop: string) =>
            prop === "removeProperty"
                ? (name: string) => {
                      log.push({ kind: "write", id, prop: name, value: "" });
                      delete t[CAMEL_NAME[name] ?? name];
                  }
                : (t[prop] ?? ""),
        set: (t, prop: string, value: string) => {
            log.push({ kind: "write", id, prop: CSS_NAME[prop] ?? prop, value });
            t[prop] = value;
            return true;
        },
    });
}

const GAP = 8;
const VIEW = { top: 0, bottom: 800 };

// A member of `full` px at `top` in the open layout, hidden (its fold is closed): it has no box while it is display: none,
// and the height written to it while it moves is its box's height
function fakeMember(id: number, top: number, full = 60, shut = false): FoldMember {
    const style = fakeStyle(id);
    style.display = "none";
    const el = {
        style,
        getBoundingClientRect: () => {
            log.push({ kind: "rect", id });
            if (style.display === "none") {
                return { top: 0, bottom: 0, height: 0 };
            }
            const height = style.height !== "" ? parseFloat(style.height) : full;
            return { top, bottom: top + height, height };
        },
    } as unknown as HTMLElement;
    return { el, shut, gap: GAP, run: { current: null } };
}

// a fold of `n` members of 60 px, the first at `top`
function fold(n: number, top: number): FoldMember[] {
    return Array.from({ length: n }, (_, i) => fakeMember(i, top + i * 60));
}

const readView = vi.fn(() => {
    log.push({ kind: "view" });
    return VIEW;
});

// the writes of one display value, with where they stand in the log
const displayWrites = (value: string) =>
    log.flatMap((op, at) => (op.kind === "write" && op.prop === "display" && op.value === value ? [{ op, at }] : []));
// the positions of the members that have a spring on them
const movers = (members: FoldMember[]) => members.flatMap((m, i) => (h.anims.some((a) => a.el === m.el) ? [i] : []));
const range = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => from + i);
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
// the springs of one member, all three settled
const settle = (m: FoldMember) => h.anims.filter((a) => a.el === m.el).forEach((a) => a.settle());

beforeEach(() => {
    log.length = 0;
    h.anims.length = 0;
    readView.mockClear();
    // readFoldFrom reads the style the element holds now
    vi.stubGlobal("getComputedStyle", (el: { style: Record<string, string> }) => ({
        opacity: el.style.opacity === "" ? "1" : el.style.opacity,
        marginTop: el.style.marginTop === "" ? "0px" : el.style.marginTop,
    }));
});
afterEach(() => {
    vi.unstubAllGlobals();
});

// the members that move when 100 of them open under a line near the top of an 800 px view: those that start above 1120
const NEAR = 18;
const open = (members: FoldMember[]) => {
    log.length = 0;
    moveFolds(members, readView);
};

describe("moveFolds: reading", () => {
    it("reads no layout for no member", () => {
        moveFolds([], readView);
        expect(readView).not.toHaveBeenCalled();
        expect(log).toEqual([]);
    });

    it("reads every box after the members are drawn and before the first height write", () => {
        const members = fold(100, 60);
        open(members);
        const rects = log.flatMap((op, at) => (op.kind === "rect" ? [at] : []));
        const heights = log.flatMap((op, at) => (op.kind === "write" && op.prop === "height" ? [at] : []));
        const draws = displayWrites("").map(({ at }) => at);
        expect(rects).toHaveLength(100);
        expect(draws).toHaveLength(100);
        expect(heights.length).toBeGreaterThan(0);
        expect(Math.max(...draws)).toBeLessThan(rects[0]);
        expect(rects[rects.length - 1]).toBeLessThan(Math.min(...heights));
        // one reading: nothing but reads between the first box and the last
        expect(log.slice(rects[0], rects[rects.length - 1] + 1).every((op) => op.kind === "rect")).toBe(true);
        // and the view is read with every member drawn
        const view = log.findIndex((op) => op.kind === "view");
        expect(view).toBeGreaterThan(Math.max(...draws));
        expect(view).toBeLessThan(rects[0]);
    });

    it("reads where a member in motion is before it writes anything", () => {
        const members = fold(3, 60);
        open(members);
        for (const m of members) {
            m.el.style.height = "25px";
            m.el.style.opacity = "0.4";
            m.el.style.marginTop = "-3px";
        }
        log.length = 0;
        moveFolds(
            members.map((m) => ({ ...m, shut: true })),
            readView
        );
        const firstWrite = log.findIndex((op) => op.kind === "write");
        const rects = log.flatMap((op, at) => (op.kind === "rect" ? [at] : []));
        // each member is read once for where it is (its height) and once for its box
        expect(rects).toHaveLength(6);
        expect(rects.slice(0, 3).every((at) => at < firstWrite)).toBe(true);
    });
});

describe("moveFolds: a fold opening", () => {
    it("moves the members near the view and hides the others until the last mover is over", async () => {
        const members = fold(100, 60);
        open(members);
        expect(movers(members)).toEqual(range(0, NEAR));
        // a mover starts at nothing, its gap taken back and invisible
        const first = h.anims.filter((a) => a.el === members[0].el);
        expect(first.map((a) => [a.prop, a.from, a.to])).toEqual([
            ["height", 0, 60],
            ["margin-top", -GAP, 0],
            ["opacity", 0, 1],
        ]);
        for (const m of members.slice(NEAR)) {
            expect(m.el.style.display).toBe("none");
        }
        // all but the last mover over: the others are still hidden
        for (const m of members.slice(0, NEAR - 1)) {
            settle(m);
        }
        await flush();
        for (const m of members.slice(NEAR)) {
            expect(m.el.style.display).toBe("none");
        }
        settle(members[NEAR - 1]);
        await flush();
        // drawn once, when the last mover is over
        for (const [i, m] of members.slice(NEAR).entries()) {
            expect(m.el.style.display).toBe("");
            const writes = log.filter((op) => op.kind === "write" && op.id === NEAR + i && op.prop === "display");
            expect(writes.map((op) => op.kind === "write" && op.value)).toEqual(["", "none", ""]);
        }
    });

    it("leaves every member at rest: no inline height, margin-top, opacity, overflow or display", async () => {
        const members = fold(100, 60);
        open(members);
        members.slice(0, NEAR).forEach(settle);
        await flush();
        for (const m of members) {
            for (const prop of ["height", "marginTop", "opacity", "overflow", "display"]) {
                expect(m.el.style[prop as "height"]).toBe("");
            }
            expect(m.run.current?.over ?? true).toBe(true);
        }
    });

    it("releases the waiting members when the last mover is stopped, though its springs never settle", async () => {
        const members = fold(100, 60);
        open(members);
        for (const m of members.slice(0, NEAR - 1)) {
            m.run.current!.stop();
        }
        expect(members[NEAR].el.style.display).toBe("none");
        members[NEAR - 1].run.current!.stop();
        // no spring settled: nothing but the stop told that the movers are over
        await flush();
        for (const m of members.slice(NEAR)) {
            expect(m.el.style.display).toBe("");
        }
    });

    it("does not write to a waiting member that was let go (unmounted)", async () => {
        const members = fold(100, 60);
        open(members);
        members[50].run.current!.stop();
        const from = log.length;
        members.slice(0, NEAR).forEach(settle);
        await flush();
        expect(members[50].el.style.display).toBe("none");
        expect(log.slice(from).some((op) => op.kind === "write" && op.id === 50)).toBe(false);
        expect(members[51].el.style.display).toBe("");
    });

    it("draws every member at once when none is near the view, and none waits", () => {
        const members = fold(10, 5000);
        open(members);
        expect(h.anims).toHaveLength(0);
        for (const m of members) {
            expect(m.el.style.display).toBe("");
            expect(m.run.current).toBeNull();
        }
    });
});

describe("moveFolds: a fold closing", () => {
    // a fold that is open at rest: drawn, no motion on it
    const opened = (n: number, top: number) => {
        const members = fold(n, top);
        for (const m of members) {
            m.el.style.display = "";
        }
        return members.map((m) => ({ ...m, shut: true }));
    };

    it("moves the members in the view, takes the others away at once and leaves the members at rest, closed", async () => {
        const members = opened(100, 60);
        open(members);
        // those that start above 800
        expect(movers(members)).toEqual(range(0, 13));
        expect(h.anims.filter((a) => a.el === members[0].el).map((a) => [a.prop, a.from, a.to])).toEqual([
            ["height", 60, 0],
            ["margin-top", 0, -GAP],
            ["opacity", 1, 0],
        ]);
        for (const m of members.slice(13)) {
            expect(m.el.style.display).toBe("none");
        }
        members.slice(0, 13).forEach(settle);
        await flush();
        for (const m of members) {
            expect(m.el.style.display).toBe("none");
            for (const prop of ["height", "marginTop", "opacity", "overflow"]) {
                expect(m.el.style[prop as "height"]).toBe("");
            }
        }
    });
});

describe("moveFolds: a press that reverses a fold mid-opening", () => {
    it("draws none of the waiting members and moves the near ones on from where they were", async () => {
        const members = fold(100, 60);
        open(members);
        // the springs got part-way
        for (const m of members.slice(0, NEAR)) {
            m.el.style.height = "25px";
            m.el.style.opacity = "0.4";
            m.el.style.marginTop = "-3px";
        }
        h.anims.length = 0;
        log.length = 0;
        moveFolds(
            members.map((m) => ({ ...m, shut: true })),
            readView
        );
        // none of the waiting members was drawn, for the measuring or at the end
        expect(displayWrites("").some(({ op }) => op.kind === "write" && op.id >= NEAR)).toBe(false);
        for (const m of members.slice(NEAR)) {
            expect(m.el.style.display).toBe("none");
            expect(m.run.current).toBeNull();
        }
        // the members in the view go on from where they were: not from their rest, not from nothing
        expect(h.anims.filter((a) => a.el === members[0].el).map((a) => [a.prop, a.from, a.to])).toEqual([
            ["height", 25, 0],
            ["margin-top", -3, -GAP],
            ["opacity", 0.4, 0],
        ]);
        // the near ones out of the view are gone at once
        expect(h.anims.some((a) => a.el === members[13].el)).toBe(false);
        expect(members[13].el.style.display).toBe("none");
        // and the springs the opening left, never settling, release nobody
        await flush();
        for (const m of members.slice(NEAR)) {
            expect(m.el.style.display).toBe("none");
        }
        members.slice(0, 13).forEach(settle);
        await flush();
        expect(members.every((m) => m.el.style.display === "none")).toBe(true);
    });
});
