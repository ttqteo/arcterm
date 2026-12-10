import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { describe, expect, it } from "vitest";
import {
    type BackSpot,
    boardLink,
    boardLinkAddress,
    goAt,
    linkAt,
    linkDrawing,
    linkGo,
    linkHoverAt,
    linkTarget,
    linkTo,
    MAX_BACK,
    popBack,
    pushBack,
    resolveLinks,
    sceneAt,
} from "./boardlinks";

function el(over: Record<string, unknown>): ExcalidrawElement {
    return {
        type: "rectangle",
        x: 0,
        y: 0,
        width: 100,
        height: 50,
        isDeleted: false,
        link: null,
        frameId: null,
        ...over,
    } as unknown as ExcalidrawElement;
}

describe("linkTo / linkTarget", () => {
    it("round-trips an id through Excalidraw's element link", () => {
        expect(linkTo("f 1")).toBe("?element=f%201");
        expect(linkTarget(linkTo("f 1"))).toBe("f 1");
        expect(linkTarget("http://localhost:5174/?element=b1")).toBe("b1");
    });

    it("reads no target from no link or a web page", () => {
        expect(linkTarget(null)).toBeNull();
        expect(linkTarget("")).toBeNull();
        expect(linkTarget("https://example.com/page")).toBeNull();
        expect(linkTarget("?element=")).toBeNull();
    });
});

describe("board links", () => {
    it("names another board by the router's board address", () => {
        expect(boardLink("thesis", "timeline-phuong-phap")).toBe("board:thesis/timeline-phuong-phap");
        expect(boardLinkAddress(" board:thesis/b1 ")).toBe("board:thesis/b1");
        // a project name may hold "/" or ":": the board id is after the last "/"
        expect(boardLinkAddress("board:a/b:c/b1")).toBe("board:a/b:c/b1");
    });

    it("reads no board from a link with no project or no id, or from another kind of link", () => {
        expect(boardLinkAddress("board:b1")).toBeNull();
        expect(boardLinkAddress("board:/b1")).toBeNull();
        expect(boardLinkAddress("board:thesis/")).toBeNull();
        expect(boardLinkAddress("?element=b1")).toBeNull();
        expect(boardLinkAddress(null)).toBeNull();
    });

    it("tells a link to this board's shapes from one to another board", () => {
        expect(linkGo("?element=f1")).toEqual({ kind: "element", id: "f1" });
        expect(linkGo("board:thesis/b1")).toEqual({ kind: "board", address: "board:thesis/b1" });
        expect(linkGo("https://example.com")).toBeNull();
        expect(linkTarget("board:thesis/b1?element=f1")).toBeNull();
    });
});

describe("resolveLinks", () => {
    it("makes @new the new drawing and a bare id a link, only on the named elements", () => {
        const els = [
            el({ id: "a", link: "@new" }),
            el({ id: "b", link: "f1" }),
            el({ id: "c", link: "f1" }),
            el({ id: "d", link: "?element=x" }),
            el({ id: "e", link: "https://example.com" }),
            el({ id: "g", link: "board:thesis/b1" }),
        ];
        const out = resolveLinks(els, new Set(["a", "b", "d", "e", "g"]), "f9");
        expect(out.map((e) => e.link)).toEqual([
            "?element=f9",
            "?element=f1",
            "f1",
            "?element=x",
            "https://example.com",
            "board:thesis/b1",
        ]);
        expect(out[2]).toBe(els[2]);
    });

    it("drops @new when the answer added no drawing", () => {
        expect(resolveLinks([el({ id: "a", link: "@new" })], new Set(["a"]), null)[0].link).toBeNull();
    });
});

describe("linkDrawing", () => {
    const els = [
        el({ id: "f1", type: "frame" }),
        el({ id: "box", frameId: "f1" }),
        el({ id: "loose" }),
        el({ id: "gone", isDeleted: true }),
    ];
    it("is a frame itself, or the frame a shape is in", () => {
        expect(linkDrawing(els, "f1")).toBe("f1");
        expect(linkDrawing(els, "box")).toBe("f1");
    });
    it("is null for a loose shape or one that is gone", () => {
        expect(linkDrawing(els, "loose")).toBeNull();
        expect(linkDrawing(els, "gone")).toBeNull();
        expect(linkDrawing(els, "nope")).toBeNull();
    });
});

describe("linkAt", () => {
    const els = [
        el({ id: "f1", type: "frame", x: -50, y: -50, width: 500, height: 500, link: "?element=zz" }),
        el({ id: "box", x: 0, y: 0, width: 100, height: 50, link: "?element=f2" }),
        el({ id: "label", type: "text", containerId: "box", x: 10, y: 10, width: 80, height: 25 }),
        el({ id: "plain", x: 200, y: 0 }),
    ];
    it("finds the linked box under the point, through its label", () => {
        expect(linkAt(els, 50, 20)).toBe("f2");
        expect(linkAt(els, 5, 45)).toBe("f2");
    });
    it("finds nothing on a box with no link, on a frame, or on empty canvas", () => {
        expect(linkAt(els, 250, 20)).toBeNull();
        expect(linkAt(els, 400, 400)).toBeNull();
    });
});

describe("goAt", () => {
    const els = [
        el({ id: "box", x: 0, y: 0, width: 100, height: 50, link: "?element=f2" }),
        el({ id: "note", x: 50, y: 0, width: 100, height: 50, link: "board:thesis/newer" }),
        el({ id: "web", x: 200, y: 0, width: 100, height: 50, link: "https://example.com" }),
        el({ id: "under", x: 200, y: 0, width: 100, height: 50, link: "board:thesis/under" }),
    ];
    it("goes where the topmost linked shape under the point links", () => {
        expect(goAt(els, 20, 20)).toEqual({ kind: "element", id: "f2" });
        expect(goAt(els, 80, 20)).toEqual({ kind: "board", address: "board:thesis/newer" });
        // the board link on top hides the shape link under it: linkAt finds none there
        expect(linkAt(els, 80, 20)).toBeNull();
    });
    it("passes over a shape linked to a web page", () => {
        expect(goAt(els, 250, 20)).toEqual({ kind: "board", address: "board:thesis/under" });
    });
});

describe("sceneAt", () => {
    it("maps a page point through the canvas offset, zoom and scroll", () => {
        expect(
            sceneAt(300, 200, { offsetLeft: 100, offsetTop: 50, scrollX: -10, scrollY: 20, zoom: { value: 2 } })
        ).toEqual({
            x: 110,
            y: 55,
        });
    });
});

describe("linkHoverAt", () => {
    const els = [
        el({ id: "box", x: 0, y: 0, width: 100, height: 50, link: "?element=f2" }),
        el({ id: "plain", x: 300, y: 0, width: 100, height: 50 }),
    ];
    it("finds a link on a shape's body or on its corner icon, which keeps its screen size at any zoom", () => {
        expect(linkHoverAt(els, 50, 20, 1)).toBe("f2");
        // the icon sits just past the top-right corner: 14 screen px, 15 above the top
        expect(linkHoverAt(els, 108, -8, 1)).toBe("f2");
        expect(linkHoverAt(els, 100 + 8 / 0.1, -8 / 0.1, 0.1)).toBe("f2");
    });
    it("finds nothing beside the icon or on a shape with no link", () => {
        expect(linkHoverAt(els, 140, -8, 1)).toBeNull();
        expect(linkHoverAt(els, 350, 20, 1)).toBeNull();
        expect(linkHoverAt(els, 408, -8, 1)).toBeNull();
    });
});

describe("pushBack / popBack", () => {
    const v = (scrollX: number, zoom = 1) => ({ zoom, scrollX, scrollY: 0 });
    const spot = (drawing: string | null, scrollX: number, zoom = 1): BackSpot => ({ drawing, view: v(scrollX, zoom) });

    it("remembers the view left, even the whole board with no drawing, the newest MAX_BACK", () => {
        expect(pushBack([], spot("f1", 0), v(500))).toEqual([spot("f1", 0)]);
        expect(pushBack([], spot(null, 0, 0.1), v(0))).toEqual([spot(null, 0, 0.1)]);
        // within the drawing in view, the view moved: Back returns to where it was
        expect(pushBack([], spot("f1", 0, 0.1), v(-40, 0.8))).toEqual([spot("f1", 0, 0.1)]);
        const full = Array.from({ length: MAX_BACK }, (_, i) => spot(`d${i}`, i * 100));
        expect(pushBack(full, spot("new", -1), v(9999))).toEqual([...full.slice(1), spot("new", -1)]);
    });

    it("leaves the stack when the view does not move or the view left is already on top", () => {
        expect(pushBack([spot("f1", 0)], spot("f2", 300), v(300.2))).toEqual([spot("f1", 0)]);
        expect(pushBack([spot("f1", 0)], spot("f1", 0.3), v(900))).toEqual([spot("f1", 0)]);
    });

    it("goes back to the newest spot still on the board, a spot in no drawing always", () => {
        const live = new Set(["f1", "f2"]);
        expect(popBack([spot("f1", 0), spot("f2", 1)], live)).toEqual({ to: spot("f2", 1), stack: [spot("f1", 0)] });
        expect(popBack([spot("f1", 0), spot("gone", 1)], live)).toEqual({ to: spot("f1", 0), stack: [] });
        expect(popBack([spot("gone", 0), spot(null, 1)], new Set())).toEqual({
            to: spot(null, 1),
            stack: [spot("gone", 0)],
        });
        expect(popBack([spot("gone", 0)], new Set())).toEqual({ to: null, stack: [] });
    });
});
