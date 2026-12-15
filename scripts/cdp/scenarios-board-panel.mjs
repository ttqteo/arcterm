// Scenario `board-panel`: the right panel follows the board on the stage (docs/superpowers/specs/2026-12-12-board-panel-design.md;
// boardrail.tsx, railowner.ts, boardbubbles.ts panelBoard). Agent A works in project P1; a board of project P2 opens on its own
// on the stage while A holds the focus (A is no bubble of it: its project differs), and the panel becomes the board's
// (`aside[aria-label="Board panel"]`, its body `[data-board-rail]`): only the Files tab, listing P2's root at the panel's 300px.
// A file opened there widens it to the joined Files view (docs/superpowers/specs/2026-12-14-rail-files-split-design.md: the
// file left of the tree at the Files width, a preview tab, Hide file tree) and closing the last one returns the tree alone.
// The file is a tab of the board's open-files row, resolved against P2's root, with no way to quote, comment or open an
// agent's Diff, and the focus still on A. A link in that file opens in the same panel. With P2 unregistered the panel says so in one line and
// has no tab. Closing the board brings back A's own panel (`aside[aria-label="Agent details"]`) with its tabs as they were.
// Opened again with agent C of P2 as its bubble, focusing C shows C's own panel over the board.
//
// A board coming on the stage closes the right panel, so the board has the width (agentsurface.tsx railBeforeBoardRef); `d`
// opens it again, and the last board leaving puts the panel back as it was before the first came. So each step that brings the
// board on records that the arrival closed the panel, then opens it the way a person does (railVisibleAtom, through the store).
//
// Two fixture claude agents over real tabs (no controller, so nothing runs) and a mock roster for them. The board commands are
// stubbed in the page (boards-fixtures.mjs): no drawer runs and wavesrv holds no board. P1 and P2 are real registered
// projects over temp folders, so the Files tab lists real files; teardown removes them and their channels.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";
import { checks } from "./checks.mjs";
import { fileMenuJs } from "./file-menu.mjs";
import { installBoardStubs, putBoard, removeBoardStubs } from "./boards-fixtures.mjs";

const NAME = "board-panel";
const P1 = "arc-verify-board-panel-a";
const P2 = "arc-verify-board-panel-b";
const BOARD = "b0bd9a01";
const BOARD_NAME = "panel-board";
const KEY = `${P2}/${BOARD}`;
const OWNER = `board:${KEY}`;
const WAIT_MS = 15_000;
// the config watcher's reload after createproject / deleteproject has taken past 10 s under memory pressure
const CONFIG_WAIT_MS = 30_000;
// the board's arrival closes the right panel from an effect, one render after the stage changes
const ARRIVAL_WAIT_MS = 5_000;
const NOTE = "b-notes.md";
const OTHER = "b-other.md";

const q = JSON.stringify;
const norm = (s) => (s || "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();

const BOARD_PANEL = `aside[aria-label="Board panel"]`;
const AGENT_PANEL = `aside[aria-label="Agent details"]`;

export default function (kit) {
    const { waveService, polishNap, ahReload, waitForProjectInConfig, GRID_KEY, GRID_EMPTY } = kit;
    const { makeTab, closeTabs } = AC.tabFixtures({ waveService });
    // board.bubbles: which agents are bubbles of which board (saved), so the run starts with none and leaves none
    // agent.rail.mdMode: step 3 reads a markdown file in Preview, where an agent's panel offers Comment and Quote
    // agent.rail.filesWidth / agent.rail.filesTree: the Files view's width and its shared Hide file tree switch (step 2b flips it)
    const LS_KEYS = [GRID_KEY, "agent.chatmode", "agent.openboards", "board.bubbles", "board.tree.hidden", "board.unread", "agent.rail.visible", "agent.rail.mdMode", "agent.rail.filesWidth", "agent.rail.filesTree"];

    const rosterRows = (ctx) =>
        [
            { tab: ctx.agentA, project: P1, name: `claude · ${P1}` },
            { tab: ctx.agentC, project: P2, name: `claude · ${P2}` },
        ]
            .filter((r) => r.tab != null)
            .map((r) => ({
                project: r.project,
                task: "",
                agent: "claude",
                model: "opus",
                state: "idle",
                idleSince: Date.now() - 60_000,
                usage: { contextpct: 12 },
                id: r.tab.tabId,
                name: r.name,
                blockId: r.tab.blockId,
            }));

    // a project the page's config holds (projectsAtom), or its absence after a removal
    const pageHasProject = (h, name) =>
        AC.agentPage(
            h,
            `const P = await mod("app/view/agents/projectsstore.ts");
            return globalStore.get(P.projectsAtom)[${q(name)}]?.path != null;`
        );

    const scenario = {
        name: NAME,
        surface: "agent",

        async arrange(h) {
            const ctx = { prev: {}, projects: [] };
            let at = "reading the keys";
            try {
                for (const k of LS_KEYS) ctx.prev[k] = await h.ev(`localStorage.getItem(${q(k)})`);

                at = "writing the two project folders";
                ctx.dir = mkdtempSync(join(tmpdir(), "verify-board-panel-"));
                ctx.rootA = join(ctx.dir, "project-a");
                ctx.rootB = join(ctx.dir, "project-b");
                mkdirSync(ctx.rootA);
                mkdirSync(join(ctx.rootB, "src"), { recursive: true });
                writeFileSync(join(ctx.rootA, "a-only.md"), "# A's own note\n");
                writeFileSync(
                    join(ctx.rootB, NOTE),
                    `# Board notes\n\nThe board's project holds this note, and nothing here is any agent's.\n\nSee [the other note](${OTHER}).\n`
                );
                writeFileSync(join(ctx.rootB, OTHER), "# The other note\n\nOpened from a link, in the same panel.\n");
                writeFileSync(join(ctx.rootB, "src", "main.ts"), "export const answer = 42;\n");

                at = "registering the two projects";
                for (const [name, path] of [
                    [P1, ctx.rootA],
                    [P2, ctx.rootB],
                ]) {
                    await h.rpc("createproject", { name, path });
                    ctx.projects.push({ name, path });
                }
                await waitForProjectInConfig(h, P1);
                await waitForProjectInConfig(h, P2);

                at = "resetting the grid";
                await h.ev(`localStorage.setItem(${q(GRID_KEY)}, ${q(JSON.stringify(GRID_EMPTY))})`);
                for (const k of ["agent.chatmode", "agent.openboards", "board.bubbles", "board.unread", "agent.rail.filesWidth", "agent.rail.filesTree"]) {
                    await h.ev(`localStorage.removeItem(${q(k)})`);
                }
                await h.ev(`localStorage.setItem("agent.rail.visible", "true")`);
                if (!(await ahReload(h))) throw new Error("the page did not come back after the reload");
                await h.goto("agent");

                at = "waiting for the projects in the page";
                const end = Date.now() + CONFIG_WAIT_MS;
                while (!((await pageHasProject(h, P1)) && (await pageHasProject(h, P2)))) {
                    if (Date.now() > end) throw new Error(`the page's config never held ${P1} and ${P2}`);
                    await polishNap(250);
                }

                at = "making the tabs";
                ctx.agentA = await makeTab(h, ctx, { label: P1, blockMeta: { view: "term" } });
                ctx.agentC = await makeTab(h, ctx, { label: P2, blockMeta: { view: "term" } });

                at = "setting the roster";
                await AC.setRoster(h, rosterRows(ctx));

                at = "stubbing the board commands";
                await installBoardStubs(h);
                // tied to no chat: it opens alone, A holding the stage
                await putBoard(h, { id: BOARD, name: BOARD_NAME, project: P2, agent: undefined, turns: [], elements: [] });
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
                    ok: c ? c.ok : ok === true,
                    detail: typeof detail === "string" ? detail : JSON.stringify(detail),
                    ...(c ? { checks: c.list } : {}),
                });
            };
            if (ctx.arrangeError != null) {
                rec("0. two projects, two fixture agents and the stubbed board", false, ctx.arrangeError);
                return steps;
            }
            const A = ctx.agentA.tabId;
            const C = ctx.agentC.tabId;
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

            // the panel as the page draws it, and the stores behind it
            const state = () =>
                AC.agentPage(
                    h,
                    `const R = await mod("app/view/agents/agentrailstore.ts");
                    const BB = await mod("app/view/boards/boardbubblesstore.ts");
                    const model = agentsModel();
                    const panels = globalStore.get(R.railPanelsAtom);
                    const board = document.querySelector(${q(BOARD_PANEL)});
                    const agent = document.querySelector(${q(AGENT_PANEL)});
                    const body = document.querySelector("[data-board-rail]");
                    const keys = (el) => (el ? [...el.querySelectorAll("[data-rail-tab]")].map((t) => t.getAttribute("data-rail-key")) : null);
                    const inBoard = (sel) => board?.querySelectorAll(sel).length ?? 0;
                    const box = (el) => {
                        if (!el) return null;
                        const b = el.getBoundingClientRect();
                        return { l: Math.round(b.left), r: Math.round(b.right), w: Math.round(b.width) };
                    };
                    const toggle = board?.querySelector("[data-rail-files-tree-toggle]");
                    return {
                        // the panel's width, and the joined view's own drawing (railfilesview.tsx): present once a file is open
                        width: Math.round(board?.getBoundingClientRect().width ?? 0),
                        gripMax: Number(board?.querySelector('[role="separator"]')?.getAttribute("aria-valuemax") ?? NaN),
                        filesTree: board?.querySelector("[data-rail-files]")?.getAttribute("data-rail-files-tree") ?? null,
                        fileTabs: [...(board?.querySelectorAll("[data-rail-file-tab]") ?? [])].map((t) => ({
                            name: (t.textContent ?? "").trim(),
                            on: t.getAttribute("aria-selected") === "true",
                            preview: t.hasAttribute("data-preview"),
                        })),
                        strip: box(board?.querySelector("[data-rail-files-tree-strip]")),
                        fileBody: box(board?.querySelector("[data-rail-file]")?.children[1] ?? null),
                        toggle: toggle ? { label: toggle.getAttribute("aria-label"), pressed: toggle.getAttribute("aria-pressed") } : null,
                        focus: globalStore.get(model.focusIdAtom),
                        stage: globalStore.get(BB.stageShownAtom(model)),
                        owner: globalStore.get(BB.boardPanelAtom(model)),
                        boardPanel: board != null,
                        agentPanel: agent != null,
                        boardTabs: keys(board),
                        agentTabs: keys(agent),
                        agentShown: agent?.querySelector('[data-rail-tab][aria-selected="true"]')?.getAttribute("data-rail-key") ?? null,
                        body: body?.getAttribute("data-board-rail") ?? null,
                        root: body?.getAttribute("data-board-rail-root") ?? null,
                        missing: body?.hasAttribute("data-board-rail-missing") ?? false,
                        line: flat(body),
                        rows: [...(board?.querySelectorAll("[data-rail-tree-row]") ?? [])].map((r) => r.getAttribute("data-rail-tree-row")),
                        file: board?.querySelector("[data-rail-file]")?.getAttribute("data-rail-file") ?? null,
                        agentOnly: {
                            // an agent's panel marks a selection it takes for Comment (and Quote, with a chat box)
                            comment: inBoard("[data-md-sel]"),
                            quote: inBoard("[data-md-quotable]"),
                            plus: inBoard("[data-md-plus]"),
                            tray: inBoard("[data-md-tray]"),
                        },
                        panelA: panels[${q(A)}] ?? null,
                        panelBoard: panels[${q(OWNER)}] ?? null,
                    };`
                );
            const openBoardOn = () =>
                AC.agentPage(
                    h,
                    `const S = await mod("app/view/boards/boardsplitstore.ts");
                    S.openBoard(agentsModel(), ${q(A)}, ${q(P2)}, ${q(BOARD)});
                    return true;`
                );
            // the right panel's open flag (railstore.ts): `d` flips it; openRail is that press, through the store
            const railVisible = () =>
                AC.agentPage(
                    h,
                    `const R = await mod("app/view/agents/railstore.ts");
                    return globalStore.get(R.railVisibleAtom);`
                );
            const openRail = () =>
                AC.agentPage(
                    h,
                    `const R = await mod("app/view/agents/railstore.ts");
                    globalStore.set(R.railVisibleAtom, true);
                    return true;`
                );
            // A board on the stage, then the panel open as a person opens it. The arrival closes the panel from an effect, so
            // the open waits until that has happened: sent at once it could land first and be undone. Opening the panel does
            // not change what the surface restores when the last board leaves (railBeforeBoardRef holds the state from before
            // the first board), so step 5 still finds the panel as it was. Resolves to whether the arrival closed the panel,
            // and the flag it last read.
            const openBoardWithPanel = async () => {
                await openBoardOn();
                let visible = null;
                const closed = await until(async () => {
                    visible = await railVisible();
                    return visible === false && (await state()).stage === KEY;
                }, ARRIVAL_WAIT_MS);
                await openRail();
                return { closed, visible };
            };
            const closeBoards = () =>
                AC.agentPage(
                    h,
                    `const S = await mod("app/view/boards/boardsplitstore.ts");
                    const E = await mod("app/view/boards/boardentries.ts");
                    for (const b of [...globalStore.get(E.openBoardsAtom).values()]) S.closeBoard(agentsModel(), b);
                    return true;`
                );

            let before = null;
            await run("1. agent A in focus: its own panel, on the Changes tab", async (name) => {
                await AC.focusAgent(h, A);
                await AC.agentPage(
                    h,
                    `const R = await mod("app/view/agents/agentrailstore.ts");
                    R.selectRailTab(${q(A)}, "changes", { agent: true });
                    return true;`
                );
                await until(async () => (await state()).agentShown === "changes");
                const s = await state();
                before = s.panelA;
                const c = checks();
                c.eq("focus", s.focus, A);
                c.is("A's panel on show", s.agentPanel, s.agentPanel);
                c.is("no board panel", !s.boardPanel, s.boardPanel);
                c.eq("A's shown tab", s.agentShown, "changes");
                await shot("1-agent");
                rec(name, c, s);
            });

            await run("2. a board of P2 opened on its own: the panel lists P2's root, with the Files tab only", async (name) => {
                const arrival = await openBoardWithPanel();
                // the panel settles at its 300px once it is open and the board's tree is listed
                await until(async () => {
                    const s = await state();
                    return s.boardPanel && s.rows.includes(NOTE) && Math.abs(s.width - 300) <= 2;
                });
                const s = await state();
                const c = checks();
                c.is("the board's arrival closed the right panel", arrival.closed, arrival);
                c.eq("the board in front", s.stage, KEY);
                c.eq("the panel's owner", s.owner, KEY);
                c.eq("focus still on A", s.focus, A);
                c.is("A's panel gone", !s.agentPanel, s.agentPanel);
                c.eq("tabs", s.boardTabs, ["tree"]);
                c.eq("root", norm(s.root), norm(ctx.rootB));
                c.hasAll("P2's files", s.rows, [NOTE, OTHER, "src"]);
                c.is("none of P1's files", !s.rows.includes("a-only.md"), s.rows);
                // no file open: the tree pane alone at the panel's 300px, so the board on the stage keeps its width
                c.is("the tree alone at 300px", Math.abs(s.width - 300) <= 2 && s.filesTree === null, { width: s.width, filesTree: s.filesTree });
                await shot("2-board-files");
                rec(name, c, s);
            });

            await run("2b. a board's first file opens the joined view: the file left of the tree at the Files width, a preview tab, Hide file tree; closing it returns the tree alone at 300px", async (name) => {
                const alone = await state();
                // a click on a file row opens it in the preview tab
                await h.ev(`document.querySelector(${q(`${BOARD_PANEL} [data-rail-tree-row="${NOTE}"]`)})?.dispatchEvent(new MouseEvent("click", { bubbles: true }))`);
                await until(async () => (await state()).fileTabs.length === 1);
                // the strip is 250px once the panel has settled at its Files width
                await until(async () => {
                    const s = await state();
                    return s.strip?.w === 250 && s.fileBody != null && s.fileBody.r <= s.strip.l + 1;
                });
                const open = await state();
                const wantWidth = Math.min(780, open.gripMax);
                await shot("2b-joined-view");
                // Hide file tree: the strip goes, the file takes its room, the panel keeps its width
                await h.ev(`document.querySelector(${q(`${BOARD_PANEL} [data-rail-files-tree-toggle]`)})?.click()`);
                await until(async () => (await state()).strip == null);
                const hidden = await state();
                await h.ev(`document.querySelector(${q(`${BOARD_PANEL} [data-rail-files-tree-toggle]`)})?.click()`);
                await until(async () => {
                    const s = await state();
                    return s.strip?.w === 250 && s.fileBody != null && s.fileBody.r <= s.strip.l + 1;
                });
                const shown = await state();
                // closing the only file: the tree alone again, at the panel's 300px
                await h.ev(`document.querySelector(${q(`${BOARD_PANEL} [data-rail-file-close]`)})?.click()`);
                await until(async () => {
                    const s = await state();
                    return s.fileTabs.length === 0 && s.filesTree === null && Math.abs(s.width - 300) <= 2 && s.rows.includes(NOTE);
                });
                const closed = await state();
                await shot("2b-closed");
                const c = checks();
                c.is("the tree alone at 300px before", Math.abs(alone.width - 300) <= 2 && alone.filesTree === null, { width: alone.width, joined: alone.filesTree });
                c.eq("the joined view's tree shows", open.filesTree, "shown");
                c.eq("one tab, the preview one", open.fileTabs, [{ name: NOTE, on: true, preview: true }]);
                c.is("the file left of the 250px strip", open.strip?.w === 250 && open.fileBody != null && open.fileBody.r <= open.strip.l + 1, { strip: open.strip, fileBody: open.fileBody });
                c.is("at the Files width", Math.abs(open.width - wantWidth) <= 2, { width: open.width, wantWidth });
                c.eq("Hide file tree offered", open.toggle, { label: "Hide file tree", pressed: "true" });
                c.is("hidden: no strip, the file widened, the panel as wide", hidden.strip == null && hidden.filesTree === "hidden" && hidden.width === open.width && hidden.fileBody.w >= open.fileBody.w + 248, {
                    filesTree: hidden.filesTree,
                    width: [open.width, hidden.width],
                    fileWidth: [open.fileBody?.w, hidden.fileBody?.w],
                });
                c.eq("Show file tree while hidden", hidden.toggle, { label: "Show file tree", pressed: "false" });
                c.is("shown again beside the file", shown.filesTree === "shown" && shown.strip?.w === 250, { filesTree: shown.filesTree, strip: shown.strip });
                c.eq("closed: the file view gone, the tree back", { files: closed.filesTree, rows: closed.rows.includes(NOTE), tabs: closed.boardTabs }, { files: null, rows: true, tabs: ["tree"] });
                c.is("closed: 300px again", Math.abs(closed.width - 300) <= 2, closed.width);
                rec(name, c, { alone: alone.width, open, hidden: { filesTree: hidden.filesTree, width: hidden.width, fileBody: hidden.fileBody }, shown: { filesTree: shown.filesTree, strip: shown.strip }, closed: { width: closed.width, filesTree: closed.filesTree, tabs: closed.fileTabs } });
            });

            await run("3. a file opened there is a file tab of the board's, rooted at P2, read-only toward agents", async (name) => {
                await AC.agentPage(
                    h,
                    `const R = await mod("app/view/agents/agentrailstore.ts");
                    globalStore.set(R.railMdModeAtom, "preview");
                    return true;`
                );
                await h.ev(`(() => {
                    const row = document.querySelector(${q(`${BOARD_PANEL} [data-rail-tree-row="${NOTE}"]`)});
                    row?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
                    return row != null;
                })()`);
                await until(async () => (await state()).file != null);
                // a selection in the Preview, which an agent's panel takes for Comment and Quote (c, q, right-click)
                await until(async () =>
                    h.ev(`(() => {
                        const p = document.querySelector(${q(`${BOARD_PANEL} [data-md-doc-body] p`)});
                        if (p == null) return false;
                        const r = document.createRange();
                        r.selectNodeContents(p);
                        const sel = getSelection();
                        sel.removeAllRanges();
                        sel.addRange(r);
                        return true;
                    })()`)
                );
                await polishNap(400);
                const s = await state();
                await h.ev(`(getSelection().removeAllRanges(), true)`);
                // Open in Diff is a row of the header's ⋯ menu (fileheader.tsx), read with the menu open
                const offersDiff = await h.ev(fileMenuJs(`document.querySelector(${q(BOARD_PANEL)})`, "[data-file-open-diff]", "has"));
                s.agentOnly.diff = offersDiff === true ? 1 : 0;
                const opened = s.panelBoard?.files?.[0]?.current ?? null;
                const c = checks();
                c.is("the file on show", norm(s.file).endsWith(`/${NOTE}`), s.file);
                // Files is the board's only tab: the open file is a tab of its row, not of the strip
                c.eq("tabs", s.boardTabs, ["tree"]);
                c.eq("the file's tab, kept by the double click", s.fileTabs, [{ name: NOTE, on: true, preview: false }]);
                c.eq("resolved against P2's root", norm(opened?.root), norm(ctx.rootB));
                c.eq("focus still on A", s.focus, A);
                c.eq("A's panel untouched", s.panelA, before);
                c.eq("the file header's ⋯ menu opens", offersDiff !== null, true);
                c.eq("nothing toward an agent", s.agentOnly, { comment: 0, quote: 0, plus: 0, tray: 0, diff: 0 });
                await shot("3-board-file");
                rec(name, c, s);
            });

            await run("3b. a link in that file opens in the board's panel", async (name) => {
                await h.ev(`(() => {
                    const a = document.querySelector(${q(`${BOARD_PANEL} [data-md-doc-body] a[href="${OTHER}"]`)});
                    a?.click();
                    return a != null;
                })()`);
                await until(async () => norm((await state()).file).endsWith(`/${OTHER}`));
                const s = await state();
                const tab = s.panelBoard?.files?.[0] ?? null;
                const c = checks();
                c.is("the linked file on show", norm(s.file).endsWith(`/${OTHER}`), s.file);
                c.eq("in the same tab, with Back", tab?.back?.length ?? 0, 1);
                c.eq("focus still on A", s.focus, A);
                c.eq("A's panel untouched", s.panelA, before);
                await shot("3b-board-link");
                rec(name, c, s);
            });

            await run("4. P2 unregistered: one line says so, and no tab", async (name) => {
                await h.rpc("deleteproject", { name: P2 });
                ctx.removedB = true;
                await until(async () => !(await pageHasProject(h, P2)), CONFIG_WAIT_MS);
                await until(async () => (await state()).missing);
                const s = await state();
                const c = checks();
                c.is("the missing line", s.missing, s.missing);
                c.has("it names the project", s.line, P2);
                c.has("it says why", s.line, "no longer a registered project");
                c.eq("no tab", s.boardTabs, []);
                await shot("4-board-unregistered");
                rec(name, c, s);
            });

            await run("5. the board closed: A's own panel comes back with its tabs as they were", async (name) => {
                await closeBoards();
                await until(async () => {
                    const s = await state();
                    return !s.boardPanel && s.agentPanel;
                });
                const s = await state();
                const c = checks();
                c.eq("no board in front", s.stage, null);
                c.eq("focus on A", s.focus, A);
                c.is("A's panel on show", s.agentPanel, s.agentPanel);
                c.eq("A's shown tab", s.agentShown, "changes");
                c.eq("A's panel as it was", s.panelA, before);
                c.hasAll("A's tabs", s.agentTabs, ["overview", "changes"]);
                await shot("5-agent-back");
                rec(name, c, s);
            });

            await run("6. a bubble of the board in focus: that bubble's own panel over the board", async (name) => {
                // the board comes on the stage again, closing the panel again: open it, as step 2 does
                await openBoardWithPanel();
                await until(async () => (await state()).boardPanel);
                await AC.agentPage(
                    h,
                    `const BB = await mod("app/view/boards/boardbubblesstore.ts");
                    const model = agentsModel();
                    BB.attachToBoard({ project: ${q(P2)}, boardId: ${q(BOARD)} }, ${q(C)}, globalStore.get(model.agentsAtom));
                    globalStore.set(model.focusIdAtom, ${q(C)});
                    return true;`
                );
                await until(async () => {
                    const s = await state();
                    // the tabs draw only in an open panel: wait for them, not for the aside alone
                    return s.agentPanel && !s.boardPanel && s.agentTabs.length > 0;
                });
                const s = await state();
                const c = checks();
                c.eq("the board still in front", s.stage, KEY);
                c.eq("focus on the bubble", s.focus, C);
                c.eq("no board owner", s.owner, null);
                c.is("the bubble's panel on show", s.agentPanel, s.agentPanel);
                c.is("no board panel", !s.boardPanel, s.boardPanel);
                c.hasAll("the bubble's tabs", s.agentTabs, ["overview", "changes"]);
                await shot("6-bubble-panel");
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
            // deleteproject leaves the channel createproject made, so that goes too
            await step("remove the projects", async () => {
                for (const p of ctx.projects ?? []) {
                    if (!(p.name === P2 && ctx.removedB)) {
                        await h.rpc("deleteproject", { name: p.name });
                    }
                }
                const paths = (ctx.projects ?? []).map((p) => norm(p.path));
                const channels = (await h.rpc("getchannels", null))?.channels ?? [];
                for (const c of channels.filter((c) => paths.includes(norm(c.projectpath)))) {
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
            await step("remove the project folders", () => {
                if (ctx.dir) rmSync(ctx.dir, { recursive: true, force: true });
            });
        },
    };

    return [scenario];
}
