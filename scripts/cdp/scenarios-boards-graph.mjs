// Scenario `board-graph-layout`: the drawer answers with a graph (pkg/boarddrawer/graph.go) and the board lays it out
// itself (frontend/app/view/boards/boardlayout.ts), over text measured in the live Excalidraw, so no label lands on
// another.
//
//   1. a graph answer (the "Agent workers" lifecycle: 7 states, 10 labelled transitions with back-edges, a group) lands
//      as a new drawing on the open board: 7 labelled boxes, 10 labelled arrows bound at both ends, a dashed group box
//      with its title, and textOverlaps finds nothing on the landed drawing
//   2. an edit with a graph draws that drawing again: the frame keeps its id and title, every old shape is deleted,
//      the new layout (a retry state added) lands in it with no overlap, and the ack carried no error
//   3. a graph in Vietnamese lands in Nunito (the board's face for letters the hand-drawn fonts lack), measured in it:
//      every text of the drawing is Nunito and textOverlaps finds nothing
//
// One fixture claude agent over a real tab (no controller, so nothing runs) and a mock roster for it. The board commands
// are stubbed in the page (boards-fixtures.mjs): no real drawer runs. An answer is left in the fixture inbox and announced
// with board:update, so the real applier lands it on the open canvas, saves it to the fixture file and acks it.

import * as AC from "./agent-page-fixtures.mjs";
import {
    boardCalls,
    boardFile,
    boxElements,
    feedBoardUpdate,
    installBoardStubs,
    putAnswer,
    putBoard,
    putTurns,
    rectElement,
    removeBoardStubs,
} from "./boards-fixtures.mjs";

const NAME = "board-graph-layout";
const PROJECT = "board-graph-fx";
const BOARD_ID = "b0a6d0f1";
const BOARD_NAME = "workers";
const AGENT_TITLE = `claude · ${PROJECT}`;
const WAIT_MS = 15000;
const NUNITO = 6;

const q = JSON.stringify;

// one drawing already on the board, so the graph lands beside it as drawing 2
const OLD = "f-old";
const ELEMENTS = [
    ...boxElements("o-a", 30, 40, "scheduler").map((e) => ({ ...e, frameId: OLD })),
    rectElement(OLD, 0, 0, 260, 160, { type: "frame", name: "Scheduler", customData: { arcDrawing: 1 } }),
];

const STATES = ["idle", "admitted", "running", "blocked", "reviewing", "done", "failed"];
const EDGES = [
    ["idle", "admitted", "admit memory"],
    ["admitted", "running", "start"],
    ["running", "blocked", "wait on lock"],
    ["blocked", "running", "lock freed"],
    ["running", "reviewing", "submit"],
    ["reviewing", "done", "approve"],
    ["reviewing", "running", "reject"],
    ["running", "failed", "crash"],
    ["failed", "idle", "retry"],
    ["failed", "done", "give up"],
];
const POOL = ["running", "blocked", "reviewing"];
const lifecycle = (extra = { nodes: [], edges: [] }) => ({
    direction: "TB",
    nodes: [
        ...STATES.map((id) => ({ id, label: id, ...(POOL.includes(id) ? { group: "pool" } : {}) })),
        ...extra.nodes,
    ],
    edges: [...EDGES, ...extra.edges].map(([from, to, label]) => ({ from, to, label })),
    groups: [{ id: "pool", label: "worker pool" }],
});
const RETRY = { nodes: [{ id: "retrying", label: "retrying", shape: "ellipse" }], edges: [["failed", "retrying", "back off"], ["retrying", "admitted", "again"]] };
const VIET = {
    direction: "LR",
    nodes: [
        { id: "a", label: "Hàng đợi" },
        { id: "b", label: "Bộ xử lý", shape: "diamond" },
        { id: "c", label: "Kết quả đã lưu", shape: "ellipse" },
    ],
    edges: [
        { from: "a", to: "b", label: "lấy việc" },
        { from: "b", to: "c", label: "ghi kết quả" },
        { from: "b", to: "a", label: "thử lại" },
    ],
};

export default function (kit) {
    const { waveService, polishNap, ahReload, GRID_KEY, GRID_EMPTY } = kit;
    const { makeTab, closeTabs } = AC.tabFixtures({ waveService });
    const LS_KEYS = [GRID_KEY, "agent.chatmode", "agent.openboards", "agent.gridSizes", "agent.tree.folded", "agent.rail.visible", "board.bubbles"];

    const scenario = {
        name: NAME,
        surface: "agent",

        async arrange(h) {
            const ctx = { prev: {} };
            let at = "reading the keys";
            try {
                for (const k of LS_KEYS) ctx.prev[k] = await h.ev(`localStorage.getItem(${q(k)})`);

                at = "resetting the grid";
                await h.ev(`localStorage.setItem(${q(GRID_KEY)}, ${q(JSON.stringify(GRID_EMPTY))})`);
                await h.ev(`localStorage.removeItem("agent.chatmode")`);
                await h.ev(`localStorage.removeItem("agent.openboards")`);
                await h.ev(`localStorage.removeItem("board.bubbles")`);
                if (!(await ahReload(h))) throw new Error("the page did not come back after the reload");
                await h.goto("agent");

                at = "making the tab";
                ctx.agent = await makeTab(h, ctx, { label: PROJECT, blockMeta: { view: "term" } });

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
                    },
                ]);

                at = "stubbing the board commands";
                await installBoardStubs(h);
                await putBoard(h, {
                    id: BOARD_ID,
                    name: BOARD_NAME,
                    project: PROJECT,
                    agent: { tabid: ctx.agent.tabId, title: AGENT_TITLE },
                    elements: ELEMENTS,
                });
            } catch (e) {
                ctx.arrangeError = `${at}: ${String(e?.message ?? e)}`;
            }
            return ctx;
        },

        async assert(h, ctx) {
            const steps = [];
            const rec = (step, ok, detail) => steps.push({ step, ok: !!ok, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
            if (ctx.arrangeError != null) {
                rec("0. the fixture agent and the stubbed board", false, ctx.arrangeError);
                return steps;
            }
            const A = ctx.agent.tabId;
            const run = async (name, fn) => {
                try {
                    await fn(name);
                } catch (e) {
                    rec(name, false, `the step threw: ${String(e?.message ?? e)}`);
                }
            };
            const shot = async (name) => {
                try {
                    await h.shot(`cdp-shots/board-graph-layout-${name}.png`);
                } catch (e) {
                    console.error(`board-graph-layout: the shot ${name} failed: ${e?.message ?? e}`);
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

            const STAGE = `[data-board-stage="${PROJECT}/${BOARD_ID}"] [data-board-cell="${BOARD_ID}"]`;
            const CANVAS = `${STAGE} [data-board-canvas="${BOARD_ID}"]`;
            const chip = (id) => `${STAGE} [data-board-drawings] [data-board-drawing="${id}"]`;
            const click = (sel) => h.ev(`(() => { const el = document.querySelector(${q(sel)}); if (!el) return false; el.click(); return true; })()`);
            const openBoardOn = () =>
                AC.agentPage(
                    h,
                    `const S = await mod("app/view/boards/boardsplitstore.ts");
                    S.openBoard(agentsModel(), ${q(A)}, ${q(PROJECT)}, ${q(BOARD_ID)});
                    return true;`
                );
            const canvasReady = () => until(() => h.ev(`document.querySelector(${q(CANVAS)})?.dataset.boardReady === "true"`));
            const showDrawing = async (id) => {
                await click(chip(id));
                return until(async () => (await h.ev(`document.querySelector(${q(CANVAS)})?.getAttribute("data-board-in-view") ?? null`)) === id, 6000);
            };
            const fileElements = async () => (await boardFile(h, BOARD_ID))?.elements ?? [];
            const frameNamed = (els, name) => els.find((e) => e.type === "frame" && !e.isDeleted && e.name === name) ?? null;
            // a drawing's live elements: its shapes, their bound labels (whether or not a label names the frame) and none else
            const drawingOf = (els, frameId) => {
                const inside = new Set(els.filter((e) => !e.isDeleted && e.frameId === frameId).map((e) => e.id));
                return els.filter((e) => !e.isDeleted && (inside.has(e.id) || (e.type === "text" && inside.has(e.containerId))));
            };
            // the rule, run by the board's own module in the page on the elements as they landed
            const overlapsOf = (els) =>
                AC.agentPage(h, `const L = await mod("app/view/boards/boardlayout.ts"); return L.textOverlaps(${q(els)});`);
            const labelOf = (els, id) => {
                const t = els.find((e) => e.type === "text" && e.containerId === id && !e.isDeleted);
                return t == null ? null : (t.originalText ?? t.text).replace(/\s+/g, " ").trim();
            };
            // the shape of a laid-out drawing: its boxes by label, its arrows (labelled, bound both ends), its group boxes
            const shapeOf = (els) => {
                const boxes = els.filter((e) => ["rectangle", "ellipse", "diamond"].includes(e.type) && e.strokeStyle !== "dashed");
                const arrows = els.filter((e) => e.type === "arrow");
                return {
                    boxes: boxes.map((b) => labelOf(els, b.id)).sort(),
                    arrows: arrows.length,
                    labelledArrows: arrows.filter((a) => labelOf(els, a.id) != null).length,
                    boundArrows: arrows.filter((a) => a.startBinding?.elementId && a.endBinding?.elementId).length,
                    groups: els.filter((e) => e.type === "rectangle" && e.strokeStyle === "dashed").length,
                    freeText: els.filter((e) => e.type === "text" && e.containerId == null).map((e) => (e.originalText ?? e.text).replace(/\s+/g, " ").trim()),
                };
            };
            let turnN = 0;
            const land = async (body) => {
                const turnId = `t-graph-${++turnN}`;
                const answerId = `ans-${turnId}`;
                await putTurns(h, BOARD_ID, [{ id: turnId, ts: Date.now() - 5000, kind: "ask", question: "draw it", state: "answering", startedts: Date.now() - 4000 }]);
                await putAnswer(h, BOARD_ID, { id: answerId, turnid: turnId, ...body });
                await feedBoardUpdate(h, { project: PROJECT, boardid: BOARD_ID, what: "answer" });
                const ackOf = async () => (await boardCalls(h, "BoardAnswerAckCommand")).find((c) => c.answerid === answerId);
                const acked = await until(async () => (await ackOf()) != null);
                return { acked, ack: await ackOf() };
            };

            let workersId = null;
            await run("1. a graph answer lands as a new drawing: 7 labelled boxes, 10 labelled arrows bound at both ends, the group with its title, and no text on another", async (name) => {
                await openBoardOn();
                const ready = await canvasReady();
                const { acked, ack } = await land({ title: "Agent workers", graph: JSON.stringify(lifecycle()) });
                const landed = await until(async () => frameNamed(await fileElements(), "Agent workers") != null);
                const els = await fileElements();
                const frame = frameNamed(els, "Agent workers");
                workersId = frame?.id ?? null;
                const drawing = frame == null ? [] : drawingOf(els, frame.id);
                const shape = shapeOf(drawing);
                const overlaps = await overlapsOf(drawing);
                const shown = frame != null && (await showDrawing(frame.id));
                await shot("lifecycle");
                rec(
                    name,
                    ready &&
                        acked &&
                        ack?.error == null &&
                        landed &&
                        JSON.stringify(shape.boxes) === JSON.stringify([...STATES].sort()) &&
                        shape.arrows === 10 &&
                        shape.labelledArrows === 10 &&
                        shape.boundArrows === 10 &&
                        shape.groups === 1 &&
                        shape.freeText.includes("worker pool") &&
                        overlaps.length === 0 &&
                        shown,
                    { ready, acked, error: ack?.error, landed, shape, overlaps, shown }
                );
            });

            await run("2. an edit with a graph draws that drawing again: same frame and title, the old shapes gone, the new layout in it with no overlap", async (name) => {
                const before = await fileElements();
                const oldIds = workersId == null ? [] : drawingOf(before, workersId).map((e) => e.id);
                const { acked, ack } = await land({ title: "Agent workers, with retry", drawingid: workersId, graph: JSON.stringify(lifecycle(RETRY)) });
                const landed = await until(async () => (await fileElements()).some((e) => !e.isDeleted && e.type === "text" && (e.originalText ?? e.text) === "retrying"));
                const els = await fileElements();
                const frame = els.find((e) => e.id === workersId && !e.isDeleted);
                const drawing = frame == null ? [] : drawingOf(els, frame.id);
                const shape = shapeOf(drawing);
                const overlaps = await overlapsOf(drawing);
                const oldGone = oldIds.length > 0 && oldIds.every((id) => els.find((e) => e.id === id)?.isDeleted === true);
                const frames = els.filter((e) => e.type === "frame" && !e.isDeleted).map((e) => e.name).sort();
                await showDrawing(workersId);
                await shot("redrawn");
                rec(
                    name,
                    acked &&
                        ack?.error == null &&
                        landed &&
                        frame?.name === "Agent workers" &&
                        oldGone &&
                        JSON.stringify(frames) === JSON.stringify(["Agent workers", "Scheduler"]) &&
                        JSON.stringify(shape.boxes) === JSON.stringify([...STATES, "retrying"].sort()) &&
                        shape.labelledArrows === 12 &&
                        shape.boundArrows === 12 &&
                        overlaps.length === 0,
                    { acked, error: ack?.error, landed, frameName: frame?.name, oldGone, frames, shape, overlaps }
                );
            });

            await run("3. a graph in Vietnamese lands in Nunito, measured in it: every text of the drawing is Nunito and no text is on another", async (name) => {
                const { acked, ack } = await land({ title: "Hàng đợi việc", graph: JSON.stringify(VIET) });
                const landed = await until(async () => frameNamed(await fileElements(), "Hàng đợi việc") != null);
                const els = await fileElements();
                const frame = frameNamed(els, "Hàng đợi việc");
                const drawing = frame == null ? [] : drawingOf(els, frame.id);
                const faces = [...new Set(drawing.filter((e) => e.type === "text").map((e) => e.fontFamily))];
                const shape = shapeOf(drawing);
                const overlaps = await overlapsOf(drawing);
                if (frame != null) await showDrawing(frame.id);
                await shot("nunito");
                rec(
                    name,
                    acked &&
                        ack?.error == null &&
                        landed &&
                        JSON.stringify(faces) === JSON.stringify([NUNITO]) &&
                        shape.boxes.length === 3 &&
                        shape.labelledArrows === 3 &&
                        overlaps.length === 0,
                    { acked, error: ack?.error, landed, faces, shape, overlaps }
                );
            });

            return steps;
        },

        async teardown(h, ctx) {
            const step = async (what, fn) => {
                try {
                    await fn();
                } catch (e) {
                    console.error(`board-graph-layout teardown: ${what} failed: ${e?.message ?? e}`);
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
