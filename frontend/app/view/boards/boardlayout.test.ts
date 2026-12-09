import type { ExcalidrawElementSkeleton } from "@excalidraw/excalidraw/data/transform";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { describe, expect, it } from "vitest";
import {
    ICON_LABEL_MAX_WIDTH,
    LABEL_MAX_WIDTH,
    layoutAnswer,
    parseBoardGraph,
    textOverlaps,
    type BoardGraph,
    type IconElement,
    type MeasureLabel,
} from "./boardlayout";

const CHAR_WIDTH = 10;
const LINE_HEIGHT = 25;

// a fixed stand-in for the face at 20px: every character the same width
const measure: MeasureLabel = (text) => {
    const lines = text.split("\n");
    return { width: Math.max(...lines.map((l) => l.length)) * CHAR_WIDTH, height: lines.length * LINE_HEIGHT };
};

const lifecycle: BoardGraph = {
    nodes: ["idle", "admitted", "running", "blocked", "reviewing", "done", "failed"].map((id) => ({ id, label: id })),
    edges: [
        { from: "idle", to: "admitted", label: "admit memory" },
        { from: "admitted", to: "running", label: "start" },
        { from: "running", to: "blocked", label: "wait on lock" },
        { from: "blocked", to: "running", label: "lock freed" },
        { from: "running", to: "reviewing", label: "submit" },
        { from: "reviewing", to: "done", label: "approve" },
        { from: "reviewing", to: "running", label: "reject" },
        { from: "running", to: "failed", label: "crash" },
        { from: "failed", to: "idle", label: "retry" },
        { from: "failed", to: "done", label: "give up" },
    ],
};

const grouped: BoardGraph = {
    ...lifecycle,
    nodes: lifecycle.nodes.map((n) =>
        ["running", "blocked", "reviewing"].includes(n.id)
            ? { ...n, group: "pool" }
            : ["done", "failed"].includes(n.id)
              ? { ...n, group: "end" }
              : n
    ),
    groups: [
        { id: "pool", label: "worker pool in the scheduler" },
        { id: "end", label: "finished" },
    ],
};

type Sk = Record<string, any>;

function box(id: string, type: string, x: number, y: number, width: number, height: number): ExcalidrawElement {
    return { id, type, x, y, width, height, isDeleted: false } as unknown as ExcalidrawElement;
}

function centeredText(id: string, text: string, cx: number, cy: number): ExcalidrawElement {
    const { width, height } = measure(text);
    return box(id, "text", cx - width / 2, cy - height / 2, width, height);
}

function middlePoint(arrow: Sk): [number, number] {
    const [px, py] = arrow.points[Math.floor(arrow.points.length / 2)];
    return [arrow.x + px, arrow.y + py];
}

// a free text as Excalidraw lands it: its x is the anchor of its alignment, so a centered one lands with its middle on x
// (newTextElement sets x - width / 2), a right-aligned one with its right edge on it, and the others from the left
function textBox(id: string, s: Sk): ExcalidrawElement {
    const { width, height } = measure(s.text);
    const left = s.textAlign === "center" ? s.x - width / 2 : s.textAlign === "right" ? s.x - width : s.x;
    return box(id, "text", left, s.y, width, height);
}

// the boxes Excalidraw lands: node labels centered in their node, arrow labels on the arrow's middle point
function landed(skeletons: readonly unknown[]): ExcalidrawElement[] {
    return (skeletons as readonly Sk[]).flatMap((s, i) => {
        const id = s.id ?? `el${i}`;
        if (s.type === "text") {
            return [textBox(id, s)];
        }
        if (s.type === "arrow") {
            return s.label ? [centeredText(`${id}:label`, s.label.text, ...middlePoint(s))] : [];
        }
        const shape = box(id, s.type, s.x, s.y, s.width, s.height);
        const label = s.label ? [centeredText(`${id}:label`, s.label.text, s.x + s.width / 2, s.y + s.height / 2)] : [];
        return [shape, ...label];
    });
}

function labels(skeletons: readonly unknown[]): string[] {
    return (skeletons as readonly Sk[]).flatMap((s) => (s.type === "text" ? [s.text] : s.label ? [s.label.text] : []));
}

describe("layoutAnswer", () => {
    it("returns add unchanged without a graph", () => {
        const add = [{ type: "rectangle", id: "a", x: 5, y: 7, width: 10, height: 10 }] as ExcalidrawElementSkeleton[];
        expect(layoutAnswer(null, add, measure)).toEqual(add);
    });

    it.each([
        ["TB", { ...lifecycle, direction: "TB" }],
        ["LR", { ...lifecycle, direction: "LR" }],
        ["grouped TB", { ...grouped, direction: "TB" }],
        ["grouped LR", { ...grouped, direction: "LR" }],
    ] as [string, BoardGraph][])("lays out the lifecycle (%s) with no label overlapping", (_, graph) => {
        const out = layoutAnswer(graph, [], measure);
        const shapeIds = (out as Sk[]).filter((s) => s.type !== "arrow" && s.type !== "text").map((s) => s.id);
        expect(shapeIds).toEqual(expect.arrayContaining(graph.nodes.map((n) => n.id)));
        expect((out as Sk[]).filter((s) => s.type === "arrow")).toHaveLength(graph.edges.length);
        for (const g of graph.groups ?? []) {
            expect(labels(out).map((t) => t.split("\n").join(" "))).toContain(g.label);
        }
        expect(textOverlaps(landed(out))).toEqual([]);
    });

    it("draws each group before its members", () => {
        const out = layoutAnswer(grouped, [], measure) as Sk[];
        const at = (id: string) => out.findIndex((s) => s.id === id);
        expect(at("pool")).toBeLessThan(at("running"));
        expect(at("end")).toBeLessThan(at("done"));
    });

    it("breaks every label into lines no wider than LABEL_MAX_WIDTH", () => {
        const long = "the worker waits here until the scheduler admits it with enough memory";
        const word = "supercalifragilisticexpialidocious-and-then-some";
        const graph: BoardGraph = {
            nodes: [
                { id: "a", label: long },
                { id: "b", label: word, shape: "ellipse" },
                { id: "c", label: "c", shape: "diamond", group: "g" },
            ],
            edges: [
                { from: "a", to: "b", label: long },
                { from: "b", to: "c", label: word },
            ],
            groups: [{ id: "g", label: long }],
        };
        const out = layoutAnswer(graph, [], measure);
        const lines = labels(out).flatMap((t) => t.split("\n"));
        expect(lines.join(" ")).toContain("supercalifr");
        for (const line of lines) {
            expect(measure(line).width).toBeLessThanOrEqual(LABEL_MAX_WIDTH);
        }
        expect(textOverlaps(landed(out))).toEqual([]);
    });

    it("gives every labeled arrow an odd point count, so its label sits on the middle point", () => {
        const out = layoutAnswer({ ...lifecycle, direction: "LR" }, [], measure) as Sk[];
        for (const arrow of out.filter((s) => s.type === "arrow" && s.label)) {
            expect(arrow.points.length % 2).toBe(1);
        }
    });

    it("binds each arrow to its nodes and keeps edge styles", () => {
        const graph: BoardGraph = {
            nodes: [
                { id: "a", label: "a", strokeColor: "#e03131", backgroundColor: "#a5d8ff" },
                { id: "b", label: "b" },
            ],
            edges: [{ from: "a", to: "b", dashed: true, strokeColor: "#1971c2" }],
        };
        const out = layoutAnswer(graph, [], measure) as Sk[];
        expect(out.find((s) => s.id === "a")).toMatchObject({ strokeColor: "#e03131", backgroundColor: "#a5d8ff" });
        expect(out.find((s) => s.type === "arrow")).toMatchObject({
            start: { id: "a" },
            end: { id: "b" },
            strokeStyle: "dashed",
            strokeColor: "#1971c2",
        });
    });

    it("sets the face it measured in on every text it lays out, and none when given none", () => {
        const out = layoutAnswer(grouped, [], measure, 6) as Sk[];
        const faces = out.flatMap((s) => (s.type === "text" ? [s.fontFamily] : s.label ? [s.label.fontFamily] : []));
        expect(faces.length).toBeGreaterThan(0);
        expect(new Set(faces)).toEqual(new Set([6]));
        const plain = layoutAnswer(grouped, [], measure) as Sk[];
        expect(plain.some((s) => "fontFamily" in s || (s.label != null && "fontFamily" in s.label))).toBe(false);
    });

    it("carries a node's link to its box, for the board to resolve", () => {
        const graph: BoardGraph = {
            nodes: [
                { id: "a", label: "a", link: "f2" },
                { id: "b", label: "b" },
            ],
        };
        const out = layoutAnswer(graph, [], measure) as Sk[];
        expect(out.find((s) => s.id === "a").link).toBe("f2");
        expect("link" in out.find((s) => s.id === "b")).toBe(false);
    });

    it("places add as a block right of the graph, top-aligned, keeping its own layout", () => {
        const add = [
            { type: "rectangle", id: "note", x: -50, y: 300, width: 100, height: 40 },
            { type: "text", id: "free", x: -20, y: 400, text: "aside" },
            {
                type: "arrow",
                id: "link",
                x: 0,
                y: 340,
                points: [
                    [0, 0],
                    [0, 60],
                ],
                end: { id: "idle" },
            },
        ] as unknown as ExcalidrawElementSkeleton[];
        const out = layoutAnswer(lifecycle, add, measure) as Sk[];
        const graphBoxes = landed(out.filter((s) => !["note", "free", "link"].includes(s.id)));
        const graphRight = Math.max(...graphBoxes.map((b) => b.x + b.width));
        const graphTop = Math.min(...graphBoxes.map((b) => b.y));
        const placed = ["note", "free", "link"].map((id) => out.find((s) => s.id === id));
        const dx = placed[0].x - -50;
        const dy = placed[0].y - 300;
        expect(placed).toEqual(add.map((a: Sk) => ({ ...a, x: a.x + dx, y: a.y + dy })));
        expect(placed[0].x).toBeGreaterThan(graphRight);
        expect(placed[0].y).toBe(graphTop);
    });
});

// An icon as Go sends it for a graph node (pkg/boarddrawer/icon.go): the table's elements in a 64×64 box at the origin, the
// stroke width and roughness stamped, no ids and no groups. A line's x, y is its first point and its points run from
// there, here up and to the left of it.
const BOT: IconElement[] = [
    {
        type: "line",
        x: 32,
        y: 19.2,
        width: 12.8,
        height: 12.8,
        points: [
            [0, 0],
            [0, -12.8],
            [-12.8, -12.8],
        ],
        strokeWidth: 2,
        roughness: 1,
    },
    {
        type: "rectangle",
        x: 6.4,
        y: 19.2,
        width: 51.2,
        height: 38.4,
        roundness: { type: 3 },
        strokeWidth: 2,
        roughness: 1,
    },
    { type: "ellipse", x: 22.4, y: 35.2, width: 6.4, height: 6.4, strokeWidth: 2, roughness: 1 },
];

// where a skeleton's drawn stroke lies: a line by its points (its x, y is only the first), a shape by its box
function extent(s: Sk): { minX: number; minY: number; maxX: number; maxY: number } {
    const pts: number[][] =
        s.type === "line"
            ? s.points
            : [
                  [0, 0],
                  [s.width, s.height],
              ];
    const xs = pts.map(([px]) => s.x + px);
    const ys = pts.map(([, py]) => s.y + py);
    return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

const iconGraph: BoardGraph = {
    direction: "TB",
    nodes: [
        { id: "api", label: "API" },
        {
            id: "db",
            label: "Orders database",
            icon: "database",
            iconElements: BOT,
            iconGroup: "db-1a2b",
            strokeColor: "#e03131",
            link: "f2",
        },
        { id: "bot", label: "Worker agent", icon: "bot", iconElements: BOT, iconGroup: "bot-9f3c" },
    ],
    edges: [
        { from: "api", to: "db", label: "reads" },
        { from: "db", to: "bot" },
    ],
};

describe("layoutAnswer with icon nodes", () => {
    const out = layoutAnswer(iconGraph, [], measure) as Sk[];
    const holderOf = (id: string) => out.find((s) => s.id === id);
    const membersOf = (group: string, holderId: string) =>
        out.filter((s) => s.id !== holderId && (s.groupIds as string[] | undefined)?.includes(group));

    it("draws an icon node as a transparent holder that keeps the node's id, link and icon name", () => {
        const holder = holderOf("db");
        expect(holder).toMatchObject({
            type: "rectangle",
            strokeColor: "transparent",
            backgroundColor: "transparent",
            customData: { icon: "database" },
            groupIds: ["db-1a2b"],
            link: "f2",
        });
        expect("label" in holder).toBe(false);
        expect(holderOf("bot")).toMatchObject({ customData: { icon: "bot" }, groupIds: ["bot-9f3c"] });
        expect("link" in holderOf("bot")).toBe(false);
    });

    it("sizes the holder to the icon and its label with 8 of padding, the label broken at ICON_LABEL_MAX_WIDTH", () => {
        // "Orders database" is 150 wide, one line: 150 + 16 wide, 64 + 8 + 25 + 16 high
        expect(holderOf("db")).toMatchObject({ width: 166, height: 113 });
        // "Worker agent" is 120 wide
        expect(holderOf("bot")).toMatchObject({ width: 136, height: 113 });
        const long = "the worker waits here until the scheduler admits it";
        const wide = layoutAnswer(
            { nodes: [{ id: "n", label: long, icon: "bot", iconElements: BOT, iconGroup: "n-1" }] },
            [],
            measure
        ) as Sk[];
        const label = wide.find((s) => s.type === "text");
        const lines = label.text.split("\n");
        expect(lines.length).toBeGreaterThan(1);
        for (const line of lines) {
            expect(measure(line).width).toBeLessThanOrEqual(ICON_LABEL_MAX_WIDTH);
        }
        const widest = Math.max(...lines.map((l) => measure(l).width));
        expect(wide.find((s) => s.id === "n")).toMatchObject({
            width: Math.max(64, widest) + 16,
            height: 64 + 8 + lines.length * LINE_HEIGHT + 16,
        });
    });

    it("keeps every icon element and the label inside the holder, the label below every element, all in one group", () => {
        for (const [id, group] of [
            ["db", "db-1a2b"],
            ["bot", "bot-9f3c"],
        ]) {
            const holder = holderOf(id);
            const members = membersOf(group, id);
            const strokes = members.filter((s) => s.type !== "text");
            const labels = members.filter((s) => s.type === "text");
            expect(strokes).toHaveLength(BOT.length);
            expect(labels).toHaveLength(1);
            expect(members).toHaveLength(BOT.length + 1);
            const label = labels[0];
            // where the label lands, not where its anchor is (textBox)
            const landedLabel = textBox("label", label);
            const lb = extent(landedLabel as unknown as Sk);
            const inside = (b: ReturnType<typeof extent>) =>
                b.minX >= holder.x &&
                b.maxX <= holder.x + holder.width &&
                b.minY >= holder.y &&
                b.maxY <= holder.y + holder.height;
            for (const stroke of strokes) {
                expect(inside(extent(stroke))).toBe(true);
                expect(extent(stroke).maxY).toBeLessThanOrEqual(lb.minY);
            }
            expect(inside(lb)).toBe(true);
        }
    });

    it("moves the elements as they are, the icon's top centre 8 below the holder's top centre, and centres the label", () => {
        const holder = holderOf("db");
        const [dx, dy] = [holder.x + holder.width / 2 - 32, holder.y + 8];
        const strokes = membersOf("db-1a2b", "db").filter((s) => s.type !== "text");
        // the table's own order, each element with its own keys and its x, y moved
        strokes.forEach((s, i) => {
            expect(s).toMatchObject({ ...BOT[i], x: BOT[i].x + dx, y: BOT[i].y + dy });
        });
        const label = membersOf("db-1a2b", "db").find((s) => s.type === "text");
        expect(label).toMatchObject({ text: "Orders database", textAlign: "center", strokeColor: "#e03131" });
        // a centered text's x is its middle (Excalidraw's newTextElement), so the label's x is the holder's centre
        expect(label.x).toBeCloseTo(holder.x + holder.width / 2, 6);
        const landedLabel = textBox("label", label) as unknown as Sk;
        expect(landedLabel.x + landedLabel.width / 2).toBeCloseTo(holder.x + holder.width / 2, 6);
        expect(label.y).toBe(holder.y + 8 + 64 + 8);
    });

    it("draws the holder before its elements and its label, so they draw over it", () => {
        const at = (id: string) => out.findIndex((s) => s.id === id);
        const first = out.findIndex((s) => (s.groupIds as string[] | undefined)?.includes("db-1a2b") && s.id !== "db");
        expect(at("db")).toBeLessThan(first);
    });

    it("leaves a label's color alone when the node has none, and a plain node in the same graph as it was", () => {
        const label = membersOf("bot-9f3c", "bot").find((s) => s.type === "text");
        expect("strokeColor" in label).toBe(false);
        expect(holderOf("api")).toEqual({
            type: "rectangle",
            id: "api",
            x: expect.any(Number),
            y: expect.any(Number),
            width: 70,
            height: 65,
            label: { text: "API" },
        });
    });

    it("binds each arrow to the holder, the node's id, and keeps text off text", () => {
        const arrows = out.filter((s) => s.type === "arrow");
        expect(arrows.map((a) => [a.start.id, a.end.id])).toEqual([
            ["api", "db"],
            ["db", "bot"],
        ]);
        expect(textOverlaps(landed(out))).toEqual([]);
    });

    it("sets the face it measured in on an icon node's label too, and none when given none", () => {
        const faced = layoutAnswer(iconGraph, [], measure, 6) as Sk[];
        const face = faced.filter((s) => s.groupIds?.includes("db-1a2b") && s.type === "text");
        expect(face.map((s) => s.fontFamily)).toEqual([6]);
        const label = out.find((s) => s.groupIds?.includes("db-1a2b") && s.type === "text");
        expect("fontFamily" in label).toBe(false);
    });

    it("keeps an icon node in its group, and the group around it", () => {
        const grouped: BoardGraph = {
            nodes: [
                { id: "a", label: "A", group: "g" },
                { id: "db", label: "Orders", group: "g", icon: "database", iconElements: BOT, iconGroup: "db-1" },
            ],
            edges: [{ from: "a", to: "db" }],
            groups: [{ id: "g", label: "storage" }],
        };
        const laid = layoutAnswer(grouped, [], measure) as Sk[];
        const g = laid.find((s) => s.id === "g");
        const holder = laid.find((s) => s.id === "db");
        expect(g.x).toBeLessThanOrEqual(holder.x);
        expect(g.x + g.width).toBeGreaterThanOrEqual(holder.x + holder.width);
        expect(g.y + g.height).toBeGreaterThanOrEqual(holder.y + holder.height);
        expect(textOverlaps(landed(laid))).toEqual([]);
    });
});

describe("textOverlaps", () => {
    const t = (id: string, x: number, y: number) => box(id, "text", x, y, 40, 20);

    it.each([
        ["two intersecting texts", [t("a", 0, 0), t("b", 30, 10)], [["a", "b"]]],
        ["two clear texts", [t("a", 0, 0), t("b", 40, 0)], []],
        ["a text across a rectangle's outline", [box("r", "rectangle", 0, 0, 100, 50), t("a", 80, 10)], [["a", "r"]]],
        ["a text across a diamond's outline", [box("d", "diamond", 0, 0, 100, 50), t("a", -10, 10)], [["a", "d"]]],
        ["a text wholly inside a box", [box("r", "ellipse", 0, 0, 100, 50), t("a", 30, 15)], []],
        ["a text wholly outside a box", [box("r", "rectangle", 0, 0, 100, 50), t("a", 100, 10)], []],
        ["a text across a frame", [box("f", "frame", 0, 0, 100, 50), t("a", 80, 10)], []],
        ["a deleted text", [t("a", 0, 0), { ...t("b", 10, 0), isDeleted: true } as ExcalidrawElement], []],
    ] as [string, ExcalidrawElement[], [string, string][]][])("%s", (_, elements, want) => {
        expect(textOverlaps(elements)).toEqual(want);
    });
});

describe("parseBoardGraph", () => {
    it("reads none as null", () => {
        expect(parseBoardGraph(undefined)).toBeNull();
        expect(parseBoardGraph("")).toBeNull();
    });

    it("drops a style key of the wrong type, which Go does not check", () => {
        const g = parseBoardGraph(
            JSON.stringify({
                nodes: [{ id: "a", label: "A", strokeColor: 3, backgroundColor: "#a5d8ff", link: 7 }],
                edges: [{ from: "a", to: "a2", dashed: "yes", strokeColor: "#e03131" }],
            })
        );
        expect(g.nodes[0]).toMatchObject({ id: "a", backgroundColor: "#a5d8ff" });
        expect(g.nodes[0].strokeColor).toBeUndefined();
        expect(g.nodes[0].link).toBeUndefined();
        expect(g.edges[0]).toMatchObject({ dashed: false, strokeColor: "#e03131" });
    });

    const iconNode = (extra: Record<string, unknown>) =>
        parseBoardGraph(
            JSON.stringify({
                nodes: [
                    { id: "a", label: "A", link: "f2", icon: "bot", iconElements: BOT, iconGroup: "a-1f", ...extra },
                ],
            })
        ).nodes[0];

    it("keeps an icon node's icon, iconElements and iconGroup, and its other keys", () => {
        expect(iconNode({ strokeColor: "#e03131" })).toEqual({
            id: "a",
            label: "A",
            link: "f2",
            strokeColor: "#e03131",
            icon: "bot",
            iconElements: BOT,
            iconGroup: "a-1f",
        });
    });

    it("adds no icon key to a plain node", () => {
        const node = parseBoardGraph(JSON.stringify({ nodes: [{ id: "a", label: "A" }] })).nodes[0];
        expect("icon" in node || "iconElements" in node || "iconGroup" in node).toBe(false);
    });

    it.each([
        ["an iconElements that is not an array", { iconElements: "bot" }],
        ["an iconElements that is an object", { iconElements: { type: "line" } }],
        ["an iconElements null", { iconElements: null }],
        ["an empty iconElements", { iconElements: [] }],
        ["an iconElements holding a non-object", { iconElements: [BOT[0], 3] }],
        ["an iconElements holding an element with no position", { iconElements: [{ type: "line", x: 1 }] }],
        ["an iconGroup that is not a string", { iconGroup: 7 }],
        ["an empty iconGroup", { iconGroup: "" }],
        ["an icon that is not a string", { icon: 3 }],
    ])("drops all three icon keys for %s, and keeps the node", (_, extra) => {
        const node = iconNode(extra);
        expect(node).toEqual({ id: "a", label: "A", link: "f2" });
    });

    it("drops all three when iconElements is absent, as a node that kept only its name would be drawn as a plain one", () => {
        const node = parseBoardGraph(
            JSON.stringify({ nodes: [{ id: "a", label: "A", icon: "bot", iconGroup: "a-1f" }] })
        ).nodes[0];
        expect(node).toEqual({ id: "a", label: "A" });
    });
});
