import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { describe, expect, it } from "vitest";
import {
    BoardFileError,
    NUNITO,
    applyAnswer,
    facesToLoad,
    liveTextFaces,
    needsNunito,
    parseBoardFile,
    serializeBoard,
    shapeCount,
    spreadGrown,
    unloadedFaces,
    withReadableFont,
    wrapEarlier,
    type BoardScene,
} from "./boardmodel";
import { SHAPE_GAP } from "./boardspread";

const NOW = new Date(2026, 10, 12, 16, 4).getTime();

function base(id: string, type: string, x: number, y: number, w: number, h: number, extra: object = {}) {
    return {
        id,
        type,
        x,
        y,
        width: w,
        height: h,
        strokeColor: "#1e1e1e",
        backgroundColor: "transparent",
        fillStyle: "solid",
        strokeWidth: 2,
        strokeStyle: "solid",
        roundness: null,
        roughness: 1,
        opacity: 100,
        angle: 0,
        seed: 1,
        version: 1,
        versionNonce: 1,
        index: null,
        isDeleted: false,
        groupIds: [],
        frameId: null,
        boundElements: null,
        updated: 1,
        link: null,
        locked: false,
        ...extra,
    } as unknown as ExcalidrawElement;
}

function rect(id: string, x: number, y: number, w: number, h: number, extra: object = {}) {
    return base(id, "rectangle", x, y, w, h, extra);
}

function text(id: string, x: number, y: number, t: string, extra: object = {}) {
    return base(id, "text", x, y, t.length * 10, 20, {
        text: t,
        originalText: t,
        fontSize: 20,
        fontFamily: 5,
        textAlign: "left",
        verticalAlign: "top",
        containerId: null,
        autoResize: true,
        lineHeight: 1.25,
        ...extra,
    });
}

function emptyScene(elements: ExcalidrawElement[] = []): BoardScene {
    return { arc: { name: "Startup flow", createdts: 1 }, elements, appState: {}, files: {} };
}

// a box with a bound label, as Excalidraw links them both ways
function labelled(id: string, x: number, y: number, label: string): ExcalidrawElement[] {
    return [
        rect(id, x, y, 200, 80, { boundElements: [{ type: "text", id: `${id}-label` }] }),
        text(`${id}-label`, x + 60, y + 30, label, {
            containerId: id,
            textAlign: "center",
            verticalAlign: "middle",
        }),
    ];
}

const userNote = text("user-note", 0, 0, "my note");
const userRect = rect("user-rect", 0, 40, 100, 60);

function drawnOnce(): BoardScene {
    return emptyScene([userNote, userRect, ...labelled("box", 200, 0, "wavesrv")]);
}

describe("parseBoardFile / serializeBoard", () => {
    it("round-trips and keeps arc as the first key", () => {
        const scene = drawnOnce();
        const textOut = serializeBoard(scene);
        expect(Object.keys(JSON.parse(textOut))[0]).toBe("arc");
        expect(textOut.indexOf('"arc"')).toBeLessThan(textOut.indexOf('"elements"'));
        const back = parseBoardFile(textOut);
        expect(back.arc).toEqual(JSON.parse(JSON.stringify(scene.arc)));
        expect(back.elements).toEqual(JSON.parse(JSON.stringify(scene.elements)));
    });

    it("drops deleted elements when saving", () => {
        const scene = emptyScene([userRect, { ...userNote, isDeleted: true } as ExcalidrawElement]);
        expect(parseBoardFile(serializeBoard(scene)).elements.map((el) => el.id)).toEqual(["user-rect"]);
    });

    it("refuses a damaged file", () => {
        const good = serializeBoard(drawnOnce());
        expect(() => parseBoardFile(good.slice(0, good.length - 40))).toThrow(BoardFileError);
        expect(() => parseBoardFile("[]")).toThrow(BoardFileError);
        expect(() => parseBoardFile('{"type":"excalidraw","elements":[]}')).toThrow(/no arc record/);
        expect(() => parseBoardFile('{"arc":{"name":"x"},"elements":{}}')).toThrow(/elements/);
    });

    it("reads a file with no elements, appState or files as an empty board", () => {
        const scene = parseBoardFile('{"arc":{"name":"x","createdts":1}}');
        expect(scene).toMatchObject({ elements: [], appState: {}, files: {} });
    });
});

function answer(extra: Partial<BoardAnswer> = {}): BoardAnswer {
    return { id: "ans1", project: "arcterm", boardid: "0a1b2c3d", turnid: "turn1", ts: NOW, ...extra };
}

// an edit of drawing d1, so the tests below see the answer land as it is, unmoved
function edit(extra: Partial<BoardAnswer> = {}): BoardAnswer {
    return answer({ drawingid: "d1", ...extra });
}

function byId(scene: BoardScene, id: string): any {
    return scene.elements.find((el) => el.id === id);
}

function frameEl(id: string, x: number, y: number, w: number, h: number, n: number | null, name: string) {
    return base(id, "frame", x, y, w, h, { name, customData: n == null ? undefined : { arcDrawing: n } });
}

function framesOf(scene: BoardScene): any[] {
    return scene.elements.filter((el) => el.type === "frame" && !el.isDeleted);
}

// a board whose shapes are all drawing d1, its children before it as Excalidraw orders them
function inDrawing(elements: ExcalidrawElement[]): BoardScene {
    const children = elements.map((el) => ({ ...el, frameId: "d1" }) as ExcalidrawElement);
    return emptyScene([...children, frameEl("d1", -40, -40, 2000, 2000, 1, "First")]);
}

function boundsOf(els: readonly any[]) {
    const pts = els.flatMap((el) =>
        el.points
            ? el.points.map(([px, py]: number[]) => [el.x + px, el.y + py])
            : [
                  [el.x, el.y],
                  [el.x + el.width, el.y + el.height],
              ]
    );
    return {
        minX: Math.min(...pts.map((p: number[]) => p[0])),
        minY: Math.min(...pts.map((p: number[]) => p[1])),
        maxX: Math.max(...pts.map((p: number[]) => p[0])),
        maxY: Math.max(...pts.map((p: number[]) => p[1])),
    };
}

function expectInside(frame: any, els: readonly any[]) {
    const b = boundsOf(els);
    expect(b.minX).toBeGreaterThanOrEqual(frame.x);
    expect(b.minY).toBeGreaterThanOrEqual(frame.y);
    expect(b.maxX).toBeLessThanOrEqual(frame.x + frame.width);
    expect(b.maxY).toBeLessThanOrEqual(frame.y + frame.height);
}

describe("applyAnswer: links", () => {
    it("links an overview box to the new drawing the same answer adds (@new)", () => {
        const scene = inDrawing([rect("box", 0, 0, 100, 40)]);
        const added = [rect("detail", 0, 0, 100, 40)];
        const update = JSON.stringify([{ id: "box", link: "@new" }]);
        const { scene: next, drawingId } = applyAnswer(scene, answer({ title: "Detail", update }), added, NOW);
        expect(drawingId).not.toBe("d1");
        expect(byId(next, "box").link).toBe(`?element=${drawingId}`);
    });

    it("makes a bare id a link, on an added shape and on an update, and clears one with an empty link", () => {
        const scene = inDrawing([rect("a", 0, 0, 100, 40), { ...rect("b", 0, 100, 100, 40), link: "?element=a" }]);
        const added = [{ ...rect("back", 0, 200, 100, 40), link: "d1" } as ExcalidrawElement];
        const update = JSON.stringify([
            { id: "a", link: "b" },
            { id: "b", link: "" },
        ]);
        const { scene: next } = applyAnswer(scene, edit({ update }), added, NOW);
        expect(byId(next, "back").link).toBe("?element=d1");
        expect(byId(next, "a").link).toBe("?element=b");
        expect(byId(next, "b").link).toBeNull();
    });
});

describe("applyAnswer", () => {
    it("adds the converted shapes", () => {
        const scene = inDrawing(labelled("wavesrv", 0, 0, "wavesrv"));
        const added = labelled("db", 0, 200, "SQLite");
        const { scene: next, shapeIds, textIds } = applyAnswer(scene, edit({ add: "[]" }), added, NOW);
        expect(next.elements.map((el) => el.id)).toEqual(["wavesrv", "wavesrv-label", "db", "db-label", "d1"]);
        // the bound label is part of its box: Show selects the box
        expect(shapeIds).toEqual(["db"]);
        expect(textIds).toEqual([]);
        expect(scene.elements).toHaveLength(3);
    });

    it("patches an update and bumps its version", () => {
        const scene = inDrawing([rect("a", 0, 0, 100, 40), text("note", 0, 100, "old")]);
        const update = JSON.stringify([
            { id: "a", x: 10, width: 150, strokeColor: "#e03131", backgroundColor: "#ffc9c9" },
            { id: "note", text: "new words" },
        ]);
        const { scene: next, shapeIds, textIds } = applyAnswer(scene, edit({ update }), [], NOW);
        const a = byId(next, "a");
        expect(a).toMatchObject({
            x: 10,
            y: 0,
            width: 150,
            height: 40,
            strokeColor: "#e03131",
            backgroundColor: "#ffc9c9",
            version: 2,
            updated: NOW,
        });
        expect(byId(next, "note")).toMatchObject({ text: "new words", originalText: "new words", version: 2 });
        expect(shapeIds).toEqual(["a", "note"]);
        expect(textIds).toEqual(["note"]);
    });

    it("moves a container's bound text with it", () => {
        const scene = inDrawing(labelled("wavesrv", 0, 0, "wavesrv"));
        const update = JSON.stringify([{ id: "wavesrv", x: 100, y: 50 }]);
        const { scene: next, shapeIds } = applyAnswer(scene, edit({ update }), [], NOW);
        expect(byId(next, "wavesrv")).toMatchObject({ x: 100, y: 50 });
        expect(byId(next, "wavesrv-label")).toMatchObject({ x: 160, y: 80, version: 2 });
        expect(shapeIds).toEqual(["wavesrv"]);
    });

    it("sets a label on the container's bound text", () => {
        const scene = inDrawing([...labelled("wavesrv", 0, 0, "wavesrv"), rect("bare", 300, 0, 100, 40)]);
        const update = JSON.stringify([
            { id: "wavesrv", label: "wavesrv (Go)" },
            { id: "bare", label: "store" },
        ]);
        const { scene: next, shapeIds, textIds } = applyAnswer(scene, edit({ update }), [], NOW);
        expect(byId(next, "wavesrv-label")).toMatchObject({
            text: "wavesrv (Go)",
            originalText: "wavesrv (Go)",
            version: 2,
        });
        // a box with no label gets one, bound both ways
        const made = next.elements.find((el) => el.type === "text" && (el as any).containerId === "bare") as any;
        expect(made).toMatchObject({ text: "store", originalText: "store", isDeleted: false });
        expect(byId(next, "bare").boundElements).toEqual([{ type: "text", id: made.id }]);
        expect(shapeIds).toEqual(["wavesrv", "bare"]);
        expect(textIds).toEqual(["wavesrv-label", made.id]);
    });

    it("removes a shape with its bound text", () => {
        const scene = inDrawing([...labelled("wavesrv", 0, 0, "wavesrv"), rect("keep", 300, 0, 100, 40)]);
        const { scene: next, shapeIds } = applyAnswer(scene, edit({ remove: ["wavesrv"] }), [], NOW);
        expect(byId(next, "wavesrv")).toMatchObject({ isDeleted: true, version: 2 });
        expect(byId(next, "wavesrv-label")).toMatchObject({ isDeleted: true, version: 2 });
        expect(byId(next, "keep").isDeleted).toBe(false);
        expect(shapeIds).toEqual([]);
    });

    it("skips ids the board no longer has", () => {
        const gone = rect("gone", 0, 0, 100, 40, { isDeleted: true });
        const mine = rect("mine", 0, 200, 100, 40);
        const scene = inDrawing([gone, mine]);
        const update = JSON.stringify([
            { id: "gone", x: 50 },
            { id: "missing", label: "x" },
        ]);
        const { scene: next, shapeIds } = applyAnswer(
            scene,
            edit({ update, remove: ["missing", "gone"] }),
            [rect("added", 0, 400, 100, 40)],
            NOW
        );
        expect(byId(next, "gone")).toBe(byId(scene, "gone"));
        expect(byId(next, "mine")).toBe(byId(scene, "mine"));
        expect(next.elements.map((el) => el.id)).toEqual(["gone", "mine", "added", "d1"]);
        expect(shapeIds).toEqual(["added"]);
    });

    it("refuses an update that is not a list", () => {
        expect(() => applyAnswer(emptyScene(), answer({ update: '{"id":"a"}' }), [], NOW)).toThrow(/not a list/);
    });
});

describe("applyAnswer: what it marks", () => {
    // a three-node flow with two arrows, drawn under `tag` so a redraw's shapes have ids of their own
    const flowOf = (tag = ""): ExcalidrawElement[] => [
        ...labelled(`a${tag}`, 0, 0, "Client"),
        ...labelled(`b${tag}`, 400, 0, "wavesrv"),
        ...labelled(`c${tag}`, 800, 0, "SQLite"),
        arrow(`ab${tag}`, 200, 40, `a${tag}`, `b${tag}`),
        arrow(`bc${tag}`, 600, 40, `b${tag}`, `c${tag}`),
    ];
    const graph = '{"nodes":[]}';

    it("marks an edit's added shape as added and its updated shape as changed, a bound text left out", () => {
        const scene = inDrawing([rect("a", 0, 0, 100, 40), rect("b", 0, 100, 100, 40)]);
        const update = JSON.stringify([{ id: "a", strokeColor: "#e03131" }]);
        const { marks, renamed, shapeIds } = applyAnswer(
            scene,
            edit({ update }),
            labelled("db", 0, 200, "SQLite"),
            NOW
        );
        expect(marks).toEqual({ added: ["db"], changed: ["a"] });
        expect(renamed).toEqual({});
        // shapeIds keeps its meaning: added then changed
        expect(shapeIds).toEqual(["db", "a"]);
    });

    it("marks an update of an id it also added as added only", () => {
        const scene = inDrawing([rect("a", 0, 0, 100, 40)]);
        const update = JSON.stringify([{ id: "n", strokeColor: "#e03131" }]);
        const { marks } = applyAnswer(scene, edit({ update }), [rect("n", 0, 100, 100, 40)], NOW);
        expect(marks).toEqual({ added: ["n"], changed: [] });
    });

    it("marks each updated shape once, and only the ones still on the board", () => {
        const scene = inDrawing([rect("a", 0, 0, 100, 40), rect("b", 0, 100, 100, 40), rect("c", 0, 200, 100, 40)]);
        const update = JSON.stringify([
            { id: "a", x: 10 },
            { id: "a", strokeColor: "#e03131" },
            { id: "b", x: 10 },
            { id: "missing", x: 10 },
        ]);
        // "b" is removed in the same answer, and so is the shape it added
        const { marks } = applyAnswer(
            scene,
            edit({ update, remove: ["b", "n2"] }),
            [rect("n1", 0, 300, 100, 40), rect("n2", 0, 400, 100, 40)],
            NOW
        );
        expect(marks).toEqual({ added: ["n1"], changed: ["a"] });
    });

    it("marks nothing for a new drawing, whether it names no drawing or one that is not on the board", () => {
        const scene = inDrawing([rect("a", 0, 0, 100, 40)]);
        const update = JSON.stringify([{ id: "a", strokeColor: "#e03131" }]);
        for (const own of [answer({ add: "[]", title: "Fresh", update }), edit({ drawingid: "missing", update })]) {
            const { marks, renamed, drawingId } = applyAnswer(scene, own, [rect("n", 0, 0, 100, 40)], NOW);
            expect(drawingId).not.toBe("d1");
            expect(marks).toEqual({ added: [], changed: [] });
            expect(renamed).toEqual({});
        }
    });

    it("marks only what a redraw added, not the nodes it drew again unchanged, and says which drawn shape took each one's place", () => {
        const scene = inDrawing(flowOf());
        const added = [...flowOf("_2"), ...labelled("d_2", 1200, 0, "cache"), arrow("cd_2", 1000, 40, "c_2", "d_2")];
        const { marks, renamed, shapeIds } = applyAnswer(scene, edit({ graph }), added, NOW);
        expect(marks).toEqual({ added: ["d_2", "cd_2"], changed: [] });
        expect(renamed).toEqual({ a: "a_2", b: "b_2", c: "c_2", ab: "ab_2", bc: "bc_2" });
        // shapeIds still lists every shape of the redrawn drawing
        expect(shapeIds).toEqual(["a_2", "b_2", "c_2", "ab_2", "bc_2", "d_2", "cd_2"]);
    });

    it("marks nothing for a redraw that drew the same graph again", () => {
        const { marks, renamed } = applyAnswer(inDrawing(flowOf()), edit({ graph }), flowOf("_2"), NOW);
        expect(marks).toEqual({ added: [], changed: [] });
        expect(Object.keys(renamed)).toHaveLength(5);
    });

    it("marks a node a redraw reworded as added, with the arrows on it", () => {
        const reworded = [
            ...labelled("a_2", 0, 0, "Client"),
            ...labelled("b_2", 400, 0, "the server"),
            ...labelled("c_2", 800, 0, "SQLite"),
            arrow("ab_2", 200, 40, "a_2", "b_2"),
            arrow("bc_2", 600, 40, "b_2", "c_2"),
        ];
        const { marks, renamed } = applyAnswer(inDrawing(flowOf()), edit({ graph }), reworded, NOW);
        expect(marks).toEqual({ added: ["b_2", "ab_2", "bc_2"], changed: [] });
        expect(renamed).toEqual({ a: "a_2", c: "c_2" });
    });

    it("keeps a redraw's matching to the drawing it edits: another drawing's shapes are not replaced", () => {
        const scene = emptyScene([
            ...labelled("o", 0, 0, "Client").map((el) => ({ ...el, frameId: "d2" }) as ExcalidrawElement),
            frameEl("d2", -40, -40, 400, 200, 2, "Second"),
            ...labelled("x", 0, 400, "Client").map((el) => ({ ...el, frameId: "d1" }) as ExcalidrawElement),
            frameEl("d1", -40, 360, 400, 200, 1, "First"),
        ]);
        const {
            scene: landed,
            marks,
            renamed,
        } = applyAnswer(scene, edit({ graph }), labelled("n", 0, 0, "Client"), NOW);
        // matched to the Client it replaced in d1, not the one in d2, which stays
        expect(renamed).toEqual({ x: "n" });
        expect(marks).toEqual({ added: [], changed: [] });
        expect(byId(landed, "o").isDeleted).toBe(false);
        expect(byId(landed, "x").isDeleted).toBe(true);
    });

    it("marks every shape of a redraw of an emptied drawing as added", () => {
        const emptied = emptyScene([
            rect("gone", 0, 0, 100, 40, { frameId: "d1", isDeleted: true }),
            frameEl("d1", 200, 100, 300, 300, 1, "First"),
        ]);
        const { marks, renamed } = applyAnswer(emptied, edit({ graph }), [rect("n", 7, 9, 100, 40)], NOW);
        expect(marks).toEqual({ added: ["n"], changed: [] });
        expect(renamed).toEqual({});
    });
});

// an arrow as convertToExcalidrawElements leaves one bound to existing shapes: a 100px stub where its x, y put it
function arrow(id: string, x: number, y: number, start: string | null, end: string | null, extra: object = {}) {
    return base(id, "arrow", x, y, 99, 0, {
        points: [
            [0, 0],
            [99, 0],
        ],
        startBinding: start ? { elementId: start, focus: 0.4, gap: 1 } : null,
        endBinding: end ? { elementId: end, focus: 0.4, gap: 20 } : null,
        elbowed: false,
        ...extra,
    });
}

function ends(el: any): [number, number][] {
    return [el.points[0], el.points[el.points.length - 1]].map(([px, py]) => [el.x + px, el.y + py]);
}

// distance from a point to a box's outline, negative inside
function outside([x, y]: [number, number], b: any): number {
    const dx = Math.max(b.x - x, x - (b.x + b.width));
    const dy = Math.max(b.y - y, y - (b.y + b.height));
    return dx > 0 || dy > 0 ? Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) : Math.max(dx, dy);
}

describe("applyAnswer arrow routing", () => {
    it("lays an added arrow between the shapes it binds", () => {
        const a = rect("a", 0, 0, 200, 80);
        const b = rect("b", 600, 400, 200, 80);
        const scene = inDrawing([a, b]);
        const stub = arrow("ab", 200, 40, "a", "b", { boundElements: [{ type: "text", id: "ab-label" }] });
        const label = text("ab-label", 230, 30, "calls", { containerId: "ab" });
        const { scene: next } = applyAnswer(scene, edit({ add: "[]" }), [stub, label], NOW);
        const routed = byId(next, "ab");
        const [start, end] = ends(routed);
        expect(outside(start, a)).toBeGreaterThan(0);
        expect(outside(start, a)).toBeLessThan(20);
        expect(outside(end, b)).toBeGreaterThan(0);
        expect(outside(end, b)).toBeLessThan(20);
        expect(routed.width).toBeCloseTo(Math.abs(end[0] - start[0]));
        expect(routed.height).toBeCloseTo(Math.abs(end[1] - start[1]));
        // the label sits on the arrow's middle
        const l = byId(next, "ab-label");
        expect(l.x + l.width / 2).toBeCloseTo((start[0] + end[0]) / 2);
        expect(l.y + l.height / 2).toBeCloseTo((start[1] + end[1]) / 2);
    });

    it("re-routes an arrow whose shape the answer moves, and leaves other arrows alone", () => {
        const a = rect("a", 0, 0, 200, 80);
        const b = rect("b", 300, 0, 200, 80);
        const c = rect("c", 0, 300, 200, 80);
        const ab = arrow("ab", 200, 40, "a", "b");
        const ac = arrow("ac", 100, 80, "a", "c");
        const scene = inDrawing([a, b, c, ab, ac]);
        const update = JSON.stringify([{ id: "b", x: 300, y: 500 }]);
        const { scene: next, shapeIds } = applyAnswer(scene, edit({ update }), [], NOW);
        const [, end] = ends(byId(next, "ab"));
        expect(outside(end, byId(next, "b"))).toBeGreaterThan(0);
        expect(outside(end, byId(next, "b"))).toBeLessThan(20);
        expect(byId(next, "ab").version).toBe(2);
        expect(byId(next, "ac")).toBe(byId(scene, "ac"));
        expect(shapeIds).toEqual(["b"]);
    });

    it("keeps an arrow's free end where it was", () => {
        const a = rect("a", 0, 0, 200, 80);
        const free = arrow("free", 500, 300, "a", null);
        const { scene: next } = applyAnswer(inDrawing([a]), edit({ add: "[]" }), [free], NOW);
        const [start, end] = ends(byId(next, "free"));
        expect(end).toEqual([599, 300]);
        expect(outside(start, a)).toBeGreaterThan(0);
        expect(outside(start, a)).toBeLessThan(20);
    });

    it("leaves an arrow between overlapping shapes as drawn", () => {
        const a = rect("a", 0, 0, 200, 80);
        const b = rect("b", 50, 20, 200, 80);
        const ab = arrow("ab", 200, 40, "a", "b");
        const { scene: next } = applyAnswer(inDrawing([a, b]), edit({ add: "[]" }), [ab], NOW);
        // left as drawn, though landing in the drawing sets its frameId
        expect(byId(next, "ab")).toMatchObject({ x: ab.x, y: ab.y, points: (ab as any).points, version: 1 });
    });
});

describe("applyAnswer drawings", () => {
    it("lands a new drawing on an empty board as frame 1 at the origin, holding every added shape", () => {
        const added = [...labelled("api", 300, 200, "api"), rect("db", 300, 400, 100, 40)];
        const { scene: next, drawingId } = applyAnswer(
            emptyScene(),
            answer({ add: "[]", title: "Request flow" }),
            added,
            NOW
        );
        const frames = framesOf(next);
        expect(frames).toHaveLength(1);
        const [f] = frames;
        expect(f).toMatchObject({ id: drawingId, name: "Request flow", customData: { arcDrawing: 1 }, x: 0, y: 0 });
        const children = ["api", "api-label", "db"].map((id) => byId(next, id));
        expect(children.map((c) => c.frameId)).toEqual([f.id, f.id, f.id]);
        expectInside(f, children);
        // excalidraw keeps a frame after its children
        expect(next.elements[next.elements.length - 1].id).toBe(f.id);
    });

    it("lands a new drawing numbered max+1, right of every shape and top-aligned with the topmost", () => {
        const scene = emptyScene([
            rect("a", 0, 0, 200, 80, { frameId: "d3" }),
            frameEl("d3", -20, -50, 600, 300, 3, "Third"),
            rect("loose", 900, 100, 100, 100),
        ]);
        const { scene: next, drawingId } = applyAnswer(
            scene,
            answer({ add: "[]", title: "Next" }),
            [rect("n1", -500, -500, 100, 40), rect("n2", -500, -300, 100, 40)],
            NOW
        );
        const f = byId(next, drawingId);
        expect(framesOf(next)).toHaveLength(2);
        expect(f).toMatchObject({ name: "Next", customData: { arcDrawing: 4 }, y: -50 });
        // everything on the board ends at x 1000 (the loose rectangle); the frame starts 120 right of that
        expect(f.x).toBe(1120);
        expectInside(f, [byId(next, "n1"), byId(next, "n2")]);
        // the drawing keeps its own layout
        expect(byId(next, "n2").y - byId(next, "n1").y).toBe(200);
        expect(byId(next, "loose")).toBe(scene.elements[2]);
    });

    it("lands an edit in the named drawing, growing it to hold the new shapes", () => {
        const scene = emptyScene([
            rect("a", 0, 0, 200, 80, { frameId: "d1" }),
            frameEl("d1", -20, -20, 240, 120, 1, "First"),
            rect("b", 400, 0, 100, 40, { frameId: "d2" }),
            frameEl("d2", 380, -20, 140, 80, 2, "Second"),
        ]);
        const { scene: next, drawingId } = applyAnswer(
            scene,
            edit({ add: "[]", title: "Ignored" }),
            labelled("z", 0, 300, "cache"),
            NOW
        );
        expect(drawingId).toBe("d1");
        expect(framesOf(next).map((f) => f.id)).toEqual(["d1", "d2"]);
        const d1 = byId(next, "d1");
        expect(d1).toMatchObject({ name: "First", version: 2 });
        expect(byId(next, "z")).toMatchObject({ x: 0, y: 300, frameId: "d1" });
        expect(byId(next, "z-label").frameId).toBe("d1");
        expectInside(d1, [byId(next, "a"), byId(next, "z"), byId(next, "z-label")]);
        const ids = next.elements.map((el) => el.id);
        expect(ids.indexOf("z-label")).toBeLessThan(ids.indexOf("d1"));
        expect(byId(next, "d2")).toBe(scene.elements[3]);
    });

    it("deletes a whole drawing when an edit removes its shapes and its frame", () => {
        const scene = emptyScene([
            rect("a", 0, 0, 200, 80, { frameId: "d1" }),
            frameEl("d1", -20, -20, 240, 120, 1, "First"),
            rect("b", 400, 0, 100, 40, { frameId: "d2" }),
            frameEl("d2", 380, -20, 140, 80, 2, "Second"),
        ]);
        const { scene: next, shapeIds } = applyAnswer(
            scene,
            edit({ remove: ["a", "d1"], title: "First, gone" }),
            [],
            NOW
        );
        expect(byId(next, "a").isDeleted).toBe(true);
        expect(byId(next, "d1").isDeleted).toBe(true);
        expect(framesOf(next).map((f) => f.id)).toEqual(["d2"]);
        expect(byId(next, "d2")).toBe(scene.elements[3]);
        expect(shapeIds).toEqual([]);
    });

    it("fits an edited drawing's frame to its text as measured", () => {
        const scene = emptyScene([
            text("note", 0, 0, "short", { frameId: "d1" }),
            frameEl("d1", -40, -40, 130, 100, 1, "First"),
        ]);
        const update = JSON.stringify([{ id: "note", text: "a much longer note than before" }]);
        // stands in for Excalidraw's measuring: the changed text comes out 400 wide and 60 tall
        const measureText = (els: readonly ExcalidrawElement[], ids: readonly string[]) =>
            els.map((el) => (ids.includes(el.id) ? ({ ...el, width: 400, height: 60 } as ExcalidrawElement) : el));
        const { scene: next } = applyAnswer(scene, edit({ update }), [], NOW, measureText);
        expect(byId(next, "note")).toMatchObject({ x: 0, y: 0, width: 400, height: 60 });
        expect(byId(next, "d1")).toMatchObject({ x: -40, y: -40, width: 480, height: 140 });
    });

    it("moves a box its grown neighbour now covers down past it, label and arrow along (board 50e11bad)", () => {
        const scene = inDrawing([
            ...labelled("top", 0, 0, "S0 xong"),
            ...labelled("next", 0, 100, "Tiếp theo"),
            ...labelled("left", -400, 100, "Chờ student"),
            arrow("go", -200, 140, "left", "next"),
        ]);
        const update = JSON.stringify([{ id: "top", label: "five long lines" }]);
        // stands in for Excalidraw's measuring and fitContainers: the label grows "top" to 300 tall
        const measureText = (els: readonly ExcalidrawElement[]) =>
            els.map((el) => (el.id === "top" ? ({ ...el, height: 300 } as ExcalidrawElement) : el));
        const result = applyAnswer(scene, edit({ update }), [], NOW, measureText);
        const next = result.scene;
        expect(byId(next, "top")).toMatchObject({ y: 0, height: 300 });
        expect(byId(next, "next").y).toBe(300 + SHAPE_GAP);
        expect(byId(next, "next-label").y).toBe(300 + SHAPE_GAP + 30);
        expect(byId(next, "left").y).toBe(100);
        // the arrow runs to "next" where it went
        expect(outside(ends(byId(next, "go"))[1], byId(next, "next"))).toBeGreaterThan(0);
        expect(outside(ends(byId(next, "go"))[1], byId(next, "next"))).toBeLessThan(20);
        expect(result.spread).toBe(1);
        expect(result.overlaps).toEqual([]);
        // the frame fits the drawing as spread
        expect(byId(next, "d1").y + byId(next, "d1").height).toBeGreaterThanOrEqual(300 + SHAPE_GAP + 80);
    });

    it("spreads a box that grew when the text was measured again, and grows its drawing to hold it (spreadGrown)", () => {
        const before = [
            rect("a", 0, 0, 200, 80, { frameId: "d1" }),
            rect("b", 0, 100, 200, 80, { frameId: "d1" }),
            frameEl("d1", -40, -40, 280, 260, 1, "First"),
            frameEl("d2", 360, -40, 200, 200, 2, "Second"),
        ];
        const after = before.map((el) => (el.id === "a" ? ({ ...el, height: 300 } as ExcalidrawElement) : el));
        const out = spreadGrown(before, after, NOW);
        const find = (id: string) => out.find((el) => el.id === id) as any;
        expect(find("b").y).toBe(300 + SHAPE_GAP);
        // the frame reaches past b, padded
        expect(find("d1").y + find("d1").height).toBe(300 + SHAPE_GAP + 80 + 40);
        expect(find("d1").width).toBe(280);
        // nothing grew: the same list back
        expect(spreadGrown(before, before, NOW)).toEqual(before);
    });

    it("leaves shapes the turn did not touch where they are, even when they overlap", () => {
        const scene = inDrawing([rect("a", 0, 0, 200, 100), rect("b", 0, 50, 200, 100), rect("c", 600, 0, 100, 40)]);
        const update = JSON.stringify([{ id: "c", strokeColor: "#e03131" }]);
        const result = applyAnswer(scene, edit({ update }), [], NOW);
        expect(byId(result.scene, "b").y).toBe(50);
        expect(result.spread).toBe(0);
    });

    it("hands the measuring function the changed text, and reports those ids", () => {
        const scene = inDrawing([rect("a", 0, 0, 100, 40), text("note", 0, 100, "old")]);
        const update = JSON.stringify([{ id: "note", text: "new words" }]);
        const seen: string[][] = [];
        const measureText = (els: readonly ExcalidrawElement[], ids: readonly string[]) => {
            seen.push([...ids]);
            return [...els];
        };
        const { textIds } = applyAnswer(scene, edit({ update }), [], NOW, measureText);
        expect(seen).toEqual([["note"]]);
        expect(textIds).toEqual(["note"]);
    });

    it("gives a label made for a shape in a drawing that drawing", () => {
        const scene = inDrawing([rect("bare", 0, 0, 100, 40)]);
        const update = JSON.stringify([{ id: "bare", label: "store" }]);
        const { scene: next } = applyAnswer(scene, edit({ update }), [], NOW);
        const ids = next.elements.map((el) => el.id);
        const made = next.elements.find((el) => el.type === "text") as any;
        expect(made.frameId).toBe("d1");
        expect(ids.indexOf(made.id)).toBeLessThan(ids.indexOf("d1"));
        // right after its container
        expect(ids.indexOf(made.id)).toBe(ids.indexOf("bare") + 1);
    });

    it.each([
        ["deleted since the ask", true],
        ["never on the board", false],
    ])("lands an edit of a drawing %s as a new drawing", (_, deleted) => {
        const scene = emptyScene([
            rect("a", 0, 0, 200, 80, { frameId: "gone" }),
            frameEl("gone", -20, -20, 240, 120, 1, "First"),
            rect("b", 400, 0, 100, 40, { frameId: "d2" }),
            frameEl("d2", 380, -20, 140, 80, 2, "Second"),
        ]);
        if (deleted) {
            (scene.elements as any[])[1] = { ...scene.elements[1], isDeleted: true };
            (scene.elements as any[])[0] = { ...scene.elements[0], isDeleted: true };
        }
        const { scene: next, drawingId } = applyAnswer(
            scene,
            answer({ add: "[]", title: "Fresh", drawingid: deleted ? "gone" : "missing" }),
            [rect("n", 0, 0, 100, 40)],
            NOW
        );
        expect(drawingId).not.toMatch(/^(gone|missing|d2)$/);
        expect(byId(next, drawingId)).toMatchObject({ name: "Fresh", customData: { arcDrawing: 3 } });
        expect(byId(next, "n").frameId).toBe(drawingId);
    });

    it("draws the edited drawing again on an edit with a graph, at the old content's top-left", () => {
        const scene = emptyScene([
            ...labelled("old", 100, 50, "idle").map((el) => ({ ...el, frameId: "d1" }) as ExcalidrawElement),
            rect("old2", 100, 300, 100, 40, { frameId: "d1" }),
            frameEl("d1", 60, 10, 280, 370, 1, "First"),
            rect("other", 600, 0, 100, 40, { frameId: "d2" }),
            frameEl("d2", 580, -20, 140, 80, 2, "Second"),
        ]);
        // the laid-out graph, as converted: near the drawer's origin
        const added = [...labelled("n1", 10, 20, "idle"), rect("n2", 10, 220, 100, 40)];
        const { scene: next, drawingId } = applyAnswer(
            scene,
            edit({ graph: '{"nodes":[]}', add: "[]", title: "Ignored" }),
            added,
            NOW
        );
        expect(drawingId).toBe("d1");
        for (const id of ["old", "old-label", "old2"]) {
            expect(byId(next, id)).toMatchObject({ isDeleted: true, version: 2 });
        }
        expect(byId(next, "other")).toBe(scene.elements[4]);
        expect(byId(next, "d2")).toBe(scene.elements[5]);
        expect(byId(next, "n1")).toMatchObject({ x: 100, y: 50, frameId: "d1", isDeleted: false });
        expect(byId(next, "n1-label")).toMatchObject({ x: 160, y: 80, frameId: "d1" });
        expect(byId(next, "n2")).toMatchObject({ x: 100, y: 250, frameId: "d1" });
        // the frame keeps its id, title and number and fits the new shapes alone
        expect(framesOf(next).map((f) => f.id)).toEqual(["d1", "d2"]);
        expect(byId(next, "d1")).toMatchObject({
            name: "First",
            customData: { arcDrawing: 1 },
            x: 60,
            y: 10,
            width: 280,
            height: 320,
        });
        const ids = next.elements.map((el) => el.id);
        expect(ids.indexOf("n2")).toBeLessThan(ids.indexOf("d1"));
    });

    it("drops a box's label with it when the label names no frame, and draws an emptied drawing inside its padding", () => {
        const scene = emptyScene([
            ...labelled("old", 100, 50, "idle").map((el) =>
                el.type === "text" ? el : ({ ...el, frameId: "d1" } as ExcalidrawElement)
            ),
            frameEl("d1", 60, 10, 280, 160, 1, "First"),
        ]);
        const { scene: next } = applyAnswer(scene, edit({ graph: '{"nodes":[]}' }), [rect("n", 7, 9, 100, 40)], NOW);
        expect(byId(next, "old-label")).toMatchObject({ isDeleted: true });
        expect(byId(next, "n")).toMatchObject({ x: 100, y: 50, frameId: "d1" });

        const emptied = emptyScene([
            rect("gone", 0, 0, 100, 40, { frameId: "d1", isDeleted: true }),
            frameEl("d1", 200, 100, 300, 300, 1, "First"),
        ]);
        const { scene: drawn } = applyAnswer(emptied, edit({ graph: '{"nodes":[]}' }), [rect("n", 7, 9, 100, 40)], NOW);
        expect(byId(drawn, "n")).toMatchObject({ x: 240, y: 140, frameId: "d1" });
    });

    it("keeps an edit without a graph in board coordinates, the drawing's shapes kept", () => {
        const scene = emptyScene([
            rect("old", 100, 50, 100, 40, { frameId: "d1" }),
            frameEl("d1", 60, 10, 180, 120, 1, "First"),
        ]);
        const { scene: next } = applyAnswer(scene, edit(), [rect("n", 300, 50, 100, 40)], NOW);
        expect(byId(next, "old")).toMatchObject({ isDeleted: false, x: 100 });
        expect(byId(next, "n")).toMatchObject({ x: 300, y: 50, frameId: "d1" });
    });

    it("never wraps a frameless board's shapes: they stay loose and the answer lands right of them as drawing 1", () => {
        // whether they are the drawer's earlier drawings is decided as the board is read (boardearlier.ts), not here
        const { scene: next, drawingId } = applyAnswer(
            drawnOnce(),
            answer({ add: "[]", title: "Next" }),
            [rect("n", 0, 0, 100, 40)],
            NOW
        );
        const [fresh, ...more] = framesOf(next);
        expect(more).toEqual([]);
        expect(fresh).toMatchObject({ id: drawingId, name: "Next", customData: { arcDrawing: 1 } });
        expect(["user-note", "user-rect", "box", "box-label"].map((id) => byId(next, id).frameId)).toEqual([
            null,
            null,
            null,
            null,
        ]);
        // the new drawing sits right of everything on the board
        expect(fresh.x).toBeGreaterThan(400);
    });
});

describe("applyAnswer moves", () => {
    // two drawings side by side: d1 (a labelled box) and d2 (a rectangle and an arrow), and a loose note
    function twoDrawings(): BoardScene {
        return emptyScene([
            rect("box", 40, 40, 200, 80, { frameId: "d1", boundElements: [{ type: "text", id: "box-label" }] }),
            text("box-label", 100, 70, "api", { containerId: "box", frameId: "d1", textAlign: "center" }),
            frameEl("d1", 0, 0, 280, 160, 1, "API"),
            rect("db", 1040, 40, 100, 40, { frameId: "d2" }),
            base("wire", "arrow", 1150, 60, 80, 0, {
                frameId: "d2",
                points: [
                    [0, 0],
                    [80, 0],
                ],
            }),
            frameEl("d2", 1000, 0, 280, 160, 2, "DB"),
            userNote,
        ]);
    }

    it("moves every drawing it names, whole, and nothing else", () => {
        const move = JSON.stringify([
            { drawing: "d1", x: 0, y: 400 },
            { drawing: "d2", x: 0, y: 800 },
        ]);
        const {
            scene: next,
            shapeIds,
            drawingId,
            marks,
            renamed,
        } = applyAnswer(twoDrawings(), answer({ move, drawingid: "d1" }), [], NOW);
        expect(shapeIds).toEqual(["d1", "d2"]);
        expect(drawingId).toBe("d1");
        // moving drawings marks no shape, and renames none
        expect(marks).toEqual({ added: [], changed: [] });
        expect(renamed).toEqual({});
        expect(byId(next, "d1")).toMatchObject({ x: 0, y: 400 });
        expect(byId(next, "box")).toMatchObject({ x: 40, y: 440 });
        expect(byId(next, "box-label")).toMatchObject({ x: 100, y: 470 });
        expect(byId(next, "d2")).toMatchObject({ x: 0, y: 800 });
        expect(byId(next, "db")).toMatchObject({ x: 40, y: 840 });
        expect(byId(next, "wire")).toMatchObject({
            x: 150,
            y: 860,
            points: [
                [0, 0],
                [80, 0],
            ],
        });
        expect(byId(next, "user-note")).toBe(userNote);
        expect(byId(next, "box").version).toBe(2);
        // no frame is added and none is refitted
        expect(framesOf(next)).toHaveLength(2);
        expect(byId(next, "d1")).toMatchObject({ width: 280, height: 160 });
    });

    it("skips a drawing deleted meanwhile, and fails only when none is left", () => {
        const scene = twoDrawings();
        const gone = {
            ...scene,
            elements: scene.elements.map((el) => (el.id === "d2" ? { ...el, isDeleted: true } : el)),
        };
        const move = JSON.stringify([
            { drawing: "d2", x: 0, y: 0 },
            { drawing: "d1", x: 5, y: 5 },
        ]);
        expect(applyAnswer(gone, answer({ move }), [], NOW).shapeIds).toEqual(["d1"]);
        expect(() =>
            applyAnswer(gone, answer({ move: JSON.stringify([{ drawing: "d2", x: 0, y: 0 }]) }), [], NOW)
        ).toThrow("none of the drawings");
    });
});

describe("applyAnswer: the model frame", () => {
    function modelBoard(): BoardScene {
        return emptyScene([
            rect("a", 0, 0, 200, 80, { frameId: "d1" }),
            frameEl("d1", -40, -40, 280, 160, 1, "First"),
            rect("b", 1000, 0, 100, 40, { frameId: "d2" }),
            base("d2", "frame", 960, -40, 180, 120, { name: "Second", customData: { arcDrawing: 2, main: true } }),
        ]);
    }

    it("marks the frame a new drawing lands in when the answer says model, keeping its number", () => {
        const { scene: next, drawingId } = applyAnswer(
            emptyScene(),
            answer({ add: "[]", title: "Harness", model: true }),
            [rect("n", 0, 0, 100, 40)],
            NOW
        );
        expect(byId(next, drawingId).customData).toEqual({ arcDrawing: 1, main: true });
    });

    it("marks the frame an edit lands in, and unmarks the one that had the mark", () => {
        const { scene: next, drawingId } = applyAnswer(
            modelBoard(),
            edit({ model: true }),
            [rect("n", 0, 100, 100, 40)],
            NOW
        );
        expect(drawingId).toBe("d1");
        expect(byId(next, "d1").customData).toEqual({ arcDrawing: 1, main: true });
        expect(byId(next, "d2").customData).toEqual({ arcDrawing: 2 });
        expect(framesOf(next).filter((f) => f.customData?.main === true)).toHaveLength(1);
    });

    it("marks a new drawing and unmarks the old model: a board has one", () => {
        const { scene: next, drawingId } = applyAnswer(
            modelBoard(),
            answer({ add: "[]", title: "Third", model: true }),
            [rect("n", 0, 0, 100, 40)],
            NOW
        );
        expect(drawingId).not.toMatch(/^d[12]$/);
        expect(byId(next, drawingId).customData).toMatchObject({ arcDrawing: 3, main: true });
        expect(byId(next, "d2").customData).toEqual({ arcDrawing: 2 });
    });

    it("marks nothing when the answer does not say model, and leaves the mark it finds", () => {
        const scene = modelBoard();
        const { scene: next } = applyAnswer(scene, edit({ add: "[]" }), [rect("n", 0, 100, 100, 40)], NOW);
        expect(byId(next, "d1").customData).toEqual({ arcDrawing: 1 });
        expect(byId(next, "d2")).toBe(scene.elements[3]);
        expect(byId(next, "d2").customData).toEqual({ arcDrawing: 2, main: true });
    });

    it("keeps the mark on the frame it is on when the answer says model again", () => {
        const { scene: next } = applyAnswer(
            modelBoard(),
            answer({ drawingid: "d2", model: true }),
            [rect("n", 1000, 100, 100, 40)],
            NOW
        );
        expect(byId(next, "d2").customData).toEqual({ arcDrawing: 2, main: true });
        expect(byId(next, "d1").customData).toEqual({ arcDrawing: 1 });
    });
});

describe("applyAnswer: the neighbours of a growing frame", () => {
    // d1 holds a; d2 starts 360 right of d1's left edge, d3 just past d2, d4 far below
    function neighbours(): BoardScene {
        return emptyScene([
            rect("a", 0, 0, 200, 80, { frameId: "d1" }),
            frameEl("d1", -40, -40, 280, 160, 1, "Model"),
            ...labelled("b", 400, 0, "api").map((el) => ({ ...el, frameId: "d2" }) as ExcalidrawElement),
            frameEl("d2", 360, -40, 280, 160, 2, "API"),
            rect("c", 700, 0, 100, 40, { frameId: "d3" }),
            frameEl("d3", 660, -40, 180, 120, 3, "DB"),
            rect("below", 0, 900, 100, 40, { frameId: "d4" }),
            frameEl("d4", -40, 860, 180, 120, 4, "Below"),
        ]);
    }

    it("moves a drawing the grown frame covers to 120 past it, whole, and the one it then covers after it", () => {
        const scene = neighbours();
        // d1 grows to x -40..540; d2 (360..640) is covered, d3 (660..840) is not, until d2 moves to 660..940
        const { scene: next } = applyAnswer(scene, edit({ add: "[]" }), [rect("wide", 300, 0, 200, 40)], NOW);
        expect(byId(next, "d1")).toMatchObject({ x: -40, width: 580 });
        expect(byId(next, "d2")).toMatchObject({ x: 660, y: -40, width: 280, height: 160 });
        // its shapes and bound text by as much (300), so the drawing looks as it did
        expect(byId(next, "b")).toMatchObject({ x: 700, y: 0, frameId: "d2" });
        expect(byId(next, "b-label")).toMatchObject({ x: 760, y: 30, frameId: "d2" });
        // d3 now overlaps d2 and goes 120 past it: 940 + 120 = 1060, by 400
        expect(byId(next, "d3")).toMatchObject({ x: 1060 });
        expect(byId(next, "c")).toMatchObject({ x: 1100 });
        // a drawing the growth never reached stays the same object
        expect(byId(next, "d4")).toBe(scene.elements[scene.elements.length - 1]);
        expect(byId(next, "below")).toBe(scene.elements[scene.elements.length - 2]);
        // no two drawings overlap in the end
        const fs = framesOf(next);
        for (const f of fs) {
            for (const g of fs) {
                if (f.id !== g.id) {
                    const apart =
                        f.x >= g.x + g.width || g.x >= f.x + f.width || f.y >= g.y + g.height || g.y >= f.y + f.height;
                    expect(apart).toBe(true);
                }
            }
        }
    });

    it("bumps what it moves, and leaves the ids the answer reports alone", () => {
        const {
            scene: next,
            shapeIds,
            drawingId,
        } = applyAnswer(neighbours(), edit({ add: "[]" }), [rect("wide", 300, 0, 200, 40)], NOW);
        expect(byId(next, "d2").version).toBe(2);
        expect(byId(next, "b").version).toBe(2);
        expect(shapeIds).toEqual(["wide"]);
        expect(drawingId).toBe("d1");
    });

    it("moves nothing when the grown frame covers no other drawing, even one closer than 120", () => {
        const scene = neighbours();
        // d1 grows to x -40..340; d2 starts at 360: 20 apart, not covered
        const { scene: next } = applyAnswer(scene, edit({ add: "[]" }), [rect("wide", 200, 0, 100, 40)], NOW);
        expect(byId(next, "d1")).toMatchObject({ x: -40, width: 380 });
        for (const id of ["d2", "b", "b-label", "d3", "c", "d4"]) {
            expect(byId(next, id)).toBe(byId(scene, id));
        }
    });

    it("does not move a drawing that a new drawing lands beside, nor one a move answer leaves", () => {
        const scene = neighbours();
        const landed = applyAnswer(scene, answer({ add: "[]", title: "New" }), [rect("n", 0, 0, 100, 40)], NOW);
        for (const id of ["d1", "d2", "d3", "d4"]) {
            expect(byId(landed.scene, id)).toBe(byId(scene, id));
        }
        const move = JSON.stringify([{ drawing: "d4", x: 0, y: 0 }]);
        const moved = applyAnswer(scene, answer({ move }), [], NOW);
        expect(byId(moved.scene, "d2")).toBe(byId(scene, "d2"));
    });
});

describe("applyAnswer: the turn's undo", () => {
    function twoDrawings(): BoardScene {
        return emptyScene([
            rect("a", 0, 0, 200, 80, { frameId: "d1" }),
            frameEl("d1", -40, -40, 280, 160, 1, "First"),
            rect("c", 1000, 0, 100, 40, { frameId: "d2" }),
            frameEl("d2", 960, -40, 180, 120, 2, "Second"),
        ]);
    }

    it("lists an edit's adds with their landed versions and its changes as they were", () => {
        const scene = twoDrawings();
        const update = JSON.stringify([{ id: "a", x: 20 }]);
        const { scene: next, undo } = applyAnswer(scene, edit({ update }), [rect("n", 0, 200, 100, 40)], NOW);
        expect(undo.added).toEqual([{ id: "n", version: byId(next, "n").version }]);
        expect(undo.changed.map((c) => c.before.id)).toEqual(["a", "d1"]);
        expect(undo.changed.map((c) => c.before)).toEqual([scene.elements[0], scene.elements[1]]);
        expect(undo.changed.map((c) => c.version)).toEqual([byId(next, "a").version, byId(next, "d1").version]);
    });

    it("lists the neighbours it pushed aside as changed", () => {
        const scene = twoDrawings();
        const { undo } = applyAnswer(scene, edit({ add: "[]" }), [rect("wide", 600, 0, 600, 40)], NOW);
        expect(undo.changed.map((c) => c.before.id).sort()).toEqual(["c", "d1", "d2"]);
    });

    it("lists a new drawing's frame and shapes as added, and changes nothing else", () => {
        const scene = twoDrawings();
        const {
            scene: next,
            drawingId,
            undo,
        } = applyAnswer(scene, answer({ add: "[]", title: "Third", model: true }), [rect("n", 0, 0, 100, 40)], NOW);
        expect(undo.added.map((a) => a.id).sort()).toEqual([drawingId, "n"].sort());
        expect(undo.added.find((a) => a.id === drawingId)?.version).toBe(byId(next, drawingId).version);
        expect(undo.changed).toEqual([]);
    });

    it("lists the frame that lost the model mark as changed", () => {
        const marked = twoDrawings();
        (marked.elements as ExcalidrawElement[])[3] = {
            ...marked.elements[3],
            customData: { arcDrawing: 2, main: true },
        } as ExcalidrawElement;
        const { undo } = applyAnswer(marked, edit({ model: true }), [rect("n", 0, 200, 100, 40)], NOW);
        expect(undo.changed.map((c) => c.before.id)).toContain("d2");
        expect(undo.changed.find((c) => c.before.id === "d2")?.before.customData).toEqual({
            arcDrawing: 2,
            main: true,
        });
    });

    it("comes with a move answer too: the drawings it moved, and what they hold", () => {
        const scene = twoDrawings();
        const move = JSON.stringify([{ drawing: "d2", x: 0, y: 600 }]);
        const { undo } = applyAnswer(scene, answer({ move }), [], NOW);
        expect(undo.added).toEqual([]);
        expect(undo.changed.map((c) => c.before.id).sort()).toEqual(["c", "d2"]);
    });
});

describe("shapeCount", () => {
    it("skips bound text and deleted elements", () => {
        const els = [
            ...labelled("wavesrv", 0, 0, "wavesrv"),
            text("note", 0, 200, "a note"),
            rect("gone", 0, 300, 10, 10, { isDeleted: true }),
        ];
        expect(shapeCount(els)).toBe(2);
        expect(shapeCount([])).toBe(0);
    });

    it("skips a drawing's frame", () => {
        const els = [...labelled("wavesrv", 0, 0, "wavesrv"), frameEl("d1", 0, 0, 400, 400, 1, "First")];
        expect(shapeCount(els)).toBe(1);
    });
});

describe("wrapEarlier", () => {
    it("puts a frameless board's live shapes in one Earlier drawings frame", () => {
        const gone = rect("gone", 0, 900, 10, 10, { isDeleted: true });
        const scene = emptyScene([...drawnOnce().elements, gone]);
        const next = wrapEarlier(scene, NOW);
        const frames = framesOf(next);
        expect(frames).toHaveLength(1);
        const [f] = frames;
        expect(f).toMatchObject({ name: "Earlier drawings", customData: { arcDrawing: 1 }, frameId: null });
        const shapes = ["user-note", "user-rect", "box", "box-label"].map((id) => byId(next, id));
        expect(shapes.map((s) => s.frameId)).toEqual([f.id, f.id, f.id, f.id]);
        expect(shapes.map((s) => s.version)).toEqual([2, 2, 2, 2]);
        // padded 40 around everything live: the shapes span x 0..400 (box 200..400), y 0..100 (user-rect 40..100)
        expect(f).toMatchObject({ x: -40, y: -40, width: 480, height: 180 });
        // the frame comes after its children; a deleted shape stays as it was
        expect(next.elements[next.elements.length - 1].id).toBe(f.id);
        expect(byId(next, "gone")).toBe(gone);
        expect(scene.elements[0].frameId).toBeNull();
    });

    it.each([
        ["an empty board", emptyScene()],
        ["a board of deleted shapes", emptyScene([rect("gone", 0, 0, 10, 10, { isDeleted: true })])],
        ["a board with a frame", emptyScene([userRect, frameEl("hand", 0, 0, 10, 10, null, "Mine")])],
    ])("leaves %s as the same object", (_, scene) => {
        expect(wrapEarlier(scene, NOW)).toBe(scene);
    });
});

describe("the board's face", () => {
    it("knows a Vietnamese letter the hand-drawn fonts lack, precomposed or decomposed", () => {
        expect(needsNunito("Benchmark và oracle")).toBe(false); // à is Latin-1: Excalifont has it
        expect(needsNunito("Bài toán")).toBe(false);
        expect(needsNunito("Đánh giá")).toBe(true);
        expect(needsNunito("hướng luận văn")).toBe(true);
        expect(needsNunito("tới nơi")).toBe(true);
        expect(needsNunito("ăn")).toBe(true);
        expect(needsNunito("ạ")).toBe(true); // ạ written as a + combining dot below
        expect(needsNunito("wavesrv → wsh")).toBe(false);
    });

    it("turns every hand-drawn text to Nunito once any text needs it, and names what it turned", () => {
        const els = [
            ...labelled("a", 0, 0, "Bài toán"),
            text("t1", 0, 200, "PoV sớm từ ít thông tin"),
            text("t2", 0, 300, "API"),
            text("code", 0, 400, "npm test", { fontFamily: 3 }),
            text("gone", 0, 500, "Đã xoá", { isDeleted: true }),
        ];
        const { elements, changed } = withReadableFont(els, NOW);
        expect(changed).toEqual(["a-label", "t1", "t2"]);
        const byId = new Map(elements.map((el) => [el.id, el as any]));
        expect(byId.get("t2")).toMatchObject({ fontFamily: NUNITO, version: 2, updated: NOW });
        expect(byId.get("a-label").fontFamily).toBe(NUNITO);
        expect(byId.get("code").fontFamily).toBe(3); // a code font is not hand-drawn: it stays
        expect(byId.get("gone").fontFamily).toBe(5); // a deleted text neither counts nor turns
        expect(byId.get("a")).toBe(els[0]);
        expect(liveTextFaces(elements)).toEqual({ ids: ["a-label", "t1", "t2", "code"], families: [NUNITO, 3] });
    });

    it("leaves a board whose text the hand-drawn fonts can show as it is", () => {
        const els = [...labelled("a", 0, 0, "Login box"), text("t", 0, 200, "Đã xoá", { isDeleted: true })];
        const { elements, changed } = withReadableFont(els, NOW);
        expect(changed).toEqual([]);
        expect(elements).toEqual(els);
        // still measured again once Excalifont loads: a label landed before the face had loaded clips its words
        expect(liveTextFaces(elements)).toEqual({ ids: ["a-label"], families: [5] });
    });
});

describe("the faces an answer is measured in (facesToLoad)", () => {
    it("names the board's faces and the answer's, labels' text included, with each letter once", () => {
        const els = [text("t", 0, 0, "ab b"), text("code", 0, 100, "npm", { fontFamily: 3 })];
        const skeleton = JSON.stringify([
            { type: "rectangle", x: 0, y: 0, label: { text: "box" } },
            { type: "text", x: 0, y: 0, text: "cap", fontFamily: 8 },
        ]);
        const need = facesToLoad(els, skeleton);
        expect(need.families).toEqual([3, 5, 8]);
        expect([...need.chars].sort().join("")).toBe("abcmnopx");
    });

    it("adds Nunito when the answer's text has a letter the hand-drawn faces lack, as the board will turn to it", () => {
        const need = facesToLoad([text("t", 0, 0, "API")], JSON.stringify([{ type: "text", text: "Bài toán ở đây" }]));
        expect(need.families).toEqual([5, NUNITO]);
        expect(need.chars).toContain("ở");
    });

    it("reads a graph's labels as text, so their letters and Nunito load before the layout measures", () => {
        const graph = JSON.stringify({
            nodes: [{ id: "a", label: "Bộ đệm", shape: "ellipse" }],
            edges: [{ from: "a", to: "b", label: "go" }],
            groups: [{ id: "g", label: "pool" }],
        });
        const need = facesToLoad([], undefined, graph);
        expect(need.families).toEqual([5, NUNITO]);
        for (const ch of ["ộ", "đ", "g", "p"]) {
            expect(need.chars).toContain(ch);
        }
        // the shape and the ids are no text: "ellipse" would bring its i
        expect(need.chars).not.toContain("i");
        expect(facesToLoad([], undefined, "not json")).toEqual({ families: [], chars: "" });
    });

    it("leaves out deleted text and a skeleton that does not parse", () => {
        const els = [text("gone", 0, 0, "zz", { isDeleted: true }), text("t", 0, 0, "ok")];
        expect(facesToLoad(els, "not json")).toEqual({ families: [5], chars: "ok" });
        expect(facesToLoad([])).toEqual({ families: [], chars: "" });
    });
});

describe("the faces a measuring still waits on (unloadedFaces)", () => {
    // Nunito's Latin and Vietnamese subsets as Excalidraw registers them, and an Excalifont face
    const latin = { family: "Nunito", unicodeRange: "U+0000-00FF, U+0131, U+2000-206F", status: "loaded" as const };
    const viet = {
        family: '"Nunito"',
        unicodeRange: "U+0102-0103, U+0110-0111, U+1EA0-1EF9",
        status: "loading" as const,
    };
    const hand = { family: "Excalifont", unicodeRange: "U+0000-00FF", status: "unloaded" as const };

    it("names the face of a family the text uses whose range holds one of its letters and is not loaded yet", () => {
        // đ is U+0111 and ớ U+1EDB, in the Vietnamese subset that is still loading
        expect(unloadedFaces([latin, viet, hand], [NUNITO], "Nhánh mới (đang")).toEqual([viet]);
    });

    it("leaves out a face whose range holds none of the letters, and the faces of a family the text does not use", () => {
        expect(unloadedFaces([latin, viet, hand], [NUNITO], "Nhanh")).toEqual([]);
        expect(unloadedFaces([latin, viet, hand], [5], "abc")).toEqual([hand]);
        expect(unloadedFaces([latin, viet, hand], [], "abc")).toEqual([]);
    });

    it("counts a face that failed to load as not loaded, and reads a single code point and a wildcard range", () => {
        const failed = { family: "Nunito", unicodeRange: "U+0131", status: "error" as const };
        const wild = { family: "Nunito", unicodeRange: "U+1E??", status: "unloaded" as const };
        expect(unloadedFaces([failed, wild], [NUNITO], "ı")).toEqual([failed]);
        expect(unloadedFaces([failed, wild], [NUNITO], "ạ")).toEqual([wild]);
    });
});
