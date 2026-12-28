// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { beforeEach, describe, expect, it } from "vitest";
import {
    applyScroll,
    clearKeptScrolls,
    keepScroll,
    keptScroll,
    pageScrollReport,
    scrollKey,
    trackEditorScroll,
    type ScrollEditor,
} from "./codescroll";

describe("kept preview scroll", () => {
    beforeEach(clearKeptScrolls);

    it("keeps an offset per view mode and file", () => {
        keepScroll(scrollKey("preview", "D:/r/README.md"), 840);
        expect(keptScroll(scrollKey("preview", "D:/r/README.md"))).toBe(840);
        expect(keptScroll(scrollKey("preview", "D:/r/other.md"))).toBeNull();
        expect(keptScroll(scrollKey("source", "D:/r/README.md"))).toBeNull();
    });

    it("the last scroll wins", () => {
        const k = scrollKey("preview", "a.md");
        keepScroll(k, 100);
        keepScroll(k, 300);
        expect(keptScroll(k)).toBe(300);
    });

    it("forgets the oldest past its cap", () => {
        for (let i = 0; i <= 50; i++) {
            keepScroll(scrollKey("preview", `${i}.md`), i);
        }
        expect(keptScroll(scrollKey("preview", "0.md"))).toBeNull();
        expect(keptScroll(scrollKey("preview", "50.md"))).toBe(50);
    });
});

describe("applyScroll", () => {
    it("waits until the document is tall enough to hold the offset", () => {
        const el = { scrollTop: 0, scrollHeight: 900, clientHeight: 600 };
        expect(applyScroll(el, 500)).toBe(false);
        expect(el.scrollTop).toBe(0);
        el.scrollHeight = 2000;
        expect(applyScroll(el, 500)).toBe(true);
        expect(el.scrollTop).toBe(500);
    });
});

describe("an HTML page's scroll report", () => {
    it("reads the offset the page's script sends", () => {
        expect(pageScrollReport({ type: "arc-html-scroll", y: 1240 })).toBe(1240);
        expect(pageScrollReport({ type: "arc-html-scroll", y: 0 })).toBe(0);
    });

    it("ignores anything else a page posts", () => {
        expect(pageScrollReport(null)).toBeNull();
        expect(pageScrollReport("arc-html-scroll")).toBeNull();
        expect(pageScrollReport({ type: "slide", y: 3 })).toBeNull();
        expect(pageScrollReport({ type: "arc-html-scroll", y: "12" })).toBeNull();
        expect(pageScrollReport({ type: "arc-html-scroll", y: -5 })).toBeNull();
        expect(pageScrollReport({ type: "arc-html-scroll", y: Number.NaN })).toBeNull();
    });
});

// an editor whose text ends at `max`: a scroll past it clamps, as Monaco's does
function fakeEditor(max: number, height = 400) {
    const listeners = new Set<(e: { scrollTop: number; scrollTopChanged: boolean }) => void>();
    const ed = {
        top: 0,
        max,
        height,
        setScrollTop(top: number) {
            ed.top = Math.min(top, ed.max);
            listeners.forEach((l) => l({ scrollTop: ed.top, scrollTopChanged: true }));
        },
        getLayoutInfo: () => ({ height: ed.height }),
        onDidScrollChange(l: (e: { scrollTop: number; scrollTopChanged: boolean }) => void) {
            listeners.add(l);
            return { dispose: () => listeners.delete(l) };
        },
    };
    return ed satisfies ScrollEditor;
}

describe("trackEditorScroll", () => {
    beforeEach(clearKeptScrolls);

    it("opens the next editor of the same file where the last one was scrolled", () => {
        const first = fakeEditor(5000);
        const tracked = trackEditorScroll(first, "side-source:a.ts");
        first.setScrollTop(1200);
        tracked.dispose();
        const next = fakeEditor(5000);
        trackEditorScroll(next, "side-source:a.ts");
        expect(next.top).toBe(1200);
    });

    it("leaves a file it has not seen at the top", () => {
        const ed = fakeEditor(5000);
        trackEditorScroll(ed, "side-source:new.ts");
        expect(ed.top).toBe(0);
        expect(keptScroll("side-source:new.ts")).toBeNull();
    });

    it("restores again to the same offset once the text has grown to hold it", () => {
        keepScroll("diff:a.ts", 1200);
        const ed = fakeEditor(300);
        const tracked = trackEditorScroll(ed, "diff:a.ts");
        expect(ed.top).toBe(300);
        expect(keptScroll("diff:a.ts")).toBe(1200);
        ed.max = 5000;
        tracked.restore();
        expect(ed.top).toBe(1200);
        expect(keptScroll("diff:a.ts")).toBe(1200);
    });

    it("does not take a hidden editor's clamp to the top for the reader's place", () => {
        keepScroll("diff:a.ts", 1200);
        const ed = fakeEditor(5000);
        trackEditorScroll(ed, "diff:a.ts");
        ed.height = 0;
        ed.setScrollTop(0);
        expect(keptScroll("diff:a.ts")).toBe(1200);
    });

    it("keeps nothing after it is disposed", () => {
        const ed = fakeEditor(5000);
        const tracked = trackEditorScroll(ed, "diff:a.ts");
        ed.setScrollTop(700);
        tracked.dispose();
        ed.setScrollTop(0);
        expect(keptScroll("diff:a.ts")).toBe(700);
    });
});
