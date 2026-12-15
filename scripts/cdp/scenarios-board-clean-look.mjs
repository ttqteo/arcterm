// Scenario `board-clean-look`: the clean look of a board (docs/superpowers/specs/2026-12-15-board-clean-look-design.md).
// A drawing can be clean (no roughness, rounded boxes, stroke 1, a real
// sans with Vietnamese: Excalidraw's family 9, which the app serves as Be Vietnam Pro), and the drawer adds three entries Arc lays
// out itself: lane boards of status cards, tables and answer boxes. An answer typed into an answer box reaches the
// board's agent as a board turn.
//
//   1. a new clean drawing lands through the real applier (style "clean"): a lane board (5 lanes over two grid rows, a
//      Vietnamese card title, cards of all four kinds and one with none, a labelled arrow between two cards of one lane
//      and one between adjacent lanes), a table (a filled cell, a filled row) and an answer box. The frame is marked
//      `arcStyle: "clean"`; every shape has roughness 0 and stroke 1, every rectangle is rounded, every text is family 9;
//      each card's fill is its kind's hex (§1 of the spec, written out here) and its customData.kind the kind; each grid
//      is one group whose parts carry their roles; the gaps are 24, 64 and 144; no text lies on another; the face is
//      served (the page's fetch of /excalidraw/fonts/Liberation/LiberationSans-Regular.woff2 is as many bytes as the
//      committed Be Vietnam Pro file) and drawn. Shot in the light theme, and the What's new picture of the lane board
//   2. the same drawing in the board's dark theme: the board's colours are hex in the file, so the file is unchanged. Shot
//   3. an edit with style "clean" on a hand-drawn drawing (a box, a caption and an icon): the box and caption are
//      restyled, the icon's strokes and label keep theirs, the frame is marked clean; a graph redraw of that drawing with
//      no style lands clean
//   4. an edit whose update gives a card a kind (as Go rewrites it: kind and backgroundColor): the card's fill and
//      customData.kind change and nothing else does
//   5. a double-click on the answer box, in view mode, opens its field over it and no Excalidraw text editor; 12 and Enter
//      put 12 in the box in dark ink and send one answer, `sent` becomes 12; opened again, Enter sends nothing; cleared,
//      the hint comes back and nothing is sent. Shots
//   6. a send that fails (the stub throws once) shows its reason under the box and leaves `sent`; the next commit of new
//      words sends again and the line goes
//   7. the fixture agent's transcript holds the message the forwarder types for an answer: Chat draws the answer chip over
//      the words with no marker line; the board's History lists the answer turn as Answer: <question>, the words as its
//      brief, in three talks fed in turn (sent with no reply, replied, agent gone), and a forwarded question reads as before
//
// The elements the board holds are read from the fixture file (the canvas saves there) and found by customData.role and
// its indices, never by id: the landing makes new ids. The answers are as Go normalizes them (pkg/boarddrawer): a card's or a
// fill's `fill` is its kind's hex, `columns` and an answer's `hint` and `width` are filled in.
//
// One fixture claude agent over a real tab (no controller, so nothing runs), a transcript the steps read as Chat, and a
// mock roster for it. The board commands are stubbed in the page (boards-fixtures.mjs): no real drawer runs and wavesrv
// holds no board. BoardAnswerSendCommand is the stub that records every send, fails once on request and appends the answer
// turn to the talk as wavesrv does. The input is real: CDP mouse and key events.

import { appendFileSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";
import {
    addIconSkeletons,
    boardCalls,
    boardFile,
    boardPage,
    failNextAnswer,
    feedBoardUpdate,
    installBoardStubs,
    putAnswer,
    putBoard,
    putTurns,
    removeBoardStubs,
} from "./boards-fixtures.mjs";
import { checks } from "./checks.mjs";

const NAME = "board-clean-look";
const PROJECT = "board-clean-look-fx";
const SESSION = "board-clean-look-session";
const BOARD_ID = "b0c1ea01";
const BOARD_NAME = "clean-look";
const AGENT_TITLE = `claude · ${PROJECT}`;
const KEY = `${PROJECT}/${BOARD_ID}`;
const WAIT_MS = 15000;

const q = JSON.stringify;

// the kinds' fills (spec §1, pinned by pkg/boardkind's test), the table header's, the ink, the grey of outlines, hints and
// detail lines, and Excalidraw's two faces: 9 (Liberation Sans, served as Be Vietnam Pro) and 5 (Excalifont, the hand-drawn one)
const FILL = { done: "#8ce99a", bad: "#ffa8a8", active: "#74c0fc", waiting: "#fcc419" };
const HEADER_FILL = "#dee2e6";
const INK = "#1e1e1e";
const GREY = "#868e96";
const CLEAN_FACE = 9;
const HAND_FACE = 5;

// --- the drawer's answers, as Go normalizes them -------------------------------------------------------------------

const QUESTION = "How many runs a day?";
const HINT = "A number";

// 5 lanes over two grid rows (3 columns), 8 cards: all four kinds and one with none. c1 → c2 is labelled and in one lane,
// so the gap between them is 144; c1 → c4 joins the first two lanes, so the gap between the first two columns is 64 (the
// columns line up across the grid's rows, so it is 64 under them too, between lanes 4 and 5); every other gap is 24.
// c4's title is Vietnamese and long enough to break.
export const LANES = {
    type: "lanes",
    id: "status",
    x: 0,
    y: 0,
    columns: 3,
    lanes: [
        {
            title: "RQ1 · baseline",
            cards: [
                { id: "c1", title: "Run 1", status: "Xong", detail: "42%", kind: "done", fill: FILL.done },
                { id: "c2", title: "Run 2", status: "Lỗi", detail: "timeout", kind: "bad", fill: FILL.bad },
                { id: "c3", title: "Run 3", status: "Chờ", detail: "xếp hàng", kind: "waiting", fill: FILL.waiting },
            ],
        },
        {
            title: "RQ2 · mô hình",
            cards: [
                {
                    id: "c4",
                    title: "Đánh giá mô hình ngôn ngữ lớn trên bộ dữ liệu tiếng Việt",
                    status: "Đang chạy",
                    detail: "61%",
                    kind: "active",
                    fill: FILL.active,
                },
                { id: "c5", title: "Ghi chú", status: "Chưa bắt đầu" },
            ],
        },
        { title: "RQ3", cards: [{ id: "c6", title: "Baseline cuối", status: "Xong", detail: "58%", kind: "done", fill: FILL.done }] },
        { title: "RQ4", cards: [{ id: "c7", title: "Ablation", status: "Đang chạy", kind: "active", fill: FILL.active }] },
        { title: "RQ5", cards: [{ id: "c8", title: "Human eval", status: "Đã rút", kind: "bad", fill: FILL.bad }] },
    ],
    arrows: [
        { from: "c1", to: "c2", label: "feeds" },
        { from: "c1", to: "c4" },
    ],
};

// header + 3 rows, no empty cell (an empty cell has no text), a filled cell and a filled row
export const TABLE = {
    type: "table",
    id: "results",
    x: 0,
    y: 1000,
    columns: ["Run", "Pass", "Ghi chú"],
    rows: [
        ["baseline", "42%", "mốc"],
        ["LLM", "61%", "tốt nhất"],
        ["LLM + RAG", "58%", "chậm"],
    ],
    fills: [
        { row: 2, col: 2, kind: "done", fill: FILL.done },
        { row: 3, kind: "bad", fill: FILL.bad },
    ],
};

export const ANSWER = { type: "answer", id: "runs", x: 700, y: 1000, question: QUESTION, hint: HINT, width: 320 };

const CLEAN_TITLE = "Status board";
const CLEAN_ADD = { title: CLEAN_TITLE, style: "clean", add: JSON.stringify([LANES, TABLE, ANSWER]) };

// step 3: a hand-drawn drawing (a labelled box, a caption, an icon with its label), then the same drawing in the clean style
const HAND_TITLE = "Queue sketch";
const CAPTION = "the queue feeds the worker";
const CAPTION_2 = "the queue feeds the worker, one job at a time";
const handAdd = () =>
    JSON.stringify([
        { type: "rectangle", id: "queue", x: 0, y: 0, width: 200, height: 80, label: { text: "Queue" } },
        { type: "text", id: "caption", x: 0, y: 130, text: CAPTION },
        ...addIconSkeletons({ id: "worker", name: "bot", x: 320, y: 0, size: 64, label: "Worker" }),
    ]);
// a graph redraw with no style: Vietnamese words, which stay in the clean face (withReadableFont leaves family 9 alone)
const REDRAW = {
    direction: "LR",
    nodes: [
        { id: "a", label: "Hàng đợi" },
        { id: "b", label: "Đã xong" },
    ],
    edges: [{ from: "a", to: "b", label: "xử lý" }],
};

// --- reading a landed drawing (pure) -------------------------------------------------------------------------------

const roleOf = (e) => e?.customData?.role ?? null;
const byRole = (els, role) => els.filter((e) => roleOf(e) === role);
const folded = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
// a text's words as typed: the landing breaks long ones with newlines, which read as one line here
const textOf = (e) => folded(e?.originalText ?? e?.text);
const boundTextOf = (els, id) => els.find((e) => e.type === "text" && e.containerId === id && !e.isDeleted);
const describe = (e) => `${e.type}${roleOf(e) ? `:${roleOf(e)}` : ""}${e.type === "text" ? `:${textOf(e).slice(0, 24)}` : ""}`;
const round1 = (n) => (typeof n === "number" ? Math.round(n * 10) / 10 : null);
const within = (inner, outer, slack = 1) =>
    inner != null &&
    outer != null &&
    inner.x >= outer.x - slack &&
    inner.y >= outer.y - slack &&
    inner.x + inner.width <= outer.x + outer.width + slack &&
    inner.y + inner.height <= outer.y + outer.height + slack;
const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));
const sortedRows = (rows) => rows.map((r) => JSON.stringify(r)).sort();
const countRoles = (els) => {
    const n = {};
    for (const e of els) n[roleOf(e) ?? "none"] = (n[roleOf(e) ?? "none"] ?? 0) + 1;
    return sorted(n);
};

// the cards of LANES with their place (1-based lane and card)
const CARDS = LANES.lanes.flatMap((lane, l) => lane.cards.map((card, k) => ({ ...card, lane: l + 1, card: k + 1 })));
// the roles each grid's group holds, and how many of each
const ROLE_COUNTS = {
    lanes: sorted({
        lanes: 1,
        lane: LANES.lanes.length,
        "lane-title": LANES.lanes.length,
        card: CARDS.length,
        "card-title": CARDS.length,
        "card-status": CARDS.filter((c) => c.status).length,
        "card-detail": CARDS.filter((c) => c.detail).length,
        "lane-arrow": LANES.arrows.length,
    }),
    // a row is as many cells as columns, the header row 0 among them; a line under every row but the last
    table: sorted({
        table: 1,
        "table-header": 1,
        cell: (TABLE.rows.length + 1) * TABLE.columns.length,
        "cell-fill": TABLE.fills.length,
        "table-line": TABLE.rows.length,
    }),
    answer: sorted({ answer: 1, "answer-question": 1 }),
};

// A landed drawing's gaps, as the plan fixes them: between two cards of a lane (below), between lane boxes of two columns
// (right) and of two grid rows (below), each in px to a tenth
function gapsOf(drawing) {
    const lane = (n) => byRole(drawing, "lane").find((e) => e.customData.lane === n);
    const card = (l, k) => byRole(drawing, "card").find((e) => e.customData.lane === l && e.customData.card === k);
    const below = (a, b) => (a != null && b != null ? round1(b.y - (a.y + a.height)) : null);
    const right = (a, b) => (a != null && b != null ? round1(b.x - (a.x + a.width)) : null);
    return {
        cards: { "1.1-1.2": below(card(1, 1), card(1, 2)), "1.2-1.3": below(card(1, 2), card(1, 3)), "2.1-2.2": below(card(2, 1), card(2, 2)) },
        columns: { "1-2": right(lane(1), lane(2)), "2-3": right(lane(2), lane(3)), "4-5": right(lane(4), lane(5)) },
        rows: { "1-4": below(lane(1), lane(4)), "2-5": below(lane(2), lane(5)) },
    };
}
export const WANT_GAPS = {
    cards: { "1.1-1.2": 144, "1.2-1.3": 24, "2.1-2.2": 24 },
    // the columns line up across the grid's rows: the 64 an arrow opened between the first two columns is there in the second row too
    columns: { "1-2": 64, "2-3": 24, "4-5": 64 },
    rows: { "1-4": 24, "2-5": 24 },
};

/** The checks on the landed clean drawing of step 1, run on its live elements (frame excluded, bound text in): the style, the
 *  groups and roles, the words, the kinds and fills, the sizes and the gaps of the lane board, the table and the answer
 *  box. Pure: `c` is a checks() list. Returns what the report keeps. */
export function landedChecks(drawing, c) {
    const live = drawing.filter((e) => !e.isDeleted);
    // a bound text is no shape of its own (the canvas counts it with its box)
    const shapes = live.filter((e) => e.containerId == null);

    // --- the clean style
    c.eq("every shape is at roughness 0", shapes.filter((e) => e.roughness !== 0).map(describe), []);
    c.eq("every box, arrow and line is at stroke 1", live.filter((e) => e.type !== "text" && e.strokeWidth !== 1).map(describe), []);
    c.eq("every rectangle is rounded", live.filter((e) => e.type === "rectangle" && e.roundness == null).map(describe), []);
    c.eq("every text is in family 9", live.filter((e) => e.type === "text" && e.fontFamily !== CLEAN_FACE).map(describe), []);

    // --- each grid is one group, and every part of the drawing is in one of them, carrying its role
    const grid = (role) => {
        const holders = byRole(live, role);
        const group = holders[0]?.groupIds?.[0] ?? null;
        const members = group == null ? [] : shapes.filter((e) => e.groupIds?.[0] === group);
        return { holders, group, members };
    };
    const g = { lanes: grid("lanes"), table: grid("table"), answer: grid("answer") };
    c.eq("one holder for the lane board, the table and the answer box", [g.lanes.holders.length, g.table.holders.length, g.answer.holders.length], [1, 1, 1]);
    const groups = [g.lanes.group, g.table.group, g.answer.group];
    c.is("each grid is a group of its own", groups.every((x) => x != null) && new Set(groups).size === 3, groups);
    const grouped = new Set([...g.lanes.members, ...g.table.members, ...g.answer.members].map((e) => e.id));
    c.eq("nothing in the drawing is outside the three groups", shapes.filter((e) => !grouped.has(e.id)).map(describe), []);
    for (const key of ["lanes", "table", "answer"]) {
        c.eq(`the ${key}'s group holds the parts, each with its role`, countRoles(g[key].members), ROLE_COUNTS[key]);
    }
    c.eq("the lane board's holder says its columns", g.lanes.holders[0]?.customData?.columns, LANES.columns);

    // --- the lane board: words, kinds and fills, arrows
    const wordsAt = (role, l, k) => textOf(live.find((e) => e.type === "text" && roleOf(e) === role && e.customData.lane === l && (k == null || e.customData.card === k)));
    c.eq("the lane titles", LANES.lanes.map((_, i) => wordsAt("lane-title", i + 1)), LANES.lanes.map((l) => folded(l.title)));
    c.eq(
        "the cards' title, status and detail, the Vietnamese title kept",
        CARDS.map((w) => ["card-title", "card-status", "card-detail"].map((r) => wordsAt(r, w.lane, w.card))),
        CARDS.map((w) => [folded(w.title), folded(w.status), folded(w.detail)])
    );
    c.eq(
        "each card's kind and fill: its kind's hex, and none for the card with no kind",
        sortedRows(byRole(live, "card").map((e) => [e.customData.lane, e.customData.card, e.customData.kind ?? null, e.backgroundColor])),
        sortedRows(CARDS.map((w) => [w.lane, w.card, w.kind ?? null, w.kind == null ? "transparent" : FILL[w.kind]]))
    );
    c.eq("all four kinds are on the board", [...new Set(byRole(live, "card").map((e) => e.customData.kind).filter(Boolean))].sort(), Object.keys(FILL).sort());
    const cardBox = (id) => {
        const w = CARDS.find((x) => x.id === id);
        return byRole(live, "card").find((e) => e.customData.lane === w?.lane && e.customData.card === w?.card);
    };
    c.eq(
        "the arrows are bound at both ends to their cards, the labelled one carrying its words",
        LANES.arrows.map((a) => {
            const arrow = byRole(live, "lane-arrow").find((x) => x.startBinding?.elementId === cardBox(a.from)?.id && x.endBinding?.elementId === cardBox(a.to)?.id);
            return arrow == null ? null : [a.from, a.to, arrow.type, boundTextOf(live, arrow.id) == null ? null : textOf(boundTextOf(live, arrow.id))];
        }),
        LANES.arrows.map((a) => [a.from, a.to, "arrow", a.label ?? null])
    );

    // --- sizes: every text in its card, every card in its lane, 200-320 wide, a lane's cards and a column's lanes one width, a
    // row's lanes one height, the second row under the first
    const laneBox = (n) => byRole(live, "lane").find((e) => e.customData.lane === n);
    const outside = [];
    for (const t of live.filter((e) => e.type === "text" && e.containerId == null)) {
        const inCard = ["card-title", "card-status", "card-detail"].includes(roleOf(t));
        const home = inCard ? byRole(live, "card").find((e) => e.customData.lane === t.customData.lane && e.customData.card === t.customData.card) : roleOf(t) === "lane-title" ? laneBox(t.customData.lane) : null;
        if ((inCard || roleOf(t) === "lane-title") && !within(t, home)) outside.push(describe(t));
    }
    for (const card of byRole(live, "card")) {
        if (!within(card, laneBox(card.customData.lane))) outside.push(describe(card));
    }
    c.eq("every card's words lie in its card and every card in its lane", outside, []);
    const widths = byRole(live, "card").map((e) => e.width);
    c.is("every card is 200 to 320 wide", widths.every((w) => w >= 199.5 && w <= 320.5), widths.map(round1));
    c.eq(
        "the cards of a lane share one width, and so do the lanes of a column",
        [1, 2, 3, 4, 5].map((n) => [...new Set(byRole(live, "card").filter((e) => e.customData.lane === n).map((e) => round1(e.width)))].length <= 1),
        [true, true, true, true, true]
    );
    const [l1, l2, l3, l4, l5] = [1, 2, 3, 4, 5].map(laneBox);
    c.eq("the lanes of a column share a width (1 and 4, 2 and 5)", [round1(l1?.width) === round1(l4?.width), round1(l2?.width) === round1(l5?.width)], [true, true]);
    c.eq(
        "the lanes of a row share a height (1, 2 and 3; 4 and 5)",
        [new Set([l1, l2, l3].map((e) => round1(e?.height))).size, new Set([l4, l5].map((e) => round1(e?.height))).size],
        [1, 1]
    );
    c.is(
        "five lanes lie over two grid rows: three on the first, two under the first two",
        [l1, l2, l3, l4, l5].every((e) => e != null) && l1.y === l2.y && l2.y === l3.y && l4.y === l5.y && l4.y > l1.y && l4.x === l1.x && l5.x === l2.x,
        [l1, l2, l3, l4, l5].map((e) => e && [round1(e.x), round1(e.y)])
    );
    const gaps = gapsOf(live);
    c.eq("the gaps: 24 between neighbours, 64 where an arrow runs, 144 where it has a label", gaps, WANT_GAPS);

    // --- the table: a header row filled #dee2e6, a filled cell, a filled row, a line under every row but the last
    const holder = g.table.holders[0];
    const cells = byRole(live, "cell");
    c.eq(
        "the cells' words by row and column, the header row 0",
        sortedRows(cells.map((e) => [e.customData.row, e.customData.col, textOf(e)])),
        sortedRows([TABLE.columns.map((w, j) => [0, j + 1, w]), ...TABLE.rows.map((r, i) => r.map((w, j) => [i + 1, j + 1, w]))].flat())
    );
    c.eq("the header row is filled #dee2e6", byRole(live, "table-header").map((e) => e.backgroundColor), [HEADER_FILL]);
    const fillCell = byRole(live, "cell-fill").find((e) => e.customData.row === 2 && e.customData.col === 2);
    const fillRow = byRole(live, "cell-fill").find((e) => e.customData.row === 3 && e.customData.col == null);
    c.eq("a filled cell: its kind's hex and kind", [fillCell?.backgroundColor, fillCell?.customData?.kind], [FILL.done, "done"]);
    c.eq("a filled row: its kind's hex and kind", [fillRow?.backgroundColor, fillRow?.customData?.kind], [FILL.bad, "bad"]);
    c.is(
        "the filled row spans the table and the filled cell is one column of it",
        holder != null && fillRow != null && fillCell != null && near(fillRow.x, holder.x) && near(fillRow.width, holder.width) && fillCell.width < holder.width / 2,
        [holder && round1(holder.width), fillRow && round1(fillRow.width), fillCell && round1(fillCell.width)]
    );
    const lines = byRole(live, "table-line").map((e) => round1(e.y)).sort((a, b) => a - b);
    const rowTops = [...new Set(cells.map((e) => e.customData.row))].sort((a, b) => a - b);
    c.is(
        "a line under every row but the last, none under the last",
        lines.length === rowTops.length - 1 && holder != null && lines.every((y) => y > holder.y + 1 && y < holder.y + holder.height - 1),
        { lines, rows: rowTops.length, holder: holder && [round1(holder.y), round1(holder.height)] }
    );

    // --- the answer box: its question over it, 8 above the box, the hint in grey inside, 320 wide and at least 44 tall
    const box = g.answer.holders[0];
    const asked = byRole(live, "answer-question")[0];
    const hint = box == null ? null : boundTextOf(live, box.id);
    c.eq("the answer box keeps its question, its hint and an empty `sent`", [box?.customData?.question, box?.customData?.hint, box?.customData?.sent], [QUESTION, HINT, ""]);
    c.eq("the question's words", textOf(asked), QUESTION);
    c.eq("the box holds the hint, in grey", [hint && textOf(hint), hint?.strokeColor], [HINT, GREY]);
    c.is("the box is 320 wide and at least 44 tall", box != null && near(box.width, ANSWER.width) && box.height >= 43.5, box && [round1(box.width), round1(box.height)]);
    c.eq("the box stands 8 under its question", asked == null || box == null ? null : round1(box.y - (asked.y + asked.height)), 8);

    return { gaps, cards: CARDS.length, members: Object.fromEntries(Object.entries(g).map(([k, v]) => [k, v.members.length])) };
}
const near = (a, b, tol = 1) => typeof a === "number" && typeof b === "number" && Math.abs(a - b) <= tol;

// the Be Vietnam Pro file the app serves as Liberation Sans: the committed file's size, which the page's fetch must equal
const cleanFaceBytes = () => {
    try {
        return statSync(new URL("../../frontend/tauri/excalidraw-fonts/BeVietnamPro/be-vietnam-pro-400-normal.woff2", import.meta.url)).size;
    } catch {
        return null;
    }
};

export default function (kit) {
    const { waveService, polishNap, ahReload, GRID_KEY, GRID_EMPTY } = kit;
    const { makeTab, closeTabs } = AC.tabFixtures({ waveService });
    // the keys the run changes: the grid and the agent surface as the other board scenarios keep them, the bubbles of the
    // boards, what each drawing's dot and new shapes hold, and the board's theme (the sun or moon on the canvas)
    const LS_KEYS = [
        GRID_KEY,
        "agent.chatmode",
        "agent.openboards",
        "agent.gridSizes",
        "agent.tree.folded",
        "agent.rail.visible",
        "board.bubbles",
        "board.tree.hidden",
        "board.unread",
        "board.newshapes",
        "boards.theme",
    ];

    // a record's time: real time, strictly after the one before, so the transcript reads in the order it was written
    const stamp = (ctx) => {
        ctx.last = Math.max((ctx.last ?? 0) + 1, Date.now());
        return { cwd: ctx.dir, ts: new Date(ctx.last).toISOString() };
    };
    const append = (ctx, ...lines) => appendFileSync(ctx.transcript, lines.join("\n") + "\n");

    const scenario = {
        name: NAME,
        surface: "agent",

        async arrange(h) {
            const ctx = { prev: {}, dir: mkdtempSync(join(tmpdir(), "verify-board-clean-look-")) };
            let at = "reading the keys";
            try {
                for (const k of LS_KEYS) ctx.prev[k] = await h.ev(`localStorage.getItem(${q(k)})`);

                at = "writing the transcript";
                const base = Date.now() - 3_600_000;
                const o = (sec) => ({ cwd: ctx.dir, ts: new Date(base + sec * 1000).toISOString() });
                ctx.transcript = AC.writeTranscript(ctx.dir, SESSION, [
                    AC.userText("how are the thesis experiments going? draw it", o(0)),
                    AC.assistantText("I'll put them on a status board.", o(2)),
                    AC.assistantText("Drawn. Tell me what to change.", o(8)),
                ]);
                ctx.last = Date.now();

                at = "resetting the grid";
                await h.ev(`localStorage.setItem(${q(GRID_KEY)}, ${q(JSON.stringify(GRID_EMPTY))})`);
                for (const k of ["agent.chatmode", "agent.openboards", "board.bubbles", "board.tree.hidden", "board.unread", "board.newshapes", "boards.theme"]) {
                    await h.ev(`localStorage.removeItem(${q(k)})`);
                }
                if (!(await ahReload(h))) throw new Error("the page did not come back after the reload");
                await h.goto("agent");

                at = "making the tab";
                ctx.agent = await makeTab(h, ctx, { label: PROJECT, blockMeta: { view: "term", "agent:transcriptpath": ctx.transcript } });

                at = "setting the roster";
                await AC.setRoster(h, [
                    {
                        project: PROJECT,
                        task: "",
                        agent: "claude",
                        model: "opus",
                        state: "idle",
                        idleSince: Date.now() - 60_000,
                        usage: { contextpct: 12 },
                        id: ctx.agent.tabId,
                        name: AGENT_TITLE,
                        blockId: ctx.agent.blockId,
                        transcriptPath: ctx.transcript,
                    },
                ]);

                at = "stubbing the board commands";
                await installBoardStubs(h);
                await putBoard(h, {
                    id: BOARD_ID,
                    name: BOARD_NAME,
                    project: PROJECT,
                    agent: { tabid: ctx.agent.tabId, title: AGENT_TITLE },
                    elements: [],
                });
            } catch (e) {
                ctx.arrangeError = `${at}: ${String(e?.message ?? e)}`;
            }
            return ctx;
        },

        async assert(h, ctx) {
            const steps = [];
            // ok is a boolean, or a checks() list (checks.mjs): its verdict, and its named conditions for the report
            const rec = (step, ok, detail) => {
                const c = typeof ok === "object" && ok != null ? ok : null;
                steps.push({
                    step,
                    ok: c ? c.ok : !!ok,
                    detail: typeof detail === "string" ? detail : JSON.stringify(detail),
                    ...(c ? { checks: c.list } : {}),
                });
            };
            if (ctx.arrangeError != null) {
                rec("0. the fixture agent and the stubbed board", false, ctx.arrangeError);
                return steps;
            }
            const A = ctx.agent.tabId;
            // a step that throws is a failed step, not the end of the run
            const run = async (name, fn) => {
                try {
                    await fn(name);
                } catch (e) {
                    rec(name, false, `the step threw: ${String(e?.message ?? e)}`);
                }
            };
            const shot = async (name) => {
                try {
                    await h.shot(`cdp-shots/${NAME}-${name}.png`);
                } catch (e) {
                    console.error(`${NAME}: the shot ${name} failed: ${e?.message ?? e}`);
                }
            };
            const until = async (fn, ms = WAIT_MS) => {
                for (let waited = 0; waited < ms; waited += 250) {
                    if (await fn()) return true;
                    await polishNap(250);
                }
                return false;
            };
            await h.cdp("Emulation.setFocusEmulationEnabled", { enabled: true });

            const STAGE = `[data-board-stage="${KEY}"] [data-board-cell="${BOARD_ID}"]`;
            const CANVAS = `${STAGE} [data-board-canvas="${BOARD_ID}"]`;
            const LAYER = `document.querySelector('[data-agent-chat="${A}"]')`;
            const chip = (id) => `${STAGE} [data-board-drawings] [data-board-drawing="${id}"]`;
            const rowOf = (turnId) => `${STAGE} [data-board-history-row="${turnId}"]`;
            const count = (sel) => h.ev(`document.querySelectorAll(${q(sel)}).length`);
            const click = (sel) => h.ev(`(() => { const el = document.querySelector(${q(sel)}); if (!el) return false; el.click(); return true; })()`);
            const park = () => h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: 5 });

            // --- the board on the stage, its drawings and its file
            const openBoardOn = () =>
                AC.agentPage(
                    h,
                    `const S = await mod("app/view/boards/boardsplitstore.ts");
                    S.openBoard(agentsModel(), ${q(A)}, ${q(PROJECT)}, ${q(BOARD_ID)});
                    return true;`
                );
            const closeSplit = () =>
                AC.agentPage(
                    h,
                    `const S = await mod("app/view/boards/boardsplitstore.ts");
                    for (const b of [...globalStore.get((await mod("app/view/boards/boardentries.ts")).openBoardsAtom).values()]) S.closeBoard(agentsModel(), b);
                    return await until(() => document.querySelector("[data-board-cell]") == null, 5000);`
                );
            // the chat window of the bubble in focus opens as a board shows and floats over the canvas's lower right: folded, the
            // board is all that is under a real pointer
            const foldWindows = async () => {
                await until(async () => (await count(`[data-cell-look="window"]`)) > 0, 3000);
                await AC.agentPage(
                    h,
                    `const C = await mod("app/view/agents/chatbubblestore.ts");
                    globalStore.set(C.bubbleOpenAtom, new Set());
                    return true;`
                );
                await polishNap(150);
            };
            const canvasReady = () => until(() => h.ev(`document.querySelector(${q(CANVAS)})?.dataset.boardReady === "true"`));
            const inView = () => h.ev(`document.querySelector(${q(CANVAS)})?.getAttribute("data-board-in-view") ?? null`);
            // the view as Excalidraw holds it now: [zoom, scrollX, scrollY], null before the canvas has an app
            const viewNow = () => canvasPage(`const s = app()?.state; return s == null ? null : [s.zoom.value, s.scrollX, s.scrollY];`);
            // waits until the view has stopped moving: two reads about 100 ms apart are equal, within the usual deadline. The
            // chip's ease to the whole drawing (MOTION.durMacro, 360 ms) runs on after `data-board-in-view` says the drawing
            // is in, and it undoes a focusOn made right after it
            const viewStill = () =>
                until(async () => {
                    const a = await viewNow();
                    await polishNap(100);
                    const b = await viewNow();
                    return a != null && JSON.stringify(a) === JSON.stringify(b);
                });
            const showDrawing = async (id) => {
                await click(chip(id));
                const shown = await until(async () => (await inView()) === id, 6000);
                await viewStill();
                return shown;
            };
            const fileElements = async () => (await boardFile(h, BOARD_ID))?.elements ?? [];
            const frameNamed = (els, title) => els.find((e) => e.type === "frame" && !e.isDeleted && e.name === title) ?? null;
            // a drawing's live elements: its shapes and their bound text
            const drawingOf = (els, frameId) => {
                const live = els.filter((e) => !e.isDeleted);
                const inside = new Set(live.filter((e) => e.frameId === frameId).map((e) => e.id));
                return live.filter((e) => inside.has(e.id) || (e.type === "text" && inside.has(e.containerId)));
            };
            const drawingNow = async (frameId) => drawingOf(await fileElements(), frameId);
            // the rule, run by the board's own module in the page on the elements as they landed
            const overlapsOf = async (els) => {
                const pairs = await AC.agentPage(h, `const L = await mod("app/view/boards/boardlayout.ts"); return L.textOverlaps(${q(els)});`);
                const by = new Map(els.map((e) => [e.id, e]));
                return pairs.map(([a, b]) => [by.has(a) ? describe(by.get(a)) : a, by.has(b) ? describe(by.get(b)) : b]);
            };

            // --- the drawer's answer to a running turn, left in the inbox and announced; waits for the applier's ack
            let turnN = 0;
            const land = async (body) => {
                const turnId = `t-clean-${++turnN}`;
                const answerId = `ans-${turnId}`;
                const now = Date.now();
                await putTurns(h, BOARD_ID, [
                    { id: turnId, ts: now - 5000, kind: "request", question: body.title ?? "draw it", context: "where the thesis experiments stand", state: "answering", startedts: now - 4000 },
                ]);
                await putAnswer(h, BOARD_ID, { id: answerId, turnid: turnId, ...body });
                await feedBoardUpdate(h, { project: PROJECT, boardid: BOARD_ID, what: "answer" });
                const ackOf = async () => (await boardCalls(h, "BoardAnswerAckCommand")).find((x) => x.answerid === answerId);
                const acked = await until(async () => (await ackOf()) != null);
                // the answering turn put the status line up, and the answered one takes it away
                await until(async () => (await count(`${STAGE} [data-board-status]`)) === 0, 4000);
                return { acked, ack: await ackOf() };
            };

            // --- Excalidraw's App instance off the canvas's React fiber: where a shape is on screen, and the view
            const APP = `
                const canvas = document.querySelector(${q(CANVAS)});
                const app = () => {
                    const el = canvas?.querySelector(".excalidraw");
                    const key = el && Object.keys(el).find((k) => k.startsWith("__reactFiber$"));
                    for (let f = key ? el[key] : null; f != null; f = f.return) {
                        if (typeof f.stateNode?.updateScene === "function" && f.stateNode?.scene != null) return f.stateNode;
                    }
                    return null;
                };
                const sceneEl = (id) => app()?.scene.getNonDeletedElements().find((e) => e.id === id) ?? null;
                const onScreen = (id) => {
                    const a = app();
                    const el = sceneEl(id);
                    if (el == null) return null;
                    const s = a.state;
                    const z = s.zoom.value;
                    const l = (el.x + s.scrollX) * z + s.offsetLeft;
                    const t = (el.y + s.scrollY) * z + s.offsetTop;
                    return { l, t, r: l + el.width * z, b: t + el.height * z, zoom: z };
                };
            `;
            const canvasPage = (body) => boardPage(h, `${APP} ${body}`);
            const onScreenOf = (id) => canvasPage(`return onScreen(${q(id)});`);
            // the view moved to hold these shapes, at a size the words read at, with no ease, once the view holds still (an ease
            // the board is still running would undo it)
            const focusOn = async (ids, factor = 0.8) => {
                await viewStill();
                return canvasPage(`
                    const a = app();
                    const els = ${q(ids)}.map(sceneEl).filter(Boolean);
                    if (a == null || els.length === 0) return false;
                    a.scrollToContent(els, { fitToViewport: true, viewportZoomFactor: ${factor}, animate: false });
                    await nap(500);
                    return true;`);
            };
            const themeNow = () => h.ev(`document.querySelector(${q(`${CANVAS} [data-board-theme]`)})?.getAttribute("data-board-theme") ?? null`);
            const excalidrawDark = () => h.ev(`document.querySelector(${q(`${CANVAS} .excalidraw`)})?.classList.contains("theme--dark") ?? null`);
            // the sun or moon on the canvas, pressed until the board shows the theme asked for
            const setTheme = async (want) => {
                for (let i = 0; i < 2 && (await themeNow()) !== want; i++) {
                    await click(`${CANVAS} [data-board-theme]`);
                    await until(async () => (await themeNow()) === want, 3000);
                }
                await polishNap(300);
                return (await themeNow()) === want;
            };

            // --- the ids the steps hand on: the clean drawing's frame, the pieces of it the later steps use
            const ids = { clean: null, lanes: null, answer: null, card: null, hand: null };

            // --- 0. the board opens
            let opened = false;
            let ready = false;
            await run("0. the board opens on the stage, empty, in the dark theme", async (name) => {
                await openBoardOn();
                opened = await until(async () => (await count(STAGE)) > 0);
                await foldWindows();
                ready = await canvasReady();
                const c = checks();
                c.is("the board is on the stage and its canvas is ready", opened && ready, { opened, ready });
                c.eq("the board starts in the dark theme (the app's default)", await themeNow(), "dark");
                c.eq("the board is a viewer (view mode)", await h.ev(`document.querySelector(${q(CANVAS)})?.getAttribute("data-board-view-mode") ?? null`), "true");
                rec(name, c, { opened, ready });
            });

            // --- 1. a new clean drawing lands
            await run("1. a clean drawing lands through the real applier: a lane board (5 lanes over two rows, 4 kinds and none, a Vietnamese title, two arrows), a table and an answer box, in family 9 at roughness 0, rounded, with the 24, 64 and 144 gaps and no text on another; the face is served and drawn", async (name) => {
                const light = await setTheme("light");
                const { acked, ack } = await land(CLEAN_ADD);
                const landed = await until(async () => frameNamed(await fileElements(), CLEAN_TITLE) != null);
                const els = await fileElements();
                const frame = frameNamed(els, CLEAN_TITLE);
                ids.clean = frame?.id ?? null;
                const drawing = frame == null ? [] : drawingOf(els, frame.id);
                ids.lanes = byRole(drawing, "lanes")[0]?.id ?? null;
                ids.answer = byRole(drawing, "answer")[0]?.id ?? null;
                ids.card = byRole(drawing, "card").find((e) => e.customData.lane === 1 && e.customData.card === 3)?.id ?? null;
                const overlaps = await overlapsOf(drawing);
                // the face: what the page's fetch of the file Excalidraw asks for returns, against the committed Be Vietnam Pro file, and
                // whether the canvas fetched it and has it loaded. `requested` is read before the fetch below adds its own entry
                const face = await boardPage(
                    h,
                    `await document.fonts.ready;
                    await nap(500);
                    const requested = fx.resources.filter((n) => n.includes("/excalidraw/fonts/Liberation/")).length;
                    const res = await fetch("/excalidraw/fonts/Liberation/LiberationSans-Regular.woff2");
                    const bytes = (await res.arrayBuffer()).byteLength;
                    const faces = [...document.fonts].filter((f) => /liberation/i.test(f.family));
                    return { ok: res.ok, type: res.headers.get("content-type"), bytes, requested, faces: faces.length, loaded: faces.filter((f) => f.status === "loaded").length };`
                );

                const c = checks();
                c.is("the theme is light", light, await themeNow());
                c.is("the answer landed and was acked with no error", acked && ack?.error == null && landed, { acked, error: ack?.error, landed });
                c.eq("the frame is marked clean", frame?.customData?.arcStyle, "clean");
                const read = landedChecks(drawing, c);
                c.eq("no text on another text or across an outline", overlaps, []);
                c.eq("the face is served: the file Excalidraw asks for is the committed Be Vietnam Pro file, byte for byte in size", [face.ok, face.type, face.bytes], [true, "font/woff2", cleanFaceBytes()]);
                c.is("the canvas fetched the face and has it loaded", face.requested > 0 && face.loaded > 0, face);

                // the picture: the whole drawing in view, then the lane board alone for What's new
                const shown = ids.clean != null && (await showDrawing(ids.clean));
                await park();
                await polishNap(600);
                await shot("1-light");
                let picture = null;
                if (ids.lanes != null) {
                    await focusOn([ids.lanes], 0.92);
                    await park();
                    picture = await (h.whatsnewShot?.(NAME, { selector: CANVAS }) ?? Promise.resolve(null)).catch((e) => ({ error: String(e?.message ?? e) }));
                }
                c.is("the drawing came into view", shown, shown);
                rec(name, c, { ...read, face, picture, overlaps });
            });

            // --- 2. the same drawing in the dark theme
            await run("2. the same drawing in the board's dark theme: the board is dark and the file holds the same colours", async (name) => {
                const before = JSON.stringify(sortedRows((await drawingNow(ids.clean)).map((e) => [e.id, e.backgroundColor, e.strokeColor])));
                const dark = await setTheme("dark");
                await showDrawing(ids.clean);
                await park();
                await polishNap(600);
                await shot("2-dark");
                const drawing = await drawingNow(ids.clean);
                const c = checks();
                c.is("the sun or moon says dark and Excalidraw drew its dark theme", dark && (await excalidrawDark()) === true, { theme: await themeNow(), dark: await excalidrawDark() });
                c.eq("the cards keep their hex in the file", sortedRows(byRole(drawing, "card").map((e) => [e.customData.lane, e.customData.card, e.backgroundColor])), sortedRows(CARDS.map((w) => [w.lane, w.card, w.kind == null ? "transparent" : FILL[w.kind]])));
                c.eq("no element's colours changed", JSON.stringify(sortedRows(drawing.map((e) => [e.id, e.backgroundColor, e.strokeColor]))), before);
                rec(name, c, { dark });
            });

            // --- 3. an edit with style clean restyles a hand-drawn drawing; a graph redraw lands clean
            await run("3. an edit with style clean on a hand-drawn drawing (a box, a caption, an icon) restyles the box and the caption, leaves the icon, marks the frame; a graph redraw of it with no style lands clean", async (name) => {
                const first = await land({ title: HAND_TITLE, add: handAdd() });
                await until(async () => frameNamed(await fileElements(), HAND_TITLE) != null);
                const els0 = await fileElements();
                const frame0 = frameNamed(els0, HAND_TITLE);
                ids.hand = frame0?.id ?? null;
                const hand = frame0 == null ? [] : drawingOf(els0, frame0.id);
                const boxOf = (d) => d.find((e) => e.type === "rectangle" && e.customData?.icon == null && boundTextOf(d, e.id) != null && textOf(boundTextOf(d, e.id)) === "Queue");
                const captionOf = (d) => d.find((e) => e.type === "text" && e.containerId == null && textOf(e).startsWith(CAPTION));
                const holder = hand.find((e) => e.customData?.icon === "bot");
                const iconGroup = holder?.groupIds?.[0] ?? null;
                const iconOf = (d) => d.filter((e) => iconGroup != null && e.groupIds?.includes(iconGroup));
                const look = (e) => [e.id, e.type, e.roughness, e.strokeWidth, e.fontFamily ?? null, e.roundness == null ? null : e.roundness.type, e.strokeColor];
                const iconBefore = iconOf(hand).map(look);
                const boxId = boxOf(hand)?.id ?? null;
                const capId = captionOf(hand)?.id ?? null;

                // the edit: the style, and the caption's words fixed in the same turn
                const edit = await land({ title: HAND_TITLE, drawingid: ids.hand, style: "clean", update: JSON.stringify([{ id: capId, text: CAPTION_2 }]) });
                const switched = await until(async () => (await drawingNow(ids.hand)).some((e) => e.type === "text" && textOf(e) === CAPTION_2));
                const els1 = await fileElements();
                const sw = drawingOf(els1, ids.hand);
                const swBox = sw.find((e) => e.id === boxId);
                const swCaption = sw.find((e) => e.id === capId);
                const swLabel = swBox == null ? null : boundTextOf(sw, swBox.id);
                const frame1 = els1.find((e) => e.id === ids.hand);
                const overlapsSwitched = await overlapsOf(sw);
                await showDrawing(ids.hand);
                await park();
                await polishNap(500);
                await shot("3-restyled");

                // the graph redraw, no style: the drawing's own (clean now)
                const redraw = await land({ title: HAND_TITLE, drawingid: ids.hand, graph: JSON.stringify(REDRAW) });
                const redrawn = await until(async () => (await drawingNow(ids.hand)).some((e) => e.type === "text" && textOf(e) === "Hàng đợi"));
                const els2 = await fileElements();
                const rd = drawingOf(els2, ids.hand);
                const frame2 = els2.find((e) => e.id === ids.hand);
                const overlapsRedrawn = await overlapsOf(rd);
                await showDrawing(ids.hand);
                await park();
                await polishNap(500);
                await shot("3-redrawn");

                const c = checks();
                c.is("the hand-drawn drawing landed, acked with no error", first.acked && first.ack?.error == null && frame0 != null && boxId != null && capId != null && holder != null, { acked: first.acked, error: first.ack?.error });
                c.is("as it landed it was hand-drawn: no style on its frame, the box at roughness 1", frame0?.customData?.arcStyle == null && boxOf(hand)?.roughness === 1, { style: frame0?.customData?.arcStyle, roughness: boxOf(hand)?.roughness });
                c.is("the edit landed and was acked with no error", edit.acked && edit.ack?.error == null && switched, { acked: edit.acked, error: edit.ack?.error, switched });
                c.eq("the frame is marked clean", frame1?.customData?.arcStyle, "clean");
                c.eq("the box is restyled: roughness 0, stroke 1, rounded", [swBox?.roughness, swBox?.strokeWidth, swBox?.roundness == null], [0, 1, false]);
                c.eq("the box's label is in family 9", swLabel?.fontFamily, CLEAN_FACE);
                c.eq("the caption is restyled: family 9, roughness 0, its new words", [swCaption?.fontFamily, swCaption?.roughness, swCaption == null ? null : textOf(swCaption)], [CLEAN_FACE, 0, CAPTION_2]);
                c.eq("the icon keeps its look: its strokes and its label, every one as they were", iconOf(sw).map(look), iconBefore);
                const strokes = iconOf(sw).filter((e) => e.id !== holder?.id && e.type !== "text");
                c.is(
                    "the icon's strokes are still hand-drawn (roughness 1, stroke 2) and its label is not in the clean face",
                    strokes.length > 0 && strokes.every((e) => e.roughness === 1 && e.strokeWidth === 2) && iconOf(sw).filter((e) => e.type === "text").every((e) => e.fontFamily !== CLEAN_FACE),
                    iconOf(sw).map(look)
                );
                c.eq("no text on another text or across an outline after the switch", overlapsSwitched, []);

                c.is("the graph redraw landed and was acked with no error", redraw.acked && redraw.ack?.error == null && redrawn, { acked: redraw.acked, error: redraw.ack?.error, redrawn });
                c.eq("the frame is still marked clean", frame2?.customData?.arcStyle, "clean");
                c.eq("the redraw is two boxes and an arrow with its label", [rd.filter((e) => e.type === "rectangle").length, rd.filter((e) => e.type === "arrow").length, rd.filter((e) => e.type === "text").map(textOf).sort()], [2, 1, ["Hàng đợi", "xử lý", "Đã xong"].sort()]);
                c.eq("the redraw is at roughness 0, no text left rough", rd.filter((e) => e.containerId == null && e.roughness !== 0).map(describe), []);
                c.eq("every box and arrow of the redraw is at stroke 1", rd.filter((e) => e.type !== "text" && e.strokeWidth !== 1).map(describe), []);
                c.eq("every rectangle of the redraw is rounded", rd.filter((e) => e.type === "rectangle" && e.roundness == null).map(describe), []);
                c.eq("every text of the redraw is family 9, the Vietnamese kept in it", [...new Set(rd.filter((e) => e.type === "text").map((e) => e.fontFamily))], [CLEAN_FACE]);
                c.eq("nothing of the hand-drawn drawing is left in the redraw (the box, the caption and the icon are gone)", rd.filter((e) => [boxId, capId, holder?.id].includes(e.id)).map(describe), []);
                c.eq("no text on another text or across an outline after the redraw", overlapsRedrawn, []);
                rec(name, c, { first: first.ack?.error, switched, handFace: HAND_FACE, iconBefore, redrawn });
            });

            // --- 4. an update gives a card a kind: its fill and kind change, nothing else
            await run("4. an edit whose update gives a card a kind (kind and backgroundColor, as Go rewrites it): the card's fill and customData.kind change, nothing else", async (name) => {
                const snap = (els) =>
                    Object.fromEntries(
                        els.map((e) => [
                            e.id,
                            {
                                type: e.type,
                                x: e.x,
                                y: e.y,
                                width: e.width,
                                height: e.height,
                                strokeColor: e.strokeColor,
                                backgroundColor: e.backgroundColor,
                                strokeWidth: e.strokeWidth,
                                roughness: e.roughness,
                                fontFamily: e.fontFamily ?? null,
                                text: e.type === "text" ? e.text : null,
                                containerId: e.containerId ?? null,
                                groupIds: e.groupIds,
                                customData: e.customData ?? null,
                                points: e.points ?? null,
                            },
                        ])
                    );
                const before = snap(await drawingNow(ids.clean));
                const was = before[ids.card];
                const body = { title: "Run 3 is done", drawingid: ids.clean, update: JSON.stringify([{ id: ids.card, kind: "done", backgroundColor: FILL.done }]) };
                const { acked, ack } = await land(body);
                const changed = await until(async () => (await drawingNow(ids.clean)).find((e) => e.id === ids.card)?.customData?.kind === "done");
                const after = snap(await drawingNow(ids.clean));
                const now = after[ids.card];
                const moved = Object.keys(after).filter((id) => id !== ids.card && JSON.stringify(after[id]) !== JSON.stringify(before[id]));
                const cardKeys = Object.keys({ ...was, ...now }).filter((k) => JSON.stringify(was?.[k]) !== JSON.stringify(now?.[k]));
                await showDrawing(ids.clean);
                await focusOn([ids.lanes], 0.92);
                await park();
                await shot("4-kind");

                const c = checks();
                c.is("the card was the waiting one with its hex", was?.customData?.kind === "waiting" && was.backgroundColor === FILL.waiting, [was?.customData, was?.backgroundColor]);
                c.is("the edit landed and was acked with no error", acked && ack?.error == null && changed, { acked, error: ack?.error, changed });
                c.eq("the card's fill is the done hex and its customData.kind is done", [now?.backgroundColor, now?.customData?.kind], [FILL.done, "done"]);
                c.eq("only the card's fill and customData changed on it", cardKeys.sort(), ["backgroundColor", "customData"]);
                c.eq("the rest of customData on the card is as it was (role, lane, card)", [now?.customData?.role, now?.customData?.lane, now?.customData?.card], [was?.customData?.role, was?.customData?.lane, was?.customData?.card]);
                c.eq("no other element of the drawing changed: words, places, colours, arrows", moved, []);
                c.eq("the drawing holds the same elements", Object.keys(after).sort(), Object.keys(before).sort());
                c.eq("the turn marked that card as changed, and added nothing", [ack?.marks?.changed ?? null, ack?.marks?.added ?? []], [[ids.card], []]);
                rec(name, c, { acked, error: ack?.error, cardKeys, moved });
            });

            // --- 5 and 6. the answer box's field
            const FIELD = (id) => `[data-board-answer-input="${id}"]`;
            const ERROR = "[data-board-answer-error]";
            const WYSIWYG = ".excalidraw-wysiwyg";
            // the field as the page shows it: its words, whether it has the caret, and where it is
            const fieldOf = (id) =>
                h.ev(`(() => {
                    const root = document.querySelector(${q(FIELD(id))});
                    if (!root) return null;
                    const el = root.matches("input, textarea") ? root : root.querySelector("input, textarea") ?? root;
                    const r = root.getBoundingClientRect();
                    return { value: el.value ?? el.textContent ?? "", focused: document.activeElement === el, tag: el.tagName, l: r.left, t: r.top, r: r.right, b: r.bottom };
                })()`);
            const errorOf = () =>
                h.ev(`(() => {
                    const el = document.querySelector(${q(ERROR)});
                    if (!el) return null;
                    const r = el.getBoundingClientRect();
                    return { text: (el.textContent ?? "").replace(/\\s+/g, " ").trim(), l: r.left, t: r.top, r: r.right, b: r.bottom };
                })()`);
            const focusField = (id) =>
                h.ev(`(() => {
                    const root = document.querySelector(${q(FIELD(id))});
                    const el = root?.matches("input, textarea") ? root : root?.querySelector("input, textarea") ?? root;
                    if (!el) return false;
                    el.focus();
                    return true;
                })()`);
            const selectField = (id) =>
                h.ev(`(() => {
                    const root = document.querySelector(${q(FIELD(id))});
                    const el = root?.matches("input, textarea") ? root : root?.querySelector("input, textarea") ?? root;
                    if (!el) return false;
                    el.focus();
                    el.select?.();
                    return true;
                })()`);
            const key = async (k, text) => {
                const press = { key: k.key, code: k.code, windowsVirtualKeyCode: k.vk };
                await h.cdp("Input.dispatchKeyEvent", { type: text == null ? "rawKeyDown" : "keyDown", ...press, ...(text == null ? {} : { text }) });
                await h.cdp("Input.dispatchKeyEvent", { type: "keyUp", ...press });
                await polishNap(250);
            };
            const enter = () => key({ key: "Enter", code: "Enter", vk: 13 }, "\r");
            const backspace = () => key({ key: "Backspace", code: "Backspace", vk: 8 });
            // a real double-click at a point: two presses, the second with clickCount 2
            const dblclickAt = async (p) => {
                const [x, y] = [Math.round(p.x), Math.round(p.y)];
                await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
                for (const clickCount of [1, 2]) {
                    await h.cdp("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount });
                    await h.cdp("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount });
                }
                await polishNap(300);
            };
            // the answer box in the file, with its bound text and what it keeps
            const answerNow = async () => {
                const drawing = await drawingNow(ids.clean);
                const box = byRole(drawing, "answer")[0] ?? null;
                const words = box == null ? null : boundTextOf(drawing, box.id);
                return { box, words, text: words == null ? null : textOf(words), ink: words?.strokeColor ?? null, sent: box?.customData?.sent ?? null };
            };
            // the field opened by a double-click at the middle of the box (the box is where the view has it now). `at` is the
            // box's place read after the field opened, the one the field is compared with. With `probe`, the pointer goes onto
            // the box first and gets a beat to draw a part label if the page would, and the part labels on the page and the
            // view are read just before the double-click and once the field is open: what the zoomed-out open of step 5 checks
            const openField = async ({ probe = false } = {}) => {
                const was = await onScreenOf(ids.answer);
                if (was == null) return { opened: false, at: was };
                const p = { x: (was.l + was.r) / 2, y: (was.t + was.b) / 2 };
                let labels = null;
                let view0 = null;
                if (probe) {
                    await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: Math.round(p.x), y: Math.round(p.y) });
                    await polishNap(300);
                    labels = await count("[data-board-part-hover]");
                    view0 = await viewNow();
                }
                await dblclickAt(p);
                const opened = await until(async () => (await fieldOf(ids.answer)) != null, 4000);
                const view1 = probe ? await viewNow() : null;
                return { opened, at: await onScreenOf(ids.answer), labels, view0, view1 };
            };
            const sends = () => boardCalls(h, "BoardAnswerSendCommand");
            const answerTurns = () =>
                boardPage(h, `return structuredClone(fx.talks[${q(BOARD_ID)}].turns.filter((t) => t.kind === "answer"));`);

            await run("5. a double-click on the answer box, in view mode, opens its field over it and no Excalidraw text editor; 12 and Enter put 12 in dark ink and send one answer, `sent` becomes 12; opened again, Enter sends nothing; cleared, the hint comes back and nothing is sent", async (name) => {
                await setTheme("dark");
                // the first open is made with the whole drawing in view, zoomed out, where part labels show (boardparts.ts
                // READ_ZOOM 0.7, labels below 0.7 × 0.95): a label over the box took its double-click before the fix
                await showDrawing(ids.clean);
                await park();
                const sends0 = (await sends()).length;
                const viewMode = await h.ev(`document.querySelector(${q(CANVAS)})?.getAttribute("data-board-view-mode") ?? null`);
                const first = await openField({ probe: true });
                const zoom0 = first.view0?.[0] ?? null;
                const field0 = await fieldOf(ids.answer);
                const editor0 = await count(WYSIWYG);
                await focusField(ids.answer);
                await h.cdp("Input.insertText", { text: "12" });
                await polishNap(200);
                const typed = await fieldOf(ids.answer);
                await shot("5-field");
                await enter();
                const sent1 = await until(async () => (await sends()).length === sends0 + 1);
                const marked = await until(async () => (await answerNow()).sent === "12");
                await polishNap(400);
                const calls1 = (await sends()).slice(sends0);
                const now1 = await answerNow();
                const closed1 = await fieldOf(ids.answer);
                const turns1 = await answerTurns();
                await showDrawing(ids.clean);
                await focusOn([ids.answer], 0.5);
                await park();
                await shot("5-answered");

                // opened again, Enter on the words as they are: nothing goes
                const second = await openField();
                const field2 = await fieldOf(ids.answer);
                await focusField(ids.answer);
                await enter();
                await polishNap(800);
                const calls2 = (await sends()).length - sends0;
                const now2 = await answerNow();
                const closed2 = await fieldOf(ids.answer);

                // opened and cleared: the hint comes back in grey, nothing goes
                const third = await openField();
                await selectField(ids.answer);
                await backspace();
                const field3 = await fieldOf(ids.answer);
                await enter();
                await polishNap(800);
                const calls3 = (await sends()).length - sends0;
                const now3 = await answerNow();
                await shot("5-cleared");

                const c = checks();
                c.eq("the canvas is a viewer, as a board opens", viewMode, "true");
                c.is("the first open is made zoomed out, where the part labels show: the zoom is under 0.665", zoom0 != null && zoom0 < 0.7 * 0.95, zoom0);
                c.eq("no part label is on the page with the pointer on the box", first.labels, 0);
                c.is("a double-click opened the answer box's field", first.opened, first.at);
                c.is("the double-click left the view where it was: the same zoom and scroll before and after", first.view0 != null && JSON.stringify(first.view1) === JSON.stringify(first.view0), { before: first.view0, after: first.view1 });
                c.is("the field is over the box (the box as it is once the field is open)", field0 != null && first.at != null && field0.l < first.at.r && field0.r > first.at.l && field0.t < first.at.b && field0.b > first.at.t, { field: field0 && [field0.l, field0.t, field0.r, field0.b], box: first.at });
                c.eq("Excalidraw's own text editor did not open", editor0, 0);
                c.eq("the field took the typing: 12", typed?.value, "12");
                c.is("one answer went: the question and the words, from the box in its drawing", sent1 && calls1.length === 1, calls1.length);
                c.eq(
                    "the call carries the project, board, box, drawing, question and words",
                    calls1[0] == null ? null : { project: calls1[0].project, boardid: calls1[0].boardid, shapeid: calls1[0].shapeid, drawingid: calls1[0].drawingid, question: calls1[0].question, words: calls1[0].words },
                    { project: PROJECT, boardid: BOARD_ID, shapeid: ids.answer, drawingid: ids.clean, question: QUESTION, words: "12" }
                );
                c.eq("the box holds 12 in dark ink", [now1.text, now1.ink], ["12", INK]);
                c.is("`sent` became 12 once the call returned", marked && now1.sent === "12", now1.sent);
                c.is("the field closed on Enter", closed1 == null, closed1);
                c.eq("wavesrv's side: one answer turn, the words with the question it answers", turns1.map((t) => [t.question, t.answerto, t.selectedids]), [["12", QUESTION, [ids.answer]]]);
                c.is("opened again, the field holds the words as the box shows them", second.opened && field2?.value === "12", field2?.value);
                c.eq("Enter on the same words sends nothing and changes nothing", [calls2, now2.text, now2.sent, closed2 == null], [1, "12", "12", true]);
                c.is("opened once more, the field was cleared", third.opened && field3?.value === "", field3?.value);
                c.eq("cleared, the hint is back in grey", [now3.text, now3.ink], [HINT, GREY]);
                c.eq("and nothing was sent", calls3, 1);
                rec(name, c, { sends: [sends0, calls1.length, calls2, calls3], zoom: zoom0, labels: first.labels, view: [first.view0, first.view1], first: first.at, field: field0 && field0.tag, now1: [now1.text, now1.ink, now1.sent], now3: [now3.text, now3.ink, now3.sent] });
            });

            await run("6. a send that fails shows its reason under the box and leaves `sent`; the next commit of new words sends again and the line goes", async (name) => {
                const REASON = "the agent's tab could not be reached";
                await showDrawing(ids.clean);
                await focusOn([ids.answer], 0.5);
                await park();
                const sends0 = (await sends()).length;
                await failNextAnswer(h, REASON);
                const open1 = await openField();
                await selectField(ids.answer);
                await h.cdp("Input.insertText", { text: "15" });
                await polishNap(200);
                await enter();
                const tried = await until(async () => (await sends()).length === sends0 + 1);
                const shown = await until(async () => (await errorOf()) != null, 6000);
                await polishNap(300);
                const err = await errorOf();
                const where = await onScreenOf(ids.answer);
                const now1 = await answerNow();
                const turns1 = await answerTurns();
                await shot("6-error");

                // the next commit of new words
                const open2 = await openField();
                await selectField(ids.answer);
                await h.cdp("Input.insertText", { text: "16" });
                await polishNap(200);
                await enter();
                const sent2 = await until(async () => (await sends()).length === sends0 + 2);
                const marked = await until(async () => (await answerNow()).sent === "16");
                const gone = await until(async () => (await errorOf()) == null, 4000);
                const calls = (await sends()).slice(sends0);
                const now2 = await answerNow();
                const turns2 = await answerTurns();
                await showDrawing(ids.clean);
                await focusOn([ids.answer], 0.5);
                await park();
                await shot("6-resent");

                const c = checks();
                c.is("the field opened and the failing send was made", open1.opened && tried, { opened: open1.opened, tried });
                c.is("the reason shows on the board", shown && (err?.text ?? "").includes(REASON), err?.text);
                c.is("the line is under the box, not over it", err != null && where != null && err.t >= where.b - 4 && err.l < where.r && err.r > where.l, { err: err && [err.l, err.t, err.r, err.b], box: where });
                c.eq("`sent` stayed as it was", now1.sent, "12");
                c.eq("the box holds the words just typed, in dark ink", [now1.text, now1.ink], ["15", INK]);
                c.eq("a refused answer made no turn: the talk still holds the first answer only", turns1.map((t) => t.question), ["12"]);
                c.is("the second field opened and the new words went again", open2.opened && sent2, { opened: open2.opened, sent2 });
                c.eq("the second call carries the new words", calls.map((x) => [x.words, x.question, x.shapeid]), [["15", QUESTION, ids.answer], ["16", QUESTION, ids.answer]]);
                c.is("the error line went, and `sent` is 16", gone && marked && now2.sent === "16", { gone, marked, sent: now2.sent });
                c.eq("the talk holds the two answers that went through", turns2.map((t) => t.question), ["12", "16"]);
                rec(name, c, { sends: calls.map((x) => x.words), error: err?.text, sent: [now1.sent, now2.sent] });
            });

            // --- 7. the answer in Chat and in the board's History
            const WORDS = "12 runs a day, more on Fridays";
            const T_ANSWER = "t-answer-7";
            const T_ASK = "t-ask-7";
            // what the forwarder types into the agent for an answer turn (pkg/boardforward AnswerMarker)
            const ANSWER_MARKER = `[Answer on board "${BOARD_NAME}" · ${QUESTION} · turn ${T_ANSWER}]\n${WORDS}`;
            const REPLY = "Good: I'll size the queue for 20 a day.";
            const GONE = "the agent's tab is closed";

            await run("7a. the answer typed into the agent draws the answer chip over the words in Chat, with no marker line", async (name) => {
                await closeSplit();
                await AC.focusAgent(h, A);
                append(
                    ctx,
                    AC.userText(ANSWER_MARKER, stamp(ctx)),
                    AC.assistantText("Noted: 12 runs a day.", stamp(ctx)),
                    AC.userText("thanks", stamp(ctx)),
                    AC.assistantText("You're welcome.", stamp(ctx))
                );
                // each bubble of yours, with the answer chip right before it when it has one
                const bubbles = () =>
                    AC.agentPage(
                        h,
                        `return [...(${LAYER}?.querySelectorAll("[data-chat-you]") ?? [])].map((b) => {
                            const prev = b.previousElementSibling;
                            const mark = prev?.matches("[data-chat-board-chip-answer]") ? prev : prev?.querySelector("[data-chat-board-chip-answer]") ?? null;
                            return { text: flat(b), chip: mark == null ? null : flat(mark) };
                        });`
                    );
                const shown = await until(async () => (await bubbles()).some((b) => b.text.includes("thanks")));
                await AC.agentPage(h, `${LAYER}?.querySelector("[data-chat-board-chip-answer]")?.scrollIntoView({ block: "center" }); await nap(300); return true;`);
                await shot("7-chat-chip");
                const all = await bubbles();
                const mine = all.filter((b) => b.text.includes("runs a day"));
                const layerText = await AC.agentPage(h, `return flat(${LAYER});`);
                const c = checks();
                c.is("Chat shows the person's later messages", shown, all.map((b) => b.text));
                c.eq("one bubble holds the answer's words, with the chip answer on <board> · to <question>", mine.map((b) => [b.text.includes(WORDS), b.chip]), [[true, `answer on ${BOARD_NAME} · to ${QUESTION}`]]);
                // a bubble's text ends with its time ("thanksjust now"), so the message is found by how it starts
                c.eq("a message of yours has no chip", all.filter((b) => b.text.startsWith("thanks")).map((b) => b.chip), [null]);
                c.is("the marker line is in the transcript and nowhere on the page", !layerText.includes("[Answer on board") && !layerText.includes(`turn ${T_ANSWER}`), layerText.slice(-200));
                rec(name, c, { bubbles: all });
            });

            await run("7b. the board's History lists the answer turn as Answer: <question>, the words as its brief, by you: sent with no reply, replied (the reply its detail), agent gone (its reason); a forwarded question reads as before", async (name) => {
                await openBoardOn();
                const reopened = await until(async () => (await count(STAGE)) > 0);
                await foldWindows();
                const readyAgain = await canvasReady();
                const now = Date.now();
                // a question forwarded the old way: whatever its forward says, it reads "Sent to the agent"
                const ask = {
                    id: T_ASK,
                    ts: now - 600_000,
                    kind: "ask",
                    question: "why two stores?",
                    on: "wavesrv, SQLite",
                    state: "forwarded",
                    forward: { state: "replied", sentts: now - 590_000, reply: "They hold different lifetimes.", replyts: now - 580_000 },
                };
                const answer = (forward) => ({
                    id: T_ANSWER,
                    ts: now - 60_000,
                    kind: "answer",
                    question: WORDS,
                    answerto: QUESTION,
                    selectedids: [ids.answer],
                    drawingid: ids.clean,
                    state: "forwarded",
                    forward,
                });
                const talks = [
                    { name: "sent, no reply", turns: [ask, answer({ state: "sent", sentts: now - 50_000 })], want: "Sent to the agent · you" },
                    { name: "replied", turns: [ask, answer({ state: "replied", sentts: now - 50_000, reply: REPLY, replyts: now - 40_000 })], want: `Replied · you · ${REPLY}` },
                    { name: "agent gone", turns: [ask, answer({ state: "agentgone", reason: GONE })], want: `Not delivered · you · ${GONE}` },
                ];
                const menu = `${STAGE} [data-board-history-menu]`;
                const history = async (open) => {
                    if (((await count(menu)) > 0) !== open) await click(`${STAGE} [data-board-history]`);
                    return until(async () => ((await count(menu)) > 0) === open, 4000);
                };
                // a row as the menu draws it: its flat text and its tooltip
                const read = (turnId) =>
                    h.ev(`(() => {
                        const el = document.querySelector(${q(rowOf(turnId))});
                        return el == null ? null : { text: (el.textContent ?? "").replace(/\\s+/g, " ").trim(), tip: el.getAttribute("title") };
                    })()`);
                const after = (row, title) => {
                    const at = row == null ? -1 : row.text.indexOf(title);
                    return at < 0 ? null : row.text.slice(at + title.length);
                };
                const TITLE_ANSWER = `“Answer: ${QUESTION}”`;
                const TITLE_ASK = "“why two stores?”";
                const c = checks();
                c.is("the board reopened with its canvas ready", reopened && readyAgain, { reopened, readyAgain });
                const seen = [];
                for (const talk of talks) {
                    await putTurns(h, BOARD_ID, talk.turns);
                    await history(false);
                    const open = await history(true);
                    const rowA = await read(T_ANSWER);
                    const rowQ = await read(T_ASK);
                    if (talk.name === "replied") await shot("7-history-replied");
                    c.is(`${talk.name}: the History menu opened with both rows`, open && rowA != null && rowQ != null, { open, rowA, rowQ });
                    c.eq(`${talk.name}: the answer's row reads Answer: <question> by you, with its state and detail`, after(rowA, TITLE_ANSWER), talk.want);
                    c.eq(`${talk.name}: the words are the row's brief`, rowA?.tip, WORDS);
                    c.eq(`${talk.name}: the forwarded question reads as before: Sent to the agent, no reply shown`, after(rowQ, TITLE_ASK), "Sent to the agent · you");
                    seen.push({ name: talk.name, answer: rowA?.text ?? null, question: rowQ?.text ?? null });
                }
                await history(false);
                rec(name, c, seen);
            });

            return steps;
        },

        async teardown(h, ctx) {
            const step = async (what, fn) => {
                try {
                    await fn();
                } catch (e) {
                    console.error(`${NAME} teardown: ${what} failed: ${e?.message ?? e}`);
                }
            };
            await step("close the board splits", () =>
                AC.agentPage(
                    h,
                    `const S = await mod("app/view/boards/boardsplitstore.ts");
                    for (const b of [...globalStore.get((await mod("app/view/boards/boardentries.ts")).openBoardsAtom).values()]) S.closeBoard(agentsModel(), b);
                    const N = await mod("app/cockpit/notificationstore.ts");
                    globalStore.set(N.toastsAtom, []);
                    return true;`
                )
            );
            await step("restore the board commands", () => removeBoardStubs(h));
            await step("restore the roster", () => AC.restoreRoster(h));
            await step("close the fixture tab", () => closeTabs(h, ctx));
            await step("remove the transcript", () => rmSync(ctx.dir, { recursive: true, force: true }));
            await step("restore the keys", () =>
                h.ev(`(() => {
                    for (const [k, v] of Object.entries(${q(ctx.prev ?? {})})) {
                        if (v == null) localStorage.removeItem(k);
                        else localStorage.setItem(k, v);
                    }
                    return true;
                })()`)
            );
            await step("reload onto the live roster", () => ahReload(h));
            await step("go home", () => h.goto("cockpit"));
        },
    };

    return [scenario];
}
