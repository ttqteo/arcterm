import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { describe, expect, it } from "vitest";
import { marksToShow, turnMarks, type MarkRequest } from "./boardmarks";

function el(id: string, type: string, extra: object = {}) {
    return {
        id,
        type,
        x: 0,
        y: 0,
        width: 10,
        height: 10,
        version: 1,
        versionNonce: 7,
        isDeleted: false,
        frameId: "f1",
        groupIds: [],
        ...extra,
    } as unknown as ExcalidrawElement;
}

const frame = (id = "f1") => el(id, "frame", { frameId: null });
const box = (id: string, extra: object = {}) => el(id, "rectangle", extra);
const text = (id: string, containerId: string | null, extra: object = {}) => el(id, "text", { containerId, ...extra });
const arrow = (id: string, extra: object = {}) => el(id, "arrow", extra);

const added = (...ids: string[]): MarkRequest => ({ added: ids, changed: [], untagged: [] });
const changed = (...ids: string[]): MarkRequest => ({ added: [], changed: ids, untagged: [] });
const untagged = (...ids: string[]): MarkRequest => ({ added: [], changed: [], untagged: ids });

describe("marksToShow", () => {
    describe("single shapes", () => {
        it("gives a box added and a box changed a mark each, tagged New and Changed", () => {
            const scene = [frame(), box("a"), box("b"), box("c")];
            expect(marksToShow(scene, { added: ["a"], changed: ["b"], untagged: [] })).toEqual([
                { key: "a", ids: ["a"], tag: "New" },
                { key: "b", ids: ["b"], tag: "Changed" },
            ]);
        });

        it("drops a deleted id, an unknown id, a frame and a selection", () => {
            const scene = [frame(), box("gone", { isDeleted: true }), el("sel", "selection"), box("a")];
            expect(marksToShow(scene, added("gone", "nowhere", "f1", "sel"))).toEqual([]);
            expect(marksToShow(scene, added("gone", "f1", "a"))).toEqual([{ key: "a", ids: ["a"], tag: "New" }]);
        });

        it("drops a magic frame", () => {
            expect(marksToShow([el("mf", "magicframe", { frameId: null }), box("a")], added("mf"))).toEqual([]);
        });

        it("marks a bound text's container, once", () => {
            const scene = [frame(), box("a"), text("a-t", "a"), box("b")];
            expect(marksToShow(scene, changed("a-t"))).toEqual([{ key: "a", ids: ["a"], tag: "Changed" }]);
            expect(marksToShow(scene, added("a", "a-t"))).toEqual([{ key: "a", ids: ["a"], tag: "New" }]);
        });

        it("drops a bound text whose container is gone", () => {
            const scene = [frame(), box("a", { isDeleted: true }), text("a-t", "a")];
            expect(marksToShow(scene, added("a-t"))).toEqual([]);
            expect(marksToShow([frame(), text("a-t", "nowhere")], added("a-t"))).toEqual([]);
        });

        it("marks a free text as itself", () => {
            const scene = [frame(), text("note", null)];
            expect(marksToShow(scene, added("note"))).toEqual([{ key: "note", ids: ["note"], tag: "New" }]);
        });

        it("counts an id in several lists as added, then changed, then untagged", () => {
            const scene = [frame(), box("a"), box("b"), box("c")];
            const req: MarkRequest = { added: ["a"], changed: ["a", "b"], untagged: ["a", "b", "c"] };
            expect(marksToShow(scene, req)).toEqual([
                { key: "a", ids: ["a"], tag: "New" },
                { key: "b", ids: ["b"], tag: "Changed" },
                { key: "c", ids: ["c"], tag: null },
            ]);
        });

        it("lets a container's tag win over its text's when both are listed", () => {
            const scene = [frame(), box("a"), text("a-t", "a")];
            expect(marksToShow(scene, { added: ["a-t"], changed: ["a"], untagged: [] })).toEqual([
                { key: "a", ids: ["a"], tag: "New" },
            ]);
        });

        it("comes out in scene order of the first element, not request order", () => {
            const scene = [frame(), box("a"), box("b"), box("c")];
            expect(marksToShow(scene, added("c", "a", "b")).map((m) => m.key)).toEqual(["a", "b", "c"]);
        });

        it("gives nothing for an empty request", () => {
            expect(marksToShow([frame(), box("a")], { added: [], changed: [], untagged: [] })).toEqual([]);
        });
    });

    describe("an icon (holder, strokes and label in one group)", () => {
        const icon = (extra: object = {}) => ({ groupIds: ["ic-1"], ...extra });
        const scene = [
            frame(),
            box("holder", icon({ x: 0 })),
            el("s1", "line", icon()),
            el("s2", "line", icon()),
            text("label", null, icon()),
            box("other"),
        ];

        it("gives one mark with all its parts, tagged New, when all of it was added", () => {
            expect(marksToShow(scene, added("holder", "s1", "s2", "label"))).toEqual([
                { key: "ic-1", ids: ["holder", "s1", "s2", "label"], tag: "New" },
            ]);
        });

        it("gives one mark tagged Changed when only its label changed", () => {
            expect(marksToShow(scene, changed("label"))).toEqual([
                { key: "ic-1", ids: ["holder", "s1", "s2", "label"], tag: "Changed" },
            ]);
        });

        it("tags a group Changed when only some of its parts were added", () => {
            expect(marksToShow(scene, added("holder", "label"))).toEqual([
                { key: "ic-1", ids: ["holder", "s1", "s2", "label"], tag: "Changed" },
            ]);
        });

        it("leaves a deleted part of the group out, and out of the New check", () => {
            const gone = [
                frame(),
                box("holder", icon()),
                el("s1", "line", icon({ isDeleted: true })),
                text("label", null, icon()),
            ];
            expect(marksToShow(gone, added("holder", "label"))).toEqual([
                { key: "ic-1", ids: ["holder", "label"], tag: "New" },
            ]);
        });

        it("keeps a bound text of a group member out of the New check", () => {
            const withText = [
                frame(),
                box("card", { groupIds: ["g"] }),
                text("card-t", "card", { groupIds: ["g"] }),
                box("card2", { groupIds: ["g"] }),
                text("card2-t", "card2", { groupIds: ["g"] }),
            ];
            expect(marksToShow(withText, added("card", "card2"))).toEqual([
                { key: "g", ids: ["card", "card-t", "card2", "card2-t"], tag: "New" },
            ]);
        });

        it("gives one mark per outermost group, the mark's key the outermost id", () => {
            const nested = [
                frame(),
                box("a", { groupIds: ["inner", "outer"] }),
                box("b", { groupIds: ["outer"] }),
                box("c", { groupIds: ["inner2", "outer2"] }),
            ];
            expect(marksToShow(nested, added("a", "b", "c"))).toEqual([
                { key: "outer", ids: ["a", "b"], tag: "New" },
                { key: "outer2", ids: ["c"], tag: "New" },
            ]);
        });

        it("puts the mark where the group's first element is in the scene", () => {
            const mixed = [frame(), box("x"), box("g1", { groupIds: ["g"] }), box("y"), box("g2", { groupIds: ["g"] })];
            expect(marksToShow(mixed, added("y", "g2", "x")).map((m) => m.key)).toEqual(["x", "g", "y"]);
        });
    });

    describe("a chart (all its shapes in one group, as chart.go chartShapes makes it)", () => {
        const chart = (extra: object = {}) => ({ groupIds: ["chart-1"], ...extra });
        const scene = [
            frame(),
            el("axis", "line", chart()),
            box("bar1", chart()),
            box("bar2", chart()),
            text("tick", null, chart()),
            text("title", null, chart()),
        ];
        const all = ["axis", "bar1", "bar2", "tick", "title"];

        it("gives one mark tagged New when the chart was added", () => {
            expect(marksToShow(scene, added(...all))).toEqual([{ key: "chart-1", ids: all, tag: "New" }]);
        });

        it("gives one mark around the whole chart, tagged Changed, when one bar changed", () => {
            expect(marksToShow(scene, changed("bar2"))).toEqual([{ key: "chart-1", ids: all, tag: "Changed" }]);
        });
    });

    describe("a graph's group box and its members (no Excalidraw group)", () => {
        it("gives a mark each", () => {
            const scene = [frame(), box("lane", { customData: { group: true } }), box("n1"), box("n2")];
            expect(marksToShow(scene, added("lane", "n1"))).toEqual([
                { key: "lane", ids: ["lane"], tag: "New" },
                { key: "n1", ids: ["n1"], tag: "New" },
            ]);
        });
    });

    describe("arrows and lines", () => {
        it("gives an arrow beside a marked box no mark", () => {
            const scene = [frame(), box("a"), arrow("ar"), el("ln", "line")];
            expect(marksToShow(scene, added("a", "ar", "ln"))).toEqual([{ key: "a", ids: ["a"], tag: "New" }]);
        });

        it("gives a request of only arrows one untagged mark per arrow", () => {
            const scene = [frame(), box("a"), arrow("ar1"), el("ln", "line"), arrow("ar2")];
            expect(marksToShow(scene, { added: ["ar1", "ln"], changed: ["ar2"], untagged: [] })).toEqual([
                { key: "ar1", ids: ["ar1"], tag: null },
                { key: "ln", ids: ["ln"], tag: null },
                { key: "ar2", ids: ["ar2"], tag: null },
            ]);
        });

        it("outlines an arrow beside only a deleted box", () => {
            const scene = [frame(), box("a", { isDeleted: true }), box("b"), arrow("ar")];
            expect(marksToShow(scene, added("a", "ar"))).toEqual([{ key: "ar", ids: ["ar"], tag: null }]);
        });

        it("marks an arrow label's arrow as a connector", () => {
            const scene = [frame(), box("a"), arrow("ar"), text("ar-t", "ar")];
            expect(marksToShow(scene, added("ar-t"))).toEqual([{ key: "ar", ids: ["ar"], tag: null }]);
        });

        it("counts an arrow inside a group as part of the group", () => {
            const scene = [frame(), box("a", { groupIds: ["g"] }), arrow("ar", { groupIds: ["g"] })];
            expect(marksToShow(scene, added("a", "ar"))).toEqual([{ key: "g", ids: ["a", "ar"], tag: "New" }]);
            expect(marksToShow(scene, added("ar"))).toEqual([{ key: "g", ids: ["a", "ar"], tag: "Changed" }]);
        });
    });

    describe("an untagged request (a turn from before this change)", () => {
        it("gives untagged marks", () => {
            const scene = [frame(), box("a"), box("b"), box("c")];
            expect(marksToShow(scene, untagged("a", "b"))).toEqual([
                { key: "a", ids: ["a"], tag: null },
                { key: "b", ids: ["b"], tag: null },
            ]);
        });

        it("gives an untagged group mark", () => {
            const scene = [frame(), box("a", { groupIds: ["g"] }), box("b", { groupIds: ["g"] }), box("c")];
            expect(marksToShow(scene, untagged("a"))).toEqual([{ key: "g", ids: ["a", "b"], tag: null }]);
        });

        it("gives nothing when its marks cover every shape of their drawing", () => {
            const scene = [frame(), box("a"), text("a-t", "a"), box("b"), text("free", null)];
            expect(marksToShow(scene, untagged("a", "b", "free"))).toEqual([]);
        });

        it("gives nothing when its marks cover every group and shape of the drawing, arrows or not", () => {
            const scene = [
                frame(),
                box("a", { groupIds: ["g"] }),
                box("b", { groupIds: ["g"] }),
                box("c"),
                arrow("ar"),
            ];
            expect(marksToShow(scene, untagged("a", "c"))).toEqual([]);
            expect(marksToShow(scene, untagged("a", "c", "ar"))).toEqual([]);
        });

        it("gives nothing for arrows alone in a drawing that has nothing else", () => {
            const scene = [frame(), arrow("ar1"), arrow("ar2")];
            expect(marksToShow(scene, untagged("ar1", "ar2"))).toEqual([]);
        });

        it("gives the arrows when the drawing has other shapes they leave unmarked", () => {
            const scene = [frame(), box("a"), arrow("ar1"), arrow("ar2")];
            expect(marksToShow(scene, untagged("ar1", "ar2")).map((m) => m.key)).toEqual(["ar1", "ar2"]);
        });

        it("counts only the drawing the marks are in", () => {
            const scene = [
                frame("f1"),
                frame("f2"),
                box("a", { frameId: "f1" }),
                box("b", { frameId: "f1" }),
                box("x", { frameId: "f2" }),
                box("y", { frameId: "f2" }),
            ];
            // all of f1 and half of f2: f1's marks give way, f2's stay
            expect(marksToShow(scene, untagged("a", "b", "x")).map((m) => m.key)).toEqual(["x"]);
        });

        it("ignores a deleted shape of the drawing when it checks the cover", () => {
            const scene = [frame(), box("a"), box("old", { isDeleted: true })];
            expect(marksToShow(scene, untagged("a"))).toEqual([]);
        });

        it("always shows marks of a request that has tags, however much of the drawing they cover", () => {
            const scene = [frame(), box("a"), box("b")];
            expect(marksToShow(scene, added("a", "b"))).toEqual([
                { key: "a", ids: ["a"], tag: "New" },
                { key: "b", ids: ["b"], tag: "New" },
            ]);
        });

        it("shows the marks of shapes that sit in no frame", () => {
            const scene = [box("a", { frameId: null })];
            expect(marksToShow(scene, untagged("a"))).toEqual([{ key: "a", ids: ["a"], tag: null }]);
        });
    });
});

describe("turnMarks", () => {
    it("takes a new-format turn's lists", () => {
        expect(turnMarks({ marks: { added: ["n1"], changed: ["b"] }, shapeids: ["n1", "b", "c"] })).toEqual({
            added: ["n1"],
            changed: ["b"],
            untagged: [],
        });
        expect(turnMarks({ marks: { changed: ["b"] } })).toEqual({ added: [], changed: ["b"], untagged: [] });
        expect(turnMarks({ marks: { added: ["n1"] } })).toEqual({ added: ["n1"], changed: [], untagged: [] });
    });

    it("gives nothing for a new-format turn that marks nothing ({})", () => {
        expect(turnMarks({ marks: {}, shapeids: ["a", "b"] })).toBeNull();
        expect(turnMarks({ marks: { added: [], changed: [] }, shapeids: ["a"] })).toBeNull();
    });

    it("gives an old turn's shapeids as untagged", () => {
        expect(turnMarks({ shapeids: ["a", "b"] })).toEqual({ added: [], changed: [], untagged: ["a", "b"] });
    });

    it("gives nothing for an old turn with no shapeids", () => {
        expect(turnMarks({})).toBeNull();
        expect(turnMarks({ shapeids: [] })).toBeNull();
    });

    it("gives nothing for an undone turn, new format or old", () => {
        expect(turnMarks({ marks: { added: ["a"] }, undonets: 1000 })).toBeNull();
        expect(turnMarks({ shapeids: ["a"], undonets: 1000 })).toBeNull();
    });

    it("takes a turn that was never undone (undonets 0 or absent)", () => {
        expect(turnMarks({ marks: { added: ["a"] }, undonets: 0 })).toEqual({
            added: ["a"],
            changed: [],
            untagged: [],
        });
    });
});
