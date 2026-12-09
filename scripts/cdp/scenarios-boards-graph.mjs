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
//   4. a graph with icon nodes (pkg/boarddrawer/icons.json: 3 icons, one in red, among 2 plain boxes) and an add icon with
//      the box that an add arrow joins to it land: each icon is a transparent holder that keeps customData.icon through the
//      conversion, with its strokes and its label in one group and the label below the strokes, every arrow that touches an
//      icon is bound to its holder, the red icon's strokes and label carry the red and the others do not, and textOverlaps
//      finds nothing
//
// One fixture claude agent over a real tab (no controller, so nothing runs) and a mock roster for it. The board commands
// are stubbed in the page (boards-fixtures.mjs): no real drawer runs. An answer is left in the fixture inbox and announced
// with board:update, so the real applier lands it on the open canvas, saves it to the fixture file and acks it.

import * as AC from "./agent-page-fixtures.mjs";
import {
    addIconSkeletons,
    boardCalls,
    boardFile,
    boxElements,
    feedBoardUpdate,
    iconElements,
    installBoardStubs,
    putAnswer,
    putBoard,
    putTurns,
    rectElement,
    removeBoardStubs,
} from "./boards-fixtures.mjs";
import { checks } from "./checks.mjs";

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
// step 4: the drawer's answer as Go sends it. A graph of 3 icon nodes (iconElements and iconGroup as pkg/boarddrawer/icon.go
// writes them, the red one with its strokeColor on its elements and on the node) and 2 plain ones; an add block beside it
// of a box, an add icon (Go's expansion of {"type":"icon"}) and the add arrow joining them. The ids the arrows bind are
// the nodes' own; a built answer, since the table is read when the step runs.
const RED = "#e03131";
const DEFAULT_STROKE = "#1e1e1e";
const iconGraph = () => ({
    direction: "TB",
    nodes: [
        { id: "api", label: "API gateway" },
        { id: "queue", label: "Job queue" },
        { id: "bot", label: "Worker agent", icon: "bot", iconElements: iconElements("bot"), iconGroup: "bot-5e1f0c2a" },
        { id: "db", label: "Orders database", icon: "database", iconElements: iconElements("database", { strokeColor: RED }), iconGroup: "db-7b3d9a41", strokeColor: RED },
        { id: "guard", label: "Policy check", icon: "shield-check", iconElements: iconElements("shield-check"), iconGroup: "guard-c40e18d6" },
    ],
    edges: [
        { from: "api", to: "queue", label: "enqueue" },
        { from: "queue", to: "bot", label: "pull" },
        { from: "bot", to: "db", label: "write" },
        { from: "bot", to: "guard" },
    ],
});
const iconAdd = () => [
    { type: "rectangle", id: "note", x: 0, y: 44, width: 140, height: 56, label: { text: "access log" } },
    ...addIconSkeletons({ id: "audit", name: "server", x: 230, y: 0, size: 96, label: "Log server" }),
    { type: "arrow", id: "note-to-audit", x: 140, y: 72, width: 90, height: 0, points: [[0, 0], [90, 0]], start: { id: "note" }, end: { id: "audit" } },
];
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
                // the saved file keeps live elements only (serializeBoard), so an old shape is gone when no live element has its id:
                // absent from the file, or still there marked deleted
                const stillLive = oldIds.filter((id) => els.some((e) => e.id === id && e.isDeleted !== true));
                const oldGone = oldIds.length > 0 && stillLive.length === 0;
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
                    { acked, error: ack?.error, landed, frameName: frame?.name, oldGone, stillLive, frames, shape, overlaps }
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

            await run("4. a graph with icon nodes and an add icon lands: the holders keep customData.icon and are transparent, each icon's strokes and label share its group, the label is below the strokes, every arrow touching an icon is bound to its holder, the red icon is red, and no text is on another", async (name) => {
                const { acked, ack } = await land({ title: "Icon nodes", graph: JSON.stringify(iconGraph()), add: JSON.stringify(iconAdd()) });
                const landed = await until(async () => frameNamed(await fileElements(), "Icon nodes") != null);
                const els = await fileElements();
                const frame = frameNamed(els, "Icon nodes");
                const drawing = frame == null ? [] : drawingOf(els, frame.id);
                const overlaps = await overlapsOf(drawing);
                const shown = frame != null && (await showDrawing(frame.id));
                await shot("icons");

                // a line's x, y is its first point: where it lies comes from its points, any other shape's from its box
                const boundsOf = (e) => {
                    const pts = e.type === "line" || e.type === "arrow" ? e.points : [[0, 0], [e.width, e.height]];
                    const xs = pts.map(([px]) => e.x + px);
                    const ys = pts.map(([, py]) => e.y + py);
                    return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
                };
                const holders = drawing.filter((e) => e.customData?.icon != null);
                const holderOf = (icon) => holders.find((e) => e.customData.icon === icon);
                // what a landed icon is: its holder, and the live elements that share the holder's own group
                const iconOf = (icon) => {
                    const holder = holderOf(icon);
                    if (holder == null) return null;
                    const group = holder.groupIds?.[0];
                    const members = drawing.filter((e) => e.id !== holder.id && e.groupIds?.includes(group));
                    const strokes = members.filter((e) => e.type !== "text");
                    const labels = members.filter((e) => e.type === "text");
                    const h = boundsOf(holder);
                    const inHolder = (b) => b.minX >= h.minX && b.maxX <= h.maxX && b.minY >= h.minY && b.maxY <= h.maxY;
                    return {
                        holder,
                        group,
                        strokes,
                        labels,
                        arrows: (holder.boundElements ?? []).filter((b) => b.type === "arrow").length,
                        groupedAlone: holder.groupIds?.length === 1,
                        inHolder: strokes.every((s) => inHolder(boundsOf(s))) && labels.every((t) => inHolder(boundsOf(t))),
                        labelBelow: labels.length === 1 && strokes.every((s) => boundsOf(s).maxY <= labels[0].y),
                        strokeColors: [...new Set(strokes.map((s) => s.strokeColor))],
                        labelColor: labels[0]?.strokeColor,
                        labelText: labels[0] == null ? null : (labels[0].originalText ?? labels[0].text).replace(/\s+/g, " ").trim(),
                    };
                };
                const nameOf = (id) => {
                    const e = drawing.find((d) => d.id === id);
                    return e?.customData?.icon ?? (e == null ? null : labelOf(drawing, id));
                };
                // an overlap's pair by what each is: an icon's name, a text's words, else its type
                const describe = (id) => {
                    const e = drawing.find((d) => d.id === id);
                    return e == null ? id : e.customData?.icon != null ? `holder:${e.customData.icon}` : e.type === "text" ? `text:${(e.originalText ?? e.text).replace(/\s+/g, " ").trim()}` : e.type;
                };
                const arrows = drawing.filter((e) => e.type === "arrow");
                const bound = arrows.map((a) => [nameOf(a.startBinding?.elementId), nameOf(a.endBinding?.elementId)]).sort((x, y) => JSON.stringify(x).localeCompare(JSON.stringify(y)));
                const icons = Object.fromEntries(["bot", "database", "shield-check", "server"].map((n) => [n, iconOf(n)]));
                const tableSize = (n) => iconElements(n).length;

                const c = checks();
                c.is("the drawing landed and was acked with no error", acked && ack?.error == null && landed && shown, { acked, error: ack?.error, landed, shown });
                c.eq("4 holders, each with its icon name", holders.map((e) => e.customData.icon).sort(), ["bot", "database", "server", "shield-check"]);
                for (const [n, icon] of Object.entries(icons)) {
                    if (icon == null) {
                        c.is(`${n}: the holder landed`, false);
                        continue;
                    }
                    c.eq(`${n}: the holder is a transparent rectangle`, [icon.holder.type, icon.holder.strokeColor, icon.holder.backgroundColor], ["rectangle", "transparent", "transparent"]);
                    c.eq(`${n}: one group, the holder's only`, icon.groupedAlone && icon.group != null, true);
                    c.eq(`${n}: the strokes and the one label share the group`, [icon.strokes.length, icon.labels.length], [tableSize(n), 1]);
                    c.is(`${n}: the strokes and the label lie inside the holder`, icon.inHolder);
                    c.is(`${n}: the label is below every stroke`, icon.labelBelow);
                }
                c.eq("the groups are four different ones", new Set(Object.values(icons).map((i) => i?.group)).size, 4);
                c.eq("the labels as written", Object.fromEntries(Object.entries(icons).map(([n, i]) => [n, i?.labelText])), { bot: "Worker agent", database: "Orders database", "shield-check": "Policy check", server: "Log server" });
                c.eq("5 arrows, each bound at both ends to a box or a holder", bound, [["API gateway", "Job queue"], ["Job queue", "bot"], ["access log", "server"], ["bot", "database"], ["bot", "shield-check"]].sort((x, y) => JSON.stringify(x).localeCompare(JSON.stringify(y))));
                c.eq("the holders hold their arrows (bot 3, database 1, shield-check 1, server 1)", Object.fromEntries(Object.entries(icons).map(([n, i]) => [n, i?.arrows])), { bot: 3, database: 1, "shield-check": 1, server: 1 });
                c.eq("the red icon's strokes and label are red", [icons.database?.strokeColors, icons.database?.labelColor], [[RED], RED]);
                c.eq("the others' strokes and labels keep the default stroke", ["bot", "shield-check", "server"].map((n) => [icons[n]?.strokeColors, icons[n]?.labelColor]), [[[DEFAULT_STROKE], DEFAULT_STROKE], [[DEFAULT_STROKE], DEFAULT_STROKE], [[DEFAULT_STROKE], DEFAULT_STROKE]]);
                c.eq("no text on another text or across an outline", overlaps.map(([a, b]) => [describe(a), describe(b)]), []);
                rec(name, c, { acked, error: ack?.error, landed, shown, icons: Object.fromEntries(Object.entries(icons).map(([n, i]) => [n, i == null ? null : { group: i.group, strokes: i.strokes.length, labels: i.labels.length, arrows: i.arrows, strokeColors: i.strokeColors, labelColor: i.labelColor, inHolder: i.inHolder, labelBelow: i.labelBelow }])), bound, overlaps: overlaps.map(([a, b]) => [describe(a), describe(b)]) });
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
