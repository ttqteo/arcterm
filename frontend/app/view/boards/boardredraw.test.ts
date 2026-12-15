import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { describe, expect, it } from "vitest";
import { redrawMatches } from "./boardredraw";

function el(id: string, type: string, extra: object = {}): ExcalidrawElement {
    return {
        id,
        type,
        isDeleted: false,
        groupIds: [],
        frameId: null,
        containerId: null,
        boundElements: null,
        ...extra,
    } as unknown as ExcalidrawElement;
}

// a labelled box: the box and its bound text, as Excalidraw keeps them
function node(id: string, label: string, type = "rectangle"): ExcalidrawElement[] {
    return [
        el(id, type, { boundElements: [{ type: "text", id: `${id}-t` }] }),
        el(`${id}-t`, "text", { text: label, originalText: label, containerId: id }),
    ];
}

// an arrow bound at both ends, with a label when it has one
function link(id: string, from: string, to: string, label?: string): ExcalidrawElement[] {
    const arrow = el(id, "arrow", {
        startBinding: { elementId: from, focus: 0, gap: 1 },
        endBinding: { elementId: to, focus: 0, gap: 1 },
    });
    return label == null
        ? [arrow]
        : [arrow, el(`${id}-t`, "text", { text: label, originalText: label, containerId: id })];
}

// an icon is one group: a holder, two strokes with no text, and a label of its own
function icon(id: string, label: string, group = `g-${id}`): ExcalidrawElement[] {
    const groupIds = [group];
    return [
        el(`${id}-holder`, "rectangle", { groupIds }),
        el(`${id}-s1`, "line", { groupIds }),
        el(`${id}-s2`, "line", { groupIds }),
        el(`${id}-label`, "text", { groupIds, text: label, originalText: label }),
    ];
}

// the same drawing drawn again: every id new, the bindings and containers following
function again(list: readonly ExcalidrawElement[], tag = "2"): ExcalidrawElement[] {
    const rename = (id: string | null | undefined) => (id == null ? id : `${id}.${tag}`);
    return list.map((e) => {
        const x = e as any;
        const copy: any = { ...x, id: rename(x.id), containerId: rename(x.containerId) };
        if (x.startBinding != null) {
            copy.startBinding = { ...x.startBinding, elementId: rename(x.startBinding.elementId) };
        }
        if (x.endBinding != null) {
            copy.endBinding = { ...x.endBinding, elementId: rename(x.endBinding.elementId) };
        }
        if (x.groupIds?.length) {
            copy.groupIds = x.groupIds.map((g: string) => `${g}.${tag}`);
        }
        return copy as ExcalidrawElement;
    });
}

const flow = (): ExcalidrawElement[] => [
    ...node("a", "Client"),
    ...node("b", "wavesrv"),
    ...node("c", "SQLite"),
    ...link("ab", "a", "b"),
    ...link("bc", "b", "c", "reads"),
];

const unmatched = (redrawn: readonly ExcalidrawElement[], m: Map<string, string>) =>
    redrawn.filter((e) => !(e.type === "text" && (e as any).containerId != null) && !m.has(e.id)).map((e) => e.id);

describe("redrawMatches", () => {
    it("matches every shape of the same graph drawn again, each to the one it stands for", () => {
        const replaced = flow();
        const redrawn = again(flow());
        const m = redrawMatches(replaced, redrawn);
        expect([...m.entries()].sort()).toEqual(
            [
                ["a.2", "a"],
                ["b.2", "b"],
                ["c.2", "c"],
                ["ab.2", "ab"],
                ["bc.2", "bc"],
            ].sort()
        );
    });

    it("leaves bound text out of the map, on either side", () => {
        const m = redrawMatches(flow(), again(flow()));
        expect(m.has("a-t.2")).toBe(false);
        expect([...m.values()].includes("a-t")).toBe(false);
        expect(m.has("bc-t.2")).toBe(false);
    });

    it("leaves only a node added, and its arrows, unmatched", () => {
        const redrawn = [...again(flow()), ...node("d.2", "cache"), ...link("cd.2", "c.2", "d.2")];
        const m = redrawMatches(flow(), redrawn);
        expect(unmatched(redrawn, m)).toEqual(["d.2", "cd.2"]);
        expect(m.get("a.2")).toBe("a");
    });

    it("leaves a node whose label was reworded unmatched, and the shapes not touching it matched", () => {
        const replaced = [...flow(), ...link("ac", "a", "c")];
        const reworded = [
            ...node("a", "Client"),
            ...node("b", "the server"),
            ...node("c", "SQLite"),
            ...link("ab", "a", "b"),
            ...link("bc", "b", "c", "reads"),
            ...link("ac", "a", "c"),
        ];
        const redrawn = again(reworded);
        const m = redrawMatches(replaced, redrawn);
        expect(m.has("b.2")).toBe(false);
        expect(m.get("a.2")).toBe("a");
        expect(m.get("c.2")).toBe("c");
        // an arrow keyed by its ends follows its node's words: the two on the reworded node are unmatched, the other is not
        expect(m.get("ac.2")).toBe("ac");
        expect(unmatched(redrawn, m)).toEqual(["b.2", "ab.2", "bc.2"]);
    });

    it("pairs two nodes with the same text in order", () => {
        const replaced = [...node("n1", "worker"), ...node("n2", "worker")];
        const redrawn = [...node("m1", "worker"), ...node("m2", "worker")];
        const m = redrawMatches(replaced, redrawn);
        expect([...m.entries()]).toEqual([
            ["m1", "n1"],
            ["m2", "n2"],
        ]);
    });

    it("leaves the extra one unmatched when the redraw has more of the same text than it replaced", () => {
        const redrawn = [...node("m1", "worker"), ...node("m2", "worker"), ...node("m3", "worker")];
        const m = redrawMatches([...node("n1", "worker"), ...node("n2", "worker")], redrawn);
        expect(unmatched(redrawn, m)).toEqual(["m3"]);
    });

    it("does not pair shapes of another kind, however alike their words", () => {
        const redrawn = node("m", "queue", "ellipse");
        expect(redrawMatches(node("n", "queue", "rectangle"), redrawn).size).toBe(0);
    });

    it("collapses whitespace in the words, as a box wraps them to a new width", () => {
        const redrawn = node("m", "Hello   world");
        const m = redrawMatches(node("n", "Hello\nworld"), redrawn);
        expect(m.get("m")).toBe("n");
    });

    it("leaves a shape whose text was deleted out of the replaced ones", () => {
        const gone = node("n", "old").map((e) => ({ ...e, isDeleted: true }) as ExcalidrawElement);
        expect(redrawMatches(gone, node("m", "old")).size).toBe(0);
    });

    it("leaves only a new icon's parts unmatched, and pairs the existing icon's parts part with part", () => {
        const replaced = icon("db", "SQLite");
        // the new icon is drawn first, so a match by order alone would give it the existing icon's parts
        const redrawn = [...icon("q.2", "queue"), ...again(icon("db", "SQLite"))];
        const m = redrawMatches(replaced, redrawn);
        expect([...m.entries()].sort()).toEqual(
            [
                ["db-holder.2", "db-holder"],
                ["db-s1.2", "db-s1"],
                ["db-s2.2", "db-s2"],
                ["db-label.2", "db-label"],
            ].sort()
        );
        expect(unmatched(redrawn, m)).toEqual(["q.2-holder", "q.2-s1", "q.2-s2", "q.2-label"]);
    });

    it("pairs two icons that read the same in order, and their parts within", () => {
        const replaced = [...icon("x", "cache"), ...icon("y", "cache")];
        const redrawn = [...icon("p", "cache"), ...icon("r", "cache")];
        const m = redrawMatches(replaced, redrawn);
        expect(m.get("p-holder")).toBe("x-holder");
        expect(m.get("p-s2")).toBe("x-s2");
        expect(m.get("r-label")).toBe("y-label");
        expect(m.size).toBe(8);
    });

    it("leaves an unlabelled arrow added between two existing nodes as the one unmatched", () => {
        const replaced = [...flow()];
        const redrawn = again([...flow(), ...link("ac", "a", "c")]);
        const m = redrawMatches(replaced, redrawn);
        expect(unmatched(redrawn, m)).toEqual(["ac.2"]);
        // the arrow that was there keeps its own, though the added one reads the same
        expect(m.get("ab.2")).toBe("ab");
    });

    it("keeps arrows from one node to another apart by their ends, though none has a label", () => {
        const replaced = [
            ...node("a", "A"),
            ...node("b", "B"),
            ...node("c", "C"),
            ...link("x", "a", "b"),
            ...link("y", "b", "c"),
        ];
        // drawn again with the arrows in the other order
        const redrawn = again([
            ...node("a", "A"),
            ...node("b", "B"),
            ...node("c", "C"),
            ...link("y", "b", "c"),
            ...link("x", "a", "b"),
        ]);
        const m = redrawMatches(replaced, redrawn);
        expect(m.get("x.2")).toBe("x");
        expect(m.get("y.2")).toBe("y");
    });

    it("matches an arrow with a free end by its other end alone", () => {
        const loose = (id: string) =>
            el(id, "arrow", { startBinding: { elementId: "a", focus: 0, gap: 1 }, endBinding: null });
        const m = redrawMatches([...node("a", "A"), loose("free")], again([...node("a", "A"), loose("free")]));
        expect(m.get("free.2")).toBe("free");
    });

    it("returns nothing for nothing", () => {
        expect(redrawMatches([], []).size).toBe(0);
        expect(redrawMatches(flow(), []).size).toBe(0);
        expect(redrawMatches([], flow()).size).toBe(0);
    });
});
