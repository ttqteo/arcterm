// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { rowDrawn, shownRow, shownRowBottom } from "./chatrows";

// a stand-in for a conversation row: the test runs in node, and the helpers only read these four members
interface FakeRow {
    name: string;
    drawn: boolean;
    item: boolean; // carries data-chat-item (the unread rule, for one, does not)
    bottom: number;
    previousElementSibling: FakeRow | null;
    hasAttribute: (name: string) => boolean;
    getClientRects: () => { length: number };
    getBoundingClientRect: () => { bottom: number };
}

// rows in document order; each is the previous one's next sibling
function rows(...specs: { name: string; drawn: boolean; item?: boolean; bottom?: number }[]): HTMLElement[] {
    const out: FakeRow[] = [];
    for (const s of specs) {
        const row: FakeRow = {
            name: s.name,
            drawn: s.drawn,
            item: s.item ?? true,
            bottom: s.bottom ?? 0,
            previousElementSibling: out.at(-1) ?? null,
            hasAttribute: (attr) => attr === "data-chat-item" && row.item,
            getClientRects: () => ({ length: row.drawn ? 1 : 0 }),
            getBoundingClientRect: () => ({ bottom: row.bottom }),
        };
        out.push(row);
    }
    return out as unknown as HTMLElement[];
}
const nameOf = (row: HTMLElement | null) => (row as unknown as FakeRow | null)?.name ?? null;

describe("rowDrawn", () => {
    it("is true for a row with client rects, false for one a closed fold hides", () => {
        const [shown, hidden] = rows({ name: "a", drawn: true }, { name: "b", drawn: false });
        expect(rowDrawn(shown)).toBe(true);
        expect(rowDrawn(hidden)).toBe(false);
    });
});

describe("shownRow", () => {
    it("a drawn row is its own", () => {
        const [, b] = rows({ name: "a", drawn: true }, { name: "b", drawn: true });
        expect(nameOf(shownRow(b))).toBe("b");
    });

    it("a hidden row after a drawn one gives that one", () => {
        const [, b] = rows({ name: "a", drawn: true }, { name: "b", drawn: false });
        expect(nameOf(shownRow(b))).toBe("a");
    });

    it("a run of hidden rows gives the nearest drawn row above them", () => {
        const [, , , d] = rows(
            { name: "a", drawn: true },
            { name: "b", drawn: true },
            { name: "c", drawn: false },
            { name: "d", drawn: false }
        );
        expect(nameOf(shownRow(d))).toBe("b");
    });

    it("skips a drawn sibling without data-chat-item", () => {
        const [, , c] = rows(
            { name: "a", drawn: true },
            { name: "rule", drawn: true, item: false },
            { name: "c", drawn: false }
        );
        expect(nameOf(shownRow(c))).toBe("a");
    });

    it("is null with no row drawn at or above it", () => {
        const [, b] = rows({ name: "a", drawn: false }, { name: "b", drawn: false });
        expect(shownRow(b)).toBeNull();
        const [only] = rows({ name: "only", drawn: false });
        expect(shownRow(only)).toBeNull();
    });
});

describe("shownRowBottom", () => {
    it("is a drawn row's own bottom", () => {
        const [, b] = rows({ name: "a", drawn: true, bottom: 100 }, { name: "b", drawn: true, bottom: 240 });
        expect(shownRowBottom(b)).toBe(240);
    });

    it("is the bottom of the drawn row above a hidden one, and of the nearest one over a run of them", () => {
        const [, , c, d] = rows(
            { name: "a", drawn: true, bottom: 100 },
            { name: "b", drawn: true, bottom: 180 },
            { name: "c", drawn: false, bottom: 0 },
            { name: "d", drawn: false, bottom: 0 }
        );
        expect(shownRowBottom(c)).toBe(180);
        expect(shownRowBottom(d)).toBe(180);
    });

    it("is the row's own bottom when none is drawn", () => {
        const [, b] = rows({ name: "a", drawn: false, bottom: 7 }, { name: "b", drawn: false, bottom: 9 });
        expect(shownRowBottom(b)).toBe(9);
    });
});
