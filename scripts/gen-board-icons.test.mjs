import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
    BOX,
    buildTable,
    elementBounds,
    flattenPath,
    libraryItemToElements,
    lucideNodeToElements,
    normalizeElements,
    parsePath,
    readLucideNode,
    serializeTable,
} from "./gen-board-icons.mjs";

const TABLE_FILE = fileURLToPath(new URL("../pkg/boarddrawer/icons.json", import.meta.url));

function near(actual, expected) {
    expect(actual).toHaveLength(expected.length);
    actual.forEach((p, i) => {
        expect(p[0]).toBeCloseTo(expected[i][0], 6);
        expect(p[1]).toBeCloseTo(expected[i][1], 6);
    });
}

describe("parsePath", () => {
    it("reads relative and absolute commands with their numbers", () => {
        expect(parsePath("M1 2 l3 4 H5 z")).toEqual([
            { cmd: "M", args: [1, 2] },
            { cmd: "l", args: [3, 4] },
            { cmd: "H", args: [5] },
            { cmd: "z", args: [] },
        ]);
    });

    it("reads numbers that touch, with signs, leading dots and exponents", () => {
        expect(parsePath("M.5.5 1-2 1e1,-.5").map((c) => c.args)).toEqual([
            [0.5, 0.5],
            [1, -2],
            [10, -0.5],
        ]);
    });

    it("makes the pairs after an M into lines, and keeps their case", () => {
        expect(parsePath("M0 0 10 0 10 10").map((c) => c.cmd)).toEqual(["M", "L", "L"]);
        expect(parsePath("m0 0 10 0 10 10").map((c) => c.cmd)).toEqual(["m", "l", "l"]);
    });

    it("reads an arc's flags as one character each", () => {
        expect(parsePath("a1 1 0 011 1")).toEqual([{ cmd: "a", args: [1, 1, 0, 0, 1, 1, 1] }]);
        expect(parsePath("A2 3 90 1 0 4 5 2 3 90 0 1 6 7").map((c) => c.args)).toEqual([
            [2, 3, 90, 1, 0, 4, 5],
            [2, 3, 90, 0, 1, 6, 7],
        ]);
    });

    it("throws on an unknown command or a missing number", () => {
        expect(() => parsePath("M0 0 X1 1")).toThrow(/unknown path command/);
        expect(() => parsePath("M0")).toThrow(/bad number/);
        expect(() => parsePath("A1 1 0 2 0 1 1")).toThrow(/bad arc flag/);
    });
});

describe("flattenPath", () => {
    it("gives a cubic 8 segments", () => {
        const [sub] = flattenPath("M0 0 C1 1 2 1 3 0");
        expect(sub.points).toHaveLength(9);
        expect(sub.points[0]).toEqual([0, 0]);
        near([sub.points[8]], [[3, 0]]);
        expect(sub.closed).toBe(false);
    });

    it("gives a quadratic 8 segments", () => {
        const [sub] = flattenPath("M0 0 Q5 10 10 0");
        expect(sub.points).toHaveLength(9);
        near([sub.points[4]], [[5, 5]]);
    });

    it("gives an arc one segment per 15 degrees, at least two", () => {
        // 180 degrees: 12 segments; 90: 6; a 5 degree arc: the minimum of 2
        expect(flattenPath("M0 0 A5 5 0 0 1 10 0")[0].points).toHaveLength(13);
        expect(flattenPath("M0 0 A10 10 0 0 1 10 10")[0].points).toHaveLength(7);
        expect(flattenPath("M0 0 A100 100 0 0 1 8.7 0")[0].points).toHaveLength(3);
        // a radius too small for the chord is scaled up to the half circle
        expect(flattenPath("M0 0 A1 1 0 0 1 10 0")[0].points).toHaveLength(13);
    });

    it("draws an arc round the right centre, on the side the sweep flag says", () => {
        near([flattenPath("M0 0 A5 5 0 0 1 10 0")[0].points[6]], [[5, -5]]);
        near([flattenPath("M0 0 A5 5 0 0 0 10 0")[0].points[6]], [[5, 5]]);
        // the large-arc flag picks the long way round: 270 degrees is 18 segments
        expect(flattenPath("M5 0 A5 5 0 1 1 0 5")[0].points).toHaveLength(19);
        // a zero radius is a straight line to the end
        near(flattenPath("M0 0 A0 5 0 0 1 10 0")[0].points, [
            [0, 0],
            [10, 0],
        ]);
    });

    it("counts an A and a C command in one path", () => {
        const subs = flattenPath("M0 0 A5 5 0 0 1 10 0 C11 -5 12 -5 13 0");
        expect(subs).toHaveLength(1);
        // 1 start + 12 arc segments + 8 curve segments
        expect(subs[0].points).toHaveLength(21);
        near([subs[0].points[12], subs[0].points[20]], [
            [10, 0],
            [13, 0],
        ]);
    });

    it("reads a relative path the same as its absolute twin", () => {
        const rel = flattenPath("m1 1 l2 0 a5 5 0 0 1 10 0 c1 1 2 1 3 0 v4 h-2 q1 2 -4 2 t-3 -1");
        const abs = flattenPath("M1 1 L3 1 A5 5 0 0 1 13 1 C14 2 15 2 16 1 V5 H14 Q15 7 10 7 T7 6");
        expect(rel).toHaveLength(1);
        near(rel[0].points, abs[0].points);
    });

    it("reflects the previous control point for S and T", () => {
        near(flattenPath("M0 0 C0 5 5 5 5 0 S10 -5 10 0")[0].points, flattenPath("M0 0 C0 5 5 5 5 0 C5 -5 10 -5 10 0")[0].points);
        near(flattenPath("M0 0 Q5 10 10 0 T20 0")[0].points, flattenPath("M0 0 Q5 10 10 0 Q15 -10 20 0")[0].points);
        // with no curve before it, S and T start from the current point
        near(flattenPath("M0 0 L5 5 S10 10 10 0")[0].points, flattenPath("M0 0 L5 5 C5 5 10 10 10 0")[0].points);
    });

    it("closes the line on Z: its last point equals its first", () => {
        const [sub] = flattenPath("M0 0 L10 0 L10 10 Z");
        expect(sub.closed).toBe(true);
        expect(sub.points).toEqual([
            [0, 0],
            [10, 0],
            [10, 10],
            [0, 0],
        ]);
    });

    it("closes a subpath that ends where it began, with or without Z", () => {
        expect(flattenPath("M0 0 L10 0 L10 10 L0 0")[0].closed).toBe(true);
        expect(flattenPath("M0 0 L10 0 L10 10 L0 0 Z")[0].points).toHaveLength(4);
        expect(flattenPath("M0 0 L10 0 L10 10")[0].closed).toBe(false);
        // a circle written as two arcs ends at its start, to the last bit
        const [circle] = flattenPath("M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20");
        expect(circle.closed).toBe(true);
        expect(circle.points[circle.points.length - 1]).toEqual(circle.points[0]);
    });

    it("makes one line per subpath, and continues a drawing after Z from its start", () => {
        const subs = flattenPath("M0 0 L5 0 L5 5 Z M10 10 L20 10 M30 30");
        expect(subs.map((s) => s.points.length)).toEqual([4, 2]);
        const after = flattenPath("M2 2 L6 2 L6 6 Z L9 9");
        expect(after).toHaveLength(2);
        near(after[1].points, [
            [2, 2],
            [9, 9],
        ]);
    });

    it("throws on a path that does not start with M", () => {
        expect(() => flattenPath("L1 1")).toThrow(/start with M/);
    });
});

describe("lucideNodeToElements", () => {
    it("turns a circle into an ellipse", () => {
        expect(lucideNodeToElements([["circle", { cx: "12", cy: "10", r: "4", key: "a" }]])).toEqual([
            { type: "ellipse", x: 8, y: 6, width: 8, height: 8 },
        ]);
    });

    it("turns an ellipse into an ellipse", () => {
        expect(lucideNodeToElements([["ellipse", { cx: "12", cy: "5", rx: "9", ry: "3" }]])).toEqual([
            { type: "ellipse", x: 3, y: 2, width: 18, height: 6 },
        ]);
    });

    it("turns a rect into a rectangle, rounded when it has rx", () => {
        expect(lucideNodeToElements([["rect", { width: "18", height: "18", x: "3", y: "3", rx: "2" }]])).toEqual([
            { type: "rectangle", x: 3, y: 3, width: 18, height: 18, roundness: { type: 3 } },
        ]);
        expect(lucideNodeToElements([["rect", { width: "4", height: "6", x: "1", y: "2" }]])).toEqual([
            { type: "rectangle", x: 1, y: 2, width: 4, height: 6 },
        ]);
    });

    it("turns a path into one line per subpath, with points relative to x, y", () => {
        const els = lucideNodeToElements([["path", { d: "M2 4 L6 4 L6 10 M10 10 L12 12" }]]);
        expect(els).toEqual([
            {
                type: "line",
                x: 2,
                y: 4,
                width: 4,
                height: 6,
                points: [
                    [0, 0],
                    [4, 0],
                    [4, 6],
                ],
            },
            {
                type: "line",
                x: 10,
                y: 10,
                width: 2,
                height: 2,
                points: [
                    [0, 0],
                    [2, 2],
                ],
            },
        ]);
    });

    it("turns line, polyline and polygon into lines, a polygon closed", () => {
        const [line] = lucideNodeToElements([["line", { x1: "1", y1: "2", x2: "5", y2: "2" }]]);
        expect(line).toMatchObject({ type: "line", x: 1, y: 2, width: 4, height: 0 });
        const [poly] = lucideNodeToElements([["polyline", { points: "2 2 6 6 10 2" }]]);
        expect(poly.points).toHaveLength(3);
        const [gon] = lucideNodeToElements([["polygon", { points: "2 2 6 6 10 2" }]]);
        expect(gon.points).toHaveLength(4);
        expect(gon.points[3]).toEqual(gon.points[0]);
    });

    it("throws on a tag it does not know", () => {
        expect(() => lucideNodeToElements([["text", { x: "1" }]])).toThrow(/unsupported Lucide tag "text"/);
        expect(() => lucideNodeToElements([["circle", { cx: "1", cy: "1", r: "1" }], ["g", {}]])).toThrow(/"g"/);
    });

    it("reads a real icon, following an alias file", () => {
        expect(readLucideNode("filter")).toEqual(readLucideNode("funnel"));
        const els = lucideNodeToElements(readLucideNode("bot"));
        expect(els.map((e) => e.type)).toEqual(["line", "rectangle", "line", "line", "line", "line"]);
    });
});

describe("libraryItemToElements", () => {
    const base = { strokeColor: "#1e1e1e", backgroundColor: "transparent", opacity: 100, angle: 0, roundness: null };
    const item = {
        name: "Thing",
        elements: [
            // the invisible circle the IT icons frame themselves with
            { ...base, type: "ellipse", x: 0, y: 0, width: 100, height: 100, opacity: 0 },
            { ...base, type: "rectangle", x: 10, y: 20, width: 30, height: 40, roundness: { type: 3 } },
            {
                ...base,
                type: "line",
                x: 5,
                y: 5,
                width: 10,
                height: 10,
                points: [
                    [0, 0],
                    [10, 0],
                    [10, 10],
                ],
                strokeColor: "#495057",
                backgroundColor: "#ced4da",
                fillStyle: "solid",
            },
            { ...base, type: "text", x: 0, y: 0, width: 40, height: 20, text: "Words" },
            { ...base, type: "line", x: 0, y: 0, width: 1, height: 1, points: [[0, 0], [1, 1]], isDeleted: true },
        ],
    };

    it("drops text, deleted and invisible elements", () => {
        expect(libraryItemToElements(item).map((e) => e.type)).toEqual(["rectangle", "line"]);
    });

    it("keeps a non-transparent fill, a roundness and an angle only when the source sets them", () => {
        const [rect, line] = libraryItemToElements(item);
        expect(rect).toEqual({ type: "rectangle", x: 10, y: 20, width: 30, height: 40, roundness: { type: 3 } });
        expect(line.backgroundColor).toBe("#ced4da");
        expect(line.fillStyle).toBe("solid");
        expect(line).not.toHaveProperty("angle");
        expect(line).not.toHaveProperty("roundness");
        expect(line).not.toHaveProperty("strokeColor");
        const [turned] = libraryItemToElements({ name: "T", elements: [{ ...base, type: "rectangle", x: 0, y: 0, width: 4, height: 2, angle: 1.5 }] });
        expect(turned.angle).toBe(1.5);
    });

    it("puts a line's points relative to its first point", () => {
        const [line] = libraryItemToElements({
            name: "L",
            elements: [{ ...base, type: "line", x: 10, y: 10, width: 5, height: 5, points: [[1, 1], [6, 1], [6, 6]] }],
        });
        expect(line).toMatchObject({ x: 11, y: 11, width: 5, height: 5 });
        expect(line.points).toEqual([
            [0, 0],
            [5, 0],
            [5, 5],
        ]);
    });

    it("treats a zero-alpha colour as transparent", () => {
        const els = [{ ...base, type: "rectangle", x: 0, y: 0, width: 4, height: 4, backgroundColor: "#0000" }];
        expect(libraryItemToElements({ name: "Z", elements: els })[0]).not.toHaveProperty("backgroundColor");
        // neither stroke nor fill: nothing to see
        const ghost = { ...base, type: "rectangle", x: 0, y: 0, width: 4, height: 4, strokeColor: "transparent" };
        expect(() => libraryItemToElements({ name: "G", elements: [ghost] })).toThrow(/no element/);
    });

    it("throws when an item is left empty once its text is dropped", () => {
        const onlyText = { name: "Words", elements: [{ ...base, type: "text", x: 0, y: 0, width: 4, height: 4, text: "x" }] };
        expect(() => libraryItemToElements(onlyText)).toThrow(/"Words" has no element/);
        expect(() => libraryItemToElements({ name: "Nothing", elements: [] })).toThrow(/no element/);
    });

    it("throws on an element type the table cannot hold", () => {
        const arrow = { name: "A", elements: [{ ...base, type: "arrow", x: 0, y: 0, width: 4, height: 4 }] };
        expect(() => libraryItemToElements(arrow)).toThrow(/unsupported element type "arrow"/);
    });
});

describe("normalizeElements", () => {
    it("scales the longer side to 64, keeps the aspect ratio and centres the shorter", () => {
        expect(normalizeElements([{ type: "rectangle", x: 10, y: 10, width: 20, height: 10 }])).toEqual([
            { type: "rectangle", x: 0, y: 16, width: 64, height: 32 },
        ]);
        const [line] = normalizeElements([
            {
                type: "line",
                x: 100,
                y: 50,
                width: 10,
                height: 20,
                points: [
                    [0, 0],
                    [10, 20],
                ],
            },
        ]);
        expect(line).toEqual({
            type: "line",
            x: 16,
            y: 0,
            width: 32,
            height: 64,
            points: [
                [0, 0],
                [32, 64],
            ],
        });
    });

    it("fits all elements of an icon together", () => {
        // together they cover 40 x 10: scaled by 1.6, centred on y
        const els = normalizeElements([
            { type: "rectangle", x: 0, y: 0, width: 10, height: 10 },
            { type: "ellipse", x: 20, y: 0, width: 20, height: 10 },
        ]);
        expect(els[0]).toEqual({ type: "rectangle", x: 0, y: 24, width: 16, height: 16 });
        expect(els[1]).toEqual({ type: "ellipse", x: 32, y: 24, width: 32, height: 16 });
    });

    it("rounds to 2 decimals, an edge at a time, and keeps an element's fill and roundness", () => {
        // 3 x 7 scaled by 64 / 7: x = 18.2857 -> 18.29, the right edge 45.7143 -> 45.71, so the width is 27.42
        const [el] = normalizeElements([
            { type: "rectangle", x: 0, y: 0, width: 3, height: 7, roundness: { type: 3 }, backgroundColor: "#ced4da", fillStyle: "solid" },
        ]);
        expect(el).toEqual({
            type: "rectangle",
            x: 18.29,
            y: 0,
            width: 27.42,
            height: 64,
            roundness: { type: 3 },
            backgroundColor: "#ced4da",
            fillStyle: "solid",
        });
    });

    it("keeps an angle, to 4 decimals", () => {
        const [turned] = normalizeElements([{ type: "rectangle", x: 0, y: 0, width: 20, height: 10, angle: Math.PI / 2 }]);
        expect(turned.angle).toBe(1.5708);
    });

    it("fits a rotated element by the box it covers", () => {
        // 20 wide, 10 tall, turned a quarter: it covers 10 wide, 20 tall, so it is scaled by 64 / 20
        const [turned] = normalizeElements([{ type: "rectangle", x: 0, y: 0, width: 20, height: 10, angle: Math.PI / 2 }]);
        const b = elementBounds(turned);
        expect(b.minY).toBeCloseTo(0, 1);
        expect(b.maxY).toBeCloseTo(64, 1);
        expect(b.minX).toBeCloseTo(16, 1);
        expect(b.maxX).toBeCloseTo(48, 1);
    });

    it("never writes -0 and throws on an icon with no extent", () => {
        const [el] = normalizeElements([{ type: "rectangle", x: -0.001, y: 0, width: 10, height: 10 }]);
        expect(Object.is(el.x, -0)).toBe(false);
        expect(() => normalizeElements([{ type: "rectangle", x: 1, y: 1, width: 0, height: 0 }])).toThrow(/no extent/);
    });
});

describe("elementBounds", () => {
    it("covers a diamond by its four corners and a turned ellipse by its extent", () => {
        expect(elementBounds({ type: "diamond", x: 0, y: 0, width: 10, height: 20 })).toEqual({ minX: 0, minY: 0, maxX: 10, maxY: 20 });
        const b = elementBounds({ type: "ellipse", x: 0, y: 0, width: 20, height: 10, angle: Math.PI / 2 });
        expect(b.maxX - b.minX).toBeCloseTo(10, 9);
        expect(b.maxY - b.minY).toBeCloseTo(20, 9);
    });
});

// The spec's catalog (docs/superpowers/specs/2026-12-09-board-icons-design.md, "The catalog"), written out here so a
// slip in the generator's maps cannot also pass the test.
const SPEC_IT_ICONS =
    "document image folder email video microphone camera model network internet user home pie-chart bar-chart firewall cloud database drive server host device settings key timer".split(
        " "
    );
const SPEC_NETWORK_TOPOLOGY = "computer vpn switch hub router client".split(" ");
const SPEC_LUCIDE = (
    "queue api browser terminal file file-code file-text json git-branch git-merge git-commit pull-request globe cpu " +
    "memory plug layers package container workflow clock calendar code table search laptop monitor building users " +
    "activity line-chart gauge cache refresh rocket zap book checklist link inbox send bell phone filter " +
    "bot brain neural-net prompt chat sparkles magic tool hammer notebook scroll lightbulb " +
    "shield shield-check shield-alert bug lock unlock check check-circle x-circle test-tube flask patch target crosshair " +
    "scan eye fingerprint warning badge clipboard-check"
).split(" ");

describe("the table", () => {
    const table = buildTable();

    it("has exactly the spec's 106 names, each with the spec's source", () => {
        expect(SPEC_IT_ICONS).toHaveLength(24);
        expect(SPEC_NETWORK_TOPOLOGY).toHaveLength(6);
        expect(SPEC_LUCIDE).toHaveLength(76);
        const expected = {};
        for (const n of SPEC_IT_ICONS) expected[n] = "it-icons";
        for (const n of SPEC_NETWORK_TOPOLOGY) expected[n] = "network-topology";
        for (const n of SPEC_LUCIDE) expected[n] = "lucide";
        expect(Object.keys(expected)).toHaveLength(106);
        const actual = Object.fromEntries(Object.entries(table).map(([n, ic]) => [n, ic.source]));
        expect(actual).toEqual(expected);
        // the two names both libraries have come from the IT icons
        expect(table.server.source).toBe("it-icons");
        expect(table.firewall.source).toBe("it-icons");
    });

    it("names each icon in lowercase and hyphens", () => {
        for (const name of Object.keys(table)) {
            expect(name).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
        }
    });

    it("keeps every element of every icon inside 0..64 on both axes", () => {
        for (const [name, icon] of Object.entries(table)) {
            expect(icon.elements.length, name).toBeGreaterThan(0);
            for (const el of icon.elements) {
                const b = elementBounds(el);
                for (const v of [b.minX, b.minY]) {
                    expect(v, `${name} ${el.type}`).toBeGreaterThanOrEqual(-1e-6);
                }
                for (const v of [b.maxX, b.maxY]) {
                    expect(v, `${name} ${el.type}`).toBeLessThanOrEqual(BOX + 1e-6);
                }
            }
        }
    });

    it("makes each icon's bounds touch 0 and 64 on its longer axis", () => {
        for (const [name, icon] of Object.entries(table)) {
            const bs = icon.elements.map(elementBounds);
            const minX = Math.min(...bs.map((b) => b.minX));
            const maxX = Math.max(...bs.map((b) => b.maxX));
            const minY = Math.min(...bs.map((b) => b.minY));
            const maxY = Math.max(...bs.map((b) => b.maxY));
            const [lo, hi] = maxX - minX >= maxY - minY ? [minX, maxX] : [minY, maxY];
            expect(lo, name).toBeCloseTo(0, 1);
            expect(hi, name).toBeCloseTo(BOX, 1);
        }
    });

    it("writes only geometry: no stroke, width, roughness, ids, groups or opacity", () => {
        const allowed = new Set(["type", "x", "y", "width", "height", "points", "angle", "roundness", "backgroundColor", "fillStyle"]);
        for (const [name, icon] of Object.entries(table)) {
            expect(Object.keys(icon).sort(), name).toEqual(["elements", "source"]);
            for (const el of icon.elements) {
                for (const key of Object.keys(el)) {
                    expect(allowed.has(key), `${name}: unexpected key ${key}`).toBe(true);
                }
                expect(["rectangle", "ellipse", "diamond", "line"]).toContain(el.type);
                expect(Object.hasOwn(el, "points"), `${name}: points on a ${el.type}`).toBe(el.type === "line");
                if (el.roundness !== undefined) {
                    expect(el.roundness).toEqual({ type: expect.any(Number) });
                }
                expect(Object.hasOwn(el, "fillStyle")).toBe(Object.hasOwn(el, "backgroundColor"));
                if (el.type === "line") {
                    expect(el.points[0], name).toEqual([0, 0]);
                }
            }
        }
    });

    it("rounds every coordinate to 2 decimals", () => {
        const two = (v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-7 && !Object.is(v, -0);
        for (const [name, icon] of Object.entries(table)) {
            for (const el of icon.elements) {
                for (const v of [el.x, el.y, el.width, el.height, ...(el.points ?? []).flat()]) {
                    expect(two(v), `${name}: ${v}`).toBe(true);
                }
            }
        }
    });

    it("drops the IT icons' invisible frame circles and their text", () => {
        // each IT icon item starts with an invisible circle: none of them may come out as a ring
        expect(table.document.elements.map((e) => e.type)).toEqual(["line"]);
        expect(table.cloud.elements).toHaveLength(1);
    });

    it("keeps the network topology icons' fills", () => {
        const fills = table.router.elements.map((e) => e.backgroundColor).filter(Boolean);
        expect(fills.length).toBeGreaterThan(0);
        expect(table.bot.elements.some((e) => e.backgroundColor)).toBe(false);
    });

    it("equals the committed pkg/boarddrawer/icons.json (drift check)", () => {
        const text = readFileSync(TABLE_FILE, "utf8").replace(/\r\n/g, "\n");
        expect(JSON.parse(text)).toEqual(table);
        // the committed text is what the generator writes, so a hand edit or a stale file shows up here
        expect(text).toBe(serializeTable(table));
        const names = Object.keys(JSON.parse(text));
        expect(names).toEqual([...names].sort());
    });
});
