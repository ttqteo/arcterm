import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { describe, expect, it } from "vitest";
import { applyAnswer, parseBoardFile, serializeBoard, type BoardScene } from "./boardmodel";
import { turnUndo, undoTurn } from "./boardundo";

const NOW = new Date(2026, 10, 30, 9, 0).getTime();
const LATER = NOW + 60_000;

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

function labelled(id: string, x: number, y: number, label: string, extra: object = {}): ExcalidrawElement[] {
    return [
        rect(id, x, y, 200, 80, { boundElements: [{ type: "text", id: `${id}-label` }], ...extra }),
        text(`${id}-label`, x + 60, y + 30, label, {
            containerId: id,
            textAlign: "center",
            verticalAlign: "middle",
            ...extra,
        }),
    ];
}

function frameEl(id: string, x: number, y: number, w: number, h: number, n: number, name: string) {
    return base(id, "frame", x, y, w, h, { name, customData: { arcDrawing: n } });
}

function emptyScene(elements: ExcalidrawElement[] = []): BoardScene {
    return { arc: { name: "Model board", createdts: 1 }, elements, appState: {}, files: {} };
}

// two drawings: d1 (a box with a label, two shapes) and d2 (one shape), children before their frame
function board(): BoardScene {
    return emptyScene([
        rect("a", 0, 0, 100, 40, { frameId: "d1" }),
        ...labelled("box", 0, 100, "wavesrv", { frameId: "d1" }),
        rect("b", 0, 300, 100, 40, { frameId: "d1" }),
        frameEl("d1", -40, -40, 400, 460, 1, "First"),
        rect("c", 1000, 0, 100, 40, { frameId: "d2" }),
        frameEl("d2", 960, -40, 200, 120, 2, "Second"),
    ]);
}

function answer(extra: Partial<BoardAnswer> = {}): BoardAnswer {
    return { id: "ans1", project: "arcterm", boardid: "0a1b2c3d", turnid: "turn1", ts: NOW, drawingid: "d1", ...extra };
}

// a turn with adds, updates and removes, in drawing d1: two shapes added, a moved, box relabelled, b removed
function landTurn(scene: BoardScene = board()) {
    const update = JSON.stringify([
        { id: "a", x: 10 },
        { id: "box", label: "wavesrv (Go)" },
    ]);
    const result = applyAnswer(scene, answer({ update, remove: ["b"] }), labelled("z", 0, 420, "cache"), NOW);
    return { before: scene.elements, after: result.scene.elements, undo: result.undo };
}

// the elements as a file keeps them: removed ones are gone
function fromFile(elements: readonly ExcalidrawElement[]): ExcalidrawElement[] {
    return [...parseBoardFile(serializeBoard({ ...emptyScene(), elements })).elements];
}

// the live elements without what an undo changes on purpose
function content(elements: readonly ExcalidrawElement[]) {
    return elements
        .filter((el) => !el.isDeleted)
        .map(({ version: _v, versionNonce: _n, updated: _u, ...rest }) => rest);
}

function edited(elements: readonly ExcalidrawElement[], id: string, props: object): ExcalidrawElement[] {
    return elements.map((el) =>
        el.id === id ? ({ ...el, ...props, version: el.version + 1 } as ExcalidrawElement) : el
    );
}

function byId(elements: readonly ExcalidrawElement[], id: string): any {
    return elements.find((el) => el.id === id);
}

describe("turnUndo", () => {
    it("lists what a turn added, with the versions it landed at", () => {
        const { after, undo } = landTurn();
        expect(undo.added.map((a) => a.id).sort()).toEqual(["z", "z-label"]);
        for (const a of undo.added) {
            expect(a.version).toBe(byId(after, a.id).version);
        }
        expect(undo.added.find((a) => a.id === "z-label")).toMatchObject({ container: "z", text: "cache" });
    });

    it("keeps a copy of every element the turn changed or deleted, as it was, and leaves the untouched out", () => {
        const { before, after, undo } = landTurn();
        expect(undo.changed.map((c) => c.before.id).sort()).toEqual(["a", "b", "box", "box-label", "d1"]);
        for (const c of undo.changed) {
            expect(c.before).toEqual(byId(before, c.before.id));
        }
        const b = undo.changed.find((c) => c.before.id === "b")!;
        expect(b).toMatchObject({ deleted: true, version: byId(after, "b").version });
        const a = undo.changed.find((c) => c.before.id === "a")!;
        expect(a).toMatchObject({ deleted: false, version: byId(after, "a").version });
        expect(undo.changed.find((c) => c.before.id === "box-label")).toMatchObject({ text: "wavesrv (Go)" });
        // d2 and its shape were not touched
        expect(undo.changed.some((c) => c.before.id === "c" || c.before.id === "d2")).toBe(false);
    });

    it("is the diff of two scenes, whoever made the change", () => {
        const { before, after, undo } = landTurn();
        expect(turnUndo(before, after)).toEqual(undo);
        expect(turnUndo(before, before)).toEqual({ added: [], changed: [] });
    });

    it("does not list an element made again with the same content", () => {
        const before = board().elements;
        const after = before.map((el) => ({ ...el }) as ExcalidrawElement);
        expect(turnUndo(before, after)).toEqual({ added: [], changed: [] });
    });

    it("survives JSON, as the ack sends it", () => {
        const { after, undo } = landTurn();
        const back = JSON.parse(JSON.stringify(undo));
        expect(undoTurn(after, back, LATER).kept).toBe(0);
    });
});

describe("undoTurn", () => {
    it("takes a turn back on a scene read from a file: adds gone, updates restored, removes back where they were", () => {
        const { before, after, undo } = landTurn();
        const file = fromFile(after);
        expect(file.some((el) => el.id === "b")).toBe(false);
        const { elements, kept } = undoTurn(file, undo, LATER);
        expect(kept).toBe(0);
        expect(content(elements)).toEqual(content(before));
        // b is back in its own place, between box's label and the frame
        expect(elements.filter((el) => !el.isDeleted).map((el) => el.id)).toEqual([
            "a",
            "box",
            "box-label",
            "b",
            "d1",
            "c",
            "d2",
        ]);
    });

    it("takes a turn back on the open canvas's scene, where deleted elements stay as deleted", () => {
        const { before, after, undo } = landTurn();
        expect(byId(after, "b").isDeleted).toBe(true);
        const { elements, kept } = undoTurn(after, undo, LATER);
        expect(kept).toBe(0);
        expect(content(elements)).toEqual(content(before));
        expect(byId(elements, "z").isDeleted).toBe(true);
        expect(byId(elements, "z-label").isDeleted).toBe(true);
        expect(byId(elements, "b").isDeleted).toBe(false);
    });

    it("gives each element it changes a version above the current one and a new nonce, so a canvas takes it", () => {
        const { after, undo } = landTurn();
        const { elements } = undoTurn(after, undo, LATER);
        for (const id of ["a", "b", "box", "box-label", "d1", "z", "z-label"]) {
            const was = byId(after, id);
            const now = byId(elements, id);
            expect(now.version).toBeGreaterThan(was.version);
            expect(now.versionNonce).not.toBe(was.versionNonce);
            expect(now.updated).toBe(LATER);
        }
        // what the turn never touched is the same object
        expect(byId(elements, "c")).toBe(byId(after, "c"));
        expect(byId(elements, "d2")).toBe(byId(after, "d2"));
    });

    it("gives a removed element it brings back from a file a version above the one it landed at", () => {
        const { after, undo } = landTurn();
        const { elements } = undoTurn(fromFile(after), undo, LATER);
        expect(byId(elements, "b").version).toBeGreaterThan(byId(after, "b").version);
    });

    it("does not change its input", () => {
        const { after, undo } = landTurn();
        const file = fromFile(after);
        const text = JSON.stringify([after, file, undo]);
        undoTurn(after, undo, LATER);
        undoTurn(file, undo, LATER);
        expect(JSON.stringify([after, file, undo])).toBe(text);
    });

    it("leaves a shape edited by hand since, and counts it, and still undoes the rest", () => {
        const { before, after, undo } = landTurn();
        const handled = edited(after, "a", { x: 500 });
        const { elements, kept } = undoTurn(handled, undo, LATER);
        expect(kept).toBe(1);
        expect(byId(elements, "a")).toBe(byId(handled, "a"));
        expect(byId(elements, "a").x).toBe(500);
        expect(byId(elements, "b").isDeleted).toBe(false);
        expect(byId(elements, "z").isDeleted).toBe(true);
        expect(content(elements.filter((el) => el.id !== "a"))).toEqual(content(before.filter((el) => el.id !== "a")));
    });

    it("leaves a shape deleted by hand since, and counts it", () => {
        const { after, undo } = landTurn();
        const gone = edited(after, "a", { isDeleted: true });
        const canvas = undoTurn(gone, undo, LATER);
        expect(canvas.kept).toBe(1);
        expect(byId(canvas.elements, "a").isDeleted).toBe(true);
        // a file has no deleted elements at all: a shape the turn changed and the file no longer has is the same
        const file = undoTurn(fromFile(gone), undo, LATER);
        expect(file.kept).toBe(1);
        expect(file.elements.some((el) => el.id === "a" && !el.isDeleted)).toBe(false);
    });

    it("does not count a shape the turn added and you deleted: it is gone, as the undo wants", () => {
        const { after, undo } = landTurn();
        const gone = edited(edited(after, "z", { isDeleted: true }), "z-label", { isDeleted: true });
        const { elements, kept } = undoTurn(gone, undo, LATER);
        expect(kept).toBe(0);
        expect(byId(elements, "z").isDeleted).toBe(true);
        expect(byId(elements, "b").isDeleted).toBe(false);
        // and a file that no longer has them at all
        expect(undoTurn(fromFile(gone), undo, LATER).kept).toBe(0);
    });

    it("leaves a shape the turn added and you edited, and counts it once with its label", () => {
        const { after, undo } = landTurn();
        const handled = edited(after, "z", { x: 300 });
        const { elements, kept } = undoTurn(handled, undo, LATER);
        expect(kept).toBe(1);
        expect(byId(elements, "z").isDeleted).toBe(false);
        // the label follows its box
        expect(byId(elements, "z-label").isDeleted).toBe(false);
    });

    it("does not count a text the canvas measured again with the same words", () => {
        const { before, after, undo } = landTurn();
        // refitNunitoText: a new width and a bumped version, no hand edit
        const refit = edited(after, "box-label", { width: 333 });
        const { elements, kept } = undoTurn(refit, undo, LATER);
        expect(kept).toBe(0);
        expect(content(elements)).toEqual(content(before));
    });

    it("counts a text whose words you changed, and keeps its box with it", () => {
        const { after, undo } = landTurn();
        const handled = edited(after, "box-label", { text: "mine", originalText: "mine" });
        const { elements, kept } = undoTurn(handled, undo, LATER);
        expect(kept).toBe(1);
        expect(byId(elements, "box-label").text).toBe("mine");
        // the box was updated by the turn too, and stays with its label
        expect(byId(elements, "box")).toBe(byId(handled, "box"));
    });

    it("keeps a label with its container when the container was edited by hand", () => {
        const { after, undo } = landTurn();
        const handled = edited(after, "box", { x: 80 });
        const { elements, kept } = undoTurn(handled, undo, LATER);
        expect(kept).toBe(1);
        expect(byId(elements, "box")).toBe(byId(handled, "box"));
        expect(byId(elements, "box-label")).toBe(byId(handled, "box-label"));
        expect(byId(elements, "box-label").text).toBe("wavesrv (Go)");
    });

    it("counts each kept shape once", () => {
        const { after, undo } = landTurn();
        const handled = edited(edited(edited(after, "a", { x: 1 }), "box", { x: 80 }), "z", { x: 5 });
        expect(undoTurn(handled, undo, LATER).kept).toBe(3);
    });

    it("takes back a move answer whole", () => {
        const scene = emptyScene([
            rect("box", 40, 40, 200, 80, { frameId: "d1", boundElements: [{ type: "text", id: "box-label" }] }),
            text("box-label", 100, 70, "api", { containerId: "box", frameId: "d1", textAlign: "center" }),
            frameEl("d1", 0, 0, 280, 160, 1, "API"),
            rect("db", 1040, 40, 100, 40, { frameId: "d2" }),
            frameEl("d2", 1000, 0, 280, 160, 2, "DB"),
        ]);
        const move = JSON.stringify([
            { drawing: "d1", x: 0, y: 400 },
            { drawing: "d2", x: 0, y: 800 },
        ]);
        const result = applyAnswer(scene, { ...answer({ move }), drawingid: undefined }, [], NOW);
        expect(byId(result.scene.elements, "box").y).toBe(440);
        const back = undoTurn(fromFile(result.scene.elements), result.undo, LATER);
        expect(back.kept).toBe(0);
        expect(content(back.elements)).toEqual(content(scene.elements));
    });

    it("takes back the deletion of a whole drawing, its frame too", () => {
        const scene = board();
        const result = applyAnswer(scene, answer({ remove: ["a", "box", "b", "d1"] }), [], NOW);
        expect(byId(result.scene.elements, "d1").isDeleted).toBe(true);
        const fromDisk = fromFile(result.scene.elements);
        expect(fromDisk.map((el) => el.id)).toEqual(["c", "d2"]);
        const back = undoTurn(fromDisk, result.undo, LATER);
        expect(back.kept).toBe(0);
        expect(content(back.elements)).toEqual(content(scene.elements));
        expect(back.elements.map((el) => el.id)).toEqual(["a", "box", "box-label", "b", "d1", "c", "d2"]);
    });

    it("takes back a new drawing, and the wrapping of a board that had none", () => {
        const scene = emptyScene([text("note", 0, 0, "my note"), rect("r", 0, 40, 100, 60)]);
        const result = applyAnswer(
            scene,
            { ...answer({ add: "[]", title: "Next" }), drawingid: undefined },
            [rect("n", 0, 0, 100, 40)],
            NOW
        );
        expect(result.scene.elements.filter((el) => el.type === "frame")).toHaveLength(2);
        const back = undoTurn(result.scene.elements, result.undo, LATER);
        expect(back.kept).toBe(0);
        expect(content(back.elements)).toEqual(content(scene.elements));
        expect(back.elements.filter((el) => el.type === "frame" && !el.isDeleted)).toEqual([]);
    });

    it("takes back the model mark and the neighbours pushed aside", () => {
        const scene = emptyScene([
            rect("a", 0, 0, 200, 80, { frameId: "d1" }),
            frameEl("d1", -40, -40, 280, 160, 1, "First"),
            rect("c", 300, 0, 100, 40, { frameId: "d2" }),
            frameEl("d2", 260, -40, 180, 120, 2, "Second"),
        ]);
        const result = applyAnswer(scene, answer({ model: true }), [rect("wide", 400, 0, 300, 40)], NOW);
        expect(byId(result.scene.elements, "d1").customData.main).toBe(true);
        expect(byId(result.scene.elements, "d2").x).toBeGreaterThan(260);
        const back = undoTurn(fromFile(result.scene.elements), result.undo, LATER);
        expect(back.kept).toBe(0);
        expect(content(back.elements)).toEqual(content(scene.elements));
        expect(byId(back.elements, "d1").customData).toEqual({ arcDrawing: 1 });
    });
});
