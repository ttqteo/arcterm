// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Lays out the drawer's three grid entries (pkg/boarddrawer: lanes, table, answer) as clean Excalidraw skeletons: a lane
// board of status cards, a table, an answer box. Go checked each entry and normalized it (a card's or a fill's `fill` is
// its kind's hex, from pkg/boardkind); this places it over text measured in the clean face, so no word lands on another.
// Pure, as boardlayout.ts is: the caller supplies the measuring, so this module never loads the Excalidraw runtime, and
// boardconvert.ts, itself loaded on demand, is its one importer.
//
// Every entry becomes plain rectangles, texts, lines and arrows in one Excalidraw group (so it moves as one, as a chart
// does). The holder, a rectangle over the whole entry, keeps the entry's id so an arrow in the same add can bind to it;
// every other part's id is made from the group, so it cannot be another add entry's id. Each part carries
// customData.role (and its 1-based lane / card / row / col), the contract the drawer's scene and `wsh board` read back.
// Every part is clean already (roughness 0, stroke 1, rounded rectangles, the clean face), so the clean-style pass that
// restyles a drawing leaves a grid's parts alone.

import type { ExcalidrawElementSkeleton } from "@excalidraw/excalidraw/data/transform";
import { breakLabel, type MeasureLabel } from "./boardlayout";

/** One text as it lands in the clean face at `fontSize`, newlines kept. */
export type MeasureAt = (text: string, fontSize: number) => { width: number; height: number };

/** Excalidraw's family 9 ("Liberation Sans"), which the app serves as Be Vietnam Pro: a plain sans with Vietnamese. */
export const CLEAN_FACE = 9;
export const INK = "#1e1e1e"; // text
export const GREY = "#868e96"; // outlines, a card's detail line, an answer's hint
const HEADER_FILL = "#dee2e6"; // a table's header row

// gaps, from the Whiteboard's rule: 24 between neighbours, 64 where an arrow runs between them, 144 where it has a label
const GAP = 24;
const GAP_ARROW = 64;
const GAP_LABEL = 144;
const GAP_LABEL_MARGIN = 8; // a label is at least this clear of what it sits between, on a gap taller than 144

const LANE_PAD = 16; // around a lane's contents, and between its title and its first card
const CARD_PAD = 12;
const CARD_LINE_GAP = 6; // between a card's texts
const CARD_MIN_W = 200;
const CARD_MAX_W = 320;
const CARD_TEXT_MAX = CARD_MAX_W - 2 * CARD_PAD; // a card's words break here

const LANE_TITLE_SIZE = 20;
const TITLE_SIZE = 16;
const STATUS_SIZE = 20; // the status line: one size larger than the title
const DETAIL_SIZE = 14;
const LABEL_SIZE = 16;
// Excalidraw wraps an arrow label at max(0.7 x the arrow's width, 11 x the font size); a label this wide never wraps
// again once landed, and one across a column gap is broken to the gap, less this much clear of the lanes it sits between
const LABEL_WRAP = 11 * LABEL_SIZE;
const LABEL_CLEAR = 16;

const CELL_SIZE = 16;
const CELL_MAX_W = 280;
const CELL_PAD_X = 12;
const CELL_PAD_Y = 8;
const MIN_COLUMN_W = 24;

const ANSWER_SIZE = 16;
const ANSWER_GAP = 8; // between the question and the box
const ANSWER_PAD = 12;
const ANSWER_MIN_H = 44;
const ANSWER_MIN_W = 160;
const ANSWER_MAX_W = 640;
const ANSWER_DEFAULT_W = 320;
const ANSWER_DEFAULT_HINT = "Type here";

const LANES_PER_ROW = 3; // a board of more than 4 lanes goes this many to a row
const MAX_COLUMNS = 6;

// --- the entries, as Go normalizes them (pkg/boarddrawer); read defensively, since the board's file may hold older ones

interface LaneCard {
    id: string;
    title: string;
    status?: string;
    detail?: string;
    kind?: string;
    fill?: string;
}

interface LaneSpec {
    title: string;
    cards?: LaneCard[];
}

interface LaneArrowSpec {
    from: string;
    to: string;
    label?: string;
}

interface LanesEntry {
    type: "lanes";
    id: string;
    x?: number;
    y?: number;
    columns?: number;
    lanes?: LaneSpec[];
    arrows?: LaneArrowSpec[];
}

interface TableFillSpec {
    row: number;
    col?: number;
    kind: string;
    fill?: string;
}

interface TableEntry {
    type: "table";
    id: string;
    x?: number;
    y?: number;
    columns?: string[];
    rows?: string[][];
    fills?: TableFillSpec[];
}

interface AnswerEntry {
    type: "answer";
    id: string;
    x?: number;
    y?: number;
    question?: string;
    hint?: string;
    width?: number;
}

type Part = Record<string, unknown>;

interface Box {
    x: number;
    y: number;
    width: number;
    height: number;
}

// --- parts: every one clean and in the entry's group

function rect(group: string, id: string, role: string, box: Box, props: Part, custom: Part = {}): Part {
    return {
        type: "rectangle",
        id,
        ...box,
        strokeColor: GREY,
        backgroundColor: "transparent",
        strokeWidth: 1,
        roughness: 0,
        roundness: { type: 3 },
        ...props,
        groupIds: [group],
        customData: { role, ...custom },
    };
}

function text(
    group: string,
    id: string,
    role: string,
    at: { x: number; y: number },
    words: string,
    fontSize: number,
    color: string,
    custom: Part = {}
): Part {
    return {
        type: "text",
        id,
        x: at.x,
        y: at.y,
        text: words,
        fontSize,
        fontFamily: CLEAN_FACE,
        textAlign: "left",
        strokeColor: color,
        strokeWidth: 1,
        roughness: 0,
        groupIds: [group],
        customData: { role, ...custom },
    };
}

function atSize(measure: MeasureAt, size: number): MeasureLabel {
    return (t) => measure(t, size);
}

const words = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const coord = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

// --- a lane board

interface PlannedText {
    role: string;
    text: string;
    size: number;
    color: string;
    height: number;
    width: number;
}

interface PlannedCard {
    spec: LaneCard;
    texts: PlannedText[];
    natural: number; // the width its words ask for, padding in
    height: number;
}

// a card's texts, broken at CARD_TEXT_MAX and stacked: title, then the status line, then the detail; a text with no words
// is not drawn
function planCard(spec: LaneCard, measure: MeasureAt): PlannedCard {
    const wanted: [string, string, number, string][] = [
        ["card-title", words(spec.title), TITLE_SIZE, INK],
        ["card-status", words(spec.status), STATUS_SIZE, INK],
        ["card-detail", words(spec.detail), DETAIL_SIZE, GREY],
    ];
    const texts = wanted
        .filter(([, w]) => w !== "")
        .map(([role, w, size, color]) => {
            const broken = breakLabel(w, atSize(measure, size), CARD_TEXT_MAX);
            return { role, text: broken.text, size, color, width: broken.width, height: broken.height };
        });
    const lines = texts.reduce((sum, t) => sum + t.height, 0) + CARD_LINE_GAP * Math.max(0, texts.length - 1);
    return {
        spec,
        texts,
        natural: Math.max(0, ...texts.map((t) => t.width)) + 2 * CARD_PAD,
        height: Math.ceil(2 * CARD_PAD + lines),
    };
}

// the lanes in a grid row: what Go filled in, else one row up to 4 lanes and 3 to a row beyond
function pickColumns(columns: unknown, lanes: number): number {
    if (typeof columns === "number" && Number.isInteger(columns) && columns >= 1 && columns <= MAX_COLUMNS) {
        return columns;
    }
    return lanes <= 4 ? lanes : LANES_PER_ROW;
}

function layoutLanes(entry: LanesEntry, measure: MeasureAt, group: string): Part[] {
    const lanes = entry.lanes ?? [];
    if (lanes.length === 0) {
        return [];
    }
    const columns = pickColumns(entry.columns, lanes.length);
    const cols = Math.min(columns, lanes.length);
    const rows = Math.ceil(lanes.length / cols);
    const cell = (k: number) => ({ row: Math.floor(k / cols), col: k % cols });
    const planned = lanes.map((lane) => (lane.cards ?? []).map((card) => planCard(card, measure)));

    // a column is as wide as its widest card or lane title, 200 to 320, and every card in it fills it: the cards of a
    // lane, and the lanes of a column, share one width
    const colW = Array.from({ length: cols }, (_, c) => {
        const asks = lanes.flatMap((lane, k) =>
            cell(k).col === c
                ? [measure(words(lane.title), LANE_TITLE_SIZE).width, ...planned[k].map((p) => p.natural)]
                : []
        );
        return Math.min(CARD_MAX_W, Math.max(CARD_MIN_W, Math.ceil(Math.max(0, ...asks))));
    });

    // gaps: 24 between neighbours; an arrow between two neighbours opens the gap between them to 64, 144 with a label
    const cardGap = planned.map((cards) => cards.slice(1).map(() => GAP));
    const colGap = Array.from({ length: cols - 1 }, () => GAP);
    const rowGap = Array.from({ length: rows - 1 }, () => GAP);
    const cardAt = new Map<string, { lane: number; card: number }>();
    lanes.forEach((lane, k) =>
        (lane.cards ?? []).forEach((card, i) => {
            if (!cardAt.has(card.id)) {
                cardAt.set(card.id, { lane: k, card: i });
            }
        })
    );
    const laid = (entry.arrows ?? []).flatMap((arrow) => {
        const from = cardAt.get(arrow.from);
        const to = cardAt.get(arrow.to);
        if (from == null || to == null || arrow.from === arrow.to) {
            return [];
        }
        const [a, b] = [cell(from.lane), cell(to.lane)];
        // a label across a column gap is broken to fit it; one on a vertical run to what Excalidraw would not wrap
        const label =
            words(arrow.label) === ""
                ? null
                : breakLabel(
                      words(arrow.label),
                      atSize(measure, LABEL_SIZE),
                      from.lane !== to.lane && a.col !== b.col ? GAP_LABEL - LABEL_CLEAR : LABEL_WRAP
                  );
        const across = label == null ? GAP_ARROW : GAP_LABEL;
        // a taller label opens a vertical gap past 144, so it sits clear of the cards it runs between
        const down = label == null ? GAP_ARROW : Math.max(GAP_LABEL, Math.ceil(label.height + 2 * GAP_LABEL_MARGIN));
        const open = (gaps: number[], i: number, size: number) => {
            gaps[i] = Math.max(gaps[i], size);
        };
        if (from.lane === to.lane) {
            if (Math.abs(from.card - to.card) === 1) {
                open(cardGap[from.lane], Math.min(from.card, to.card), down);
            }
        } else {
            if (Math.abs(a.col - b.col) === 1) {
                open(colGap, Math.min(a.col, b.col), across);
            }
            if (Math.abs(a.row - b.row) === 1) {
                open(rowGap, Math.min(a.row, b.row), down);
            }
        }
        return [{ from, to, label }];
    });

    // a lane: 16 padding, its title on top, its first card 16 under it; the lanes of a row share the tallest one's height
    const titles = lanes.map((lane, k) =>
        breakLabel(words(lane.title), atSize(measure, LANE_TITLE_SIZE), colW[cell(k).col])
    );
    const stack = (k: number) =>
        planned[k].reduce((sum, card, i) => sum + card.height + (i > 0 ? cardGap[k][i - 1] : 0), 0);
    const laneH = lanes.map((_, k) =>
        Math.ceil(LANE_PAD + titles[k].height + (planned[k].length > 0 ? LANE_PAD + stack(k) : 0) + LANE_PAD)
    );
    const rowH = Array.from({ length: rows }, (_, r) => Math.max(...laneH.filter((_, k) => cell(k).row === r)));
    const laneW = colW.map((w) => w + 2 * LANE_PAD);

    const [x0, y0] = [coord(entry.x), coord(entry.y)];
    const colX = laneW.reduce<number[]>(
        (xs, w, c) => [...xs, c === 0 ? x0 : xs[c - 1] + laneW[c - 1] + colGap[c - 1]],
        []
    );
    const rowY = rowH.reduce<number[]>(
        (ys, h, r) => [...ys, r === 0 ? y0 : ys[r - 1] + rowH[r - 1] + rowGap[r - 1]],
        []
    );

    const board: Box = {
        x: x0,
        y: y0,
        width: colX[cols - 1] + laneW[cols - 1] - x0,
        height: rowY[rows - 1] + rowH[rows - 1] - y0,
    };
    const out: Part[] = [rect(group, entry.id, "lanes", board, { strokeColor: "transparent" }, { columns })];
    const boxOf = new Map<string, Box>();
    const boxIdOf = (lane: number, card: number) => `${group}-card-${lane + 1}-${card + 1}`;

    lanes.forEach((_, k) => {
        const { row, col } = cell(k);
        const laneBox: Box = { x: colX[col], y: rowY[row], width: laneW[col], height: rowH[row] };
        out.push(rect(group, `${group}-lane-${k + 1}`, "lane", laneBox, {}, { lane: k + 1 }));
        out.push(
            text(
                group,
                `${group}-lane-${k + 1}-title`,
                "lane-title",
                { x: laneBox.x + LANE_PAD, y: laneBox.y + LANE_PAD },
                titles[k].text,
                LANE_TITLE_SIZE,
                INK,
                { lane: k + 1 }
            )
        );
        let top = laneBox.y + LANE_PAD + titles[k].height + LANE_PAD;
        planned[k].forEach((card, i) => {
            const box: Box = { x: laneBox.x + LANE_PAD, y: top, width: colW[col], height: card.height };
            const id = boxIdOf(k, i);
            boxOf.set(id, box);
            const { kind, fill } = card.spec;
            const filled = typeof kind === "string" && kind !== "" && typeof fill === "string" && fill !== "";
            out.push(
                rect(group, id, "card", box, filled ? { backgroundColor: fill } : {}, {
                    lane: k + 1,
                    card: i + 1,
                    ...(typeof kind === "string" && kind !== "" ? { kind } : {}),
                })
            );
            let line = box.y + CARD_PAD;
            for (const t of card.texts) {
                out.push(
                    text(
                        group,
                        `${id}-${t.role.slice("card-".length)}`,
                        t.role,
                        { x: box.x + CARD_PAD, y: line },
                        t.text,
                        t.size,
                        t.color,
                        {
                            lane: k + 1,
                            card: i + 1,
                        }
                    )
                );
                line += t.height + CARD_LINE_GAP;
            }
            top += card.height + (cardGap[k][i] ?? 0);
        });
    });

    // straight arrows from one card's centre to the other's, bound to the two boxes; routeArrows clips them to the cards'
    // edges (and puts the label on the middle) when the drawing lands
    laid.forEach(({ from, to, label }, n) => {
        const [fromId, toId] = [boxIdOf(from.lane, from.card), boxIdOf(to.lane, to.card)];
        const [a, b] = [boxOf.get(fromId)!, boxOf.get(toId)!];
        const [ax, ay] = [a.x + a.width / 2, a.y + a.height / 2];
        const [dx, dy] = [b.x + b.width / 2 - ax, b.y + b.height / 2 - ay];
        out.push({
            type: "arrow",
            id: `${group}-arrow-${n + 1}`,
            x: ax,
            y: ay,
            width: Math.abs(dx),
            height: Math.abs(dy),
            points: [
                [0, 0],
                [dx, dy],
            ],
            start: { id: fromId },
            end: { id: toId },
            strokeColor: INK,
            strokeWidth: 1,
            roughness: 0,
            groupIds: [group],
            customData: { role: "lane-arrow" },
            ...(label == null
                ? {}
                : {
                      label: {
                          text: label.text,
                          fontSize: LABEL_SIZE,
                          fontFamily: CLEAN_FACE,
                          strokeColor: INK,
                          strokeWidth: 1,
                          roughness: 0,
                      },
                  }),
        });
    });
    return out;
}

// --- a table

function layoutTable(entry: TableEntry, measure: MeasureAt, group: string): Part[] {
    const header = entry.columns ?? [];
    const data = entry.rows ?? [];
    if (header.length === 0) {
        return [];
    }
    const at = atSize(measure, CELL_SIZE);
    // row 0 is the header; a cell's words are broken at CELL_MAX_W, and an empty one is not drawn
    const grid = [header, ...data].map((row) =>
        header.map((_, j) => {
            const w = words(row[j]);
            return w === "" ? null : breakLabel(w, at, CELL_MAX_W);
        })
    );
    const lineH = measure("M", CELL_SIZE).height;
    const colW = header.map((_, j) =>
        Math.ceil(Math.max(MIN_COLUMN_W, Math.max(0, ...grid.map((row) => row[j]?.width ?? 0)) + 2 * CELL_PAD_X))
    );
    const rowH = grid.map((row) => Math.ceil(Math.max(lineH, ...row.map((c) => c?.height ?? 0)) + 2 * CELL_PAD_Y));
    const [x0, y0] = [coord(entry.x), coord(entry.y)];
    const colX = colW.reduce<number[]>((xs, w, j) => [...xs, j === 0 ? x0 : xs[j - 1] + colW[j - 1]], []);
    const rowY = rowH.reduce<number[]>((ys, h, i) => [...ys, i === 0 ? y0 : ys[i - 1] + rowH[i - 1]], []);
    const width = colW.reduce((a, b) => a + b, 0);
    const height = rowH.reduce((a, b) => a + b, 0);

    const out: Part[] = [rect(group, entry.id, "table", { x: x0, y: y0, width, height }, {})];
    out.push(
        rect(
            group,
            `${group}-header`,
            "table-header",
            { x: x0, y: y0, width, height: rowH[0] },
            {
                backgroundColor: HEADER_FILL,
                strokeColor: "transparent",
            }
        )
    );
    (entry.fills ?? []).forEach((f, n) => {
        const inRows = Number.isInteger(f.row) && f.row >= 1 && f.row <= data.length;
        const whole = f.col == null;
        const inCols = whole || (Number.isInteger(f.col) && f.col! >= 1 && f.col! <= header.length);
        if (!inRows || !inCols || typeof f.fill !== "string" || f.fill === "") {
            return;
        }
        const box: Box = whole
            ? { x: x0, y: rowY[f.row], width, height: rowH[f.row] }
            : { x: colX[f.col! - 1], y: rowY[f.row], width: colW[f.col! - 1], height: rowH[f.row] };
        out.push(
            rect(
                group,
                `${group}-fill-${n + 1}`,
                "cell-fill",
                box,
                { backgroundColor: f.fill, strokeColor: "transparent" },
                {
                    row: f.row,
                    ...(whole ? {} : { col: f.col }),
                    kind: f.kind,
                }
            )
        );
    });
    // a line under every row but the last
    rowY.slice(1).forEach((y, i) => {
        out.push({
            type: "line",
            id: `${group}-line-${i + 1}`,
            x: x0,
            y,
            width,
            height: 0,
            points: [
                [0, 0],
                [width, 0],
            ],
            strokeColor: GREY,
            strokeWidth: 1,
            roughness: 0,
            groupIds: [group],
            customData: { role: "table-line" },
        });
    });
    grid.forEach((row, i) =>
        row.forEach((c, j) => {
            if (c != null) {
                out.push(
                    text(
                        group,
                        `${group}-cell-${i}-${j + 1}`,
                        "cell",
                        { x: colX[j] + CELL_PAD_X, y: rowY[i] + CELL_PAD_Y },
                        c.text,
                        CELL_SIZE,
                        INK,
                        { row: i, col: j + 1 }
                    )
                );
            }
        })
    );
    return out;
}

// --- an answer box

function layoutAnswer(entry: AnswerEntry, measure: MeasureAt, group: string): Part[] {
    const question = words(entry.question);
    const hint = words(entry.hint) === "" ? ANSWER_DEFAULT_HINT : words(entry.hint);
    const width =
        typeof entry.width === "number" && Number.isFinite(entry.width)
            ? Math.min(ANSWER_MAX_W, Math.max(ANSWER_MIN_W, entry.width))
            : ANSWER_DEFAULT_W;
    const at = atSize(measure, ANSWER_SIZE);
    const asked = breakLabel(question, at, width);
    // the box is sized for the hint with 12 padding all round; its label is the hint itself, so the box's bound text equals
    // the `hint` it keeps, and Excalidraw wraps it inside the box
    const held = breakLabel(hint, at, width - 2 * ANSWER_PAD);
    const [x, y] = [coord(entry.x), coord(entry.y)];
    const box: Box = {
        x,
        y: y + asked.height + ANSWER_GAP,
        width,
        height: Math.max(ANSWER_MIN_H, Math.ceil(held.height + 2 * ANSWER_PAD)),
    };
    return [
        rect(
            group,
            entry.id,
            "answer",
            box,
            {
                label: {
                    text: hint,
                    fontSize: ANSWER_SIZE,
                    fontFamily: CLEAN_FACE,
                    strokeColor: GREY,
                    textAlign: "left",
                    verticalAlign: "middle",
                    strokeWidth: 1,
                    roughness: 0,
                },
            },
            { question, hint, sent: "" }
        ),
        text(group, `${group}-question`, "answer-question", { x, y }, asked.text, ANSWER_SIZE, INK),
    ];
}

// --- the add block

const GRIDS = new Set(["lanes", "table", "answer"]);

/** Pure: `add` with every `lanes`, `table` and `answer` entry replaced by the skeletons it lays out to, every other entry
 *  untouched and in place. `measure` measures a text in the clean face; `newGroup(id)` makes the entry's one Excalidraw
 *  group id, unique per landing (a chart's is), from the entry's id. An entry that holds nothing to draw (no lanes, no
 *  columns) is left out. */
export function layoutGrids(
    add: readonly ExcalidrawElementSkeleton[],
    measure: MeasureAt,
    newGroup: (id: string) => string
): ExcalidrawElementSkeleton[] {
    return add.flatMap((entry): ExcalidrawElementSkeleton[] => {
        const type = (entry as { type?: unknown }).type;
        if (typeof type !== "string" || !GRIDS.has(type)) {
            return [entry];
        }
        const e = entry as unknown as LanesEntry | TableEntry | AnswerEntry;
        const group = newGroup(e.id);
        const parts =
            e.type === "lanes"
                ? layoutLanes(e, measure, group)
                : e.type === "table"
                  ? layoutTable(e, measure, group)
                  : layoutAnswer(e, measure, group);
        return parts as unknown as ExcalidrawElementSkeleton[];
    });
}
