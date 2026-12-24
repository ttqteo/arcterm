// Scenario `chat-board-ref`: a board named in Chat by the `@` picker (refmention.ts boardRefs, refbadge.ts, chatrefbadge.tsx).
// One fixture claude agent over a real tab, in a mock roster, with a transcript whose first message names a board as
// `board:<id>`; two fixture boards of its project (the board commands stubbed in the page, boards-fixtures.mjs), the older one
// open on the stage (`[data-board-stage="<project>/<board>"]`, boardsplitstore.ts openBoard) with the agent as its bubble:
// the agent's Chat is the bubble's window, which opens as the board shows.
//
//   1. the message draws `board:<id>` as a badge: resolved, the Shapes mark, the board's name
//   1b. the bubble in focus shows the board's chip in its one-row box (`[data-chat-board-chip]`, chatboardchip.tsx): the
//       board's mark, 28px, its name in the label; a click attaches it to the next message and a second takes it off
//   1c. the cockpit answers `wsh board view` (UiBoardView, which the arc mod asks as a prompt goes) with that board and the
//       drawing in view, the other drawing once the row picks it, and nothing off the Agent surface
//   2. `@draw` in the box lists both boards, the one open on the stage first
//   3. Enter picks it: the box holds `board:<id> ` as text and draws it as the same badge
//   4. with the board closed the box has no chip; a click on the message's badge opens that board on the stage, the agent a
//      bubble of it, and the chip is back

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";
import { boxElements, installBoardStubs, putBoard, rectElement, removeBoardStubs } from "./boards-fixtures.mjs";

const NAME = "chat-board-ref";
const PROJECT = "chat-board-ref-fx";
const SESSION = "chat-board-ref-session";
const OPEN_ID = "b0a4d0a1";
const OPEN_NAME = "huong-luan-van";
const OTHER_ID = "b0a4d0b2";
const OTHER_NAME = "wavesrv-startup";
const AGENT_TITLE = `claude · ${PROJECT}`;
const WAIT_MS = 10000;
// two drawings far apart, so one is in view at a time; the board opens on the newest
const D1 = "f-one";
const D2 = "f-two";
const frame = (id, x, n, name) => rectElement(id, x, 0, 400, 260, { type: "frame", name, customData: { arcDrawing: n } });
const ELEMENTS = [
    ...boxElements("b-one", 60, 60, "K1").map((e) => ({ ...e, frameId: D1 })),
    frame(D1, 0, 1, "One"),
    ...boxElements("b-two", 6060, 60, "H7").map((e) => ({ ...e, frameId: D2 })),
    frame(D2, 6000, 2, "Two"),
];

const box = (id) => `document.querySelector('[data-agent-chat="${id}"] [data-agent-chat-composer] [data-chat-input]')`;
const bubbleBadge = (id, token) =>
    `document.querySelector('[data-agent-chat="${id}"] [data-chat-conversation] [data-chat-ref="${token}"]')`;

// what one badge shows, from an expression that finds the element carrying data-chat-ref; null when it is not there
const readBadge = (h, expr) =>
    h.ev(`(() => {
        const el = ${expr};
        if (!el) return null;
        return {
            state: el.getAttribute("data-ref-state"),
            mark: el.getAttribute("data-ref-mark"),
            name: el.querySelector("[data-ref-name]")?.textContent ?? null,
            title: el.getAttribute("title"),
        };
    })()`);

// the box's text as the agent receives it, from Lexical's own state (a badge draws a name, not its token)
const boxText = (id) =>
    `((e) => {
        const ed = e?.__lexicalEditor;
        if (!ed) return null;
        const text = (n) =>
            n.type === "ref-mention" ? n.raw
            : n.type === "linebreak" ? "\\n"
            : typeof n.text === "string" ? n.text
            : (n.children ?? []).map(text).join("");
        return ed.getEditorState().toJSON().root.children.map(text).join("\\n");
    })(${box(id)})`;

const mentionRows = (h) =>
    h.ev(`[...document.querySelectorAll("[data-chat-mentions] [data-chat-mention]")].map((li) => ({
        key: li.getAttribute("data-chat-mention"),
        text: li.textContent.trim(),
        selected: li.getAttribute("aria-selected") === "true",
    }))`);

async function key(h, k) {
    for (const type of ["keyDown", "keyUp"]) await h.cdp("Input.dispatchKeyEvent", { type, ...k });
}
const ENTER = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 };

export default function (kit) {
    const { waveService, polishWaitFor, polishNap, ahReload, GRID_KEY, GRID_EMPTY } = kit;
    const { makeTab, closeTabs } = AC.tabFixtures({ waveService });
    // board.bubbles: which agents are bubbles of which board (saved), so the run starts with none and leaves none
    const LS_KEYS = [GRID_KEY, "agent.chatmode", "agent.openboards", "board.bubbles"];

    const scenario = {
        name: NAME,
        surface: "agent",

        async arrange(h) {
            const ctx = { prev: {}, dir: mkdtempSync(join(tmpdir(), "verify-chat-board-ref-")) };
            let at = "reading the keys";
            try {
                for (const k of LS_KEYS) ctx.prev[k] = await h.ev(`localStorage.getItem(${JSON.stringify(k)})`);

                at = "writing the transcript";
                const base = Date.now() - 3_600_000;
                const o = (sec) => ({ cwd: ctx.dir, ts: new Date(base + sec * 1000).toISOString() });
                ctx.transcript = AC.writeTranscript(ctx.dir, SESSION, [
                    AC.userText(`board:${OPEN_ID} tách khung 4 thành 3 ô`, o(0)),
                    AC.assistantText("Đã nhờ board vẽ lại khung 4.", o(4)),
                ]);

                at = "resetting the grid";
                await h.ev(`localStorage.setItem(${JSON.stringify(GRID_KEY)}, ${JSON.stringify(JSON.stringify(GRID_EMPTY))})`);
                await h.ev(`localStorage.removeItem("agent.chatmode")`);
                await h.ev(`localStorage.removeItem("board.bubbles")`);
                if (!(await ahReload(h))) throw new Error("the page did not come back after the reload");
                await h.goto("agent");

                at = "making the tab";
                // cmd:cwd gives the chat a folder: its `@` list opens only for a chat with one (useFileMention shuts with no base),
                // and the fixture's project is not registered, so the block's own folder is the only one it can have
                ctx.agent = await makeTab(h, ctx, {
                    label: PROJECT,
                    blockMeta: { view: "term", "cmd:cwd": ctx.dir, "agent:transcriptpath": ctx.transcript },
                });

                at = "setting the roster";
                await AC.setRoster(h, [
                    {
                        project: PROJECT,
                        task: "",
                        agent: "claude",
                        model: "opus",
                        state: "idle",
                        idleSince: Date.now() - 60_000,
                        id: ctx.agent.tabId,
                        name: AGENT_TITLE,
                        blockId: ctx.agent.blockId,
                        transcriptPath: ctx.transcript,
                    },
                ]);

                at = "stubbing the boards";
                await installBoardStubs(h);
                const agent = { tabid: ctx.agent.tabId, title: AGENT_TITLE };
                // the open board is the older one, so only its being open puts it first
                await putBoard(h, { id: OPEN_ID, name: OPEN_NAME, project: PROJECT, agent, elements: ELEMENTS, createdts: Date.now() - 7_200_000 });
                await putBoard(h, { id: OTHER_ID, name: OTHER_NAME, project: PROJECT, agent, createdts: Date.now() - 60_000 });
                await AC.focusAgent(h, ctx.agent.tabId);
                // the board is open on the stage and reads this Chat: its tie (the agent) becomes its bubble and the focus, and
                // the bubble's window (Chat) opens over it
                await AC.agentPage(
                    h,
                    `const S = await mod("app/view/boards/boardsplitstore.ts");
                    S.openBoard(agentsModel(), ${JSON.stringify(ctx.agent.tabId)}, ${JSON.stringify(PROJECT)}, ${JSON.stringify(OPEN_ID)});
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
                rec("0. the fixture agent and boards", false, ctx.arrangeError);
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
            const token = `board:${OPEN_ID}`;

            await run("1. the message draws board:<id> as a resolved badge with the Shapes mark and the board's name", async (name) => {
                const seen = await polishWaitFor(h, `${bubbleBadge(A, token)}?.getAttribute("data-ref-state") === "resolved"`, WAIT_MS);
                const badge = await readBadge(h, bubbleBadge(A, token));
                await polishNap(300);
                await h.shot(`cdp-shots/${NAME}-bubble.png`);
                rec(name, seen && badge?.mark === "board" && badge?.name === OPEN_NAME, { seen, badge });
            });

            // the chip in the agent's chat box (chatboardchip.tsx): there while the agent is a bubble of an open board
            const CHIP = `[data-agent-chat="${A}"] [data-chat-board-chip]`;
            const readChip = () =>
                h.ev(`(() => {
                    const el = document.querySelector(${JSON.stringify(CHIP)});
                    if (!el) return null;
                    const b = el.getBoundingClientRect();
                    const box = el.closest("[data-chat-box]");
                    return { state: el.getAttribute("data-chat-board-chip"), pressed: el.getAttribute("aria-pressed"), label: el.getAttribute("aria-label") ?? "", width: Math.round(b.width), shown: b.width > 0 && b.height > 0, layout: box?.getAttribute("data-chat-box-layout") ?? null };
                })()`);

            await run("1b. the board's bubble, in focus, shows the board's chip in its window: a 28px dashed mark naming the board, the box one row; a click picks it (solid) and a second takes it off", async (name) => {
                const windowed = await polishWaitFor(h, `document.querySelector('[data-agent-terminal="${A}"]')?.getAttribute("data-cell-look") === "window"`, WAIT_MS);
                const seen = await polishWaitFor(h, `document.querySelectorAll(${JSON.stringify(CHIP)}).length === 1`, WAIT_MS);
                const off = await readChip();
                await polishNap(300);
                await h.shot(`cdp-shots/${NAME}-chip.png`);
                await h.ev(`document.querySelector(${JSON.stringify(CHIP)})?.click()`);
                const pickedUp = await polishWaitFor(h, `document.querySelector(${JSON.stringify(CHIP)})?.getAttribute("data-chat-board-chip") === "on"`, WAIT_MS);
                const on = await readChip();
                await h.ev(`document.querySelector(${JSON.stringify(CHIP)})?.click()`);
                const takenOff = await polishWaitFor(h, `document.querySelector(${JSON.stringify(CHIP)})?.getAttribute("data-chat-board-chip") === "off"`, WAIT_MS);
                rec(
                    name,
                    windowed &&
                        seen &&
                        off?.state === "off" &&
                        off.pressed === "false" &&
                        off.shown &&
                        off.label.includes(OPEN_NAME) &&
                        off.width === 28 &&
                        off.layout === "row" &&
                        pickedUp &&
                        on?.pressed === "true" &&
                        takenOff,
                    { windowed, seen, off, on, pickedUp, takenOff }
                );
            });

            await run("1c. the cockpit says which drawing is in view: the newest, then the one picked, and none off the Agent surface", async (name) => {
                const ask = (want) =>
                    AC.agentPage(
                        h,
                        `const { RpcApi } = await mod("app/store/wshclientapi.ts");
                        const { TabRpcClient } = await mod("app/store/wshrpcutil.ts");
                        let view = null;
                        await until(async () => {
                            view = await RpcApi.UiBoardViewCommand(TabRpcClient, { callerblockid: ${JSON.stringify(ctx.agent.blockId)} }, { route: "cockpit" });
                            return (view?.drawingid ?? null) === ${JSON.stringify(want)};
                        }, ${WAIT_MS});
                        return view;`
                    );
                const newest = await ask(D2);
                await AC.agentPage(
                    h,
                    `const S = await mod("app/view/boards/boardstore.ts");
                    globalStore.set(S.boardPickAtom(${JSON.stringify(OPEN_ID)}), { drawingId: ${JSON.stringify(D1)}, ts: Date.now() });
                    return true;`
                );
                const picked = await ask(D1);
                await h.goto("cockpit");
                const away = await ask(null);
                await h.goto("agent");
                rec(
                    name,
                    newest?.boardid === OPEN_ID &&
                        newest.drawingid === D2 &&
                        newest.drawingn === 2 &&
                        newest.drawings === 2 &&
                        picked?.drawingid === D1 &&
                        picked.drawingtitle === "One" &&
                        away?.boardid == null,
                    { newest, picked, away }
                );
            });

            await run("2. `@draw` lists both boards, the one open on the stage first", async (name) => {
                // the box's chat has a folder (its block's cmd:cwd, which arrange set) before anything is typed: a chat with none
                // opens no `@` list, and the page reads the block's meta a moment after the server wrote it
                const folder = await AC.agentPage(
                    h,
                    `const atom = WOS.getWaveObjectAtom(WOS.makeORef("block", ${JSON.stringify(ctx.agent.blockId)}));
                    return await until(() => !!globalStore.get(atom)?.meta?.["cmd:cwd"], ${WAIT_MS});`
                );
                const composer = await polishWaitFor(h, `!!${box(A)}`, WAIT_MS);
                await h.ev(`${box(A)}?.focus()`);
                await h.cdp("Input.insertText", { text: "vẽ thêm @draw" });
                const listed = await polishWaitFor(
                    h,
                    `document.querySelectorAll('[data-chat-mentions] [data-chat-mention^="ref:board:"]').length === 2`,
                    WAIT_MS
                );
                const rows = await mentionRows(h);
                await polishNap(300);
                await h.shot(`cdp-shots/${NAME}-picker.png`);
                const boards = rows.filter((r) => r.key.startsWith("ref:board:"));
                rec(
                    name,
                    listed && boards[0]?.key === `ref:board:${OPEN_ID}` && boards[0].text.includes(OPEN_NAME) && boards[1]?.key === `ref:board:${OTHER_ID}`,
                    { folder, composer, listed, rows }
                );
            });

            await run("3. Enter picks the open board: the box holds `board:<id> ` and draws it as the same badge", async (name) => {
                await key(h, ENTER);
                const drawn = await polishWaitFor(h, `${box(A)}?.querySelector('[data-chat-ref="${token}"]')?.getAttribute("data-ref-state") === "resolved"`, WAIT_MS);
                const text = await h.ev(boxText(A));
                const badge = await readBadge(h, `${box(A)}?.querySelector('[data-chat-ref="${token}"]')`);
                await polishNap(300);
                await h.shot(`cdp-shots/${NAME}-box.png`);
                rec(name, drawn && text === `vẽ thêm ${token} ` && badge?.mark === "board" && badge?.name === OPEN_NAME, { drawn, text, badge });
            });

            await run("4. a click on the message's badge opens that board on the stage, the agent a bubble of it", async (name) => {
                await AC.agentPage(
                    h,
                    `const S = await mod("app/view/boards/boardsplitstore.ts");
                    for (const b of [...globalStore.get((await mod("app/view/boards/boardentries.ts")).openBoardsAtom).values()]) S.closeBoard(agentsModel(), b);
                    return true;`
                );
                // a bubble of a closed board is offered none: with the board closed the agent shows alone and its box has no chip
                const chipGone = await polishWaitFor(h, `document.querySelectorAll(${JSON.stringify(CHIP)}).length === 0`, WAIT_MS);
                await polishNap(300);
                const opened = await h.ev(`(() => { const b = ${bubbleBadge(A, token)}?.closest('[role="button"]'); b?.click(); return !!b; })()`);
                const split = await (async () => {
                    const end = Date.now() + WAIT_MS;
                    let s = null;
                    while (Date.now() < end) {
                        s = await AC.agentPage(
                            h,
                            `const S = await mod("app/view/boards/boardsplitstore.ts");
                            return ([...globalStore.get((await mod("app/view/boards/boardentries.ts")).openBoardsAtom).values()][0] ?? null);`
                        );
                        if (s?.boardId === OPEN_ID) break;
                        await polishNap(250);
                    }
                    return s;
                })();
                // the click is openBoard: the board is on the stage, the grid's one cell, and the agent that wrote the message
                // (the board's tie) is a bubble of it
                const cell = await polishWaitFor(h, `document.querySelectorAll('[data-board-stage="${PROJECT}/${OPEN_ID}"] [data-board-cell="${OPEN_ID}"]').length === 1`, WAIT_MS);
                const bubble = await polishWaitFor(h, `document.querySelectorAll('[data-chat-bubbles] [data-chat-bubble="${A}"]').length === 1`, WAIT_MS);
                const cells = await h.ev(`document.querySelector("[data-agent-grid]")?.dataset.agentGridCount ?? null`);
                // the board is open again, so its bubble's box offers the chip again
                const chipBack = await polishWaitFor(h, `document.querySelectorAll(${JSON.stringify(CHIP)}).length === 1`, WAIT_MS);
                await polishNap(600);
                await h.shot(`cdp-shots/${NAME}-opened.png`);
                rec(
                    name,
                    chipGone && opened && cell && bubble && chipBack && cells === "1" && split?.boardId === OPEN_ID && split?.project === PROJECT,
                    { chipGone, split, cell, bubble, chipBack, cells }
                );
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
            await step("close the board split", () =>
                AC.agentPage(
                    h,
                    `const S = await mod("app/view/boards/boardsplitstore.ts");
                    for (const b of [...globalStore.get((await mod("app/view/boards/boardentries.ts")).openBoardsAtom).values()]) S.closeBoard(agentsModel(), b);
                    return true;`
                )
            );
            await step("restore the board commands", () => removeBoardStubs(h));
            await step("restore the roster", () => AC.restoreRoster(h));
            await step("close the fixture tab", () => closeTabs(h, ctx));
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
