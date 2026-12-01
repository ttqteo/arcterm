// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    atEnd,
    clampLineAt,
    FOCUS_READ_KEEP,
    focusReadEscapeTarget,
    GLIDE_LAND,
    GLIDE_TAU_MS,
    glideStep,
    latestReplyStart,
    LINE_AT,
    LINE_MAX,
    LINE_MIN,
    lineAtFromPointer,
    lineOffset,
    litAt,
    litGroup,
    nearestAt,
    nearOf,
    nextFocusReadSize,
    parseFocusReadIds,
    parseFocusReadSize,
    parseLineAt,
    scrollTopFor,
    SETTLE_MAX,
    settleTo,
    stepFrom,
    tickTop,
    TOP_ABOVE,
    WHEEL_GAP_MS,
    WHEEL_IDLE,
    WHEEL_STEP_PX,
    wheelDeltaPx,
    wheelInput,
    wheelNotch,
    wheelPass,
    withFocusRead,
    type WheelGesture,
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

describe("nearestAt", () => {
    it("is the crossed block, else the closer side of the gap", () => {
        expect(nearestAt(SPANS, 140)).toBe(1);
        expect(nearestAt(SPANS, 104)).toBe(0);
        expect(nearestAt(SPANS, 116)).toBe(1);
        // a tie goes to the block below
        expect(nearestAt(SPANS, 110)).toBe(1);
        expect(nearestAt(SPANS, 900)).toBe(2);
        expect(nearestAt([], 10)).toBe(-1);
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

describe("stepFrom with a group", () => {
    it("slides the group one block on and back", () => {
        expect(stepFrom(2, 1, 10, 3)).toBe(3);
        expect(stepFrom(5, -1, 10, 3)).toBe(4);
    });
    it("goes back to the first block, and no further", () => {
        expect(stepFrom(1, -1, 10, 3)).toBe(0);
        expect(stepFrom(0, -1, 10, 3)).toBeNull();
    });
    it("goes on past the group's end, shrinking it, to the last block alone, and no further", () => {
        expect(stepFrom(7, 1, 10, 3)).toBe(8);
        expect(stepFrom(8, 1, 10, 3)).toBe(9);
        expect(stepFrom(9, 1, 10, 3)).toBeNull();
        expect(litGroup(9, 10, 3)).toEqual([9]);
    });
    it("steps through a conversation shorter than the group too", () => {
        expect(stepFrom(-1, 1, 2, 3)).toBe(0);
        expect(stepFrom(0, 1, 2, 3)).toBe(1);
        expect(stepFrom(1, 1, 2, 3)).toBeNull();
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

describe("tickTop", () => {
    const span = { top: 900, bottom: 960 };
    it("rides the lit block: its top TOP_ABOVE down, a short block's middle", () => {
        // 900 - 700 = 200 px down, plus TOP_ABOVE (12)
        expect(tickTop(200, span, 700, 600)).toBe(212);
        expect(tickTop(200, { top: 40, bottom: 50 }, 0, 600)).toBe(45);
    });
    it("stays inside the view", () => {
        expect(tickTop(200, span, 0, 600)).toBe(600);
        expect(tickTop(200, span, 2000, 600)).toBe(0);
    });
    it("stays on the line with nothing lit", () => {
        expect(tickTop(200, null, 0, 600)).toBe(200);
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

describe("focus read size", () => {
    it("reads 1 to 5, else 3", () => {
        expect(parseFocusReadSize("1")).toBe(1);
        expect(parseFocusReadSize("2")).toBe(2);
        expect(parseFocusReadSize("5")).toBe(5);
        expect(parseFocusReadSize(null)).toBe(3);
        expect(parseFocusReadSize("")).toBe(3);
        expect(parseFocusReadSize("7")).toBe(3);
        expect(parseFocusReadSize("x")).toBe(3);
    });
    it("cycles 1 to 5 and back to 1", () => {
        expect(nextFocusReadSize(1)).toBe(2);
        expect(nextFocusReadSize(3)).toBe(4);
        expect(nextFocusReadSize(4)).toBe(5);
        expect(nextFocusReadSize(5)).toBe(1);
    });
});

describe("settleTo", () => {
    // a 600px view (line at 200) over 2000px of content
    const H = 600;
    const TOTAL = 2000;
    const spans = [
        { top: 100, bottom: 160 },
        { top: 200, bottom: 260 },
        { top: 300, bottom: 1500 },
        { top: 1520, bottom: 1580 },
    ];
    it("settles the block nearest the line onto it", () => {
        // the line at content 230 crosses block 1, whose top should sit TOP_ABOVE above it
        expect(settleTo(spans, 30, H, TOTAL)).toEqual({ index: 1, top: 200 - 200 + TOP_ABOVE });
    });
    it("does nothing when the block is already on the line", () => {
        expect(settleTo(spans, TOP_ABOVE, H, TOTAL)).toBeNull();
    });
    it("does nothing at the scroller's end", () => {
        expect(settleTo(spans, TOTAL - H, H, TOTAL)).toBeNull();
        expect(settleTo(spans, TOTAL - H - 1, H, TOTAL)).toBeNull();
    });
    it("does nothing inside a tall block, far from its top", () => {
        // the line at content 900 is 600px into block 2
        const at = 700;
        expect(Math.abs(scrollTopFor(spans[2], lineOffset(H), TOTAL - H) - at)).toBeGreaterThan(SETTLE_MAX);
        expect(settleTo(spans, at, H, TOTAL)).toBeNull();
    });
    it("does nothing with no blocks", () => {
        expect(settleTo([], 30, H, TOTAL)).toBeNull();
    });
    it("settles onto a line the reader moved", () => {
        // the line at 0.1 of 600 is at 60: content 190 lies in the gap above block 1, nearer it than block 0
        expect(settleTo(spans, 130, H, TOTAL, 0.1)).toEqual({ index: 1, top: 200 - 60 + TOP_ABOVE });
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
    it("follows the pointer down the scroller", () => {
        // a 600px scroller whose top is at 100 on screen
        expect(lineAtFromPointer(220, 100, 600)).toBeCloseTo(0.2);
        expect(lineAtFromPointer(90, 100, 600)).toBe(LINE_MIN);
        expect(lineAtFromPointer(900, 100, 600)).toBe(LINE_MAX);
        expect(lineAtFromPointer(300, 100, 0)).toBe(LINE_AT);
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

// feeds wheel events [dy, ms] through one gesture state and returns what each did
function wheel(events: [number, number][], start: WheelGesture = WHEEL_IDLE): string[] {
    let g = start;
    return events.map(([dy, t]) => {
        const r = wheelInput(g, dy, t);
        g = r.g;
        return r.act === "step" ? `step${r.dir}` : r.act;
    });
}

describe("wheelInput", () => {
    it("steps once a gesture has travelled WHEEL_STEP_PX, the way it went", () => {
        expect(
            wheel([
                [10, 0],
                [10, 16],
                [10, 32],
            ])
        ).toEqual(["hold", "hold", "step1"]);
        expect(wheel([[-30, 0]])).toEqual(["step-1"]);
    });
    it("steps once for a whole trackpad swipe and its inertia", () => {
        const swipe: [number, number][] = [4, 12, 30, 40, 35, 28, 20, 14, 9, 6, 4, 2, 1].map((dy, i) => [dy, i * 16]);
        expect(wheel(swipe).filter((a) => a.startsWith("step"))).toEqual(["step1"]);
    });
    it("starts a new gesture after WHEEL_GAP_MS of quiet", () => {
        expect(
            wheel([
                [40, 0],
                [40, WHEEL_GAP_MS + 1],
            ])
        ).toEqual(["step1", "step1"]);
        expect(
            wheel([
                [40, 0],
                [40, WHEEL_GAP_MS - 1],
            ])
        ).toEqual(["step1", "hold"]);
    });
    it("re-arms on a fresh push inside a gesture, so a wheel spun on keeps stepping", () => {
        expect(
            wheel([
                [100, 0],
                [3, 16],
                [100, 32],
            ])
        ).toEqual(["step1", "hold", "step1"]);
    });
    it("re-arms when the wheel turns the other way", () => {
        expect(
            wheel([
                [40, 0],
                [20, 16],
                [-30, 32],
            ])
        ).toEqual(["step1", "hold", "step-1"]);
    });
    it("lets a gesture that could not step scroll freely to its end", () => {
        const first = wheelInput(WHEEL_IDLE, 40, 0);
        expect(first.act).toBe("step");
        expect(
            wheel(
                [
                    [20, 16],
                    [10, 32],
                ],
                wheelPass(first.g)
            )
        ).toEqual(["pass", "pass"]);
        expect(wheel([[40, 16 + WHEEL_GAP_MS]], wheelPass(first.g))).toEqual(["step1"]);
    });
    it("steps at every notch of a mouse wheel spun on, however close the notches come", () => {
        let g = WHEEL_IDLE;
        const acts = [0, 40, 80, 120, 160].map((t) => {
            const r = wheelInput(g, -100, t, true);
            g = r.g;
            return r.act === "step" ? `step${r.dir}` : r.act;
        });
        expect(acts).toEqual(["step-1", "step-1", "step-1", "step-1", "step-1"]);
    });
    it("lets each notch at the end of the blocks try again, and pass when it cannot step", () => {
        const first = wheelInput(WHEEL_IDLE, 100, 0, true);
        expect(wheelInput(wheelPass(first.g), 100, 40, true).act).toBe("step");
    });
    it("needs WHEEL_STEP_PX for one step", () => {
        expect(wheel([[WHEEL_STEP_PX - 1, 0]])).toEqual(["hold"]);
    });
});

describe("wheelNotch", () => {
    it("reads a line or page delta as a notch", () => {
        expect(wheelNotch(1, 3, undefined)).toBe(true);
        expect(wheelNotch(2, 1, undefined)).toBe(true);
    });
    it("reads a whole pixel delta with a whole number of notches as one", () => {
        expect(wheelNotch(0, -100, 120)).toBe(true);
        expect(wheelNotch(0, 200, -240)).toBe(true);
    });
    it("reads a trackpad's stream as no notch", () => {
        expect(wheelNotch(0, 4.5, -5)).toBe(false);
        expect(wheelNotch(0, 12, -14)).toBe(false);
        expect(wheelNotch(0, 0, 0)).toBe(false);
        expect(wheelNotch(0, 100, undefined)).toBe(false);
    });
});

describe("wheelDeltaPx", () => {
    it("turns line and page deltas into px", () => {
        expect(wheelDeltaPx(3, 0, 500)).toBe(3);
        expect(wheelDeltaPx(3, 1, 500)).toBe(48);
        expect(wheelDeltaPx(-1, 2, 500)).toBe(-500);
    });
});
