// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    anchorOf,
    atEnd,
    BAND_AT,
    BAND_BOTTOM,
    BAND_MIN_PX,
    bandPx,
    bandTop,
    clampBand,
    clampLineAt,
    dragBand,
    FOCUS_READ_KEEP,
    focusReadEscapeTarget,
    GLIDE_LAND,
    GLIDE_TAU_MS,
    glideStep,
    latestReplyStart,
    LINE_AT,
    LINE_MAX,
    LINE_MIN,
    lineOffset,
    litAt,
    litGroup,
    litIn,
    nearOf,
    parseBandHeight,
    parseFocusReadIds,
    parseLineAt,
    scrollTopFor,
    stepFrom,
    TOP_ABOVE,
    withFocusRead,
} from "./chatfocusread";

// three blocks with 20px gaps: 0-100, 120-160, 180-600
const SPANS = [
    { top: 0, bottom: 100 },
    { top: 120, bottom: 160 },
    { top: 180, bottom: 600 },
];

describe("litAt", () => {
    it("lights the block the line crosses", () => {
        expect(litAt(SPANS, 50)).toBe(0);
        expect(litAt(SPANS, 140)).toBe(1);
        expect(litAt(SPANS, 300)).toBe(2);
    });
    it("lights the next block below when the line is in a gap", () => {
        expect(litAt(SPANS, 105)).toBe(1);
        expect(litAt(SPANS, 175)).toBe(2);
    });
    it("lights the first block when the line is above it, the last below the last", () => {
        expect(litAt([{ top: 40, bottom: 80 }], 10)).toBe(0);
        expect(litAt(SPANS, 900)).toBe(2);
    });
    it("is -1 with no blocks", () => {
        expect(litAt([], 10)).toBe(-1);
    });
});

describe("scrollTopFor", () => {
    it("puts a block's top TOP_ABOVE px above the line", () => {
        // a line 200px down: the block's top (900) lands at 188 in the view
        expect(scrollTopFor({ top: 900, bottom: 1000 }, 200, 10_000)).toBe(900 - 200 + TOP_ABOVE);
    });
    it("centres a short block on the line", () => {
        expect(scrollTopFor({ top: 500, bottom: 510 }, 200, 10_000)).toBe(500 - 200 + 5);
    });
    it("shows a tall block from its top: its top never goes further up than TOP_ABOVE", () => {
        expect(scrollTopFor({ top: 1000, bottom: 3000 }, 200, 10_000)).toBe(1000 - 200 + TOP_ABOVE);
    });
    it("stays inside the scroller's range", () => {
        expect(scrollTopFor(SPANS[0], 200, 10_000)).toBe(0);
        expect(scrollTopFor(SPANS[2], 50, 100)).toBe(100);
    });
});

describe("stepFrom", () => {
    it("steps to the next or previous block, and stops at either end", () => {
        expect(stepFrom(1, 1, 3)).toBe(2);
        expect(stepFrom(1, -1, 3)).toBe(0);
        expect(stepFrom(2, 1, 3)).toBeNull();
        expect(stepFrom(0, -1, 3)).toBeNull();
    });
    it("starts at the first block on J when none is lit", () => {
        expect(stepFrom(-1, 1, 3)).toBe(0);
        expect(stepFrom(-1, -1, 3)).toBeNull();
        expect(stepFrom(0, 1, 0)).toBeNull();
    });
    it("steps from the last block when the lit one is past the list", () => {
        expect(stepFrom(5, -1, 3)).toBe(1);
    });
});

describe("nearOf", () => {
    it("names the block before and after the lit one", () => {
        expect(nearOf(3, 8)).toEqual([2, 4]);
    });
    it("names only the one that exists at either end", () => {
        expect(nearOf(0, 8)).toEqual([1]);
        expect(nearOf(7, 8)).toEqual([6]);
        expect(nearOf(0, 1)).toEqual([]);
    });
    it("names none with nothing lit or the lit one gone", () => {
        expect(nearOf(-1, 8)).toEqual([]);
        expect(nearOf(8, 8)).toEqual([]);
    });
    it("names the block before a group and the one after it", () => {
        expect(nearOf(3, 8, 3)).toEqual([2, 6]);
        expect(nearOf(6, 8, 3)).toEqual([5]);
    });
});

describe("litGroup", () => {
    it("lights size blocks from the first", () => {
        expect(litGroup(2, 8, 3)).toEqual([2, 3, 4]);
        expect(litGroup(2, 8)).toEqual([2]);
    });
    it("stops at the last block", () => {
        expect(litGroup(6, 8, 3)).toEqual([6, 7]);
    });
    it("lights none with nothing lit", () => {
        expect(litGroup(-1, 8, 2)).toEqual([]);
        expect(litGroup(8, 8, 2)).toEqual([]);
    });
});

describe("stepFrom near the ends", () => {
    it("slides the group one block on and back", () => {
        expect(stepFrom(2, 1, 10)).toBe(3);
        expect(stepFrom(5, -1, 10)).toBe(4);
    });
    it("goes back to the first block, and no further", () => {
        expect(stepFrom(1, -1, 10)).toBe(0);
        expect(stepFrom(0, -1, 10)).toBeNull();
    });
    it("goes on to the last block alone, and no further", () => {
        expect(stepFrom(7, 1, 10)).toBe(8);
        expect(stepFrom(8, 1, 10)).toBe(9);
        expect(stepFrom(9, 1, 10)).toBeNull();
        expect(litGroup(9, 10, 3)).toEqual([9]);
    });
    it("steps through a conversation shorter than the group too", () => {
        expect(stepFrom(-1, 1, 2)).toBe(0);
        expect(stepFrom(0, 1, 2)).toBe(1);
        expect(stepFrom(1, 1, 2)).toBeNull();
    });
});

describe("glideStep", () => {
    it("moves on the first frame, fastest at the start (an ease-out, not a slow start)", () => {
        const a = glideStep(0, 100, 16);
        const b = glideStep(a, 100, 16);
        expect(a).toBeGreaterThan(15);
        expect(a).toBeGreaterThan(b - a);
    });

    it("closes the distance by e every GLIDE_TAU_MS, either way", () => {
        expect(glideStep(0, 100, GLIDE_TAU_MS)).toBeCloseTo(100 - 100 / Math.E, 6);
        expect(glideStep(100, 0, GLIDE_TAU_MS)).toBeCloseTo(100 / Math.E, 6);
    });

    it("lands exactly on the target once within GLIDE_LAND, and stays", () => {
        expect(glideStep(100 - GLIDE_LAND, 100, 1)).toBe(100);
        expect(glideStep(100, 100, 16)).toBe(100);
    });

    it("keeps its pace through a new target: a step taken mid-glide never stops the scroll", () => {
        let pos = 0;
        let target = 60;
        let prev = 0;
        for (let frame = 0; frame < 30; frame++) {
            // a held J: the target moves on a block every third frame
            if (frame % 3 === 0) {
                target += 60;
            }
            pos = glideStep(pos, target, 16);
            if (frame > 0) {
                expect(pos - prev).toBeGreaterThan(5);
            }
            prev = pos;
        }
    });

    it("stands still for no time passed", () => {
        expect(glideStep(10, 100, 0)).toBe(10);
        expect(glideStep(10, 100, -5)).toBe(10);
    });
});

describe("latestReplyStart", () => {
    it("is the first block after your last message", () => {
        expect(latestReplyStart(["you", "text", "you", "text", "code"])).toBe(3);
    });
    it("is none when nothing follows it, and the first block with no message of yours", () => {
        expect(latestReplyStart(["text", "you"])).toBe(-1);
        expect(latestReplyStart(["text", "text"])).toBe(0);
    });
});

describe("the reading line's place", () => {
    it("is a third down to start", () => {
        expect(lineOffset(600)).toBe(200);
        expect(lineOffset(600, 0.1)).toBe(60);
    });
    it("stays between LINE_MIN and LINE_MAX", () => {
        expect(clampLineAt(0)).toBe(LINE_MIN);
        expect(clampLineAt(1)).toBe(LINE_MAX);
        expect(clampLineAt(0.25)).toBe(0.25);
        expect(clampLineAt(Number.NaN)).toBe(LINE_AT);
    });
    it("reads back what was stored, or a third", () => {
        expect(parseLineAt("0.2")).toBe(0.2);
        expect(parseLineAt("5")).toBe(LINE_MAX);
        expect(parseLineAt(null)).toBe(LINE_AT);
        expect(parseLineAt("")).toBe(LINE_AT);
        expect(parseLineAt("high")).toBe(LINE_AT);
    });
});

describe("the reading band", () => {
    // blocks of 60px with 20px gaps: 0-60, 80-140, 160-220, 240-300, 320-380
    const five = [0, 80, 160, 240, 320].map((top) => ({ top, bottom: top + 60 }));
    it("lights the block on the line and each block whose first line reaches into the band", () => {
        // a band from 100 to 260: block 1 on the line, block 2 inside, block 3 (top 240) reaches 20px in
        expect(litIn(five, 100, 260)).toEqual({ first: 1, count: 3 });
        // to 250: block 3 reaches only 10px in, under BAND_JOIN
        expect(litIn(five, 100, 250)).toEqual({ first: 1, count: 2 });
    });
    it("lights one block for a band no taller than a line", () => {
        expect(litIn(five, 100, 100 + BAND_MIN_PX)).toEqual({ first: 1, count: 1 });
    });
    it("lights the next block below when the line is in a gap, and stops at the last block", () => {
        expect(litIn(five, 65, 100)).toEqual({ first: 1, count: 1 });
        expect(litIn(five, 300, 2000)).toEqual({ first: 3, count: 2 });
    });
    it("lights none with no blocks", () => {
        expect(litIn([], 0, 100)).toEqual({ first: -1, count: 0 });
    });
    it("is drawn at least BAND_MIN_PX tall", () => {
        expect(bandPx(600, 0)).toBe(BAND_MIN_PX);
        expect(bandPx(600, 0.25)).toBe(150);
    });
    it("puts the line TOP_ABOVE under a block's top, or a short block's middle", () => {
        expect(anchorOf({ top: 100, bottom: 400 })).toBe(100 + TOP_ABOVE);
        expect(anchorOf({ top: 100, bottom: 110 })).toBe(105);
    });
    it("sits at its anchor, kept inside the view", () => {
        expect(bandTop(900, 700, 600)).toBe(200);
        expect(bandTop(900, 0, 600)).toBe(600);
        expect(bandTop(900, 2000, 600)).toBe(0);
    });
    it("stays in its bounds", () => {
        expect(clampBand({ top: 0, height: 0.2 })).toEqual({ top: LINE_MIN, height: 0.2 });
        const low = clampBand({ top: 0.7, height: 0.5 });
        expect(low.top).toBe(0.7);
        expect(low.height).toBeCloseTo(BAND_BOTTOM - 0.7);
        expect(clampBand({ top: 0.3, height: -1 })).toEqual({ top: 0.3, height: 0 });
        expect(clampBand({ top: 0.3, height: Number.NaN })).toEqual({ top: 0.3, height: BAND_AT });
    });
    it("reads back the stored height, or BAND_AT", () => {
        expect(parseBandHeight("0.4")).toBe(0.4);
        expect(parseBandHeight(null)).toBe(BAND_AT);
        expect(parseBandHeight("")).toBe(BAND_AT);
        expect(parseBandHeight("tall")).toBe(BAND_AT);
        expect(parseBandHeight("-2")).toBe(0);
    });
    it("grows and shrinks from its bottom end, the top staying", () => {
        const b = dragBand("bottom", { top: 0.3, height: 0.2 }, 0.1);
        expect(b.top).toBe(0.3);
        expect(b.height).toBeCloseTo(0.3);
        expect(dragBand("bottom", { top: 0.3, height: 0.2 }, -0.5)).toEqual({ top: 0.3, height: 0 });
        expect(dragBand("bottom", { top: 0.3, height: 0.2 }, 0.9).height).toBeCloseTo(BAND_BOTTOM - 0.3);
    });
    it("moves its top end and keeps its bottom", () => {
        const b = dragBand("top", { top: 0.3, height: 0.2 }, -0.1);
        expect(b.top).toBeCloseTo(0.2);
        expect(b.top + b.height).toBeCloseTo(0.5);
        // the top dragged past the bottom closes the band to a line there
        const c = dragBand("top", { top: 0.3, height: 0.2 }, 0.3);
        expect(c.top).toBeCloseTo(0.6);
        expect(c.height).toBe(0);
    });
    it("moves whole from its middle, inside its bounds", () => {
        const b = dragBand("move", { top: 0.3, height: 0.2 }, 0.1);
        expect(b.top).toBeCloseTo(0.4);
        expect(b.height).toBeCloseTo(0.2);
        expect(dragBand("move", { top: 0.3, height: 0.2 }, -1)).toEqual({ top: LINE_MIN, height: 0.2 });
        const low = dragBand("move", { top: 0.3, height: 0.2 }, 1);
        expect(low.top).toBeCloseTo(BAND_BOTTOM - 0.2);
        expect(low.height).toBeCloseTo(0.2);
    });
});

describe("atEnd", () => {
    it("is within END_SLACK of the end", () => {
        expect(atEnd(1400, 2000, 600)).toBe(true);
        expect(atEnd(1398, 2000, 600)).toBe(true);
        expect(atEnd(1390, 2000, 600)).toBe(false);
        expect(atEnd(0, 300, 600)).toBe(true);
    });
});

describe("parseFocusReadIds", () => {
    it("is the stored list of agent ids", () => {
        expect(parseFocusReadIds('["a","b"]')).toEqual(["a", "b"]);
    });
    it("turns on no agent from nothing, the old global value or junk", () => {
        expect(parseFocusReadIds(null)).toEqual([]);
        expect(parseFocusReadIds("true")).toEqual([]);
        expect(parseFocusReadIds("false")).toEqual([]);
        expect(parseFocusReadIds("{")).toEqual([]);
        expect(parseFocusReadIds('[1,"",null,"a"]')).toEqual(["a"]);
    });
});

describe("withFocusRead", () => {
    it("turns one agent on, at the end, once", () => {
        expect(withFocusRead(["a", "b"], "a", true)).toEqual(["b", "a"]);
        expect(withFocusRead([], "a", true)).toEqual(["a"]);
    });
    it("turns one agent off and leaves the rest", () => {
        expect(withFocusRead(["a", "b"], "a", false)).toEqual(["b"]);
        expect(withFocusRead(["b"], "a", false)).toEqual(["b"]);
    });
    it("keeps the agents that turned it on last", () => {
        const many = Array.from({ length: FOCUS_READ_KEEP }, (_, i) => `x${i}`);
        const next = withFocusRead(many, "new", true);
        expect(next).toHaveLength(FOCUS_READ_KEEP);
        expect(next[0]).toBe("x1");
        expect(next.at(-1)).toBe("new");
    });
});

describe("focusReadEscapeTarget", () => {
    const shownAll = () => true;
    it("takes the reader that holds the focus first, without asking the DOM", () => {
        let asked = false;
        const shown = () => ((asked = true), true);
        expect(focusReadEscapeTarget("a1", "a2", ["a2"], shown)).toBe("a1");
        expect(focusReadEscapeTarget("doc:/x.md", "a2", ["a2"], shown)).toBe("doc:/x.md");
        expect(asked).toBe(false);
    });
    it("falls back to the agent in focus with focus read on and its Chat on screen, wherever the focus is", () => {
        expect(focusReadEscapeTarget(null, "a1", ["a1"], shownAll)).toBe("a1");
    });
    it("is null when the agent in focus has focus read off, or none is in focus", () => {
        expect(focusReadEscapeTarget(null, "a1", ["a2"], shownAll)).toBeNull();
        expect(focusReadEscapeTarget(null, undefined, ["a1"], shownAll)).toBeNull();
        expect(focusReadEscapeTarget(null, "", [""], shownAll)).toBeNull();
    });
    it("is null when the agent's Chat is not on screen (Terminal, fading out, hidden)", () => {
        expect(focusReadEscapeTarget(null, "a1", ["a1"], () => false)).toBeNull();
    });
    it("asks the DOM only for an agent with focus read on", () => {
        let asked = false;
        focusReadEscapeTarget(null, "a1", [], () => ((asked = true), true));
        expect(asked).toBe(false);
    });
});
