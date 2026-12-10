// Scenario `boards-library`: Library → Boards. The list of the boards agents drew, with a thumbnail each, and what a row
// opens: the board's overview beside the list, whether its agent runs or not (a large preview, who drew it, its counts,
// Open conversation, Open on Agent), never a canvas: the canvas is the Agent surface's. Open on Agent puts the board alone
// on the stage (`[data-board-stage="<project>/<board>"]`, the one cell of the terminal grid), a live agent's with that agent
// as a bubble in its corner. The stage's own canvas, Edit, status line and chat picker are boards-split's and boards-chat's.
//
// One fixture claude agent over a real tab (no controller, so nothing runs) is the live one; the other boards belong to
// agents that are not in the roster, which is how an ended agent reads. The board commands are stubbed in the page
// (boards-fixtures.mjs): no real drawer runs and wavesrv holds no board. The app bar's project is set to the fixture
// project, and put back at teardown.
//
//   list      [data-library-boards-list] > [data-library-board="<id>"] with [data-library-board-name],
//             [data-library-board-agent-line], [data-library-board-summary], [data-library-board-thumb]
//   open      [data-library-board-open="<id>"]: the overview, with [data-library-board-title], [data-library-board-state],
//             [data-library-board-conversation], [data-library-board-open-stage] (Open on Agent) and the preview
//             [data-library-board-preview="ready|none"], or [data-library-board-preview-missing] for a board with no shapes
//   empty     [data-library-boards-empty]
//   menu      a row's right-click: [data-context-menu] [data-menu-item="<label>"] (step 9c)

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";
import { boardCalls, boardPage, boxElements, installBoardStubs, putBoard, removeBoardStubs } from "./boards-fixtures.mjs";

const NAME = "boards-library";
const PROJECT = "boards-library-fx";
const OTHER_PROJECT = "boards-library-other";
const EMPTY_PROJECT = "boards-library-empty";
const SESSION = "boards-library-session";
const SESSION_ENDED = "boards-library-ended-session";
const WAIT_MS = 15000;
const REPLY = "The host makes a fresh key on every launch so no other process can reach the last session's wavesrv.";

const B_ENDED = "b0b1b001"; // wavesrv-startup: its agent ended; the newest
const B_LIVE = "b0b1b002"; // jobslot-queue: its agent is in the roster
const B_OLD = "b0b1b003"; // council-rounds: ended, three days old
const B_OTHER = "b0b1b004"; // another project's board
const B_EMPTY = "b0b1b005"; // step 6's board with nothing drawn on it, there only while that step runs
const N_ENDED = "wavesrv-startup";
const N_LIVE = "jobslot-queue";
const N_OLD = "council-rounds";
const N_OTHER = "retro-flow";
const N_EMPTY = "empty-notes";

const T_DRAWN = "t-drawn";
const T_FWD = "t-forwarded";

const q = JSON.stringify;
const KEY_3 = { key: "3", code: "Digit3", windowsVirtualKeyCode: 51 };

// a filled box, so a click anywhere inside it selects it
const filled = (elements, background) => elements.map((e) => (e.type === "rectangle" ? { ...e, backgroundColor: background } : e));

const ELEMENTS_ENDED = [
    ...filled(boxElements("tauri-host", 40, 40, "Tauri host"), "#a5d8ff"),
    ...filled(boxElements("auth-key", 300, 40, "auth key"), "#ffec99"),
    ...filled(boxElements("sqlite", 170, 200, "SQLite"), "#b2f2bb"),
];
const ELEMENTS_LIVE = [...filled(boxElements("queue", 40, 40, "queue"), "#ffd8a8"), ...filled(boxElements("slot", 300, 40, "slot"), "#d0bfff")];
const ELEMENTS_OLD = filled(boxElements("round", 40, 40, "round"), "#ffc9c9");
const ELEMENTS_OTHER = filled(boxElements("retro", 40, 40, "retro"), "#c3fae8");

export default function (kit) {
    const { waveService, polishNap, ahReload, GRID_KEY, GRID_EMPTY } = kit;
    const { makeTab, closeTabs } = AC.tabFixtures({ waveService });
    // board.bubbles: which agents are bubbles of which board (saved), so the run starts with none and leaves none
    const LS_KEYS = [GRID_KEY, "agent.chatmode", "agent.openboards", "board.bubbles"];

    const scenario = {
        name: NAME,
        surface: "library",

        async arrange(h) {
            const ctx = { prev: {}, dir: mkdtempSync(join(tmpdir(), "verify-blib-")) };
            let at = "reading the keys";
            try {
                for (const k of LS_KEYS) ctx.prev[k] = await h.ev(`localStorage.getItem(${q(k)})`);
                ctx.prevFilter = await AC.agentPage(h, `return globalStore.get(agentsModel().projectFilterAtom);`);

                at = "writing the transcript";
                const base = Date.now() - 3_600_000;
                const o = (sec) => ({ cwd: AC.FIXTURE_DIR, ts: new Date(base + sec * 1000).toISOString() });
                ctx.transcript = AC.writeTranscript(ctx.dir, SESSION, [
                    AC.userText("How does the job queue work? Draw it on a board.", o(0)),
                    AC.assistantText("I asked the drawer to draw it on the board jobslot-queue.", o(20)),
                ]);

                at = "resetting the grid";
                await h.ev(`localStorage.setItem(${q(GRID_KEY)}, ${q(JSON.stringify(GRID_EMPTY))})`);
                await h.ev(`localStorage.removeItem("agent.chatmode")`);
                await h.ev(`localStorage.removeItem("board.bubbles")`);
                if (!(await ahReload(h))) throw new Error("the page did not come back after the reload");
                await h.goto("agent");

                at = "making the live agent's tab";
                ctx.agent = await makeTab(h, ctx, {
                    label: PROJECT,
                    blockMeta: { view: "term", "agent:transcriptpath": ctx.transcript },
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
                        usage: { contextpct: 12 },
                        id: ctx.agent.tabId,
                        name: "claude · jobqueue",
                        blockId: ctx.agent.blockId,
                        transcriptPath: ctx.transcript,
                    },
                ]);

                at = "stubbing the board commands";
                await installBoardStubs(h);
                const now = Date.now();
                const gone = (n, title, sessionid) => ({ tabid: `boards-library-gone-${n}`, title, sessionid });
                // wavesrv-startup: a drawn turn, then a question forwarded to the agent and answered there
                await putBoard(h, {
                    id: B_ENDED,
                    name: N_ENDED,
                    project: PROJECT,
                    agent: gone(1, "claude · startup", SESSION_ENDED),
                    createdts: now - 7_200_000,
                    elements: ELEMENTS_ENDED,
                    turns: [
                        {
                            id: T_DRAWN,
                            ts: now - 3_600_000,
                            kind: "ask",
                            question: "draw how wavesrv starts",
                            title: "Draw how wavesrv starts",
                            state: "answered",
                            added: 2,
                            shapeids: ["tauri-host", "auth-key"],
                            startedts: now - 3_600_000,
                            answeredts: now - 3_590_000,
                        },
                        {
                            id: T_FWD,
                            ts: now - 1_800_000,
                            kind: "ask",
                            question: "Why is the auth key new on every launch?",
                            on: "auth key",
                            selectedids: ["auth-key"],
                            state: "forwarded",
                            forward: { state: "replied", sentts: now - 1_799_000, reply: REPLY, replyts: now - 1_780_000 },
                        },
                    ],
                });
                await putBoard(h, {
                    id: B_LIVE,
                    name: N_LIVE,
                    project: PROJECT,
                    agent: { tabid: ctx.agent.tabId, title: "claude · jobqueue" },
                    createdts: now - 21_600_000,
                    elements: ELEMENTS_LIVE,
                    turns: [
                        {
                            id: "t-live-1",
                            ts: now - 18_000_000,
                            kind: "request",
                            question: "draw the queue",
                            title: "Draw the queue",
                            state: "answered",
                            added: 2,
                            shapeids: ["queue", "slot"],
                            startedts: now - 18_000_000,
                            answeredts: now - 17_990_000,
                        },
                    ],
                });
                await putBoard(h, {
                    id: B_OLD,
                    name: N_OLD,
                    project: PROJECT,
                    agent: gone(2, "claude · council", undefined),
                    createdts: now - 4 * 86_400_000,
                    elements: ELEMENTS_OLD,
                    turns: [
                        {
                            id: "t-old-1",
                            ts: now - 3 * 86_400_000,
                            kind: "request",
                            question: "draw the rounds",
                            title: "Draw the rounds",
                            state: "answered",
                            added: 1,
                            shapeids: ["round"],
                            startedts: now - 3 * 86_400_000,
                            answeredts: now - 3 * 86_400_000 + 10_000,
                        },
                    ],
                });
                await putBoard(h, {
                    id: B_OTHER,
                    name: N_OTHER,
                    project: OTHER_PROJECT,
                    agent: gone(3, "claude · retro", undefined),
                    createdts: now - 8 * 86_400_000,
                    elements: ELEMENTS_OTHER,
                    turns: [],
                });
                at = "setting the app bar's project";
                await AC.agentPage(h, `globalStore.set(agentsModel().projectFilterAtom, ${q(PROJECT)}); return true;`);
            } catch (e) {
                ctx.arrangeError = `${at}: ${String(e?.message ?? e)}`;
            }
            return ctx;
        },

        async assert(h, ctx) {
            const steps = [];
            const rec = (step, ok, detail) => steps.push({ step, ok: !!ok, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
            if (ctx.arrangeError != null) {
                rec("0. the fixture agent and the stubbed boards", false, ctx.arrangeError);
                return steps;
            }
            const run = async (name, fn) => {
                try {
                    await fn(name);
                } catch (e) {
                    rec(name, false, `the step threw: ${String(e?.message ?? e)}`);
                }
            };
            const shot = async (name) => {
                try {
                    await h.shot(`cdp-shots/boards-library-${name}.png`);
                } catch (e) {
                    console.error(`boards-library: the shot ${name} failed: ${e?.message ?? e}`);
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

            const A = ctx.agent.tabId;
            const OPEN = (id) => `[data-library-board-open="${id}"]`;
            const text = (sel) => h.ev(`(document.querySelector(${q(sel)})?.textContent ?? null)?.replace(/\\s+/g, " ").trim() ?? null`);
            const count = (sel) => h.ev(`document.querySelectorAll(${q(sel)}).length`);
            const click = (sel) => h.ev(`(() => { const el = document.querySelector(${q(sel)}); if (!el) return false; el.click(); return true; })()`);
            // blurred first: a tab key is Library's only while no field or button holds the focus
            const press = async (k) => {
                await h.ev("document.activeElement?.blur?.()");
                for (const type of ["keyDown", "keyUp"]) {
                    await h.cdp("Input.dispatchKeyEvent", { type, ...k });
                }
                await polishNap(300);
            };
            const setSearch = (value) =>
                h.ev(`(() => {
                    const el = document.querySelector("[data-library-boards-search]");
                    if (!el) return false;
                    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, ${q(value)});
                    el.dispatchEvent(new Event("input", { bubbles: true }));
                    return true;
                })()`);
            // the list as drawn, in order
            const rowsNow = () =>
                h.ev(`[...document.querySelectorAll("[data-library-boards-list] [data-library-board]")].map((row) => ({
                    id: row.getAttribute("data-library-board"),
                    agent: row.getAttribute("data-library-board-agent"),
                    name: (row.querySelector("[data-library-board-name]")?.textContent ?? "").trim(),
                    project: (row.querySelector("[data-library-board-project-name]")?.textContent ?? "").trim(),
                    agentLine: (row.querySelector("[data-library-board-agent-line]")?.textContent ?? "").trim(),
                    summary: (row.querySelector("[data-library-board-summary]")?.textContent ?? "").trim(),
                    thumb: row.querySelector("[data-library-board-thumb]")?.getAttribute("data-library-board-thumb") ?? null,
                    thumbSrc: (row.querySelector("[data-library-board-thumb] img")?.getAttribute("src") ?? "").slice(0, 26),
                    selected: row.getAttribute("aria-current") === "true",
                }))`);
            const ids = (rows) => rows.map((r) => r.id);
            const lib = (body) => boardPage(h, `const L = await mod("app/view/library/librarystore.ts"); ${body}`);
            const libState = () =>
                lib(`return {
                    tab: globalStore.get(L.libraryTabAtom),
                    sel: globalStore.get(L.libraryBoardSelAtom),
                    conv: globalStore.get(L.libraryConvViewAtom),
                    session: globalStore.get(agentsModel().sessionsSelAtom),
                    surface: globalStore.get(agentsModel().surfaceAtom),
                };`);
            const active = () => h.ev(`document.querySelector("[data-library]")?.getAttribute("data-library-active") ?? null`);
            // the overview as drawn: its texts, whether a canvas or Edit is in it (never), and its preview
            const overview = (id) =>
                h.ev(`(() => {
                    const o = document.querySelector(${q(OPEN(id))});
                    if (o == null) return null;
                    const t = (sel) => (o.querySelector(sel)?.textContent ?? "").replace(/\\s+/g, " ").trim();
                    const open = o.querySelector("[data-library-board-open-stage]");
                    return {
                        title: t("[data-library-board-title]"),
                        state: t("[data-library-board-state]"),
                        conversation: t("[data-library-board-conversation]"),
                        open: open == null ? null : { label: t("[data-library-board-open-stage]"), disabled: open.disabled },
                        preview: o.querySelector("[data-library-board-preview]")?.getAttribute("data-library-board-preview") ?? null,
                        previewSrc: (o.querySelector("[data-library-board-preview] img")?.getAttribute("src") ?? "").slice(0, 26),
                        missing: t("[data-library-board-preview-missing]"),
                        canvases: o.querySelectorAll("[data-board-canvas]").length,
                        edits: o.querySelectorAll("[data-board-edit], [data-board-strip], [data-board-status]").length,
                    };
                })()`);
            const closeAll = () =>
                boardPage(
                    h,
                    `const S = await mod("app/view/boards/boardsplitstore.ts");
                    for (const b of [...globalStore.get((await mod("app/view/boards/boardentries.ts")).openBoardsAtom).values()]) S.closeBoard(agentsModel(), b);
                    return true;`
                );
            const stageState = () =>
                boardPage(
                    h,
                    `const BB = await mod("app/view/boards/boardbubblesstore.ts");
                    return {
                        open: [...globalStore.get((await mod("app/view/boards/boardentries.ts")).openBoardsAtom).keys()],
                        surface: globalStore.get(agentsModel().surfaceAtom),
                        stage: globalStore.get(BB.stageShownAtom(agentsModel())),
                        bubbles: globalStore.get(BB.boardBubblesAtom),
                    };`
                );

            // --- 1. the tab strip names 3 in Boards' tooltip (no digit beside a label; the key is the tab's
            // aria-keyshortcuts), and the key 3 opens it ---
            await run("1. Library's tab row names 3 in Boards' tooltip, and the key 3 opens the tab", async (name) => {
                await h.goto("library");
                await h.ev(`document.querySelector('[data-library-tab="conversations"]')?.click()`);
                await until(async () => (await active()) === "conversations");
                const tabs = await h.ev(`[...document.querySelectorAll("[data-library-tab]")].map((t) => ({
                    tab: t.getAttribute("data-library-tab"),
                    key: t.getAttribute("aria-keyshortcuts") ?? "",
                    tip: t.getAttribute("title"),
                    label: t.textContent.replace(/\\s+/g, " ").trim(),
                }))`);
                await press(KEY_3);
                const opened = await until(async () => (await active()) === "boards");
                const listed = await until(async () => (await count(`[data-library-boards-list] [data-library-board]`)) >= 3);
                await shot("1-tab");
                const boards = tabs.find((t) => t.tab === "boards");
                rec(
                    name,
                    tabs.map((t) => t.tab).join() === "conversations,canvases,boards" &&
                        boards?.key === "3" &&
                        boards.tip === "Boards (3)" &&
                        tabs.every((t) => !t.label.match(/\d/)) &&
                        boards.label.startsWith("Boards") &&
                        opened &&
                        listed,
                    { tabs, opened, listed }
                );
            });

            // --- 2. the list: three boards of the app bar's project, with thumbnails, who drew them, the counts ---
            await run("2. the list shows the project's three boards, newest first, each with a thumbnail, its agent's state and its counts", async (name) => {
                const ready = await until(async () => {
                    const rows = await rowsNow();
                    return rows.length === 3 && rows.every((r) => r.thumb === "ready");
                });
                const rows = await rowsNow();
                await shot("2-list");
                const [ended, live, old] = rows;
                const when = /drawn (\d\d:\d\d|\d+ [A-Z][a-z]{2})$/;
                rec(
                    name,
                    ready &&
                        ids(rows).join() === [B_ENDED, B_LIVE, B_OLD].join() &&
                        ended.name === N_ENDED &&
                        ended.agent === "ended" &&
                        ended.agentLine === "claude · startup · ended" &&
                        /^2 turns · 3 shapes · drawn /.test(ended.summary) &&
                        when.test(ended.summary) &&
                        live.name === N_LIVE &&
                        live.agent === "running" &&
                        live.agentLine === "claude · jobqueue · running" &&
                        /^1 turn · 2 shapes · drawn /.test(live.summary) &&
                        old.name === N_OLD &&
                        old.agent === "ended" &&
                        /^1 turn · 1 shape · drawn \d+ [A-Z][a-z]{2}$/.test(old.summary) &&
                        // the project is the app bar's: no row names it
                        rows.every((r) => r.project === "") &&
                        rows.every((r) => r.thumbSrc.startsWith("data:image/svg+xml")),
                    { ready, rows }
                );
            });

            // --- 3. no project picked: every project's boards, each naming its project ---
            await run("3. with no project picked the list holds every project's boards and each row names its project", async (name) => {
                await AC.agentPage(h, `globalStore.set(agentsModel().projectFilterAtom, "all"); return true;`);
                const grew = await until(async () => (await count(`[data-library-boards-list] [data-library-board]`)) === 4);
                const rows = await rowsNow();
                await shot("3-every-project");
                const other = rows.find((r) => r.id === B_OTHER);
                await AC.agentPage(h, `globalStore.set(agentsModel().projectFilterAtom, ${q(PROJECT)}); return true;`);
                const back = await until(async () => (await count(`[data-library-boards-list] [data-library-board]`)) === 3);
                rec(
                    name,
                    grew &&
                        back &&
                        rows.length === 4 &&
                        // newest first across projects: the other project's is the oldest
                        rows.at(-1)?.id === B_OTHER &&
                        other?.name === N_OTHER &&
                        rows.every((r) => r.project !== "") &&
                        other.project === OTHER_PROJECT &&
                        rows.filter((r) => r.id !== B_OTHER).every((r) => r.project === PROJECT),
                    { rows: rows.map((r) => ({ id: r.id, project: r.project })), grew, back }
                );
            });

            // --- 4. the search filters by name ---
            await run("4. the search box filters the list to one board by name, and clearing it brings the rest back", async (name) => {
                await setSearch("job");
                const filtered = await until(async () => (await count(`[data-library-boards-list] [data-library-board]`)) === 1);
                const one = ids(await rowsNow());
                await shot("4-search");
                await setSearch("nothing like it");
                const none = await until(async () => (await count("[data-library-boards-none]")) === 1);
                const noneText = await text("[data-library-boards-none]");
                await setSearch("");
                const back = await until(async () => (await count(`[data-library-boards-list] [data-library-board]`)) === 3);
                rec(
                    name,
                    filtered && one.join() === B_LIVE && none && noneText === 'No board named "nothing like it".' && back,
                    { filtered, one, noneText, back }
                );
            });

            // --- 5. an ended agent's board: its overview, a preview and no canvas ---
            await run("5. selecting the ended board shows its overview in Library: a large preview, who drew it and its counts, Open conversation and Open on Agent, and no canvas", async (name) => {
                const clicked = await click(`[data-library-board="${B_ENDED}"]`);
                const shown = await until(async () => (await count(OPEN(B_ENDED))) === 1);
                const ready = await until(async () => (await overview(B_ENDED))?.preview === "ready");
                const o = await overview(B_ENDED);
                const st = await libState();
                const selectedRow = (await rowsNow()).find((r) => r.selected)?.id;
                await polishNap(300);
                await shot("5-ended-board");
                rec(
                    name,
                    clicked &&
                        shown &&
                        ready &&
                        st.tab === "boards" &&
                        st.sel?.boardId === B_ENDED &&
                        st.sel?.project === PROJECT &&
                        st.surface === "library" &&
                        selectedRow === B_ENDED &&
                        o.title === N_ENDED &&
                        /^claude · startup · ended · 2 turns · 3 shapes · drawn /.test(o.state) &&
                        o.conversation === "Open conversation" &&
                        o.open?.label === "Open on Agent" &&
                        o.open.disabled === false &&
                        o.previewSrc.startsWith("data:image/svg+xml") &&
                        // the canvas, Edit and the status line are the Agent surface's
                        o.canvases === 0 &&
                        o.edits === 0 &&
                        (await count(`[data-board-canvas="${B_ENDED}"]`)) === 0,
                    { st, selectedRow, o }
                );
            });

            // --- 6. a board with nothing on it says so in the preview's place ---
            await run("6. a board with no shapes (its list row has no shapes, as the wire omits 0) shows Nothing drawn yet where the preview would be", async (name) => {
                const now = Date.now();
                await putBoard(h, { id: B_EMPTY, name: N_EMPTY, project: PROJECT, agent: { tabid: "boards-library-gone-4", title: "claude · notes" }, createdts: now - 600_000, elements: [], turns: [] });
                const listed = await until(async () => (await count(`[data-library-board="${B_EMPTY}"]`)) === 1);
                const wire = await boardPage(
                    h,
                    `const rows = (await RpcApi.BoardListCommand(null, { project: ${q(PROJECT)} })).boards;
                    const row = rows.find((b) => b.id === ${q(B_EMPTY)});
                    return row == null ? null : { hasShapes: "shapes" in row };`
                );
                const clicked = await click(`[data-library-board="${B_EMPTY}"]`);
                const shown = await until(async () => (await overview(B_EMPTY))?.missing !== "");
                const o = await overview(B_EMPTY);
                await shot("6-empty-board");
                // the ended board is open again as steps 7 and 10 expect it, and the fixture goes
                const back = (await click(`[data-library-board="${B_ENDED}"]`)) && (await until(async () => (await count(OPEN(B_ENDED))) === 1));
                await boardPage(
                    h,
                    `delete fx.boards[${q(B_EMPTY)}];
                    delete fx.talks[${q(B_EMPTY)}];
                    delete fx.files[${q(B_EMPTY)}];
                    delete fx.inbox[${q(B_EMPTY)}];
                    await feed({ project: ${q(PROJECT)}, boardid: ${q(B_EMPTY)}, what: "list" });
                    return true;`
                );
                const gone = await until(async () => (await count(`[data-library-board="${B_EMPTY}"]`)) === 0);
                rec(
                    name,
                    listed &&
                        wire?.hasShapes === false &&
                        clicked &&
                        shown &&
                        o.missing === "Nothing drawn yet. Open it on Agent to ask with @board or draw." &&
                        o.preview === null &&
                        gone &&
                        back,
                    { wire, o, gone, back }
                );
            });

            // --- 7. Open conversation lands on Conversations with the agent's session ---
            await run("7. Open conversation opens Library's Conversations tab on the board's agent session", async (name) => {
                const clicked = await click(`${OPEN(B_ENDED)} [data-library-board-conversation]`);
                const landed = await until(async () => (await active()) === "conversations");
                const st = await libState();
                await polishNap(500);
                await shot("7-conversation");
                rec(
                    name,
                    clicked && landed && st.tab === "conversations" && st.conv === "session" && st.session === `claude:${SESSION_ENDED}` && st.surface === "library",
                    st
                );
            });

            // --- 8. a live agent's board: its overview too, then Open on Agent puts it on the stage with its agent a bubble ---
            await run("8. selecting the live agent's board shows its overview in Library; Open on Agent puts it alone on the stage, its agent a bubble in the corner, the grid's one cell", async (name) => {
                await h.ev(`document.querySelector('[data-library-tab="boards"]')?.click()`);
                await until(async () => (await count(`[data-library-board="${B_LIVE}"]`)) === 1);
                const clicked = await click(`[data-library-board="${B_LIVE}"]`);
                const shown = await until(async () => (await overview(B_LIVE))?.preview === "ready");
                const o = await overview(B_LIVE);
                const before = await stageState();
                await shot("8-live-overview");
                const KEY = `${PROJECT}/${B_LIVE}`;
                const STAGE = `[data-board-stage="${KEY}"]`;
                const opened = await click(`${OPEN(B_LIVE)} [data-library-board-open-stage]`);
                const alone = await until(async () => (await count(STAGE)) === 1);
                const st = await stageState();
                const ready = await until(() => h.ev(`document.querySelector(${q(`${STAGE} [data-board-canvas="${B_LIVE}"]`)})?.dataset.boardReady === "true"`));
                // the board is the grid's one cell, the stage's own wrapper, with the agent's cell no longer a cell beside it
                const cells = await h.ev(`document.querySelector("[data-agent-grid]")?.dataset.agentGridCount ?? null`);
                const oneCell = (await count(`${STAGE} [data-board-cell="${B_LIVE}"]`)) === 1 && cells === "1";
                const bubble = await count(`[data-chat-bubbles] [data-chat-bubble="${A}"]`);
                await polishNap(400);
                await shot("8-live-on-stage");
                rec(
                    name,
                    clicked &&
                        shown &&
                        // the click stayed in Library and opened nothing on the stage
                        before.surface === "library" &&
                        !before.open.includes(KEY) &&
                        /^claude · jobqueue · running · 1 turn · 2 shapes · drawn /.test(o.state) &&
                        o.canvases === 0 &&
                        opened &&
                        alone &&
                        ready &&
                        oneCell &&
                        bubble === 1 &&
                        st.surface === "agent" &&
                        st.open.join() === KEY &&
                        st.stage === KEY &&
                        (st.bubbles[KEY] ?? []).join() === A,
                    { o, before, st, cells, oneCell, bubble }
                );
                await closeAll();
            });

            // --- 9. an ended agent's board opens on the stage too, over the agent in focus ---
            await run("9. Open on Agent on an ended agent's board puts it on the stage over the agent in focus, its header's chat picker there to hand it to a chat", async (name) => {
                await closeAll();
                await h.goto("library");
                await h.ev(`document.querySelector('[data-library-tab="boards"]')?.click()`);
                await until(async () => (await count(`[data-library-board="${B_OLD}"]`)) === 1);
                const picked = await click(`[data-library-board="${B_OLD}"]`);
                const shown = await until(async () => (await count(`${OPEN(B_OLD)} [data-library-board-open-stage]`)) === 1);
                // nothing in Library hands the board over: that is the stage header's chat picker
                const takeover = await count(`[data-library-board-takeover]`);
                const opened = await click(`${OPEN(B_OLD)} [data-library-board-open-stage]`);
                const KEY = `${PROJECT}/${B_OLD}`;
                const CELL_ON = `[data-board-stage="${KEY}"] [data-board-cell="${B_OLD}"]`;
                const onStage = await until(async () => (await count(CELL_ON)) === 1);
                const st = await stageState();
                const picker = await until(async () => (await count(`${CELL_ON} [data-board-chat]`)) === 1);
                await polishNap(400);
                await shot("9-ended-on-stage");
                rec(
                    name,
                    picked && shown && takeover === 0 && opened && onStage && st.surface === "agent" && st.stage === KEY && st.open.join() === KEY && picker,
                    { takeover, st, picker }
                );
            });

            // --- 9b. Rename board: the header's pencil edits the title in place; a name another board has is refused ---
            await run("9b. Rename board in the overview's header renames in place; a taken name is refused and the title stays", async (name) => {
                const RENAMED = "council-rounds, all in one";
                const TITLE = `${OPEN(B_OLD)} [data-library-board-title]`;
                const BOX = `${OPEN(B_OLD)} [data-library-board-rename]`;
                await h.goto("library");
                await h.ev(`document.querySelector('[data-library-tab="boards"]')?.click()`);
                await until(async () => (await count(`[data-library-board="${B_OLD}"]`)) === 1);
                await click(`[data-library-board="${B_OLD}"]`);
                await until(async () => (await count(OPEN(B_OLD))) === 1);
                // type into the box (it opens with the name selected, so typing replaces it), then a key
                const rename = async (to, key) => {
                    const opened = await click(`${OPEN(B_OLD)} [data-library-board-rename-button="${B_OLD}"]`);
                    const boxed = await until(() => h.ev(`document.activeElement === document.querySelector(${q(BOX)})`));
                    const seeded = await h.ev(`document.querySelector(${q(BOX)})?.value ?? null`);
                    await h.cdp("Input.insertText", { text: to });
                    for (const type of ["keyDown", "keyUp"]) {
                        await h.cdp("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: key === "Enter" ? 13 : 27 });
                    }
                    await polishNap(300);
                    return { opened, boxed, seeded };
                };
                const before = (await boardCalls(h, "BoardRenameCommand")).length;

                const cancel = await rename("dropped", "Escape");
                const cancelled = (await count(BOX)) === 0 && (await text(TITLE)) === N_OLD;
                const afterCancel = (await boardCalls(h, "BoardRenameCommand")).length;

                const done = await rename(RENAMED, "Enter");
                const titled = await until(async () => (await text(TITLE)) === RENAMED);
                const listed = await until(async () => (await text(`[data-library-board="${B_OLD}"] [data-library-board-name]`)) === RENAMED);
                await shot("9b-renamed");

                const taken = await rename(N_ENDED, "Enter");
                const refused = await until(async () => (await text(TITLE)) === RENAMED);
                const calls = await boardCalls(h, "BoardRenameCommand");

                // back to its name for the steps after
                await rename(N_OLD, "Enter");
                const restored = await until(async () => (await text(TITLE)) === N_OLD);
                rec(
                    name,
                    cancel.boxed &&
                        cancel.seeded === N_OLD &&
                        cancelled &&
                        afterCancel === before &&
                        done.boxed &&
                        titled &&
                        listed &&
                        taken.seeded === RENAMED &&
                        refused &&
                        calls.length === before + 2 && // the rename and the refused one; the restore comes after
                        calls[before]?.name === RENAMED &&
                        calls[before]?.project === PROJECT &&
                        restored,
                    { cancel, cancelled, afterCancel, before, done, titled, listed, taken, refused, calls: calls.length, restored }
                );
            });

            // --- 9c. a row's right-click menu: Open on Agent, Open chat (a live agent's board only), Rename, Copy name, Delete ---
            await run("9c. a row's right-click menu holds Open on Agent, Open chat while its agent runs, Rename, Copy name and Delete; Rename edits that board's title, Delete asks", async (name) => {
                const MENU_ITEM = (label) => `[data-context-menu] [data-menu-item=${q(label)}]`;
                const MENU_LABELS = `[...document.querySelectorAll("[data-context-menu] [data-menu-item]")].map((el) => ({ label: el.getAttribute("data-menu-item"), off: el.getAttribute("aria-disabled") === "true" }))`;
                // a synthetic contextmenu event: a real right click would move the focus the rename box needs
                const rightClick = (id) =>
                    h.ev(`(() => {
                        const el = document.querySelector('[data-library-board="${id}"]');
                        if (!el) return false;
                        const r = el.getBoundingClientRect();
                        el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: r.x + 40, clientY: r.y + r.height / 2 }));
                        return true;
                    })()`);
                const escape = async () => {
                    for (const type of ["keyDown", "keyUp"]) {
                        await h.cdp("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
                    }
                    await polishNap(300);
                };
                await h.goto("library");
                await h.ev(`document.querySelector('[data-library-tab="boards"]')?.click()`);
                await until(async () => (await count(`[data-library-board="${B_OLD}"]`)) === 1);
                await click(`[data-library-board="${B_OLD}"]`);
                await until(async () => (await count(OPEN(B_OLD))) === 1);

                // the live agent's board: Open chat names its agent
                await rightClick(B_LIVE);
                const liveShown = await until(async () => (await count("[data-context-menu]")) === 1);
                const liveItems = await h.ev(MENU_LABELS);
                await shot("9c-menu-live");
                await escape();
                const liveClosed = (await count("[data-context-menu]")) === 0;

                // an ended agent's board: no Open chat
                await rightClick(B_OLD);
                await until(async () => (await count("[data-context-menu]")) === 1);
                const endedItems = await h.ev(MENU_LABELS);
                await escape();

                // Rename on a row that is not the open one: its overview shows, its title in edit and focused; Escape keeps it
                await rightClick(B_LIVE);
                await until(async () => (await count("[data-context-menu]")) === 1);
                const renameClicked = await click(MENU_ITEM("Rename board"));
                const BOX = `${OPEN(B_LIVE)} [data-library-board-rename]`;
                const switched = await until(async () => (await count(OPEN(B_LIVE))) === 1);
                const boxed = await until(() => h.ev(`document.activeElement === document.querySelector(${q(BOX)})`));
                const seeded = await h.ev(`document.querySelector(${q(BOX)})?.value ?? null`);
                await shot("9c-rename");
                await escape();
                const kept = (await count(BOX)) === 0 && (await text(`${OPEN(B_LIVE)} [data-library-board-title]`)) === N_LIVE;
                // back on the board shown before: no box left open there
                await click(`[data-library-board="${B_OLD}"]`);
                await until(async () => (await count(OPEN(B_OLD))) === 1);
                const noStaleBox = (await count(`${OPEN(B_OLD)} [data-library-board-rename]`)) === 0;

                // Delete board… asks; Escape keeps the board
                const deletesBefore = (await boardCalls(h, "BoardDeleteCommand")).length;
                await rightClick(B_OLD);
                await until(async () => (await count("[data-context-menu]")) === 1);
                await click(MENU_ITEM("Delete board…"));
                const asked = await until(() => h.ev(`document.querySelector('[role="dialog"]') != null`));
                await escape();
                const dismissed = await until(() => h.ev(`document.querySelector('[role="dialog"]') == null`));
                const deletesAfter = (await boardCalls(h, "BoardDeleteCommand")).length;
                const stillListed = (await count(`[data-library-board="${B_OLD}"]`)) === 1;

                const labels = (items) => (items ?? []).map((i) => i.label).join("|");
                const WANT_LIVE = "Open on Agent|Open chat · claude · jobqueue|Rename board|Copy name|Delete board…";
                const WANT_ENDED = "Open on Agent|Rename board|Copy name|Delete board…";
                rec(
                    name,
                    liveShown &&
                        labels(liveItems) === WANT_LIVE &&
                        liveItems.every((i) => !i.off) &&
                        liveClosed &&
                        labels(endedItems) === WANT_ENDED &&
                        renameClicked &&
                        switched &&
                        boxed &&
                        seeded === N_LIVE &&
                        kept &&
                        noStaleBox &&
                        asked &&
                        dismissed &&
                        deletesAfter === deletesBefore &&
                        stillListed,
                    { liveItems, liveClosed, endedItems, renameClicked, switched, boxed, seeded, kept, noStaleBox, asked, dismissed, deletesBefore, deletesAfter, stillListed }
                );
            });

            // --- 10. Delete board: the header's trash, a confirm, and the board leaves the list ---
            await run("10. Delete board in the overview's header asks first, then the board leaves the list and the overview", async (name) => {
                await h.goto("library");
                await h.ev(`document.querySelector('[data-library-tab="boards"]')?.click()`);
                await until(async () => (await count(`[data-library-board="${B_ENDED}"]`)) === 1);
                await click(`[data-library-board="${B_ENDED}"]`);
                await until(async () => (await count(`[data-library-board-open="${B_ENDED}"]`)) === 1);
                const rowsBefore = await count(`[data-library-board]`);
                const before = await boardCalls(h, "BoardDeleteCommand");
                const clicked = await click(`[data-library-board-open] [data-library-board-delete="${B_ENDED}"]`);
                // the confirm's button is a DialogButton: its label, then a key-hint <kbd> ("DeleteEnter" as textContent),
                // so match the label alone (firstChild), and only inside the dialog, never the header's text-less trash
                // or a row's Delete button
                const CONFIRM_DELETE = `[...document.querySelectorAll('[role="dialog"] button')].find((b) => (b.firstChild?.textContent ?? "").trim() === "Delete")`;
                const asked = await until(() => h.ev(`${CONFIRM_DELETE} != null`));
                await shot("10-delete-confirm");
                const confirmed = await h.ev(`(() => {
                    const b = ${CONFIRM_DELETE};
                    b?.click();
                    return b != null;
                })()`);
                const gone = await until(async () => (await count(`[data-library-board="${B_ENDED}"]`)) === 0);
                const calls = await boardCalls(h, "BoardDeleteCommand");
                const detail = await count(`[data-library-board-open]`);
                const rowsAfter = await count(`[data-library-board]`);
                await shot("10-deleted");
                rec(
                    name,
                    clicked &&
                        asked &&
                        confirmed &&
                        gone &&
                        calls.length === before.length + 1 &&
                        calls.at(-1)?.boardid === B_ENDED &&
                        calls.at(-1)?.project === PROJECT &&
                        detail === 0 &&
                        rowsAfter === rowsBefore - 1,
                    { clicked, asked, confirmed, gone, calls: calls.length, detail, rowsBefore, rowsAfter }
                );
            });

            // --- 11. a project with no boards says so ---
            await run("11. a project with no boards reads No boards in <project> yet, and says where boards come from", async (name) => {
                await boardPage(
                    h,
                    `const S = await mod("app/view/boards/boardsplitstore.ts");
                    for (const b of [...globalStore.get((await mod("app/view/boards/boardentries.ts")).openBoardsAtom).values()]) S.closeBoard(agentsModel(), b);
                    globalStore.set(agentsModel().projectFilterAtom, ${q(EMPTY_PROJECT)});
                    return true;`
                );
                await h.goto("library");
                await h.ev(`document.querySelector('[data-library-tab="boards"]')?.click()`);
                const shown = await until(async () => (await count("[data-library-boards-empty]")) === 1);
                const empty = await text("[data-library-boards-empty]");
                const rows = await count(`[data-library-board]`);
                await shot("11-empty");
                rec(
                    name,
                    shown &&
                        empty === `No boards in ${EMPTY_PROJECT} yet. Boards appear when an agent runs wsh board draw.` &&
                        rows === 0,
                    { empty, rows }
                );
            });

            return steps;
        },

        async teardown(h, ctx) {
            const step = async (what, fn) => {
                try {
                    await fn();
                } catch (e) {
                    console.error(`boards-library teardown: ${what} failed: ${e?.message ?? e}`);
                }
            };
            await step("close the boards and put the app bar's project back", () =>
                AC.agentPage(
                    h,
                    `const S = await mod("app/view/boards/boardsplitstore.ts");
                    for (const b of [...globalStore.get((await mod("app/view/boards/boardentries.ts")).openBoardsAtom).values()]) S.closeBoard(agentsModel(), b);
                    globalStore.set(agentsModel().projectFilterAtom, ${q(ctx.prevFilter ?? "all")});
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
