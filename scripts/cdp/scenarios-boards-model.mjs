// Scenario `board-model-frame`: a board that assembles one model in one frame (docs/superpowers/specs/2026-11-30-board-model-
// mode-design.md, plan 2026-11-30-board-model-mode.md Task 4). The strip's Model frame toggle (`[data-board-model-toggle]`,
// aria-pressed) marks the drawing in view as the board's model (`customData.main` on its frame, one per board); an edit
// answer into the model frame that grows it over its neighbour pushes the neighbour 120 right of it, whole; and History's
// Undo (`[data-board-undo]`) takes the whole turn back (the file's shapes as they were before it), on the open canvas
// and, with another surface showing and no canvas mounted, in the board's file.
//
//   1. a board of two drawings opens; Model frame on the drawing in view marks it `main` in the saved file and shows
//      pressed; on the other drawing it moves the mark (one model frame per board)
//   2. an edit answer into the model frame (an add, an update, a remove) that grows it over its neighbour lands: the
//      neighbour sits 120 right of the grown frame, and the ack carried an undo
//   3. History's Undo on that turn restores the file's shapes as before step 2 (the neighbour back too), calls
//      BoardUndoDoneCommand, and the row reads undone
//   4. the same with the board closed: the answer lands in the file with no canvas mounted, and Undo from History takes
//      it back in the file under the rev it read
//   5. an Undo pressed while a turn waits is refused by wavesrv's begin: the error toast gives its reason, no
//      BoardUndoDoneCommand is sent (nothing was held) and the file is as it was
//
// An Undo goes through the stubbed BoardUndoBeginCommand (the snapshot, with the board held until the done) and
// BoardUndoDoneCommand (boards-fixtures.mjs), so steps 3 and 4 pass through both calls.
//
// One fixture claude agent over a real tab (no controller, so nothing runs) and a mock roster for it. The board commands are
// stubbed in the page (boards-fixtures.mjs): no real drawer runs and wavesrv holds no board. An answer is left in the
// fixture inbox and announced with board:update, so the real applier lands it (in the open canvas, or in the fixture file
// through BoardReadCommand and BoardSaveCommand) and acks it; the stubbed ack keeps the undo it carries, as wavesrv does.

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
    putUndo,
    rectElement,
    removeBoardStubs,
} from "./boards-fixtures.mjs";

const NAME = "board-model-frame";
const PROJECT = "board-model-fx";
const BOARD_ID = "b0a6d001";
const BOARD_NAME = "queue-model";
const AGENT_TITLE = `claude · ${PROJECT}`;
const WAIT_MS = 15000;
const GAP = 120;
// the two drawings: the model (1) and, 120 to its right, a detail drawing (2) that the model grows over
const MODEL = "f-model";
const DETAIL = "f-detail";
const TOAST = "[data-notification-toast]";

const q = JSON.stringify;

// a labelled box in a drawing's frame
const inFrame = (els, frameId) => els.map((e) => ({ ...e, frameId }));
const frame = (id, x, y, w, h, n, name) => rectElement(id, x, y, w, h, { type: "frame", name, customData: { arcDrawing: n } });
const ELEMENTS = [
    ...inFrame(boxElements("m-a", 30, 40, "queue"), MODEL),
    ...inFrame(boxElements("m-b", 230, 40, "worker"), MODEL),
    frame(MODEL, 0, 0, 420, 160, 1, "Model"),
    ...inFrame(boxElements("d-a", 570, 40, "retry log"), DETAIL),
    frame(DETAIL, 540, 0, 300, 160, 2, "Detail"),
];

const skBox = (x, y, label) => ({ type: "rectangle", x, y, width: 180, height: 70, label: { text: label } });

// a board's live elements as one comparable list: the same shapes, where they were, whatever their versions
const sigOf = (elements) =>
    JSON.stringify(
        (elements ?? [])
            .filter((e) => !e.isDeleted)
            .map((e) =>
                [e.id, e.type, Math.round(e.x), Math.round(e.y), Math.round(e.width), Math.round(e.height), e.text ?? "", e.backgroundColor ?? "", e.customData?.main === true ? "main" : ""].join("|")
            )
            .sort()
    );

export default function (kit) {
    const { waveService, polishNap, ahReload, GRID_KEY, GRID_EMPTY } = kit;
    const { makeTab, closeTabs } = AC.tabFixtures({ waveService });
    // board.bubbles: which agents are bubbles of which board (saved), so the run starts with none and leaves none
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
                    await h.shot(`cdp-shots/board-model-frame-${name}.png`);
                } catch (e) {
                    console.error(`board-model-frame: the shot ${name} failed: ${e?.message ?? e}`);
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

            // the board's cell on the stage: the board is the one cell of the terminal grid, `[data-board-stage]` its wrapper
            const STAGE = `[data-board-stage="${PROJECT}/${BOARD_ID}"] [data-board-cell="${BOARD_ID}"]`;
            const CANVAS = `${STAGE} [data-board-canvas="${BOARD_ID}"]`;
            const TOGGLE = `${STAGE} [data-board-model-toggle]`;
            const chip = (id) => `${STAGE} [data-board-drawings] [data-board-drawing="${id}"]`;
            const count = (sel) => h.ev(`document.querySelectorAll(${q(sel)}).length`);
            const click = (sel) => h.ev(`(() => { const el = document.querySelector(${q(sel)}); if (!el) return false; el.click(); return true; })()`);
            const attr = (sel, name) => h.ev(`document.querySelector(${q(sel)})?.getAttribute(${q(name)}) ?? null`);
            const text = (sel) => h.ev(`(document.querySelector(${q(sel)})?.textContent ?? null)?.replace(/\\s+/g, " ").trim() ?? null`);
            const toasts = () =>
                h.ev(`[...document.querySelectorAll(${q(TOAST)})].map((t) => (t.textContent ?? "").replace(/\\s+/g, " ").trim())`);

            // the board on the stage, as the tree's row opens it: its tie (A) becomes its bubble and the focus
            const openBoardOn = () =>
                AC.agentPage(
                    h,
                    `const S = await mod("app/view/boards/boardsplitstore.ts");
                    S.openBoard(agentsModel(), ${q(A)}, ${q(PROJECT)}, ${q(BOARD_ID)});
                    return true;`
                );
            const canvasReady = () => until(() => h.ev(`document.querySelector(${q(CANVAS)})?.dataset.boardReady === "true"`));
            const inView = () => attr(CANVAS, "data-board-in-view");
            // eased to a drawing by its chip in the strip's row, and waited for: the strip's toggle follows the drawing in view
            const showDrawing = async (id) => {
                await click(chip(id));
                return until(async () => (await inView()) === id);
            };
            // the board's frames and shapes as its saved file holds them (the fixture file the stubs keep)
            const fileElements = async () => (await boardFile(h, BOARD_ID))?.elements ?? [];
            const marks = async () =>
                (await fileElements())
                    .filter((e) => e.type === "frame" && !e.isDeleted)
                    .map((e) => `${e.id}:${e.customData?.main === true ? "main" : "-"}`)
                    .sort();
            const frameBox = async (id) => {
                const f = (await fileElements()).find((e) => e.id === id && !e.isDeleted);
                return f == null ? null : { x: f.x, y: f.y, width: f.width, height: f.height };
            };
            // an edit answer, landed: the turn the drawer is answering, its answer in the inbox, and the ack read back
            const land = async (turnId, body) => {
                const answerId = `ans-${turnId}`;
                await putTurns(h, BOARD_ID, [{ id: turnId, ts: Date.now() - 5000, kind: "ask", question: "grow the model", state: "answering", startedts: Date.now() - 4000 }]);
                await putAnswer(h, BOARD_ID, { id: answerId, turnid: turnId, ...body });
                await feedBoardUpdate(h, { project: PROJECT, boardid: BOARD_ID, what: "answer" });
                const ackOf = async () => (await boardCalls(h, "BoardAnswerAckCommand")).find((c) => c.answerid === answerId);
                const acked = await until(async () => (await ackOf()) != null);
                return { acked, ack: await ackOf() };
            };
            // the edit that grows the model over its neighbour: a box added to the right of it, one shape changed, one removed
            const growth = (removeId, updateId) => ({
                drawingid: MODEL,
                title: "Grow the model",
                add: JSON.stringify([skBox(440, 30, "cache")]),
                update: JSON.stringify([{ id: updateId, backgroundColor: "#ffec99" }]),
                remove: [removeId],
            });

            // the History menu of the board's cell: opened, and Undo on the turn's row pressed (a click in the page, so it works
            // on a cell another surface hides)
            const openHistory = async () => {
                if ((await count(`${STAGE} [data-board-history-menu]`)) === 0) await click(`${STAGE} [data-board-history]`);
                return until(async () => (await count(`${STAGE} [data-board-history-menu]`)) > 0, 4000);
            };
            const undoRow = (turnId) => `${STAGE} [data-board-undo="${turnId}"]`;
            const rowOf = (turnId) => `${STAGE} [data-board-history-row="${turnId}"]`;

            // --- 1. the toggle ---
            await run("1. Model frame on the drawing in view marks it main in the saved file and shows pressed; on the other drawing it moves the mark", async (name) => {
                await openBoardOn();
                const ready = await canvasReady();
                const before = await marks();
                // the detail drawing first: the toggle follows the drawing in view
                const onDetail = await showDrawing(DETAIL);
                const off = await attr(TOGGLE, "aria-pressed");
                await click(TOGGLE);
                const markedDetail = await until(async () => JSON.stringify(await marks()) === JSON.stringify([`${DETAIL}:main`, `${MODEL}:-`]));
                const pressedDetail = await until(async () => (await attr(TOGGLE, "aria-pressed")) === "true");
                await shot("toggle-detail");
                // the model drawing: its toggle reads not pressed (the mark is the other's), and pressing it moves the mark
                const onModel = await showDrawing(MODEL);
                const otherReads = await until(async () => (await attr(TOGGLE, "aria-pressed")) === "false");
                await click(TOGGLE);
                const movedMark = await until(async () => JSON.stringify(await marks()) === JSON.stringify([`${DETAIL}:-`, `${MODEL}:main`]));
                const pressedModel = await until(async () => (await attr(TOGGLE, "aria-pressed")) === "true");
                await shot("toggle-model");
                rec(
                    name,
                    ready &&
                        onDetail &&
                        onModel &&
                        before.every((m) => m.endsWith(":-")) &&
                        off === "false" &&
                        markedDetail &&
                        pressedDetail &&
                        otherReads &&
                        movedMark &&
                        pressedModel,
                    { ready, before, off, markedDetail, pressedDetail, otherReads, movedMark, pressedModel, marks: await marks() }
                );
            });

            // --- 2. an edit into the model frame grows it over its neighbour ---
            let beforeGrowth = "";
            await run("2. an edit into the model frame (an add, an update, a remove) that grows it over its neighbour lands: the neighbour sits 120 right of it, and the ack carried an undo", async (name) => {
                const oldDetail = await frameBox(DETAIL);
                beforeGrowth = sigOf(await fileElements());
                const { acked, ack } = await land("t-grow", growth("m-b", "m-a"));
                const landed = await until(async () => (await fileElements()).some((e) => e.type === "text" && e.text === "cache"));
                const els = await fileElements();
                const model = await frameBox(MODEL);
                const detail = await frameBox(DETAIL);
                const live = (id) => els.some((e) => e.id === id && !e.isDeleted);
                await shot("grown");
                const undo = ack?.undo != null ? JSON.parse(ack.undo) : null;
                rec(
                    name,
                    acked &&
                        ack?.error == null &&
                        landed &&
                        typeof ack?.undo === "string" &&
                        undo?.added?.length > 0 &&
                        undo?.changed?.length > 0 &&
                        model != null &&
                        detail != null &&
                        // the model grew over where its neighbour stood, and the neighbour went right, whole, to the gap
                        model.x + model.width > oldDetail.x &&
                        Math.abs(detail.x - (model.x + model.width) - GAP) <= 1 &&
                        detail.x > oldDetail.x &&
                        live("d-a") &&
                        !live("m-b") &&
                        els.find((e) => e.id === "m-a")?.backgroundColor === "#ffec99",
                    { acked, error: ack?.error, landed, undo: undo == null ? null : { added: undo.added?.length, changed: undo.changed?.length }, model, detail, oldDetail }
                );
            });

            // --- 3. History's Undo takes the whole turn back, on the open canvas ---
            await run("3. History's Undo on that turn restores the file's shapes as before it (the neighbour too), calls BoardUndoDoneCommand and the row reads undone", async (name) => {
                const opened = await openHistory();
                const offered = await until(async () => (await count(undoRow("t-grow"))) === 1, 6000);
                await shot("history-undo");
                const pressed = await click(undoRow("t-grow"));
                const restored = await until(async () => sigOf(await fileElements()) === beforeGrowth);
                const done = await until(async () => (await boardCalls(h, "BoardUndoDoneCommand")).length === 1);
                const marked = await until(async () => (await attr(rowOf("t-grow"), "data-board-history-undone")) != null);
                const gone = await until(async () => (await count(undoRow("t-grow"))) === 0, 6000);
                const toast = (await toasts()).find((t) => t.includes("Undid the turn")) ?? null;
                await shot("undone");
                const calls = await boardCalls(h, "BoardUndoDoneCommand");
                const rowText = await text(rowOf("t-grow"));
                rec(
                    name,
                    opened &&
                        offered &&
                        pressed &&
                        restored &&
                        done &&
                        calls[0]?.turnid === "t-grow" &&
                        calls[0]?.boardid === BOARD_ID &&
                        marked &&
                        rowText?.includes("undone") &&
                        gone &&
                        // nothing was kept: no hand edit since the turn landed
                        toast != null &&
                        !toast.includes("kept"),
                    { opened, offered, pressed, restored, done, calls, marked, rowText, gone, toast }
                );
            });

            // --- 4. the same with the board closed: no canvas, the file is what lands and what is undone ---
            await run("4. with the board closed the answer lands in the file, and Undo from History takes it back in the file under the rev it read", async (name) => {
                // another surface showing unmounts the canvas; the stage's cell and its History stay in the page
                await h.goto("cockpit");
                const unmounted = await until(async () => (await count(CANVAS)) === 0 && (await count(STAGE)) > 0);
                const before = sigOf(await fileElements());
                const reads0 = (await boardCalls(h, "BoardReadCommand")).length;
                const saves0 = (await boardCalls(h, "BoardSaveCommand")).length;
                const { acked, ack } = await land("t-closed", growth("m-a", "m-b"));
                const landed = await until(async () => (await fileElements()).some((e) => e.type === "text" && e.text === "cache"));
                const reads1 = (await boardCalls(h, "BoardReadCommand")).length;
                const saves1 = (await boardCalls(h, "BoardSaveCommand")).length;
                const grown = sigOf(await fileElements());
                const model = await frameBox(MODEL);
                const detail = await frameBox(DETAIL);
                // Undo from History, pressed in the page: the cell is there, hidden
                const opened = await openHistory();
                const offered = await until(async () => (await count(undoRow("t-closed"))) === 1, 6000);
                const saves2 = (await boardCalls(h, "BoardSaveCommand")).length;
                const pressed = await click(undoRow("t-closed"));
                const restored = await until(async () => sigOf(await fileElements()) === before);
                const done = await until(async () => (await boardCalls(h, "BoardUndoDoneCommand")).length === 2);
                const marked = await until(async () => (await attr(rowOf("t-closed"), "data-board-history-undone")) != null);
                const saves = await boardCalls(h, "BoardSaveCommand");
                const reads2 = (await boardCalls(h, "BoardReadCommand")).length;
                const calls = await boardCalls(h, "BoardUndoDoneCommand");
                const stillClosed = (await count(CANVAS)) === 0;
                // back on the Agent surface for the teardown
                await h.goto("agent");
                rec(
                    name,
                    unmounted &&
                        acked &&
                        ack?.error == null &&
                        typeof ack?.undo === "string" &&
                        landed &&
                        // landed through the file: the applier read it and saved it under the rev it read
                        reads1 > reads0 &&
                        saves1 > saves0 &&
                        grown !== before &&
                        model != null &&
                        detail != null &&
                        Math.abs(detail.x - (model.x + model.width) - GAP) <= 1 &&
                        opened &&
                        offered &&
                        pressed &&
                        // and undone the same way: read, saved, the turn told to wavesrv
                        restored &&
                        saves.length > saves2 &&
                        reads2 > reads1 &&
                        done &&
                        calls[1]?.turnid === "t-closed" &&
                        marked &&
                        stillClosed,
                    { unmounted, acked, error: ack?.error, landed, reads: [reads0, reads1, reads2], saves: [saves0, saves1, saves2, saves.length], model, detail, offered, restored, done, calls, marked, stillClosed }
                );
            });

            // --- 5. an Undo pressed while a turn waits: wavesrv refuses the begin, and nothing changes ---
            await run("5. an Undo pressed while a turn waits is refused: the toast says why, no BoardUndoDoneCommand, the file unchanged", async (name) => {
                const reason = "a turn is drawing on this board: undo once its drawing has landed";
                // the board as a drawn turn left it, with the snapshot of that turn, and the agent's next request waiting. The
                // History button is hidden then (undoableTurn), so Undo is called as a view that still showed it would
                const target = (await fileElements()).find((e) => e.id === "m-a" && !e.isDeleted);
                if (target == null) throw new Error("the fixture file has lost m-a");
                await putTurns(h, BOARD_ID, [
                    { id: "t-drawn", ts: Date.now() - 9000, kind: "request", question: "add the cache", state: "answered", startedts: Date.now() - 9000, answeredts: Date.now() - 8000, added: 1, shapeids: ["m-a"] },
                    { id: "t-queued", ts: Date.now() - 2000, kind: "request", question: "add the retry log", state: "waiting" },
                ]);
                // were the undo to run, it would delete m-a: the version it landed at is the file's own
                await putUndo(h, BOARD_ID, "t-drawn", { added: [{ id: "m-a", version: target.version }], changed: [] });
                await AC.agentPage(
                    h,
                    `const N = await mod("app/cockpit/notificationstore.ts");
                    globalStore.set(N.toastsAtom, []);
                    return true;`
                );
                // a cleared toast stays in the DOM while its slot plays its exit (AnimatePresence): wait for the stack to be empty,
                // so any "Undid the turn" toast read below can only be this Undo's, not steps 3 and 4's still leaving
                const cleared = await until(async () => (await toasts()).length === 0);
                const before = await boardFile(h, BOARD_ID);
                const begins0 = (await boardCalls(h, "BoardUndoBeginCommand")).length;
                const dones0 = (await boardCalls(h, "BoardUndoDoneCommand")).length;
                await boardPage(
                    h,
                    `const { undoBoardTurn } = await mod("app/view/boards/boardapplier.ts");
                    await undoBoardTurn(${q(PROJECT)}, ${q(BOARD_ID)});
                    return true;`
                );
                const toasted = await until(async () => (await toasts()).some((t) => t.includes("Couldn't undo the turn") && t.includes(reason)));
                await shot("undo-refused");
                const begins = await boardCalls(h, "BoardUndoBeginCommand");
                const dones = await boardCalls(h, "BoardUndoDoneCommand");
                const after = await boardFile(h, BOARD_ID);
                const held = await boardPage(h, `return fx.held?.[${q(BOARD_ID)}] === true;`);
                const all = await toasts();
                rec(
                    name,
                    cleared &&
                        toasted &&
                        begins.length === begins0 + 1 &&
                        begins.at(-1)?.boardid === BOARD_ID &&
                        // no done: a refused begin holds nothing, so there is nothing to hand back
                        dones.length === dones0 &&
                        !held &&
                        // the file is as it was: not saved at all, and m-a still there
                        before != null &&
                        after?.rev === before.rev &&
                        sigOf(after?.elements) === sigOf(before.elements) &&
                        after.elements.some((e) => e.id === "m-a" && !e.isDeleted) &&
                        !all.some((t) => t.includes("Undid the turn")),
                    { cleared, toasted, begins: begins.length - begins0, dones: dones.length - dones0, held, rev: [before?.rev, after?.rev], toasts: all }
                );
            });

            return steps;
        },

        async teardown(h, ctx) {
            const step = async (what, fn) => {
                try {
                    await fn();
                } catch (e) {
                    console.error(`board-model-frame teardown: ${what} failed: ${e?.message ?? e}`);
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
