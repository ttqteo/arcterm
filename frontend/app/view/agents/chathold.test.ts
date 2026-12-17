// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { holdScroll, noteHold } from "./chathold";

// The test runs in node, so the page is a model: rows stacked in a column, the scroller's box at BOX_TOP on the screen and
// VIEW layout px tall, showing the page from `scrollTop`. `scale` shrinks what is drawn (a bubble's window opening): a screen
// distance times it is the layout distance. A row a closed fold hides has no height and no rects; one that left the page has
// no rects either.
const BOX_TOP = 100;
const VIEW = 400;

interface FakeRow {
    name: string;
    height: number;
    drawn: boolean;
    onPage: boolean;
    previousElementSibling: FakeRow | null;
    hasAttribute: (attr: string) => boolean;
    getClientRects: () => { length: number };
    getBoundingClientRect: () => { top: number; bottom: number };
}

interface Spec {
    name: string;
    height?: number;
    drawn?: boolean;
}

function makePage(specs: Spec[], scrollTop: number, scale = 1) {
    const state = { rows: [] as FakeRow[], scrollTop };
    // where a row starts on the page, in layout px
    const pageY = (row: FakeRow): number => {
        let y = 0;
        for (const r of state.rows) {
            if (r === row) {
                return y;
            }
            y += r.drawn ? r.height : 0;
        }
        return y;
    };
    const make = (spec: Spec): FakeRow => {
        const row: FakeRow = {
            name: spec.name,
            height: spec.height ?? 100,
            drawn: spec.drawn ?? true,
            onPage: true,
            get previousElementSibling() {
                const at = state.rows.indexOf(row);
                return at > 0 ? state.rows[at - 1] : null;
            },
            hasAttribute: (attr) => attr === "data-chat-item",
            getClientRects: () => ({ length: row.drawn && row.onPage ? 1 : 0 }),
            getBoundingClientRect: () => {
                if (!row.drawn || !row.onPage) {
                    return { top: 0, bottom: 0 };
                }
                const top = BOX_TOP + (pageY(row) - state.scrollTop) / scale;
                return { top, bottom: top + row.height / scale };
            },
        };
        return row;
    };
    state.rows = specs.map(make);
    const scroller = {
        get scrollTop() {
            return state.scrollTop;
        },
        set scrollTop(v: number) {
            state.scrollTop = v;
        },
        get scrollHeight() {
            return state.rows.reduce((sum, r) => sum + (r.drawn ? r.height : 0), 0);
        },
        offsetHeight: VIEW,
        getBoundingClientRect: () => ({ top: BOX_TOP, bottom: BOX_TOP + VIEW / scale, height: VIEW / scale }),
    };
    const root = { querySelectorAll: () => state.rows.filter((r) => r.onPage) };
    return {
        scroller: scroller as unknown as HTMLElement,
        root: root as unknown as HTMLElement,
        row: (name: string): FakeRow => state.rows.find((r) => r.name === name)!,
        scrollTop: () => state.scrollTop,
        height: () => scroller.scrollHeight,
        // where a row's top is on the screen now
        screenTop: (row: FakeRow) => row.getBoundingClientRect().top,
        putInFront: (...more: Spec[]) => {
            state.rows = [...more.map(make), ...state.rows];
        },
        append: (...more: Spec[]) => {
            state.rows = [...state.rows, ...more.map(make)];
        },
        // the row leaves the page and another element stands in its place
        replace: (name: string, next: Spec) => {
            const at = state.rows.findIndex((r) => r.name === name);
            state.rows[at].onPage = false;
            state.rows[at] = make(next);
        },
    };
}

const ten = (): Spec[] => Array.from({ length: 10 }, (_, i) => ({ name: `a${i}` }));
const nameOf = (row: HTMLElement) => (row as unknown as FakeRow).name;

describe("noteHold", () => {
    it("notes the drawn rows from the head of the view to its foot, with the scroll, the height and `first`", () => {
        // a5 starts at 500 and is cut by 30; the view ends at 930, where a9 (900) is still in
        const page = makePage(ten(), 530);
        const hold = noteHold(page.scroller, page.root, 7);
        expect(hold.rows.map((r) => nameOf(r.row))).toEqual(["a5", "a6", "a7", "a8", "a9"]);
        expect(hold.rows.map((r) => r.top)).toEqual([-30, 70, 170, 270, 370]);
        expect({ top: hold.top, height: hold.height, first: hold.first }).toEqual({ top: 530, height: 1000, first: 7 });
    });

    it("does not note a hidden row at the head of the view, nor one between the others", () => {
        const page = makePage(
            [
                { name: "h0", drawn: false },
                { name: "a1" },
                { name: "h2", drawn: false },
                { name: "a3" },
                { name: "a4" },
            ],
            0
        );
        const hold = noteHold(page.scroller, page.root, undefined);
        expect(hold.rows.map((r) => nameOf(r.row))).toEqual(["a1", "a3", "a4"]);
        expect(hold.first).toBeUndefined();
    });

    it("reads a scaled scroller's distances in layout px (layoutPerScreenPx)", () => {
        // drawn half as tall as it is laid out: 15 screen px are 30 layout px
        const page = makePage(ten(), 530, 2);
        const hold = noteHold(page.scroller, page.root, 0);
        expect(hold.rows[0].top).toBe(-30);
        expect(hold.rows[1].top).toBe(70);
        // and the foot of the view is the box's, drawn: a row starting at 930 layout px is past it
        expect(hold.rows.map((r) => nameOf(r.row))).toEqual(["a5", "a6", "a7", "a8", "a9"]);
    });

    it("notes nothing of a conversation with no row drawn", () => {
        const page = makePage([{ name: "h", drawn: false }], 0);
        expect(noteHold(page.scroller, page.root, 0).rows).toEqual([]);
    });
});

describe("holdScroll", () => {
    it("puts the row that headed the view back at its top when rows were put in front", () => {
        const page = makePage(ten(), 530);
        const head = page.row("a5");
        const before = page.screenTop(head);
        const hold = noteHold(page.scroller, page.root, 7);
        page.putInFront({ name: "b0" }, { name: "b1", height: 120 }, { name: "b2", height: 80 });
        expect(page.screenTop(head)).toBe(before + 300);
        holdScroll(page.scroller, hold);
        expect(page.screenTop(head)).toBe(before);
        expect(page.scrollTop()).toBe(830);
    });

    it("holds the same scroll when the page also grew below the row (a turn landed, a stretch went on opening)", () => {
        const page = makePage(ten(), 530);
        const head = page.row("a5");
        const before = page.screenTop(head);
        const hold = noteHold(page.scroller, page.root, 7);
        page.putInFront({ name: "b0", height: 300 });
        page.row("a8").height += 250; // a stretch still opening, below the head
        page.append({ name: "late", height: 90 }); // a turn landing at the end
        holdScroll(page.scroller, hold);
        expect(page.screenTop(head)).toBe(before);
        expect(page.scrollTop()).toBe(830);
    });

    it("holds the next noted row when the one that headed the view is gone", () => {
        const page = makePage(ten(), 530);
        const next = page.row("a6");
        const before = page.screenTop(next);
        const hold = noteHold(page.scroller, page.root, 7);
        page.putInFront({ name: "b0", height: 300 });
        // the turn it was in was merged into a whole one: another element, another height
        page.replace("a5", { name: "a5-again", height: 160 });
        holdScroll(page.scroller, hold);
        expect(page.screenTop(next)).toBe(before);
        expect(page.scrollTop()).toBe(890);
    });

    it("passes over a noted row that is hidden now", () => {
        const page = makePage(ten(), 530);
        const next = page.row("a6");
        const before = page.screenTop(next);
        const hold = noteHold(page.scroller, page.root, 7);
        page.putInFront({ name: "b0", height: 300 });
        page.row("a5").drawn = false; // a closed fold hides it now: no box, no rects
        holdScroll(page.scroller, hold);
        expect(page.screenTop(next)).toBe(before);
        expect(page.scrollTop()).toBe(730);
    });

    it("is the old scroll plus the page's growth when no noted row is left", () => {
        const page = makePage(ten(), 530);
        const hold = noteHold(page.scroller, page.root, 7);
        for (const name of ["a5", "a6", "a7", "a8", "a9"]) {
            page.replace(name, { name: `${name}-again`, height: 100 });
        }
        page.putInFront({ name: "b0", height: 300 });
        page.append({ name: "late", height: 40 });
        expect(page.height()).toBe(1340);
        holdScroll(page.scroller, hold);
        expect(page.scrollTop()).toBe(530 + (1340 - 1000));
    });

    it("is the old scroll plus the growth when nothing was noted", () => {
        const page = makePage([{ name: "h", drawn: false }], 0);
        const hold = noteHold(page.scroller, page.root, 0);
        page.putInFront({ name: "b0", height: 200 });
        holdScroll(page.scroller, hold);
        expect(page.scrollTop()).toBe(200);
    });

    it("corrects a distance read from rects by layoutPerScreenPx when the scroller is scaled", () => {
        const page = makePage(ten(), 530, 2);
        const head = page.row("a5");
        const before = page.screenTop(head);
        const hold = noteHold(page.scroller, page.root, 7);
        page.putInFront({ name: "b0", height: 300 });
        // 300 layout px are 150 on the screen: the scroll moves by 300, not by the 150 the rects read
        expect(page.screenTop(head)).toBe(before + 150);
        holdScroll(page.scroller, hold);
        expect(page.screenTop(head)).toBe(before);
        expect(page.scrollTop()).toBe(830);
    });
});
