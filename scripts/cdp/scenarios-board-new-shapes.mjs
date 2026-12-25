// Scenario `board-new-shapes`: where the drawer's new shapes landed (docs/superpowers/specs/2026-12-15-board-new-shapes-
// marks-design.md; boardnewshapes.ts keeps them, boardmarks.ts picks what to outline, boardpointerglow.tsx draws it,
// boardcanvas.tsx starts and clears it). When the drawer adds to or changes a drawing you have not seen, opening that
// drawing (or pressing the turn in the board's History) blinks the added and changed shapes once, then keeps an outline on
// each, tagged New or Changed, until you press, scroll, zoom or leave the drawing.
//
// One board, open on the stage: drawing 1 "Pipeline" (boxes A, B and C, an arrow A → B) and drawing 2 "Cache" (box X), both
// frames in the fixture file, drawing 2 in view. Its talk holds the turn that first drew drawing 1 (shapeids [A], and no
// `marks`: a turn from before the marks), the turn that made drawing 2 (`marks: {}`: it marked nothing), and, from step 1, the
// edit. Every turn a step presses carries the id of its drawing, since a History row is pressable only when its drawing is
// on the board.
//
//   1. an edit answer to drawing 1 (adds box N and an arrow C → N, changes B's label) lands on the open canvas through the
//      real applier: drawing 1's chip has the dot, `board.newshapes` holds N as added and B as changed, and nothing shows
//      while drawing 2 is in view. A press on drawing 1's chip: once its ease ends a blink appears, then exactly two outlines
//      remain, one holding N's box with a tag New and one holding B's with a tag Changed, none on the arrows; the dot is gone
//      and `board.newshapes` no longer holds drawing 1
//   2. the outlines stay while nothing is touched; a wheel on the canvas takes the outlines and tags away; picking drawing 2
//      and back to drawing 1 shows none again
//   3. History's press on the edit turn's row, from drawing 2: the canvas goes to drawing 1 and, after its ease, the same two
//      marks show (blink, New on N, Changed on B); picking drawing 2 clears them
//   4. a History press on the turn from before (shapeids [A], no marks) shows one outline around A and no tag; a press on the
//      turn that made drawing 2 (`marks: {}`) shows no outline
//   5. with prefers-reduced-motion emulated, step 3's press shows the outlines and tags with no blink at any time
//   6. a second board with 13 drawings, more than the strip has room for, drawing 8 in view: drawing 14 lands past the end of
//      the row, dot and all, and the strip shows "1 new →"; a press goes to it, its dot and the button gone. An edit of
//      drawing 1 from there shows "← 1 new", which goes back to it
//
// The marks are read from the pointer layer: an outline `[data-board-mark="<key>"]` (the key is the shape's id), its tag
// `[data-board-mark-tag]` (none on an untagged outline) and the blink `[data-board-mark-blink="<key>"]`. A blink lasts 1.6 s
// and a poll could miss a short one, so a MutationObserver on the stage records every one that is added.
//
// One fixture claude agent over a real tab (no controller, so nothing runs) and a mock roster for it. The board commands are
// stubbed in the page (boards-fixtures.mjs): no real drawer runs and wavesrv holds no board. An answer is left in the fixture
// inbox and announced with board:update, so the real applier lands it on the open canvas, saves it to the fixture file and
// acks it; the stubbed ack keeps the marks it carries on the turn, as wavesrv does, which is what History's press reads.

import * as AC from "./agent-page-fixtures.mjs";
import {
    boardCalls,
    boardFile,
    boardPage,
    boxElements,
    feedBoardUpdate,
    installBoardStubs,
    putAnswer,
    putBoard,
    putTurns,
    rectElement,
    removeBoardStubs,
} from "./boards-fixtures.mjs";
import { checks } from "./checks.mjs";

const NAME = "board-new-shapes";
const PROJECT = "board-new-shapes-fx";
const BOARD_ID = "b0a6e001";
const BOARD_NAME = "pipeline";
const AGENT_TITLE = `claude · ${PROJECT}`;
const KEY = `${PROJECT}/${BOARD_ID}`;
const WAIT_MS = 15000;

// the drawings (frames) and the shapes the fixture file holds
const D1 = "f-pipeline";
const D2 = "f-cache";
const BOX_A = "box-a";
const BOX_B = "box-b";
const BOX_C = "box-c";
const BOX_X = "box-x";
const ARROW_AB = "arrow-ab";

// the talk: the turn that first drew drawing 1 (from before the marks: its shapeids and nothing else), the turn that made
// drawing 2 (it marked nothing), and the edit the steps land
const T_OLD = "t-pipeline";
const T_CACHE = "t-cache";
const T_EDIT = "t-add-n";

// step 6's board: 13 drawings of one box each, with titles long enough that the row cannot show them all
const LONG_ID = "b0a6e002";
const LONG_NAME = "roadmap";
const LONG_COUNT = 13;
const longFrame = (n) => `f-long-${n}`;
const longBox = (n) => `box-long-${n}`;

const q = JSON.stringify;

// a labelled box or an arrow in a drawing's frame
const inFrame = (els, frameId) => els.map((e) => ({ ...e, frameId }));
const frame = (id, x, y, w, h, n, name) => rectElement(id, x, y, w, h, { type: "frame", name, customData: { arcDrawing: n } });
// a labelled box that an arrow is bound to: its rectangle also lists the arrow
const joined = (els, arrowId) => els.map((e, i) => (i === 0 ? { ...e, boundElements: [...e.boundElements, { type: "arrow", id: arrowId }] } : e));
const ELEMENTS = [
    ...inFrame(joined(boxElements(BOX_A, 40, 40, "Box A"), ARROW_AB), D1),
    ...inFrame(joined(boxElements(BOX_B, 300, 40, "Box B"), ARROW_AB), D1),
    ...inFrame(boxElements(BOX_C, 40, 180, "Box C"), D1),
    // A's right edge to B's left, bound at both ends
    {
        ...rectElement(ARROW_AB, 221, 75, 78, 0, { frameId: D1 }),
        type: "arrow",
        points: [[0, 0], [78, 0]],
        startBinding: { elementId: BOX_A, focus: 0, gap: 1 },
        endBinding: { elementId: BOX_B, focus: 0, gap: 1 },
        startArrowhead: null,
        endArrowhead: "arrow",
        elbowed: false,
    },
    frame(D1, 0, 0, 520, 300, 1, "Pipeline"),
    // Drawing 2 stands well right of drawing 1 (which ends at x 520). The drawing in view is the one covering most of the view
    // (drawingInView), and a fit shows the drawing at zoom 1 at most, with the canvas's whole width around it: at x 700 the
    // fit of drawing 2 still had most of drawing 1 in sight and drawing 1 was the one in view. At x 1600 neither drawing's fit
    // shows any of the other, at any canvas width up to 2000 px.
    ...inFrame(boxElements(BOX_X, 1640, 40, "Box X"), D2),
    frame(D2, 1600, 0, 260, 160, 2, "Cache"),
];

// far apart, as drawings 1 and 2 above, so a fit shows one drawing and no other
const LONG_ELEMENTS = Array.from({ length: LONG_COUNT }, (_, i) => i + 1).flatMap((n) => [
    ...inFrame(boxElements(longBox(n), n * 1600 + 40, 40, `Step ${n}`), longFrame(n)),
    frame(longFrame(n), n * 1600, 0, 260, 160, n, `Roadmap part ${n}, what it holds`),
]);

// the drawer's edit answer as Go sends it: N and an arrow into it added in drawing 1 (scene coordinates, below B and right of
// C), B's label changed. The arrow starts at C's right edge; a skeleton binds only to the shapes it comes with.
const EDIT = {
    drawingid: D1,
    title: "Add N after C",
    add: JSON.stringify([
        { type: "rectangle", id: "n", x: 300, y: 180, width: 180, height: 70, label: { text: "Box N" } },
        { type: "arrow", x: 220, y: 215, width: 80, height: 0, points: [[0, 0], [80, 0]], end: { id: "n" } },
    ]),
    update: JSON.stringify([{ id: BOX_B, label: "Box B2" }]),
};

const turnsBefore = (now) => [
    {
        id: T_OLD,
        ts: now - 900_000,
        kind: "request",
        question: "draw the pipeline",
        title: "Pipeline",
        state: "answered",
        added: 1,
        shapeids: [BOX_A],
        drawingid: D1,
        startedts: now - 900_000,
        answeredts: now - 890_000,
    },
    {
        id: T_CACHE,
        ts: now - 800_000,
        kind: "request",
        question: "draw the cache",
        title: "Cache",
        state: "answered",
        added: 1,
        shapeids: [BOX_X],
        marks: {},
        drawingid: D2,
        startedts: now - 800_000,
        answeredts: now - 790_000,
    },
];

// the outline stands off the shape (5 px, as the glow and the flash do) and holds it whole; a bound well past that is an
// outline around something else
const SLACK = 1;
const MAX_STAND_OFF = 14;
const holds = (outer, inner) =>
    outer != null &&
    inner != null &&
    ["l", "t"].every((k) => outer[k] <= inner[k] + SLACK && inner[k] - outer[k] <= MAX_STAND_OFF) &&
    ["r", "b"].every((k) => outer[k] >= inner[k] - SLACK && outer[k] - inner[k] <= MAX_STAND_OFF);
// a mark counts as drawn once it is not still fading in (its outline is accent at 70%, so 1 is not the bar)
const VISIBLE = 0.6;
// the tag of an outline: the one inside it or keyed as it is, else the one at its top-left corner (its bottom a little above it)
const tagOf = (mark, tags) =>
    tags.find((t) => t.inside === mark.key || t.key === mark.key) ??
    tags.find((t) => Math.abs(t.box.l - mark.box.l) <= 4 && t.box.b <= mark.box.t + 2 && t.box.b >= mark.box.t - 8) ??
    null;
const atTopLeft = (mark, tag) => tag != null && Math.abs(tag.box.l - mark.box.l) <= 4 && mark.box.t - tag.box.b >= -1 && mark.box.t - tag.box.b <= 6;
// n outlines are showing and each of them, with its tag, has faded in
const settled = (m, n) => m != null && m.marks.length === n && m.marks.every((x) => x.shown >= VISIBLE) && m.tags.every((t) => t.shown >= VISIBLE);
// the container of the bound text `text` in a file's elements, or null
const containerOf = (els, text) => els.find((e) => !e.isDeleted && e.type === "text" && e.containerId != null && (e.originalText ?? e.text) === text)?.containerId ?? null;

// prefers-reduced-motion on or off in the page. motion reads it from the media query's change event, which fires on the next
// frame, and the marks read it each time a new set arrives: the press that follows is the one it governs
const reduceMotion = async (h, on) => {
    await h.cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: on ? "reduce" : "" }] });
    return h.ev(`new Promise((resolve) => {
        const mq = matchMedia("(prefers-reduced-motion: reduce)");
        const t0 = performance.now();
        const poll = () => {
            if (mq.matches === ${on ? "true" : "false"}) requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)));
            else if (performance.now() - t0 > 2000) resolve(false);
            else requestAnimationFrame(poll);
        };
        poll();
    })`);
};

export default function (kit) {
    const { waveService, polishNap, ahReload, GRID_KEY, GRID_EMPTY } = kit;
    const { makeTab, closeTabs } = AC.tabFixtures({ waveService });
    // board.bubbles: which agents are bubbles of which board (saved), so the run starts with none and leaves none
    // board.unread and board.newshapes: the drawings not seen yet and the shapes waiting to be shown in them, so the run
    // starts with none and leaves the person's as they were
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
    ];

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
                for (const k of ["agent.chatmode", "agent.openboards", "board.bubbles", "board.tree.hidden", "board.unread", "board.newshapes"]) {
                    await h.ev(`localStorage.removeItem(${q(k)})`);
                }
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
                    turns: turnsBefore(Date.now()),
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
            const chip = (id) => `${STAGE} [data-board-drawings] [data-board-drawing="${id}"]`;
            const rowOf = (turnId) => `${STAGE} [data-board-history-row="${turnId}"]`;
            const count = (sel) => h.ev(`document.querySelectorAll(${q(sel)}).length`);
            const click = (sel) => h.ev(`(() => { const el = document.querySelector(${q(sel)}); if (!el) return false; el.click(); return true; })()`);
            const box = (sel) =>
                h.ev(`(() => {
                    const el = document.querySelector(${q(sel)});
                    if (!el) return null;
                    const b = el.getBoundingClientRect();
                    return { l: Math.round(b.left), t: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height) };
                })()`);

            // the board on the stage, as the tree's row opens it: its tie (A) becomes its bubble and the focus
            const openBoardOn = () =>
                AC.agentPage(
                    h,
                    `const S = await mod("app/view/boards/boardsplitstore.ts");
                    S.openBoard(agentsModel(), ${q(A)}, ${q(PROJECT)}, ${q(BOARD_ID)});
                    return true;`
                );
            // the chat window of the bubble in focus opens as a board shows and floats over the canvas's lower right: folded,
            // the board is all that is under a real pointer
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

            // Excalidraw's App instance off the canvas's React fiber, and a shape's box in client px as the canvas shows it now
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
                const onScreen = (id) => {
                    const a = app();
                    const el = a?.scene.getNonDeletedElements().find((e) => e.id === id);
                    if (el == null) return null;
                    const s = a.state;
                    const z = s.zoom.value;
                    const l = (el.x + s.scrollX) * z + s.offsetLeft;
                    const t = (el.y + s.scrollY) * z + s.offsetTop;
                    return { l, t, r: l + el.width * z, b: t + el.height * z };
                };
            `;
            const canvasPage = (body) => boardPage(h, `${APP} ${body}`);
            // what the pointer layer shows now (the outlines with their tags, the blinks) and, for each of `ids`, where that
            // shape is on screen: read in one go, so a move of the view cannot come between the two
            const marksNow = (ids = []) =>
                canvasPage(`
                    const layer = document.querySelector(${q(`${STAGE} [data-board-pointer-layer]`)});
                    const box = (el) => {
                        const r = el.getBoundingClientRect();
                        return { l: r.left, t: r.top, r: r.right, b: r.bottom };
                    };
                    // what the eye gets: the element's opacity times every ancestor's
                    const shown = (el) => {
                        let o = 1;
                        for (let n = el; n != null; n = n.parentElement) o *= Number(getComputedStyle(n).opacity);
                        return o;
                    };
                    const all = (sel) => [...(layer?.querySelectorAll(sel) ?? [])];
                    return {
                        inView: canvas?.getAttribute("data-board-in-view") ?? null,
                        layer: layer != null,
                        marks: all("[data-board-mark]").map((el) => ({ key: el.getAttribute("data-board-mark"), box: box(el), shown: shown(el) })),
                        tags: all("[data-board-mark-tag]").map((el) => ({
                            key: el.getAttribute("data-board-mark-tag") || null,
                            text: (el.textContent ?? "").trim(),
                            box: box(el),
                            shown: shown(el),
                            inside: el.closest("[data-board-mark]")?.getAttribute("data-board-mark") ?? null,
                        })),
                        blinks: all("[data-board-mark-blink]").map((el) => el.getAttribute("data-board-mark-blink")),
                        shapes: Object.fromEntries(${q(ids)}.map((id) => [id, onScreen(id)])),
                    };`);
            // every blink, outline and tag the stage adds from now on (a blink is over in 1.6 s: a poll can miss it)
            const watchMarks = () =>
                h.ev(`(() => {
                    window.__boardMarksWatch?.observer?.disconnect();
                    const stage = document.querySelector(${q(STAGE)});
                    if (stage == null) return false;
                    const w = { blink: [], outlines: [], tags: [], observer: null };
                    const see = (node) => {
                        if (!(node instanceof Element)) return;
                        for (const el of [node, ...node.querySelectorAll("[data-board-mark-blink], [data-board-mark], [data-board-mark-tag]")]) {
                            if (el.hasAttribute("data-board-mark-blink")) w.blink.push(el.getAttribute("data-board-mark-blink"));
                            if (el.hasAttribute("data-board-mark")) w.outlines.push(el.getAttribute("data-board-mark"));
                            if (el.hasAttribute("data-board-mark-tag")) w.tags.push((el.textContent ?? "").trim());
                        }
                    };
                    w.observer = new MutationObserver((list) => list.forEach((m) => m.addedNodes.forEach(see)));
                    w.observer.observe(stage, { childList: true, subtree: true });
                    window.__boardMarksWatch = w;
                    return true;
                })()`);
            const readWatch = () =>
                h.ev(`(() => {
                    const w = window.__boardMarksWatch;
                    return w == null ? null : { blink: [...w.blink], outlines: [...w.outlines], tags: [...w.tags] };
                })()`);

            const inView = async () => (await marksNow()).inView;
            // eased to a drawing by its chip in the strip's row, and waited for: the canvas publishes the drawing in view at the
            // end of an ease
            const showDrawing = async (id) => {
                await click(chip(id));
                return until(async () => (await inView()) === id, 6000);
            };
            const dotOn = (id) => count(`${chip(id)} [data-board-drawing-new]`);
            // what board.newshapes holds for this board, by drawing id ({} for none)
            const newShapes = async () => {
                const all = await h.ev(`(() => { try { return JSON.parse(localStorage.getItem("board.newshapes") ?? "{}") ?? {}; } catch { return {}; } })()`);
                return all?.[KEY] ?? {};
            };
            const fileElements = async () => (await boardFile(h, BOARD_ID))?.elements ?? [];
            const statusCount = () => count(`${STAGE} [data-board-status]`);

            // the drawer's answer to a running turn, left in the inbox and announced; waits for the applier's ack. The talk
            // holds the turns from before and the one the drawer is answering, which the stubbed ack turns into the edit's turn
            const land = async (turnId, body) => {
                const answerId = `ans-${turnId}`;
                const now = Date.now();
                await putTurns(h, BOARD_ID, [
                    ...turnsBefore(now),
                    { id: turnId, ts: now - 5000, kind: "request", question: "add N after C", title: body.title, drawingid: body.drawingid, state: "answering", startedts: now - 4000 },
                ]);
                await putAnswer(h, BOARD_ID, { id: answerId, turnid: turnId, ...body });
                await feedBoardUpdate(h, { project: PROJECT, boardid: BOARD_ID, what: "answer" });
                const ackOf = async () => (await boardCalls(h, "BoardAnswerAckCommand")).find((c) => c.answerid === answerId);
                const acked = await until(async () => (await ackOf()) != null);
                // the answering turn put the status line up, and the answered one takes it away: the canvas has its full
                // height back before a step measures where the view ended
                await until(async () => (await statusCount()) === 0, 4000);
                return { acked, ack: await ackOf() };
            };
            // History's menu on the board's cell, opened, and the row of `turnId` pressed (a press closes the menu)
            const pressRow = async (turnId) => {
                if ((await count(`${STAGE} [data-board-history-menu]`)) === 0) await click(`${STAGE} [data-board-history]`);
                const opened = await until(async () => (await count(`${STAGE} [data-board-history-menu]`)) > 0, 4000);
                const present = await until(async () => (await count(rowOf(turnId))) === 1, 4000);
                const enabled = await h.ev(`(() => { const el = document.querySelector(${q(rowOf(turnId))}); return el != null && !el.disabled; })()`);
                const pressed = enabled ? await click(rowOf(turnId)) : false;
                return { opened, present, enabled, pressed };
            };

            // the ids the edit gives: N's, and the arrows it added (the file has the shapes under the ids the landing made)
            const ids = { n: null, arrows: [] };
            // the two marks an edit leaves, read in `m` (marksNow of N and B): an outline holding N's box with a tag New, one
            // holding B's with a tag Changed, nothing on the arrows, and each tag at its outline's top-left
            const editMarks = (c, m) => {
                const outline = (id) => m.marks.find((x) => x.key === id) ?? null;
                const on = (id) => (outline(id) == null ? null : tagOf(outline(id), m.tags));
                c.eq("exactly two outlines: N's and B's, none on an arrow", m.marks.map((x) => x.key).sort(), [ids.n, BOX_B].sort());
                c.is("N's outline holds N's box", holds(outline(ids.n)?.box, m.shapes[ids.n]), { outline: outline(ids.n)?.box, shape: m.shapes[ids.n] });
                c.is("B's outline holds B's box", holds(outline(BOX_B)?.box, m.shapes[BOX_B]), { outline: outline(BOX_B)?.box, shape: m.shapes[BOX_B] });
                c.eq("the tag on N reads New", on(ids.n)?.text ?? null, "New");
                c.eq("the tag on B reads Changed", on(BOX_B)?.text ?? null, "Changed");
                c.eq("no tag but those two", m.tags.length, 2);
                c.is("each tag sits at its outline's top-left corner", [ids.n, BOX_B].every((id) => atTopLeft(outline(id), on(id))), m.tags.map((t) => t.box));
            };

            // --- the board opens, drawing 2 in view ---
            let opened = false;
            let ready = false;
            let onCache = false;
            await run("0. the board opens on the stage with drawing 2 in view", async (name) => {
                await openBoardOn();
                opened = await until(async () => (await box(STAGE)) != null);
                await foldWindows();
                ready = await canvasReady();
                onCache = await showDrawing(D2);
                const m = await marksNow();
                const c = checks();
                c.is("the board is on the stage and its canvas is ready", opened && ready, { opened, ready });
                c.eq("drawing 2 is in view", m.inView, D2);
                c.is("the pointer layer is there, drawing nothing", m.layer && m.marks.length === 0 && m.tags.length === 0, m);
                c.eq("no drawing has a dot", [await dotOn(D1), await dotOn(D2)], [0, 0]);
                c.eq("board.newshapes holds nothing", await newShapes(), {});
                rec(name, c, { opened, ready, onCache, inView: m.inView });
            });

            // --- 1. an edit lands on drawing 1 out of sight; opening it blinks, then outlines and tags ---
            await run("1. an edit lands on drawing 1 while drawing 2 is in view: the dot and board.newshapes (N added, B changed), nothing shown; pressing drawing 1's chip blinks, then two outlines, New on N and Changed on B", async (name) => {
                await watchMarks();
                const { acked, ack } = await land(T_EDIT, EDIT);
                const landed = await until(async () => {
                    const els = await fileElements();
                    return containerOf(els, "Box N") != null && containerOf(els, "Box B2") === BOX_B;
                });
                const els = await fileElements();
                ids.n = containerOf(els, "Box N");
                ids.arrows = els.filter((e) => !e.isDeleted && e.type === "arrow" && e.id !== ARROW_AB).map((e) => e.id);
                const dot = await until(async () => (await dotOn(D1)) === 1, 6000);
                const waiting = (await newShapes())[D1] ?? null;
                // a landing out of sight shows nothing, and nothing arms for drawing 2, which is the one in view
                await polishNap(900);
                const quiet = await marksNow();
                const quietWatch = await readWatch();

                await click(chip(D1));
                const arrived = await until(async () => (await inView()) === D1, 6000);
                const blinked = await until(async () => ((await readWatch())?.blink.length ?? 0) > 0);
                const drawn = await until(async () => settled(await marksNow([ids.n, BOX_B]), 2));
                await polishNap(400);
                const m = await marksNow([ids.n, BOX_B, BOX_A, BOX_C]);
                const watch = await readWatch();
                const entryGone = (await newShapes())[D1] == null;
                const dotGone = await until(async () => (await dotOn(D1)) === 0, 4000);
                await shot("1-new-shapes");

                const c = checks();
                c.is("the answer landed and was acked with no error", acked && ack?.error == null && landed, { acked, error: ack?.error, landed });
                c.is("the ack carried the landing's marks: N added, B changed", ids.n != null && ack?.marks?.added?.includes(ids.n) && ack?.marks?.changed?.includes(BOX_B) === true && !(ack?.marks?.added ?? []).includes(BOX_B), ack?.marks);
                c.is("drawing 1's chip has the dot", dot, await dotOn(D1));
                c.is(
                    "board.newshapes holds N added and B changed for drawing 1 (the other added shapes are its arrows)",
                    waiting != null &&
                        waiting.fresh !== true &&
                        waiting.added?.includes(ids.n) === true &&
                        waiting.added.every((id) => id === ids.n || ids.arrows.includes(id)) &&
                        waiting.changed?.length === 1 &&
                        waiting.changed[0] === BOX_B,
                    { waiting, n: ids.n, arrows: ids.arrows }
                );
                c.is("nothing showed while drawing 2 was in view", quiet.inView === D2 && quiet.marks.length === 0 && quiet.tags.length === 0 && quiet.blinks.length === 0 && quietWatch?.blink.length === 0 && quietWatch?.outlines.length === 0, { quiet, quietWatch });
                c.is("the press reached drawing 1", arrived, m.inView);
                c.is("a blink appeared once drawing 1 was in view", blinked, watch?.blink);
                c.is("the blinks were N's and B's, none on an arrow", (watch?.blink ?? []).length > 0 && (watch?.blink ?? []).every((k) => k === ids.n || k === BOX_B), watch?.blink);
                c.is("the outlines and tags came up", drawn, { marks: m.marks.length, tags: m.tags.length });
                editMarks(c, m);
                c.is("the dot is gone and board.newshapes no longer holds drawing 1", dotGone && entryGone, { dotGone, entry: (await newShapes())[D1] });
                rec(name, c, { ack: ack?.marks, waiting, marks: m.marks.map((x) => x.key), tags: m.tags.map((t) => t.text), blink: watch?.blink });
            });

            // --- 2. the marks wait for your input; a wheel takes them away, and leaving and coming back shows none ---
            await run("2. the outlines stay while nothing is touched; a wheel on the canvas takes outlines and tags away; picking drawing 2 and back to drawing 1 shows none again", async (name) => {
                await polishNap(1200);
                const idle = await marksNow();
                const canvasBox = await box(CANVAS);
                const at = { x: Math.round((canvasBox?.l ?? 0) + (canvasBox?.w ?? 0) / 2), y: Math.round((canvasBox?.t ?? 0) + (canvasBox?.h ?? 0) / 2) };
                await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: at.x, y: at.y });
                await h.cdp("Input.dispatchMouseEvent", { type: "mouseWheel", x: at.x, y: at.y, deltaX: 0, deltaY: 60 });
                const gone = await until(async () => {
                    const m = await marksNow();
                    return m.marks.length === 0 && m.tags.length === 0;
                }, 4000);
                const afterWheel = await marksNow();

                await watchMarks();
                const toCache = await showDrawing(D2);
                const toPipeline = await showDrawing(D1);
                // the 400 ms the canvas waits for a still view, and then some
                await polishNap(1400);
                const back = await marksNow();
                const watch = await readWatch();
                const dot = await dotOn(D1);
                const entry = (await newShapes())[D1] ?? null;

                const c = checks();
                c.is("the two outlines and their tags stayed while nothing was touched", settled(idle, 2) && idle.tags.length === 2, { marks: idle.marks.length, tags: idle.tags.length });
                c.is("a wheel on the canvas took the outlines and tags away", gone, { marks: afterWheel.marks.length, tags: afterWheel.tags.length });
                c.is("drawing 2 and back to drawing 1: both reached", toCache && toPipeline, { toCache, toPipeline });
                c.is("back on drawing 1 no outline, no tag, no blink showed, then or at any time", back.inView === D1 && back.marks.length === 0 && back.tags.length === 0 && back.blinks.length === 0 && watch?.outlines.length === 0 && watch?.blink.length === 0 && watch?.tags.length === 0, { back, watch });
                c.is("no dot and nothing waiting for drawing 1", dot === 0 && entry == null, { dot, entry });
                rec(name, c, { idle: idle.marks.length, afterWheel: afterWheel.marks.length, back: back.marks.length, watch });
            });

            // --- 3. History's press on the edit's turn shows the same two marks ---
            await run("3. History's press on the edit turn's row, from drawing 2: drawing 1 comes into view and, after its ease, the same two marks show (blink, New on N, Changed on B); picking drawing 2 clears them", async (name) => {
                const away = await showDrawing(D2);
                await polishNap(700);
                await watchMarks();
                const press = await pressRow(T_EDIT);
                const arrived = await until(async () => (await inView()) === D1, 6000);
                const blinked = await until(async () => ((await readWatch())?.blink.length ?? 0) > 0);
                const drawn = await until(async () => settled(await marksNow([ids.n, BOX_B]), 2));
                await polishNap(400);
                const m = await marksNow([ids.n, BOX_B]);
                const watch = await readWatch();
                const menuShut = (await count(`${STAGE} [data-board-history-menu]`)) === 0;
                await shot("3-history-press");
                await click(chip(D2));
                const cleared = await until(async () => {
                    const k = await marksNow();
                    return k.inView === D2 && k.marks.length === 0 && k.tags.length === 0;
                }, 4000);

                const c = checks();
                c.is("the canvas was on drawing 2 first", away, null);
                c.is("History's row for the edit was there and pressable, and the press went through", press.opened && press.present && press.enabled && press.pressed, press);
                c.is("the press closed the menu and the canvas went to drawing 1", menuShut && arrived, { menuShut, arrived, inView: m.inView });
                c.is("a blink appeared after the ease", blinked, watch?.blink);
                c.is("the outlines and tags came up", drawn, { marks: m.marks.length, tags: m.tags.length });
                editMarks(c, m);
                c.is("picking drawing 2 cleared them", cleared, null);
                rec(name, c, { press, marks: m.marks.map((x) => x.key), tags: m.tags.map((t) => t.text), blink: watch?.blink });
            });

            // --- 4. a turn from before marks its shapes with no tag; the turn that made a drawing marks nothing ---
            await run("4. a History press on the turn from before (shapeids [A], no marks) shows one outline around A and no tag; a press on the turn that made drawing 2 (marks {}) shows no outline", async (name) => {
                await watchMarks();
                const pressOld = await pressRow(T_OLD);
                const onPipeline = await until(async () => (await inView()) === D1, 6000);
                const drawn = await until(async () => settled(await marksNow([BOX_A]), 1));
                await polishNap(400);
                const m = await marksNow([BOX_A]);
                const watch = await readWatch();
                await shot("4-turn-from-before");

                await watchMarks();
                const pressCache = await pressRow(T_CACHE);
                const onCache = await until(async () => (await inView()) === D2, 6000);
                const cleared = await until(async () => {
                    const k = await marksNow();
                    return k.marks.length === 0 && k.tags.length === 0;
                }, 4000);
                // past the 400 ms of a still view and the ease, in case a mark is late
                await polishNap(1400);
                const none = await marksNow();
                const noneWatch = await readWatch();

                const c = checks();
                c.is("the old turn's row was pressed and the canvas went to drawing 1", pressOld.pressed && onPipeline, { pressOld, onPipeline });
                c.is("the outline came up", drawn, { marks: m.marks.length });
                c.eq("one outline, around A", m.marks.map((x) => x.key), [BOX_A]);
                c.is("it holds A's box", holds(m.marks[0]?.box, m.shapes[BOX_A]), { outline: m.marks[0]?.box, shape: m.shapes[BOX_A] });
                c.is("no tag: none drawn, and none was added at any time", m.tags.length === 0 && watch?.tags.length === 0, { tags: m.tags, added: watch?.tags });
                c.is("the press on the turn that made drawing 2 went through and the canvas went to drawing 2", pressCache.pressed && onCache, { pressCache, onCache });
                c.is("drawing 1's outline went with it", cleared, null);
                c.is("drawing 2 shows no outline and no tag, then or at any time after the press", none.inView === D2 && none.marks.length === 0 && none.tags.length === 0 && noneWatch?.outlines.length === 0 && noneWatch?.tags.length === 0 && noneWatch?.blink.length === 0, { none, noneWatch });
                rec(name, c, { old: m.marks.map((x) => x.key), tags: m.tags.length, afterCache: none.marks.length, noneWatch });
            });

            // --- 5. reduced motion: step 3's press, the marks at once, no blink ---
            await run("5. with prefers-reduced-motion emulated, step 3's press shows the outlines and tags and no blink at any time", async (name) => {
                let reduced = false;
                let result = null;
                try {
                    reduced = await reduceMotion(h, true);
                    const away = await showDrawing(D2);
                    await polishNap(700);
                    await watchMarks();
                    const press = await pressRow(T_EDIT);
                    const arrived = await until(async () => (await inView()) === D1, 6000);
                    const drawn = await until(async () => settled(await marksNow([ids.n, BOX_B]), 2));
                    await polishNap(400);
                    const m = await marksNow([ids.n, BOX_B]);
                    const watch = await readWatch();
                    await shot("5-reduced-motion");
                    await click(chip(D2));
                    await until(async () => (await marksNow()).marks.length === 0, 4000);
                    result = { away, press, arrived, drawn, m, watch };
                } finally {
                    // the emulation is the page's for good, so it goes back whatever the step did
                    await reduceMotion(h, false);
                }
                const back = await h.ev(`matchMedia("(prefers-reduced-motion: reduce)").matches`);

                const c = checks();
                c.is("reduced motion was on for the press", reduced, null);
                c.is("the press on the edit turn's row went through and the canvas went to drawing 1", result?.press.pressed === true && result.arrived, { press: result?.press, arrived: result?.arrived });
                c.is("the outlines and tags are up", result?.drawn === true, { marks: result?.m.marks.length, tags: result?.m.tags.length });
                c.eq("no blink was added at any time", result?.watch?.blink ?? null, []);
                if (result != null) editMarks(c, result.m);
                c.is("reduced motion is off again", back === false, back);
                rec(name, c, { reduced, back, blink: result?.watch?.blink, marks: result?.m.marks.map((x) => x.key), tags: result?.m.tags.map((t) => t.text) });
            });

            // --- 6. more drawings than the row shows: "N new" says one landed out of sight and goes to it ---
            await run("6. on a board of 13 drawings with drawing 8 in view, drawing 14 lands past the row's end and the strip shows 1 new with an arrow right; a press goes to it. An edit of drawing 1 shows the arrow left, and a press goes back", async (name) => {
                const LSTAGE = `[data-board-stage="${PROJECT}/${LONG_ID}"] [data-board-cell="${LONG_ID}"]`;
                const LCANVAS = `${LSTAGE} [data-board-canvas="${LONG_ID}"]`;
                const JUMP = `${LSTAGE} [data-board-strip] [data-board-new-jump]`;
                const lchip = (id) => `${LSTAGE} [data-board-drawings] [data-board-drawing="${id}"]`;
                const lview = () => h.ev(`document.querySelector(${q(LCANVAS)})?.getAttribute("data-board-in-view") ?? null`);
                // the strip as it is laid out: the button, whether a pointer at its middle hits it, and how much of `id`'s chip
                // and of its dot the row shows
                const strip = (id) =>
                    h.ev(`(() => {
                        const el = document.querySelector(${q(JUMP)});
                        const nav = document.querySelector(${q(`${LSTAGE} [data-board-drawings]`)})?.getBoundingClientRect();
                        const bar = document.querySelector(${q(`${LSTAGE} [data-board-strip]`)})?.getBoundingClientRect();
                        const chip = document.querySelector(${q(lchip(id))});
                        const shows = (n) => {
                            const r = n?.getBoundingClientRect();
                            return r == null || nav == null ? null : Math.max(0, Math.round(Math.min(r.right, nav.right) - Math.max(r.left, nav.left)));
                        };
                        const r = el?.getBoundingClientRect();
                        const hit = r == null ? null : document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
                        return {
                            jump: el == null ? null : {
                                to: el.getAttribute("data-board-new-jump"),
                                text: (el.textContent ?? "").trim(),
                                arrow: el.querySelector(".lucide-arrow-right") != null ? "right" : el.querySelector(".lucide-arrow-left") != null ? "left" : null,
                                title: el.getAttribute("title"),
                                inStrip: bar != null && r.left >= bar.left && r.right <= bar.right && r.top >= bar.top && r.bottom <= bar.bottom,
                                hit: hit != null && el.contains(hit),
                            },
                            chipShows: shows(chip),
                            dot: chip?.querySelector("[data-board-drawing-new]") != null,
                            dotShows: shows(chip?.querySelector("[data-board-drawing-new]")),
                        };
                    })()`);
                const landLong = async (turnId, body) => {
                    const answerId = `ans-${turnId}`;
                    const now = Date.now();
                    await putTurns(h, LONG_ID, [{ id: turnId, ts: now - 5000, kind: "request", question: "draw it", title: body.title, state: "answering", startedts: now - 4000 }]);
                    await putAnswer(h, LONG_ID, { id: answerId, turnid: turnId, ...body });
                    await feedBoardUpdate(h, { project: PROJECT, boardid: LONG_ID, what: "answer" });
                    return until(async () => (await boardCalls(h, "BoardAnswerAckCommand")).some((c) => c.answerid === answerId && c.error == null));
                };

                await putBoard(h, { id: LONG_ID, name: LONG_NAME, project: PROJECT, agent: { tabid: A, title: AGENT_TITLE }, turns: [], elements: LONG_ELEMENTS });
                await AC.agentPage(
                    h,
                    `const S = await mod("app/view/boards/boardsplitstore.ts");
                    S.openBoard(agentsModel(), ${q(A)}, ${q(PROJECT)}, ${q(LONG_ID)});
                    return true;`
                );
                const shown = await until(() => h.ev(`document.querySelector(${q(LCANVAS)})?.dataset.boardReady === "true"`));
                await foldWindows();
                await click(lchip(longFrame(8)));
                const onEight = await until(async () => (await lview()) === longFrame(8), 6000);
                await polishNap(400);
                const before = await strip(longFrame(8));

                const landedNew = await landLong("t-long-new", {
                    title: "Roadmap part 14, just drawn",
                    add: JSON.stringify([{ type: "rectangle", x: 0, y: 0, width: 180, height: 70, label: { text: "Step 14" } }]),
                });
                const appeared = await until(async () => (await count(JUMP)) === 1, 6000);
                const newId = await h.ev(`[...document.querySelectorAll(${q(`${LSTAGE} [data-board-drawings] [data-board-drawing]`)})].at(-1)?.getAttribute("data-board-drawing") ?? null`);
                await polishNap(500);
                const right = await strip(newId);
                const stayed = await lview();
                const eightShows = (await strip(longFrame(8))).chipShows;
                await shot("6-new-past-the-row");
                await click(JUMP);
                const onNew = await until(async () => (await lview()) === newId, 6000);
                const gone = await until(async () => (await count(JUMP)) === 0, 4000);
                await polishNap(400);
                const after = await strip(newId);
                await shot("6-went-to-new");

                const landedEdit = await landLong("t-long-edit", { title: "Step 1 again", drawingid: longFrame(1), update: JSON.stringify([{ id: longBox(1), label: "Step 1 redone" }]) });
                const appearedLeft = await until(async () => (await count(JUMP)) === 1, 6000);
                await polishNap(500);
                const left = await strip(longFrame(1));
                await shot("6-changed-before-the-row");
                await click(JUMP);
                const onFirst = await until(async () => (await lview()) === longFrame(1), 6000);
                const goneLeft = await until(async () => (await count(JUMP)) === 0, 4000);

                const c = checks();
                c.is("the board opened and drawing 8 is in view, with no button", shown && onEight && before.jump == null, { shown, onEight, jump: before.jump });
                c.is("drawing 14 landed and left the view on drawing 8", landedNew && stayed === longFrame(8), { landedNew, stayed });
                c.is("its chip has the dot, and the row shows none of it", right.dot && right.dotShows === 0, { dot: right.dot, dotShows: right.dotShows, chipShows: right.chipShows });
                c.is("the button came up", appeared, right.jump);
                c.eq("it reads 1 new, points right and goes to drawing 14", [right.jump?.text, right.jump?.arrow, right.jump?.to], ["1 new", "right", newId]);
                c.is("it is whole in the strip, and a pointer reaches it", right.jump?.inStrip === true && right.jump.hit === true, right.jump);
                c.is("drawing 8's chip still shows beside it", eightShows > 40, eightShows);
                c.is("a press went to drawing 14 and the button and the dot are gone", onNew && gone && !after.dot && after.chipShows > 40, { onNew, gone, after });
                c.is("an edit of drawing 1 brought the button back", landedEdit && appearedLeft, left.jump);
                c.eq("it reads 1 new, points left and goes to drawing 1", [left.jump?.text, left.jump?.arrow, left.jump?.to], ["1 new", "left", longFrame(1)]);
                c.is("a press went to drawing 1 and the button is gone", onFirst && goneLeft, { onFirst, goneLeft });
                rec(name, c, { before, right, after, left, eightShows });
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
            await step("reduced motion back", () => h.cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "" }] }));
            await step("stop watching the marks", () =>
                h.ev(`(() => {
                    window.__boardMarksWatch?.observer?.disconnect();
                    delete window.__boardMarksWatch;
                    return true;
                })()`)
            );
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
