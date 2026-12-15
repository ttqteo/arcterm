import type { ExcalidrawElementSkeleton } from "@excalidraw/excalidraw/data/transform";
import { describe, expect, it } from "vitest";
import { layoutGrids, type MeasureAt } from "./boardgrid";

type Sk = Record<string, any>;

// a fixed stand-in for the clean face: every character the same width, a line 1.25 of the size tall
const measure: MeasureAt = (text, size) => {
    const lines = text.split("\n");
    return { width: Math.max(...lines.map((l) => l.length)) * size * 0.55, height: lines.length * size * 1.25 };
};
const newGroup = (id: string) => `grp-${id}`;

function lay(add: Sk[]): Sk[] {
    return layoutGrids(add as unknown as ExcalidrawElementSkeleton[], measure, newGroup) as unknown as Sk[];
}

function lanesEntry(count: number, extra: Sk = {}): Sk {
    return {
        type: "lanes",
        id: "s",
        x: 100,
        y: 50,
        lanes: Array.from({ length: count }, (_, i) => ({
            title: `Lane ${i + 1}`,
            cards: [
                {
                    id: `c${i + 1}a`,
                    title: `Card ${i + 1}a`,
                    status: "Xong",
                    detail: "42%",
                    kind: "done",
                    fill: "#8ce99a",
                },
                { id: `c${i + 1}b`, title: `Card ${i + 1}b` },
            ],
        })),
        ...extra,
    };
}

const role = (sks: Sk[], r: string) => sks.filter((s) => s.customData?.role === r);
const lane = (sks: Sk[], l: number) => role(sks, "lane").find((s) => s.customData.lane === l)!;
const card = (sks: Sk[], l: number, c: number) =>
    role(sks, "card").find((s) => s.customData.lane === l && s.customData.card === c)!;
const cardText = (sks: Sk[], r: string, l: number, c: number) =>
    role(sks, r).find((s) => s.customData.lane === l && s.customData.card === c);
const right = (s: Sk) => s.x + s.width;
const bottom = (s: Sk) => s.y + s.height;
const inside = (inner: Sk, outer: Sk) =>
    inner.x >= outer.x && right(inner) <= outer.x + outer.width && inner.y >= outer.y && bottom(inner) <= bottom(outer);
const textBox = (s: Sk): Sk => ({ x: s.x, y: s.y, ...measure(s.text, s.fontSize) });

describe("lane boards", () => {
    it("put 5 lanes in 3 columns, 4 lanes in one row, and honour columns", () => {
        const five = lay([lanesEntry(5)]);
        expect(role(five, "lanes")[0].customData.columns).toBe(3);
        expect(new Set([1, 2, 3, 4, 5].map((l) => lane(five, l).x)).size).toBe(3);
        expect(lane(five, 4).y).toBeGreaterThan(bottom(lane(five, 1)) - 1);
        expect(lane(five, 4).x).toBe(lane(five, 1).x);

        const four = lay([lanesEntry(4)]);
        expect(role(four, "lanes")[0].customData.columns).toBe(4);
        expect(new Set([1, 2, 3, 4].map((l) => lane(four, l).y)).size).toBe(1);

        const two = lay([lanesEntry(5, { columns: 2 })]);
        expect(role(two, "lanes")[0].customData.columns).toBe(2);
        expect(new Set([1, 2, 3, 4, 5].map((l) => lane(two, l).x)).size).toBe(2);
        expect(lane(two, 3).y).toBeGreaterThan(lane(two, 1).y);
    });

    it("start at the entry's x, y and keep the entry's id on a holder that spans the whole board", () => {
        const sks = lay([lanesEntry(5)]);
        const [holder] = role(sks, "lanes");
        expect(holder.id).toBe("s");
        expect(holder.x).toBe(100);
        expect(holder.y).toBe(50);
        for (const l of role(sks, "lane")) {
            expect(inside(l, holder)).toBe(true);
        }
        expect(holder.width).toBe(Math.max(...role(sks, "lane").map(right)) - 100);
        expect(holder.height).toBe(Math.max(...role(sks, "lane").map(bottom)) - 50);
    });

    it("keep cards of a lane 24 apart, 64 when an arrow joins them, 144 when it is labelled", () => {
        const gap = (sks: Sk[]) => card(sks, 1, 2).y - bottom(card(sks, 1, 1));
        expect(gap(lay([lanesEntry(2)]))).toBeCloseTo(24);
        expect(gap(lay([lanesEntry(2, { arrows: [{ from: "c1a", to: "c1b" }] })]))).toBeCloseTo(64);
        expect(gap(lay([lanesEntry(2, { arrows: [{ from: "c1a", to: "c1b", label: "feeds" }] })]))).toBeCloseTo(144);
        // the other lane keeps its gap
        const sks = lay([lanesEntry(2, { arrows: [{ from: "c1a", to: "c1b", label: "feeds" }] })]);
        expect(card(sks, 2, 2).y - bottom(card(sks, 2, 1))).toBeCloseTo(24);
    });

    it("keep adjacent columns 24 apart, 64 or 144 when an arrow crosses", () => {
        const colGap = (sks: Sk[]) => lane(sks, 2).x - right(lane(sks, 1));
        expect(colGap(lay([lanesEntry(3)]))).toBeCloseTo(24);
        expect(colGap(lay([lanesEntry(3, { arrows: [{ from: "c1a", to: "c2a" }] })]))).toBeCloseTo(64);
        expect(colGap(lay([lanesEntry(3, { arrows: [{ from: "c2b", to: "c1a", label: "feeds" }] })]))).toBeCloseTo(144);
        // the other pair of columns keeps its gap
        const sks = lay([lanesEntry(3, { arrows: [{ from: "c1a", to: "c2a", label: "feeds" }] })]);
        expect(lane(sks, 3).x - right(lane(sks, 2))).toBeCloseTo(24);
    });

    it("keep adjacent rows 24 apart, 64 or 144 when an arrow crosses", () => {
        const rowGap = (sks: Sk[]) => lane(sks, 4).y - bottom(lane(sks, 1));
        expect(rowGap(lay([lanesEntry(5)]))).toBeCloseTo(24);
        expect(rowGap(lay([lanesEntry(5, { arrows: [{ from: "c1a", to: "c4a" }] })]))).toBeCloseTo(64);
        expect(rowGap(lay([lanesEntry(5, { arrows: [{ from: "c1a", to: "c4b", label: "to" }] })]))).toBeCloseTo(144);
        // an arrow between lanes that are not neighbours keeps the gaps
        const far = lay([lanesEntry(3, { arrows: [{ from: "c1a", to: "c3a", label: "skips" }] })]);
        expect(lane(far, 2).x - right(lane(far, 1))).toBeCloseTo(24);
        expect(lane(far, 3).x - right(lane(far, 2))).toBeCloseTo(24);
    });

    it("hold every card text inside its card and every card inside its lane", () => {
        const sks = lay([lanesEntry(5)]);
        for (let l = 1; l <= 5; l++) {
            for (let c = 1; c <= 2; c++) {
                expect(inside(card(sks, l, c), lane(sks, l))).toBe(true);
                for (const r of ["card-title", "card-status", "card-detail"]) {
                    const t = cardText(sks, r, l, c);
                    if (t) {
                        expect(inside(textBox(t), card(sks, l, c))).toBe(true);
                    }
                }
            }
            const title = role(sks, "lane-title").find((t) => t.customData.lane === l)!;
            expect(inside(textBox(title), lane(sks, l))).toBe(true);
            expect(title.fontSize).toBe(20);
        }
    });

    it("stack a card's texts with 12 padding and 6 between lines, the lane's title 16 over its first card", () => {
        const sks = lay([lanesEntry(1)]);
        const c = card(sks, 1, 1);
        const [title, status, detail] = ["card-title", "card-status", "card-detail"].map(
            (r) => cardText(sks, r, 1, 1)!
        );
        expect([title.fontSize, status.fontSize, detail.fontSize]).toEqual([16, 20, 14]);
        expect(title.x).toBe(c.x + 12);
        expect(title.y).toBe(c.y + 12);
        expect(status.y).toBeCloseTo(title.y + textBox(title).height + 6);
        expect(detail.y).toBeCloseTo(status.y + textBox(status).height + 6);
        expect(bottom(c)).toBeGreaterThanOrEqual(detail.y + textBox(detail).height + 12);
        expect(detail.strokeColor).toBe("#868e96");
        expect(title.strokeColor).toBe("#1e1e1e");
        const laneTitle = role(sks, "lane-title")[0];
        expect(laneTitle.x).toBe(lane(sks, 1).x + 16);
        expect(laneTitle.y).toBe(lane(sks, 1).y + 16);
        expect(c.y).toBeCloseTo(laneTitle.y + textBox(laneTitle).height + 16);
        // a card with a title only holds one text
        expect(cardText(sks, "card-status", 1, 2)).toBeUndefined();
        expect(cardText(sks, "card-detail", 1, 2)).toBeUndefined();
        expect(cardText(sks, "card-title", 1, 2)).toBeDefined();
    });

    it("share a height across a row and a width down a column, and keep cards 200 to 320 wide", () => {
        const long = "A very long card title that has to break into several lines because it is wider than a card";
        const entry = lanesEntry(5);
        entry.lanes[0].cards[0].title = long;
        entry.lanes[1].cards[1].title = "x";
        const sks = lay([entry]);
        for (const row of [
            [1, 2, 3],
            [4, 5],
        ]) {
            expect(new Set(row.map((l) => lane(sks, l).height)).size).toBe(1);
        }
        for (const col of [[1, 4], [2, 5], [3]]) {
            expect(new Set(col.map((l) => lane(sks, l).width)).size).toBe(1);
        }
        for (const c of role(sks, "card")) {
            expect(c.width).toBeGreaterThanOrEqual(200);
            expect(c.width).toBeLessThanOrEqual(320);
        }
        const title = cardText(sks, "card-title", 1, 1)!;
        expect(title.text).toContain("\n");
        for (const line of title.text.split("\n")) {
            expect(measure(line, 16).width).toBeLessThanOrEqual(296);
        }
        // the cards of one lane share one width
        expect(new Set([card(sks, 1, 1).width, card(sks, 1, 2).width]).size).toBe(1);
    });

    it("fill a card with the fill given, and leave one without a kind unfilled", () => {
        const sks = lay([lanesEntry(1)]);
        expect(card(sks, 1, 1).backgroundColor).toBe("#8ce99a");
        expect(card(sks, 1, 1).customData.kind).toBe("done");
        expect(card(sks, 1, 2).backgroundColor).toBe("transparent");
        expect("kind" in card(sks, 1, 2).customData).toBe(false);
        // a kind with no fill is never given a color of Arc's own here
        const entry = lanesEntry(1);
        delete entry.lanes[0].cards[0].fill;
        expect(card(lay([entry]), 1, 1).backgroundColor).toBe("transparent");
    });

    it("bind each arrow to the boxes of its two cards, and label it inside the gap", () => {
        const sks = lay([
            lanesEntry(3, {
                arrows: [
                    { from: "c1a", to: "c1b" },
                    { from: "c1a", to: "c2a", label: "feeds the next lane with a very long label" },
                ],
            }),
        ]);
        const arrows = role(sks, "lane-arrow");
        expect(arrows).toHaveLength(2);
        expect(arrows.every((a) => a.type === "arrow")).toBe(true);
        expect(arrows[0].start.id).toBe(card(sks, 1, 1).id);
        expect(arrows[0].end.id).toBe(card(sks, 1, 2).id);
        expect(arrows[1].start.id).toBe(card(sks, 1, 1).id);
        expect(arrows[1].end.id).toBe(card(sks, 2, 1).id);
        expect(arrows[0].label).toBeUndefined();
        expect(arrows[1].label.fontFamily).toBe(9);
        // the label sits across the column gap, so it is broken to fit it
        const gap = lane(sks, 2).x - right(lane(sks, 1));
        expect(arrows[1].label.text).toContain("\n");
        for (const line of arrows[1].label.text.split("\n")) {
            expect(measure(line, arrows[1].label.fontSize).width).toBeLessThanOrEqual(gap);
        }
        // straight, from one card's centre to the other's: routeArrows clips it to their edges on landing
        const [a, b] = [card(sks, 1, 1), card(sks, 2, 1)];
        expect(arrows[1].x).toBeCloseTo(a.x + a.width / 2);
        expect(arrows[1].y).toBeCloseTo(a.y + a.height / 2);
        expect(arrows[1].points).toHaveLength(2);
        expect(arrows[1].points[1][0]).toBeCloseTo(b.x + b.width / 2 - arrows[1].x);
        expect(arrows[1].points[1][1]).toBeCloseTo(b.y + b.height / 2 - arrows[1].y);
    });

    it("ignore an arrow that names a card the board does not hold", () => {
        const sks = lay([
            lanesEntry(2, {
                arrows: [
                    { from: "c1a", to: "nope" },
                    { from: "c1a", to: "c1a" },
                ],
            }),
        ]);
        expect(role(sks, "lane-arrow")).toHaveLength(0);
    });

    it("lay out a lane with no cards as its title", () => {
        const entry = lanesEntry(2);
        entry.lanes[1].cards = [];
        const sks = lay([entry]);
        expect(role(sks, "card").filter((c) => c.customData.lane === 2)).toHaveLength(0);
        expect(lane(sks, 2).height).toBe(lane(sks, 1).height);
        expect(inside(textBox(role(sks, "lane-title")[1]), lane(sks, 2))).toBe(true);
    });
});

function tableEntry(extra: Sk = {}): Sk {
    return {
        type: "table",
        id: "t",
        x: 10,
        y: 20,
        columns: ["Run", "Pass", "Note"],
        rows: [
            ["baseline", "42%", ""],
            ["LLM", "61%", "the best result so far"],
        ],
        fills: [
            { row: 2, col: 2, kind: "done", fill: "#8ce99a" },
            { row: 1, kind: "bad", fill: "#ffa8a8" },
        ],
        ...extra,
    };
}

const cell = (sks: Sk[], row: number, col: number) =>
    role(sks, "cell").find((s) => s.customData.row === row && s.customData.col === col);

describe("tables", () => {
    it("size each column to its widest text plus 12 a side and each row to its tallest plus 8 a side", () => {
        const sks = lay([tableEntry()]);
        const [holder] = role(sks, "table");
        expect(holder.id).toBe("t");
        expect(holder.x).toBe(10);
        expect(holder.y).toBe(20);
        const widths = [
            Math.max(measure("Run", 16).width, measure("baseline", 16).width, measure("LLM", 16).width),
            Math.max(measure("Pass", 16).width, measure("42%", 16).width, measure("61%", 16).width),
            Math.max(measure("Note", 16).width, measure("the best result so far", 16).width),
        ].map((w) => w + 24);
        expect(holder.width).toBe(widths.map(Math.ceil).reduce((a, b) => a + b));
        // 3 rows (the header and two) of one line
        expect(holder.height).toBe(3 * Math.ceil(measure("x", 16).height + 16));
        // each cell's text is 12 in from its column and 8 down from its row
        const colX = [10, 10 + Math.ceil(widths[0]), 10 + Math.ceil(widths[0]) + Math.ceil(widths[1])];
        expect(cell(sks, 0, 1)!.x).toBe(colX[0] + 12);
        expect(cell(sks, 2, 3)!.x).toBe(colX[2] + 12);
        expect(cell(sks, 0, 1)!.y).toBe(20 + 8);
        expect(cell(sks, 2, 3)!.y).toBe(20 + 2 * Math.ceil(measure("x", 16).height + 16) + 8);
        expect(cell(sks, 2, 3)!.text).toBe("the best result so far");
        expect(cell(sks, 2, 3)!.fontSize).toBe(16);
        expect(cell(sks, 2, 3)!.textAlign).toBe("left");
        // an empty cell has no text
        expect(cell(sks, 1, 3)).toBeUndefined();
        expect(role(sks, "cell")).toHaveLength(8);
        // the whole table is inside its holder
        for (const c of role(sks, "cell")) {
            expect(inside(textBox(c), holder)).toBe(true);
        }
    });

    it("break a cell wider than 280 and make its row taller", () => {
        const long = "word ".repeat(30).trim();
        const sks = lay([
            tableEntry({
                rows: [
                    ["a", "b", long],
                    ["c", "d", "e"],
                ],
                fills: [],
            }),
        ]);
        const c = cell(sks, 1, 3)!;
        expect(c.text).toContain("\n");
        for (const line of c.text.split("\n")) {
            expect(measure(line, 16).width).toBeLessThanOrEqual(280);
        }
        const lines = c.text.split("\n").length;
        const lineH = measure("x", 16).height;
        const row1 = cell(sks, 2, 1)!.y - cell(sks, 1, 1)!.y;
        expect(row1).toBe(Math.ceil(lines * lineH + 16));
    });

    it("fill the header row with #dee2e6, a cell by its kind, and a whole row across the table", () => {
        const sks = lay([tableEntry()]);
        const [holder] = role(sks, "table");
        const [header] = role(sks, "table-header");
        const rowH = holder.height / 3;
        expect(header.backgroundColor).toBe("#dee2e6");
        expect([header.x, header.y, header.width, header.height]).toEqual([holder.x, holder.y, holder.width, rowH]);
        const fills = role(sks, "cell-fill");
        expect(fills).toHaveLength(2);
        const whole = fills.find((f) => f.customData.row === 1)!;
        expect("col" in whole.customData).toBe(false);
        expect(whole.customData.kind).toBe("bad");
        expect(whole.backgroundColor).toBe("#ffa8a8");
        expect([whole.x, whole.y, whole.width, whole.height]).toEqual([holder.x, holder.y + rowH, holder.width, rowH]);
        const one = fills.find((f) => f.customData.row === 2)!;
        expect(one.customData.col).toBe(2);
        expect(one.customData.kind).toBe("done");
        expect(one.backgroundColor).toBe("#8ce99a");
        expect(one.y).toBe(holder.y + 2 * rowH);
        expect(one.height).toBe(rowH);
        expect(one.width).toBeLessThan(holder.width);
        // no outline on a fill
        expect(one.strokeColor).toBe("transparent");
        expect(header.strokeColor).toBe("transparent");
        // the cell's text sits inside its fill
        expect(inside(textBox(cell(sks, 2, 2)!), one)).toBe(true);
    });

    it("draw a line under every row but the last", () => {
        const sks = lay([tableEntry()]);
        const [holder] = role(sks, "table");
        const rowH = holder.height / 3;
        const lines = role(sks, "table-line");
        expect(lines.map((l) => l.y)).toEqual([holder.y + rowH, holder.y + 2 * rowH]);
        for (const l of lines) {
            expect(l.type).toBe("line");
            expect(l.x).toBe(holder.x);
            expect(l.points).toEqual([
                [0, 0],
                [holder.width, 0],
            ]);
            expect(l.strokeColor).toBe("#868e96");
        }
    });

    it("skip a fill that names a row or column the table does not hold, or has no fill", () => {
        const sks = lay([
            tableEntry({
                fills: [
                    { row: 9, kind: "done", fill: "#8ce99a" },
                    { row: 1, col: 9, kind: "done", fill: "#8ce99a" },
                    { row: 1, col: 1, kind: "done" },
                ],
            }),
        ]);
        expect(role(sks, "cell-fill")).toHaveLength(0);
    });
});

function answerEntry(extra: Sk = {}): Sk {
    return {
        type: "answer",
        id: "a",
        x: 5,
        y: 6,
        question: "How many runs a day?",
        hint: "A number",
        width: 320,
        ...extra,
    };
}

describe("answer boxes", () => {
    it("stand the box width wide, 8 under its question, holding the hint in grey", () => {
        const sks = lay([answerEntry()]);
        const [box] = role(sks, "answer");
        const [question] = role(sks, "answer-question");
        expect(box.id).toBe("a");
        expect(box.type).toBe("rectangle");
        expect(box.x).toBe(5);
        expect(box.width).toBe(320);
        expect(box.height).toBeGreaterThanOrEqual(44);
        expect(question.text).toBe("How many runs a day?");
        expect(question.fontSize).toBe(16);
        expect(question.x).toBe(5);
        expect(question.y).toBe(6);
        expect(box.y).toBeCloseTo(6 + measure(question.text, 16).height + 8);
        expect(box.label.text).toBe("A number");
        expect(box.label.strokeColor).toBe("#868e96");
        expect(box.label.fontFamily).toBe(9);
        expect(box.label.textAlign).toBe("left");
        expect(box.customData).toEqual({
            role: "answer",
            question: "How many runs a day?",
            hint: "A number",
            sent: "",
        });
    });

    it("default the hint and the width, and break a long question at the width", () => {
        const sks = lay([answerEntry({ hint: undefined, width: undefined, question: "word ".repeat(40).trim() })]);
        const [box] = role(sks, "answer");
        const [question] = role(sks, "answer-question");
        expect(box.width).toBe(320);
        expect(box.label.text).toBe("Type here");
        expect(box.customData.hint).toBe("Type here");
        expect(question.text).toContain("\n");
        for (const line of question.text.split("\n")) {
            expect(measure(line, 16).width).toBeLessThanOrEqual(320);
        }
        expect(box.y).toBeCloseTo(question.y + measure(question.text, 16).height + 8);
    });

    it("size the box for a hint taller than its minimum, and keep the hint itself as the box's words", () => {
        const hint = "line ".repeat(60).trim();
        const [box] = role(lay([answerEntry({ hint, width: 160 })]), "answer");
        expect(box.width).toBe(160);
        // the hint is the label as the drawer wrote it (the box's words equal its `hint`), so Excalidraw wraps it; the box
        // is sized for 12 padding: 3 words to a line in 136, 20 lines of 20
        expect(box.label.text).toBe(hint);
        expect(box.customData.hint).toBe(hint);
        expect(box.height).toBe(20 * 20 + 24);
    });

    it("clamp a width outside 160 to 640", () => {
        expect(role(lay([answerEntry({ width: 50 })]), "answer")[0].width).toBe(160);
        expect(role(lay([answerEntry({ width: 9000 })]), "answer")[0].width).toBe(640);
    });
});

describe("every grid part", () => {
    const sks = lay([
        lanesEntry(5, { arrows: [{ from: "c1a", to: "c2a", label: "feeds" }] }),
        tableEntry(),
        answerEntry(),
    ]);

    it("is clean: roughness 0, stroke 1, rounded rectangles, text in family 9", () => {
        for (const s of sks) {
            expect(s.roughness).toBe(0);
            expect(s.strokeWidth).toBe(1);
            if (s.type === "rectangle") {
                expect(s.roundness).toEqual({ type: 3 });
            }
            if (s.type === "text") {
                expect(s.fontFamily).toBe(9);
                expect(["#1e1e1e", "#868e96"]).toContain(s.strokeColor);
            }
            if (s.label) {
                expect(s.label.fontFamily).toBe(9);
                expect(s.label.roughness).toBe(0);
                expect(s.label.strokeWidth).toBe(1);
            }
        }
    });

    it("carries its role and its indices, and shares one group with the holder of its entry", () => {
        const roles = new Set(sks.map((s) => s.customData?.role));
        for (const r of [
            "lanes",
            "lane",
            "lane-title",
            "card",
            "card-title",
            "card-status",
            "card-detail",
            "lane-arrow",
            "table",
            "table-header",
            "table-line",
            "cell",
            "cell-fill",
            "answer",
            "answer-question",
        ]) {
            expect(roles.has(r)).toBe(true);
        }
        expect(sks.every((s) => typeof s.customData?.role === "string")).toBe(true);
        for (const s of role(sks, "card")) {
            expect(Number.isInteger(s.customData.lane) && s.customData.lane >= 1).toBe(true);
            expect(Number.isInteger(s.customData.card) && s.customData.card >= 1).toBe(true);
        }
        for (const s of role(sks, "cell")) {
            expect(s.customData.row).toBeGreaterThanOrEqual(0);
            expect(s.customData.col).toBeGreaterThanOrEqual(1);
        }
        const groupOf = (id: string) => sks.filter((s) => s.groupIds[0] === `grp-${id}`);
        expect(groupOf("s").every((s) => s.groupIds.length === 1)).toBe(true);
        expect(groupOf("s").map((s) => s.id)).toContain("s");
        expect(groupOf("t").map((s) => s.id)).toContain("t");
        expect(groupOf("a").map((s) => s.id)).toContain("a");
        expect(groupOf("s").length + groupOf("t").length + groupOf("a").length).toBe(sks.length);
        expect(groupOf("a")).toHaveLength(2);
    });

    it("has an id of its own, the holder keeping the entry's", () => {
        const ids = sks.map((s) => s.id);
        expect(new Set(ids).size).toBe(ids.length);
        expect(ids).toEqual(expect.arrayContaining(["s", "t", "a"]));
        // a part's id is made from its group, so it cannot be another entry's id
        for (const s of sks.filter((p) => !["s", "t", "a"].includes(p.id))) {
            expect(s.id.startsWith("grp-")).toBe(true);
        }
    });

    it("puts the holder first, so its parts draw over it", () => {
        expect(sks[0].id).toBe("s");
        expect(sks.findIndex((s) => s.id === "t")).toBe(sks.findIndex((s) => s.groupIds[0] === "grp-t"));
        expect(sks.findIndex((s) => s.id === "a")).toBe(sks.findIndex((s) => s.groupIds[0] === "grp-a"));
    });
});

describe("layoutGrids", () => {
    it("leaves the other entries untouched and in place, and the grids where they were", () => {
        const before = { type: "rectangle", id: "r1", x: 0, y: 0, width: 10, height: 10 };
        const after = { type: "text", id: "t1", x: 5, y: 5, text: "hi" };
        const out = lay([before, answerEntry(), after]);
        expect(out[0]).toBe(before);
        expect(out[out.length - 1]).toBe(after);
        expect(out.slice(1, -1).map((s) => s.id)).toEqual(["a", "grp-a-question"]);
        expect(lay([before, after])).toEqual([before, after]);
        expect(lay([])).toEqual([]);
    });

    it("asks for a group once per entry, from the entry's id", () => {
        const asked: string[] = [];
        layoutGrids(
            [lanesEntry(2), tableEntry(), answerEntry()] as unknown as ExcalidrawElementSkeleton[],
            measure,
            (id) => {
                asked.push(id);
                return `g-${id}`;
            }
        );
        expect(asked).toEqual(["s", "t", "a"]);
    });
});
