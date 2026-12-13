// Scenario `board-groups`: the boards in the Agent list stand in one Boards block, under a divider drawn like a work
// block's (docs/superpowers/specs/2026-12-13-boards-in-rail-design.md; flatlist.ts boardsBlock, railblocks.ts foldMarks,
// agenttree.tsx BlockDivider and BoardRow). Agent A in project P and three open boards of P: one drawn by A (its second
// line names A), one drawn by a chat that has closed (`<name> · closed`, faint), one with no chat (no second line).
// By project: a Boards divider `[data-boards-divider="*boards:P"]` closes P's items, after A, counting 3, open, the
// boards under it at the folder's indent (1). Folding it keeps the board on the stage and the unread board drawn and
// shuts the third; the fold is kept in `agent.tree.collapsedblocks` (2); a second press opens it again (3). By work:
// one Boards block, `*boards`, after the work blocks and before Other, the second lines as in By project (4). Folded in
// By work, it is folded in Flat too, where the block follows A's row, and opens again from there (5). Down to one board,
// the divider stays, counting 1 (6).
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
const CLOSED_TAB = "arc-verify-board-groups-closed-chat";
const CLOSED_NAME = "old chat";
// DRAWN: drawn by A (filled in once A's tab exists); CLOSED: by a chat no longer open; LONE: by no chat
const DRAWN = { id: "b0b9a001", name: "groups-one" };
const CLOSED = { id: "b0b9a002", name: "groups-two" };
const LONE = { id: "b0b9a003", name: "groups-three" };
const BOARDS = [DRAWN, CLOSED, LONE];
const PROJECT_KEY = `*boards:${P}`;
const WORK_KEY = "*boards";
const WAIT_MS = 15_000;
const CONFIG_WAIT_MS = 30_000;

const q = JSON.stringify;
const sameSet = (a, b) => a.length === b.length && [...a].sort().join() === [...b].sort().join();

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
        "agent.tree.order",
        "agent.tree.collapsedblocks",
    ];
    const A_NAME = `claude · ${P}`;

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
            name: A_NAME,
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
                for (const k of LS_KEYS.filter((k) => k !== GRID_KEY && k !== "agent.tree.mode" && k !== "agent.tree.order")) {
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
                const agents = {
                    [DRAWN.id]: { tabid: ctx.agentA.tabId, title: A_NAME },
                    [CLOSED.id]: { tabid: CLOSED_TAB, title: CLOSED_NAME },
                    [LONE.id]: undefined,
                };
                for (const b of BOARDS) {
                    await putBoard(h, { id: b.id, name: b.name, project: P, agent: agents[b.id], turns: [], elements: [] });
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
            const setMode = (m) =>
                AC.agentPage(
                    h,
                    `const T = await mod("app/view/agents/treeviewstore.ts"); globalStore.set(T.treeModeAtom, ${q(m)}); return true;`
                );

            // the Boards divider `key` and the board rows as the tree draws them: a shut row (a folded block's) stays in
            // the list at height 0 and hidden (foldmotion.ts shutVariants), so "shown" reads its row wrapper
            const state = (key) =>
                h.ev(`(() => {
                    const ids = ${q(BOARDS.map((b) => b.id))};
                    const div = document.querySelector(${q(`[data-boards-divider="${key}"]`)});
                    const wrap = (el) => el?.closest("[data-agent-active-rows] > div") ?? null;
                    const shown = (el) => {
                        const w = wrap(el);
                        return w != null && w.getBoundingClientRect().height > 0 && getComputedStyle(w).visibility !== "hidden";
                    };
                    const rows = [...document.querySelectorAll("[data-tree-board]")].filter((r) => ids.includes(r.getAttribute("data-tree-board")));
                    const all = [...document.querySelectorAll("[data-agent-active-rows] > div")];
                    const at = (el) => (el == null ? -1 : all.indexOf(wrap(el) ?? el.closest("[data-agent-active-rows] > div")));
                    const line = (id) => {
                        const el = document.querySelector('[data-tree-board="' + id + '"] [data-tree-board-by]');
                        return el == null ? null : {
                            text: el.textContent.trim(),
                            by: el.getAttribute("data-tree-board-by"),
                            closed: el.hasAttribute("data-tree-board-closed"),
                            faint: el.classList.contains("text-ink-faint"),
                        };
                    };
                    const toggle = div?.querySelector("[data-block-toggle]");
                    return {
                        divider: div != null,
                        count: div?.querySelector("[data-block-count-text]")?.textContent?.trim() ?? null,
                        folded: div?.hasAttribute("data-block-folded") ?? null,
                        expanded: toggle?.getAttribute("aria-expanded") ?? null,
                        label: div?.querySelector("[data-block-label]")?.textContent?.trim() ?? null,
                        icon: div?.querySelector("[data-block-icon]")?.getAttribute("data-block-icon") ?? null,
                        rule: div?.querySelector("[data-block-rule]") != null,
                        // the chevron leads the divider, as a work block's does
                        chevronFirst: toggle?.firstElementChild?.tagName?.toLowerCase() === "svg" && toggle === div?.querySelector("button"),
                        // no work block's attribute on it, and no fold row of the old kind anywhere
                        asWorkBlock: div?.hasAttribute("data-block-divider") ?? null,
                        oldFold: document.querySelector("[data-tree-boards]") != null,
                        boards: rows.map((r) => r.getAttribute("data-tree-board")),
                        shown: rows.filter(shown).map((r) => r.getAttribute("data-tree-board")),
                        pads: rows.map((r) => getComputedStyle(r).paddingLeft),
                        // every board row comes right after the divider, one after another
                        underDivider: div != null && rows.length > 0 && rows.every((r) => at(r) > at(div)) && Math.max(...rows.map(at)) - at(div) === rows.length,
                        dividerAt: at(div),
                        agentAt: at(document.querySelector(${q(`[data-agent-row="${A}"]`)})),
                        otherAt: at(document.querySelector('[data-block-divider="*other"]')),
                        lines: Object.fromEntries(ids.map((id) => [id, line(id)])),
                        stored: JSON.parse(localStorage.getItem("agent.tree.collapsedblocks") ?? "[]"),
                        mode: document.querySelector("[data-agent-active-rows]")?.getAttribute("data-tree-mode") ?? null,
                    };
                })()`);
            const setOpen = (ids) =>
                AC.agentPage(
                    h,
                    `const E = await mod("app/view/boards/boardentries.ts");
                    globalStore.set(E.boardEntriesAtom, ${q(ids.map((boardId) => ({ project: P, boardId })))});
                    return true;`
                );
            const setUnread = (ids) =>
                AC.agentPage(
                    h,
                    `const U = await mod("app/view/boards/boardunreadstore.ts");
                    globalStore.set(U.boardUnreadAtom, ${q(Object.fromEntries(ids.map((id) => [`${P}/${id}`, ["fixture-drawing"]])))});
                    return true;`
                );
            const toggle = (key) =>
                h.ev(`(() => { const el = document.querySelector(${q(`[data-block-toggle="${key}"]`)}); el?.click(); return el != null; })()`);
            const lineChecks = (c, s) => {
                c.eq("the drawer's name", s.lines[DRAWN.id]?.text, A_NAME);
                c.eq("its chat", s.lines[DRAWN.id]?.by, A);
                c.is("not faint", s.lines[DRAWN.id]?.faint === false && s.lines[DRAWN.id]?.closed === false, s.lines[DRAWN.id]);
                c.eq("a closed chat", s.lines[CLOSED.id]?.text, `${CLOSED_NAME} · closed`);
                c.is("faint", s.lines[CLOSED.id]?.faint === true && s.lines[CLOSED.id]?.closed === true, s.lines[CLOSED.id]);
                c.eq("no chat, no second line", s.lines[LONE.id], null);
            };

            await run("1. By project: a Boards divider closes P's items, after A, counting 3 and open; each board's second line names the agent that drew it", async (name) => {
                await AC.focusAgent(h, A);
                await setOpen(BOARDS.map((b) => b.id));
                await until(async () => (await state(PROJECT_KEY)).shown.length === 3);
                const s = await state(PROJECT_KEY);
                const c = checks();
                c.is("the divider", s.divider, s);
                c.eq("Boards", s.label, "Boards");
                c.eq("count", s.count, "3");
                c.eq("open", s.expanded, "true");
                c.is("mark, chevron first and rule", s.icon === "boards" && s.chevronFirst && s.rule, s);
                c.is("no work block attribute, no old fold row", s.asWorkBlock === false && !s.oldFold, s);
                c.is("all three shown", sameSet(s.shown, BOARDS.map((b) => b.id)), s.shown);
                c.is("under the divider", s.underDivider, s);
                c.is("after A's row", s.agentAt >= 0 && s.dividerAt > s.agentAt, { agentAt: s.agentAt, dividerAt: s.dividerAt });
                c.eq("at the folder's indent", s.pads, ["10px", "10px", "10px"]);
                lineChecks(c, s);
                await shot("1-by-project");
                rec(name, c, s);
            });

            await run("2. By project, folded: the board on the stage and the unread board stay drawn under the divider, the third shuts; the fold is kept per folder", async (name) => {
                await setUnread([LONE.id]);
                await h.ev(`(() => { const el = document.querySelector(${q(`[data-tree-board="${CLOSED.id}"]`)}); el?.click(); return el != null; })()`);
                await until(async () => h.ev(`document.querySelector(${q(`[data-tree-board="${CLOSED.id}"]`)})?.hasAttribute("data-tree-board-open") ?? false`));
                await toggle(PROJECT_KEY);
                await until(async () => {
                    const s = await state(PROJECT_KEY);
                    return s.folded === true && !s.shown.includes(DRAWN.id);
                });
                const s = await state(PROJECT_KEY);
                const c = checks();
                c.eq("folded", s.folded, true);
                c.eq("collapsed", s.expanded, "false");
                c.eq("count unchanged", s.count, "3");
                c.is("stage and unread kept", sameSet(s.shown, [CLOSED.id, LONE.id]), s.shown);
                c.is("the third still in the list, shut", s.boards.includes(DRAWN.id) && !s.shown.includes(DRAWN.id), s);
                c.is("stored by the folder's key", s.stored.includes(PROJECT_KEY) && !s.stored.includes(WORK_KEY), s.stored);
                await shot("2-by-project-folded");
                rec(name, c, s);
            });

            await run("3. By project: a second press opens it again, every board drawn", async (name) => {
                await toggle(PROJECT_KEY);
                await until(async () => (await state(PROJECT_KEY)).shown.length === 3);
                const s = await state(PROJECT_KEY);
                const c = checks();
                c.eq("open", s.folded, false);
                c.is("all three shown", sameSet(s.shown, BOARDS.map((b) => b.id)), s.shown);
                c.is("not stored", !s.stored.includes(PROJECT_KEY), s.stored);
                await shot("3-by-project-open");
                rec(name, c, s);
            });

            await run("4. By work: one Boards block after the work blocks and before Other, the second lines as in By project", async (name) => {
                await setMode("work");
                await until(async () => {
                    const s = await state(WORK_KEY);
                    return s.mode === "work" && s.shown.length === 3 && s.otherAt >= 0;
                });
                const s = await state(WORK_KEY);
                const c = checks();
                c.is("the divider", s.divider, s);
                c.eq("count", s.count, "3");
                c.is("mark, chevron first and rule", s.icon === "boards" && s.chevronFirst && s.rule, s);
                c.is("all three shown, under it", sameSet(s.shown, BOARDS.map((b) => b.id)) && s.underDivider, s);
                c.is("before Other, A under Other", s.dividerAt < s.otherAt && s.agentAt > s.otherAt, { dividerAt: s.dividerAt, otherAt: s.otherAt, agentAt: s.agentAt });
                c.is("no By project divider", !(await state(PROJECT_KEY)).divider, null);
                lineChecks(c, s);
                await shot("4-by-work");
                rec(name, c, s);
            });

            await run("5. Folded in By work, folded in Flat: the stage and unread boards kept in both, the block after A's row in Flat, and it opens again from there", async (name) => {
                await toggle(WORK_KEY);
                await until(async () => {
                    const s = await state(WORK_KEY);
                    return s.folded === true && !s.shown.includes(DRAWN.id);
                });
                const work = await state(WORK_KEY);
                await shot("5-by-work-folded");
                await setMode("flat");
                await until(async () => {
                    const s = await state(WORK_KEY);
                    return s.mode === "flat" && s.divider && s.shown.length === 2;
                });
                const flat = await state(WORK_KEY);
                await shot("5b-flat-folded");
                await toggle(WORK_KEY);
                await until(async () => (await state(WORK_KEY)).shown.length === 3);
                const reopened = await state(WORK_KEY);
                await shot("5c-flat-open");
                const c = checks();
                c.is("By work folded, stage and unread kept", work.folded === true && sameSet(work.shown, [CLOSED.id, LONE.id]), work);
                c.is("stored by By work's key", work.stored.includes(WORK_KEY), work.stored);
                c.is("Flat folded too, the same two kept", flat.folded === true && sameSet(flat.shown, [CLOSED.id, LONE.id]), flat);
                c.is("Flat: after A's row, no Other", flat.agentAt >= 0 && flat.dividerAt > flat.agentAt && flat.otherAt === -1, flat);
                c.is("opened from Flat", reopened.folded === false && sameSet(reopened.shown, BOARDS.map((b) => b.id)), reopened);
                c.is("not stored", !reopened.stored.includes(WORK_KEY), reopened.stored);
                lineChecks(c, reopened);
                rec(name, c, { work, flat, reopened });
            });

            await run("6. Down to one board (A's latest), the divider stays, counting 1", async (name) => {
                await setUnread([]);
                await AC.agentPage(
                    h,
                    `const S = await mod("app/view/boards/boardsplitstore.ts");
                    const E = await mod("app/view/boards/boardentries.ts");
                    for (const b of [...globalStore.get(E.openBoardsAtom).values()]) S.closeBoard(agentsModel(), b);
                    return true;`
                );
                await setOpen([]);
                await until(async () => (await state(WORK_KEY)).boards.length === 1);
                const s = await state(WORK_KEY);
                const c = checks();
                c.is("the divider", s.divider, s);
                c.eq("count", s.count, "1");
                c.eq("A's board, the latest of a live chat", s.boards, [DRAWN.id]);
                c.eq("shown", s.shown, [DRAWN.id]);
                await shot("6-single");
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
