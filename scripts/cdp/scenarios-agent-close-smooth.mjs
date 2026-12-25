// Scenario `agent-close-smooth`: a closed agent leaves at the press, not when wavesrv has closed it
// (frontend/app/view/agents/closingstore.ts). Four real tabs (terminal blocks with no controller, so nothing runs) report
// as idle Claude agents, each with a long transcript, and wavesrv's CloseTab is held SLOW_MS in the page, as a loaded
// machine holds it. Each close is watched frame by frame.
//
// Steps:
//   1. the agents' Chats draw
//   2. closing the open one: its row starts to leave and the next one is marked within ROW_MS, the next agent's Chat shows before wavesrv answers,
//      and the closed row does not come back when it does. Another agent reports its status right after the press, while
//      the next one is still drawing in its transition: the page throws nothing (the header once drew itself without end
//      there, React error 185, and the whole cockpit went blank)
//   3. a close wavesrv refuses: the row goes, then comes back
//   4. the close key pressed twice, the second before the next agent has drawn, closes two agents
//   5. an agent whose brainstorm ran a builder check and a judge, folded under its row: closing it brings neither out as a
//      row of its own, while wavesrv is held or after, and wavesrv closes both with it (their runs are real, never started)
// The `[agent-close]` line gives the numbers: the row, the next Chat, and the frames of 50 ms or more.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";
import { checks } from "./checks.mjs";

const NAME = "agent-close-smooth";
const PROJECT = "verify-agent-close";
const WAIT_MS = 15_000;
const SLOW_MS = 1_500;
const ROW_MS = 250;
const WATCH_MS = 3_000;
const TURNS = 60;
const q = JSON.stringify;

const turn = (who, n) => [
    AC.userText(`${who}: question ${n}`),
    AC.assistantText(
        `## Answer ${n} of ${who}\n\n${"Some prose with \`code\` and **bold** words in it. ".repeat(8)}\n\n` +
            `- one\n- two\n- three\n\n\`\`\`ts\nconst n = ${n};\nexport function f() { return n; }\n\`\`\`\n\n` +
            `| a | b |\n|---|---|\n| ${n} | ${n * 2} |\n`
    ),
];

const chatShown = (id) =>
    `(() => { const l = document.querySelector('[data-agent-chat="${id}"]'); return l != null && l.getClientRects().length > 0 && getComputedStyle(l).visibility !== "hidden" && l.querySelector("[data-chat-item]") != null; })()`;

export default function (kit) {
    const { polishWaitFor, polishNap, fstWriteRun } = kit;
    const { makeTab, closeTabs } = AC.tabFixtures(kit);

    // wavesrv's CloseTab, held `ms` before it is sent, or refused after that: the app's own service object, which calls
    // wavesrv through Tauri's http plugin, not the page's fetch
    const holdClose = (h, ms, refuse) =>
        AC.agentPage(
            h,
            `const { WorkspaceService } = await mod("app/store/services.ts");
            window.__closeAnswered = null;
            WorkspaceService.CloseTab = async function (...a) {
                await nap(${ms});
                try {
                    if (${refuse}) throw new Error("refused by the scenario");
                    return await Object.getPrototypeOf(this).CloseTab.apply(this, a);
                } finally {
                    window.__closeAnswered = performance.now();
                }
            };
            return true;`
        );

    const reportIdle = (h, blockId, title, transcriptpath) =>
        h.rpc("eventpublish", {
            event: "agent:status",
            scopes: [`block:${blockId}`],
            persist: 1,
            data: { oref: `block:${blockId}`, state: "idle", agent: "claude", title, transcriptpath, ts: Date.now() },
        });

    // a one-shot session of a brainstorm (its builder check, its judge): a deferred run nothing starts, and the tab it names
    const makeStage = async (h, ctx, stagerole) => {
        const created = await h.rpc("createrun", {
            channelid: ctx.channelId,
            workspaceid: ctx.workspaceId,
            goal: `verify ${NAME}: a seeded ${stagerole}`,
            runtime: "claude",
            mode: "quick",
            deferstart: true,
        });
        const runId = created.run.id;
        const { tabId, blockId } = await makeTab(h, ctx, {
            label: `close E ${stagerole}`,
            blockMeta: { view: "term", "cmd:cwd": "~" },
            tabMeta: { "session:project": PROJECT, "jarvis:runoref": `run:${runId}` },
        });
        await fstWriteRun(h, runId, (run) => ({
            ...run,
            stagerole,
            status: "done",
            phases: [{ kind: "execute", state: "done", workerorefs: [`tab:${tabId}`], donets: Date.now() }],
        }));
        const path = AC.writeTranscript(ctx.dir, `close-E-${stagerole}`, turn(stagerole, 1));
        await reportIdle(h, blockId, `close E ${stagerole}`, path);
        return { runId, tabId };
    };

    // the agent that brainstormed, with both sessions answered: the tree folds them under its row
    const makeBrainstormer = async (h, ctx) => {
        ctx.channelId = (await h.rpc("createchannel", { name: `verify-${NAME}`, projectpath: ctx.dir })).oid;
        const check = await makeStage(h, ctx, "builder-check");
        const judge = await makeStage(h, ctx, "brainstorm-judge");
        const record = (key, runId) => ({
            [`${key}state`]: "answered",
            [`${key}ts`]: Date.now(),
            [`${key}run`]: runId,
            [`${key}channel`]: ctx.channelId,
        });
        const { tabId, blockId } = await makeTab(h, ctx, {
            label: "close E",
            blockMeta: { view: "term", "cmd:cwd": "~" },
            tabMeta: {
                "session:project": PROJECT,
                ...record("brainstorm:check", check.runId),
                ...record("brainstorm:judge", judge.runId),
            },
        });
        await reportIdle(h, blockId, "close E", AC.writeTranscript(ctx.dir, "close-E", turn("close E", 1)));
        return { id: tabId, stages: [check.tabId, judge.tabId] };
    };

    // closes `id` and notes, frame by frame, when a row of one of `stages` is in the tree, and what the workspace holds after
    const closeWithStages = (h, id, stages) =>
        AC.agentPage(
            h,
            `const A = await mod("app/view/agents/agentactions.ts");
            const { atoms } = await mod("app/store/global-atoms.ts");
            const model = agentsModel();
            const vm = globalStore.get(model.agentsAtom).find((a) => a.id === ${q(id)});
            if (vm == null) throw new Error("the agent to close is not on the roster");
            const stages = ${q(stages)};
            const onRoster = () => stages.filter((s) => globalStore.get(model.agentsAtom).some((a) => a.id === s)).length;
            const row = (x) => document.querySelector('[data-agent-row="' + x + '"]') != null;
            const out = { rosterBefore: onRoster(), rowsBefore: stages.filter(row).length, ownerBefore: row(${q(id)}), cameOut: null, ownerGone: null };
            const t0 = performance.now();
            window.__closeAnswered = null;
            A.confirmCloseSession(vm, model, "verify");
            await new Promise((done) => {
                const tick = () => {
                    const t = Math.round(performance.now() - t0);
                    if (out.cameOut == null && stages.some(row)) out.cameOut = t;
                    if (out.ownerGone == null && !row(${q(id)})) out.ownerGone = t;
                    if (t < ${WATCH_MS}) requestAnimationFrame(tick);
                    else done();
                };
                requestAnimationFrame(tick);
            });
            out.answered = window.__closeAnswered == null ? null : Math.round(window.__closeAnswered - t0);
            const open = globalStore.get(atoms.workspace).tabids;
            out.stillOpen = [${q(id)}, ...stages].filter((x) => open.includes(x));
            return out;`
        );

    const focusAndDraw = async (h, id) => {
        await AC.agentPage(
            h,
            `const T = await mod("app/view/agents/agenttree.tsx"); T.selectAgentRow(agentsModel(), ${q(id)}, true); return true;`
        );
        return polishWaitFor(h, chatShown(id), WAIT_MS);
    };

    // closes `id` by the close every route takes, and samples each frame until WATCH_MS; the agent of block `reports` says
    // it is working in the same task as the press, an urgent roster write while the close's transition waits
    const closeWatched = (h, id, next, reports = null) =>
        AC.agentPage(
            h,
            `const A = await mod("app/view/agents/agentactions.ts");
            const S = await mod("app/view/agents/session-models/agentstatusstore.ts");
            const model = agentsModel();
            const vm = globalStore.get(model.agentsAtom).find((a) => a.id === ${q(id)});
            if (vm == null) throw new Error("the agent to close is not on the roster");
            const row = () => document.querySelector('[data-agent-row="${id}"]');
            // a leaving row fades or folds in its own wrapper before it is unmounted
            const standing = () => {
                const el = row();
                if (el == null) return false;
                for (let e = el; e != null && !e.matches("[data-agent-scroll]"); e = e.parentElement) {
                    if (Number(getComputedStyle(e).opacity) < 0.99) return false;
                }
                return el.getBoundingClientRect().height > 0;
            };
            const nextShown = () => ${next == null ? "false" : chatShown(next)};
            const long = [];
            const obs = new PerformanceObserver((l) => { for (const e of l.getEntries()) long.push(e); });
            obs.observe({ type: "long-animation-frame", buffered: false });
            const before = standing();
            const t0 = performance.now();
            const marked = () => document.querySelector('[data-agent-row="${next}"]')?.classList.contains("bg-surface-selected") === true;
            const out = { before, marked: null, rowLeft: null, rowGone: null, next: null, backAt: null, threw: null };
            const onError = (e) => { out.threw ??= String(e.message).slice(0, 160); };
            window.addEventListener("error", onError);
            A.confirmCloseSession(vm, model, "verify");
            if (${q(reports)} != null) {
                const status = S.getAgentStatusAtom("block:" + ${q(reports)});
                globalStore.set(status, { ...globalStore.get(status), state: "working", ts: Date.now() });
            }
            await new Promise((done) => {
                const tick = () => {
                    const t = Math.round(performance.now() - t0);
                    const up = standing();
                    if (out.rowLeft == null && !up) out.rowLeft = t;
                    if (out.rowGone == null && row() == null) out.rowGone = t;
                    if (out.rowGone != null && out.backAt == null && up) out.backAt = t;
                    if (out.marked == null && marked()) out.marked = t;
                    if (out.next == null && nextShown()) out.next = t;
                    if (t < ${WATCH_MS}) requestAnimationFrame(tick);
                    else done();
                };
                requestAnimationFrame(tick);
            });
            obs.disconnect();
            window.removeEventListener("error", onError);
            out.answered = window.__closeAnswered == null ? null : Math.round(window.__closeAnswered - t0);
            out.focus = globalStore.get(model.focusIdAtom);
            out.long = long.map((e) => Math.round(e.duration));
            return out;`
        );

    return [
        {
            name: NAME,
            surface: "agent",
            async arrange(h) {
                const ctx = { dir: mkdtempSync(join(tmpdir(), "verify-agent-close-")), agents: [] };
                try {
                    await h.goto("agent");
                    for (const who of ["close A", "close B", "close C", "close D"]) {
                        const lines = Array.from({ length: TURNS }, (_, i) => turn(who, i + 1)).flat();
                        const path = AC.writeTranscript(ctx.dir, who.replace(" ", "-"), lines);
                        const { tabId, blockId } = await makeTab(h, ctx, {
                            label: who,
                            // a session's terminal is a term block with a folder; no controller, so no shell starts
                            blockMeta: { view: "term", "cmd:cwd": "~" },
                            tabMeta: { "session:project": PROJECT },
                        });
                        await reportIdle(h, blockId, who, path);
                        await AC.agentPage(
                            h,
                            `const M = await mod("app/view/agents/chatmodestore.ts"); M.setChatMode(${q(tabId)}, "chat"); return true;`
                        );
                        ctx.agents.push({ id: tabId, blockId, who });
                    }
                    await h.cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
                } catch (e) {
                    ctx.arrangeError = String(e?.message ?? e);
                }
                return ctx;
            },
            async assert(h, ctx) {
                const steps = [];
                const rec = (step, ok, detail, list) =>
                    steps.push({ step: `${NAME}: ${step}`, ok: ok === true, detail: q(detail), ...(list ? { checks: list } : {}) });
                if (ctx.arrangeError != null) {
                    rec("arrange", false, ctx.arrangeError);
                    return steps;
                }
                const [A, B, C, D] = ctx.agents;
                try {
                    const drawn = [];
                    for (const a of [D, C, B, A]) drawn.push(Boolean(await focusAndDraw(h, a.id)));
                    rec("1. the agents' Chats draw", drawn.every(Boolean), drawn);
                    await polishNap(2_000);

                    await holdClose(h, SLOW_MS, false);
                    const r = await closeWatched(h, A.id, B.id, D.blockId);
                    console.log(`[agent-close] ${q(r)}`);
                    const c = checks();
                    c.is("the row stood before the close", r.before, r.before);
                    c.eq("the page throws nothing while another agent reports", r.threw, null);
                    c.is(`the row leaves within ${ROW_MS} ms`, r.rowLeft != null && r.rowLeft <= ROW_MS, r.rowLeft);
                    c.is(`the next agent's row is marked within ${ROW_MS} ms`, r.marked != null && r.marked <= ROW_MS, r.marked);
                    c.is("the next agent shows before wavesrv answers", r.next != null && r.next < r.answered, [r.next, r.answered]);
                    c.eq("the focus is on the agent in view before it", r.focus, B.id);
                    c.eq("the row stays away once wavesrv answers", r.backAt, null);
                    rec("2. the row and the centre do not wait for wavesrv", c.ok, r, c.list);

                    await holdClose(h, 400, true);
                    const f = await closeWatched(h, C.id, null);
                    console.log(`[agent-close] refused ${q(f)}`);
                    const c3 = checks();
                    c3.is("the row leaves", f.rowLeft != null && f.rowLeft <= ROW_MS, f.rowLeft);
                    c3.is("it comes back once the close failed", await polishWaitFor(h, `document.querySelector('[data-agent-row="${C.id}"]') != null`, WAIT_MS), f);
                    c3.eq("the agent in focus keeps it", f.focus, B.id);
                    rec("3. a refused close brings the row back", c3.ok, f, c3.list);

                    // the close key twice, the second before the next agent has drawn: a browser closes two tabs
                    await holdClose(h, SLOW_MS, false);
                    await polishNap(500);
                    const key = { key: "W", code: "KeyW", windowsVirtualKeyCode: 87, modifiers: 10 };
                    for (let i = 0; i < 2; i++) {
                        await h.cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", ...key });
                        await h.cdp("Input.dispatchKeyEvent", { type: "keyUp", ...key });
                    }
                    const last = await polishWaitFor(h, chatShown(D.id), WAIT_MS);
                    await polishNap(SLOW_MS + 1_500);
                    const end = await h.ev(`(() => {
                        const rows = [...document.querySelectorAll("[data-agent-row]")];
                        const mine = ${q(ctx.agents.map((a) => a.id))};
                        return {
                            rows: rows.filter((r) => mine.includes(r.dataset.agentRow)).map((r) => r.dataset.agentRow),
                            marked: rows.filter((r) => r.classList.contains("bg-surface-selected")).map((r) => r.dataset.agentRow),
                            opacity: rows.map((r) => Number(getComputedStyle(r.parentElement).opacity)),
                        };
                    })()`);
                    const c4 = checks();
                    c4.is("the agent left shows its Chat", Boolean(last), last);
                    c4.eq("its row is the only one left", end.rows, [D.id]);
                    c4.eq("and the one marked", end.marked, [D.id]);
                    rec("4. the close key twice in a row closes two agents", c4.ok, end, c4.list);

                    const E = await makeBrainstormer(h, ctx);
                    await polishWaitFor(h, `document.querySelector('[data-agent-row="${E.id}"]') != null`, WAIT_MS);
                    // the tab records reach the tree after its row does: until then the two sessions are rows of their own
                    const folded = await polishWaitFor(
                        h,
                        `${q(E.stages)}.every((s) => document.querySelector('[data-agent-row="' + s + '"]') == null)`,
                        WAIT_MS
                    );
                    await polishNap(1_000);
                    await holdClose(h, SLOW_MS, false);
                    const w = await closeWithStages(h, E.id, E.stages);
                    console.log(`[agent-close] with its check and judge ${q(w)}`);
                    const c5 = checks();
                    c5.is("both sessions fold under the agent before the close", Boolean(folded) && w.rowsBefore === 0, w.rowsBefore);
                    c5.eq("both are on the roster", w.rosterBefore, 2);
                    c5.is("the agent's row stood, and leaves", w.ownerBefore && w.ownerGone != null, [w.ownerBefore, w.ownerGone]);
                    c5.is("wavesrv answered within the watch", w.answered != null, w.answered);
                    c5.eq("neither session comes out as a row", w.cameOut, null);
                    c5.eq("wavesrv closed all three tabs", w.stillOpen, []);
                    rec("5. closing an agent brings out none of the sessions that close with it", c5.ok, w, c5.list);
                } catch (e) {
                    rec("threw", false, String(e?.message ?? e));
                }
                return steps;
            },
            async teardown(h, ctx) {
                await AC.agentPage(h, `delete (await mod("app/store/services.ts")).WorkspaceService.CloseTab; return true;`);
                await h.cdp("Emulation.setFocusEmulationEnabled", { enabled: false });
                // the first one is closed already: closeTabs logs its failure and goes on
                await closeTabs(h, ctx);
                if (ctx.channelId) {
                    await h
                        .rpc("deletechannel", { channelid: ctx.channelId })
                        .catch((e) => console.error(`${NAME} teardown: deleting the channel failed: ${e?.message ?? e}`));
                }
                rmSync(ctx.dir, { recursive: true, force: true });
            },
        },
    ];
}
