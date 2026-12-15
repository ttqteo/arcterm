import type { ExcalidrawElementSkeleton } from "@excalidraw/excalidraw/data/transform";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { describe, expect, it } from "vitest";
import { CLEAN_FACE as GRID_CLEAN_FACE } from "./boardgrid";
import {
    CLEAN_FACE,
    HAND_FACE,
    cleanSkeletons,
    frameStyle,
    gridEntryTexts,
    landingOf,
    markStyle,
    parseStyle,
    pickStyle,
    restyle,
    styleData,
} from "./boardstyle";

const NOW = new Date(2026, 11, 15, 10, 0).getTime();

function base(id: string, type: string, extra: object = {}) {
    return {
        id,
        type,
        x: 0,
        y: 0,
        width: 100,
        height: 40,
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
        frameId: "d1",
        boundElements: null,
        updated: 1,
        link: null,
        locked: false,
        ...extra,
    } as unknown as ExcalidrawElement;
}

function text(id: string, t: string, extra: object = {}) {
    return base(id, "text", {
        text: t,
        originalText: t,
        fontSize: 20,
        fontFamily: HAND_FACE,
        textAlign: "left",
        verticalAlign: "top",
        containerId: null,
        autoResize: true,
        lineHeight: 1.25,
        ...extra,
    });
}

// a box with a bound label, as Excalidraw links them both ways
function labelled(id: string, label: string, extra: object = {}): ExcalidrawElement[] {
    return [
        base(id, "rectangle", { boundElements: [{ type: "text", id: `${id}-label` }], ...extra }),
        text(`${id}-label`, label, { containerId: id, textAlign: "center", verticalAlign: "middle", frameId: "d1" }),
    ];
}

function frame(id: string, customData: object | undefined) {
    return base(id, "frame", { name: "First", customData, frameId: null, roughness: 0, strokeWidth: 1 });
}

const byId = (els: readonly ExcalidrawElement[], id: string): any => els.find((el) => el.id === id);

describe("the clean face", () => {
    it("is the one boardgrid.ts lays its text out in", () => {
        expect(CLEAN_FACE).toBe(9);
        expect(CLEAN_FACE).toBe(GRID_CLEAN_FACE);
    });
});

describe("the style a landing draws in", () => {
    const clean = frame("d1", { arcDrawing: 1, arcStyle: "clean" });
    const hand = frame("d1", { arcDrawing: 1 });

    it("reads only the two names", () => {
        expect(parseStyle("clean")).toBe("clean");
        expect(parseStyle("hand-drawn")).toBe("hand-drawn");
        expect(parseStyle("Clean")).toBeNull();
        expect(parseStyle("")).toBeNull();
        expect(parseStyle(undefined)).toBeNull();
        expect(parseStyle(3)).toBeNull();
    });

    it("reads a frame's mark: clean when it says so, else hand-drawn", () => {
        expect(frameStyle(clean)).toBe("clean");
        expect(frameStyle(hand)).toBe("hand-drawn");
        expect(frameStyle(frame("d1", undefined))).toBe("hand-drawn");
        expect(frameStyle(frame("d1", { arcStyle: "hand-drawn" }))).toBe("hand-drawn");
    });

    it("takes the answer's style for a new drawing, hand-drawn when it gives none", () => {
        expect(pickStyle("clean", null)).toBe("clean");
        expect(pickStyle("hand-drawn", null)).toBe("hand-drawn");
        expect(pickStyle(undefined, null)).toBe("hand-drawn");
        expect(pickStyle("sketchy", undefined)).toBe("hand-drawn");
    });

    it("takes an edit's style from the answer, else from the frame it edits", () => {
        expect(pickStyle(undefined, clean)).toBe("clean");
        expect(pickStyle(undefined, hand)).toBe("hand-drawn");
        expect(pickStyle("clean", hand)).toBe("clean");
        expect(pickStyle("hand-drawn", clean)).toBe("hand-drawn");
        expect(pickStyle("clean", clean)).toBe("clean");
    });

    it("picks for an answer by the drawing it names, and says whether that switches the drawing", () => {
        const els = [clean, frame("d2", { arcDrawing: 2 }), { ...frame("d3", { arcStyle: "clean" }), isDeleted: true }];
        // a new drawing: no drawing named, one the board does not have, or one deleted meanwhile
        expect(landingOf(els, {})).toEqual({ style: "hand-drawn", switches: false });
        expect(landingOf(els, { style: "clean" })).toEqual({ style: "clean", switches: false });
        expect(landingOf(els, { drawingid: "gone", style: "clean" })).toEqual({ style: "clean", switches: false });
        expect(landingOf(els, { drawingid: "d3" })).toEqual({ style: "hand-drawn", switches: false });
        // an edit without a style keeps the frame's; a graph redraw is an edit, and lands in the frame's style too
        expect(landingOf(els, { drawingid: "d1" })).toEqual({ style: "clean", switches: false });
        expect(landingOf(els, { drawingid: "d2" })).toEqual({ style: "hand-drawn", switches: false });
        const redraw = { drawingid: "d1", graph: '{"nodes":[]}' };
        expect(landingOf(els, redraw)).toEqual({ style: "clean", switches: false });
        expect(landingOf(els, { ...redraw, style: "hand-drawn" })).toEqual({ style: "hand-drawn", switches: true });
        // an edit that names the style it already has switches nothing; one that names the other switches
        expect(landingOf(els, { drawingid: "d1", style: "clean" })).toEqual({ style: "clean", switches: false });
        expect(landingOf(els, { drawingid: "d2", style: "clean" })).toEqual({ style: "clean", switches: true });
        expect(landingOf(els, { drawingid: "d1", style: "hand-drawn" })).toEqual({
            style: "hand-drawn",
            switches: true,
        });
    });

    it("writes a mark only for clean, since no key means hand-drawn", () => {
        expect(styleData("clean")).toEqual({ arcStyle: "clean" });
        expect(styleData("hand-drawn")).toEqual({});
    });
});

describe("cleanSkeletons", () => {
    const skel = (s: object) => s as unknown as ExcalidrawElementSkeleton;
    const one = (s: object): any => cleanSkeletons([skel(s)])[0];

    it("draws a rectangle with no roughness, rounded corners and a 1px stroke", () => {
        expect(one({ type: "rectangle", x: 0, y: 0, width: 80, height: 40 })).toMatchObject({
            roughness: 0,
            roundness: { type: 3 },
            strokeWidth: 1,
        });
    });

    it("keeps a stroke width the entry sets", () => {
        expect(one({ type: "rectangle", x: 0, y: 0, strokeWidth: 3 }).strokeWidth).toBe(3);
        expect(one({ type: "arrow", x: 0, y: 0, strokeWidth: 4 }).strokeWidth).toBe(4);
    });

    it("rounds rectangles only, and takes the roughness off every outlined shape", () => {
        for (const type of ["ellipse", "diamond", "line", "arrow"]) {
            const out = one({ type, x: 0, y: 0 });
            expect(out).toMatchObject({ roughness: 0, strokeWidth: 1 });
            expect(out.roundness).toBeUndefined();
        }
    });

    it("sets the clean face on free text and on a label, whatever face they named", () => {
        expect(one({ type: "text", x: 0, y: 0, text: "Hi" })).toMatchObject({
            fontFamily: CLEAN_FACE,
            roughness: 0,
            strokeWidth: 1,
        });
        expect(one({ type: "text", x: 0, y: 0, text: "Hi", fontFamily: 5 }).fontFamily).toBe(CLEAN_FACE);
        expect(one({ type: "text", x: 0, y: 0, text: "Hi", fontFamily: 6, fontSize: 28 })).toMatchObject({
            fontFamily: CLEAN_FACE,
            fontSize: 28,
        });
        const box = one({
            type: "rectangle",
            x: 0,
            y: 0,
            label: { text: "box", fontSize: 16, strokeColor: "#e03131" },
        });
        expect(box.label).toMatchObject({ text: "box", fontSize: 16, strokeColor: "#e03131", fontFamily: CLEAN_FACE });
        const arrow = one({ type: "arrow", x: 0, y: 0, label: { text: "feeds", fontFamily: 5 } });
        expect(arrow.label.fontFamily).toBe(CLEAN_FACE);
    });

    it("leaves a code face the entry asked for", () => {
        expect(one({ type: "text", x: 0, y: 0, text: "npm test", fontFamily: 3 }).fontFamily).toBe(3);
        expect(one({ type: "rectangle", x: 0, y: 0, label: { text: "go", fontFamily: 3 } }).label.fontFamily).toBe(3);
    });

    it("leaves an icon's holder, parts and caption alone, and the parts of a lane board, table or answer box", () => {
        const icon = [
            { type: "rectangle", id: "bot", x: 0, y: 0, customData: { icon: "bot" }, groupIds: ["bot-9f"] },
            { type: "line", x: 4, y: 4, strokeWidth: 2, roughness: 1, groupIds: ["bot-9f"] },
            { type: "text", x: 0, y: 60, text: "Bot", fontFamily: 5, groupIds: ["bot-9f"] },
        ];
        const grid = [
            { type: "rectangle", id: "s", x: 0, y: 0, groupIds: ["s-1"], customData: { role: "lanes" } },
            {
                type: "text",
                x: 0,
                y: 0,
                text: "Run",
                fontFamily: 9,
                groupIds: ["s-1"],
                customData: { role: "card-title" },
            },
        ];
        const plain = { type: "rectangle", x: 200, y: 0, groupIds: ["other"] };
        const out = cleanSkeletons([...icon, ...grid, plain].map(skel)) as any[];
        expect(out.slice(0, 5)).toEqual([...icon, ...grid]);
        expect(out[5]).toMatchObject({ roughness: 0, roundness: { type: 3 } });
    });

    it("styles shapes that share a group with no icon, and leaves other entries as they are", () => {
        const out = cleanSkeletons([
            skel({ type: "rectangle", x: 0, y: 0, groupIds: ["chart-1"] }),
            skel({ type: "frame", children: [] }),
            skel({ type: "freedraw", x: 0, y: 0 }),
        ]) as any[];
        expect(out[0]).toMatchObject({ roughness: 0, roundness: { type: 3 } });
        expect(out[1]).toEqual({ type: "frame", children: [] });
        expect(out[2]).toEqual({ type: "freedraw", x: 0, y: 0 });
    });

    it("does not change the entries it is given", () => {
        const rect = { type: "rectangle", x: 0, y: 0, label: { text: "box" } };
        const copy = JSON.parse(JSON.stringify(rect));
        cleanSkeletons([skel(rect)]);
        expect(rect).toEqual(copy);
    });
});

describe("restyle", () => {
    // a drawing d1 of a labelled box, a caption, an arrow with a label, an icon (holder, a stroke, a caption), a lane board's
    // card and arrow, and a box in another drawing
    const drawing = (): ExcalidrawElement[] => [
        ...labelled("box", "Hello"),
        text("caption", "A caption"),
        base("arrow", "arrow", {
            boundElements: [{ type: "text", id: "arrow-label" }],
            points: [
                [0, 0],
                [100, 0],
            ],
        }),
        text("arrow-label", "feeds", { containerId: "arrow", textAlign: "center", verticalAlign: "middle" }),
        base("bot", "rectangle", { customData: { icon: "bot" }, groupIds: ["bot-9f"], strokeColor: "transparent" }),
        base("bot-stroke", "line", { groupIds: ["bot-9f"] }),
        text("bot-name", "Bot", { groupIds: ["bot-9f"] }),
        base("card", "rectangle", {
            roughness: 0,
            strokeWidth: 1,
            roundness: { type: 3 },
            customData: { role: "card" },
            groupIds: ["s-1"],
        }),
        text("card-title", "Run 1", {
            fontFamily: 9,
            roughness: 0,
            strokeWidth: 1,
            customData: { role: "card-title" },
        }),
        base("lane-arrow", "arrow", {
            roughness: 0,
            strokeWidth: 1,
            boundElements: [{ type: "text", id: "lane-arrow-label" }],
            customData: { role: "lane-arrow" },
            groupIds: ["s-1"],
        }),
        text("lane-arrow-label", "feeds", {
            fontFamily: 9,
            containerId: "lane-arrow",
            textAlign: "center",
            verticalAlign: "middle",
        }),
        base("elsewhere", "rectangle", { frameId: "d2" }),
        text("gone", "deleted", { isDeleted: true }),
        frame("d1", { arcDrawing: 1 }),
    ];

    it("turns a hand-drawn drawing clean: box, caption and the arrow's label, not the icon or the lane board", () => {
        const before = drawing();
        const { elements, textIds } = restyle(before, "d1", "clean", NOW);
        expect(byId(elements, "box")).toMatchObject({
            roughness: 0,
            strokeWidth: 1,
            roundness: { type: 3 },
            version: 2,
            updated: NOW,
        });
        // Excalidraw's line height for the face, as when the face is changed in its own panel
        expect(byId(elements, "box-label")).toMatchObject({
            fontFamily: CLEAN_FACE,
            lineHeight: 1.15,
            roughness: 0,
            strokeWidth: 1,
            version: 2,
        });
        expect(byId(elements, "caption")).toMatchObject({ fontFamily: CLEAN_FACE, roughness: 0, strokeWidth: 1 });
        expect(byId(elements, "arrow")).toMatchObject({ roughness: 0, strokeWidth: 1 });
        expect(byId(elements, "arrow").roundness).toBeNull(); // an arrow's own curve is not a corner
        expect(byId(elements, "arrow-label").fontFamily).toBe(CLEAN_FACE);
        // the text that changed face is what is measured again, in the order of the drawing
        expect(textIds).toEqual(["box-label", "caption", "arrow-label"]);
        // untouched: the very same objects
        for (const id of ["bot", "bot-stroke", "bot-name", "card", "card-title", "lane-arrow", "lane-arrow-label"]) {
            expect(byId(elements, id)).toBe(byId(before, id));
        }
        expect(byId(elements, "bot-stroke")).toMatchObject({ roughness: 1, strokeWidth: 2 });
        expect(byId(elements, "bot-name").fontFamily).toBe(HAND_FACE);
        // other drawings, deleted shapes and the frame are not this switch's
        for (const id of ["elsewhere", "gone", "d1"]) {
            expect(byId(elements, id)).toBe(byId(before, id));
        }
        expect(elements).toHaveLength(before.length);
        expect(before[0]).toMatchObject({ roughness: 1, version: 1 }); // the input is not touched
    });

    it("turns a clean drawing hand-drawn: roughness, square corners, a 2px stroke and Excalifont, but not the grid parts", () => {
        const clean = restyle(drawing(), "d1", "clean", NOW).elements;
        const { elements, textIds } = restyle(clean, "d1", "hand-drawn", NOW + 1);
        expect(byId(elements, "box")).toMatchObject({ roughness: 1, strokeWidth: 2, roundness: null, version: 3 });
        expect(byId(elements, "box-label")).toMatchObject({
            fontFamily: HAND_FACE,
            lineHeight: 1.25,
            roughness: 1,
            strokeWidth: 2,
        });
        expect(byId(elements, "caption").fontFamily).toBe(HAND_FACE);
        expect(textIds).toEqual(["box-label", "caption", "arrow-label"]);
        expect(byId(elements, "card")).toBe(byId(clean, "card"));
        expect(byId(elements, "card-title")).toBe(byId(clean, "card-title"));
        expect(byId(elements, "lane-arrow-label")).toBe(byId(clean, "lane-arrow-label"));
        expect(byId(elements, "bot-stroke")).toBe(byId(clean, "bot-stroke"));
    });

    it("leaves a code face, and turns only the clean face to Excalifont on the way back", () => {
        const els = [
            text("code", "npm test", { fontFamily: 3 }),
            text("nunito", "Đã xong", { fontFamily: 6 }),
            text("clean", "Done", { fontFamily: 9 }),
            frame("d1", {}),
        ];
        const toClean = restyle(els, "d1", "clean", NOW);
        expect(byId(toClean.elements, "code").fontFamily).toBe(3);
        expect(byId(toClean.elements, "nunito").fontFamily).toBe(CLEAN_FACE);
        expect(toClean.textIds).toEqual(["nunito"]); // the clean one and the code one need no new measuring
        const toHand = restyle(els, "d1", "hand-drawn", NOW);
        expect(byId(toHand.elements, "nunito").fontFamily).toBe(6);
        expect(byId(toHand.elements, "clean").fontFamily).toBe(HAND_FACE);
        expect(toHand.textIds).toEqual(["clean"]);
    });

    it("changes nothing in a drawing that is in the style already, and says no text needs measuring", () => {
        const clean = restyle(drawing(), "d1", "clean", NOW).elements;
        const again = restyle(clean, "d1", "clean", NOW + 1);
        expect(again.textIds).toEqual([]);
        clean.forEach((el, i) => expect(again.elements[i]).toBe(el));
    });

    it("keeps the order of the drawing's elements", () => {
        const { elements } = restyle(drawing(), "d1", "clean", NOW);
        expect(elements.map((el) => el.id)).toEqual(drawing().map((el) => el.id));
    });
});

describe("markStyle", () => {
    it("marks a frame clean and unmarks it for hand-drawn, keeping its other data, with a new version", () => {
        const els = [frame("d1", { arcDrawing: 2, main: true }), base("box", "rectangle")];
        const clean = markStyle(els, "d1", "clean", NOW);
        expect(byId(clean, "d1")).toMatchObject({
            customData: { arcDrawing: 2, main: true, arcStyle: "clean" },
            version: 2,
            updated: NOW,
        });
        expect(clean[1]).toBe(els[1]);
        const hand = markStyle(clean, "d1", "hand-drawn", NOW + 1);
        expect(byId(hand, "d1").customData).toEqual({ arcDrawing: 2, main: true });
        expect(byId(hand, "d1").version).toBe(3);
    });

    it("leaves a frame already in that style as it is, and a frame that is not there or not a frame", () => {
        const els = [frame("d1", { arcDrawing: 1 }), frame("d2", { arcStyle: "clean" }), base("box", "rectangle")];
        const out = markStyle(els, "d1", "hand-drawn", NOW);
        expect(out[0]).toBe(els[0]);
        expect(markStyle(els, "d2", "clean", NOW)[1]).toBe(els[1]);
        expect(markStyle(els, "box", "clean", NOW)[2]).toBe(els[2]);
        expect(markStyle(els, "nope", "clean", NOW).every((el, i) => el === els[i])).toBe(true);
        // a frame made by hand has no customData at all
        expect(byId(markStyle([frame("h", undefined)], "h", "clean", NOW), "h").customData).toEqual({
            arcStyle: "clean",
        });
    });
});

describe("the text of a grid entry", () => {
    it("reads every word a lane board draws, an arrow's label included", () => {
        expect(
            gridEntryTexts({
                type: "lanes",
                id: "s",
                lanes: [
                    {
                        title: "RQ1 · nền",
                        cards: [{ id: "c1", title: "Chạy 1", status: "Xong", detail: "42%", kind: "done" }],
                    },
                    { title: "RQ2", cards: [{ id: "c2", title: "Chạy 2" }] },
                ],
                arrows: [{ from: "c1", to: "c2", label: "đưa vào" }],
            })
        ).toEqual(["RQ1 · nền", "Chạy 1", "Xong", "42%", "RQ2", "Chạy 2", "đưa vào"]);
    });

    it("reads a table's header and cells, and an answer box's question and hint", () => {
        expect(
            gridEntryTexts({
                type: "table",
                id: "t",
                columns: ["Chạy", "Đạt"],
                rows: [
                    ["nền", "42%"],
                    ["LLM", ""],
                ],
            })
        ).toEqual(["Chạy", "Đạt", "nền", "42%", "LLM", ""]);
        expect(gridEntryTexts({ type: "answer", id: "a", question: "Mấy lần?", hint: "Một số" })).toEqual([
            "Mấy lần?",
            "Một số",
        ]);
        // the box's default hint is drawn too
        expect(gridEntryTexts({ type: "answer", id: "a", question: "Q" })).toEqual(["Q", "Type here"]);
    });

    it("is null for any other entry, and ignores what is not text", () => {
        expect(gridEntryTexts({ type: "rectangle", x: 0, y: 0 })).toBeNull();
        expect(gridEntryTexts("lanes")).toBeNull();
        expect(gridEntryTexts(null)).toBeNull();
        expect(gridEntryTexts({ type: "lanes", lanes: [{ title: 3, cards: [null, { title: "ok" }] }, null] })).toEqual([
            "ok",
        ]);
        expect(gridEntryTexts({ type: "table", columns: "x", rows: [["a", 1], "b"] })).toEqual(["a"]);
    });
});
