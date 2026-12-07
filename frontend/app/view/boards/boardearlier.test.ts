import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { describe, expect, it } from "vitest";
import { drawerDrewOn, wrapEarlierIfDrawn } from "./boardearlier";
import type { BoardScene } from "./boardmodel";

const NOW = new Date(2026, 11, 7, 10, 0).getTime();

function el(id: string, type: string, extra: object = {}): ExcalidrawElement {
    return {
        id,
        type,
        x: 0,
        y: 0,
        width: 100,
        height: 50,
        version: 1,
        versionNonce: 1,
        isDeleted: false,
        frameId: null,
        boundElements: null,
        groupIds: [],
        ...extra,
    } as unknown as ExcalidrawElement;
}

function scene(elements: ExcalidrawElement[]): BoardScene {
    return { arc: { name: "Mine", createdts: 1 }, elements, appState: {}, files: {} };
}

const handDrawn = () => scene([el("mine", "rectangle"), el("note", "text", { text: "my note", y: 80 })]);

describe("drawerDrewOn", () => {
    it.each([
        ["no row", undefined, false],
        ["a null row", null, false],
        ["a row with no drawnts (the wire omits 0)", {}, false],
        ["drawnts 0", { drawnts: 0 }, false],
        ["a landed drawing", { drawnts: 1700 }, true],
    ])("%s: %s", (_, info, want) => {
        expect(drawerDrewOn(info)).toBe(want);
    });
});

describe("wrapEarlierIfDrawn", () => {
    it("leaves a hand-drawn board the drawer never drew on as the same object: your shapes stay loose", () => {
        const board = handDrawn();
        expect(wrapEarlierIfDrawn(board, {}, NOW)).toBe(board);
        expect(wrapEarlierIfDrawn(board, undefined, NOW)).toBe(board);
    });

    it("wraps a frameless board the drawer drew on in one Earlier drawings frame", () => {
        const next = wrapEarlierIfDrawn(handDrawn(), { drawnts: 1700 }, NOW);
        const frames = next.elements.filter((e) => e.type === "frame");
        expect(frames).toHaveLength(1);
        expect(frames[0]).toMatchObject({ name: "Earlier drawings", customData: { arcDrawing: 1 } });
        expect(next.elements.filter((e) => e.type !== "frame").map((e) => e.frameId)).toEqual([
            frames[0].id,
            frames[0].id,
        ]);
    });

    it("leaves a drawn-on board that already has drawings as the same object", () => {
        const board = scene([
            el("mine", "rectangle"),
            el("d1", "frame", { name: "Flow", customData: { arcDrawing: 1 } }),
        ]);
        expect(wrapEarlierIfDrawn(board, { drawnts: 1700 }, NOW)).toBe(board);
    });
});
