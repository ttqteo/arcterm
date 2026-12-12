// Scenario `board-groups`: a folder's boards gather under one Boards fold once it lists two or more
// (frontend/app/view/agents/boardgroups.ts). By project, agent A in project P and three open boards of P: the folder
// shows one `[data-tree-boards="project:P"]` row, folded, counting 3, and no board row (1). A click opens it: the three
// boards one level in under it, and the open set is kept (`agent.tree.boardsopen`) (2). A board opened on the stage
// stays drawn when the fold closes, and the fold counts the two it hides (3). Down to one board, the folder lists it as
// a plain row with no fold (4).
//
// One fixture claude agent over a real tab (no controller, so nothing runs) and a mock roster for it. The board commands
// are stubbed in the page (boards-fixtures.mjs): no drawer runs and wavesrv holds no board. P is a real registered project
// over a temp folder, so the tree files the boards in P's folder; teardown removes it and its channel.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";
import { checks } from "./checks.mjs";
import { installBoardStubs, putBoard, removeBoardStubs } from "./boards-fixtures.mjs";

const NAME = "board-groups";
const P = "arc-verify-board-groups";
const BOARDS = [
    { id: "b0b9a001", name: "groups-one" },
    { id: "b0b9a002", name: "groups-two" },
    { id: "b0b9a003", name: "groups-three" },
];
const FOLD_KEY = `project:${P}`;
const WAIT_MS = 15_000;
const CONFIG_WAIT_MS = 30_000;

const q = JSON.stringify;
const FOLD = `[data-tree-boards="${FOLD_KEY}"]`;

export default function (kit) {
    const { waveService, polishNap, ahReload, waitForProjectInConfig, GRID_KEY, GRID_EMPTY } = kit;
    const { makeTab, closeTabs } = AC.tabFixtures({ waveService });
    const LS_KEYS = [
        GRID_KEY,
        "agent.chatmode",
        "agent.openboards",
        "board.bubbles",
        "board.tree.hidden",
        "board.unread",
        "agent.tree.mode",
        "agent.tree.boardsopen",
    ];

    const rosterRows = (ctx) => [
        {
            project: P,
            task: "",
            agent: "claude",
            model: "opus",
            state: "idle",
            idleSince: Date.now() - 60_000,
            usage: { contextpct: 12 },
            id: ctx.agentA.tabId,
            name: `claude · ${P}`,
            blockId: ctx.agentA.blockId,
        },
    ];

    const pageHasProject = (h) =>
        AC.agentPage(
            h,
            `const PS = await mod("app/view/agents/projectsstore.ts");
            return globalStore.get(PS.projectsAtom)[${q(P)}]?.path != null;`
        );

    const scenario = {
        name: NAME,
        surface: "agent",

        async arrange(h) {
            const ctx = { prev: {}, projects: [] };
            let at = "reading the keys";
            try {
                for (const k of LS_KEYS) ctx.prev[k] = await h.ev(`localStorage.getItem(${q(k)})`);

                at = "registering the project";
                ctx.dir = mkdtempSync(join(tmpdir(), "verify-board-groups-"));
                await h.rpc("createproject", { name: P, path: ctx.dir });
                ctx.projects.push({ name: P, path: ctx.dir });
                await waitForProjectInConfig(h, P);

                at = "resetting the grid and the tree";
                await h.ev(`localStorage.setItem(${q(GRID_KEY)}, ${q(JSON.stringify(GRID_EMPTY))})`);
                for (const k of ["agent.chatmode", "agent.openboards", "board.bubbles", "board.tree.hidden", "board.unread", "agent.tree.boardsopen"]) {
                    await h.ev(`localStorage.removeItem(${q(k)})`);
                }
                await h.ev(`localStorage.setItem("agent.tree.mode", ${q(JSON.stringify("project"))})`);
                if (!(await ahReload(h))) throw new Error("the page did not come back after the reload");
                await h.goto("agent");

                at = "waiting for the project in the page";
                const end = Date.now() + CONFIG_WAIT_MS;
                while (!(await pageHasProject(h))) {
                    if (Date.now() > end) throw new Error(`the page's config never held ${P}`);
                    await polishNap(250);
                }

                at = "making the tab";
                ctx.agentA = await makeTab(h, ctx, { label: P, blockMeta: { view: "term" } });
                await AC.setRoster(h, rosterRows(ctx));

                at = "stubbing the boards";
                await installBoardStubs(h);
                for (const b of BOARDS) {
                    await putBoard(h, { id: b.id, name: b.name, project: P, agent: undefined, turns: [], elements: [] });
                }
            } catch (e) {
                ctx.arrangeError = `${at}: ${String(e?.message ?? e)}`;
            }
            return ctx;
        },

        async assert(h, ctx) {
            const steps = [];
            const rec = (step, ok, detail) => {
                const c = typeof ok === "object" && ok != null ? ok : null;
                steps.push({
                    step,
                    ok: c ? c.ok : ok === true,
                    detail: typeof detail === "string" ? detail : JSON.stringify(detail),
                    ...(c ? { checks: c.list } : {}),
                });
            };
            if (ctx.arrangeError != null) {
                rec("0. a project, a fixture agent and three stubbed boards", false, ctx.arrangeError);
                return steps;
            }
            const A = ctx.agentA.tabId;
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

            // the fold and the board rows as the tree draws them
            const state = () =>
                h.ev(`(() => {
                    const fold = document.querySelector(${q(FOLD)});
                    const rows = [...document.querySelectorAll("[data-tree-board]")];
                    const ids = ${q(BOARDS.map((b) => b.id))};
                    return {
                        fold: fold != null,
                        open: fold?.getAttribute("aria-expanded") ?? null,
                        count: fold?.querySelector("[data-tree-boards-count]")?.textContent ?? null,
                        boards: rows.map((r) => r.getAttribute("data-tree-board")).filter((id) => ids.includes(id)),
                        // a board row under the fold is drawn one level in (levelPad(1), 28px)
                        pads: rows
                            .filter((r) => ids.includes(r.getAttribute("data-tree-board")))
                            .map((r) => getComputedStyle(r).paddingLeft),
                        // the fold sits right above the boards it draws
                        foldFirst: fold != null && rows.length > 0 ? !!(fold.compareDocumentPosition(rows[0]) & Node.DOCUMENT_POSITION_FOLLOWING) : null,
                        agentRow: document.querySelector(${q(`[data-agent-row="${A}"]`)}) != null,
                        stored: localStorage.getItem("agent.tree.boardsopen"),
                    };
                })()`);
            const setOpen = (ids) =>
                AC.agentPage(
                    h,
                    `const E = await mod("app/view/boards/boardentries.ts");
                    globalStore.set(E.boardEntriesAtom, ${q(ids.map((boardId) => ({ project: P, boardId })))});
                    return true;`
                );
            const clickFold = () =>
                h.ev(`(() => { const el = document.querySelector(${q(FOLD)}); el?.click(); return el != null; })()`);

            await run("1. three open boards of P: one folded Boards row counting 3, no board row", async (name) => {
                await AC.focusAgent(h, A);
                await setOpen(BOARDS.map((b) => b.id));
                await until(async () => (await state()).fold);
                const s = await state();
                const c = checks();
                c.is("the fold", s.fold, s);
                c.eq("folded", s.open, "false");
                c.eq("count", s.count, "3");
                c.eq("no board row", s.boards, []);
                c.is("A's row still there", s.agentRow, s.agentRow);
                await shot("1-folded");
                rec(name, c, s);
            });

            await run("2. a click opens it: the three boards one level in under it, and the open set is kept", async (name) => {
                await clickFold();
                await until(async () => (await state()).boards.length === 3);
                const s = await state();
                const c = checks();
                c.eq("open", s.open, "true");
                c.eq("boards", [...s.boards].sort(), BOARDS.map((b) => b.id).sort());
                c.eq("indent", s.pads, ["28px", "28px", "28px"]);
                c.is("the fold above them", s.foldFirst === true, s.foldFirst);
                c.eq("stored", JSON.parse(s.stored ?? "[]"), [FOLD_KEY]);
                await shot("2-open");
                rec(name, c, s);
            });

            await run("3. the board on the stage stays drawn when the fold closes; the fold counts the two it hides", async (name) => {
                const target = BOARDS[1].id;
                await h.ev(`(() => { const el = document.querySelector(${q(`[data-tree-board="${target}"]`)}); el?.click(); return el != null; })()`);
                await until(async () => h.ev(`document.querySelector(${q(`[data-tree-board="${target}"]`)})?.hasAttribute("data-tree-board-open") ?? false`));
                await clickFold();
                await until(async () => (await state()).open === "false");
                await until(async () => (await state()).boards.length === 1);
                const s = await state();
                const c = checks();
                c.eq("folded", s.open, "false");
                c.eq("only the one on the stage", s.boards, [target]);
                c.eq("count of the hidden", s.count, "+2");
                c.eq("stored", JSON.parse(s.stored ?? "[]"), []);
                await shot("3-stage-kept");
                rec(name, c, s);
            });

            await run("4. down to one board: a plain row, no fold", async (name) => {
                await AC.agentPage(
                    h,
                    `const S = await mod("app/view/boards/boardsplitstore.ts");
                    const E = await mod("app/view/boards/boardentries.ts");
                    for (const b of [...globalStore.get(E.openBoardsAtom).values()]) S.closeBoard(agentsModel(), b);
                    return true;`
                );
                await setOpen([BOARDS[0].id]);
                await until(async () => !(await state()).fold);
                const s = await state();
                const c = checks();
                c.is("no fold", !s.fold, s.fold);
                c.eq("the board", s.boards, [BOARDS[0].id]);
                c.eq("no indent", s.pads, ["10px"]);
                await shot("4-single");
                rec(name, c, s);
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
            await step("close the boards", () =>
                AC.agentPage(
                    h,
                    `const S = await mod("app/view/boards/boardsplitstore.ts");
                    const E = await mod("app/view/boards/boardentries.ts");
                    for (const b of [...globalStore.get(E.openBoardsAtom).values()]) S.closeBoard(agentsModel(), b);
                    return true;`
                )
            );
            await step("restore the board commands", () => removeBoardStubs(h));
            await step("restore the roster", () => AC.restoreRoster(h));
            await step("close the fixture tabs", () => closeTabs(h, ctx));
            await step("remove the project", async () => {
                for (const p of ctx.projects ?? []) {
                    await h.rpc("deleteproject", { name: p.name });
                }
                const paths = (ctx.projects ?? []).map((p) => (p.path || "").replace(/\\/g, "/").toLowerCase());
                const channels = (await h.rpc("getchannels", null))?.channels ?? [];
                for (const c of channels.filter((c) => paths.includes((c.projectpath || "").replace(/\\/g, "/").toLowerCase()))) {
                    await h.rpc("deletechannel", { channelid: c.oid });
                }
            });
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
            await step("remove the project folder", () => {
                if (ctx.dir) rmSync(ctx.dir, { recursive: true, force: true });
            });
        },
    };

    return [scenario];
}
