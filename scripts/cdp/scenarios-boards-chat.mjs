// Scenario `boards-chat`: a board in the agent's Chat (docs/superpowers/specs/2026-11-19-kael-boards-design.md, plan
// 2026-11-19-kael-boards.md Tasks 6 and 8): the toast when the drawer draws for an agent you are not looking at, the
// card a turn that ran `wsh board draw` ends in, and the chip a question forwarded from a board wears. Steps 7b-7f run on
// the board split the card opened: 7b presses the agent header's Focus board ([data-board-focus]), which expands the board
// over the whole grid and shows the agent as a bubble (docs/superpowers/specs/2026-12-01-board-chat-bubble-design.md);
// 7c-7d open and fold the bubble's chat window and Dock the split back; 7e clicks a file link in that chat (a dotted
// underline at rest, the rail docked beside the board); 7f picks the 3 | 7 snap layout while the board is expanded. Each
// step reads the agent cell's xterm node ([data-agent-terminal] .xterm) before and after: the cell is restyled in place,
// never re-parented, so the node is the same one. Step 6b presses the card's Undo ([data-chat-board-undo]), which takes
// the board's latest drawn turn back.
//
//   bubble       [data-chat-bubble="<agent id>"] in the grid's corner, [aria-pressed] while its window is open, with
//                [data-bubble-state] (the agent's shown state) and [data-bubble-badge="unread|asking"]
//   agent cell   [data-agent-terminal="<agent id>"][data-cell-look="cell|bubble|window"]; a window's bar is
//                [data-bubble-window-bar] with [aria-label="Dock beside the board"] and [aria-label="Fold to bubble"]
//   file link    [data-path-link][data-path-link-look="rest|opened"] (inline code in Chat that opens a file)
//
//   board card   [data-chat-board="<board id>"] at the end of its turn's [data-chat-agent] group, with [data-chat-board-name],
//                [data-chat-board-facts] (`9 shapes`, then ` · drawing…` while the drawer answers the agent's last
//                request), [data-chat-board-undo] (while that turn can be taken back) and [data-chat-board-open];
//                [data-chat-board-drawing] while it draws
//   forward chip [data-chat-board-chip] right before the [data-chat-you] bubble of a forwarded question
//
// Two fixture claude agents over real tabs (no controller, so nothing runs) and a mock roster for them; the first has a
// transcript the steps read as Chat. The board commands are stubbed in the page (boards-fixtures.mjs): no real drawer
// runs, and wavesrv holds no board. A drawer's answer is put in the fixture inbox and announced with board:update, so the
// real applier lands it through the real Excalidraw (convertToExcalidrawElements) into the fixture file and acks it; the
// stubbed ack marks the turn answered and publishes the update, as wavesrv does.

import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
    putUndo,
    rectElement,
    removeBoardStubs,
} from "./boards-fixtures.mjs";

const NAME = "boards-chat";
const PROJECT = "boards-chat-fx";
const SESSION = "boards-chat-session";
const BOARD_ID = "b0a4d001";
const BOARD_NAME = "wavesrv-startup";
const GHOST_BOARD = "ghost-board";
const AGENT_TITLE = `claude · ${PROJECT}`;
const WAIT_MS = 15000;
const TOAST = "[data-notification-toast]";
const TOAST_ACTION = "[data-notification-action]";
const AFTER_DRAW = "Added the auth key step to the picture.";
// what `wsh board draw` prints (cmd/wsh/cmd/wshcmd-board.go), which a call's result carries
const DRAWN_9 = `Drawn on board "${BOARD_NAME}": +9 shapes, 0 changed, 0 removed.`;
const DRAWN_1 = `Drawn on board "${BOARD_NAME}": +1 shapes, 0 changed, 0 removed.`;
const DRAWN_GHOST = `Drawn on board "${GHOST_BOARD}": +2 shapes, 0 changed, 0 removed.`;
// the messages wavesrv types into the agent for a forwarded question (pkg/boardforward Marker), with a selection and
// without one
const FORWARD_ON = `[From board "${BOARD_NAME}" · on wavesrv, SQLite · turn t-fwd-1]\nwhy two stores?`;
const FORWARD_OFF = `[From board "${BOARD_NAME}" · turn t-fwd-2]\nwhat is this box?`;
// the last turn of the transcript names a file under the agent's cwd in inline code (a link in Chat, which opens the rail:
// step 7e) and a name that is no path in inline code (plain code, no link). The file is written in arrange: openAgentPath
// toasts "File not found" and leaves the rail shut for a path nothing holds
const NOTE_PATH = "docs/bubble-note.md";
const NOTE_LINE = 3;
const PLAIN_CODE = "build_messages";

// the drawer's reply to the agent's request: two labelled boxes, as the drawer writes skeletons
const SKELETON = JSON.stringify([
    { type: "rectangle", x: 0, y: 0, width: 180, height: 70, label: { text: "wavesrv" } },
    { type: "rectangle", x: 260, y: 0, width: 180, height: 70, label: { text: "SQLite" } },
]);

const requestTurn = (id, over = {}) => ({
    id,
    ts: Date.now() - 20_000,
    kind: "request",
    question: "draw how wavesrv starts",
    context: "wavesrv startup flow",
    state: "answering",
    startedts: Date.now() - 18_000,
    ...over,
});

export default function (kit) {
    const { waveService, polishNap, ahReload, GRID_KEY, GRID_EMPTY } = kit;
    const { makeTab, closeTabs } = AC.tabFixtures({ waveService });
    // with the three the header's Focus board writes (step 7b), and the unread counts the bubble's badge step marks
    const LS_KEYS = [
        GRID_KEY,
        "agent.chatmode",
        "agent.openboards",
        "agent.gridSizes",
        "agent.tree.folded",
        "agent.rail.visible",
        "agent.unread",
    ];

    // a record's time: real time, strictly after the one before, so the transcript reads in the order it was written
    const stamp = (ctx) => {
        ctx.last = Math.max((ctx.last ?? 0) + 1, Date.now());
        return { cwd: ctx.dir, ts: new Date(ctx.last).toISOString() };
    };
    const append = (ctx, ...lines) => appendFileSync(ctx.transcript, lines.join("\n") + "\n");

    // the first agent has the transcript; the other only has to be somewhere else to look at. `state` is the first agent's
    // (step 7b stages an asking one, the way scenarios-chat-steps.mjs does: the roster says asking, blocked for a while)
    const rosterRows = (ctx, state = "idle") =>
        [ctx.agent, ctx.other].map((tab, i) => ({
            project: PROJECT,
            task: "",
            agent: "claude",
            model: "opus",
            state: i === 0 ? state : "idle",
            ...(i === 0 && state === "asking" ? { blockedMs: 20_000 } : {}),
            idleSince: Date.now() - 60_000,
            usage: { contextpct: 12 },
            id: tab.tabId,
            name: i === 0 ? AGENT_TITLE : `claude · ${PROJECT} 2`,
            blockId: tab.blockId,
            ...(i === 0 ? { transcriptPath: ctx.transcript } : {}),
        }));

    const scenario = {
        name: NAME,
        surface: "agent",

        async arrange(h) {
            const ctx = { prev: {}, dir: mkdtempSync(join(tmpdir(), "verify-boards-chat-")) };
            let at = "reading the keys";
            try {
                for (const k of LS_KEYS) ctx.prev[k] = await h.ev(`localStorage.getItem(${JSON.stringify(k)})`);

                at = "writing the transcript";
                // turn 1 draws twice on one board (one card), turn 2 on a board nobody has made (no card); both calls print
                // what `wsh board draw` prints
                const base = Date.now() - 3_600_000;
                const o = (sec) => ({ cwd: ctx.dir, ts: new Date(base + sec * 1000).toISOString() });
                const draw = (id, sec, command, output) => [
                    AC.toolUse(id, "Bash", { command, description: "Draw it on the board" }, o(sec)),
                    AC.toolResult(id, output, o(sec + 1)),
                ];
                ctx.transcript = AC.writeTranscript(ctx.dir, SESSION, [
                    AC.userText("how does wavesrv start? draw it", o(0)),
                    AC.assistantText("I'll draw the startup flow on a board.", o(2)),
                    ...draw(
                        "toolu_board_1",
                        4,
                        `cd /work/arcterm && wsh board draw --board ${BOARD_NAME} --context "wavesrv starts the store, then the servers"`,
                        DRAWN_9
                    ),
                    AC.assistantText("Drawn. Tell me what to change.", o(8)),
                    ...draw(
                        "toolu_board_2",
                        10,
                        `~/.arc/bin/wsh board draw --board "${BOARD_NAME.toUpperCase()}" --ask "add the auth key step"`,
                        DRAWN_1
                    ),
                    AC.assistantText(AFTER_DRAW, o(14)),
                    AC.userText("now draw the other thing", o(20)),
                    ...draw(
                        "toolu_board_3",
                        22,
                        `wsh board draw --board ${GHOST_BOARD} --context "the part nobody made a board for"`,
                        DRAWN_GHOST
                    ),
                    AC.assistantText("That one is on its own board.", o(26)),
                    AC.userText("where did you write the notes?", o(30)),
                    AC.assistantText(`The notes are in \`${NOTE_PATH}:${NOTE_LINE}\`, and \`${PLAIN_CODE}\` is the helper that reads them.`, o(32)),
                ]);
                mkdirSync(join(ctx.dir, "docs"), { recursive: true });
                writeFileSync(join(ctx.dir, NOTE_PATH), "# Bubble note\n\nthe line the link names\n\nthe end\n");
                ctx.last = Date.now();

                at = "resetting the grid";
                await h.ev(`localStorage.setItem(${JSON.stringify(GRID_KEY)}, ${JSON.stringify(JSON.stringify(GRID_EMPTY))})`);
                await h.ev(`localStorage.removeItem("agent.chatmode")`);
                if (!(await ahReload(h))) throw new Error("the page did not come back after the reload");
                await h.goto("agent");

                at = "making the tabs";
                ctx.agent = await makeTab(h, ctx, {
                    label: PROJECT,
                    blockMeta: { view: "term", "agent:transcriptpath": ctx.transcript },
                });
                ctx.other = await makeTab(h, ctx, { label: `${PROJECT}-2`, blockMeta: { view: "term" } });

                at = "setting the roster";
                await AC.setRoster(h, rosterRows(ctx));

                at = "stubbing the board commands";
                await installBoardStubs(h);
                await putBoard(h, {
                    id: BOARD_ID,
                    name: BOARD_NAME,
                    project: PROJECT,
                    agent: { tabid: ctx.agent.tabId, title: AGENT_TITLE },
                    // Nunito: a family Excalidraw fetches rather than carries, so the canvas step can see where fonts come from
                    elements: boxElements("user-box", 0, 200, "my note", 6),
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
                rec("0. the fixture agents and the stubbed board", false, ctx.arrangeError);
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
                    await h.shot(`cdp-shots/boards-chat-${name}.png`);
                } catch (e) {
                    console.error(`boards-chat: the shot ${name} failed: ${e?.message ?? e}`);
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

            // the toasts on screen: their text, and whether one has an Open button
            const toasts = () =>
                h.ev(`[...document.querySelectorAll(${JSON.stringify(TOAST)})].map((t) => ({
                    text: (t.textContent ?? "").replace(/\\s+/g, " ").trim(),
                    open: (t.parentElement?.querySelector(${JSON.stringify(TOAST_ACTION)})?.textContent ?? "").trim(),
                }))`);
            // the board's split state and the agent focus, as the stores hold them
            const state = () =>
                AC.agentPage(
                    h,
                    `const S = await mod("app/view/boards/boardsplitstore.ts");
                    const model = agentsModel();
                    return {
                        split: ([...globalStore.get((await mod("app/view/boards/boardentries.ts")).openBoardsAtom).values()][0] ?? null),
                        focus: globalStore.get(model.focusIdAtom),
                        surface: globalStore.get(model.surfaceAtom),
                        chat: window.__arcChatMode?.get(${JSON.stringify(A)}) ?? null,
                        // the board's own cell of the Agent grid, beside the agent's: drawn (a box) while the entry is open
                        cell: [...document.querySelectorAll('[data-board-cell-of] [data-board-cell]')].filter((el) => el.getBoundingClientRect().width > 0).length,
                    };`
                );
            const toastShows = async () => (await toasts()).some((t) => t.text.includes(`The drawer drew on ${BOARD_NAME}`));
            const closeSplit = () =>
                AC.agentPage(
                    h,
                    `const S = await mod("app/view/boards/boardsplitstore.ts");
                    for (const b of [...globalStore.get((await mod("app/view/boards/boardentries.ts")).openBoardsAtom).values()]) S.closeBoard(agentsModel(), b);
                    // the cell goes a render later: wait, so no canvas of the board is left beside a smoke canvas's own
                    return await until(() => document.querySelector("[data-board-cell]") == null, 5000);`
                );

            // --- 1. the agent's request is drawn, and you are looking at another agent ---
            await run("1. a drawn request toasts The drawer drew on <board>, with Open", async (name) => {
                await AC.focusAgent(h, ctx.other.tabId);
                await putTurns(h, BOARD_ID, [requestTurn("t-req-1")]);
                await putAnswer(h, BOARD_ID, { id: "ans-1", turnid: "t-req-1", add: SKELETON });
                await feedBoardUpdate(h, { project: PROJECT, boardid: BOARD_ID, what: "answer" });
                const shown = await until(toastShows);
                await shot("toast");
                const list = await toasts();
                const toast = list.find((t) => t.text.includes(`The drawer drew on ${BOARD_NAME}`));
                const acks = await boardCalls(h, "BoardAnswerAckCommand");
                const saves = await boardCalls(h, "BoardSaveCommand");
                const file = await boardFile(h, BOARD_ID);
                const texts = (file?.elements ?? []).filter((e) => e.type === "text").map((e) => e.text);
                // the user's box stays; the two the drawer drew land on it, through the real Excalidraw. A drawing's frame is
                // not a shape: the board's loose box was wrapped in Earlier drawings (1) and the answer is the next drawing (2)
                const shapes = (file?.elements ?? []).filter((e) => e.type !== "frame" && !(e.type === "text" && e.containerId != null));
                const drawings = (file?.elements ?? []).filter((e) => e.type === "frame" && !e.isDeleted).map((e) => e.customData?.arcDrawing);
                rec(
                    name,
                    shown &&
                        toast?.open === "Open" &&
                        acks.length === 1 &&
                        acks[0].turnid === "t-req-1" &&
                        acks[0].error == null &&
                        acks[0].shapeids?.length === 2 &&
                        saves.length === 1 &&
                        saves[0].baserev === "rev-0" &&
                        shapes.length === 3 &&
                        drawings.sort().join() === "1,2" &&
                        texts.includes("wavesrv") &&
                        texts.includes("SQLite") &&
                        texts.includes("my note"),
                    { toast, acks, saves: saves.map((s) => s.baserev), shapes: shapes.length, drawings, texts, fileRev: file?.rev }
                );
            });

            // --- 2. Open: the agent is focused on the Agent surface and the split is opened for it ---
            await run("2. Open focuses the agent on the Agent surface and sets its board split", async (name) => {
                const before = await state();
                const clicked = await h.ev(`(() => {
                    const open = document.querySelector(${JSON.stringify(TOAST_ACTION)});
                    if (!open) return false;
                    open.click();
                    return true;
                })()`);
                await until(async () => (await state()).split != null && (await state()).cell === 1);
                const after = await state();
                await shot("opened");
                rec(
                    name,
                    clicked &&
                        before.split == null &&
                        before.focus === ctx.other.tabId &&
                        after.focus === A &&
                        after.surface === "agent" &&
                        after.chat === "chat" &&
                        after.split?.project === PROJECT &&
                        after.split?.boardId === BOARD_ID &&
                        // the board is on screen as its own cell beside the agent's Chat
                        after.cell === 1,
                    { before, after }
                );
            });

            // --- 3. looking at the agent: the drawing lands and nothing toasts ---
            await run("3. no toast while the Agent surface shows the board's agent", async (name) => {
                const before = (await boardCalls(h, "BoardAnswerAckCommand")).length;
                await putTurns(h, BOARD_ID, [requestTurn("t-req-2", { question: "add the auth key" })]);
                await putAnswer(h, BOARD_ID, { id: "ans-2", turnid: "t-req-2", add: SKELETON });
                await feedBoardUpdate(h, { project: PROJECT, boardid: BOARD_ID, what: "answer" });
                const acked = await until(async () => (await boardCalls(h, "BoardAnswerAckCommand")).length === before + 1);
                // the toast is raised after the ack's own update, so give it the time it would take
                await polishNap(1500);
                const list = await toasts();
                await shot("quiet");
                rec(name, acked && list.length === 0, { acked, toasts: list });
            });

            // --- 4. the canvas itself: BoardCanvas mounted on its own in a box over the page (the split that hosts it is
            // Task 7's), on the board the steps above drew on ---
            const CANVAS = `[data-board-canvas="${BOARD_ID}"]`;
            // Excalidraw's App instance, off the canvas's React fiber, and what it holds
            const APP = `
                const app = () => {
                    const el = document.querySelector('${CANVAS} .excalidraw');
                    const key = el && Object.keys(el).find((k) => k.startsWith("__reactFiber$"));
                    for (let f = key ? el[key] : null; f != null; f = f.return) {
                        if (typeof f.stateNode?.updateScene === "function" && f.stateNode?.scene != null) return f.stateNode;
                    }
                    return null;
                };
                // the canvas's shapes, bound text counted with its box and a drawing's frame not counted
                const shapes = () => (app()?.scene.getNonDeletedElements() ?? []).filter((e) => e.type !== "frame" && !(e.type === "text" && e.containerId != null));
                // its drawings' frames
                const frames = () => (app()?.scene.getNonDeletedElements() ?? []).filter((e) => e.type === "frame");
                const selected = () => Object.keys(app()?.state.selectedElementIds ?? {}).filter((id) => app().state.selectedElementIds[id]).sort();
            `;
            const canvas = (body) => boardPage(h, `${APP} ${body}`);
            // A board opens in view mode, where Excalidraw refuses an undo; the strip holds the Edit switch and this bare
            // canvas has no strip, so the switch is set in the page, where the canvas reads it
            const setEditing = (on) =>
                boardPage(
                    h,
                    `const { boardEditingAtom } = await mod("app/view/boards/boardstore.ts");
                    globalStore.set(boardEditingAtom(${JSON.stringify(BOARD_ID)}), ${on});
                    return true;`
                );
            await run("4. BoardCanvas: loads the file, a live answer is one undo step (its shapes and its frame together)", async (name) => {
                // the split step 2 opened holds a canvas of this board once the split is drawn (Task 7): the smoke canvas must
                // be the board's only mount, since the live answer lands on the newest one
                await closeSplit();
                await setEditing(true);
                await boardPage(
                    h,
                    `// the optimized deps are CommonJS: their exports sit on the module's default
                    const R = (await mod("deps/react.js")).default;
                    const D = (await mod("deps/react-dom_client.js")).default;
                    // jotai is ESM: Provider is a named export; the app's tree sits in Provider store={globalStore}, and this
                    // bare canvas reads the same store, where setEditing writes
                    const J = await mod("deps/jotai.js");
                    const Provider = J.Provider ?? J.default?.Provider;
                    const { BoardCanvas } = await mod("app/view/boards/boardcanvas.tsx");
                    const host = document.createElement("div");
                    host.setAttribute("data-board-smoke", "");
                    host.style.cssText = "position:fixed;left:80px;top:80px;width:960px;height:600px;z-index:9999;";
                    document.body.appendChild(host);
                    const root = D.createRoot(host);
                    const smoke = (fx.smoke = { root, host, resources: [] });
                    // the page's resource-timing buffer is already full of the dev server's modules, so what the canvas
                    // fetches is read from an observer
                    smoke.observer = new PerformanceObserver((list) => smoke.resources.push(...list.getEntries().map((e) => e.name)));
                    smoke.observer.observe({ type: "resource" });
                    root.render(R.createElement(Provider, { store: globalStore }, R.createElement(BoardCanvas, {
                        project: ${JSON.stringify(PROJECT)}, boardId: ${JSON.stringify(BOARD_ID)},
                    })));
                    return true;`
                );
                const loaded = await until(() => h.ev(`document.querySelector('${CANVAS}')?.dataset.boardReady === "true"`));
                // Edit is on, so the canvas is no viewer: undo and the drawing tools are Excalidraw's
                const editing = await until(() => canvas(`return app()?.state.viewModeEnabled === false;`));
                const file0 = await boardFile(h, BOARD_ID);
                const shapes0 = (file0?.elements ?? []).filter((e) => e.type !== "frame" && !(e.type === "text" && e.containerId != null)).length;
                const start = await canvas(`return { shapes: shapes().length, frames: frames().length, selected: selected() };`);
                await shot("canvas");
                // the fonts come from the app (/excalidraw/fonts/), never from esm.sh, which the CSP refuses and offline cannot
                // reach: Excalidraw is pointed at the app's own path, the app serves a font file there, and what the canvas
                // fetched (a font is requested when its text first draws) came from there
                const fontUrls = await boardPage(
                    h,
                    `await document.fonts.ready;
                    await nap(1500);
                    const res = await fetch("/excalidraw/fonts/Excalifont/Excalifont-Regular-a88b72a24fb54c9f94e3b5fdaa7481c9.woff2");
                    // every fetch since the stubs went in, not the smoke canvas's alone: the split in step 2 draws this board
                    // first and fetches the fonts then
                    const names = fx.resources;
                    return {
                        assetPath: window.EXCALIDRAW_ASSET_PATH,
                        served: { ok: res.ok, type: res.headers.get("content-type"), bytes: (await res.arrayBuffer()).byteLength },
                        local: names.filter((n) => n.includes("/excalidraw/fonts/")).length,
                        remote: names.filter((n) => /esm\\.sh|unpkg|jsdelivr/.test(n)),
                    };`
                );

                // a live answer: handed to this canvas, one updateScene, saved under the canvas's rev, acked with its ids. The
                // baselines come after the canvas's own save on opening (it wraps a board with no frame in Earlier drawings
                // and saves once; this one has frames from the answers above, and the wait for the fonts is long past it
                // either way), so the one save counted below is the answer's
                const acks0 = (await boardCalls(h, "BoardAnswerAckCommand")).length;
                const reads0 = (await boardCalls(h, "BoardReadCommand")).length;
                const saves0 = (await boardCalls(h, "BoardSaveCommand")).length;
                await putTurns(h, BOARD_ID, [requestTurn("t-req-3", { question: "add the build step" })]);
                await putAnswer(h, BOARD_ID, { id: "ans-3", turnid: "t-req-3", add: SKELETON });
                await feedBoardUpdate(h, { project: PROJECT, boardid: BOARD_ID, what: "answer" });
                const landed = await until(async () => (await boardCalls(h, "BoardAnswerAckCommand")).length === acks0 + 1);
                const afterAnswer = await canvas(`return { shapes: shapes().length, frames: frames().length };`);
                const acks = await boardCalls(h, "BoardAnswerAckCommand");
                const saves = await boardCalls(h, "BoardSaveCommand");
                const reads = await boardCalls(h, "BoardReadCommand");
                await shot("canvas-answer");

                // one Ctrl+Z takes the whole turn back: its two shapes and its frame
                await canvas(`app().focusContainer?.(); document.querySelector('${CANVAS} .excalidraw')?.focus(); return true;`);
                // Excalidraw's undo is Cmd+Z on a Mac and Ctrl+Z elsewhere (modifiers: 4 is Meta, 2 is Ctrl)
                const mac = await h.ev(`/Mac/.test(navigator.platform)`);
                for (const type of ["rawKeyDown", "keyUp"]) {
                    await h.cdp("Input.dispatchKeyEvent", { type, modifiers: mac ? 4 : 2, key: "z", code: "KeyZ", windowsVirtualKeyCode: 90 });
                }
                const undone = await until(async () => (await canvas(`return shapes().length;`)) === afterAnswer.shapes - 2);
                const afterUndo = await canvas(`return { shapes: shapes().length, frames: frames().length };`);
                await shot("canvas-undo");

                rec(
                    name,
                    loaded &&
                        editing &&
                        fontUrls.assetPath === "/excalidraw/" &&
                        fontUrls.served.ok &&
                        fontUrls.served.type === "font/woff2" &&
                        fontUrls.served.bytes > 1000 &&
                        fontUrls.local > 0 &&
                        fontUrls.remote.length === 0 &&
                        start.shapes === shapes0 &&
                        landed &&
                        acks.at(-1).error == null &&
                        acks.at(-1).shapeids?.length === 2 &&
                        afterAnswer.shapes === start.shapes + 2 &&
                        // the answer is one new drawing: one frame more, which the one undo takes with the shapes
                        afterAnswer.frames === start.frames + 1 &&
                        saves.length === saves0 + 1 &&
                        // the canvas takes the answer itself: the applier never read the file for it
                        reads.length === reads0 &&
                        undone &&
                        afterUndo.shapes === start.shapes &&
                        afterUndo.frames === start.frames,
                    { loaded, editing, fontUrls, shapes0, start, afterAnswer, ack: acks.at(-1), saves: saves.length - saves0, reads: reads.length - reads0, undone, afterUndo }
                );
            });
            // Edit goes off again, whatever the step did: the board is a viewer again for the steps after it
            await setEditing(false).catch((e) => console.error(`boards-chat: turning Edit off failed: ${e?.message ?? e}`));

            // --- the card in Chat: A's transcript is the conversation ---
            const LAYER = `document.querySelector('[data-agent-chat="${A}"]')`;
            // every board card in A's Chat: the board it names, what it says, whether it ends its turn
            const cards = () =>
                AC.agentPage(
                    h,
                    `return [...(${LAYER}?.querySelectorAll("[data-chat-board]") ?? [])].map((c) => {
                        const group = c.closest("[data-chat-agent]");
                        return {
                            id: c.getAttribute("data-chat-board"),
                            name: flat(c.querySelector("[data-chat-board-name]")),
                            facts: flat(c.querySelector("[data-chat-board-facts]")),
                            open: flat(c.querySelector("[data-chat-board-open]")),
                            drawing: c.hasAttribute("data-chat-board-drawing"),
                            endsTurn: group?.lastElementChild?.contains(c) ?? false,
                            turn: flat(group),
                        };
                    });`
                );
            const scrollTo = (sel) =>
                AC.agentPage(
                    h,
                    `${LAYER}?.querySelector(${JSON.stringify(sel)})?.scrollIntoView({ block: "center" });
                    await nap(300);
                    return true;`
                );
            const nine = Array.from({ length: 9 }, (_, i) => rectElement(`shape-${i}`, i * 60, 0, 50, 40));

            await run("5. a turn that ran wsh board draw ends in one card: the name, 9 shapes and Open", async (name) => {
                // the smoke canvas of step 4 goes, and so does the split step 2 opened: Chat alone, as you find it
                await boardPage(h, `fx.smoke?.root.unmount(); fx.smoke?.host.remove(); fx.smoke = null; return true;`);
                await closeSplit();
                await AC.focusAgent(h, A);
                // the board as the agent left it: nine shapes, its request drawn
                await putBoard(h, {
                    id: BOARD_ID,
                    name: BOARD_NAME,
                    project: PROJECT,
                    agent: { tabid: A, title: AGENT_TITLE },
                    turns: [requestTurn("t-card-1", { state: "answered", answeredts: Date.now() - 5_000, added: 9, shapeids: nine.map((e) => e.id) })],
                    elements: nine,
                });
                // the card may have drawn from the board as the steps before left it: it says nine shapes once the list reloads
                const shown = await until(async () => (await cards())[0]?.facts === "9 shapes");
                await scrollTo("[data-chat-board]");
                await shot("card");
                const list = await cards();
                // two calls on the board in turn 1 (one spelled in capitals) are one card; the call on a board nobody made, in
                // turn 2, has none
                rec(
                    name,
                    shown &&
                        list.length === 1 &&
                        list[0].id === BOARD_ID &&
                        list[0].name === BOARD_NAME &&
                        list[0].facts === "9 shapes" &&
                        list[0].open === "Open" &&
                        !list[0].drawing &&
                        list[0].endsTurn &&
                        list[0].turn.includes(AFTER_DRAW) &&
                        !list[0].turn.includes("That one is on its own board."),
                    { shown, list: list.map((c) => ({ ...c, turn: c.turn.slice(-80) })) }
                );
            });

            await run("6. the card says drawing… while the drawer answers the agent's last request, and not for your own ask", async (name) => {
                const ids = nine.map((e) => e.id);
                const done = requestTurn("t-card-1", { state: "answered", answeredts: Date.now() - 5_000, added: 9, shapeids: ids });
                await putTurns(h, BOARD_ID, [done, requestTurn("t-card-2", { question: "add the auth key" })]);
                const drawing = await until(async () => (await cards())[0]?.drawing === true);
                const during = (await cards())[0];
                await shot("card-drawing");
                // your own ask answering is the drawer's too, but it is not the agent's request
                await putTurns(h, BOARD_ID, [done, requestTurn("t-ask-1", { kind: "ask", question: "why two stores?", state: "answering" })]);
                const asking = await until(async () => (await cards())[0]?.drawing === false);
                const own = (await cards())[0];
                // the request lands
                await putTurns(h, BOARD_ID, [done]);
                const settled = await until(async () => (await cards())[0]?.facts === "9 shapes");
                rec(
                    name,
                    drawing && during?.facts === "9 shapes · drawing…" && asking && own?.facts === "9 shapes" && settled,
                    { drawing, during: during?.facts, asking, own: own?.facts, settled }
                );
            });

            await run("6b. the card's Undo takes back the agent's last drawn turn, and the button goes once it did", async (name) => {
                const ids = nine.map((e) => e.id);
                const agent = { tabid: A, title: AGENT_TITLE };
                const drawn = () => [requestTurn("t-card-1", { state: "answered", answeredts: Date.now() - 5_000, added: 9, shapeids: ids })];
                // the board as the agent left it, with what its drawn turn's landing kept for Undo: the nine shapes it added.
                // No canvas is open, so the file is what is undone
                await putBoard(h, { id: BOARD_ID, name: BOARD_NAME, project: PROJECT, agent, turns: drawn(), elements: nine });
                await putUndo(h, BOARD_ID, "t-card-1", { added: ids.map((id) => ({ id, version: 1 })), changed: [] });
                const undoButton = () => AC.agentPage(h, `return ${LAYER}?.querySelector("[data-chat-board] [data-chat-board-undo]") != null;`);
                const offered = await until(undoButton);
                await scrollTo("[data-chat-board]");
                await shot("card-undo");
                const clicked = await AC.agentPage(
                    h,
                    `const b = ${LAYER}?.querySelector("[data-chat-board-undo]");
                    if (!b) return false;
                    b.click();
                    return true;`
                );
                const done = await until(async () => (await boardCalls(h, "BoardUndoDoneCommand")).length === 1);
                const left = async () => ((await boardFile(h, BOARD_ID))?.elements ?? []).filter((e) => !e.isDeleted).length;
                const emptied = await until(async () => (await left()) === 0);
                const gone = await until(async () => !(await undoButton()));
                const facts = await until(async () => (await cards())[0]?.facts === "0 shapes");
                await shot("card-undone");
                const calls = await boardCalls(h, "BoardUndoDoneCommand");
                // the board as the steps after this one find it
                await putBoard(h, { id: BOARD_ID, name: BOARD_NAME, project: PROJECT, agent, turns: drawn(), elements: nine });
                await until(async () => (await cards())[0]?.facts === "9 shapes");
                rec(
                    name,
                    offered &&
                        clicked &&
                        done &&
                        calls[0]?.turnid === "t-card-1" &&
                        calls[0]?.boardid === BOARD_ID &&
                        // its nine shapes are gone from the file, and the button with the snapshot
                        emptied &&
                        gone &&
                        facts,
                    { offered, clicked, done, calls, emptied, gone, facts }
                );
            });

            await run("7. Open on the card focuses the agent on the Agent surface and sets its board split", async (name) => {
                await closeSplit();
                const before = await state();
                const clicked = await AC.agentPage(
                    h,
                    `const open = ${LAYER}?.querySelector("[data-chat-board-open]");
                    if (!open) return false;
                    open.click();
                    return true;`
                );
                await until(async () => (await state()).split != null && (await state()).cell === 1);
                const after = await state();
                await shot("card-opened");
                rec(
                    name,
                    clicked &&
                        before.split == null &&
                        after.focus === A &&
                        after.surface === "agent" &&
                        after.chat === "chat" &&
                        after.split?.project === PROJECT &&
                        after.split?.boardId === BOARD_ID &&
                        // the board is on screen as its own cell beside the agent's Chat
                        after.cell === 1,
                    { clicked, before, after }
                );
            });

            await run("7a. in a narrow Chat the model, mode and context wrap under the board chip, inside the Chat's edge, never over the chip", async (name) => {
                // the chat column narrowed to about 300px, as a Chat beside a board on a small screen
                const narrow = (px) =>
                    AC.agentPage(
                        h,
                        `const G = await mod("app/view/agents/gridstore.ts");
                        const S = await mod("app/view/agents/gridsash.tsx");
                        const grid = document.querySelector("[data-agent-grid]");
                        if (!grid) return false;
                        const col = ${px} / grid.getBoundingClientRect().width;
                        globalStore.set(S.gridSizesAtom, globalStore.get(G.projectGridsAtom).project ?? "", { col, row: 0.5 });
                        return true;`
                    );
                const measure = () =>
                    AC.agentPage(
                        h,
                        `const under = ${LAYER}?.querySelector("[data-chat-under]");
                        const chip = under?.querySelector("[data-chat-board-chip]");
                        const footer = under?.querySelector("[data-chat-footer]");
                        if (!under || !chip || !footer) return { under: !!under, chip: !!chip, footer: !!footer };
                        const c = chip.getBoundingClientRect();
                        const u = under.getBoundingClientRect();
                        const group = footer.querySelector("[data-chat-footer-group]")?.getBoundingClientRect();
                        const parts = [...(footer.querySelector("[data-chat-footer-group]")?.children ?? [])]
                            .map((p) => p.getBoundingClientRect())
                            .filter((r) => r.width > 0);
                        return {
                            under: Math.round(u.width),
                            underRight: Math.round(u.right),
                            chipRight: Math.round(c.right),
                            chipBottom: Math.round(c.bottom),
                            chipWidth: Math.round(c.width),
                            groupTop: group ? Math.round(group.top) : null,
                            footerStart: parts.length ? Math.round(Math.min(...parts.map((r) => r.left))) : null,
                            footerEnd: parts.length ? Math.round(Math.max(...parts.map((r) => r.right))) : null,
                            footerText: flat(footer),
                        };`
                    );
                const set = await narrow(300);
                await until(async () => {
                    const m = await measure();
                    return typeof m.under === "number" && m.under < 320;
                }, 5000);
                await polishNap(400); // the sash's resize settles before the shot
                const m = await measure();
                await shot("chip-narrow");
                rec(
                    name,
                    set &&
                        typeof m.under === "number" &&
                        m.under < 320 &&
                        m.footerStart != null &&
                        // the model's group sits right of the chip, or on a line under it: never over it
                        (m.footerStart >= m.chipRight || m.groupTop >= m.chipBottom) &&
                        // nothing runs past the Chat's edge (it was cut there before the line wrapped, 2026-11-29)
                        m.footerEnd <= m.underRight + 1 &&
                        // the chip keeps its icons
                        m.chipWidth >= 50,
                    m
                );
            });

            // --- 7b-7f. the board split's bubble state (docs/superpowers/specs/2026-12-01-board-chat-bubble-design.md): the
            // header's Focus board expands the board over the whole grid and the agent shows as a bubble in its corner; the
            // bubble opens the agent's cell as a window over the board, at a fixed size. The cell is the one grid child
            // all along, never re-parented, so its xterm node is the same one at every look (checked in each step) ---
            const CELL = `[data-agent-terminal="${A}"]`;
            const XTERM = `${CELL} .xterm`;
            const BUBBLE = "[data-chat-bubble]";
            const FOLD = '[data-bubble-window-bar] [aria-label="Fold to bubble"]';
            const DOCK = '[data-bubble-window-bar] [aria-label="Dock beside the board"]';
            const RAIL_ASIDE = 'aside[aria-label="Agent details"]';
            // what the page code below measures with: a box rounded to a tenth of a pixel, and whether an element is drawn
            const GEOM = `
                const rect = (el) => {
                    if (el == null) return null;
                    const r = el.getBoundingClientRect();
                    const t = (n) => Math.round(n * 10) / 10;
                    return { left: t(r.left), top: t(r.top), right: t(r.right), bottom: t(r.bottom), width: t(r.width), height: t(r.height) };
                };
                const drawn = (el) => el != null && el.getClientRects().length > 0 && el.getBoundingClientRect().width > 0;
            `;
            const near = (a, b, tol) => a != null && b != null && Math.abs(a - b) <= tol;
            // the rail shown as the docked panel; a hidden rail still draws its aside as the 44 px tab strip, so the aside's presence says nothing
            const railOpen = (l) => l.rail === true && l.railBox != null && l.railBox.width > 60;
            const boxIs = (box, want, tol) =>
                box != null &&
                want != null &&
                near(box.left, want.left, tol) &&
                near(box.top, want.top, tol) &&
                near(box.right, want.right, tol) &&
                near(box.bottom, want.bottom, tol);
            // the layout the header button and the bubble change, as the stores and the page hold it
            const layout = () =>
                AC.agentPage(
                    h,
                    `${GEOM}
                    const B = await mod("app/view/boards/boardsplitstore.ts");
                    const E = await mod("app/view/boards/boardentries.ts");
                    const R = await mod("app/view/agents/railstore.ts");
                    const G = await mod("app/view/agents/gridstore.ts");
                    const S = await mod("app/view/agents/gridsash.tsx");
                    const project = globalStore.get(G.projectGridsAtom).project ?? "";
                    const split = [...globalStore.get(E.openBoardsAtom).values()][0] ?? null;
                    const grid = document.querySelector("[data-agent-grid]");
                    const box = rect(grid);
                    const cs = grid ? getComputedStyle(grid) : null;
                    const pad = (side) => parseFloat(cs?.["padding" + side] ?? "0") || 0;
                    // the grid's content box: where a cell that spans the whole grid is drawn
                    const content = box == null ? null : {
                        left: box.left + pad("Left"), top: box.top + pad("Top"), right: box.right - pad("Right"), bottom: box.bottom - pad("Bottom"),
                        width: box.width - pad("Left") - pad("Right"), height: box.height - pad("Top") - pad("Bottom"),
                    };
                    const cols = cs ? cs.gridTemplateColumns.split(" ").map(parseFloat) : [];
                    const btn = document.querySelector("[data-board-focus]");
                    const cell = document.querySelector(${JSON.stringify(CELL)});
                    const bubbles = [...document.querySelectorAll(${JSON.stringify(BUBBLE)})].filter(drawn);
                    const aside = document.querySelector(${JSON.stringify(RAIL_ASIDE)});
                    return {
                        button: btn?.getAttribute("data-board-focus") ?? null,
                        pressed: btn?.getAttribute("aria-pressed") ?? null,
                        tree: globalStore.get(B.treeFoldedAtom),
                        rail: globalStore.get(R.railVisibleAtom),
                        // the board's Expand (null with no board split)
                        max: split == null ? null : globalStore.get(B.boardMaxAtom(E.boardKey(split))),
                        col: S.sizesOf(globalStore.get(S.gridSizesAtom), project).col,
                        // the first column's share of the two columns as laid out
                        drawn: cols.length >= 2 ? Math.round((cols[0] / (cols[0] + cols[1])) * 100) / 100 : null,
                        grid: box,
                        content,
                        board: rect(document.querySelector("[data-board-cell-of]")),
                        // the agent's cell: a box only while drawn (a cell folded to the bubble is display: none)
                        cell: drawn(cell) ? rect(cell) : null,
                        look: cell?.getAttribute("data-cell-look") ?? null,
                        bar: drawn(cell?.querySelector("[data-bubble-window-bar]")),
                        bubbles: bubbles.length,
                        bubblePressed: bubbles[0]?.getAttribute("aria-pressed") ?? null,
                        bubbleState: bubbles[0]?.querySelector("[data-bubble-state]")?.getAttribute("data-bubble-state") ?? null,
                        railBox: drawn(aside) ? rect(aside) : null,
                    };`
                );
            const pressFocus = () =>
                AC.agentPage(
                    h,
                    `const btn = document.querySelector("[data-board-focus]");
                    if (!btn) return false;
                    btn.click();
                    return true;`
                );
            const click = (sel) =>
                AC.agentPage(
                    h,
                    `const el = document.querySelector(${JSON.stringify(sel)});
                    if (!el) return false;
                    el.click();
                    return true;`
                );
            // a known start: tree open, rail shown, the split even, no Expand, no window open; the header's button reads off
            const stage = async () => {
                await AC.agentPage(
                    h,
                    `const B = await mod("app/view/boards/boardsplitstore.ts");
                    const E = await mod("app/view/boards/boardentries.ts");
                    const R = await mod("app/view/agents/railstore.ts");
                    const G = await mod("app/view/agents/gridstore.ts");
                    const S = await mod("app/view/agents/gridsash.tsx");
                    const O = await mod("app/view/agents/chatbubblestore.ts");
                    for (const split of globalStore.get(E.openBoardsAtom).values()) B.setBoardMax(split, false);
                    globalStore.set(O.bubbleOpenAtom, new Set());
                    globalStore.set(B.treeFoldedAtom, false);
                    globalStore.set(R.railVisibleAtom, true);
                    globalStore.set(S.gridSizesAtom, globalStore.get(G.projectGridsAtom).project ?? "", { col: 0.5, row: 0.5 });
                    return true;`
                );
                return until(async () => (await layout()).button === "off", 5000);
            };
            // the agent cell's xterm node, kept to see it survive: still in the document, and the one the cell holds now
            const rememberXterm = () =>
                AC.agentPage(h, `const el = document.querySelector(${JSON.stringify(XTERM)}); window.__bubbleXterm = el; return el != null;`);
            const sameXterm = () =>
                AC.agentPage(
                    h,
                    `const el = window.__bubbleXterm;
                    return el != null && el.isConnected && el === document.querySelector(${JSON.stringify(XTERM)});`
                );
            // the board expanded with its agent shown as a bubble (or its window)
            const inBubbleState = async () => {
                const l = await layout();
                return l.max === true && l.bubbles === 1 && (l.look === "bubble" || l.look === "window");
            };
            // the agent's window open or folded, the way a person does it: a click on the bubble when it is not so already
            const showWindow = async (want) => {
                if ((await layout()).look !== want) {
                    await click(BUBBLE);
                }
                const there = await until(async () => (await layout()).look === want, 5000);
                await polishNap(300);
                return there;
            };
            // the window's place: 400 wide, no taller than 620, its bottom 16 px above the grid's and its right edge 72 px
            // left of it (left of the bubble column), all inside the board's area and not in the agent's old track
            const windowAt = (l) =>
                l.look === "window" &&
                l.bar &&
                l.cell != null &&
                l.board != null &&
                l.grid != null &&
                near(l.cell.width, 400, 2) &&
                l.cell.height > 100 &&
                l.cell.height <= 621 &&
                near(l.cell.bottom, l.grid.bottom - 16, 2) &&
                near(l.cell.right, l.grid.right - 72, 2) &&
                l.cell.left >= l.board.left - 1 &&
                l.cell.top >= l.board.top - 1 &&
                l.cell.right <= l.board.right + 1 &&
                l.cell.bottom <= l.board.bottom + 1;

            await run("7b. Focus board in the agent header gives the board the whole grid, folds the tree, hides the rail and shows the agent as a bubble; a second press puts it back", async (name) => {
                await stage();
                const before = await layout();
                const held = await rememberXterm();
                const pressed1 = await pressFocus();
                await until(async () => (await layout()).button === "on");
                await polishNap(500); // the tree's fold settles before the shot
                const on = await layout();
                const xtermOn = await sameXterm();
                await shot("board-focus-on");

                // the bubble's badge (spec decision 3): the agent's unread count, then an asking agent's ? in its place. The
                // count is marked the way "Mark unread from here" does, which holds it: no Chat reads it away behind the board
                const badges = () =>
                    AC.agentPage(
                        h,
                        `return {
                            state: document.querySelector("[data-bubble-state]")?.getAttribute("data-bubble-state") ?? null,
                            badges: [...document.querySelectorAll("[data-bubble-badge]")].map((b) => ({ kind: b.getAttribute("data-bubble-badge"), text: flat(b) })),
                        };`
                    );
                const unreadBefore = await AC.agentPage(h, `const U = await mod("app/view/agents/unreadagentsstore.ts"); return [...globalStore.get(U.unreadAgentsAtom)];`);
                await AC.agentPage(h, `const U = await mod("app/view/agents/unreadagentsstore.ts"); U.markTurnsUnread(${JSON.stringify(A)}, 2); return true;`);
                const unreadShown = await until(async () => (await badges()).badges.some((b) => b.kind === "unread" && b.text === "2"));
                const unread = await badges();
                await AC.setRoster(h, rosterRows(ctx, "asking"));
                const askShown = await until(async () => {
                    const b = await badges();
                    return b.state === "asking" && b.badges.some((x) => x.kind === "asking" && x.text === "?");
                });
                const asking = await badges();
                await shot("bubble-asking");
                // the roster and the count as they were
                await AC.setRoster(h, rosterRows(ctx));
                await AC.agentPage(
                    h,
                    `const U = await mod("app/view/agents/unreadagentsstore.ts");
                    U.releaseUnreadHold(${JSON.stringify(A)});
                    globalStore.set(U.unreadAgentsAtom, new Map(${JSON.stringify(unreadBefore)}));
                    return true;`
                );
                const settled = await until(async () => {
                    const b = await badges();
                    return b.state === "idle" && !b.badges.some((x) => x.kind === "asking");
                });

                const pressed2 = await pressFocus();
                await until(async () => (await layout()).button === "off");
                await polishNap(500);
                const back = await layout();
                const xtermBack = await sameXterm();
                rec(
                    name,
                    pressed1 &&
                        pressed2 &&
                        held &&
                        before.button === "off" &&
                        before.max === false &&
                        before.bubbles === 0 &&
                        on.button === "on" &&
                        on.pressed === "true" &&
                        on.max === true &&
                        // the board over the whole grid, the agent's cell folded under it
                        boxIs(on.board, on.content, 1) &&
                        on.tree === true &&
                        on.rail === false &&
                        // the press no longer touches the shares: the split under the Expand is as it was
                        on.col === before.col &&
                        // one bubble, its dot the agent's state
                        on.bubbles === 1 &&
                        on.bubbleState === "idle" &&
                        on.look === "bubble" &&
                        on.cell == null &&
                        xtermOn &&
                        // the badge: the count, then the asking ? alone in its place
                        unreadShown &&
                        unread.badges.length === 1 &&
                        askShown &&
                        asking.badges.length === 1 &&
                        asking.badges[0].kind === "asking" &&
                        settled &&
                        // the split back: tree open, rail shown, shares as before, no bubble, the cell drawn again
                        back.button === "off" &&
                        back.max === false &&
                        back.tree === false &&
                        back.rail === true &&
                        back.col === 0.5 &&
                        back.bubbles === 0 &&
                        back.look === "cell" &&
                        back.cell != null &&
                        back.board != null &&
                        back.content != null &&
                        back.board.width < back.content.width - 50 &&
                        xtermBack,
                    { before, on, back, xterm: { held, on: xtermOn, back: xtermBack }, unread, asking, settled }
                );
            });

            await run("7c. a click on the bubble opens the agent's chat as a window over the board, 400 wide in the board's corner left of the bubble; a second click folds it", async (name) => {
                await stage();
                const held = await rememberXterm();
                const pressed = await pressFocus();
                const bubbled = await until(inBubbleState);
                await polishNap(500);
                const folded = await layout();
                const clicked1 = await click(BUBBLE);
                const opened = await until(async () => (await layout()).look === "window");
                await polishNap(300);
                const win = await layout();
                const xtermWin = await sameXterm();
                await shot("bubble-window");
                const clicked2 = await click(BUBBLE);
                const closed = await until(async () => (await layout()).look === "bubble");
                const shut = await layout();
                const clicked3 = await click(BUBBLE);
                const reopened = await until(async () => (await layout()).look === "window");
                await polishNap(300);
                const again = await layout();
                const xtermEnd = await sameXterm();
                rec(
                    name,
                    held &&
                        pressed &&
                        bubbled &&
                        folded.look === "bubble" &&
                        !folded.bar &&
                        folded.bubblePressed !== "true" &&
                        clicked1 &&
                        opened &&
                        windowAt(win) &&
                        win.bubbles === 1 &&
                        win.bubblePressed === "true" &&
                        xtermWin &&
                        // a click on the bubble of an open window folds it, the bubble staying
                        clicked2 &&
                        closed &&
                        shut.look === "bubble" &&
                        !shut.bar &&
                        shut.cell == null &&
                        shut.bubbles === 1 &&
                        shut.bubblePressed !== "true" &&
                        clicked3 &&
                        reopened &&
                        windowAt(again) &&
                        xtermEnd,
                    { folded, win, shut, again, xterm: { win: xtermWin, end: xtermEnd } }
                );
            });

            await run("7d. Fold in the window goes back to the bubble and Dock puts the split back; Dock on a board expanded from its own header only turns the Expand off", async (name) => {
                await stage();
                const held = await rememberXterm();
                await pressFocus();
                await until(inBubbleState);
                await polishNap(500);
                const windowUp = await showWindow("window");
                const foldClicked = await click(FOLD);
                const foldedUp = await until(async () => (await layout()).look === "bubble");
                const afterFold = await layout();
                const xtermFold = await sameXterm();
                const windowUp2 = await showWindow("window");
                const dockClicked = await click(DOCK);
                await until(async () => (await layout()).button === "off");
                await polishNap(500);
                const docked = await layout();
                const xtermDock = await sameXterm();
                // the board expanded from its own header (the Expand alone: the tree and the rail are not touched), then Dock
                await AC.agentPage(
                    h,
                    `const B = await mod("app/view/boards/boardsplitstore.ts");
                    const E = await mod("app/view/boards/boardentries.ts");
                    for (const split of globalStore.get(E.openBoardsAtom).values()) B.setBoardMax(split, true);
                    return true;`
                );
                await until(async () => (await layout()).bubbles === 1);
                const own = await layout();
                const windowUp3 = await showWindow("window");
                const dock2Clicked = await click(DOCK);
                await until(async () => (await layout()).max === false);
                await polishNap(500);
                const ownBack = await layout();
                const xtermOwn = await sameXterm();
                rec(
                    name,
                    held &&
                        windowUp &&
                        foldClicked &&
                        foldedUp &&
                        // Fold is the bubble again, the board still expanded
                        afterFold.look === "bubble" &&
                        !afterFold.bar &&
                        afterFold.bubbles === 1 &&
                        afterFold.max === true &&
                        xtermFold &&
                        windowUp2 &&
                        dockClicked &&
                        // Dock: the split as the second press of 7b leaves it
                        docked.button === "off" &&
                        docked.max === false &&
                        docked.tree === false &&
                        docked.rail === true &&
                        docked.col === 0.5 &&
                        docked.bubbles === 0 &&
                        docked.look === "cell" &&
                        xtermDock &&
                        // the header's own Expand keeps the tree and the rail, and shows the bubble all the same
                        own.max === true &&
                        own.tree === false &&
                        own.rail === true &&
                        own.bubbles === 1 &&
                        windowUp3 &&
                        dock2Clicked &&
                        // nothing was kept: Dock turns the Expand off and leaves the tree and the rail as they were
                        ownBack.max === false &&
                        ownBack.tree === false &&
                        ownBack.rail === true &&
                        ownBack.bubbles === 0 &&
                        ownBack.look === "cell" &&
                        xtermOwn,
                    { afterFold, docked, own, ownBack, xterm: { fold: xtermFold, dock: xtermDock, own: xtermOwn } }
                );
            });

            await run("7e. a file link in the bubble's chat shows a dotted underline at rest and, opened, docks the rail: the board narrows and the window stays left of the rail", async (name) => {
                await stage();
                // the link nothing opened yet (the atom outlives a step, and a run against the live app)
                await AC.agentPage(h, `const P = await mod("app/view/agents/pathlinkstate.ts"); globalStore.set(P.lastOpenedPathAtom, null); return true;`);
                const held = await rememberXterm();
                await pressFocus();
                await until(inBubbleState);
                await polishNap(500);
                const windowUp = await showWindow("window");
                const LINK = `[data-path-link$="bubble-note.md"]`;
                // the link and the plain code beside it, in the agent's Chat
                const links = () =>
                    AC.agentPage(
                        h,
                        `const layer = ${LAYER};
                        const link = layer?.querySelector(${JSON.stringify(LINK)});
                        const plain = [...(layer?.querySelectorAll("code") ?? [])].filter((c) => (c.textContent ?? "").trim() === ${JSON.stringify(PLAIN_CODE)});
                        const style = link ? getComputedStyle(link) : null;
                        return {
                            found: link != null,
                            look: link?.getAttribute("data-path-link-look") ?? null,
                            line: style?.textDecorationLine ?? null,
                            decoration: style?.textDecorationStyle ?? null,
                            text: flat(link),
                            plain: plain.length,
                            // plain code stays plain: no link around it, no look on it (spec decision 5)
                            plainLinked: plain.filter((c) => c.closest("[data-path-link]") != null || c.closest("[data-path-link-look]") != null).length,
                        };`
                    );
                const found = await until(async () => (await links()).found);
                await AC.agentPage(h, `${LAYER}?.querySelector(${JSON.stringify(LINK)})?.scrollIntoView({ block: "center" }); await nap(300); return true;`);
                const rest = await links();
                const beforeOpen = await layout();
                await shot("bubble-link-rest");
                const clicked = await AC.agentPage(
                    h,
                    `const link = ${LAYER}?.querySelector(${JSON.stringify(LINK)});
                    if (!link) return false;
                    link.click();
                    return true;`
                );
                // the click opens the file in the rail (a path nothing holds toasts File not found and leaves it shut)
                const railUp = await until(async () => railOpen(await layout()));
                await polishNap(500);
                const open = await layout();
                const opened = await links();
                await shot("bubble-link-rail");
                await AC.agentPage(h, `const R = await mod("app/view/agents/railstore.ts"); globalStore.set(R.railVisibleAtom, false); return true;`);
                await until(async () => !railOpen(await layout()));
                await polishNap(500);
                const closed = await layout();
                rec(
                    name,
                    held &&
                        windowUp &&
                        found &&
                        rest.look === "rest" &&
                        (rest.line ?? "").includes("underline") &&
                        rest.decoration === "dotted" &&
                        rest.text.includes(NOTE_PATH) &&
                        rest.plain >= 1 &&
                        rest.plainLinked === 0 &&
                        beforeOpen.rail === false &&
                        !railOpen(beforeOpen) &&
                        clicked &&
                        railUp &&
                        open.rail === true &&
                        // the board gave the rail its room; the window and the bubble stayed, left of the rail
                        open.max === true &&
                        open.board != null &&
                        beforeOpen.board != null &&
                        open.board.width < beforeOpen.board.width - 50 &&
                        open.look === "window" &&
                        open.bubbles === 1 &&
                        open.cell != null &&
                        railOpen(open) &&
                        open.cell.right <= open.railBox.left + 1 &&
                        opened.look === "opened" &&
                        // the rail closed: the board has its width back, the bubble stays as it was
                        closed.rail === false &&
                        !railOpen(closed) &&
                        closed.max === true &&
                        closed.bubbles === 1 &&
                        closed.board != null &&
                        closed.content != null &&
                        near(closed.board.width, closed.content.width, 1) &&
                        closed.board.width > open.board.width + 50,
                    { rest, opened, beforeOpen, open, closed }
                );
            });

            await run("7f. a snap layout picked while the board is expanded turns the Expand off: 3 | 7 draws about 0.3 : 0.7, with no bubble", async (name) => {
                await stage();
                await pressFocus();
                await until(inBubbleState);
                await polishNap(500);
                const windowUp = await showWindow("window");
                const expanded = await layout();
                const applied = await AC.agentPage(
                    h,
                    `const L = await mod("app/view/agents/gridlayoutstore.ts");
                    return L.applyGridLayout(agentsModel(), "3-7");`
                );
                await until(async () => (await layout()).max === false);
                await polishNap(500);
                const after = await layout();
                await shot("snap-layout-3-7");
                // the split as the steps after this one find it, as the old 7b left it: tree open, rail shown, the shares even
                await stage();
                await AC.agentPage(h, `delete window.__bubbleXterm; return true;`);
                await polishNap(300);
                const restored = await layout();
                await closeSplit();
                await until(async () => (await layout()).button == null, 5000);
                const gone = await layout();
                rec(
                    name,
                    windowUp &&
                        expanded.max === true &&
                        expanded.bubbles === 1 &&
                        applied === true &&
                        after.max === false &&
                        after.bubbles === 0 &&
                        after.look === "cell" &&
                        Math.abs(after.col - 0.3) < 0.01 &&
                        after.drawn != null &&
                        Math.abs(after.drawn - 0.3) < 0.02 &&
                        restored.tree === false &&
                        restored.rail === true &&
                        restored.col === 0.5 &&
                        // no board split, no button
                        gone.button == null,
                    { expanded, after, restored, gone }
                );
            });

            await run("8. a question a board forwarded draws the chip over your words, with no marker line", async (name) => {
                // Chat alone again, and the three messages the agent's transcript gets: a forward with a selection, one without,
                // and a message of your own
                await closeSplit();
                append(
                    ctx,
                    AC.userText(FORWARD_ON, stamp(ctx)),
                    AC.assistantText("They hold different lifetimes.", stamp(ctx)),
                    AC.userText(FORWARD_OFF, stamp(ctx)),
                    AC.assistantText("That box is the store.", stamp(ctx)),
                    AC.userText("thanks", stamp(ctx)),
                    AC.assistantText("You're welcome.", stamp(ctx))
                );
                // each bubble of yours, with the chip right before it when it has one
                const bubbles = () =>
                    AC.agentPage(
                        h,
                        `return [...(${LAYER}?.querySelectorAll("[data-chat-you]") ?? [])].map((b) => ({
                            text: flat(b),
                            chip: b.previousElementSibling?.matches("[data-chat-board-chip]") ? flat(b.previousElementSibling) : null,
                        }));`
                    );
                const shown = await until(async () => (await bubbles()).some((b) => b.text.includes("thanks")));
                await scrollTo("[data-chat-board-chip]");
                await shot("chip");
                const all = await bubbles();
                const last3 = all.slice(-3);
                const layerText = await AC.agentPage(h, `return flat(${LAYER});`);
                rec(
                    name,
                    shown &&
                        last3.length === 3 &&
                        last3[0].text.includes("why two stores?") &&
                        last3[0].chip === "from wavesrv-startup · on wavesrv, SQLite" &&
                        last3[1].text.includes("what is this box?") &&
                        last3[1].chip === "from wavesrv-startup" &&
                        last3[2].text.includes("thanks") &&
                        last3[2].chip === null &&
                        // the marker line is in the transcript and nowhere on the page
                        !layerText.includes("[From board") &&
                        !last3.some((b) => b.text.includes("From board") || b.text.includes("turn t-fwd")),
                    { shown, last3, markerShown: layerText.includes("[From board") }
                );
            });

            return steps;
        },

        async teardown(h, ctx) {
            await (async () => {
                try {
                    await boardPage(
                        h,
                        `fx.smoke?.root.unmount();
                        fx.smoke?.host.remove();
                        return true;`
                    );
                } catch (e) {
                    console.error(`boards-chat teardown: unmounting the canvas failed: ${e?.message ?? e}`);
                }
            })();
            const step = async (what, fn) => {
                try {
                    await fn();
                } catch (e) {
                    console.error(`boards-chat teardown: ${what} failed: ${e?.message ?? e}`);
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
            await step("close the fixture tabs", () => closeTabs(h, ctx));
            await step("remove the transcript", () => rmSync(ctx.dir, { recursive: true, force: true }));
            await step("restore the keys", () =>
                h.ev(`(() => {
                    for (const [k, v] of Object.entries(${JSON.stringify(ctx.prev ?? {})})) {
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
