// Scenario `boards-split`: a board on the Agent surface's stage (docs/superpowers/specs/2026-12-01-board-focus-button-
// design.md). The agent's tree lists the board as a row; clicking the row opens the board alone: its wrapper
// `[data-board-stage="<project>/<board>"]` (the same element as `[data-board-cell-of]`) holds `[data-board-cell]` and is
// the one terminal grid's only visible cell, never beside an agent's `[data-agent-terminal]` cell and never inside it.
// The agents attached to the board are its bubbles in the grid's lower-right corner (`[data-chat-bubbles]` with a
// `[data-chat-bubble="<agent id>"]` each and `[data-bubble-new]` last); the one in focus has its chat window open over the
// board (`[data-cell-look="window"]`), which the steps fold (foldWindows) before a real pointer aims at the canvas. There is
// no board split, Expand or drag handle. One board is on the stage at a time, openBoardOn closing the others first. Its
// header and status line are the steps below, each a screenshot plus a DOM assert. There is no turns column and no ask box:
// questions about a board go through Chat's `@board`. Under the canvas one status line (`[data-board-status]`) shows the
// turn the drawer is on, the next one queued, or the latest turn when it failed; with none of those it is not there, so a
// step that reads it puts that turn last (statusTurn picks from the talk). A dense board (B3) reads one part at a time (8b),
// a small one (B1) reads whole on the stage. The header's × (step 8) closes the board and leaves the agent alone, its
// bubbles still the board's; its tree row leaves with it until the board is active again, then opens it with them.
//
// Steps 17 and 18 are the drawings (docs/superpowers/specs/2026-11-25-kael-sync-boards-drawings-design.md): a board opens
// in Excalidraw's view mode with an Edit switch in the strip above it (17), and each drawer answer is a numbered frame, a
// drawing, listed in the strip's row, fitted as it lands and picked by its chip (18). An answer reaches the page as the
// real one does: left in the fixture inbox (putAnswer) and announced with board:update, so the real applier lands it in
// the open canvas (or in the fixture file when no canvas is open). A drawing that lands out of sight is unread
// (docs/superpowers/specs/2026-12-11-board-unread-design.md): its chip carries a dot until it is in view (18c), and a
// closed board's row counts its unread drawings in a badge beside a bold name until it opens on them (18f).
//
// Four fixture claude agents over real tabs (no controller, so nothing runs) and a mock roster for them; the first has a
// short transcript so Chat has something to show in its bubble's window. The board commands are stubbed in the page
// (boards-fixtures.mjs): no real drawer runs and wavesrv holds no board. A turn's state is whatever the step puts in the
// fixture talk, and a button's call (Stop, Retry) is read back from the stub's record.

import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
    removeBoardStubs,
    textElement,
} from "./boards-fixtures.mjs";

const NAME = "boards-split";
const PROJECT = "boards-split-fx";
const B1 = "b0a5b001";
const B1_NAME = "wavesrv-startup";
const B2 = "b0a5b002";
const B2_NAME = "jobslot-queue";
const AGENT_TITLE = `claude · ${PROJECT}`;
const WAIT_MS = 15000;
const REPLY = "The host makes a fresh key on every launch so no other process can reach the last session's wavesrv.";
const SESSION = "boards-split-session";

const q = JSON.stringify;

// a filled box, so a click anywhere inside it selects it (Excalidraw selects a transparent shape by its stroke only)
const filled = (elements, background) => elements.map((e) => (e.type === "rectangle" ? { ...e, backgroundColor: background } : e));

const ELEMENTS_1 = [
    ...filled(boxElements("tauri-host", 40, 40, "Tauri host"), "#a5d8ff"),
    ...filled(boxElements("auth-key", 300, 40, "auth key"), "#ffec99"),
    ...filled(boxElements("sqlite", 170, 200, "SQLite"), "#b2f2bb"),
];
const ELEMENTS_2 = filled(boxElements("jobslot", 40, 40, "jobslot"), "#ffd8a8");
// a dense board: three parts far apart, each a titled cluster, so fitted to the canvas its text is too small to read
const B3 = "b0a5b003";
const B3_NAME = "thesis-map";
const partOf = (id, x, y, title) => [
    textElement(`${id}-title`, x, y, title),
    ...filled(boxElements(`${id}-a`, x, y + 40, `${title} A`), "#a5d8ff"),
    ...filled(boxElements(`${id}-b`, x + 200, y + 40, `${title} B`), "#ffec99"),
];
const ELEMENTS_3 = [...partOf("harness", 0, 0, "Harness"), ...partOf("bench", 2400, 0, "Benchmark"), ...partOf("rq", 0, 1800, "Research questions")];

// the drawings steps (17-18): B4 is a board the drawer drew on before drawings were frames (its shapes are loose in the
// file, its talk has a drawn turn, and the canvas wraps them in "Earlier drawings" on opening), B5 has nothing on it, and
// B6 holds shapes only you drew (no drawn turn: they stay loose, 18g2). Each drawing the drawer answers is a skeleton as
// the drawer writes it: a labelled box, or a free text.
const B4 = "b0a5b004";
const B4_NAME = "auth-flow";
const B5 = "b0a5b005";
const B5_NAME = "blank-board";
const B6 = "b0a5b006";
const B6_NAME = "my-sketch";
const ELEMENTS_6 = [...filled(boxElements("my-box", 40, 40, "mine"), "#d0bfff"), textElement("my-note", 40, 160, "my own note")];
// a turn whose drawing landed before drawings were frames: what makes a board's loose shapes the drawer's (BoardInfo.drawnts)
const drewBefore = (id, now, shapeids) => ({
    id,
    ts: now - 900_000,
    kind: "ask",
    question: "draw it",
    title: "Draw it",
    state: "answered",
    added: shapeids.length,
    shapeids,
    startedts: now - 900_000,
    answeredts: now - 890_000,
});
const EARLIER = "Earlier drawings";
const ELEMENTS_4 = [...filled(boxElements("host-box", 40, 40, "host"), "#a5d8ff"), ...filled(boxElements("key-box", 300, 40, "key"), "#ffec99")];
const skBox = (x, y, label) => ({ type: "rectangle", x, y, width: 180, height: 70, label: { text: label } });
const skText = (x, y, words) => ({ type: "text", x, y, text: words });
const DRAWING_2 = { title: "Auth key flow", add: [skBox(0, 0, "Tauri host"), skBox(260, 0, "auth key")] };
// the free text is what 18e lengthens
const DRAWING_3 = { title: "Store layout", add: [skBox(0, 0, "SQLite"), skText(260, 20, "note")] };
const DRAWING_4 = { title: "Job queue", add: [skBox(0, 0, "queue"), skBox(260, 0, "slot")] };
// 18h's drawing, landed to be deleted
const DRAWING_DELETE = { title: "Delete me", add: [skBox(0, 0, "doomed"), skBox(260, 0, "also doomed")] };
// Vietnamese: letters the hand-drawn faces lack (ớ ỗ ầ ạ), so the whole board turns to Nunito as the edit lands, and a
// line several times as wide as "note", which ended just inside its drawing's frame
const LONG_NOTE = "Khóa mới mỗi lần chạy";
const DRAG_PX = 60;
const DRAG_STEPS = 6;

// the talk: your drawn ask, a question forwarded to the agent and answered there, the agent's drawn request
const TA = "t-ask-drawn";
const TB = "t-ask-forwarded";
const TC = "t-request-drawn";
const TD = "t-ask-running";

const baseTurns = (now) => [
    {
        id: TA,
        ts: now - 600_000,
        kind: "ask",
        question: "draw how wavesrv starts",
        title: "Draw how wavesrv starts",
        state: "answered",
        added: 2,
        shapeids: ["tauri-host", "auth-key"],
        startedts: now - 600_000,
        answeredts: now - 590_000,
    },
    {
        id: TB,
        ts: now - 400_000,
        kind: "ask",
        question: "Why is the auth key new on every launch?",
        on: "auth key",
        selectedids: ["auth-key"],
        state: "forwarded",
        forward: { state: "replied", sentts: now - 399_000, reply: REPLY, replyts: now - 380_000 },
    },
    {
        id: TC,
        ts: now - 300_000,
        kind: "request",
        question: "add the SQLite store",
        title: "Add the SQLite store",
        state: "answered",
        added: 1,
        shapeids: ["sqlite"],
        startedts: now - 300_000,
        answeredts: now - 290_000,
    },
];

// the base turns with `id` moved last, so it is the board's latest turn
const lastTurn = (now, id) => {
    const turns = baseTurns(now);
    return [...turns.filter((t) => t.id !== id), turns.find((t) => t.id === id)];
};

const runningTurn = (now, over = {}) => ({
    id: TD,
    ts: now - 14_000,
    kind: "ask",
    question: "add the build step",
    state: "answering",
    startedts: now - 14_000,
    ...over,
});

export default function (kit) {
    const { waveService, polishNap, ahReload, GRID_KEY, GRID_EMPTY } = kit;
    const { makeTab, closeTabs } = AC.tabFixtures({ waveService });
    // board.bubbles: which agents are bubbles of which board (saved), so the run starts with none and leaves none
    // board.unread: the boards' drawings not seen yet, so the run starts with none and leaves the person's as they were
    // agent.tree.collapsedblocks: the steps read the boards' tree rows, which a folded Boards divider (flatlist.ts, every
    // mode) shuts; the run starts with every block open
    const LS_KEYS = [GRID_KEY, "agent.chatmode", "agent.openboards", "agent.header.buttons", "board.bubbles", "board.tree.hidden", "board.unread", "agent.tree.collapsedblocks"];

    const rosterRows = (ctx) =>
        [ctx.agent, ctx.other, ctx.third, ctx.fourth].filter(Boolean).map((tab, i) => ({
            project: PROJECT,
            task: "",
            agent: "claude",
            model: "opus",
            state: "idle",
            idleSince: Date.now() - 60_000,
            usage: { contextpct: 12 },
            id: tab.tabId,
            name: i === 0 ? AGENT_TITLE : `claude · ${PROJECT} ${i + 1}`,
            blockId: tab.blockId,
            ...(i === 0 ? { transcriptPath: ctx.transcript } : {}),
        }));

    const scenario = {
        name: NAME,
        surface: "agent",

        async arrange(h) {
            const ctx = { prev: {}, dir: mkdtempSync(join(tmpdir(), "verify-bsplit-")) };
            let at = "reading the keys";
            try {
                for (const k of LS_KEYS) ctx.prev[k] = await h.ev(`localStorage.getItem(${q(k)})`);

                at = "writing the transcript and the review file";
                const base = Date.now() - 3_600_000;
                const o = (sec) => ({ cwd: AC.FIXTURE_DIR, ts: new Date(base + sec * 1000).toISOString() });
                // earlier turns first, so the conversation is taller than the stage and 13d has an end to scroll to
                const earlier = Array.from({ length: 10 }, (_, i) => [
                    AC.userText(`Earlier question ${i + 1}: what does step ${i + 1} of the start do?`, o(-3000 + i * 200)),
                    AC.assistantText(
                        `Step ${i + 1} of the start reads its settings, checks the data folder and writes one line to the log.\n\nIt waits for nothing else: the next step starts once this line is written, and a failure here stops the start with the reason in the log.\n\nThe log line names the step, the time it took and the folder it read.`,
                        o(-3000 + i * 200 + 20)
                    ),
                ]).flat();
                ctx.transcript = AC.writeTranscript(ctx.dir, SESSION, [
                    ...earlier,
                    AC.userText("How does wavesrv start? Draw it on a board.", o(0)),
                    AC.assistantText(
                        `I asked the drawer to draw it on the board ${B1_NAME}: the Tauri host makes an auth key, spawns wavesrv and reads the WAVESRV-ESTART line for the ports.`,
                        o(20)
                    ),
                    AC.userText("Why is the auth key new on every launch?", o(300)),
                    AC.assistantText(REPLY, o(320)),
                ]);
                ctx.review = join(ctx.dir, "review.md");
                writeFileSync(ctx.review, "# Review\n\nA note the agent asks you to review.\n");

                at = "resetting the grid";
                await h.ev(`localStorage.setItem(${q(GRID_KEY)}, ${q(JSON.stringify(GRID_EMPTY))})`);
                await h.ev(`localStorage.removeItem("agent.chatmode")`);
                await h.ev(`localStorage.removeItem("agent.openboards")`);
                await h.ev(`localStorage.removeItem("board.bubbles")`);
                await h.ev(`localStorage.removeItem("board.unread")`);
                await h.ev(`localStorage.removeItem("agent.tree.collapsedblocks")`);
                if (!(await ahReload(h))) throw new Error("the page did not come back after the reload");
                await h.goto("agent");

                at = "making the tabs";
                ctx.agent = await makeTab(h, ctx, {
                    label: PROJECT,
                    blockMeta: { view: "term", "agent:transcriptpath": ctx.transcript },
                });
                ctx.other = await makeTab(h, ctx, { label: `${PROJECT}-2`, blockMeta: { view: "term" } });
                // two more agents of the project, no bubble of any board: what the focus moves to in step 9
                ctx.third = await makeTab(h, ctx, { label: `${PROJECT}-3`, blockMeta: { view: "term" } });
                ctx.fourth = await makeTab(h, ctx, { label: `${PROJECT}-4`, blockMeta: { view: "term" } });

                at = "setting the roster";
                await AC.setRoster(h, rosterRows(ctx));

                at = "stubbing the board commands";
                await installBoardStubs(h);
                const agent = { tabid: ctx.agent.tabId, title: AGENT_TITLE };
                await putBoard(h, { id: B1, name: B1_NAME, project: PROJECT, agent, turns: baseTurns(Date.now()), elements: ELEMENTS_1 });
                await putBoard(h, { id: B2, name: B2_NAME, project: PROJECT, agent, turns: [], elements: ELEMENTS_2, createdts: Date.now() - 7_200_000 });
                // tied to the other agent, so A's switcher lists only B1 and B2 until 8b opens it there
                // drawn by the drawer before drawings were frames, so it opens as one Earlier drawings (8b)
                await putBoard(h, { id: B3, name: B3_NAME, project: PROJECT, agent: { tabid: ctx.other.tabId, title: `claude · ${PROJECT} 2` }, turns: [drewBefore("t-b3-old", Date.now(), ["harness-a"])], elements: ELEMENTS_3, createdts: Date.now() - 9_000_000 });
            } catch (e) {
                ctx.arrangeError = `${at}: ${String(e?.message ?? e)}`;
            }
            return ctx;
        },

        async assert(h, ctx) {
            const steps = [];
            const rec = (step, ok, detail) => steps.push({ step, ok: !!ok, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
            if (ctx.arrangeError != null) {
                rec("0. the fixture agents and the stubbed boards", false, ctx.arrangeError);
                return steps;
            }
            const A = ctx.agent.tabId;
            const B = ctx.other.tabId;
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
                    await h.shot(`cdp-shots/boards-split-${name}.png`);
                } catch (e) {
                    console.error(`boards-split: the shot ${name} failed: ${e?.message ?? e}`);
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

            const GRID = "[data-agent-grid]";
            // the agent's own cell (Chat and its terminal: a bubble or a window while its board is on the stage), and the
            // board on the stage: its own wrapper in the grid, never inside the agent's
            const CELL = `[data-agent-terminal="${A}"]`;
            const BOARD = "[data-board-stage]";
            const KEY = (id) => `${PROJECT}/${id}`;
            const STAGE_OF = (id) => `[data-board-stage="${KEY(id)}"]`;
            const STAGE = (id) => `${STAGE_OF(id)} [data-board-cell="${id}"]`;
            const CANVAS = (id) => `[data-board-canvas="${id}"]`;
            const TREE_ROW = (id) => `[data-tree-board="${id}"]`;
            // the bubble of an agent on the stage's corner stack
            const BUBBLE = (id) => `[data-chat-bubbles] [data-chat-bubble="${id}"]`;
            // how an agent's cell shows: "cell" in the grid, "bubble" hidden under the board, "window" floating over it
            const lookOf = (id) => h.ev(`document.querySelector(${q(`[data-agent-terminal="${id}"]`)})?.getAttribute("data-cell-look") ?? null`);
            // the cells drawn (a hidden one is mounted but has no box)
            const shownCells = (sel) =>
                h.ev(`[...document.querySelectorAll(${q(sel)})].filter((el) => el.getBoundingClientRect().width > 0).length`);
            const gridCount = () => h.ev(`document.querySelector("[data-agent-grid]")?.dataset.agentGridCount ?? null`);
            // a box in client px: null when the element is not there
            const box = (sel) =>
                h.ev(`(() => {
                    const el = document.querySelector(${q(sel)});
                    if (!el) return null;
                    const b = el.getBoundingClientRect();
                    return { l: Math.round(b.left), t: Math.round(b.top), r: Math.round(b.right), b: Math.round(b.bottom), w: Math.round(b.width), h: Math.round(b.height) };
                })()`);
            const text = (sel) => h.ev(`(document.querySelector(${q(sel)})?.textContent ?? null)?.replace(/\\s+/g, " ").trim() ?? null`);
            const count = (sel) => h.ev(`document.querySelectorAll(${q(sel)}).length`);
            const click = (sel) => h.ev(`(() => { const el = document.querySelector(${q(sel)}); if (!el) return false; el.click(); return true; })()`);
            const near = (a, b, tol = 2) => a != null && b != null && Math.abs(a - b) <= tol;
            // the stores as the page holds them
            // `split` is the first open board, `open` every open one's key, `stage` the board in front (stageShownAtom) and
            // `bubbles` which agents are attached to which board (boardBubblesAtom)
            const state = () =>
                AC.agentPage(
                    h,
                    `const D = await mod("app/view/agents/docreviewstore.ts");
                    const E = await mod("app/view/boards/boardentries.ts");
                    const BB = await mod("app/view/boards/boardbubblesstore.ts");
                    const split = [...globalStore.get(E.openBoardsAtom).values()][0] ?? null;
                    return {
                        split,
                        open: [...globalStore.get(E.openBoardsAtom).keys()],
                        stage: globalStore.get(BB.stageShownAtom(agentsModel())),
                        bubbles: globalStore.get(BB.boardBubblesAtom),
                        stored: window.localStorage.getItem("agent.openboards"),
                        chat: window.__arcChatMode?.get(${q(A)}) ?? null,
                        review: globalStore.get(D.docReviewStateAtom(${q(A)}))?.mode ?? null,
                        focus: globalStore.get(agentsModel().focusIdAtom),
                    };`
                );
            // the boards Close took off the tree (boardsplitstore.ts hiddenBoardsAtom): key → the board's activets then
            const hiddenBoards = () =>
                AC.agentPage(
                    h,
                    `const S = await mod("app/view/boards/boardsplitstore.ts");
                    return structuredClone(globalStore.get(S.hiddenBoardsAtom) ?? {});`
                );
            // The chat window of the bubble in focus opens as a board shows (the surface opens it when the focus is a bubble of
            // the board in front) and floats over the canvas's lower right, where a pointer step aims. Folded, the board is all
            // that is under the pointer. It is waited for first: a fold sooner would be undone by the effect that opens it.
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
            // Opens a board on the stage as the Open of the card an agent's draw ends in does (boardsplitstore.ts openBoard
            // attaching the tie the project's list names, A when it is not loaded yet), the others closed first. The tied agent becomes the board's bubble and the
            // focus, so B3, tied to the other agent, opens with that agent in focus. Waits for the board to show and folds the
            // window that opens.
            const openBoardOn = async (boardId) => {
                await AC.agentPage(
                    h,
                    `const S = await mod("app/view/boards/boardsplitstore.ts");
                    const E = await mod("app/view/boards/boardentries.ts");
                    for (const b of [...globalStore.get(E.openBoardsAtom).values()]) {
                        if (b.boardId !== ${q(boardId)}) S.closeBoard(agentsModel(), b);
                    }
                    const ref = { project: ${q(PROJECT)}, boardId: ${q(boardId)} };
                    S.openBoard(agentsModel(), S.boardTie(ref) ?? ${q(A)}, ref.project, ref.boardId);
                    return true;`
                );
                await until(async () => (await box(STAGE(boardId))) != null);
                await foldWindows();
                return true;
            };
            const closeBoardOn = () =>
                AC.agentPage(
                    h,
                    `const S = await mod("app/view/boards/boardsplitstore.ts");
                    const E = await mod("app/view/boards/boardentries.ts");
                    for (const b of [...globalStore.get(E.openBoardsAtom).values()]) S.closeBoard(agentsModel(), b);
                    return true;`
                );
            const heap = async () => {
                try {
                    await h.cdp("HeapProfiler.collectGarbage", {});
                } catch {
                    // a heap number without a collection first is still a number
                }
                return h.ev(`performance.memory?.usedJSHeapSize ?? null`);
            };
            const mb = (bytes) => (bytes == null ? null : Math.round((bytes / 1048576) * 10) / 10);
            // the status line under the open board's canvas as it reads, or null when there is none (it shows only while the
            // drawer works or the latest turn failed); its state is the line's data-board-status
            const statusLine = () =>
                h.ev(`(() => {
                    const el = document.querySelector(${q(`${BOARD} [data-board-status]`)});
                    if (el == null) return null;
                    const label = el.querySelector("[data-board-status-label]");
                    return {
                        state: el.getAttribute("data-board-status"),
                        turn: el.getAttribute("data-board-status-turn"),
                        label: (label?.textContent ?? "").trim(),
                        labelClass: label?.className ?? "",
                        text: (el.querySelector("[data-board-status-text]")?.textContent ?? "").trim(),
                        reason: (el.querySelector("[data-board-status-reason]")?.textContent ?? "").trim(),
                        error: (el.querySelector("[data-board-status-error]")?.textContent ?? "").trim(),
                        buttons: [...el.querySelectorAll("button")].map((b) => b.textContent.trim()),
                    };
                })()`);
            const statusCount = () => count(`${BOARD} [data-board-status]`);
            // the terminal pane's box: it is hidden (no width) while its agent is a bubble under the board and has its own box
            // back when the board closes, but the pane itself is never re-parented or remounted (kept: a flag on its node,
            // read back after every change of the grid)
            const termBox = () => box(`${CELL} .cockpit-focus-pane`);
            const paneKept = () => h.ev(`document.querySelector(${q(`${CELL} .cockpit-focus-pane`)})?.__keep === true`);
            // Excalidraw's App instance off the canvas's React fiber, and a shape's centre in client px
            const APP = `
                const app = () => {
                    const el = document.querySelector('${BOARD} [data-board-canvas] .excalidraw');
                    const key = el && Object.keys(el).find((k) => k.startsWith("__reactFiber$"));
                    for (let f = key ? el[key] : null; f != null; f = f.return) {
                        if (typeof f.stateNode?.updateScene === "function" && f.stateNode?.scene != null) return f.stateNode;
                    }
                    return null;
                };
                const selected = () => Object.keys(app()?.state.selectedElementIds ?? {}).filter((id) => app().state.selectedElementIds[id]).sort();
                // the point at fx of a shape's width and fy of its height, in client px
                const pointIn = (id, fx, fy) => {
                    const a = app();
                    const el = a?.scene.getNonDeletedElements().find((e) => e.id === id);
                    if (!el) return null;
                    const s = a.state;
                    return {
                        x: Math.round((el.x + el.width * fx + s.scrollX) * s.zoom.value + s.offsetLeft),
                        y: Math.round((el.y + el.height * fy + s.scrollY) * s.zoom.value + s.offsetTop),
                    };
                };
                const centreOf = (id) => pointIn(id, 0.5, 0.5);
                // the drawings (steps 17-18): each is a frame, numbered in its customData
                const frames = () =>
                    (app()?.scene.getNonDeletedElements() ?? [])
                        .filter((e) => e.type === "frame")
                        .map((f) => ({ id: f.id, name: f.name, n: f.customData?.arcDrawing ?? null, x: f.x, y: f.y, width: f.width, height: f.height }));
                const view = () => {
                    const s = app()?.state;
                    return s == null ? null : { scrollX: s.scrollX, scrollY: s.scrollY, zoom: s.zoom.value };
                };
                // a frame's sides on the canvas in canvas px (Excalidraw maps a scene point to (point + scroll) * zoom), and
                // the canvas's own size
                const onCanvas = (id) => {
                    const a = app();
                    const f = a?.scene.getNonDeletedElements().find((e) => e.id === id);
                    if (f == null) return null;
                    const s = a.state;
                    const z = s.zoom.value;
                    return {
                        left: (f.x + s.scrollX) * z,
                        top: (f.y + s.scrollY) * z,
                        right: (f.x + f.width + s.scrollX) * z,
                        bottom: (f.y + f.height + s.scrollY) * z,
                        width: s.width,
                        height: s.height,
                    };
                };
                // the strip's row of drawings, in order; the unread dot is not part of a chip's title
                const row = () =>
                    [...document.querySelectorAll('${BOARD} [data-board-drawings] [data-board-drawing]')].map((b) => {
                        const clone = b.cloneNode(true);
                        clone.querySelector("[data-board-drawing-new]")?.remove();
                        const label = clone.textContent.replace(/\\s+/g, " ").trim();
                        const m = /^(\\d+)\\s*(.*)$/.exec(label);
                        return {
                            id: b.getAttribute("data-board-drawing"),
                            n: m?.[1] ?? "",
                            title: m?.[2] ?? label,
                            current: b.getAttribute("aria-current") === "true",
                            fresh: b.querySelector("[data-board-drawing-new]") != null,
                            // the dot: no text, a name for a screen reader, and the unread colour of an agent's badge
                            dot: (() => {
                                const d = b.querySelector("[data-board-drawing-new]");
                                return d == null ? null : { text: d.textContent, label: d.getAttribute("aria-label"), round: d.classList.contains("rounded-full"), unread: d.classList.contains("bg-unread") };
                            })(),
                        };
                    });
            `;
            const canvasPage = (body) => boardPage(h, `${APP} ${body}`);
            // the frame lies wholly on the canvas, and sits in its middle (a drawing fitted whole is centred)
            const fitted = (b) => b != null && b.left >= -1 && b.top >= -1 && b.right <= b.width + 1 && b.bottom <= b.height + 1;
            const centred = (b) => b != null && Math.abs((b.left + b.right) / 2 - b.width / 2) <= 3 && Math.abs((b.top + b.bottom) / 2 - b.height / 2) <= 3;
            const rowNow = () => canvasPage(`return row();`);
            const framesNow = () => canvasPage(`return frames();`);
            const chip = (id, drawingId) => `${STAGE(id)} [data-board-drawings] [data-board-drawing="${drawingId}"]`;
            // the cell's Edit, set to on or off: pressed only when it reads the other way, then waited for
            const setEdit = async (id, on) => {
                const sel = `${STAGE(id)} [data-board-edit]`;
                const now = await h.ev(`document.querySelector(${q(sel)})?.getAttribute("aria-pressed") ?? null`);
                if (now == null) return false;
                if (now !== String(on)) await click(sel);
                const ok = await until(() => h.ev(`document.querySelector(${q(sel)})?.getAttribute("aria-pressed") === ${q(String(on))}`));
                await polishNap(300);
                return ok;
            };
            // the board's mode as drawn: the canvas's flag, Excalidraw's own, its drawing toolbar and style panel and the Edit
            // switch. The drawing toolbar is probed by .App-toolbar-container, which both layouts render only while the
            // drawing tools show: the phone layout's bottom footer.App-toolbar stays in view mode
            const readMode = async (id) => {
                const m = await canvasPage(`
                    const c = document.querySelector('${BOARD} [data-board-canvas="${id}"]');
                    return {
                        attr: c?.dataset.boardViewMode ?? null,
                        viewMode: app()?.state.viewModeEnabled ?? null,
                        toolbar: !!c?.querySelector(".App-toolbar-container"),
                        panel: !!c?.querySelector(".selected-shape-actions"),
                        selected: selected(),
                    };`);
                const edit = await h.ev(`document.querySelector(${q(`${STAGE(id)} [data-board-edit]`)})?.getAttribute("aria-pressed") ?? null`);
                return { ...m, edit };
            };
            // a left-button drag from a point, px right and px down, as a pointer would
            const dragBy = async (from, px) => {
                const to = { x: from.x + px, y: from.y + px };
                await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: from.x, y: from.y });
                await h.cdp("Input.dispatchMouseEvent", { type: "mousePressed", x: from.x, y: from.y, button: "left", buttons: 1, clickCount: 1 });
                for (let i = 1; i <= DRAG_STEPS; i++) {
                    const p = { x: from.x + (px * i) / DRAG_STEPS, y: from.y + (px * i) / DRAG_STEPS };
                    await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", ...p, button: "left", buttons: 1 });
                }
                await h.cdp("Input.dispatchMouseEvent", { type: "mouseReleased", ...to, button: "left", buttons: 0, clickCount: 1 });
            };
            // the drawer's answer to a running turn, left in the inbox and announced; waits for the applier's ack
            const land = async (boardId, turnId, body) => {
                const answerId = `ans-${turnId}`;
                await putTurns(h, boardId, [{ id: turnId, ts: Date.now() - 5000, kind: "ask", question: "draw it", state: "answering", startedts: Date.now() - 4000 }]);
                await putAnswer(h, boardId, { id: answerId, turnid: turnId, ...body });
                await feedBoardUpdate(h, { project: PROJECT, boardid: boardId, what: "answer" });
                const ackOf = async () => (await boardCalls(h, "BoardAnswerAckCommand")).find((c) => c.answerid === answerId);
                const acked = await until(async () => (await ackOf()) != null);
                // the answering turn put the status line up, and the answered one takes it away: the canvas has its full
                // height back before a step measures where the view ended
                await until(async () => (await statusCount()) === 0, 4000);
                return { acked, ack: await ackOf() };
            };
            // the live frames a board's saved file holds
            const framesInFile = async (boardId) => ((await boardFile(h, boardId))?.elements ?? []).filter((e) => e.type === "frame" && !e.isDeleted);
            // the board is on the stage and its canvas has its scene in Excalidraw
            const canvasReady = (id) => until(() => h.ev(`document.querySelector(${q(`${STAGE(id)} ${CANVAS(id)}`)})?.dataset.boardReady === "true"`));
            const clickAt = async ({ x, y }) => {
                await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
                for (const type of ["mousePressed", "mouseReleased"]) {
                    await h.cdp("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
                }
            };

            await AC.focusAgent(h, A);

            // --- 1. open a board on the claude agent: the board alone on the stage, the agent a bubble in its corner ---
            const termBefore = await (async () => {
                await until(async () => (await termBox()) != null);
                return termBox();
            })();
            const heapBefore = await heap();
            // the pane's node is flagged now: it must be the same node after the board opens, closes and reopens
            await h.ev(`(() => { const p = document.querySelector(${q(`${CELL} .cockpit-focus-pane`)}); if (p) p.__keep = true; })()`);
            const TREE = "[data-agent-tree]";
            const STRIP = (state) => `[data-agent-tree-strip="${state}"]`;
            // the grid's box and the agent's header title as they are before any board opens
            const gridBefore = await box(GRID);
            // the name only (the header's name element holds the name and nothing else): its state ticks on its own
            const headerOf = () => text("[data-header-name]");
            const headerBefore = await headerOf();

            // the agents' rows in the tree, top to bottom: opening a board or attaching a bubble moves none of them
            const treeAgentRows = () => h.ev(`[...document.querySelectorAll("[data-agent-tree] [data-agent-row]")].map((r) => r.getAttribute("data-agent-row"))`);
            // the board a row's ` › <board>` names (WhereLabel), null for none
            const bubbleMark = (id) => text(`[data-agent-tree] [data-agent-row="${id}"] [data-tree-where-board]`);
            let rowsBefore = null;
            let agentBoxBefore = null;

            // --- 1. the tree lists the board as a row; a click opens it alone on the stage ---
            await run("1a. the tree lists the chat's latest board as a row of its own, a peer of the agents, showing only its name (the chat it reads in its tooltip)", async (name) => {
                const there = await until(async () => (await count(TREE_ROW(B1))) === 1);
                const label = await text(`${TREE_ROW(B1)} [data-tree-board-name]`);
                const tip = await h.ev(`document.querySelector(${q(TREE_ROW(B1))})?.getAttribute("title") ?? null`);
                // no second line, no fold, no count: the name is all the row shows
                const extras = await count(`${TREE_ROW(B1)} [data-tree-board-chat], ${TREE_ROW(B1)} [data-tree-board-fold], ${TREE_ROW(B1)} button`);
                rowsBefore = await treeAgentRows();
                agentBoxBefore = await box(`[data-agent-tree] [data-agent-row="${A}"]`);
                const open = await h.ev(`document.querySelector(${q(TREE_ROW(B1))})?.hasAttribute("data-tree-board-open") ?? null`);
                // a peer: not indented under the agent's row
                const rowLeft = (await box(TREE_ROW(B1)))?.l;
                const agentLeft = (await box(`[data-agent-tree] [data-agent-row="${A}"]`))?.l ?? null;
                const cells = await gridCount();
                const boards = await count("[data-board-cell]");
                await shot("1a-tree-row");
                rec(
                    name,
                    there && label === B1_NAME && (tip ?? "").includes("reads ") && (tip ?? "").includes(AGENT_TITLE) && extras === 0 && open === false && (agentLeft == null || near(rowLeft, agentLeft, 2)) && cells === "1" && boards === 0 && termBefore != null,
                    { there, label, tip, extras, open, rowLeft, agentLeft, cells, boards }
                );
            });

            await run("1b. the tree row opens the board alone on the stage: the grid's only visible cell over its whole area, the chat it reads (A, dragged on: an open attaches no agent) a folded bubble in the corner that a click opens, folded to the bubble Chat's pane is the same node, hidden", async (name) => {
                // the tree's row attaches no agent: A goes on as the person's drag puts it (griddropoverlay.tsx attachToBoard)
                await AC.agentPage(
                    h,
                    `const BB = await mod("app/view/boards/boardbubblesstore.ts");
                    BB.attachToBoard({ project: ${q(PROJECT)}, boardId: ${q(B1)} }, ${q(A)}, globalStore.get(agentsModel().agentsAtom));
                    return true;`
                );
                const clicked = await click(TREE_ROW(B1));
                const shown = await until(async () => (await box(STAGE(B1))) != null);
                const ready = await canvasReady(B1);
                // the board opens with the bubble in focus folded (a board comes on the stage with its chats folded); a click on
                // the bubble opens its chat window, floating over the board's lower right
                const foldedFirst = await until(async () => (await lookOf(A)) === "bubble", 4000);
                await polishNap(400);
                const stillFolded = (await lookOf(A)) === "bubble";
                await click(BUBBLE(A));
                const windowed = foldedFirst && stillFolded && (await until(async () => (await lookOf(A)) === "window", 4000));
                await polishNap(500);
                const grid = await box(GRID);
                const wrap = await box(BOARD);
                const board = await box(STAGE(B1));
                const win = await box(CELL);
                const cells = await gridCount();
                const stages = await count(BOARD);
                const boardCells = await shownCells("[data-board-cell]");
                const tabCellsOpen = await shownCells("[data-agent-terminal]");
                await shot("1b-open");
                // the drawing is fitted to the stage: every shape's centre is on the canvas
                const fits = await canvasPage(`
                    const r = document.querySelector('${BOARD} [data-board-canvas]').getBoundingClientRect();
                    return ["tauri-host", "auth-key", "sqlite"].map((id) => {
                        const c = centreOf(id);
                        return c != null && c.x > r.left && c.x < r.right && c.y > r.top && c.y < r.bottom;
                    });`);
                const title = await text(`${STAGE(B1)} [data-board-name]`);
                const facts = await text(`${STAGE(B1)} [data-board-facts]`);
                // the board is a cell of its own in the grid: not inside the agent's wrapper, nor the agent's inside its
                const sibling = await h.ev(`(() => {
                    const cell = document.querySelector(${q(CELL)});
                    const stage = document.querySelector(${q(BOARD)});
                    return cell != null && stage != null && !cell.contains(stage) && !stage.contains(cell);
                })()`);
                // its bubbles in the corner: the chat it reads, and the + for a new agent last
                const bubbleIds = await h.ev(`[...document.querySelectorAll("[data-chat-bubbles] [data-chat-bubble]")].map((b) => b.getAttribute("data-chat-bubble"))`);
                const newLast = await h.ev(`document.querySelector("[data-chat-bubbles]")?.lastElementChild?.hasAttribute("data-bubble-new") ?? false`);
                const treeOpen = (await count(TREE)) === 1 && (await count(STRIP("folded"))) === 0;
                const rowOpen = await h.ev(`document.querySelector(${q(TREE_ROW(B1))})?.hasAttribute("data-tree-board-open") ?? null`);
                const st = await state();
                // Fold: the window goes back to its bubble, the agent's cell hidden but mounted with its Chat and its pane
                const folded = await click(`${CELL} [aria-label="Fold to bubble"]`);
                const bubbled = await until(async () => (await lookOf(A)) === "bubble");
                await polishNap(200);
                const tabCellsFolded = await shownCells("[data-agent-terminal]");
                const chatMounted = (await count(`${CELL} [data-agent-chat="${A}"]`)) === 1;
                const term = await termBox();
                const kept = await paneKept();
                await shot("1b-folded");
                rec(
                    name,
                    clicked &&
                        shown &&
                        ready &&
                        fits.length === 3 &&
                        fits.every(Boolean) &&
                        // the board is the one cell of the grid and fills it
                        cells === "1" &&
                        stages === 1 &&
                        boardCells === 1 &&
                        sibling &&
                        grid != null &&
                        wrap != null &&
                        near(wrap.l, grid.l, 4) &&
                        near(wrap.r, grid.r, 4) &&
                        near(wrap.t, grid.t, 4) &&
                        near(wrap.b, grid.b, 4) &&
                        board != null &&
                        near(board.l, wrap.l, 4) &&
                        // the window floats over the board's lower right and is the only tab cell drawn
                        windowed &&
                        tabCellsOpen === 1 &&
                        win != null &&
                        near(win.w, 400, 3) &&
                        win.l >= wrap.l &&
                        win.r <= wrap.r &&
                        win.b <= wrap.b &&
                        bubbleIds.join() === A &&
                        newLast &&
                        st.split?.boardId === B1 &&
                        st.split?.project === PROJECT &&
                        st.stage === KEY(B1) &&
                        (st.bubbles[KEY(B1)] ?? []).join() === A &&
                        st.chat === "chat" &&
                        st.focus === A &&
                        // the tree stays open beside the board, its row reads open
                        treeOpen &&
                        rowOpen === true &&
                        title === B1_NAME &&
                        /^3 shapes · drawn (\d\d:\d\d|\d+ [A-Z][a-z]{2})$/.test(facts ?? "") &&
                        // folded: no tab cell drawn at all, Chat still in the DOM, and the pane the same node with no box
                        folded &&
                        bubbled &&
                        tabCellsFolded === 0 &&
                        chatMounted &&
                        term != null &&
                        term.w === 0 &&
                        termBefore != null &&
                        kept,
                    { grid, wrap, board, win, cells, stages, boardCells, tabCellsOpen, sibling, bubbleIds, newLast, treeOpen, rowOpen, title, facts, fits, windowed, folded, bubbled, tabCellsFolded, chatMounted, term, kept, split: st.split, stage: st.stage, bubbles: st.bubbles }
                );
            });

            // --- 1c. the agent the board read stays where it was in the tree, marked with the board ---
            await run("1c. opening the board moves no agent in the tree: the chat it reads keeps its row, its place and its indent, and says › and the board's name", async (name) => {
                const rows = await treeAgentRows();
                const agentBox = await box(`[data-agent-tree] [data-agent-row="${A}"]`);
                const mark = await bubbleMark(A);
                const arrow = await h.ev(`document.querySelector(${q(`[data-agent-tree] [data-tree-where="${A}"]`)})?.textContent?.includes("›") ?? false`);
                const boardExtras = await count(`${TREE_ROW(B1)} [data-tree-board-chat], ${TREE_ROW(B1)} [data-tree-board-fold], ${TREE_ROW(B1)} button`);
                await shot("1c-tree-unmoved");
                rec(
                    name,
                    rowsBefore != null &&
                        rows.join() === rowsBefore.join() &&
                        agentBox != null &&
                        agentBoxBefore != null &&
                        near(agentBox.l, agentBoxBefore.l, 2) &&
                        mark === B1_NAME &&
                        arrow &&
                        boardExtras === 0,
                    { rowsBefore, rows, agentBox, agentBoxBefore, mark, arrow, boardExtras }
                );
            });

            await run("1c2. the pointer on a bubble outlines its agent's row in the tree and no other; off it, no row is outlined", async (name) => {
                const lit = () => h.ev(`[...document.querySelectorAll("[data-agent-tree] [data-origin-lit]")].map((e) => e.closest("[data-agent-row]")?.getAttribute("data-agent-row") ?? "other")`);
                const at = await h.ev(`(() => { const r = document.querySelector(${q(BUBBLE(A))})?.getBoundingClientRect(); return r == null ? null : { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`);
                const before = await lit();
                if (at != null) await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", ...at });
                await new Promise((r) => setTimeout(r, 300));
                const on = await lit();
                await shot("1c2-bubble-row-lit");
                if (at != null) await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: at.x - 300, y: at.y - 200 });
                await new Promise((r) => setTimeout(r, 300));
                const off = await lit();
                rec(name, at != null && before.length === 0 && on.join() === A && off.length === 0, { at, before, on, off });
            });

            // --- 2. the status line: there only while the drawer works or the latest turn failed ---
            await run("2. with no turn answering, the status line shows only a failed latest turn (Couldn't draw, its reason, Retry); drawn, forwarded, stopped and an earlier failed turn show none", async (name) => {
                const now = Date.now();
                const reason = "the drawer could not read the transcript";
                const failedTurn = runningTurn(now, { state: "failed", reason, answeredts: now - 1000 });
                // a failed latest turn first: the line shows, so a later "none" is the line gone and not one that never drew
                await putTurns(h, B1, [...baseTurns(now), failedTurn]);
                const shown = await until(async () => (await statusLine())?.state === "failed");
                const failed = await statusLine();
                const lines = await statusCount();
                const stopHidden = (await count(`${STAGE(B1)} [data-board-status-stop]`)) === 0;
                await shot("2-status-failed");
                // no line with only drawn and forwarded turns, nor with a stopped one last, nor when a drawn turn follows the
                // failed one; each is put and given a moment, as the line leaves on an exit animation
                const none = async (turns) => {
                    await putTurns(h, B1, turns);
                    await until(async () => (await statusCount()) === 0);
                    await polishNap(400);
                    return (await statusCount()) === 0;
                };
                const base = baseTurns(now);
                const afterDrawn = await none([base[0], base[1], failedTurn, base[2]]);
                const onlyDrawn = await none(base);
                const forwardedLast = await none(lastTurn(now, TB));
                const stoppedLast = await none([...base, runningTurn(now, { state: "stopped", answeredts: now - 1000 })]);
                // as the steps after expect: the base talk, no line
                await putTurns(h, B1, base);
                rec(
                    name,
                    shown &&
                        failed?.state === "failed" &&
                        failed.turn === TD &&
                        failed.label === "Couldn't draw" &&
                        failed.labelClass.includes("text-error") &&
                        failed.text === "add the build step" &&
                        failed.reason === `${reason} · nothing changed` &&
                        failed.buttons.join() === "Retry" &&
                        lines === 1 &&
                        stopHidden &&
                        afterDrawn &&
                        onlyDrawn &&
                        forwardedLast &&
                        stoppedLast,
                    { failed, lines, stopHidden, afterDrawn, onlyDrawn, forwardedLast, stoppedLast }
                );
            });

            // --- 4. select a shape on the canvas in Edit: a press in the board cell is no focus change ---
            await run("4. in Edit, a click on a shape selects it and is no focus change: the agent stays the selected one, the header stays its own, the keyboard is not handed to an xterm", async (name) => {
                // a board opens in view mode, where a click does not select: Edit first
                const editOn = await setEdit(B1, true);
                // B1's loose shapes were wrapped in one frame when it opened
                const drawings = await framesNow();
                await canvasPage(`app().updateScene({ appState: { selectedElementIds: {} } }); return true;`);
                await polishNap(300);
                // near the lower-right corner, as step 17a clicks: where a part's Read label never sits, so the click
                // selects the shape instead of opening Read
                const at = await canvasPage(`return pointIn("auth-key", 0.85, 0.8);`);
                await clickAt(at);
                const selectedOk = await until(async () => (await canvasPage(`return selected();`)).join() === "auth-key");
                const picked = await canvasPage(`return selected();`);
                // a press inside the board cell is no focus change: the agent stays the selected one, the header stays its
                // own, and the keyboard is not handed to an xterm
                const afterPress = await state();
                const headerAfterPress = await headerOf();
                const inXterm = await h.ev(`!!document.activeElement?.closest?.(".xterm")`);
                await shot("4-selected");
                // back to view mode, as every board opens: the steps after read B1 as a viewer
                const editOff = await setEdit(B1, false);
                rec(
                    name,
                    editOn &&
                        editOff &&
                        drawings.length === 1 &&
                        drawings[0].name === EARLIER &&
                        selectedOk &&
                        picked.join() === "auth-key" &&
                        afterPress.focus === A &&
                        headerBefore != null &&
                        headerAfterPress === headerBefore &&
                        !inXterm,
                    { at, picked, focus: afterPress.focus, header: [headerBefore, headerAfterPress], inXterm, drawings }
                );
            });

            // --- 5. a turn that answers, is slow, or fails ---
            await run("5a. an answering turn reads Answering · Ns in green on the status line, with no Stop", async (name) => {
                const now = Date.now();
                await putTurns(h, B1, [...baseTurns(now), runningTurn(now)]);
                const shown = await until(async () => (await statusLine())?.state === "answering");
                await polishNap(1200);
                const d = await statusLine();
                const seconds = Number(/(\d+)s$/.exec(d?.label ?? "")?.[1] ?? "NaN");
                const lines = await statusCount();
                await shot("5a-answering");
                rec(
                    name,
                    shown &&
                        d?.turn === TD &&
                        d.label.startsWith("Answering · ") &&
                        d.labelClass.includes("text-success") &&
                        d.text === "add the build step" &&
                        seconds >= 14 &&
                        seconds < 30 &&
                        d.buttons.length === 0 &&
                        // the one line is for the turn the drawer is on, not one per turn
                        lines === 1,
                    { d, seconds, lines }
                );
            });

            await run("5b. a slow turn reads Still answering on the status line, Stop calls BoardAskStopCommand and the line goes with the stopped turn", async (name) => {
                const now = Date.now();
                await putTurns(h, B1, [...baseTurns(now), runningTurn(now, { ts: now - 60_000, startedts: now - 60_000 })]);
                const shown = await until(async () => (await statusLine())?.state === "slow");
                const d = await statusLine();
                await shot("5b-slow");
                const clicked = await click(`${STAGE(B1)} [data-board-status-stop]`);
                await until(async () => (await boardCalls(h, "BoardAskStopCommand")).length === 1);
                const calls = await boardCalls(h, "BoardAskStopCommand");
                // a stopped latest turn shows no line
                const gone = await until(async () => (await statusCount()) === 0);
                rec(
                    name,
                    shown &&
                        d?.turn === TD &&
                        d.label.startsWith("Still answering · ") &&
                        d.labelClass.includes("text-warning") &&
                        d.buttons.join() === "Stop" &&
                        clicked &&
                        calls.length === 1 &&
                        calls[0].project === PROJECT &&
                        calls[0].boardid === B1 &&
                        gone,
                    { d, calls, gone }
                );
            });

            await run("5c. a failed turn reads Couldn't draw on the status line with its reason and Retry calls BoardAskRetryCommand", async (name) => {
                const now = Date.now();
                const reason = "the drawer could not read the transcript";
                await putTurns(h, B1, [...baseTurns(now), runningTurn(now, { state: "failed", reason, answeredts: now - 1000 })]);
                const shown = await until(async () => (await statusLine())?.state === "failed");
                const d = await statusLine();
                await shot("5c-failed");
                const clicked = await click(`${STAGE(B1)} [data-board-status-retry]`);
                await until(async () => (await boardCalls(h, "BoardAskRetryCommand")).length === 1);
                const calls = await boardCalls(h, "BoardAskRetryCommand");
                const retried = await until(async () => (await statusLine())?.state === "answering");
                // the base talk again, so the steps after start with no line under the canvas
                await putTurns(h, B1, baseTurns(Date.now()));
                const cleared = await until(async () => (await statusCount()) === 0);
                rec(
                    name,
                    shown &&
                        d?.turn === TD &&
                        d.label === "Couldn't draw" &&
                        d.labelClass.includes("text-error") &&
                        d.reason === `${reason} · nothing changed` &&
                        d.buttons.join() === "Retry" &&
                        clicked &&
                        calls.length === 1 &&
                        calls[0].turnid === TD &&
                        calls[0].boardid === B1 &&
                        retried &&
                        cleared,
                    { d, calls, retried, cleared }
                );
            });

            // --- 7. the header's name switches between the agent's boards ---
            await run("7. the switcher lists the agent's two boards and switches the stage to the other: the board left is closed and no longer on the stage", async (name) => {
                const opened = await click(`${STAGE(B1)} [data-board-switcher]`);
                await until(async () => (await count(`${STAGE(B1)} [data-board-switch-item]`)) === 2);
                const items = await h.ev(`[...document.querySelectorAll(${q(`${STAGE(B1)} [data-board-switch-item]`)})].map((i) => ({ id: i.getAttribute("data-board-switch-item"), name: i.textContent.replace(/\\s+/g, " ").trim(), current: i.getAttribute("aria-current") }))`);
                await shot("7-switcher");
                const stateBefore = await state();
                const to2 = await click(`${STAGE(B1)} [data-board-switch-item="${B2}"]`);
                const switched = await until(async () => (await state()).split?.boardId === B2);
                const shown2 = await until(async () => (await box(STAGE(B2))) != null);
                const ready2 = await canvasReady(B2);
                const title2 = await text(`${STAGE(B2)} [data-board-name]`);
                const gone1 = (await count(CANVAS(B1))) === 0;
                // the board left is closed: off the stage, off the open list, its tree row no longer in front
                const left = {
                    onStage: await count(STAGE_OF(B1)),
                    cell: await count(`[data-board-cell="${B1}"]`),
                    rowOpen: await h.ev(`document.querySelector(${q(TREE_ROW(B1))})?.hasAttribute("data-tree-board-open") ?? null`),
                };
                // the stage is the other board's, alone in the one grid cell. The switch opens it as any opener does and attaches
                // no agent (boardsplitstore.ts switchBoard → openBoard): the bubbles stay the first board's, the second has
                // none, and the focus stays on the agent that holds the stage, so the board shows with no bubble in its corner
                const stillState = await state();
                const still = {
                    open: stillState.open,
                    stage: stillState.stage,
                    bubbles: stillState.bubbles,
                    focus: stillState.focus,
                    cells: await gridCount(),
                    stages: await count(BOARD),
                    boardCells: await count("[data-board-cell]"),
                    bubble: await count(BUBBLE(A)),
                };
                await shot("7-switched");
                // back: the first board on the stage, the second closed (the second has no bubble, so no window of a chat is open)
                const back = (await click(`${STAGE(B2)} [data-board-switcher]`)) && (await click(`${STAGE(B2)} [data-board-switch-item="${B1}"]`));
                const switchedBack = await until(async () => (await state()).split?.boardId === B1);
                await canvasReady(B1);
                await foldWindows();
                const backState = await state();
                rec(
                    name,
                    opened &&
                        items.length === 2 &&
                        items.map((i) => i.id).sort().join() === [B1, B2].sort().join() &&
                        items.find((i) => i.id === B1)?.current === "true" &&
                        items.find((i) => i.id === B2)?.name.startsWith(B2_NAME) &&
                        to2 &&
                        switched &&
                        shown2 &&
                        ready2 &&
                        title2 === B2_NAME &&
                        gone1 &&
                        left.onStage === 0 &&
                        left.cell === 0 &&
                        left.rowOpen === false &&
                        still.open.join() === KEY(B2) &&
                        still.stage === KEY(B2) &&
                        still.cells === "1" &&
                        still.stages === 1 &&
                        still.boardCells === 1 &&
                        // no agent attached: the agent is no bubble of the second board, the first board keeps it, the focus stays
                        still.bubble === 0 &&
                        (still.bubbles[KEY(B2)] ?? []).length === 0 &&
                        (still.bubbles[KEY(B1)] ?? []).join() === (stateBefore.bubbles[KEY(B1)] ?? []).join() &&
                        (stateBefore.bubbles[KEY(B1)] ?? []).join() === A &&
                        stateBefore.focus != null &&
                        still.focus === stateBefore.focus &&
                        back &&
                        switchedBack &&
                        backState.open.join() === KEY(B1) &&
                        backState.stage === KEY(B1) &&
                        (await count(STAGE_OF(B2))) === 0,
                    { items, title2, gone1, left, still, before: { bubbles: stateBefore.bubbles, focus: stateBefore.focus }, backOpen: backState.open, backStage: backState.stage }
                );
            });

            // --- 8. the board header's x: the agent alone again, the board's bubbles kept for when it opens ---
            await run("8. Close (the board header's x) takes the board off the stage and its tree row with it: the agent in focus shows alone, its bubbles stay the board's, and once the board is active again its row is back and opens it with them", async (name) => {
                const bubbleBefore = await count(BUBBLE(A));
                const clicked = await click(`${STAGE(B1)} [data-board-close]`);
                const closed = await until(async () => (await count(BOARD)) === 0 && (await count("[data-board-cell]")) === 0 && (await state()).split == null && (await gridCount()) === "1");
                // measure once the pane is back to its box
                await until(async () => JSON.stringify(await termBox()) === JSON.stringify(termBefore));
                await polishNap(200);
                const grid = await box(GRID);
                const cell = await box(CELL);
                const chat = await box(`${CELL} [data-agent-chat="${A}"]`);
                const term = await termBox();
                const st = await state();
                const look = await lookOf(A);
                const stacks = await count("[data-chat-bubbles]");
                // Close is dismissBoard (0c5d6285b): the row leaves the tree with the board, kept out by its activets then
                const rowGone = await until(async () => (await count(TREE_ROW(B1))) === 0);
                const hiddenAt = (await hiddenBoards())[KEY(B1)] ?? null;
                await shot("8-closed");
                // the board is active again (its talk with later turns): the row is back, reading closed
                await putTurns(h, B1, baseTurns(Date.now()));
                const rowBack = await until(async () => (await count(TREE_ROW(B1))) === 1);
                const rowOpen = await h.ev(`document.querySelector(${q(TREE_ROW(B1))})?.hasAttribute("data-tree-board-open") ?? null`);
                // opening it again from its tree row: the stage is back with the bubble it had, the board off the hidden list
                const reopened = await click(TREE_ROW(B1));
                const back = await until(async () => (await box(STAGE(B1))) != null && (await count(BUBBLE(A))) === 1);
                await canvasReady(B1);
                // the board comes back with its chat folded to the bubble (a board opens with its chats folded)
                const windowBack = await until(async () => (await lookOf(A)) === "bubble", 4000);
                const stBack = await state();
                const unhidden = !(KEY(B1) in (await hiddenBoards()));
                await shot("8-reopened");
                await foldWindows();
                rec(
                    name,
                    bubbleBefore === 1 &&
                        clicked &&
                        closed &&
                        // the agent is the grid's one cell again, at the grid's full width, its pane the box it had
                        look === "cell" &&
                        stacks === 0 &&
                        near(chat?.l, cell?.l) &&
                        near(chat?.r, cell?.r) &&
                        near(cell?.r, grid?.r, 3) &&
                        (await count(TREE)) === 1 &&
                        JSON.stringify(term) === JSON.stringify(termBefore) &&
                        // the same pane, never rebuilt
                        (await paneKept()) &&
                        // the board left the open list and its entry left storage, the focus stayed on the agent
                        st.split == null &&
                        st.stage == null &&
                        st.focus === A &&
                        !(st.stored ?? "").includes(A) &&
                        // its tree row went with it, hidden at the board's activets
                        rowGone &&
                        typeof hiddenAt === "number" &&
                        // the bubble is still the board's
                        (st.bubbles[KEY(B1)] ?? []).join() === A &&
                        // active again, the row is back and reads closed
                        rowBack &&
                        rowOpen === false &&
                        reopened &&
                        back &&
                        unhidden &&
                        // the bubble stays folded, though the focus is on it
                        windowBack &&
                        stBack.stage === KEY(B1) &&
                        (stBack.bubbles[KEY(B1)] ?? []).join() === A,
                    { grid, cell, chat, look, stacks, rowGone, hiddenAt, rowBack, rowOpen, stored: st.stored, bubbles: st.bubbles, back, unhidden, windowBack, stBack: { stage: stBack.stage, bubbles: stBack.bubbles } }
                );
            });

            // --- 8b. a dense board reads one part at a time ---
            await run("8b. a dense board on the stage: the header counts its parts (inside its Earlier drawings), hovering one offers Read, → and Whole drawing move between them; a small board (B1) reads whole there", async (name) => {
                const CV = `${STAGE(B3)} ${CANVAS(B3)}`;
                const attr = (key) => h.ev(`document.querySelector(${q(CV)})?.dataset.${key} ?? null`);
                const zoom = () => canvasPage(`return app()?.state.zoom.value ?? null;`);
                await openBoardOn(B3);
                const ready = await canvasReady(B3);
                const counted = await until(async () => (await text(`${STAGE(B3)} [data-board-parts-count]`)) === "3 parts");
                const fitZoom = await zoom();
                // the parts are those of the drawing in view: B3's loose shapes, wrapped in one frame as it opened
                const inView = await attr("boardInView");
                const drawing = await canvasPage(`return frames().map((f) => [f.id, f.name]);`);
                // nothing over the board until the pointer is on a part
                const quiet = (await count(`${CV} [data-board-part-hover]`)) === 0;
                const over = await canvasPage(`return centreOf("harness-a");`);
                await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: over.x, y: over.y });
                const hovered = await until(async () => (await count(`${CV} [data-board-part-hover="0"]`)) === 1);
                const hoverText = await text(`${CV} [data-board-part-hover]`);
                const one = (await count(`${CV} [data-board-part-hover]`)) === 1;
                await shot("8b-hover");
                // Read opens its part at a reading size, the header naming it
                const picked = await click(`${CV} [data-board-part-hover]`);
                const inPart = await until(async () => (await attr("boardPart")) === "0");
                await polishNap(600);
                const partZoom = await zoom();
                const partName = await text(`${STAGE(B3)} [data-board-part-name]`);
                const index = await text(`${STAGE(B3)} [data-board-part-index]`);
                const stepperGone = (await count(`${STAGE(B3)} [data-board-parts-count]`)) === 0;
                await shot("8b-part");
                // → from inside the canvas steps to the next part
                await h.ev(`document.querySelector(${q(`${CV} .excalidraw`)})?.focus()`);
                await h.cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 });
                await h.cdp("Input.dispatchKeyEvent", { type: "keyUp", key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 });
                const stepped = await until(async () => (await attr("boardPart")) === "1");
                const nextName = await text(`${STAGE(B3)} [data-board-part-name]`);
                // Whole drawing goes back to the drawing in view and the parts count
                const wholeLabel = await text(`${STAGE(B3)} [data-board-part-whole]`);
                const whole = await click(`${STAGE(B3)} [data-board-part-whole]`);
                const back = await until(async () => (await attr("boardPart")) === "");
                const recounted = await until(async () => (await count(`${STAGE(B3)} [data-board-parts-count]`)) === 1);
                await shot("8b-whole");
                // the pager's › from the whole board starts at the first part
                const started = (await click(`${STAGE(B3)} [data-board-parts-next]`)) && (await until(async () => (await attr("boardPart")) === "0"));
                await click(`${STAGE(B3)} [data-board-close]`);
                await until(async () => (await box(STAGE(B3))) == null);
                // a small board (B1, 440 wide) reads whole on the stage: the board takes the whole grid, so no part is needed
                // (it needed parts only in the half cell of a split, which is gone)
                await openBoardOn(B1);
                const b1Ready = await canvasReady(B1);
                const B1_CV = `${STAGE(B1)} ${CANVAS(B1)}`;
                // the parts are published once the canvas has its size, as B3's header count is
                await polishNap(800);
                const b1Whole = {
                    parts: await h.ev(`document.querySelector(${q(B1_CV)})?.dataset.boardParts ?? null`),
                    stepper: await count(`${STAGE(B1)} [data-board-parts-count]`),
                    width: await h.ev(`document.querySelector(${q(B1_CV)})?.getBoundingClientRect().width ?? null`),
                };
                await shot("8b-small-board-whole");
                await click(`${STAGE(B1)} [data-board-close]`);
                await until(async () => (await box(STAGE(B1))) == null);
                const b1Reads = b1Ready && b1Whole.parts === "0" && b1Whole.stepper === 0 && b1Whole.width != null && b1Whole.width >= 400;
                rec(
                    name,
                    ready &&
                        counted &&
                        fitZoom != null &&
                        fitZoom < 0.665 &&
                        quiet &&
                        hovered &&
                        one &&
                        hoverText === "Read Harness" &&
                        picked &&
                        inPart &&
                        partZoom != null &&
                        partZoom >= 0.7 &&
                        partName === "Harness" &&
                        index === "1/3" &&
                        stepperGone &&
                        stepped &&
                        nextName === "Benchmark" &&
                        drawing.length === 1 &&
                        drawing[0][1] === EARLIER &&
                        inView === drawing[0][0] &&
                        wholeLabel === "Whole drawing" &&
                        whole &&
                        back &&
                        recounted &&
                        started &&
                        // B1 reads whole on the stage
                        b1Reads,
                    {
                        ready,
                        counted,
                        fitZoom,
                        quiet,
                        hovered,
                        one,
                        picked,
                        inPart,
                        inView,
                        drawing,
                        hoverText,
                        partZoom,
                        partName,
                        index,
                        stepperGone,
                        stepped,
                        nextName,
                        wholeLabel,
                        whole,
                        back,
                        recounted,
                        started,
                        b1Ready,
                        b1Whole,
                        b1Reads,
                    }
                );
            });

            await run("8c. reading a part, in Edit the pager's Delete takes the part's shapes off the board, the view goes back to the whole drawing with one part fewer, and the toast's Undo brings it back", async (name) => {
                const CV = `${STAGE(B3)} ${CANVAS(B3)}`;
                const attr = (key) => h.ev(`document.querySelector(${q(CV)})?.dataset.${key} ?? null`);
                const live = (id) => canvasPage(`return (app()?.scene.getNonDeletedElements() ?? []).some((e) => e.id === ${q(id)});`);
                await openBoardOn(B3);
                const ready = await canvasReady(B3);
                const counted = await until(async () => (await text(`${STAGE(B3)} [data-board-parts-count]`)) === "3 parts");
                const opened = (await click(`${STAGE(B3)} [data-board-parts-next]`)) && (await until(async () => (await attr("boardPart")) === "0"));
                const named = await until(async () => (await text(`${STAGE(B3)} [data-board-part-name]`)) === "Harness");
                await polishNap(400);
                await shot("8c-reading-part");
                // the part's Delete shows in Edit only
                const noDeleteInView = (await count(`${STAGE(B3)} [data-board-part-delete]`)) === 0;
                const editOn = await setEdit(B3, true);
                const stillReading = (await attr("boardPart")) === "0";
                const deleted = await click(`${STAGE(B3)} [data-board-part-delete]`);
                const gone = await until(async () => !(await live("harness-a")));
                const whole = await until(async () => (await attr("boardPart")) === "" && (await text(`${STAGE(B3)} [data-board-parts-count]`)) === "2 parts");
                // a save writes live elements only (serializeBoard), so a deleted shape is not in the file at all
                const offFile = await until(async () => {
                    const els = (await boardFile(h, B3))?.elements ?? [];
                    return els.length > 0 && !els.some((e) => e.id === "harness-a" && !e.isDeleted);
                });
                await polishNap(400);
                await shot("8c-part-deleted");
                const undoShown = await until(async () => (await count("[data-notification-action]")) > 0);
                const undone = await h.ev(`(() => { const b = [...document.querySelectorAll("[data-notification-action]")].at(-1); if (!b) return false; b.click(); return true; })()`);
                const back = await until(async () => (await live("harness-a")) && (await text(`${STAGE(B3)} [data-board-parts-count]`)) === "3 parts");
                const inFile = await until(async () => ((await boardFile(h, B3))?.elements ?? []).some((e) => e.id === "harness-a" && !e.isDeleted));
                const editOff = await setEdit(B3, false);
                await click(`${STAGE(B3)} [data-board-close]`);
                await until(async () => (await box(STAGE(B3))) == null);
                rec(
                    name,
                    ready && counted && opened && named && noDeleteInView && editOn && stillReading && editOff && deleted && gone && whole && offFile && undoShown && undone && back && inFile,
                    { ready, counted, opened, named, noDeleteInView, editOn, stillReading, editOff, deleted, gone, whole, offFile, undoShown, undone, back, inFile }
                );
            });

            // --- 8d. the parts pager floats at the canvas's foot, clear of the bubbles and of an open chat window ---
            await run("8d. the board's tools sit in its header and the strip holds the drawings alone; the parts pager floats at the canvas's foot, centred left of the bubbles, and an open chat window pushes it left of the window", async (name) => {
                const AREA = `${STAGE(B3)} [data-board-canvas-area]`;
                const PAGER = `${STAGE(B3)} [data-board-pager]`;
                await openBoardOn(B3);
                const ready = await canvasReady(B3);
                const counted = await until(async () => (await text(`${STAGE(B3)} [data-board-parts-count]`)) === "3 parts");
                const toolsInHeader =
                    (await count(`${STAGE(B3)} [data-board-header] [data-board-edit]`)) === 1 &&
                    (await count(`${STAGE(B3)} [data-board-header] [data-board-model-toggle]`)) === 1 &&
                    (await count(`${STAGE(B3)} [data-board-strip] [data-board-edit]`)) === 0 &&
                    (await count(`${STAGE(B3)} [data-board-strip] [data-board-parts-count]`)) === 0;
                await polishNap(500);
                const area = await box(AREA);
                const pager = await box(PAGER);
                const bubbles = await box("[data-chat-bubbles]");
                // Excalidraw's zoom controls in the canvas's lower left: the union of what its footer row draws
                const zoomBox = () =>
                    h.ev(`(() => {
                        const row = document.querySelector(${q(`${STAGE(B3)} .layer-ui__wrapper__footer-left`)});
                        const bs = [...(row?.children ?? [])].map((c) => c.getBoundingClientRect()).filter((b) => b.width > 0 && b.height > 0);
                        if (bs.length === 0) return null;
                        return { l: Math.round(Math.min(...bs.map((b) => b.left))), t: Math.round(Math.min(...bs.map((b) => b.top))), r: Math.round(Math.max(...bs.map((b) => b.right))), b: Math.round(Math.max(...bs.map((b) => b.bottom))) };
                    })()`);
                // beside the zoom controls, or lifted over them: never on them
                const offZoom = (p, z) => p != null && (z == null || p.l >= z.r || p.b <= z.t);
                const zoom = await zoomBox();
                await shot("8d-pager-whole");
                // at the foot, inside the canvas, and clear of the bubble stack in its corner
                const atFoot = area != null && pager != null && pager.b <= area.b - 8 && pager.b >= area.b - 32 && offZoom(pager, zoom);
                const clearOfBubbles = pager != null && (bubbles == null || pager.r <= bubbles.l);
                // reading a part, then the chat window of the board's bubble opens over the canvas's right side
                const opened = (await click(`${PAGER} [data-board-parts-next]`)) && (await until(async () => (await text(`${PAGER} [data-board-part-index]`)) === "1/3"));
                const named = (await text(`${PAGER} [data-board-part-name]`)) === "Harness";
                const bubbleId = await h.ev(`document.querySelector("[data-chat-bubbles] [data-chat-bubble]")?.getAttribute("data-chat-bubble") ?? null`);
                await AC.agentPage(
                    h,
                    `const C = await mod("app/view/agents/chatbubblestore.ts");
                    globalStore.set(C.bubbleOpenAtom, new Set([${q(bubbleId ?? "")}]));
                    return true;`
                );
                const windowed = bubbleId != null && (await until(async () => (await lookOf(bubbleId)) === "window", 4000));
                await polishNap(700);
                const win = await box(`[data-agent-terminal="${bubbleId}"]`);
                const moved = await box(PAGER);
                await shot("8d-pager-window");
                // the foot left clear runs from the zoom controls to the window: the pager stands centred in it, clear of
                // both, while it fits there with its 12px margins (boardcover.ts pagerPlace); else it may meet the window
                // but still never covers the zoom controls
                const zoomNow = await zoomBox();
                const from = zoomNow != null && area != null ? zoomNow.r - area.l : 0;
                const seen = win != null && area != null ? win.l - area.l : null;
                const fits = moved != null && seen != null && seen - from >= moved.w + 24;
                const clearOfWindow =
                    moved != null &&
                    seen != null &&
                    offZoom(moved, zoomNow) &&
                    (!fits || (moved.r <= win.l && near((moved.l + moved.r) / 2, area.l + (from + seen) / 2, 3)));
                await foldWindows();
                await click(`${STAGE(B3)} [data-board-close]`);
                await until(async () => (await box(STAGE(B3))) == null);
                rec(
                    name,
                    ready && counted && toolsInHeader && atFoot && clearOfBubbles && opened && named && windowed && clearOfWindow,
                    { ready, counted, toolsInHeader, area, pager, bubbles, zoom, atFoot, clearOfBubbles, opened, named, windowed, win, zoomNow, moved, seen, fits, clearOfWindow }
                );
            });

            // --- 9. another agent in focus: it shows alone, no canvas stays behind; its bubble brings the board back ---
            await run("9. focusing an agent that is no bubble of the board shows that agent alone, with no board in the DOM; focusing the bubble again shows the board with its window open", async (name) => {
                await openBoardOn(B1);
                await canvasReady(B1);
                const stageBefore = await count(BOARD);
                // the fourth agent: an agent of the project, no bubble of any board
                const D = ctx.fourth.tabId;
                await AC.focusAgent(h, D);
                const gone = await until(async () => (await count(".excalidraw")) === 0 && (await count("[data-board-cell]")) === 0 && (await count(BOARD)) === 0);
                const cellsAlone = await gridCount();
                const dShown = await shownCells(`[data-agent-terminal="${D}"]`);
                const stAway = await state();
                await shot("9-other-alone");
                // the board is still open and the bubble still its: focusing the bubble from anywhere shows the board, the
                // bubble folded (a board comes on the stage with its chats folded)
                await AC.focusAgent(h, A);
                const back = await until(async () => (await shownCells("[data-board-cell]")) === 1);
                const ready = await canvasReady(B1);
                const windowed = await until(async () => (await lookOf(A)) === "bubble", 4000);
                const stBack = await state();
                await shot("9-bubble-focused");
                await foldWindows();
                rec(
                    name,
                    stageBefore === 1 &&
                        gone &&
                        cellsAlone === "1" &&
                        dShown === 1 &&
                        stAway.stage == null &&
                        stAway.open.join() === KEY(B1) &&
                        back &&
                        ready &&
                        windowed &&
                        stBack.stage === KEY(B1) &&
                        (stBack.bubbles[KEY(B1)] ?? []).join() === A,
                    { stageBefore, gone, cellsAlone, dShown, away: { stage: stAway.stage, open: stAway.open }, back, ready, windowed, stage: stBack.stage, bubbles: stBack.bubbles }
                );
                await closeBoardOn();
                await AC.focusAgent(h, A);
                await until(async () => (await gridCount()) === "1" && (await count(BOARD)) === 0);
            });

            // --- 10. a Review pane open on the agent: opening the board closes it and shows the board, Chat in the bubble ---
            await run("10. with a Review pane open, opening the board closes it and puts the board on the stage with Chat in the agent's bubble", async (name) => {
                await AC.focusAgent(h, A);
                await AC.agentPage(
                    h,
                    `const D = await mod("app/view/agents/docreviewstore.ts");
                    globalStore.set(D.docReviewStateAtom(${q(A)}), {
                        askId: "boards-split-review", path: ${q(ctx.review)}, doc: "markdown", mode: "review", tab: "changes",
                        wholeFile: false, comments: [], generalNote: "", lastSend: null,
                    });
                    return true;`
                );
                const reviewUp = await until(async () => (await count("[data-doc-review-pane]")) > 0);
                const before = await state();
                await shot("10-review-before");
                await openBoardOn(B1);
                const shown = await until(async () => (await box(STAGE(B1))) != null);
                const reviewGone = await until(async () => (await count("[data-doc-review-pane]")) === 0);
                // Chat is drawn in the agent's cell, a bubble under the board
                const chat = await box(`${CELL} [data-agent-chat="${A}"]`);
                const st = await state();
                const cells = await gridCount();
                const bubble = await count(BUBBLE(A));
                await canvasReady(B1);
                await shot("10-review-open");
                rec(
                    name,
                    reviewUp &&
                        before.review === "review" &&
                        shown &&
                        reviewGone &&
                        st.review === "terminal" &&
                        st.chat === "chat" &&
                        chat != null &&
                        bubble === 1 &&
                        cells === "1" &&
                        st.stage === KEY(B1) &&
                        st.split?.boardId === B1,
                    { reviewUp, before: before.review, after: st.review, chat, bubble, cells, stage: st.stage, split: st.split }
                );
                await closeBoardOn();
                await until(async () => (await gridCount()) === "1");
                await AC.agentPage(h, `const D = await mod("app/view/agents/docreviewstore.ts"); globalStore.set(D.docReviewStateAtom(${q(A)}), null); return true;`);
            });

            // --- 10b. the agent in Terminal chat mode: opening the board switches it to Chat ---
            await run("10b. in Terminal chat mode with the board closed no stage is drawn; opening the board switches the agent to Chat and puts the board on the stage", async (name) => {
                await AC.focusAgent(h, A);
                await AC.agentPage(h, `window.__arcChatMode.set(${q(A)}, "terminal"); return true;`);
                const chatGone = await until(async () => (await count(`${CELL} [data-agent-chat="${A}"]:not([data-chat-leaving])`)) === 0);
                await closeBoardOn();
                const before = await state();
                const stagesBefore = await count(BOARD);
                await shot("10b-terminal");
                await openBoardOn(B1);
                const shown = await until(async () => (await box(STAGE(B1))) != null);
                const chatBack = await until(async () => (await count(`${CELL} [data-agent-chat="${A}"]:not([data-chat-leaving])`)) === 1);
                const st = await state();
                await canvasReady(B1);
                await shot("10b-chat");
                rec(
                    name,
                    chatGone &&
                        stagesBefore === 0 &&
                        before.chat === "terminal" &&
                        before.stage == null &&
                        shown &&
                        chatBack &&
                        st.chat === "chat" &&
                        st.stage === KEY(B1) &&
                        st.split?.boardId === B1,
                    { chatGone, stagesBefore, before: before.chat, after: st.chat, chatBack, stage: st.stage, split: st.split }
                );
            });

            // --- 13. the chat picker makes the picked agent a bubble of the board, and the chat it reads ---
            await run("13. the header's chat picker lists the project's chats; the picked agent becomes a bubble of the board and the chat it reads, its tree row unmoved and marked › with the board", async (name) => {
                await openBoardOn(B1);
                await until(async () => (await shownCells(STAGE(B1))) === 1);
                const chatAt = () => h.ev(`document.querySelector(${q(`${STAGE(B1)} [data-board-chat]`)})?.getAttribute("data-board-chat") ?? null`);
                const bubblesNow = () => h.ev(`[...document.querySelectorAll("[data-chat-bubbles] [data-chat-bubble]")].map((b) => b.getAttribute("data-chat-bubble"))`);
                const callsBefore = (await boardCalls(h, "BoardTakeOverCommand")).length;
                const bubblesBefore = await bubblesNow();
                const treeRowsBefore = await treeAgentRows();
                // a running chat is the picker's icon alone: its name is in the label
                const chatBefore = await h.ev(`document.querySelector(${q(`${STAGE(B1)} [data-board-chat]`)})?.getAttribute("aria-label") ?? null`);
                const readBefore = await chatAt();
                const opened = await click(`${STAGE(B1)} [data-board-chat]`);
                const listed = await until(async () => (await count(`${STAGE(B1)} [data-board-chat-item]`)) >= 2);
                await shot("13-chat-picker");
                const picked = await click(`${STAGE(B1)} [data-board-chat-item="${B}"]`);
                // the picked agent is a bubble of the board now, and the board reads it: wavesrv is told to move the board to it
                const bubbled = await until(async () => (await count(BUBBLE(B))) === 1);
                const moved = await until(async () => (await chatAt()) === B);
                const calls = await boardCalls(h, "BoardTakeOverCommand");
                // a running chat is the picker's icon alone: its name is in the label
                const chatAfter = await h.ev(`document.querySelector(${q(`${STAGE(B1)} [data-board-chat]`)})?.getAttribute("aria-label") ?? null`);
                // the stage stays as it was: one cell, the board's, and the agent in focus is still the first
                const cells = await gridCount();
                const bubblesAfter = await bubblesNow();
                const st = await state();
                // the picked agent's tree row stays where it was, marked with the board
                const treeRowsAfter = await treeAgentRows();
                const markB = await bubbleMark(B);
                await shot("13-chat-moved");
                const last = calls.at(-1);
                rec(
                    name,
                    readBefore === A &&
                        bubblesBefore.join() === A &&
                        opened &&
                        listed &&
                        picked &&
                        bubbled &&
                        moved &&
                        calls.length > callsBefore &&
                        last?.boardid === B1 &&
                        last?.tabid === B &&
                        // the bubbles in attach order, the picked one last, both the board's
                        bubblesAfter.join() === [A, B].join() &&
                        (st.bubbles[KEY(B1)] ?? []).join() === [A, B].join() &&
                        cells === "1" &&
                        st.stage === KEY(B1) &&
                        st.focus === A &&
                        chatAfter !== chatBefore &&
                        treeRowsAfter.join() === treeRowsBefore.join() &&
                        markB === B1_NAME,
                    { opened, listed, picked, bubbled, moved, call: last, calls: calls.length - callsBefore, chatBefore, chatAfter, cells, bubblesBefore, bubblesAfter, focus: st.focus, treeRowsBefore, treeRowsAfter, markB }
                );
                // back to the first chat, so the steps after read it as before: attaching it again makes it the last bubble
                await click(`${STAGE(B1)} [data-board-chat]`);
                await until(async () => (await count(`${STAGE(B1)} [data-board-chat-item="${A}"]`)) === 1);
                await click(`${STAGE(B1)} [data-board-chat-item="${A}"]`);
                await until(async () => (await chatAt()) === A);
            });

            // --- 13b. folded, the tree's peek card lists the board's bubbles as plain rows, with no board frame, and the board as a row of its own ---
            await run("13b. with the tree folded, the peek card lists the board's two bubbles as plain agent rows, with no board frame, and the board as its own row, lit as the board in front; the strip gives each bubble its own dot and the board its mark", async (name) => {
                // the bubbles step 13 left: A and B, both the board's
                const bubbles = ((await state()).bubbles[KEY(B1)] ?? []).slice().sort();
                const setFolded = (v) =>
                    AC.agentPage(
                        h,
                        `const S = await mod("app/view/boards/boardsplitstore.ts");
                        globalStore.set(S.treeFoldedAtom, ${v});
                        return true;`
                    );
                await setFolded(true);
                const stripUp = await until(async () => (await count("[data-tree-peek-dots]")) === 1);
                // Alt held opens the card at once, as a pause on the strip does (treepeekmodel.ts peekShown)
                const setAlt = (on) =>
                    AC.agentPage(
                        h,
                        `const D = await mod("app/cockpit/digithints.ts");
                        globalStore.set(D.digitHintAtom, ${on ? '"alt"' : "null"});
                        return true;`
                    );
                await setAlt(true);
                const opened = await until(async () => (await count("[data-tree-peek]")) === 1, 3000);
                await polishNap(300);
                const rows = await h.ev(`[...document.querySelectorAll("[data-tree-peek] [data-tree-peek-row]")].map((r) => r.getAttribute("data-tree-peek-row"))`);
                const frames = await count("[data-tree-peek-board]");
                const boardRow = await count(`[data-tree-peek] [data-tree-peek-board-row="${KEY(B1)}"][data-tree-peek-board-shown]`);
                const boardMark = await count(`[data-tree-peek-dots] [data-tree-peek-board-mark="${KEY(B1)}"][data-tree-peek-board-shown]`);
                await shot("13b-peek-board");
                await setAlt(false);
                await setFolded(false);
                await until(async () => (await count("[data-tree-peek-dots]")) === 0);
                rec(
                    name,
                    bubbles.join() === [A, B].sort().join() &&
                        stripUp &&
                        opened &&
                        bubbles.every((id) => rows.includes(id)) &&
                        frames === 0 &&
                        boardRow === 1 &&
                        boardMark === 1,
                    { bubbles, stripUp, opened, rows, frames, boardRow, boardMark }
                );
            });

            // --- 13c. a double-click on a bubble's tree row shows its chat alone, a second keeps it alone, the board's own row brings the board back ---
            // (boardbubbles.ts aloneOnDoubleClick: an agent already alone stays so, its chat taken to the end; the board comes back from its own row or the chat's board chip)
            await run("13c. a double-click on a bubble's tree row shows the agent alone, its chat the whole stage, the board still open and the agent still its bubble; a second double-click keeps it alone; the board's own tree row brings the board back over it, the agent its bubble again", async (name) => {
                await openBoardOn(B1);
                await until(async () => (await shownCells(STAGE(B1))) === 1);
                const ROW = `[data-agent-row="${A}"]`;
                // a real double-click: two presses, the second with clickCount 2, so the row gets click, click, dblclick
                const dbl = async () => {
                    await h.ev(`document.querySelector(${q(ROW)})?.scrollIntoView({ block: "center" })`);
                    const r = await box(ROW);
                    if (r == null) return false;
                    const x = r.l + Math.min(60, r.w / 2);
                    const y = r.t + 10;
                    for (const clickCount of [1, 2]) {
                        await h.cdp("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount });
                        await h.cdp("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount });
                    }
                    return true;
                };
                const before = await state();
                const first = await dbl();
                const alone = await until(async () => (await state()).stage == null && (await shownCells(STAGE(B1))) === 0);
                const st1 = await state();
                const look1 = await lookOf(A);
                await shot("13c-alone");
                // a second double-click on the agent shown alone keeps it alone: the board does not come back over it. A put-back
                // would be at once (the click's own write), so a short wait is enough to see that none comes
                const second = await dbl();
                await polishNap(700);
                const st2 = await state();
                const look2 = await lookOf(A);
                const boardCells2 = await shownCells(STAGE(B1));
                await shot("13c-still-alone");
                // the board comes back from its own tree row (openBoard): in front again, the agent its bubble over it
                const rowClicked = await click(TREE_ROW(B1));
                const back = await until(async () => (await state()).stage === KEY(B1) && (await shownCells(STAGE(B1))) === 1);
                const bubbleBack = await until(async () => (await count(BUBBLE(A))) === 1);
                const st3 = await state();
                await shot("13c-back");
                rec(
                    name,
                    before.stage === KEY(B1) &&
                        first &&
                        alone &&
                        st1.focus === A &&
                        look1 === "cell" &&
                        st1.open.includes(KEY(B1)) &&
                        (st1.bubbles[KEY(B1)] ?? []).includes(A) &&
                        second &&
                        st2.stage == null &&
                        st2.focus === A &&
                        look2 === "cell" &&
                        boardCells2 === 0 &&
                        st2.open.includes(KEY(B1)) &&
                        rowClicked &&
                        back &&
                        bubbleBack &&
                        st3.focus === A &&
                        (st3.bubbles[KEY(B1)] ?? []).includes(A),
                    {
                        before: before.stage,
                        first,
                        alone,
                        st1: { stage: st1.stage, focus: st1.focus, open: st1.open },
                        look1,
                        second,
                        st2: { stage: st2.stage, focus: st2.focus, open: st2.open },
                        look2,
                        boardCells2,
                        rowClicked,
                        back,
                        bubbleBack,
                        st3: { stage: st3.stage, focus: st3.focus, bubbles: st3.bubbles },
                    }
                );
            });

            // --- 13d. the double-click that shows a bubble alone also takes its Chat to the end ---
            await run("13d. with the other bubble in focus, a double-click on a bubble's tree row shows the agent alone with its Chat at the end: from its open window with turns unread, and folded with its Chat read up the conversation", async (name) => {
                const ROW = `[data-agent-row="${A}"]`;
                const SCROLLER = `${CELL} [data-chat-scroller]`;
                const dbl = async () => {
                    await h.ev(`document.querySelector(${q(ROW)})?.scrollIntoView({ block: "center" })`);
                    const r = await box(ROW);
                    if (r == null) return false;
                    const x = r.l + Math.min(60, r.w / 2);
                    const y = r.t + 10;
                    for (const clickCount of [1, 2]) {
                        await h.cdp("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount });
                        await h.cdp("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount });
                    }
                    return true;
                };
                // the Chat's scroll: px left under the view, and whether it scrolls at all
                const scroll = () =>
                    h.ev(`(() => {
                        const el = document.querySelector(${q(SCROLLER)});
                        if (el == null || el.clientHeight === 0) return null;
                        return { gap: Math.round(el.scrollHeight - el.scrollTop - el.clientHeight), tall: el.scrollHeight > el.clientHeight + 200 };
                    })()`);
                // A and B the bubbles of B1 in front (13 made B one), A's window open with its Chat read up at the top, then
                // the focus on B (A out of focus is off screen, so turns it finishes count as unread); `fold` folds A's window
                const prep = async (fold) => {
                    await openBoardOn(B1);
                    await until(async () => (await shownCells(STAGE(B1))) === 1);
                    await AC.agentPage(
                        h,
                        `const C = await mod("app/view/agents/chatbubblestore.ts");
                        globalStore.set(C.bubbleOpenAtom, new Set([${q(A)}]));
                        return true;`
                    );
                    const opened = await until(async () => (await lookOf(A)) === "window" && (await scroll()) != null, 3000);
                    await polishNap(400);
                    await h.ev(`(() => { const el = document.querySelector(${q(SCROLLER)}); if (el) el.scrollTop = 0; return true; })()`);
                    await polishNap(300);
                    const up = await scroll();
                    await AC.focusAgent(h, B);
                    const away = await until(async () => (await state()).focus === B && (await state()).stage === KEY(B1));
                    await AC.agentPage(
                        h,
                        `const C = await mod("app/view/agents/chatbubblestore.ts");
                        globalStore.set(C.bubbleOpenAtom, new Set(${fold ? "[]" : `[${q(A)}]`}));
                        return true;`
                    );
                    await polishNap(300);
                    const look = await lookOf(A);
                    const ok = opened && away && up != null && up.tall && up.gap > 200 && look === (fold ? "bubble" : "window");
                    return { ok, opened, up, away, look };
                };
                const showAlone = async () => {
                    const clicked = await dbl();
                    const alone = await until(async () => (await state()).stage == null && (await shownCells(STAGE(B1))) === 0);
                    // the jump scrolls smoothly: wait for it to land, then a moment more, so a later scroll (the first
                    // unread turn's) would show
                    const atEnd = await until(async () => ((await scroll())?.gap ?? 999) <= 4, 3000);
                    await polishNap(600);
                    const end = await scroll();
                    return { clicked, alone, atEnd, stays: (end?.gap ?? 999) <= 4, end, focus: (await state()).focus };
                };
                const done = (r) => r.clicked && r.alone && r.atEnd && r.stays && r.focus === A;

                // the open window, with turns A finished while out of focus (Chat would open at the first of them)
                const prep1 = await prep(false);
                await AC.agentPage(
                    h,
                    `const U = await mod("app/view/agents/unreadagentsstore.ts");
                    U.markTurnsUnread(${q(A)}, 3);
                    return true;`
                );
                await polishNap(200);
                const unread = await showAlone();
                await shot("13d-alone-at-end-unread");

                // folded, its Chat read up the conversation (the place Chat keeps)
                const prep2 = await prep(true);
                const read = await showAlone();
                await shot("13d-alone-at-end");

                rec(name, prep1.ok && done(unread) && prep2.ok && done(read), { prep1, unread, prep2, read });
            });

            // --- 15. a board is no drag source: an agent is dragged onto it, never the other way ---
            await run("15. a board on the stage has no drag handle and no Expand button, and its tree row is not draggable: only an agent is dragged onto a board", async (name) => {
                await openBoardOn(B1);
                await until(async () => (await shownCells(STAGE(B1))) === 1);
                const bar = await count(`${STAGE(B1)} [data-board-cell-bar]`);
                const draggableHeader = await count(`${STAGE(B1)} [data-board-header][draggable="true"]`);
                const grips = await count(`${STAGE(B1)} [data-board-header] [title="Drag to rearrange"]`);
                const expand = await count(`${STAGE(B1)} [data-board-expand]`);
                const rowDraggable = await h.ev(`document.querySelector(${q(TREE_ROW(B1))})?.getAttribute("draggable") ?? null`);
                const header = await count(`${STAGE(B1)} [data-board-header]`);
                await shot("15-no-drag-handle");
                rec(
                    name,
                    header === 1 && bar === 0 && draggableHeader === 0 && grips === 0 && expand === 0 && rowDraggable !== "true",
                    { header, bar, draggableHeader, grips, expand, rowDraggable }
                );
            });

            // --- 16. the tree row shows the board alone on the stage ---
            await run("16. clicking a board's tree row shows it alone on the stage, its chat kept as a bubble; the header's x goes back to the agent", async (name) => {
                await closeBoardOn();
                await AC.focusAgent(h, A);
                await until(async () => (await gridCount()) === "1" && (await count(BOARD)) === 0);
                const clicked = await click(TREE_ROW(B1));
                const alone = await until(async () => (await count(STAGE_OF(B1))) === 1);
                const ready = await canvasReady(B1);
                const gridCells = await gridCount();
                const selected = await h.ev(`document.querySelector(${q(TREE_ROW(B1))})?.hasAttribute("data-tree-board-open") ?? null`);
                const chat = await h.ev(`document.querySelector(${q(`${STAGE_OF(B1)} [data-board-chat]`)})?.getAttribute("data-board-chat") ?? null`);
                const noExpand = (await count(`${STAGE_OF(B1)} [data-board-expand]`)) === 0;
                const bubble = await count(BUBBLE(A));
                await polishNap(300);
                await shot("16-board-alone");
                const closed = await click(`${STAGE_OF(B1)} [data-board-close]`);
                const back = await until(async () => (await count(BOARD)) === 0 && (await shownCells(CELL)) === 1);
                rec(
                    name,
                    clicked && alone && ready && gridCells === "1" && bubble === 1 && selected === true && chat === A && noExpand && closed && back,
                    { clicked, alone, ready, gridCells, bubble, selected, chat, noExpand, closed, back }
                );
            });

            // --- 17. a board opens as a viewer: Excalidraw's view mode, with an Edit switch in the strip above the canvas ---
            await run("17a. a board opens in view mode: no drawing toolbar, Edit not pressed, and a drag across a shape pans and moves nothing", async (name) => {
                await closeBoardOn();
                await openBoardOn(B1);
                const ready = await canvasReady(B1);
                await polishNap(600);
                const mode = await readMode(B1);
                const strip = await box(`${STAGE(B1)} [data-board-strip]`);
                const canvasBox = await box(`${STAGE(B1)} ${CANVAS(B1)}`);
                // a drag from the lower right of "SQLite" (85 % across, 80 % down), as a pointer would: clear of the shape's
                // centre, where a part's Read label would sit
                const from = await canvasPage(`
                    const el = app().scene.getNonDeletedElements().find((e) => e.id === "sqlite");
                    return { ...pointIn("sqlite", 0.85, 0.8), at: [el.x, el.y], view: view() };`);
                // the pointer is on the canvas, not on the label: the first move, then what sits under the point
                await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: from.x, y: from.y });
                const hit = await h.ev(`document.elementFromPoint(${from.x}, ${from.y})?.tagName ?? null`);
                await dragBy(from, DRAG_PX);
                await polishNap(400);
                const after = await canvasPage(`
                    const el = app().scene.getNonDeletedElements().find((e) => e.id === "sqlite");
                    return { at: [el.x, el.y], view: view() };`);
                await shot("17a-view-mode");
                const stripAbove = strip != null && canvasBox != null && strip.b <= canvasBox.t + 2;
                const stripAligned = strip != null && canvasBox != null && near(strip.l, canvasBox.l, 3);
                const unmoved = from.at.join() === after.at.join();
                const panned = Math.abs(after.view.scrollX - from.view.scrollX) + Math.abs(after.view.scrollY - from.view.scrollY) > 5;
                rec(
                    name,
                    ready &&
                        mode.attr === "true" &&
                        mode.viewMode === true &&
                        !mode.toolbar &&
                        mode.edit === "false" &&
                        // the strip is the canvas column's first row, right above the canvas
                        stripAbove &&
                        stripAligned &&
                        // the press lands on the canvas, so Excalidraw sees it
                        hit === "CANVAS" &&
                        // the drag moved the view and not the shape
                        unmoved &&
                        panned,
                    { ready, mode, strip, canvasBox, stripAbove, stripAligned, from, hit, after, unmoved, panned }
                );
            });

            await run("17c. Edit brings the drawing toolbar back and a shape can be selected; Edit again returns to view mode with nothing selected", async (name) => {
                const on = await setEdit(B1, true);
                const editing = await readMode(B1);
                await canvasPage(`app().updateScene({ appState: { selectedElementIds: { "auth-key": true } } }); return true;`);
                const picked = await until(async () => (await canvasPage(`return selected();`)).join() === "auth-key");
                await shot("17c-edit");
                const off = await setEdit(B1, false);
                const cleared = await until(async () => (await canvasPage(`return selected();`)).length === 0);
                const viewing = await readMode(B1);
                await shot("17c-view-again");
                rec(
                    name,
                    on &&
                        editing.attr === "false" &&
                        editing.viewMode === false &&
                        editing.toolbar &&
                        editing.edit === "true" &&
                        picked &&
                        off &&
                        cleared &&
                        viewing.attr === "true" &&
                        viewing.viewMode === true &&
                        !viewing.toolbar &&
                        viewing.edit === "false" &&
                        viewing.selected.length === 0,
                    { editing, picked, viewing }
                );
            });

            // --- 18. drawings: each answer is a numbered frame, listed in the strip's row ---
            await run("18a. an old board the drawer drew on opens as one drawing: the row has one chip, 1 Earlier drawings, current, and the saved file holds that frame", async (name) => {
                await closeBoardOn();
                await putBoard(h, { id: B4, name: B4_NAME, project: PROJECT, agent: { tabid: A, title: AGENT_TITLE }, turns: [drewBefore("t-b4-old", Date.now(), ["host-box", "key-box"])], elements: ELEMENTS_4, createdts: Date.now() - 5_400_000 });
                await openBoardOn(B4);
                const ready = await canvasReady(B4);
                await until(async () => (await rowNow()).length === 1);
                const chips = await rowNow();
                // the canvas saves the board once it holds its frame
                let saved = [];
                const wrote = await until(async () => (saved = await framesInFile(B4)).length === 1);
                const file = await boardFile(h, B4);
                const inFrame = (file?.elements ?? []).filter((e) => e.frameId === saved[0]?.id && !e.isDeleted).length;
                const strip = await box(`${STAGE(B4)} [data-board-strip]`);
                const canvasBox = await box(`${STAGE(B4)} ${CANVAS(B4)}`);
                await shot("18a-earlier-drawings");
                rec(
                    name,
                    ready &&
                        chips.length === 1 &&
                        chips[0].n === "1" &&
                        chips[0].title === EARLIER &&
                        chips[0].current &&
                        !chips[0].fresh &&
                        wrote &&
                        saved[0].id === chips[0].id &&
                        saved[0].name === EARLIER &&
                        saved[0].customData?.arcDrawing === 1 &&
                        // the two boxes and their two labels are inside it
                        inFrame === 4 &&
                        file?.rev !== "rev-0" &&
                        strip != null &&
                        canvasBox != null &&
                        strip.b <= canvasBox.t + 2,
                    { chips, saved: saved.map((f) => ({ id: f.id, name: f.name, customData: f.customData })), inFrame, rev: file?.rev, strip, canvasBox }
                );
            });

            await run("18b. on the stage an answer with a title lands as drawing 2: its chip enters and is current, the view eases to it and its frame ends inside the canvas", async (name) => {
                const reduced = await h.ev(`matchMedia("(prefers-reduced-motion: reduce)").matches`);
                // the board on the stage always takes the whole grid, whatever room a drawing has: its wrapper is the grid's
                // area and its cell fills the wrapper (bcb67fe82 dropped Expand and the always-"true" data-board-expanded)
                const grid = await box(GRID);
                const wrap = await box(STAGE_OF(B4));
                const cell = await box(STAGE(B4));
                const fillsGrid =
                    grid != null &&
                    wrap != null &&
                    cell != null &&
                    ["l", "r", "t", "b"].every((k) => near(wrap[k], grid[k], 4) && near(cell[k], wrap[k], 4));
                const before = await framesNow();
                // the view once per animation frame, from before the answer lands until the ease is over
                await canvasPage(`
                    const m = (fx.motion = { rows: [], done: false });
                    const t0 = performance.now();
                    const tick = (now) => {
                        const s = app()?.state;
                        if (s != null) m.rows.push([Math.round(now - t0), s.scrollX, s.scrollY, s.zoom.value]);
                        if (now - t0 < 2500) requestAnimationFrame(tick);
                        else m.done = true;
                    };
                    requestAnimationFrame(tick);
                    return true;`);
                const { acked, ack } = await land(B4, "t-b4-2", { add: JSON.stringify(DRAWING_2.add), title: DRAWING_2.title });
                const current = await until(async () => (await rowNow())[1]?.current === true);
                await until(() => canvasPage(`return fx.motion.done;`));
                const motion = await canvasPage(`return fx.motion.rows;`);
                const moved = motion.map((r, i) => i > 0 && (Math.abs(r[1] - motion[i - 1][1]) > 0.01 || Math.abs(r[2] - motion[i - 1][2]) > 0.01 || Math.abs(r[3] - motion[i - 1][3]) > 0.0001));
                const ease = {
                    frames: motion.length,
                    firstMovedFrame: moved.indexOf(true),
                    firstMovedMs: motion[moved.indexOf(true)]?.[0] ?? null,
                    movingFrames: moved.filter(Boolean).length,
                    lastMovedMs: motion[moved.lastIndexOf(true)]?.[0] ?? null,
                    reduced,
                };
                const after = await framesNow();
                const old = after.find((f) => f.name === EARLIER);
                const next = after.find((f) => f.name === DRAWING_2.title);
                const onCv = next == null ? null : await canvasPage(`return onCanvas(${q(next.id)});`);
                const chips = await rowNow();
                const inView = await h.ev(`document.querySelector(${q(`${STAGE(B4)} ${CANVAS(B4)}`)})?.dataset.boardInView ?? null`);
                await shot("18b-new-drawing");
                rec(
                    name,
                    fillsGrid &&
                        acked &&
                        ack?.error == null &&
                        ack?.shapeids?.length === 2 &&
                        current &&
                        before.length === 1 &&
                        after.length === 2 &&
                        old != null &&
                        next != null &&
                        next.n === 2 &&
                        // right of the board it landed on, with the board's gap, and level with its top
                        next.x >= old.x + old.width + 100 &&
                        Math.abs(next.y - old.y) <= 2 &&
                        chips.length === 2 &&
                        chips[0].n === "1" &&
                        chips[0].title === EARLIER &&
                        !chips[0].current &&
                        chips[1].n === "2" &&
                        chips[1].title === DRAWING_2.title &&
                        chips[1].current &&
                        !chips[1].fresh &&
                        inView === next.id &&
                        fitted(onCv) &&
                        // it eased: the view moved over several frames and did not jump (reduced motion jumps)
                        ease.frames >= 10 &&
                        (reduced || ease.movingFrames >= 3),
                    { grid, wrap, cell, ack, old, next, onCv, chips, inView, ease }
                );
            });

            await run("18c. a pick fits its drawing; one that lands while you are on an earlier drawing leaves the view and carries the unread dot; picking it fits it and clears the dot", async (name) => {
                const first = (await rowNow())[0];
                await click(chip(B4, first.id));
                const onFirst = await until(async () => (await rowNow())[0]?.current === true);
                await polishNap(300);
                const fit1 = await canvasPage(`return onCanvas(${q(first.id)});`);
                const viewBefore = await canvasPage(`return view();`);
                const landed = await land(B4, "t-b4-3", { add: JSON.stringify(DRAWING_3.add), title: DRAWING_3.title });
                const three = await until(async () => (await rowNow()).length === 3);
                // the chip has entered and the canvas has had its say: the view is where the pick left it
                await polishNap(900);
                const chipsAfter = await rowNow();
                const viewAfter = await canvasPage(`return view();`);
                await shot("18c-new-while-earlier");
                const third = chipsAfter[2];
                await click(chip(B4, third?.id ?? ""));
                const onThird = await until(async () => {
                    const r = await rowNow();
                    return r[2]?.current === true && !r[2].fresh;
                });
                await polishNap(300);
                const fit3 = await canvasPage(`return onCanvas(${q(third?.id ?? "")});`);
                const chipsPicked = await rowNow();
                await shot("18c-picked-new");
                rec(
                    name,
                    onFirst &&
                        fitted(fit1) &&
                        centred(fit1) &&
                        landed.acked &&
                        landed.ack?.error == null &&
                        three &&
                        chipsAfter.length === 3 &&
                        chipsAfter[0].current &&
                        !chipsAfter[1].current &&
                        !chipsAfter[2].current &&
                        // the new drawing is marked, the others are not
                        third.n === "3" &&
                        third.title === DRAWING_3.title &&
                        third.fresh &&
                        third.dot?.text === "" &&
                        third.dot.label === "Not seen yet" &&
                        third.dot.round &&
                        third.dot.unread &&
                        chipsAfter.filter((c) => c.fresh).length === 1 &&
                        // and the view stayed where the pick left it
                        JSON.stringify(viewAfter) === JSON.stringify(viewBefore) &&
                        onThird &&
                        fitted(fit3) &&
                        centred(fit3) &&
                        chipsPicked.every((c) => !c.fresh) &&
                        chipsPicked.filter((c) => c.current).length === 1,
                    { fit1, viewBefore, viewAfter, chipsAfter, fit3, chipsPicked }
                );
            });

            await run("18e. an edit answer that lengthens a text keeps it inside its drawing's frame, on a board that turns to Nunito", async (name) => {
                const target = (await rowNow()).find((c) => c.current);
                const readText = (id) =>
                    canvasPage(`
                        const t = app().scene.getNonDeletedElements().find((e) => e.id === ${q(id)});
                        return t == null ? null : { x: t.x, y: t.y, width: t.width, height: t.height, text: t.text, fontFamily: t.fontFamily };`);
                // drawing 3's free text, and its frame as it was
                const free = await canvasPage(`
                    const t = app().scene.getNonDeletedElements().find((e) => e.frameId === ${q(target?.id ?? "")} && e.type === "text" && e.containerId == null);
                    return t == null ? null : { id: t.id, text: t.text, fontFamily: t.fontFamily };`);
                const old = (await framesNow()).find((f) => f.id === target?.id);
                const landed = await land(B4, "t-b4-5", { update: JSON.stringify([{ id: free?.id, text: LONG_NOTE }]), drawingid: target?.id, title: DRAWING_3.title });
                // Nunito loads when the canvas first shows text in it, and the canvas measures its text again then: wait
                // for the box to hold still
                let settled = await readText(free?.id);
                for (let i = 0; i < 20; i++) {
                    await polishNap(500);
                    const next = await readText(free?.id);
                    const still = JSON.stringify(next) === JSON.stringify(settled);
                    settled = next;
                    if (still && i >= 2) break;
                }
                const fit = await canvasPage(`
                    const all = app().scene.getNonDeletedElements();
                    const outside = (e, f) => e.x < f.x - 0.5 || e.y < f.y - 0.5 || e.x + e.width > f.x + f.width + 0.5 || e.y + e.height > f.y + f.height + 0.5;
                    const mine = frames().find((f) => f.id === ${q(target?.id ?? "")});
                    return {
                        frame: mine,
                        kids: all.filter((e) => e.frameId === mine.id).length,
                        out: all.filter((e) => e.frameId === mine.id && outside(e, mine)).map((e) => e.id),
                        // the other drawings' text turned to Nunito too: what spills out of them is reported, not judged
                        others: frames().filter((f) => f.id !== mine.id).map((f) => ({ n: f.n, out: all.filter((e) => e.frameId === f.id && outside(e, f)).length })),
                        onCanvas: onCanvas(mine.id),
                    };`);
                const chips = await rowNow();
                await shot("18e-edit-refit");
                rec(
                    name,
                    target != null &&
                        free?.text === "note" &&
                        free.fontFamily !== 6 &&
                        old != null &&
                        landed.acked &&
                        landed.ack?.error == null &&
                        settled?.text === LONG_NOTE &&
                        settled.fontFamily === 6 &&
                        // it outgrew the frame as it was, so the frame had to refit
                        settled.x + settled.width > old.x + old.width &&
                        fit.out.length === 0 &&
                        fit.frame.width > old.width &&
                        // an edit adds no chip, and its drawing stays the one in view, whole on the canvas
                        chips.length === 3 &&
                        chips[2].current &&
                        fitted(fit.onCanvas),
                    { target, free, old, settled, fit, chips }
                );
            });

            await run("18f. a board left following and closed, with an answer landing while it is closed, counts it unread on its row and reopens fitted to its newest drawing, which reads it", async (name) => {
                const left = await rowNow();
                // the newest drawing is the one in view: the board is following
                const following = left.at(-1)?.current === true;
                await polishNap(800);
                await closeBoardOn();
                await until(async () => (await box(STAGE(B4))) == null);
                // the closing canvas saves what it still holds; the answer lands after that
                await polishNap(800);
                // no canvas of the board is open: the applier lands the answer in the file
                const landed = await land(B4, "t-b4-6", { add: JSON.stringify(DRAWING_4.add), title: DRAWING_4.title });
                let frames = [];
                const saved = await until(async () => (frames = await framesInFile(B4)).length === 4);
                // closed, the board's row stays listed with a count of the drawings not seen yet and a bold name
                const UNREAD = `${TREE_ROW(B4)} [data-tree-board-unread]`;
                const badged = await until(async () => (await text(UNREAD)) === "1");
                const closedRow = await h.ev(`(() => {
                    const row = document.querySelector(${q(TREE_ROW(B4))});
                    const badge = row?.querySelector("[data-tree-board-unread]");
                    const label = row?.querySelector("[data-tree-board-name]");
                    return {
                        badge: badge?.getAttribute("aria-label") ?? null,
                        round: badge?.classList.contains("rounded-full") && badge.classList.contains("bg-unread"),
                        weight: label == null ? null : Number(getComputedStyle(label).fontWeight),
                    };
                })()`);
                await shot("18f-closed-unread-row");
                await openBoardOn(B4);
                const ready = await canvasReady(B4);
                await until(async () => (await rowNow()).length === 4);
                await polishNap(500);
                const chips = await rowNow();
                const newest = chips.at(-1);
                const onCv = await canvasPage(`return onCanvas(${q(newest?.id ?? "")});`);
                // in view on a canvas you see, the drawing is read: the row's badge goes and its name is plain again
                const rowRead = await until(async () => (await count(UNREAD)) === 0);
                const openWeight = await h.ev(`(() => { const l = document.querySelector(${q(`${TREE_ROW(B4)} [data-tree-board-name]`)}); return l == null ? null : Number(getComputedStyle(l).fontWeight); })()`);
                await shot("18f-reopened-following");
                rec(
                    name,
                    following &&
                        landed.acked &&
                        landed.ack?.error == null &&
                        saved &&
                        frames.some((f) => f.name === DRAWING_4.title && f.customData?.arcDrawing === 4) &&
                        ready &&
                        chips.length === 4 &&
                        newest.n === "4" &&
                        newest.title === DRAWING_4.title &&
                        newest.current &&
                        !newest.fresh &&
                        chips.filter((c) => c.current).length === 1 &&
                        fitted(onCv) &&
                        centred(onCv) &&
                        badged &&
                        closedRow.badge === "1 drawing not seen yet" &&
                        closedRow.round &&
                        closedRow.weight >= 600 &&
                        rowRead &&
                        openWeight < 600,
                    { left, following, chips, onCv, closedRow, rowRead, openWeight, frames: frames.map((f) => ({ id: f.id, name: f.name, n: f.customData?.arcDrawing })) }
                );
            });

            await run("18g. an empty board says so over the canvas, naming Chat's @board and Edit, and has no status line", async (name) => {
                await closeBoardOn();
                await putBoard(h, { id: B5, name: B5_NAME, project: PROJECT, agent: { tabid: A, title: AGENT_TITLE }, turns: [], elements: [], createdts: Date.now() - 600_000 });
                await openBoardOn(B5);
                const ready = await canvasReady(B5);
                const shown = await until(async () => (await count(`${STAGE(B5)} [data-board-empty]`)) === 1);
                await polishNap(300);
                const canvasLine = await text(`${STAGE(B5)} [data-board-empty]`);
                // no turn, so no status line
                const lines = await statusCount();
                // nothing drawn, so no row; the Edit switch is there from the start
                const chips = await count(`${STAGE(B5)} [data-board-drawings] [data-board-drawing]`);
                const edit = await text(`${STAGE(B5)} [data-board-edit]`);
                await shot("18g-empty");
                // as the step after expects: no board open
                await closeBoardOn();
                rec(
                    name,
                    ready &&
                        shown &&
                        canvasLine === "Nothing drawn yet. Ask in Chat with @board, or press Edit to draw." &&
                        canvasLine.includes("@board") &&
                        canvasLine.includes("Edit") &&
                        lines === 0 &&
                        chips === 0 &&
                        edit === "Edit",
                    { canvasLine, lines, chips, edit }
                );
            });

            await run("18g2. a board only you drew on opens with your shapes loose and no row; the drawer's first answer lands beside them as drawing 1, and they stay loose", async (name) => {
                await closeBoardOn();
                await putBoard(h, { id: B6, name: B6_NAME, project: PROJECT, agent: { tabid: A, title: AGENT_TITLE }, turns: [], elements: ELEMENTS_6, createdts: Date.now() - 1_200_000 });
                await openBoardOn(B6);
                const ready = await canvasReady(B6);
                await polishNap(600);
                const loose = () => canvasPage(`return app()?.scene.getNonDeletedElements().filter((e) => ["my-box", "my-note"].includes(e.id)).map((e) => e.frameId ?? null) ?? null;`);
                const opened = { frames: await framesNow(), chips: await rowNow(), loose: await loose() };
                // whatever the canvas saved on opening (its text refitted), the file holds no frame
                const openFrames = (await framesInFile(B6)).length;
                await shot("18g2-hand-drawn");
                const { acked, ack } = await land(B6, "t-b6-1", { add: JSON.stringify(DRAWING_4.add), title: DRAWING_4.title });
                const oneChip = await until(async () => (await rowNow()).length === 1);
                await polishNap(600);
                const after = { frames: await framesNow(), chips: await rowNow(), loose: await loose() };
                const inFile = ((await boardFile(h, B6))?.elements ?? []).filter((e) => ["my-box", "my-note"].includes(e.id)).map((e) => e.frameId ?? null);
                await shot("18g2-answer-landed");
                await closeBoardOn();
                rec(
                    name,
                    ready &&
                        opened.frames.length === 0 &&
                        opened.chips.length === 0 &&
                        opened.loose?.join() === "," &&
                        openFrames === 0 &&
                        acked &&
                        ack?.error == null &&
                        oneChip &&
                        after.frames.length === 1 &&
                        after.frames[0].n === 1 &&
                        after.frames[0].name === DRAWING_4.title &&
                        after.chips.length === 1 &&
                        after.chips[0].n === "1" &&
                        after.chips[0].title === DRAWING_4.title &&
                        !after.chips.some((c) => c.title === EARLIER) &&
                        after.loose?.join() === "," &&
                        inFile.join() === ",",
                    { opened, openFrames, ack, after, inFile }
                );
            });

            // --- 18h. Copy view and Delete on the strip ---
            await run("18h. Copy view puts the canvas as it shows on the clipboard as a PNG the canvas's size; Delete (in Edit only) takes the drawing in view off the row and the file, the view goes to the one before, and the toast's Undo brings it back", async (name) => {
                await openBoardOn(B4);
                const ready = await canvasReady(B4);
                const before = await rowNow();
                const landed = await land(B4, "t-b4-delete", { add: JSON.stringify(DRAWING_DELETE.add), title: DRAWING_DELETE.title });
                const onIt = await until(async () => {
                    const r = await rowNow();
                    return r.length === before.length + 1 && r[r.length - 1].current;
                });
                await polishNap(900);
                const doomed = (await rowNow()).at(-1);
                await shot("18h-before-delete");
                // the clipboard write, caught: the PNG's size against the static canvas's
                await h.ev(`(() => {
                    window.__copied = null;
                    window.__clipWrite ??= navigator.clipboard.write.bind(navigator.clipboard);
                    navigator.clipboard.write = async (items) => {
                        const blob = await items[0].getType("image/png");
                        const bmp = await createImageBitmap(blob);
                        window.__copied = { type: blob.type, w: bmp.width, h: bmp.height };
                    };
                    return true;
                })()`);
                const copied = await click(`${STAGE(B4)} [data-board-copy-view]`);
                // until answers true or false, never the value: the PNG's facts are read once it is there
                const pngCaught = await until(() => h.ev(`window.__copied != null`));
                const png = pngCaught ? await h.ev(`window.__copied`) : null;
                const canvasSize = await h.ev(`(() => {
                    const c = document.querySelector(${q(`${STAGE(B4)} canvas.excalidraw__canvas.static`)});
                    return c == null ? null : { w: c.width, h: c.height };
                })()`);
                await h.ev(`(() => { if (window.__clipWrite) navigator.clipboard.write = window.__clipWrite; return true; })()`);
                const sameSize = png != null && canvasSize != null && png.w === canvasSize.w && png.h === canvasSize.h;
                // Delete shows in Edit only: off the row and the file, the view on the drawing before
                const noDeleteInView = (await count(`${STAGE(B4)} [data-board-delete]`)) === 0;
                const editOn = await setEdit(B4, true);
                const deleted = await click(`${STAGE(B4)} [data-board-delete]`);
                const gone = await until(async () => {
                    const r = await rowNow();
                    return r.length === before.length && !r.some((d) => d.id === doomed?.id) && r.at(-1)?.current;
                });
                const offFile = await until(async () => !(await framesInFile(B4)).some((f) => f.id === doomed?.id));
                await polishNap(600);
                await shot("18h-deleted");
                const undoShown = await until(async () => (await count("[data-notification-action]")) > 0);
                const undone = await click("[data-notification-action]");
                const back = await until(async () => (await rowNow()).some((d) => d.id === doomed?.id && d.current));
                const inFile = await until(async () => (await framesInFile(B4)).some((f) => f.id === doomed?.id));
                const editOff = await setEdit(B4, false);
                // as the step after expects: no board on the stage
                await closeBoardOn();
                rec(
                    name,
                    ready && landed.acked && onIt && copied && png?.type === "image/png" && sameSize && noDeleteInView && editOn && editOff && deleted && gone && offFile && undoShown && undone && back && inFile,
                    { before: before.length, doomed: doomed?.id, png, canvasSize, noDeleteInView, editOn, editOff, gone, offFile, undoShown, back, inFile }
                );
            });

            await run("18j. a move answer takes two drawings, whole, into a column in one turn, adding no frame; captions an answer puts side by side wrap instead of running into each other", async (name) => {
                await openBoardOn(B4);
                const ready = await canvasReady(B4);
                // every live element, by id, with its frame
                const scene = () =>
                    canvasPage(`return Object.fromEntries(app().scene.getNonDeletedElements().map((e) => [e.id, { x: e.x, y: e.y, width: e.width, height: e.height, frameId: e.frameId, type: e.type, text: e.text, autoResize: e.autoResize }]));`);
                const before = await framesNow();
                const [first, second] = before;
                const was = await scene();
                const column = [
                    { drawing: first?.id, x: -3000, y: 0 },
                    { drawing: second?.id, x: -3000, y: (first?.height ?? 0) + 200 },
                ];
                const moved = await land(B4, "t-b4-move", { move: JSON.stringify(column), title: "in a column", drawingid: first?.id });
                await polishNap(600);
                const now = await scene();
                const after = await framesNow();
                // each drawing went whole: its frame and every shape in it by the frame's own shift
                const shifted = column.map((m) => {
                    const dx = m.x - was[m.drawing].x;
                    const dy = m.y - was[m.drawing].y;
                    const kids = Object.keys(was).filter((id) => was[id].frameId === m.drawing);
                    const wrong = kids.filter((id) => Math.abs(now[id].x - was[id].x - dx) > 0.5 || Math.abs(now[id].y - was[id].y - dy) > 0.5);
                    return { drawing: m.drawing, at: { x: now[m.drawing].x, y: now[m.drawing].y }, kids: kids.length, wrong };
                });
                const untouched = after.filter((f) => f.id !== first?.id && f.id !== second?.id).every((f) => f.x === was[f.id].x && f.y === was[f.id].y);
                const inFile = await framesInFile(B4);
                const fileMoved = column.every((m) => inFile.some((f) => f.id === m.drawing && f.x === m.x && f.y === m.y));
                await shot("18j-moved-column");

                // the real board's row: two boxes 280 apart, a long Vietnamese caption under each
                const LEFT = "nhánh tự sinh: không có trong thiết kế 21/10";
                const RIGHT = "tự sinh vs direct best-of-6, p=0,0023";
                const captions = { title: "Captions", add: [skBox(0, 0, "study rig"), skBox(280, 0, "oracle"), skText(0, 90, LEFT), skText(280, 90, RIGHT)] };
                const drawn = await land(B4, "t-b4-captions", { add: JSON.stringify(captions.add), title: captions.title });
                // Nunito loads when the canvas first shows it, and the canvas measures its text again then: wait for it to hold
                const read = () =>
                    canvasPage(`return app().scene.getNonDeletedElements().filter((e) => e.type === "text" && e.containerId == null && (e.originalText === ${q(LEFT)} || e.originalText === ${q(RIGHT)})).map((e) => ({ original: e.originalText, text: e.text, x: e.x, y: e.y, width: e.width, height: e.height, autoResize: e.autoResize, fontFamily: e.fontFamily }));`);
                let texts = await read();
                for (let i = 0; i < 20; i++) {
                    await polishNap(400);
                    const next = await read();
                    const still = JSON.stringify(next) === JSON.stringify(texts);
                    texts = next;
                    if (still && i >= 2) break;
                }
                const left = texts.find((t) => t.original === LEFT);
                const right = texts.find((t) => t.original === RIGHT);
                const overlap = left != null && right != null && left.x < right.x + right.width && right.x < left.x + left.width && left.y < right.y + right.height && right.y < left.y + left.height;
                const capFrame = (await framesNow()).find((f) => f.name === captions.title);
                if (capFrame != null) {
                    await click(chip(B4, capFrame.id));
                    await polishNap(700);
                }
                await shot("18j-captions-wrapped");
                // every caption element on the canvas, deleted ones too, and what the canvas would draw for each
                const all = await canvasPage(`return app().scene.getElementsIncludingDeleted().filter((e) => e.type === "text" && (e.originalText === ${q(LEFT)} || e.text === ${q(LEFT)})).map((e) => ({ id: e.id, deleted: e.isDeleted, frameId: e.frameId, text: e.text, autoResize: e.autoResize, version: e.version, w: e.width }));`);
                await closeBoardOn();
                rec(
                    name,
                    ready &&
                        before.length >= 2 &&
                        moved.acked &&
                        moved.ack?.error == null &&
                        JSON.stringify(moved.ack?.shapeids) === JSON.stringify([first.id, second.id]) &&
                        after.length === before.length &&
                        shifted.every((s, i) => s.at.x === column[i].x && s.at.y === column[i].y && s.wrong.length === 0) &&
                        shifted.some((s) => s.kids > 0) &&
                        untouched &&
                        fileMoved &&
                        drawn.acked &&
                        drawn.ack?.error == null &&
                        left != null &&
                        right != null &&
                        !overlap &&
                        left.autoResize === false &&
                        left.text.includes("\n") &&
                        left.x + left.width <= right.x,
                    { before, after, shifted, untouched, fileMoved, moveAck: moved.ack, left, right, overlap, all, texts }
                );
            });

            await run("18k. from a zoomed-out view, a hover on a linked shape outlines its target; a press eases to the target's drawing and flashes it, Back floats up in the canvas's top-left corner, and Back eases back to that view as it was", async (name) => {
                await openBoardOn(B4);
                const ready = await canvasReady(B4);
                // a box in the first drawing linked to a box in the last, as the drawer links them
                const ends = await canvasPage(`
                    const all = app().scene.getNonDeletedElements();
                    const fs = frames();
                    const boxIn = (f) => all.find((e) => e.frameId === f?.id && e.type === "rectangle");
                    const a = boxIn(fs[0]);
                    const b = boxIn(fs.at(-1));
                    if (a == null || b == null) return null;
                    app().updateScene({ elements: app().scene.getElementsIncludingDeleted().map((e) => (e.id === a.id ? { ...e, link: "?element=" + encodeURIComponent(b.id), version: e.version + 1, versionNonce: e.versionNonce + 1 } : e)) });
                    // a view of the person's own, zoomed out around the first drawing (the whole board, wider than the
                    // cell at the least zoom since 18j's column, would leave the box off the canvas)
                    app().scrollToContent(all.filter((e) => e.id === fs[0].id || e.frameId === fs[0].id), { fitToViewport: true, viewportZoomFactor: 0.4, animate: false });
                    return { a: a.id, b: b.id, last: fs.at(-1).id };`);
                await polishNap(600);
                const whole = await canvasPage(`return view();`);
                const noBackBefore = (await count(`${STAGE(B4)} [data-board-back]`)) === 0;
                const glowSel = `${STAGE(B4)} [data-board-pointer-glow="${ends?.b}"]`;
                const at = await canvasPage(`return centreOf(${q(ends?.a ?? "")});`);
                await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: at?.x ?? 0, y: at?.y ?? 0 });
                const glowed = await until(async () => (await count(glowSel)) === 1);
                await shot("18k-hover-glow");
                // off the shape, onto empty canvas below everything: the outline goes
                const canvas = await box(`${STAGE(B4)} ${CANVAS(B4)}`);
                await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: (canvas?.l ?? 0) + 8, y: (canvas?.b ?? 0) - 8 });
                const unglowed = await until(async () => (await count(glowSel)) === 0);
                await clickAt(at ?? { x: 0, y: 0 });
                const flashed = await until(async () => (await count(`${STAGE(B4)} [data-board-pointer-flash="${ends?.b}"]`)) === 1, 1500);
                const onLast = await until(async () => (await rowNow()).find((c) => c.id === ends?.last)?.current === true);
                await polishNap(900);
                const fitLast = await canvasPage(`return onCanvas(${q(ends?.last ?? "")});`);
                const backShown = (await count(`${STAGE(B4)} [data-board-back]`)) === 1;
                // Back floats in the canvas's top-left corner, 12px in, the sun/moon keeping the right
                const backBox = await box(`${STAGE(B4)} ${CANVAS(B4)} [data-board-back]`);
                const cv = await box(`${STAGE(B4)} ${CANVAS(B4)}`);
                const backCorner = backBox != null && cv != null && Math.abs(backBox.l - cv.l - 12) <= 1 && Math.abs(backBox.t - cv.t - 12) <= 1 && backBox.h === 32;
                await shot("18k-followed");
                await click(`${STAGE(B4)} [data-board-back]`);
                const near = (v) => v != null && whole != null && Math.abs(v.zoom - whole.zoom) < 1e-3 && Math.abs(v.scrollX - whole.scrollX) * v.zoom < 1.5 && Math.abs(v.scrollY - whole.scrollY) * v.zoom < 1.5;
                const returned = await until(async () => near(await canvasPage(`return view();`)));
                const backGone = await until(async () => (await count(`${STAGE(B4)} [data-board-back]`)) === 0);
                const viewBack = await canvasPage(`return view();`);
                await shot("18k-back-whole");
                // cut short: Back 120ms into the ease out ends where a slow Back does, the flash done and nothing left lit
                await polishNap(400);
                await clickAt(at ?? { x: 0, y: 0 });
                await new Promise((r) => setTimeout(r, 120));
                const midBack = await click(`${STAGE(B4)} [data-board-back]`);
                const cutReturned = await until(async () => near(await canvasPage(`return view();`)));
                await polishNap(2000);
                const cutEnd = {
                    view: await canvasPage(`return view();`),
                    back: await count(`${STAGE(B4)} [data-board-back]`),
                    flash: await count(`${STAGE(B4)} [data-board-pointer-flash]`),
                    glow: await count(`${STAGE(B4)} [data-board-pointer-glow]`),
                };
                await shot("18k-cut-short");
                await closeBoardOn();
                rec(
                    name,
                    ready &&
                        ends != null &&
                        noBackBefore &&
                        glowed &&
                        unglowed &&
                        flashed &&
                        onLast &&
                        fitted(fitLast) &&
                        centred(fitLast) &&
                        backShown &&
                        backCorner &&
                        returned &&
                        backGone &&
                        midBack &&
                        cutReturned &&
                        near(cutEnd.view) &&
                        cutEnd.back === 0 &&
                        cutEnd.flash === 0,
                    { ends, whole, at, glowed, unglowed, flashed, onLast, fitLast, backShown, backBox, cv, backCorner, returned, backGone, viewBack, midBack, cutReturned, cutEnd }
                );
            });

            // --- 11. what an open board costs the page ---
            await run("11. the page's JS heap with and without an open board", async (name) => {
                await polishNap(500);
                const heapAfter = await heap();
                const delta = heapBefore == null || heapAfter == null ? null : mb(heapAfter - heapBefore);
                rec(
                    name,
                    typeof heapBefore === "number" && typeof heapAfter === "number",
                    { beforeMB: mb(heapBefore), afterMB: mb(heapAfter), deltaMB: delta, note: "usedJSHeapSize after a collection, before the first board opened and with one open and drawn" }
                );
            });

            return steps;
        },

        async teardown(h, ctx) {
            const step = async (what, fn) => {
                try {
                    await fn();
                } catch (e) {
                    console.error(`boards-split teardown: ${what} failed: ${e?.message ?? e}`);
                }
            };
            await step("close the boards and the review state", () =>
                AC.agentPage(
                    h,
                    `const S = await mod("app/view/boards/boardsplitstore.ts");
                    const D = await mod("app/view/agents/docreviewstore.ts");
                    const E = await mod("app/view/boards/boardentries.ts");
                    for (const b of [...globalStore.get(E.openBoardsAtom).values()]) S.closeBoard(agentsModel(), b);
                    for (const id of ${q([ctx.agent?.tabId, ctx.other?.tabId, ctx.third?.tabId, ctx.fourth?.tabId].filter(Boolean))}) {
                        globalStore.set(D.docReviewStateAtom(id), null);
                    }
                    return true;`
                )
            );
            await step("restore the board commands", () => removeBoardStubs(h));
            await step("restore the roster", () => AC.restoreRoster(h));
            await step("close the fixture tabs", () => closeTabs(h, ctx));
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
