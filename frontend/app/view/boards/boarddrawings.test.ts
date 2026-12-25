import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { describe, expect, it } from "vitest";
import {
    afterLanding,
    drawingData,
    drawingInView,
    drawingNumber,
    drawingShapes,
    drawingToFit,
    drawingViewport,
    drawingsOf,
    isFollowing,
    isFrame,
    isModelFrame,
    markModelFrame,
    movedOffFit,
    rowState,
    stepDrawing,
    type BoardDrawings,
    type Drawing,
    type ViewRect,
} from "./boarddrawings";

function el(id: string, type: string, x: number, y: number, w: number, h: number, extra: object = {}) {
    return { id, type, x, y, width: w, height: h, isDeleted: false, frameId: null, ...extra } as ExcalidrawElement;
}

function frame(id: string, x: number, y: number, w: number, h: number, n: number | null, name: string | null) {
    return el(id, "frame", x, y, w, h, { name, customData: n == null ? undefined : { arcDrawing: n } });
}

describe("isFrame, drawingNumber, drawingData", () => {
    it("reads a drawing's number from customData and writes the same shape", () => {
        expect(isFrame(frame("f", 0, 0, 1, 1, 3, "x"))).toBe(true);
        expect(isFrame(el("r", "rectangle", 0, 0, 1, 1))).toBe(false);
        expect(drawingNumber(frame("f", 0, 0, 1, 1, 3, "x"))).toBe(3);
        expect(drawingNumber(frame("hand", 0, 0, 1, 1, null, "x"))).toBeNull();
        expect(drawingNumber(el("r", "rectangle", 0, 0, 1, 1))).toBeNull();
        expect(drawingNumber(el("odd", "frame", 0, 0, 1, 1, { customData: { arcDrawing: "2" } }))).toBeNull();
        expect(drawingNumber(el("n", "frame", 0, 0, 1, 1, { customData: drawingData(7) }))).toBe(7);
    });
});

describe("drawingsOf", () => {
    it("drawingsOf lists live frames by number, hand frames after in element order", () => {
        const els = [
            frame("hand-b", 0, 900, 10, 10, null, "Mine"),
            frame("d2", 500, 0, 300, 200, 2, "Second"),
            el("r", "rectangle", 0, 0, 10, 10),
            frame("gone", 0, 0, 10, 10, 5, "Deleted"),
            frame("d1", 0, 0, 400, 250, 1, "First"),
            frame("hand-a", 0, 1200, 10, 10, null, null),
        ];
        (els[3] as any).isDeleted = true;
        const drawings = drawingsOf(els);
        expect(drawings.map((d) => d.id)).toEqual(["d1", "d2", "hand-b", "hand-a"]);
        expect(drawings[0]).toEqual({
            id: "d1",
            n: 1,
            title: "First",
            main: false,
            bounds: { minX: 0, minY: 0, maxX: 400, maxY: 250 },
        });
        expect(drawings[1]).toMatchObject({ n: 2, title: "Second" });
        // hand frames number on after the highest drawing
        expect(drawings[2]).toMatchObject({ n: 3, title: "Mine" });
        expect(drawings[3]).toMatchObject({ n: 4, title: "" });
        expect(drawingsOf([el("r", "rectangle", 0, 0, 10, 10)])).toEqual([]);
    });

    it("drawingsOf says which drawing is the model", () => {
        const els = [
            frame("d1", 0, 0, 400, 250, 1, "First"),
            el("d2", "frame", 500, 0, 300, 200, { name: "Second", customData: { arcDrawing: 2, main: true } }),
            el("hand", "frame", 0, 900, 10, 10, { name: "Mine", customData: { main: true } }),
        ];
        expect(drawingsOf(els).map((d) => [d.id, d.main])).toEqual([
            ["d1", false],
            ["d2", true],
            ["hand", true],
        ]);
    });
});

describe("isModelFrame", () => {
    it("is a frame whose customData says main, and nothing else", () => {
        const marked = (extra: object) => el("f", "frame", 0, 0, 1, 1, { customData: extra });
        expect(isModelFrame(marked({ arcDrawing: 1, main: true }))).toBe(true);
        expect(isModelFrame(marked({ arcDrawing: 1 }))).toBe(false);
        expect(isModelFrame(marked({ main: false }))).toBe(false);
        expect(isModelFrame(marked({ main: "yes" }))).toBe(false);
        expect(isModelFrame(frame("hand", 0, 0, 1, 1, null, "x"))).toBe(false);
        expect(isModelFrame(el("r", "rectangle", 0, 0, 1, 1, { customData: { main: true } }))).toBe(false);
    });
});

describe("markModelFrame", () => {
    const NOW = 5000;
    function board(): ExcalidrawElement[] {
        return [
            el("a", "rectangle", 0, 0, 10, 10, { frameId: "d1", version: 3 }),
            el("d1", "frame", 0, 0, 100, 100, {
                name: "First",
                version: 2,
                customData: { arcDrawing: 1, main: true },
            }),
            el("d2", "frame", 200, 0, 100, 100, { name: "Second", version: 4, customData: { arcDrawing: 2 } }),
            el("hand", "frame", 400, 0, 100, 100, { name: "Mine", version: 1 }),
        ];
    }
    const byId = (els: readonly ExcalidrawElement[], id: string): any => els.find((e) => e.id === id);

    it("marks one frame, keeping its drawing number, and unmarks the one that had it", () => {
        const next = markModelFrame(board(), "d2", NOW);
        expect(byId(next, "d2").customData).toEqual({ arcDrawing: 2, main: true });
        expect(byId(next, "d1").customData).toEqual({ arcDrawing: 1 });
        expect(next.filter(isModelFrame).map((f) => f.id)).toEqual(["d2"]);
        // each changed frame is bumped, the rest are the same objects
        expect(byId(next, "d2")).toMatchObject({ version: 5, updated: NOW });
        expect(byId(next, "d1")).toMatchObject({ version: 3, updated: NOW });
        const was = board();
        expect(byId(next, "hand")).toEqual(byId(was, "hand"));
        expect(byId(next, "a")).toEqual(byId(was, "a"));
    });

    it("marks a hand-made frame, which has no drawing number", () => {
        const next = markModelFrame(board(), "hand", NOW);
        expect(byId(next, "hand").customData).toEqual({ main: true });
        expect(next.filter(isModelFrame).map((f) => f.id)).toEqual(["hand"]);
    });

    it("changes nothing, and bumps nothing, when the frame is already the only model", () => {
        const els = board();
        const next = markModelFrame(els, "d1", NOW);
        expect(next).toEqual(els);
        next.forEach((e, i) => expect(e).toBe(els[i]));
    });

    it("clears every mark with null, leaving the other customData", () => {
        const next = markModelFrame(board(), null, NOW);
        expect(next.filter(isModelFrame)).toEqual([]);
        expect(byId(next, "d1")).toMatchObject({ customData: { arcDrawing: 1 }, version: 3 });
        expect(byId(next, "d2").version).toBe(4);
    });

    it("leaves the marks alone when the id is no live frame, and does not touch its input", () => {
        const els = board();
        const gone = [...els, el("dead", "frame", 0, 0, 1, 1, { isDeleted: true })];
        for (const id of ["missing", "a", "dead"]) {
            const next = markModelFrame(gone, id, NOW);
            expect(next.filter(isModelFrame).map((f) => f.id)).toEqual(["d1"]);
            expect(next).toEqual(gone);
        }
        markModelFrame(els, "d2", NOW);
        expect(isModelFrame(els[1])).toBe(true);
        expect(isModelFrame(els[2])).toBe(false);
    });
});

function drawing(id: string, n: number, minX: number, minY: number, maxX: number, maxY: number): Drawing {
    return { id, n, title: id, bounds: { minX, minY, maxX, maxY } };
}

// a view showing scene x in [x, x + width/zoom], y in [y, y + height/zoom]
function view(x: number, y: number, zoom = 1, width = 1000, height = 600): ViewRect {
    return { scrollX: -x, scrollY: -y, zoom, width, height };
}

describe("drawingInView", () => {
    const d1 = drawing("d1", 1, 0, 0, 800, 500);
    const d2 = drawing("d2", 2, 900, 0, 1500, 400);

    it.each([
        ["the drawing covering most of the view", view(0, 0), "d1"],
        ["the other when it covers more", view(700, 0), "d2"],
        ["the newest when zoomed inside it", view(1000, 100, 4), "d2"],
        ["an earlier one when zoomed inside it", view(100, 100, 4), "d1"],
        ["null when no frame is visible", view(0, 2000), null],
    ])("drawingInView returns %s", (_, rect, want) => {
        expect(drawingInView([d1, d2], rect)).toBe(want);
    });

    it("drawingInView prefers the newer of overlapping drawings that cover the view alike", () => {
        const outer = drawing("outer", 1, 0, 0, 2000, 2000);
        const inner = drawing("inner", 2, 500, 500, 1500, 1500);
        expect(drawingInView([outer, inner], view(600, 600, 2))).toBe("inner");
        expect(drawingInView([], view(0, 0))).toBeNull();
    });

    describe("on a view fitted to a drawing", () => {
        // a tall, narrow drawing fits by its height, so the wide one beside it covers more of the view than it does
        const wide = drawing("wide", 1, 0, 0, 1200, 900);
        const tall = drawing("tall", 2, 1300, 0, 1500, 1000);
        const fit = drawingViewport(tall, 1600, 900);
        const at = (vp: { scrollX: number; scrollY: number; zoom: number }): ViewRect => ({
            ...vp,
            width: 1600,
            height: 900,
        });

        it("is the drawing it was fitted to, whatever shows beside it", () => {
            expect(drawingInView([wide, tall], at(fit))).toBe("wide");
            expect(drawingInView([wide, tall], at(fit), { id: "tall", ...fit })).toBe("tall");
        });

        it("is the drawing covering the most again once the view has moved or zoomed", () => {
            const fitted = { id: "tall", ...fit };
            expect(drawingInView([wide, tall], at({ ...fit, scrollX: fit.scrollX + 40 }), fitted)).toBe("wide");
            expect(drawingInView([wide, tall], at({ ...fit, zoom: fit.zoom * 0.9 }), fitted)).toBe("wide");
        });

        it("is the drawing covering the most when the fitted one is gone from the board", () => {
            expect(drawingInView([wide], at(fit), { id: "tall", ...fit })).toBe("wide");
        });
    });
});

describe("drawingShapes", () => {
    const els = [
        el("a", "rectangle", 0, 0, 10, 10, { frameId: "f1" }),
        el("a-label", "text", 0, 0, 10, 10, { frameId: "f1", containerId: "a" }),
        frame("f1", 0, 0, 100, 100, 1, "One"),
        el("c", "rectangle", 200, 0, 10, 10, { frameId: "f2" }),
        frame("f2", 200, 0, 100, 100, 2, "Two"),
        el("loose", "rectangle", 500, 0, 10, 10),
        el("gone", "rectangle", 0, 0, 10, 10, { frameId: "f1", isDeleted: true }),
    ];

    it("drawingShapes returns a drawing's live children, its frame and other drawings' shapes left out", () => {
        expect(drawingShapes(els, "f1").map((s) => s.id)).toEqual(["a", "a-label"]);
        expect(drawingShapes(els, "f2").map((s) => s.id)).toEqual(["c"]);
    });

    it("drawingShapes is empty for a frame with no children or an id that is not a frame", () => {
        expect(drawingShapes([frame("f1", 0, 0, 1, 1, 1, "One")], "f1")).toEqual([]);
        expect(drawingShapes(els, "nope")).toEqual([]);
    });
});

describe("drawingViewport", () => {
    // Excalidraw maps a scene point to the view as (point + scroll) * zoom
    function centreOnView(d: Drawing, vp: { zoom: number; scrollX: number; scrollY: number }, w: number, h: number) {
        const cx = (d.bounds.minX + d.bounds.maxX) / 2;
        const cy = (d.bounds.minY + d.bounds.maxY) / 2;
        return [(cx + vp.scrollX) * vp.zoom, (cy + vp.scrollY) * vp.zoom, w / 2, h / 2];
    }

    it("fits a wide drawing in a narrow view below 1, whole and centred", () => {
        const d = drawing("wide", 1, 100, 50, 2100, 550); // 2000 x 500
        const vp = drawingViewport(d, 800, 600);
        expect(vp.zoom).toBeCloseTo(0.9 * (800 / 2000), 10);
        expect(vp.zoom).toBeLessThan(0.7); // no READ_ZOOM floor: the whole drawing, narrow cell included
        const [x, y, wantX, wantY] = centreOnView(d, vp, 800, 600);
        expect(x).toBeCloseTo(wantX, 6);
        expect(y).toBeCloseTo(wantY, 6);
    });

    it("fits a tall drawing by its height", () => {
        const d = drawing("tall", 1, 0, 0, 300, 1500);
        expect(drawingViewport(d, 1000, 600).zoom).toBeCloseTo(0.9 * (600 / 1500), 10);
    });

    it("keeps a small drawing at 1 and centred", () => {
        const d = drawing("small", 1, 400, 200, 600, 300); // 200 x 100
        const vp = drawingViewport(d, 1000, 600);
        expect(vp.zoom).toBe(1);
        const [x, y, wantX, wantY] = centreOnView(d, vp, 1000, 600);
        expect(x).toBeCloseTo(wantX, 6);
        expect(y).toBeCloseTo(wantY, 6);
    });

    it("never divides by a zero-size drawing", () => {
        const vp = drawingViewport(drawing("dot", 1, 5, 5, 5, 5), 800, 600);
        expect(vp.zoom).toBe(1);
        expect(Number.isFinite(vp.scrollX) && Number.isFinite(vp.scrollY)).toBe(true);
    });
});

describe("drawingToFit", () => {
    const d1 = drawing("d1", 1, 0, 0, 800, 500);
    const d2 = drawing("d2", 2, 900, 0, 1500, 400);
    const view = { scrollX: -120, scrollY: 40, zoom: 1.6 };

    it("fits a board never opened here to its newest drawing", () => {
        expect(drawingToFit([d1, d2], null)).toBe("d2");
    });

    it("fits the newest drawing when it was left following, even with none newer since", () => {
        expect(drawingToFit([d1], { ...view, following: true, inView: "d1" })).toBe("d1");
        expect(drawingToFit([d1, d2], { ...view, following: true, inView: "d1" })).toBe("d2");
    });

    it("fits the earlier drawing it was left on, whatever landed since", () => {
        expect(drawingToFit([d1, d2], { ...view, following: false, inView: "d1" })).toBe("d1");
    });

    it("fits the newest when the drawing it was left on is gone, or none was kept", () => {
        expect(drawingToFit([d1, d2], { ...view, following: false, inView: "gone" })).toBe("d2");
        expect(drawingToFit([d1, d2], { ...view, following: false })).toBe("d2");
    });

    it("fits nothing when the view was moved by hand: the board shows the very place it was left at", () => {
        const moved = { ...view, moved: true, newest: "d2" };
        expect(drawingToFit([d1, d2], { ...moved, following: false, inView: "d1" })).toBeNull();
        expect(drawingToFit([d1, d2], { ...moved, following: true, inView: "d2" })).toBeNull();
        // between the drawings, on none of them
        expect(drawingToFit([d1, d2], { ...moved, following: false, inView: null })).toBeNull();
    });

    it("fits the newest over a view moved by hand when a newer one landed since on a board left following", () => {
        const left = { ...view, moved: true, following: true, inView: "d1", newest: "d1" };
        expect(drawingToFit([d1, d2], left)).toBe("d2");
        // left on an earlier drawing, what landed since does not take the view away
        expect(drawingToFit([d1, d2], { ...left, following: false })).toBeNull();
    });

    it("fits the newest over a view moved by hand when its drawing is gone", () => {
        const left = { ...view, moved: true, following: false, inView: "gone", newest: "d2" };
        expect(drawingToFit([d1, d2], left)).toBe("d2");
    });

    it("fits nothing on a board with no drawings", () => {
        expect(drawingToFit([], null)).toBeNull();
        expect(drawingToFit([], { ...view, following: false, inView: "d1" })).toBeNull();
    });
});

describe("movedOffFit", () => {
    const fit = { id: "d1", scrollX: -120, scrollY: 40, zoom: 0.52 };
    const at = (over: Partial<ViewRect> = {}): ViewRect => ({
        scrollX: fit.scrollX,
        scrollY: fit.scrollY,
        zoom: fit.zoom,
        width: 1006,
        height: 1048,
        ...over,
    });

    it("is false where the fit put the view, whatever size the canvas has now", () => {
        expect(movedOffFit(at(), fit)).toBe(false);
        expect(movedOffFit(at({ width: 1440 }), fit)).toBe(false);
    });

    it("is true once the view was panned or zoomed, and with no fit at all", () => {
        expect(movedOffFit(at({ scrollX: fit.scrollX + 60 }), fit)).toBe(true);
        expect(movedOffFit(at({ zoom: 0.8 }), fit)).toBe(true);
        expect(movedOffFit(at(), null)).toBe(true);
    });
});

describe("isFollowing", () => {
    const d1 = drawing("d1", 1, 0, 0, 800, 500);
    const d2 = drawing("d2", 2, 900, 0, 1500, 400);

    it("isFollowing is true with no drawings, whatever is in view", () => {
        expect(isFollowing([], null)).toBe(true);
        expect(isFollowing([], "gone")).toBe(true);
    });

    it("isFollowing is true when the newest drawing is in view and false on an earlier one or none", () => {
        expect(isFollowing([d1, d2], "d2")).toBe(true);
        expect(isFollowing([d1, d2], "d1")).toBe(false);
        expect(isFollowing([d1, d2], null)).toBe(false);
        expect(isFollowing([d1], "d1")).toBe(true);
    });
});

describe("rowState", () => {
    const d1 = drawing("d1", 1, 0, 0, 800, 500);
    const d2 = drawing("d2", 2, 900, 0, 1500, 400);
    const d3 = drawing("d3", 3, 1600, 0, 2000, 400);
    const row = (over: Partial<BoardDrawings> = {}): BoardDrawings => ({
        drawings: [
            { id: "d1", n: 1, title: "d1" },
            { id: "d2", n: 2, title: "d2" },
        ],
        inView: "d2",
        ...over,
    });

    it("rowState builds the first row from the drawings, and the one in view", () => {
        expect(rowState(null, [d1, d2], "d1")).toEqual(row({ inView: "d1" }));
        expect(rowState(null, [], null)).toEqual({ drawings: [], inView: null });
    });

    it("rowState returns prev itself when nothing changed", () => {
        const prev = row({ inView: "d2" });
        expect(rowState(prev, [d1, d2], "d2")).toBe(prev);
    });

    it("rowState returns a new row when the drawing in view, a title or the list changes", () => {
        const prev = row();
        expect(rowState(prev, [d1, d2], "d1")).not.toBe(prev);
        expect(rowState(prev, [d1, { ...d2, title: "renamed" }], "d2").drawings[1].title).toBe("renamed");
        expect(rowState(prev, [d1, d2, d3], "d2").drawings.map((d) => d.id)).toEqual(["d1", "d2", "d3"]);
    });

    it("rowState carries which drawing is the model, and is new when the mark moves", () => {
        const prev = row();
        const next = rowState(prev, [d1, { ...d2, main: true }], "d2");
        expect(next).not.toBe(prev);
        expect(next.drawings.map((d) => d.main)).toEqual([undefined, true]);
        expect(rowState(next, [d1, { ...d2, main: true }], "d2")).toBe(next);
        expect(
            rowState(
                next,
                [
                    { ...d1, main: true },
                    { ...d2, main: false },
                ],
                "d2"
            ).drawings.map((d) => d.main)
        ).toEqual([true, false]);
    });
});

describe("afterLanding", () => {
    const d1 = drawing("d1", 1, 0, 0, 800, 500);
    const d2 = drawing("d2", 2, 900, 0, 1500, 400);
    const d3 = drawing("d3", 3, 1600, 0, 2000, 400);

    it("afterLanding fits a new drawing while following, and a seen canvas leaves it read", () => {
        expect(afterLanding(["d1", "d2"], true, "d2", [d1, d2, d3], undefined, true)).toEqual({
            fit: "d3",
            unread: null,
        });
    });

    it("afterLanding still fits a new drawing while following on a canvas nobody sees, but leaves it unread", () => {
        expect(afterLanding(["d1", "d2"], true, "d2", [d1, d2, d3], undefined, false)).toEqual({
            fit: "d3",
            unread: "d3",
        });
    });

    it("afterLanding marks a new drawing unread while on an earlier one, and fits nothing", () => {
        expect(afterLanding(["d1", "d2"], false, "d1", [d1, d2, d3], undefined, true)).toEqual({
            fit: null,
            unread: "d3",
        });
    });

    it("afterLanding fits the first drawing of an empty board, which follows", () => {
        expect(afterLanding([], true, null, [d1], undefined, true)).toEqual({ fit: "d1", unread: null });
    });

    it("afterLanding refits an edit of the drawing in view, unread only on a canvas nobody sees", () => {
        expect(afterLanding(["d1", "d2"], false, "d1", [d1, d2], "d1", true)).toEqual({ fit: "d1", unread: null });
        expect(afterLanding(["d1", "d2"], true, "d2", [d1, d2], "d2", true)).toEqual({ fit: "d2", unread: null });
        expect(afterLanding(["d1", "d2"], true, "d2", [d1, d2], "d2", false)).toEqual({ fit: "d2", unread: "d2" });
    });

    it("afterLanding leaves the view alone for an edit of a drawing out of view, and marks it unread", () => {
        expect(afterLanding(["d1", "d2"], true, "d2", [d1, d2], "d1", true)).toEqual({ fit: null, unread: "d1" });
    });

    it("afterLanding does nothing when no drawing was added and none edited", () => {
        expect(afterLanding(["d1", "d2"], true, "d2", [d1, d2], undefined, true)).toEqual({ fit: null, unread: null });
        expect(afterLanding(["d1", "d2"], false, null, [d1, d2], undefined, false)).toEqual({
            fit: null,
            unread: null,
        });
        // the edited drawing is not on the board
        expect(afterLanding(["d1", "d2"], false, null, [d1, d2], "gone", false)).toEqual({ fit: null, unread: null });
    });

    it("afterLanding treats a new drawing as new even when the answer names an edited id", () => {
        // an edit whose frame was gone lands new: the answer names the old id, the drawing is another
        expect(afterLanding(["d1", "d2"], true, "d2", [d1, d2, d3], "d2", true)).toEqual({ fit: "d3", unread: null });
        expect(afterLanding(["d1", "d2"], false, "d2", [d1, d2, d3], "d2", true)).toEqual({
            fit: null,
            unread: "d3",
        });
    });

    it("afterLanding on a closed board's file leaves what the answer drew unread", () => {
        expect(afterLanding(["d1"], false, null, [d1, d2], undefined, false)).toEqual({ fit: null, unread: "d2" });
        expect(afterLanding(["d1", "d2"], false, null, [d1, d2], "d1", false)).toEqual({ fit: null, unread: "d1" });
    });
});

describe("stepDrawing", () => {
    const ds = [{ id: "a" }, { id: "b" }, { id: "c" }];

    it("steps to the drawing after or before the one in view", () => {
        expect(stepDrawing(ds, "b", 1)).toBe("c");
        expect(stepDrawing(ds, "b", -1)).toBe("a");
    });

    it("stops at either end, without wrapping", () => {
        expect(stepDrawing(ds, "c", 1)).toBeNull();
        expect(stepDrawing(ds, "a", -1)).toBeNull();
    });

    it("with none in view, goes to the first or the last", () => {
        expect(stepDrawing(ds, null, 1)).toBe("a");
        expect(stepDrawing(ds, null, -1)).toBe("c");
        expect(stepDrawing(ds, "gone", 1)).toBe("a");
    });

    it("has nowhere to go with no drawings", () => {
        expect(stepDrawing([], null, 1)).toBeNull();
    });
});
