// Scenario `boards-chat`: a board in the agent's Chat (docs/superpowers/specs/2026-11-19-kael-boards-design.md, plan
// 2026-11-19-kael-boards.md Tasks 6 and 8): the toast when the drawer draws for an agent you are not looking at, the
// card a turn that ran `wsh board draw` ends in, and the chip a question forwarded from a board wears. Steps 7-7l run on the
// board's stage (docs/superpowers/specs/2026-12-01-board-focus-button-design.md): a board shows alone in the one terminal
// grid, the agents attached to it floating in its corner as bubbles. 7 opens it from the card (its chat is the bubble, its
// window open); 7b reads the bubble's badge (unread count, an asking agent's ?); 7c drags the other agent from the tree onto
// it ("Add as bubble"); 7d checks nothing drags a board (no tree-row drag, no zone over the board for a board); 7e folds and
// reopens a window; 7e1 opens the model menu's Effort submenu in a window (whole, past the window's edge); 7f clicks a file link in an open window (a dotted underline at rest, the rail docked beside the board);
// 7e2 drags on the canvas (the window stays open), picks a drawing (centred in the canvas left of the window), and shows the
// window as a split column beside the board; 7g Docks (the agent shows alone, the board keeps its other bubble); 7h drags a board over an agent's cell (no zone); 7i
// opens the board from its tree row (one remaining bubble) and focuses that bubble from the tree; 7j opens it with no
// bubble (the + alone, no agent header); 7k presses + (a draft window opens and nothing launches; a fold keeps its text on
// a dotted +; Enter sends it, and a stubbed launch becomes a bubble whose window takes the draft's place); 7l opens the
// snap layouts from the layout button of a plain two-agent split and picks 3 | 7. Each step reads the agent cell's xterm node
// ([data-agent-terminal] .xterm) before and after where it can: the cell is restyled in place, never re-parented, so the
// node is the same one. Step 6b presses the card's Undo ([data-chat-board-undo]), which takes the board's latest drawn turn
// back; 6c has the agent draw on the same board again, live, and reads that only the newest card of the board offers Undo
// (the older one keeps its name, facts and Open).
//
//   stage        [data-board-stage="<project>/<board id>"] the board in front, the grid's one visible cell (its drop overlay is
//                [data-agent-drop-overlay="board:<project>/<board id>"], whose one zone reads "Add as bubble");
//                [data-agent-grid-count] is 1 on it
//   bubble       [data-chat-bubble="<agent id>"] in [data-chat-bubbles] in the grid's corner, [aria-pressed] while its window is
//                open, with [data-bubble-state] (the agent's shown state) and [data-bubble-badge="unread|asking"]; the + after
//                the last is [data-bubble-new]
//   agent cell   [data-agent-terminal="<agent id>"][data-cell-look="cell|bubble|window|column"]; a window's bar is
//                [data-bubble-window-bar] with [data-bubble-split="window|column"] (Split / Float), [aria-label="Dock: show
//                the agent alone"] and [aria-label="Fold to bubble"]; a window draws no [data-chat-skim-toggle] or
//                [data-chat-focus-read-toggle]; the canvas the drag runs on is [data-board-canvas-area]
//   Jarvis       [data-app-jarvis="rail"] in the agent rail's [data-rail-jarvis-slot] while a board shows ("app-bar" with no rail)
//   file link    [data-path-link][data-path-link-look="rest|opened"] (inline code in Chat that opens a file)
//
//   board card   [data-chat-board="<board id>"] at the end of its turn's [data-chat-agent] group, with [data-chat-board-name],
//                [data-chat-board-facts] (`9 shapes`, then ` · drawing…` while the drawer answers the agent's last
//                request), [data-chat-board-undo] (on the board's newest card only, while its latest drawn turn can be taken
//                back) and [data-chat-board-open];
//                [data-chat-board-drawing] while it draws
//   forward chip [data-chat-board-chip] right before the [data-chat-you] bubble of a forwarded question
//
// Two fixture claude agents over real tabs (no controller, so nothing runs) and a mock roster for them; the first has a
// transcript the steps read as Chat. A third real tab waits for step 7k: the draft's send there starts an agent, and a real launch
// would run Claude, so the page's launch commands (the workspace's CreateTab, SetMeta on the new tab, the harness sync) are
// stubbed to hand out that tab untouched, which joins the roster when the step says it reported in. The board commands are
// stubbed in the page (boards-fixtures.mjs): no real drawer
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
// the day the storage nudge last toasted (frontend/app/view/agents/storagenudge.tsx NUDGE_DAY_KEY): a scan that finishes
// on a machine with more than storage:nudgegb to clean toasts once a day, at any point of the run, so arrange marks today as
// shown and teardown puts the key back
const NUDGE_DAY_KEY = "storage.nudge.lastday";
const AFTER_DRAW = "Added the auth key step to the picture.";
// what the agent says after a later turn that draws on the same board (step 6c appends it live)
const LATER_DRAW = "The token store is on the picture too.";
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
    // with the open boards and the bubbles attached to them (board.bubbles, which the drag, Dock and + steps write), the shares
    // the snap layout step changes, the tree and rail state, and the unread counts the bubble's badge step marks
    const LS_KEYS = [
        GRID_KEY,
        "agent.chatmode",
        "agent.openboards",
        "board.bubbles",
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
    // (the badge step stages an asking one, the way scenarios-chat-steps.mjs does: the roster says asking, blocked for a
    // while). `fresh` adds the third tab, the agent the + (step 7j) starts: it joins the roster once the stubbed launch ran
    const rosterRows = (ctx, state = "idle", fresh = false) =>
        [ctx.agent, ctx.other, ...(fresh ? [ctx.fresh] : [])].map((tab, i) => ({
            project: PROJECT,
            task: "",
            agent: "claude",
            model: "opus",
            state: i === 0 ? state : "idle",
            ...(i === 0 && state === "asking" ? { blockedMs: 20_000 } : {}),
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
            const ctx = { prev: {}, dir: mkdtempSync(join(tmpdir(), "verify-boards-chat-")) };
            let at = "reading the keys";
            try {
                for (const k of LS_KEYS) ctx.prev[k] = await h.ev(`localStorage.getItem(${JSON.stringify(k)})`);

                // today's storage nudge counts as shown, before the reload below brings the page (and its scan) back: the toast
                // is not the board's, and step 3 fails on any toast. The day is written the way the nudge reads it (dayKey, from
                // the page's own storagemodel), and what the key held goes back in teardown
                at = "marking the storage nudge as shown";
                ctx.nudge = { prev: await h.ev(`localStorage.getItem(${JSON.stringify(NUDGE_DAY_KEY)})`) };
                await AC.agentPage(
                    h,
                    `const { dayKey } = await mod("app/view/agents/storagemodel.ts");
                    localStorage.setItem(${JSON.stringify(NUDGE_DAY_KEY)}, dayKey(Date.now()));
                    return true;`
                );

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
                // the other agent's folder (cmd:cwd) is where the + starts a new agent once the board's reader is this one: the
                // fixture has no project registered, so the board's chat is the folder's only source (newAgentFolder)
                ctx.other = await makeTab(h, ctx, { label: `${PROJECT}-2`, blockMeta: { view: "term", "cmd:cwd": ctx.dir } });
                // the tab the stubbed launch of step 7j hands out: a real tab (no controller, so nothing runs), in no roster until
                // that step puts it there
                ctx.fresh = await makeTab(h, ctx, { label: `${PROJECT}-3`, blockMeta: { view: "term" } });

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

                // a toast already up (a scan that finished before the mark, or while the tabs were made) is taken down, so
                // step 1 starts with none and step 2's first Open button is the drawer's
                at = "taking down the toasts on screen";
                await AC.agentPage(
                    h,
                    `const N = await mod("app/cockpit/notificationstore.ts");
                    for (const t of globalStore.get(N.toastsAtom)) N.dismissToast(t.id);
                    await until(() => document.querySelectorAll(${JSON.stringify(TOAST)}).length === 0);
                    return true;`
                );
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
            // the first agent's cell and its xterm node, which the steps on the stage keep to see it survive: still in the document,
            // and the one the cell holds now (the cell is restyled in place, never re-parented)
            const CELL = `[data-agent-terminal="${A}"]`;
            const XTERM = `${CELL} .xterm`;
            const rememberXterm = () =>
                AC.agentPage(h, `const el = document.querySelector(${JSON.stringify(XTERM)}); window.__bubbleXterm = el; return el != null;`);
            const sameXterm = () =>
                AC.agentPage(
                    h,
                    `const el = window.__bubbleXterm;
                    return el != null && el.isConnected && el === document.querySelector(${JSON.stringify(XTERM)});`
                );
            // the board in front: its key, the cell id the overlay over it is named by, and what the page shows of the stage
            const STAGE_KEY = `${PROJECT}/${BOARD_ID}`;
            const BOARD_CELL_ID = `board:${STAGE_KEY}`;
            // the open board, the agent focus and the stage as the stores and the page hold them: `stage` is the board in front
            // (its wrapper, [data-board-stage]), `cells` the board's canvases drawn in it, `count` the grid's visible cells (the
            // board alone is 1), `agentCells` the agents drawn as a cell of the grid (none while a board stands alone), `bubbles`
            // the bubbles drawn in the corner, in order, and `look` the first agent's cell look
            const state = () =>
                AC.agentPage(
                    h,
                    `const model = agentsModel();
                    const drawn = (el) => el != null && el.getClientRects().length > 0 && el.getBoundingClientRect().width > 0;
                    const grid = document.querySelector("[data-agent-grid]");
                    const cell = document.querySelector(${JSON.stringify(CELL)});
                    return {
                        split: ([...globalStore.get((await mod("app/view/boards/boardentries.ts")).openBoardsAtom).values()][0] ?? null),
                        focus: globalStore.get(model.focusIdAtom),
                        surface: globalStore.get(model.surfaceAtom),
                        chat: window.__arcChatMode?.get(${JSON.stringify(A)}) ?? null,
                        stage: document.querySelector("[data-board-stage]")?.getAttribute("data-board-stage") ?? null,
                        cells: [...document.querySelectorAll("[data-board-stage] [data-board-cell]")].filter(drawn).length,
                        count: grid?.getAttribute("data-agent-grid-count") ?? null,
                        agentCells: [...document.querySelectorAll('[data-agent-terminal][data-cell-look="cell"]')].filter(drawn).length,
                        bubbles: [...document.querySelectorAll("[data-chat-bubbles] [data-chat-bubble]")].map((b) => b.getAttribute("data-chat-bubble")),
                        look: cell?.getAttribute("data-cell-look") ?? null,
                    };`
                );
            // the agents attached to each board, as board.bubbles holds them
            const attached = () =>
                AC.agentPage(h, `const S = await mod("app/view/boards/boardbubblesstore.ts"); return globalStore.get(S.boardBubblesAtom);`);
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
            await run("1. a drawn request toasts The drawer drew on <board>, with Open; the board's own box, which only you drew, stays loose", async (name) => {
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
                // not a shape. The drawer never drew on this board before (its talk has no drawn turn), so the box is the
                // user's own: it stays loose, never wrapped as Earlier drawings, and the answer is drawing 1
                const shapes = (file?.elements ?? []).filter((e) => e.type !== "frame" && !(e.type === "text" && e.containerId != null));
                const drawings = (file?.elements ?? []).filter((e) => e.type === "frame" && !e.isDeleted).map((e) => e.customData?.arcDrawing);
                const userBox = (file?.elements ?? []).find((e) => e.id === "user-box");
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
                        drawings.join() === "1" &&
                        userBox != null &&
                        userBox.frameId == null &&
                        texts.includes("wavesrv") &&
                        texts.includes("SQLite") &&
                        texts.includes("my note"),
                    { toast, acks, saves: saves.map((s) => s.baserev), shapes: shapes.length, drawings, userBoxFrame: userBox?.frameId, texts, fileRev: file?.rev }
                );
            });

            // --- 2. Open: the agent is focused on the Agent surface and the board shows alone on the stage ---
            await run("2. Open focuses the agent on the Agent surface and shows its board alone on the stage, the agent a bubble", async (name) => {
                const before = await state();
                const clicked = await h.ev(`(() => {
                    const open = document.querySelector(${JSON.stringify(TOAST_ACTION)});
                    if (!open) return false;
                    open.click();
                    return true;
                })()`);
                await until(async () => (await state()).stage === STAGE_KEY && (await state()).cells === 1);
                const after = await state();
                await shot("opened");
                rec(
                    name,
                    clicked &&
                        before.stage == null &&
                        before.split == null &&
                        before.focus === ctx.other.tabId &&
                        after.focus === A &&
                        after.surface === "agent" &&
                        after.chat === "chat" &&
                        after.split?.project === PROJECT &&
                        after.split?.boardId === BOARD_ID &&
                        // the board stands alone on the stage: the grid's one visible cell, no agent beside it, the board's chat
                        // (the toast's tab) its one bubble
                        after.stage === STAGE_KEY &&
                        after.cells === 1 &&
                        after.count === "1" &&
                        after.agentCells === 0 &&
                        after.bubbles.length === 1 &&
                        after.bubbles[0] === A,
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
                // baselines come after the canvas's own save on opening (it wraps a frameless board the drawer drew on in
                // Earlier drawings and saves once; this one has frames from the answers above, and the wait for the fonts is long past it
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
                            undo: c.querySelector("[data-chat-board-undo]") != null,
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

            await run("6c. an older turn's card of the same board offers no Undo; only the newest card does", async (name) => {
                const ids = nine.map((e) => e.id);
                const agent = { tabid: A, title: AGENT_TITLE };
                const drawn = () => [requestTurn("t-card-1", { state: "answered", answeredts: Date.now() - 5_000, added: 9, shapeids: ids })];
                // the board as step 6b found it, with its drawn turn's landing kept for Undo again (6b used the snapshot up)
                await putBoard(h, { id: BOARD_ID, name: BOARD_NAME, project: PROJECT, agent, turns: drawn(), elements: nine });
                await putUndo(h, BOARD_ID, "t-card-1", { added: ids.map((id) => ({ id, version: 1 })), changed: [] });
                // the turn that drew on the board first, with your messages after it: the board's only card, so its newest
                const alone = await until(async () => {
                    const list = await cards();
                    return list.length === 1 && list[0].undo && list[0].turn.includes(AFTER_DRAW);
                });
                // the agent draws on the same board again, live: a later turn, with your message before it. The first turn's
                // element was drawn with its Undo, and is neither the last item nor the one before it, so only a keep that
                // counts the newer card as a change redraws it
                append(
                    ctx,
                    AC.userText("add the token store too", stamp(ctx)),
                    AC.toolUse(
                        "toolu_board_4",
                        "Bash",
                        { command: `wsh board draw --board ${BOARD_NAME} --ask "add the token store"`, description: "Draw it on the board" },
                        stamp(ctx)
                    ),
                    AC.toolResult("toolu_board_4", DRAWN_1, stamp(ctx)),
                    AC.assistantText(LATER_DRAW, stamp(ctx))
                );
                const twoCards = await until(async () => (await cards()).length === 2);
                // the older card gives up its Undo, the newer one has it (the button leaves on a short exit, so wait for it)
                const settled = await until(async () => {
                    const list = await cards();
                    return list.length === 2 && !list[0].undo && list[1].undo;
                });
                await scrollTo("[data-chat-board]");
                await shot("card-older-no-undo");
                const list = await cards();
                const [older, newer] = list;
                // the only Undo button in the conversation is the newest card's
                const undoButtons = await AC.agentPage(h, `return ${LAYER}?.querySelectorAll("[data-chat-board-undo]").length ?? 0;`);
                // the board as the steps after this one find it: its drawn turn, no snapshot
                await putBoard(h, { id: BOARD_ID, name: BOARD_NAME, project: PROJECT, agent, turns: drawn(), elements: nine });
                await until(async () => (await cards()).every((c) => c.facts === "9 shapes" && !c.undo));
                rec(
                    name,
                    alone &&
                        twoCards &&
                        settled &&
                        older?.id === BOARD_ID &&
                        newer?.id === BOARD_ID &&
                        older.turn.includes(AFTER_DRAW) &&
                        !older.turn.includes(LATER_DRAW) &&
                        newer.turn.includes(LATER_DRAW) &&
                        // the older card keeps the name, the facts and Open
                        older.name === BOARD_NAME &&
                        older.facts === "9 shapes" &&
                        older.open === "Open" &&
                        !older.undo &&
                        newer.undo &&
                        undoButtons === 1,
                    { alone, twoCards, settled, undoButtons, list: list.map((c) => ({ ...c, turn: c.turn.slice(-60) })) }
                );
            });

            await run("7. Open on the card shows the board alone on the stage, its chat a folded bubble and the right panel closed", async (name) => {
                await closeSplit();
                const before = await state();
                // the agent's xterm node as the board's absence leaves it: the stage must not remount it
                const held = await rememberXterm();
                const clicked = await AC.agentPage(
                    h,
                    `const open = ${LAYER}?.querySelector("[data-chat-board-open]");
                    if (!open) return false;
                    open.click();
                    return true;`
                );
                // the focus moves onto the board's bubble, but a board coming on the stage opens with its chats folded
                await until(async () => {
                    const s = await state();
                    return s.stage === STAGE_KEY && s.cells === 1 && s.look === "bubble";
                });
                const railShut = await AC.agentPage(
                    h,
                    `const R = await mod("app/view/agents/railstore.ts");
                    return globalStore.get(R.railVisibleAtom) === false;`
                );
                const after = await state();
                const xterm = await sameXterm();
                await shot("card-opened");
                rec(
                    name,
                    clicked &&
                        held &&
                        before.stage == null &&
                        before.split == null &&
                        before.agentCells === 1 &&
                        before.bubbles.length === 0 &&
                        after.focus === A &&
                        after.surface === "agent" &&
                        after.chat === "chat" &&
                        after.split?.project === PROJECT &&
                        after.split?.boardId === BOARD_ID &&
                        // the board alone on the stage, the grid's one visible cell; its chat is the one bubble, folded, and the
                        // right panel closed
                        after.stage === STAGE_KEY &&
                        after.cells === 1 &&
                        after.count === "1" &&
                        after.agentCells === 0 &&
                        after.bubbles.length === 1 &&
                        after.bubbles[0] === A &&
                        after.look === "bubble" &&
                        railShut &&
                        xterm,
                    { clicked, before, after, xterm, railShut }
                );
            });

            // --- 7b-7l. the board on the stage (docs/superpowers/specs/2026-12-01-board-focus-button-design.md): the board is the
            // one terminal grid's only visible cell and the agents attached to it are bubbles in its corner; a bubble opens the
            // agent's cell as a window over the board, at a fixed size. The cell is the one grid child all along, never
            // re-parented, so its xterm node is the same one at every look (checked in each step) ---
            const BUBBLE = "[data-chat-bubble]";
            const FOLD = '[data-bubble-window-bar] [aria-label="Fold to bubble"]';
            const DOCK = '[data-bubble-window-bar] [aria-label="Dock: show the agent alone"]';
            const BUBBLE_OF = (id) => `[data-chat-bubble="${id}"]`;
            const NEW_BUBBLE = "[data-bubble-new]";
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
            // the layout the stage and the bubbles change, as the stores and the page hold it; `id` is the agent whose cell and
            // bubble it reads (the first agent's by default)
            const layout = (id = A) =>
                AC.agentPage(
                    h,
                    `${GEOM}
                    const B = await mod("app/view/boards/boardsplitstore.ts");
                    const R = await mod("app/view/agents/railstore.ts");
                    const G = await mod("app/view/agents/gridstore.ts");
                    const S = await mod("app/view/agents/gridsash.tsx");
                    const project = globalStore.get(G.projectGridsAtom).project ?? "";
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
                    const stage = document.querySelector("[data-board-stage]");
                    const cell = document.querySelector('[data-agent-terminal="' + ${JSON.stringify(id)} + '"]');
                    const bubbles = [...document.querySelectorAll(${JSON.stringify(BUBBLE)})].filter(drawn);
                    const mine = document.querySelector('[data-chat-bubble="' + ${JSON.stringify(id)} + '"]');
                    const aside = document.querySelector(${JSON.stringify(RAIL_ASIDE)});
                    return {
                        stage: stage?.getAttribute("data-board-stage") ?? null,
                        tree: globalStore.get(B.treeFoldedAtom),
                        rail: globalStore.get(R.railVisibleAtom),
                        col: S.sizesOf(globalStore.get(S.gridSizesAtom), project).col,
                        // the first column's share of the two columns as laid out
                        drawn: cols.length >= 2 ? Math.round((cols[0] / (cols[0] + cols[1])) * 100) / 100 : null,
                        grid: box,
                        content,
                        // the board on the stage (null while no board is in front)
                        board: drawn(stage) ? rect(stage) : null,
                        // the agent's cell: a box only while drawn (a cell folded to the bubble is display: none)
                        cell: drawn(cell) ? rect(cell) : null,
                        look: cell?.getAttribute("data-cell-look") ?? null,
                        // a motion of the cell's own still running (the window's bubble-window-in, a pending one too)
                        moving: cell != null && cell.getAnimations().length > 0,
                        bar: drawn(cell?.querySelector("[data-bubble-window-bar]")),
                        bubbles: bubbles.length,
                        bubblePressed: mine?.getAttribute("aria-pressed") ?? null,
                        bubbleState: mine?.querySelector("[data-bubble-state]")?.getAttribute("data-bubble-state") ?? null,
                        railBox: drawn(aside) ? rect(aside) : null,
                        // Jarvis's button while a board shows: "rail" at the rail's foot, "app-bar" beside Sidecar
                        jarvis: document.querySelector("[data-app-jarvis]")?.getAttribute("data-app-jarvis") ?? null,
                        jarvisInRail: aside?.querySelector("[data-rail-jarvis-slot] [data-app-jarvis]") != null,
                        // an open window draws neither Chat's Skim nor its Focus read toggle, in its bar or its corner
                        chatToggles: drawn(cell?.querySelector("[data-chat-skim-toggle], [data-chat-spotlight-toggle], [data-chat-focus-read-toggle]")),
                    };`
                );
            const click = (sel) =>
                AC.agentPage(
                    h,
                    `const el = document.querySelector(${JSON.stringify(sel)});
                    if (!el) return false;
                    el.click();
                    return true;`
                );
            // a known start: tree open, the rail shown or not, the shares even, no window open
            const tidy = (rail = true) =>
                AC.agentPage(
                    h,
                    `const B = await mod("app/view/boards/boardsplitstore.ts");
                    const R = await mod("app/view/agents/railstore.ts");
                    const G = await mod("app/view/agents/gridstore.ts");
                    const S = await mod("app/view/agents/gridsash.tsx");
                    const O = await mod("app/view/agents/chatbubblestore.ts");
                    globalStore.set(O.bubbleOpenAtom, new Set());
                    globalStore.set(O.bubbleSplitAtom, false);
                    globalStore.set(B.treeFoldedAtom, false);
                    globalStore.set(R.railVisibleAtom, ${rail});
                    globalStore.set(S.gridSizesAtom, globalStore.get(G.projectGridsAtom).project ?? "", { col: 0.5, row: 0.5 });
                    return true;`
                );
            // the board on the stage with the first agent in focus and its window open, the way the card's Open leaves it, from
            // wherever the step before left the app: a board not in front is opened through the opener every caller shares
            // (openBoard, with no tie: the first agent is its bubble already), then the first agent is focused, which shows its
            // board (a bubble in focus) and opens its window when the focus moved
            const openStage = async () => {
                if ((await state()).stage !== STAGE_KEY) {
                    await AC.agentPage(
                        h,
                        `const B = await mod("app/view/boards/boardsplitstore.ts");
                        B.openBoard(agentsModel(), undefined, ${JSON.stringify(PROJECT)}, ${JSON.stringify(BOARD_ID)});
                        return true;`
                    );
                }
                await AC.focusAgent(h, A);
                const there = await until(async () => {
                    const s = await state();
                    return s.stage === STAGE_KEY && s.cells === 1 && s.look !== "cell";
                });
                return there && (await showWindow("window"));
            };
            // the layout once the open window's cell box holds still: two reads about 100 ms apart give the same box (rect rounds
            // to 0.1 px) and no motion of the cell's own is running. A window opens with bubble-window-in (0.28 s, from scale
            // 0.94), which can start well after its look turned "window", so a fixed nap raced it: 7e read the window at
            // 381.2 x 571.8, 0.953 of 400 x 600, 300 ms after. A cell drawn at neither read is still too (a folded one). Past
            // the deadline the last read comes back as it is, so the step's own check says what it saw
            const settledLayout = async (id = A) => {
                let last = null;
                await until(async () => {
                    const first = await layout(id);
                    await polishNap(100);
                    last = await layout(id);
                    return !first.moving && !last.moving && ((first.cell == null && last.cell == null) || boxIs(first.cell, last.cell, 0));
                });
                return last;
            };
            // an agent's window open or folded, the way a person does it: a click on its bubble when it is not so already. An open
            // window (or column) is read once its open motion has ended; a folded one has no box, so a nap does
            const showWindow = async (want, id = A) => {
                if ((await layout(id)).look !== want) {
                    await click(BUBBLE_OF(id));
                }
                const there = await until(async () => (await layout(id)).look === want, 5000);
                if (want === "bubble") {
                    await polishNap(300);
                } else {
                    await settledLayout(id);
                }
                return there;
            };
            // a drag of an agent's tree row onto an overlay, as scenarios.mjs gridDrag does it: dragstart on the row, then dragenter,
            // dragover and drop on the overlay the target mounts (it exists only while an agent is dragged). The point is off the
            // overlay's centre on purpose, since a board's one zone covers the whole cell. `zone` and `zones` are what the overlay
            // said once hovered, `label` its text
            const dragRow = (source, target) =>
                h.ev(`(async () => {
                    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
                    const until = async (read, tries) => {
                        let v = read();
                        for (let i = 0; i < tries && !v; i++) {
                            await wait(50);
                            v = read();
                        }
                        return v;
                    };
                    const atRest = document.querySelectorAll("[data-agent-drop-overlay]").length;
                    const src = document.querySelector(${JSON.stringify(`[data-agent-row="${source}"]`)});
                    if (!src) return { ok: false, why: "no drag source", atRest };
                    const dt = new DataTransfer();
                    const fire = (el, type, x, y) =>
                        el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt, clientX: x ?? 0, clientY: y ?? 0 }));
                    fire(src, "dragstart");
                    // the app writes its drag atom a tick after dragstart, so the overlay it mounts is polled for
                    const ov = await until(() => document.querySelector(${JSON.stringify(`[data-agent-drop-overlay="${target}"]`)}), 60);
                    if (!ov) {
                        const seen = [...document.querySelectorAll("[data-agent-drop-overlay]")].map((o) => o.getAttribute("data-agent-drop-overlay"));
                        fire(src, "dragend");
                        return { ok: false, why: "no drop overlay over the target", atRest, seen };
                    }
                    const r = ov.getBoundingClientRect();
                    const x = r.left + r.width * 0.9;
                    const y = r.top + r.height * 0.1;
                    fire(ov, "dragenter", x, y);
                    fire(ov, "dragover", x, y);
                    const zone = await until(() => ov.getAttribute("data-drop-zone"), 20);
                    const zones = ov.getAttribute("data-drop-zones");
                    const label = (ov.textContent ?? "").replace(/\\s+/g, " ").trim();
                    fire(ov, "drop", x, y);
                    fire(src, "dragend");
                    await wait(150);
                    // the drop ends the drag, which takes every overlay down
                    return { ok: true, zone, zones, label, atRest, left: document.querySelectorAll("[data-agent-drop-overlay]").length };
                })()`);
            // a drag in progress, named by the dragged id (a board's cell id for a board: nothing starts such a drag any more, so
            // the drag atom a drag source would set is set here; null ends it), and the overlays it mounts: the cell each is over
            // and the zones it offers. No overlay for a cell means that cell offers no zone
            const dragging = (id) =>
                AC.agentPage(
                    h,
                    `const D = await mod("app/view/agents/agentdragstore.ts");
                    globalStore.set(D.agentDragAtom, ${id == null ? "null" : JSON.stringify({ id })});
                    await nap(300);
                    return [...document.querySelectorAll("[data-agent-drop-overlay]")].map((o) => ({
                        over: o.getAttribute("data-agent-drop-overlay"),
                        zones: o.getAttribute("data-drop-zones"),
                    }));`
                );
            // the window's place: 400 wide, no taller than 600, its bottom 16 px above the grid's and its right edge 72 px
            // left of it (left of the bubble column), all inside the board's area and not in the agent's old track
            const windowAt = (l) =>
                l.look === "window" &&
                l.bar &&
                l.cell != null &&
                l.board != null &&
                l.grid != null &&
                near(l.cell.width, 400, 2) &&
                l.cell.height > 100 &&
                l.cell.height <= 601 &&
                near(l.cell.bottom, l.grid.bottom - 16, 2) &&
                near(l.cell.right, l.grid.right - 72, 2) &&
                l.cell.left >= l.board.left - 1 &&
                l.cell.top >= l.board.top - 1 &&
                l.cell.right <= l.board.right + 1 &&
                l.cell.bottom <= l.board.bottom + 1;

            await run("7b. the bubble wears the agent's unread count, then an asking agent's ? in its place, with the state dot following the roster", async (name) => {
                await tidy();
                await openStage();
                // the window folded: the bubble is what the step looks at
                await showWindow("bubble");
                const held = await rememberXterm();
                const on = await layout();
                await shot("board-bubble");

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

                const xterm = await sameXterm();
                rec(
                    name,
                    held &&
                        // the board alone over the whole grid, the agent's cell folded to its bubble under it
                        boxIs(on.board, on.content, 1) &&
                        on.stage === STAGE_KEY &&
                        on.bubbles === 1 &&
                        on.bubbleState === "idle" &&
                        on.look === "bubble" &&
                        on.cell == null &&
                        // the badge: the count, then the asking ? alone in its place
                        unreadShown &&
                        unread.badges.length === 1 &&
                        unread.badges[0].kind === "unread" &&
                        askShown &&
                        asking.badges.length === 1 &&
                        asking.badges[0].kind === "asking" &&
                        // the roster as it was: the dot idle again, no asking badge
                        settled &&
                        xterm,
                    { on, xterm, unread, asking, settled }
                );
            });

            // --- an agent dropped on the board becomes its bubble (docs/superpowers/specs/2026-12-01-board-focus-button-design.md
            // point 1): the other fixture agent's tree row is dragged onto the board on the stage ---
            await run("7c. dragging the other agent from the tree onto the board shows the Add as bubble zone and makes it a second bubble, the board still alone", async (name) => {
                await tidy();
                await openStage();
                const held = await rememberXterm();
                const before = await state();
                const stored0 = await attached();
                const takeOvers = (await boardCalls(h, "BoardTakeOverCommand")).length;
                const drop = await dragRow(ctx.other.tabId, BOARD_CELL_ID);
                const two = await until(async () => (await state()).bubbles.length === 2);
                // the board reads the chat that was added last: the drop's reader sync moved it to the dropped agent
                const moved = await until(async () => (await boardCalls(h, "BoardTakeOverCommand")).length === takeOvers + 1);
                await polishNap(300);
                const after = await state();
                const stored = await attached();
                const calls = await boardCalls(h, "BoardTakeOverCommand");
                const xterm = await sameXterm();
                await shot("dropped-bubble");
                rec(
                    name,
                    held &&
                        drop.ok === true &&
                        // no overlay before the drag, the one zone over the whole cell while hovered, none left after the drop
                        drop.atRest === 0 &&
                        drop.zone === "center" &&
                        drop.zones === "center" &&
                        drop.label === "Add as bubble" &&
                        drop.left === 0 &&
                        two &&
                        // the first bubble, then the dropped one; nothing else moved: the focus, the board, the open window
                        JSON.stringify(after.bubbles) === JSON.stringify([A, ctx.other.tabId]) &&
                        JSON.stringify(stored[STAGE_KEY]) === JSON.stringify([A, ctx.other.tabId]) &&
                        JSON.stringify(stored0[STAGE_KEY]) === JSON.stringify([A]) &&
                        before.focus === A &&
                        after.focus === A &&
                        after.stage === STAGE_KEY &&
                        after.cells === 1 &&
                        after.count === "1" &&
                        after.agentCells === 0 &&
                        after.look === "window" &&
                        moved &&
                        calls.at(-1)?.tabid === ctx.other.tabId &&
                        calls.at(-1)?.boardid === BOARD_ID &&
                        xterm,
                    { drop, before, after, stored0, stored, calls: calls.slice(takeOvers), xterm }
                );
            });

            // --- nothing drags a board: the tree's board row is no drag source, and a board dragged over a cell offers no zone ---
            await run("7d. the board's tree row cannot be dragged, and a board dragged over the board offers no zone while an agent does", async (name) => {
                await openStage();
                const row = await AC.agentPage(
                    h,
                    `const row = document.querySelector(${JSON.stringify(`[data-tree-board="${BOARD_ID}"]`)});
                    return row == null ? null : { draggable: row.draggable, attribute: row.getAttribute("draggable"), onDragStart: row.getAttribute("ondragstart") };`
                );
                // a board dragged, named by its cell: no overlay at all, over the board itself or anything else
                const boardOver = await dragging(BOARD_CELL_ID);
                await shot("board-drag-no-zone");
                // the control: an agent dragged the same way is offered the board's one zone, so the empty list above is the board's
                const agentOver = await dragging(ctx.other.tabId);
                await dragging(null);
                const gone = await AC.agentPage(h, `return document.querySelectorAll("[data-agent-drop-overlay]").length;`);
                rec(
                    name,
                    row != null &&
                        row.draggable === false &&
                        row.attribute == null &&
                        boardOver.length === 0 &&
                        agentOver.length === 1 &&
                        agentOver[0].over === BOARD_CELL_ID &&
                        agentOver[0].zones === "center" &&
                        gone === 0,
                    { row, boardOver, agentOver, gone }
                );
            });

            await run("7e. a click on a bubble opens the agent's chat as a window over the board, 400 wide in the board's corner left of the bubbles; Fold and a second click close it, and a click reopens it", async (name) => {
                await tidy();
                await openStage();
                const held = await rememberXterm();
                // the window folded first: the click below is the one that opens it
                await click(FOLD);
                const bubbled = await until(async () => (await layout()).look === "bubble");
                await polishNap(300);
                const folded = await layout();
                const clicked1 = await click(BUBBLE_OF(A));
                const opened = await until(async () => (await layout()).look === "window");
                const win = await settledLayout();
                const xtermWin = await sameXterm();
                await shot("bubble-window");
                // Fold in the bar: the window shrinks back into the bubble, which stays with its window closed
                const foldClicked = await click(FOLD);
                const foldedUp = await until(async () => (await layout()).look === "bubble");
                const afterFold = await layout();
                const xtermFold = await sameXterm();
                await shot("bubble-folded");
                // a click on the bubble opens it again; a second click on the open one folds it too
                const clicked2 = await click(BUBBLE_OF(A));
                const reopened = await until(async () => (await layout()).look === "window");
                const again = await settledLayout();
                const clicked3 = await click(BUBBLE_OF(A));
                const closed = await until(async () => (await layout()).look === "bubble");
                const shut = await layout();
                const xtermEnd = await sameXterm();
                rec(
                    name,
                    held &&
                        bubbled &&
                        folded.look === "bubble" &&
                        !folded.bar &&
                        folded.bubblePressed !== "true" &&
                        clicked1 &&
                        opened &&
                        // the window: 400 wide in the board's corner, over the stage's board, whose own box did not move
                        windowAt(win) &&
                        // no Skim or Focus read toggle, and Jarvis at the rail's foot, out of the board's corner
                        !win.chatToggles &&
                        win.jarvis === "rail" &&
                        win.jarvisInRail &&
                        win.stage === STAGE_KEY &&
                        win.bubbles === 2 &&
                        win.bubblePressed === "true" &&
                        boxIs(win.board, win.content, 1) &&
                        xtermWin &&
                        foldClicked &&
                        foldedUp &&
                        afterFold.look === "bubble" &&
                        !afterFold.bar &&
                        afterFold.cell == null &&
                        afterFold.bubbles === 2 &&
                        afterFold.bubblePressed !== "true" &&
                        xtermFold &&
                        clicked2 &&
                        reopened &&
                        windowAt(again) &&
                        clicked3 &&
                        closed &&
                        shut.look === "bubble" &&
                        !shut.bar &&
                        shut.cell == null &&
                        shut.bubblePressed !== "true" &&
                        xtermEnd,
                    { folded, win, afterFold, again, shut, xterm: { win: xtermWin, fold: xtermFold, end: xtermEnd } }
                );
            });

            // The footer's menus are drawn into the body (chatfooter.tsx ChipMenu): a submenu opens to the menu's left, past the
            // 400 px window's edge, and the window's overflow-hidden cut it off there while it was drawn inside the window.
            await run("7e1. in an open window the model menu's Effort submenu shows whole: it reaches past the window's left edge, uncut, and a second click on the chip closes the menu", async (name) => {
                await tidy();
                const opened = await openStage();
                const chip = `[data-agent-terminal="${A}"] [data-chat-model]`;
                const chipShown = await until(async () => AC.agentPage(h, `return !!document.querySelector(${JSON.stringify(chip)});`));
                const clicked = await click(chip);
                const menuUp = await until(async () => AC.agentPage(h, `return !!document.querySelector('[role="menu"][aria-label="Model"]');`));
                const row = await AC.agentPage(
                    h,
                    `const r = document.querySelector('[data-opens-sub="effort"]')?.getBoundingClientRect();
                    return r == null ? null : { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };`
                );
                if (row != null) {
                    await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: row.x, y: row.y });
                }
                const subUp = await until(async () => AC.agentPage(h, `return !!document.querySelector('[role="menu"][aria-label="Effort"]');`));
                await polishNap(400);
                const geo = await AC.agentPage(
                    h,
                    `${GEOM}
                    const cell = document.querySelector('[data-agent-terminal="' + ${JSON.stringify(A)} + '"]');
                    const sub = document.querySelector('[role="menu"][aria-label="Effort"]')?.parentElement;
                    const s = rect(sub);
                    const w = rect(cell);
                    if (s == null || w == null) return null;
                    // what is drawn at the submenu's left part and at its far corner: the submenu itself when nothing cuts it
                    const at = (x, y) => sub.contains(document.elementFromPoint(x, y));
                    return {
                        sub: s,
                        win: w,
                        inCell: cell.contains(sub),
                        pastWindow: s.left < w.left,
                        inView: s.left >= 0 && s.top >= 0 && s.right <= innerWidth && s.bottom <= innerHeight,
                        leftShown: at(s.left + 12, s.top + s.height / 2),
                        cornerShown: at(s.left + 12, s.top + 12),
                    };`
                );
                await shot("bubble-window-effort-submenu");
                const clicked2 = await click(chip);
                const closed = await until(async () => AC.agentPage(h, `return !document.querySelector('[role="menu"][aria-label="Model"]');`));
                const after = await layout();
                rec(
                    name,
                    opened &&
                        chipShown &&
                        clicked &&
                        menuUp &&
                        row != null &&
                        subUp &&
                        geo != null &&
                        geo.inCell === false &&
                        geo.pastWindow &&
                        geo.inView &&
                        geo.leftShown &&
                        geo.cornerShown &&
                        clicked2 &&
                        closed &&
                        after.look === "window",
                    { opened, chipShown, clicked, menuUp, row, subUp, geo, clicked2, closed, look: after.look }
                );
            });

            await run("7e2. a drag on the canvas leaves the window open, a drawing picked is centred in the canvas left of it, and Split shows it as a 400 px column beside the board that a drag leaves alone", async (name) => {
                await tidy(false);
                await openStage();
                const held = await rememberXterm();
                // the canvas, the + and the split switch, as drawn
                const parts = () =>
                    AC.agentPage(
                        h,
                        `${GEOM}
                        return {
                            canvas: rect(document.querySelector("[data-board-canvas-area]")),
                            stack: rect(document.querySelector("[data-chat-bubbles]")),
                            split: document.querySelector("[data-bubble-window-bar] [data-bubble-split]")?.getAttribute("data-bubble-split") ?? null,
                        };`
                    );
                // a real press on the canvas's left part (the window stands in the right): `dx` px of travel, 0 for a click
                const press = async (dx) => {
                    const c = (await parts()).canvas;
                    const x = Math.round(c.left + 60);
                    const y = Math.round(c.top + c.height / 2);
                    await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
                    await h.cdp("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1 });
                    for (let i = 1; i <= 4 && dx > 0; i++) {
                        await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: x + Math.round((dx * i) / 4), y: y + i * 3, button: "left", buttons: 1 });
                    }
                    await h.cdp("Input.dispatchMouseEvent", { type: "mouseReleased", x: x + dx, y: y + (dx > 0 ? 12 : 0), button: "left", buttons: 0, clickCount: 1 });
                    await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: 38, y: 600 });
                };
                // the newest drawing picked in the row, and where its centre lands once the ease is over, against the
                // canvas and the window (boardcover.ts: the canvas left of the window, unless that is under 480 px)
                const pickNewest = () =>
                    AC.agentPage(
                        h,
                        `${GEOM} ${APP}
                        const D = await mod("app/view/boards/boarddrawings.ts");
                        const { boardPickAtom } = await mod("app/view/boards/boardstore.ts");
                        const ds = D.drawingsOf(app()?.scene.getNonDeletedElements() ?? []);
                        const d = ds[ds.length - 1];
                        if (d == null) return { ok: false, why: "no drawing" };
                        globalStore.set(boardPickAtom(${JSON.stringify(BOARD_ID)}), { drawingId: d.id, ts: Date.now() });
                        await nap(900);
                        const st = app().state;
                        const c = rect(document.querySelector(${JSON.stringify(CANVAS)}));
                        const win = document.querySelector('[data-cell-look="window"]');
                        const w = win ? rect(win) : null;
                        const cx = (d.bounds.minX + d.bounds.maxX) / 2;
                        const seen = w != null && w.left > c.left && w.left - c.left >= 480 ? w.left - c.left : c.width;
                        return {
                            ok: true,
                            centre: Math.round(c.left + (cx + st.scrollX) * st.zoom.value),
                            want: Math.round(c.left + seen / 2),
                            seen,
                            canvas: c.width,
                        };`
                    );
                const open = await layout();
                // a plain click and a drag on the canvas both leave the window open, in its place
                await press(0);
                await polishNap(300);
                const clicked = await layout();
                await press(40);
                await polishNap(300);
                const dragged = await layout();
                const xtermDrag = await sameXterm();
                // a pick eases the drawing to the middle of the canvas left of the window
                const picked = await pickNewest();
                await shot("bubble-window-centred");
                // Split: a column beside the board, the full height of the board's area, the board narrowed and the bubbles in its corner
                const splitClicked = await click('[data-bubble-window-bar] [data-bubble-split="window"]');
                const columned = await until(async () => (await layout()).look === "column");
                await polishNap(300);
                const colL = await layout();
                const colP = await parts();
                const xtermCol = await sameXterm();
                await shot("bubble-column");
                // What's new's picture of this feature (CHANGELOG's big line)
                await h.whatsnewShot("board-chat-split", { version: "1.15.0" }).catch((e) => console.log(`whatsnew shot board-chat-split: ${e.message}`));
                // a drag in split mode leaves the column
                await press(40);
                await polishNap(300);
                const colDrag = await layout();
                // Fold: the board takes the whole area again; the bubble opens the column again (split is kept)
                await click(FOLD);
                const foldedCol = await until(async () => (await layout()).look === "bubble");
                await polishNap(300);
                const fullAgain = await layout();
                await click(BUBBLE_OF(A));
                const colAgain = await until(async () => (await layout()).look === "column");
                // Float: back over the board
                const floatClicked = await click('[data-bubble-window-bar] [data-bubble-split="column"]');
                const floated = await until(async () => (await layout()).look === "window");
                const floatL = await settledLayout();
                const xtermEnd = await sameXterm();
                await tidy(false);
                const cellOk = (l) => l.cell != null && open.cell != null && boxIs(l.cell, open.cell, 1);
                rec(
                    name,
                    held &&
                        windowAt(open) &&
                        clicked.look === "window" &&
                        dragged.look === "window" &&
                        cellOk(dragged) &&
                        xtermDrag &&
                        picked.ok &&
                        near(picked.centre, picked.want, 4) &&
                        splitClicked &&
                        columned &&
                        colL.cell != null &&
                        near(colL.cell.width, 400, 2) &&
                        near(colL.cell.right, colL.content.right, 1) &&
                        near(colL.cell.top, colL.content.top, 1) &&
                        near(colL.cell.bottom, colL.content.bottom, 1) &&
                        colL.board != null &&
                        near(colL.board.right, colL.cell.left - 6, 1) &&
                        near(colL.board.left, colL.content.left, 1) &&
                        colP.split === "column" &&
                        near(colP.stack.right, colL.board.right - 16, 1) &&
                        xtermCol &&
                        colDrag.look === "column" &&
                        foldedCol &&
                        boxIs(fullAgain.board, fullAgain.content, 1) &&
                        colAgain &&
                        floatClicked &&
                        floated &&
                        windowAt(floatL) &&
                        xtermEnd,
                    {
                        open: open.cell,
                        clicked: clicked.look,
                        dragged: { look: dragged.look, cell: dragged.cell },
                        picked,
                        column: { cell: colL.cell, board: colL.board, content: colL.content, stack: colP.stack, split: colP.split },
                        colDrag: colDrag.look,
                        fullAgain: { board: fullAgain.board, content: fullAgain.content },
                        float: floatL.cell,
                        xterm: { drag: xtermDrag, col: xtermCol, end: xtermEnd },
                    }
                );
            });

            await run("7f. a file link in an open window's chat shows a dotted underline at rest and, opened, docks the rail: the board narrows and the window stays left of the rail", async (name) => {
                // the rail shut and the window open: the click below is what opens the rail
                await tidy(false);
                // the link nothing opened yet (the atom outlives a step, and a run against the live app)
                await AC.agentPage(h, `const P = await mod("app/view/agents/pathlinkstate.ts"); globalStore.set(P.lastOpenedPathAtom, null); return true;`);
                await openStage();
                const held = await rememberXterm();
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
                        // the board gave the rail its room; the window and the bubbles stayed, left of the rail
                        open.stage === STAGE_KEY &&
                        open.board != null &&
                        beforeOpen.board != null &&
                        open.board.width < beforeOpen.board.width - 50 &&
                        open.look === "window" &&
                        open.bubbles === 2 &&
                        open.cell != null &&
                        railOpen(open) &&
                        open.cell.right <= open.railBox.left + 1 &&
                        opened.look === "opened" &&
                        // the rail closed: the board has its width back, the bubbles stay as they were
                        closed.rail === false &&
                        !railOpen(closed) &&
                        closed.stage === STAGE_KEY &&
                        closed.bubbles === 2 &&
                        closed.board != null &&
                        closed.content != null &&
                        near(closed.board.width, closed.content.width, 1) &&
                        closed.board.width > open.board.width + 50,
                    { rest, opened, beforeOpen, open, closed }
                );
            });

            // --- Dock: the agent shows alone, the board steps back with its other bubble ---
            await run("7g. Dock in the window shows the agent alone with no board on screen, and the board keeps its other bubble", async (name) => {
                await tidy();
                await openStage();
                const held = await rememberXterm();
                const windowUp = await showWindow("window");
                const before = await state();
                const dockClicked = await click(DOCK);
                await until(async () => {
                    const s = await state();
                    return s.stage == null && s.look === "cell";
                });
                await polishNap(300);
                const after = await state();
                const stored = await attached();
                const xterm = await sameXterm();
                // what of the board is on screen at all, and the agent's own header (drawn again: the agent is the subject alone)
                const drawnBoard = await AC.agentPage(
                    h,
                    `${GEOM}
                    return {
                        stage: [...document.querySelectorAll("[data-board-stage]")].filter(drawn).length,
                        cell: [...document.querySelectorAll("[data-board-cell]")].filter(drawn).length,
                        bubbles: document.querySelectorAll("[data-chat-bubbles]").length,
                        header: document.querySelectorAll("[data-agent-header]").length,
                    };`
                );
                await shot("docked-alone");
                rec(
                    name,
                    held &&
                        windowUp &&
                        dockClicked &&
                        before.stage === STAGE_KEY &&
                        before.bubbles.length === 2 &&
                        before.look === "window" &&
                        // alone: its own cell, the grid's one, and no board cell or bubble on screen
                        after.stage == null &&
                        after.look === "cell" &&
                        after.agentCells === 1 &&
                        after.count === "1" &&
                        after.bubbles.length === 0 &&
                        drawnBoard.stage === 0 &&
                        drawnBoard.cell === 0 &&
                        drawnBoard.bubbles === 0 &&
                        drawnBoard.header >= 1 &&
                        after.focus === A &&
                        // the board is still open and keeps the other agent as its bubble; the docked one is no bubble of it
                        after.split?.boardId === BOARD_ID &&
                        JSON.stringify(stored[STAGE_KEY]) === JSON.stringify([ctx.other.tabId]) &&
                        xterm,
                    { before, after, drawnBoard, stored, xterm }
                );
            });

            await run("7h. a board dragged over the agent's cell offers no zone, while an agent dragged over it is offered the cell's zones", async (name) => {
                // the agent alone on screen, as the Dock left it: its own cell is the grid's, so it is what a drag can be over
                const alone = await state();
                const boardOver = await dragging(BOARD_CELL_ID);
                await shot("board-drag-over-agent");
                // the control: an agent dragged over the same cell gets its overlay, so the board's missing one is the board's
                const agentOver = await dragging(ctx.other.tabId);
                await dragging(null);
                const left = await AC.agentPage(h, `return document.querySelectorAll("[data-agent-drop-overlay]").length;`);
                rec(
                    name,
                    alone.stage == null &&
                        alone.agentCells === 1 &&
                        boardOver.length === 0 &&
                        agentOver.length === 1 &&
                        agentOver[0].over === A &&
                        (agentOver[0].zones ?? "").split(" ").includes("center") &&
                        left === 0,
                    { alone, boardOver, agentOver, left }
                );
            });

            // --- opening the board again shows its remaining bubble; focusing a bubble from the tree shows its board ---
            const BOARD_ROW = `[data-tree-board="${BOARD_ID}"]`;
            await run("7i. the board's row opens it again with its one remaining bubble folded; the bubble's own row, its board not in front, shows it alone", async (name) => {
                const rowThere = await until(() => h.ev(`document.querySelector(${JSON.stringify(BOARD_ROW)}) != null`));
                const rowClicked = await click(BOARD_ROW);
                const opened = await until(async () => {
                    const s = await state();
                    return s.stage === STAGE_KEY && s.cells === 1 && JSON.stringify(s.bubbles) === JSON.stringify([ctx.other.tabId]);
                });
                // a board comes on the stage with its chats folded
                await until(async () => (await layout(ctx.other.tabId)).look === "bubble");
                await polishNap(300);
                const reopened = await state();
                const winOpened = await layout(ctx.other.tabId);
                await shot("reopened-remaining-bubble");
                // another agent's row: that agent alone, the board off the screen (its stage held for an agent that left it)
                const toFirst = await click(`[data-agent-row="${A}"]`);
                await until(async () => (await state()).stage == null);
                const aloneFirst = await state();
                // the bubble's own row while its board is not in front: that agent alone, the board still off the screen
                const toBubble = await click(`[data-agent-row="${ctx.other.tabId}"]`);
                await until(async () => (await state()).focus === ctx.other.tabId);
                await polishNap(300);
                const aloneBubble = await state();
                // the board's row again: the board comes back with the bubble folded
                const rowAgain = await click(BOARD_ROW);
                await until(async () => (await state()).stage === STAGE_KEY && (await layout(ctx.other.tabId)).look === "bubble");
                await polishNap(300);
                const back = await state();
                const winBack = await layout(ctx.other.tabId);
                await shot("bubble-row-focused");
                rec(
                    name,
                    rowThere &&
                        rowClicked &&
                        opened &&
                        // its one remaining bubble, the docked agent no longer one, the bubble folded
                        reopened.focus === ctx.other.tabId &&
                        reopened.count === "1" &&
                        reopened.agentCells === 0 &&
                        !reopened.bubbles.includes(A) &&
                        winOpened.look === "bubble" &&
                        toFirst &&
                        aloneFirst.focus === A &&
                        aloneFirst.stage == null &&
                        aloneFirst.look === "cell" &&
                        aloneFirst.bubbles.length === 0 &&
                        toBubble &&
                        aloneBubble.focus === ctx.other.tabId &&
                        aloneBubble.stage == null &&
                        aloneBubble.look === "cell" &&
                        aloneBubble.bubbles.length === 0 &&
                        rowAgain &&
                        back.focus === ctx.other.tabId &&
                        back.stage === STAGE_KEY &&
                        back.cells === 1 &&
                        back.count === "1" &&
                        JSON.stringify(back.bubbles) === JSON.stringify([ctx.other.tabId]) &&
                        winBack.look === "bubble",
                    { reopened, winOpened, aloneFirst, aloneBubble, back, winBack }
                );
                // the steps after start from the bubble's window open
                await click(BUBBLE_OF(ctx.other.tabId));
                await until(async () => (await layout(ctx.other.tabId)).look === "window");
            });

            // --- a window the person folded stays folded when they pick another agent and open the board again ---
            await run("7i2. a folded window stays folded after another agent is picked and the board's row opens the board again", async (name) => {
                const id = ctx.other.tabId;
                await until(async () => (await layout(id)).look === "window");
                const folded = await click(FOLD);
                await until(async () => (await layout(id)).look === "bubble");
                const atFold = await layout(id);
                const toFirst = await click(`[data-agent-row="${A}"]`);
                await until(async () => (await state()).stage == null);
                const away = await state();
                const rowAgain = await click(BOARD_ROW);
                await until(async () => (await state()).stage === STAGE_KEY);
                await polishNap(600);
                const back = await state();
                const winBack = await layout(id);
                const store = await AC.agentPage(
                    h,
                    `const C = await mod("app/view/agents/chatbubblestore.ts");
                    return { open: [...globalStore.get(C.bubbleOpenAtom)], folded: [...globalStore.get(C.bubbleFoldedAtom)] };`
                );
                await shot("folded-window-after-return");
                rec(
                    name,
                    folded &&
                        atFold.look === "bubble" &&
                        toFirst &&
                        away.stage == null &&
                        rowAgain &&
                        back.stage === STAGE_KEY &&
                        winBack.look === "bubble",
                    { atFold, away, back, winBack, store }
                );
                // the next step starts from an open window
                await click(BUBBLE_OF(id));
                await until(async () => (await layout(id)).look === "window");
            });

            await run("7i3. the same in split mode: a folded column stays folded after another agent and the board's row", async (name) => {
                const id = ctx.other.tabId;
                const setSplit = (on) =>
                    AC.agentPage(
                        h,
                        `const C = await mod("app/view/agents/chatbubblestore.ts");
                        globalStore.set(C.bubbleSplitAtom, ${on});
                        return true;`
                    );
                await setSplit(true);
                await until(async () => (await layout(id)).look === "column");
                const atOpen = await layout(id);
                const folded = await click(FOLD);
                await until(async () => (await layout(id)).look === "bubble");
                const atFold = await layout(id);
                const toFirst = await click(`[data-agent-row="${A}"]`);
                await until(async () => (await state()).stage == null);
                await polishNap(600);
                const rowAgain = await click(BOARD_ROW);
                await until(async () => (await state()).stage === STAGE_KEY);
                await polishNap(800);
                const back = await state();
                const winBack = await layout(id);
                const store = await AC.agentPage(
                    h,
                    `const C = await mod("app/view/agents/chatbubblestore.ts");
                    return { open: [...globalStore.get(C.bubbleOpenAtom)], folded: [...globalStore.get(C.bubbleFoldedAtom)] };`
                );
                await shot("folded-column-after-return");
                await setSplit(false);
                rec(
                    name,
                    atOpen.look === "column" &&
                        folded &&
                        atFold.look === "bubble" &&
                        toFirst &&
                        rowAgain &&
                        back.stage === STAGE_KEY &&
                        winBack.look === "bubble",
                    { atOpen: atOpen.look, atFold: atFold.look, back, winBack: winBack.look, store }
                );
                await click(BUBBLE_OF(id));
                await until(async () => (await layout(id)).look === "window");
            });

            await run("7i4. the same with the bubble's agent asleep, in split mode", async (name) => {
                const id = ctx.other.tabId;
                const asleepRows = rosterRows(ctx).map((r) =>
                    r.id === id ? { ...r, state: "idle", sleeping: { since: Date.now() - 3_600_000, freedBytes: 0 } } : r
                );
                await AC.setRoster(h, asleepRows);
                const setSplit = (on) =>
                    AC.agentPage(
                        h,
                        `const C = await mod("app/view/agents/chatbubblestore.ts");
                        globalStore.set(C.bubbleSplitAtom, ${on});
                        return true;`
                    );
                await setSplit(true);
                await until(async () => (await layout(id)).look === "column");
                const atOpen = await layout(id);
                const folded = await click(FOLD);
                await until(async () => (await layout(id)).look === "bubble");
                const atFold = await layout(id);
                const toFirst = await click(`[data-agent-row="${A}"]`);
                await until(async () => (await state()).stage == null);
                await polishNap(600);
                const away = await state();
                const rowAgain = await click(BOARD_ROW);
                await until(async () => (await state()).stage === STAGE_KEY);
                await polishNap(800);
                const back = await state();
                const winBack = await layout(id);
                const store = await AC.agentPage(
                    h,
                    `const C = await mod("app/view/agents/chatbubblestore.ts");
                    return { open: [...globalStore.get(C.bubbleOpenAtom)], folded: [...globalStore.get(C.bubbleFoldedAtom)] };`
                );
                await shot("folded-asleep-column-after-return");
                await setSplit(false);
                await AC.setRoster(h, rosterRows(ctx));
                rec(
                    name,
                    atOpen.look === "column" &&
                        folded &&
                        atFold.look === "bubble" &&
                        toFirst &&
                        rowAgain &&
                        back.stage === STAGE_KEY &&
                        winBack.look === "bubble",
                    { atOpen: atOpen.look, atFold: atFold.look, away, back, winBack: winBack.look, store }
                );
                await click(BUBBLE_OF(id));
                await until(async () => (await layout(id)).look === "window");
            });

            // --- a board left as it stands comes back as it stands; closed and opened again it starts folded and fitted ---
            await run("7i5. a board left for another agent comes back with its chat's column, the place it was panned to and its right panel; closed and opened again it starts folded, fitted and with the panel shut", async (name) => {
                const id = ctx.other.tabId;
                const setSplit = (on) =>
                    AC.agentPage(
                        h,
                        `const C = await mod("app/view/agents/chatbubblestore.ts");
                        globalStore.set(C.bubbleSplitAtom, ${on});
                        return true;`
                    );
                // the view as the canvas shows it, and what is kept of it
                const view = () =>
                    AC.agentPage(
                        h,
                        `${APP}
                        const { boardViewportAtom } = await mod("app/view/boards/boardstore.ts");
                        const st = app()?.state;
                        const t = (n) => Math.round(n * 100) / 100;
                        return st == null ? null : {
                            x: t(st.scrollX), y: t(st.scrollY), zoom: t(st.zoom.value),
                            moved: globalStore.get(boardViewportAtom(${JSON.stringify(BOARD_ID)}))?.moved ?? null,
                        };`
                    );
                const ready = () => until(() => h.ev(`document.querySelector(${JSON.stringify(CANVAS)}) != null && document.querySelector('[data-board-canvas="${BOARD_ID}"]')?.getAttribute("data-board-ready") === "true"`));
                await setSplit(true);
                await until(async () => (await layout(id)).look === "column");
                // the panel opened over the board, as `d` does
                await AC.agentPage(h, `const R = await mod("app/view/agents/railstore.ts"); globalStore.set(R.railVisibleAtom, true); return true;`);
                await polishNap(600);
                const fitted = await view();
                // a real drag on the canvas pans it off the fit
                const c = await h.ev(`(() => { const r = document.querySelector("[data-board-canvas-area]").getBoundingClientRect(); return { left: r.left, top: r.top, height: r.height }; })()`);
                const x = Math.round(c.left + 60);
                const y = Math.round(c.top + c.height / 2);
                await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
                await h.cdp("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1 });
                for (let i = 1; i <= 4; i++) {
                    await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: x + i * 20, y: y + i * 10, button: "left", buttons: 1 });
                }
                await h.cdp("Input.dispatchMouseEvent", { type: "mouseReleased", x: x + 80, y: y + 40, button: "left", buttons: 0, clickCount: 1 });
                await polishNap(400);
                const panned = await view();
                const before = await layout(id);
                await shot("left-with-column");
                // another agent, then the board's row
                const toFirst = await click(`[data-agent-row="${A}"]`);
                await until(async () => (await state()).stage == null);
                await polishNap(400);
                const away = await state();
                const rowAgain = await click(BOARD_ROW);
                await until(async () => (await state()).stage === STAGE_KEY);
                await ready();
                await polishNap(800);
                const back = await layout(id);
                const backView = await view();
                await shot("back-with-column");
                // the header's x, then opened again as any opener opens it: the defaults of a board just opened
                const closed = await click("[data-board-close]");
                await until(async () => (await state()).stage == null);
                await AC.agentPage(
                    h,
                    `const B = await mod("app/view/boards/boardsplitstore.ts");
                    B.openBoard(agentsModel(), undefined, ${JSON.stringify(PROJECT)}, ${JSON.stringify(BOARD_ID)});
                    return true;`
                );
                await until(async () => (await state()).stage === STAGE_KEY);
                await ready();
                await polishNap(800);
                const reopened = await layout(id);
                const reopenedView = await view();
                await shot("closed-and-opened-again");
                await setSplit(false);
                rec(
                    name,
                    before.look === "column" &&
                        before.rail === true &&
                        fitted != null &&
                        panned != null &&
                        panned.moved === true &&
                        Math.abs(panned.x - fitted.x) > 20 &&
                        toFirst &&
                        away.stage == null &&
                        rowAgain &&
                        back.look === "column" &&
                        back.rail === true &&
                        near(back.cell?.left, before.cell?.left, 1) &&
                        near(back.cell?.width, before.cell?.width, 1) &&
                        near(backView?.x, panned.x, 0.5) &&
                        near(backView?.y, panned.y, 0.5) &&
                        near(backView?.zoom, panned.zoom, 0.01) &&
                        closed &&
                        reopened.look === "bubble" &&
                        reopened.rail === false &&
                        reopenedView?.moved === false,
                    { fitted, panned, before, away, back, backView, reopened, reopenedView }
                );
                // the next step starts from an open window
                await click(BUBBLE_OF(id));
                await until(async () => (await layout(id)).look === "window");
            });

            // --- a shape's name clicked in the Chat of a bubble shown alone (boardphrase.tsx) brings its board up beside it ---
            await run("7i6. from a bubble's agent shown alone, showBoardBesideChat puts its board on the stage with that chat open as a column", async (name) => {
                const id = ctx.other.tabId;
                await click(`[data-agent-row="${A}"]`);
                await until(async () => (await state()).stage == null);
                await click(`[data-agent-row="${id}"]`);
                const alone = await until(async () => {
                    const s = await state();
                    return s.stage == null && s.focus === id && (await layout(id)).look === "cell";
                });
                await AC.agentPage(h, `const C = await mod("app/view/agents/chatbubblestore.ts"); C.showBoardBesideChat(${JSON.stringify(id)}); return true;`);
                const up = await until(async () => (await state()).stage === STAGE_KEY);
                await polishNap(800);
                const beside = await layout(id);
                await shot("board-beside-chat");
                await AC.agentPage(h, `const C = await mod("app/view/agents/chatbubblestore.ts"); globalStore.set(C.bubbleSplitAtom, false); return true;`);
                rec(name, alone && up && beside.look === "column", { alone, up, look: beside.look });
                // the next step starts from an open window
                if ((await layout(id)).look === "bubble") {
                    await click(BUBBLE_OF(id));
                }
                await until(async () => (await layout(id)).look === "window");
            });

            // --- a board with no bubble (spec point 7, D10): shown alone with the + and no agent header over it ---
            await run("7j. a board with no bubble shows alone with the + button, no bubble and no agent header over it", async (name) => {
                // the last bubble's window is open from the step before: Dock takes it, so the board holds none, then the board is
                // opened with no chat to tie (the opener a caller with no tie uses)
                const windowUp = await showWindow("window", ctx.other.tabId);
                const dockClicked = await click(DOCK);
                await until(async () => (await state()).stage == null);
                const docked = await state();
                const storedDocked = await attached();
                const headersAlone = await AC.agentPage(h, `return document.querySelectorAll("[data-agent-header]").length;`);
                await AC.agentPage(
                    h,
                    `const B = await mod("app/view/boards/boardsplitstore.ts");
                    B.openBoard(agentsModel(), undefined, ${JSON.stringify(PROJECT)}, ${JSON.stringify(BOARD_ID)});
                    return true;`
                );
                await until(async () => (await state()).stage === STAGE_KEY);
                await polishNap(300);
                const empty = await state();
                const parts = await AC.agentPage(
                    h,
                    `${GEOM}
                    const plus = document.querySelector(${JSON.stringify(NEW_BUBBLE)});
                    return {
                        column: document.querySelectorAll("[data-chat-bubbles]").length,
                        plus: drawn(plus),
                        label: plus?.getAttribute("aria-label") ?? null,
                        bubbles: document.querySelectorAll(${JSON.stringify(BUBBLE)}).length,
                        windows: [...document.querySelectorAll("[data-bubble-window-bar]")].filter(drawn).length,
                        headers: document.querySelectorAll("[data-agent-header]").length,
                    };`
                );
                await shot("empty-stage");
                rec(
                    name,
                    windowUp &&
                        dockClicked &&
                        docked.stage == null &&
                        docked.focus === ctx.other.tabId &&
                        storedDocked[STAGE_KEY] == null &&
                        // the control: the agent alone has its header
                        headersAlone >= 1 &&
                        empty.stage === STAGE_KEY &&
                        empty.cells === 1 &&
                        empty.count === "1" &&
                        empty.agentCells === 0 &&
                        empty.bubbles.length === 0 &&
                        parts.column === 1 &&
                        parts.plus === true &&
                        parts.bubbles === 0 &&
                        parts.windows === 0 &&
                        // the focused agent is no bubble of the board, so its header would name what is not on screen
                        parts.headers === 0,
                    { docked, storedDocked, headersAlone, empty, parts }
                );
            });

            // --- + New agent: a stubbed launch, since a real one would start a Claude process. launchAgent makes a tab through the
            // workspace service (which the page cannot reach from here) and fills its block with the start command; the stubs hand
            // out the third fixture tab, keep its meta untouched (no controller, so nothing runs) and skip the harness sync ---
            const launchCalls = () => AC.agentPage(h, `return structuredClone(window.__boardsChatLaunch ?? null);`);
            const stubLaunch = () =>
                AC.agentPage(
                    h,
                    `const { WorkspaceService } = await mod("app/store/services.ts");
                    const { RpcApi } = await mod("app/store/wshclientapi.ts");
                    const fresh = ${JSON.stringify({ tabId: ctx.fresh.tabId, blockId: ctx.fresh.blockId })};
                    const calls = (window.__boardsChatLaunch = { creates: [], metas: [], syncs: 0 });
                    WorkspaceService.CreateTab = async (workspaceId, tabName, activate) => {
                        calls.creates.push({ workspaceId, tabName, activate });
                        // the tab's object is loaded as wavesrv's create event would leave it, for createTermTab to read its block
                        await WOS.reloadWaveObject(WOS.makeORef("tab", fresh.tabId));
                        return fresh.tabId;
                    };
                    const setMeta = RpcApi.SetMetaCommand;
                    RpcApi.SetMetaCommand = async (client, data, opts) => {
                        if (data.oref === "block:" + fresh.blockId || data.oref === "tab:" + fresh.tabId) {
                            calls.metas.push(structuredClone(data));
                            return;
                        }
                        return setMeta.call(RpcApi, client, data, opts);
                    };
                    RpcApi.AgentSyncApplyCommand = async () => {
                        calls.syncs++;
                        return {};
                    };
                    return true;`
                );
            // back to the generated commands and the roster of the other steps; the launch's pending row goes too
            const unstubLaunch = () =>
                AC.agentPage(
                    h,
                    `const { WorkspaceService } = await mod("app/store/services.ts");
                    const { RpcApi } = await mod("app/store/wshclientapi.ts");
                    delete WorkspaceService.CreateTab;
                    delete RpcApi.SetMetaCommand;
                    delete RpcApi.AgentSyncApplyCommand;
                    delete window.__boardsChatLaunch;
                    // no draft is left on the board for the steps after this one
                    const O = await mod("app/view/agents/chatbubblestore.ts");
                    globalStore.set(O.boardDraftsAtom, new Map());
                    const model = agentsModel();
                    globalStore.set(model.pendingLaunchesAtom, globalStore.get(model.pendingLaunchesAtom).filter((p) => p.tabId !== ${JSON.stringify(ctx.fresh.tabId)}));
                    return true;`
                );
            await run("7k. the + opens a draft and starts nothing; a fold keeps it, and sending starts the agent whose window takes its place", async (name) => {
                await stubLaunch();
                try {
                    const FRESH = ctx.fresh.tabId;
                    const TYPED = "Sketch the login flow on this board";
                    const DRAFT = `[data-bubble-draft="${STAGE_KEY}"]`;
                    const INPUT = `${DRAFT} [data-bubble-draft-input]`;
                    // the draft window, the + and the launch, as the page shows them
                    const draftView = () =>
                        AC.agentPage(
                            h,
                            `${GEOM}
                            const win = document.querySelector(${JSON.stringify(DRAFT)});
                            const plus = document.querySelector(${JSON.stringify(NEW_BUBBLE)});
                            const grid = document.querySelector("[data-agent-grid]");
                            return {
                                open: drawn(win),
                                box: drawn(win) ? rect(win) : null,
                                grid: rect(grid),
                                look: win?.getAttribute("data-cell-look") ?? null,
                                bar: drawn(win?.querySelector("[data-bubble-draft-bar]")),
                                dock: win?.querySelector('[aria-label="Dock: show the agent alone"]') != null,
                                empty: win?.querySelector("[data-bubble-draft-empty]")?.textContent ?? null,
                                pending: drawn(win?.querySelector("[data-bubble-draft-pending]")),
                                model: drawn(win?.querySelector("[data-bubble-draft-model] [data-launcher-model]")),
                                text: win?.querySelector("[data-bubble-draft-input]")?.textContent ?? null,
                                focused: document.activeElement?.closest?.("[data-bubble-draft-input]") != null,
                                pressed: plus?.getAttribute("aria-pressed") ?? null,
                                dot: plus?.hasAttribute("data-bubble-new-draft") ?? false,
                            };`
                        );
                    const enter = async () => {
                        for (const type of ["keyDown", "keyUp"]) {
                            await h.cdp("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
                        }
                    };
                    const before = await state();
                    const attached0 = await attached();
                    const takeOvers = (await boardCalls(h, "BoardTakeOverCommand")).length;
                    // + opens the draft window where a bubble's window stands, on an empty conversation, and nothing launches
                    const pressed = await click(NEW_BUBBLE);
                    const opened = await until(async () => (await draftView()).open);
                    await polishNap(600);
                    const draft = await draftView();
                    const launchedEarly = (await launchCalls())?.creates.length ?? 0;
                    await shot("draft-open");
                    // typed, folded: the + keeps a dot; reopened, the text is back
                    await h.ev(`document.querySelector(${JSON.stringify(INPUT)})?.focus()`);
                    await h.cdp("Input.insertText", { text: TYPED });
                    await until(async () => (await draftView()).text === TYPED);
                    await click(`${DRAFT} [aria-label="Fold to bubble"]`);
                    const folded = await until(async () => !(await draftView()).open);
                    const foldedView = await draftView();
                    await shot("draft-folded-dot");
                    await click(NEW_BUBBLE);
                    await until(async () => (await draftView()).open);
                    await polishNap(300);
                    const reopened = await draftView();
                    // Enter sends: the stubbed launch starts, the message shows pending, then the agent's window stands in the
                    // draft's place
                    await h.ev(`document.querySelector(${JSON.stringify(INPUT)})?.focus()`);
                    await enter();
                    const created = await until(async () => ((await launchCalls())?.creates.length ?? 0) === 1);
                    const arrived = await until(async () => (await state()).bubbles.includes(FRESH));
                    await until(async () => (await layout(FRESH)).look === "window");
                    await polishNap(300);
                    const pending = await state();
                    const pendingWin = await layout(FRESH);
                    const afterSend = await draftView();
                    const pendingTakes = (await boardCalls(h, "BoardTakeOverCommand")).length;
                    // it reports in: its row is on the roster, as wavesrv's is once its reporter registers
                    await AC.setRoster(h, rosterRows(ctx, "idle", true));
                    await until(async () => (await boardCalls(h, "BoardTakeOverCommand")).length > takeOvers);
                    await polishNap(300);
                    const after = await state();
                    const win = await settledLayout(FRESH);
                    const stored = await attached();
                    const takeCalls = await boardCalls(h, "BoardTakeOverCommand");
                    const launched = await launchCalls();
                    await shot("new-agent-bubble");
                    rec(
                        name,
                        before.stage === STAGE_KEY &&
                            before.bubbles.length === 0 &&
                            attached0[STAGE_KEY] == null &&
                            pressed &&
                            opened &&
                            // the draft: a window at a bubble window's place, its bar with no Dock, the empty conversation,
                            // the Model pick, the box focused; the + pressed, and no launch
                            draft.look === "window" &&
                            draft.bar &&
                            !draft.dock &&
                            draft.empty?.includes(`New agent in ${PROJECT}`) &&
                            !draft.pending &&
                            draft.model &&
                            draft.focused &&
                            draft.pressed === "true" &&
                            !draft.dot &&
                            draft.box != null &&
                            near(draft.box.width, 400, 2) &&
                            near(draft.box.bottom, draft.grid.bottom - 16, 2) &&
                            near(draft.box.right, draft.grid.right - 72, 2) &&
                            launchedEarly === 0 &&
                            // folded with text: the + wears the dot; reopened, the text is there
                            folded &&
                            foldedView.dot &&
                            foldedView.pressed === "false" &&
                            reopened.open &&
                            reopened.text === TYPED &&
                            created &&
                            // a Claude agent in the board's project, started through the launcher's path with the message as its task
                            launched?.creates[0]?.tabName === PROJECT &&
                            JSON.stringify(launched?.metas ?? []).includes(TYPED) &&
                            arrived &&
                            // the agent's window took the draft's place: the draft window is gone, no dot is left
                            !afterSend.open &&
                            !afterSend.dot &&
                            pending.stage === STAGE_KEY &&
                            pending.count === "1" &&
                            JSON.stringify(pending.bubbles) === JSON.stringify([FRESH]) &&
                            pendingWin.look === "window" &&
                            pendingWin.bubblePressed === "true" &&
                            pendingTakes === takeOvers &&
                            // its bubble, the board's only one, with its window open over the board; the board is still alone
                            JSON.stringify(after.bubbles) === JSON.stringify([FRESH]) &&
                            after.stage === STAGE_KEY &&
                            after.cells === 1 &&
                            after.count === "1" &&
                            after.agentCells === 0 &&
                            after.focus === FRESH &&
                            JSON.stringify(stored[STAGE_KEY]) === JSON.stringify([FRESH]) &&
                            win.look === "window" &&
                            win.bubblePressed === "true" &&
                            windowAt(win) &&
                            // the board reads the new chat
                            takeCalls.length === takeOvers + 1 &&
                            takeCalls.at(-1)?.tabid === FRESH,
                        { before, draft, launchedEarly, foldedView, reopened, afterSend, pending, pendingWin, takeOvers, pendingTakes, after, win, stored, launched, takeCalls: takeCalls.slice(takeOvers), toasts: await toasts() }
                    );
                } finally {
                    await AC.setRoster(h, rosterRows(ctx));
                    await unstubLaunch();
                }
            });

            await run("7l. a click on the layout button opens the snap layouts on a plain two-agent split, and 3 | 7 draws about 0.3 : 0.7", async (name) => {
                // no board on screen: the first agent alone, then the other beside it, a split of two agents the plain way
                await closeSplit();
                await tidy();
                await AC.focusAgent(h, A);
                await until(async () => (await state()).stage == null && (await state()).look === "cell");
                const split = await AC.agentPage(
                    h,
                    `const G = await mod("app/view/agents/gridstore.ts");
                    return G.openInSplit(agentsModel(), ${JSON.stringify(ctx.other.tabId)});`
                );
                const two = await until(async () => (await state()).count === "2");
                const button = await until(() => h.ev(`document.querySelector("[data-grid-layout-button]") != null`));
                const layoutMenu = () =>
                    AC.agentPage(
                        h,
                        `const b = document.querySelector("[data-grid-layout-button]");
                        const m = document.querySelector("[data-grid-layout-menu]");
                        return { expanded: b?.getAttribute("aria-expanded") ?? null, zones: m ? m.querySelectorAll("[data-grid-layout-zone]").length : 0 };`
                    );
                const before = await layout();
                const menuBefore = await layoutMenu();
                // a click opens the layouts (a rest does too); the header holds no other press on this button
                const clicked = await click("[data-grid-layout-button]");
                const opened = await until(async () => (await layoutMenu()).expanded === "true");
                await polishNap(300);
                const menu = await layoutMenu();
                await shot("snap-layout-menu");
                const picked = await click('[data-grid-layout="3-7"] [data-grid-layout-zone="0"]');
                await until(async () => Math.abs(((await layout()).col ?? 0) - 0.3) < 0.01);
                await polishNap(500);
                const after = await layout();
                const menuAfter = await layoutMenu();
                const stateAfter = await state();
                await shot("snap-layout-3-7");
                // the grid as the steps after this one find it: the shares even, the other agent out of the grid, no split, no button
                await tidy();
                await AC.agentPage(
                    h,
                    `const G = await mod("app/view/agents/gridstore.ts");
                    G.removeFromGrid(agentsModel(), ${JSON.stringify(ctx.other.tabId)});
                    return true;`
                );
                await until(async () => (await state()).count === "1");
                const gone = await until(() => h.ev(`document.querySelector("[data-grid-layout-button]") == null`), 5000);
                const restored = await layout();
                rec(
                    name,
                    split === true &&
                        two &&
                        button &&
                        before.stage == null &&
                        menuBefore.expanded === "false" &&
                        clicked &&
                        opened &&
                        menu.zones > 0 &&
                        picked &&
                        // no board, no bubble: the plain split of two agents drew the layout
                        stateAfter.stage == null &&
                        stateAfter.bubbles.length === 0 &&
                        stateAfter.count === "2" &&
                        Math.abs(after.col - 0.3) < 0.01 &&
                        after.drawn != null &&
                        Math.abs(after.drawn - 0.3) < 0.02 &&
                        menuAfter.expanded !== "true" &&
                        gone &&
                        restored.tree === false &&
                        restored.rail === true &&
                        restored.col === 0.5,
                    { before, menuBefore, menu, after, menuAfter, stateAfter, restored }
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
            await step("close the boards", () =>
                AC.agentPage(
                    h,
                    `const S = await mod("app/view/boards/boardsplitstore.ts");
                    for (const b of [...globalStore.get((await mod("app/view/boards/boardentries.ts")).openBoardsAtom).values()]) S.closeBoard(agentsModel(), b);
                    // a window left open, a drag left running and a stage left set by a step that threw
                    const O = await mod("app/view/agents/chatbubblestore.ts");
                    globalStore.set(O.bubbleOpenAtom, new Set());
                    const D = await mod("app/view/agents/agentdragstore.ts");
                    globalStore.set(D.agentDragAtom, null);
                    const Bb = await mod("app/view/boards/boardbubblesstore.ts");
                    globalStore.set(Bb.boardStageAtom, null);
                    const N = await mod("app/cockpit/notificationstore.ts");
                    globalStore.set(N.toastsAtom, []);
                    return true;`
                )
            );
            // the + step's stubs, when the step threw before it put them back
            await step("restore the launch commands", () =>
                AC.agentPage(
                    h,
                    `const { WorkspaceService } = await mod("app/store/services.ts");
                    const { RpcApi } = await mod("app/store/wshclientapi.ts");
                    delete WorkspaceService.CreateTab;
                    delete RpcApi.SetMetaCommand;
                    delete RpcApi.AgentSyncApplyCommand;
                    delete window.__boardsChatLaunch;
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
            // the storage nudge's day, as it was before the scenario marked today (arrange keeps it in ctx.nudge; it is absent when
            // arrange stopped before reading it)
            await step("restore the storage nudge day", () =>
                ctx.nudge == null
                    ? undefined
                    : h.ev(`(() => {
                        const prev = ${JSON.stringify(ctx.nudge.prev ?? null)};
                        if (prev == null) localStorage.removeItem(${JSON.stringify(NUDGE_DAY_KEY)});
                        else localStorage.setItem(${JSON.stringify(NUDGE_DAY_KEY)}, prev);
                        return true;
                    })()`)
            );
            await step("reload onto the live roster", () => ahReload(h));
            await step("go home", () => h.goto("cockpit"));
        },
    };

    // Scenario `draft-model-menu`: the model label of a board's draft window (chatbubbledraftview.tsx), the picker the New dialog
    // has too (docs/superpowers/specs/2026-12-17-new-agent-task-card-design.md, section 4). It reuses this file's arrange (the
    // fixture agents, the stubbed board) and teardown, and has one step. The + opens the draft on the board with its first
    // agent; the label names a model and an effort (settings.json pinned through window.__setClaudeSettings, so the words do
    // not depend on this machine's file); its menu opens above the label, inside the window, with no Account row and no word
    // Default; a pick keeps it open and changes the label, and it is the draft's pick, never the dialog's. Nothing is sent, so
    // nothing launches and no launch stub is needed.
    const draftMenu = {
        ...scenario,
        name: "draft-model-menu",
        async assert(h, ctx) {
            const steps = [];
            const rec = (step, ok, detail) => steps.push({ step, ok: !!ok, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
            if (ctx.arrangeError != null) {
                rec("0. the fixture agents and the stubbed board", false, ctx.arrangeError);
                return steps;
            }
            const STAGE_KEY = `${PROJECT}/${BOARD_ID}`;
            const DRAFT = `[data-bubble-draft="${STAGE_KEY}"]`;
            const LABEL = `${DRAFT} [data-bubble-draft-model] [data-launcher-model]`;
            const MENU = `[data-launcher-model-menu]`;
            const until = async (fn, ms = WAIT_MS) => {
                for (let waited = 0; waited < ms; waited += 250) {
                    if (await fn()) return true;
                    await polishNap(250);
                }
                return false;
            };
            const page = (body) => AC.agentPage(h, body);
            const click = (sel) =>
                page(`const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false; el.click(); return true;`);
            // the label's two words, and whether the menu is open
            const words = () =>
                page(`const q = (sel) => document.querySelector(sel)?.textContent?.trim() ?? null;
                    return {
                        model: q(${JSON.stringify(`${LABEL} [data-launcher-model-name]`)}),
                        effort: q(${JSON.stringify(`${LABEL} [data-launcher-effort-name]`)}),
                        open: document.querySelector(${JSON.stringify(MENU)}) != null,
                        draft: document.querySelector(${JSON.stringify(DRAFT)}) != null,
                    };`);
            await h.cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
            const name =
                "D-menu. the + on a board opens the draft, its label names a model and an effort, and its menu opens above the label inside the window with no Account row and no word Default; a pick keeps it open and changes the label, and the dialog's own pick stays as it was";
            try {
                await h.goto("agent");
                await h.ev(
                    // the top-level effortLevel is ignored for Opus 5.5, Sonnet 5.5, Haiku 5.5 and Fable 5.2 (spec section 4), so
                    // Sonnet 5.5 reads "Extra high" only because its own saved level says so
                    `window.__setClaudeSettings?.(${JSON.stringify({ model: "claude-opus-5-5", effortLevel: "xhigh", modelEfforts: { "claude-opus-5-5": "high", "claude-sonnet-5-5": "xhigh" } })})`
                );
                // the board in front (opened with no tie: the first agent is its bubble already), no window open
                await page(
                    `const B = await mod("app/view/boards/boardsplitstore.ts");
                    const O = await mod("app/view/agents/chatbubblestore.ts");
                    globalStore.set(O.bubbleOpenAtom, new Set());
                    globalStore.set(O.boardDraftsAtom, new Map());
                    B.openBoard(agentsModel(), undefined, ${JSON.stringify(PROJECT)}, ${JSON.stringify(BOARD_ID)});
                    return true;`
                );
                const stage = await until(() => page(`return document.querySelector("[data-board-stage]")?.getAttribute("data-board-stage") === ${JSON.stringify(STAGE_KEY)};`));
                const plus = await until(() => page(`return document.querySelector("[data-bubble-new]") != null;`));
                const dialogBefore = await page(
                    `const L = await mod("app/view/agents/launcherstore.ts");
                    return { model: globalStore.get(L.launcherModelAtom), effort: globalStore.get(L.launcherEffortAtom) };`
                );
                const pressed = await click("[data-bubble-new]");
                const opened = await until(() => page(`const w = document.querySelector(${JSON.stringify(DRAFT)}); return !!w && w.getClientRects().length > 0;`));
                await polishNap(600);
                const first = await words();
                // the menu: open it from the label
                const labelClicked = await click(LABEL);
                const menuUp = await until(async () => (await words()).open);
                await polishNap(500);
                const geo = await page(
                    `const rect = (el) => {
                        if (el == null) return null;
                        const r = el.getBoundingClientRect();
                        return { left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom) };
                    };
                    const label = document.querySelector(${JSON.stringify(LABEL)});
                    const menu = document.querySelector(${JSON.stringify(MENU)});
                    // the panel is the menu's parent (the reveal's own box); the fixed wrapper around it is the portal's
                    const panel = menu?.parentElement ?? null;
                    const l = rect(label);
                    const p = rect(panel);
                    const text = (document.querySelector("[data-launcher-model-box]")?.textContent ?? "").replace(/\\s+/g, " ").trim();
                    return {
                        label: l,
                        panel: p,
                        above: !!l && !!p && p.bottom <= l.top + 2,
                        inWindow: !!p && p.left >= 0 && p.top >= 0 && p.right <= innerWidth && p.bottom <= innerHeight,
                        items: [...document.querySelectorAll("[data-launcher-model-item]")].map((b) => b.getAttribute("data-launcher-model-item")),
                        efforts: [...document.querySelectorAll("[data-launcher-effort-item]")].map((b) => b.getAttribute("data-launcher-effort-item")),
                        account: document.querySelector('[data-launcher-account]') != null,
                        hasDefault: /default/i.test(text),
                        text: text.slice(0, 200),
                    };`
                );
                try {
                    await h.shot("cdp-shots/draft-model-menu-open.png");
                } catch (e) {
                    console.error(`draft-model-menu: the shot failed: ${e?.message ?? e}`);
                }
                // a pick keeps the menu open and changes the label: Sonnet 5.5, then Low
                const sonnetClicked = await click(`[data-launcher-model-item="claude-sonnet-5-5"]`);
                const sonnet = await until(async () => {
                    const w = await words();
                    return w.model === "Sonnet 5.5" && w.effort === "Extra high" && w.open;
                });
                const sonnetWords = await words();
                const lowClicked = await click(`[data-launcher-effort-item="low"]`);
                const low = await until(async () => {
                    const w = await words();
                    return w.effort === "Low" && w.open;
                });
                const lowWords = await words();
                // the label closes the menu; the draft window stays
                await click(LABEL);
                const closed = await until(async () => !(await words()).open);
                const after = await words();
                const dialogAfter = await page(
                    `const L = await mod("app/view/agents/launcherstore.ts");
                    return { model: globalStore.get(L.launcherModelAtom), effort: globalStore.get(L.launcherEffortAtom) };`
                );
                rec(
                    name,
                    stage &&
                        plus &&
                        pressed &&
                        opened &&
                        first.model === "Opus 5.5" &&
                        first.effort === "High" &&
                        labelClicked &&
                        menuUp &&
                        geo.above &&
                        geo.inWindow &&
                        geo.items.length >= 4 &&
                        geo.efforts.length >= 3 &&
                        !geo.account &&
                        !geo.hasDefault &&
                        sonnetClicked &&
                        sonnet &&
                        lowClicked &&
                        low &&
                        closed &&
                        after.draft &&
                        JSON.stringify(dialogBefore) === JSON.stringify(dialogAfter),
                    { stage, plus, pressed, opened, first, geo, sonnetWords, lowWords, closed, after, dialogBefore, dialogAfter }
                );
            } catch (e) {
                rec(name, false, `the step threw: ${String(e?.message ?? e)}`);
            } finally {
                // no draft, no window, and settings.json read from the file again; nothing was sent
                await h.ev(`window.__setClaudeSettings?.(null)`).catch(() => {});
                await page(
                    `const O = await mod("app/view/agents/chatbubblestore.ts");
                    globalStore.set(O.bubbleOpenAtom, new Set());
                    globalStore.set(O.boardDraftsAtom, new Map());
                    return true;`
                ).catch(() => {});
            }
            return steps;
        },
    };

    return [scenario, draftMenu];
}
