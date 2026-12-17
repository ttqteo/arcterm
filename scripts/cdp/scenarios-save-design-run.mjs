// New run on a saved design: the button on the Later section's row and on the chunk panel, the launcher it opens filled in,
// and where the run stands until then
// (docs/superpowers/specs/2026-12-17-save-to-initiative-design.md, plan 2026-12-17-save-to-initiative.md Task 4).
//
// This file registers `save-design-run`. kit is scenarios.mjs's { ...JARVIS_KIT, ...RUN_START_KIT } (waveService, briefNap,
// briefViewport, polishWaitFor, polishReload, briefDeleteEfforts, rqList).
//
// Fixtures: a git project of its own (registered through createproject, with a spec, a plan, a board and a brainstorm.json in
// it, and a second commit made after the chunks were written, so the panel has drift to show) and one initiative made through
// effortcreate/effortmutate as the cockpit writes it, holding ten later chunks, nine of them with a saved design:
//   GOAL        spec + board + the live fixture agent's tab as the source brainstorm
//   PLAN        a plan, no brainstorm
//   GONE_TAB    spec, with a source tab that is not in the roster
//   SPEC_GONE   a spec that is not on disk
//   BOARD_GONE  spec, and a board that is not on disk
//   PRESS       a spec that is on disk when the row is drawn and gone at the press
//   QUEUED      a run queued after a run that never lands
//   BLOCKED     a run queued with a plan that was removed, which the queue could not start (blocked)
//   RUN         where a deferred run is made, then cancelled
//   PLAIN       no design
// and one live fixture agent over a real tab (a terminal block with no controller, so nothing runs in it). No real agent is
// launched: the runs are deferred (deferstart spawns nothing) and the launcher is opened and closed, never started. The cap
// is held at what is active, so nothing queued starts.
//
// Steps:
//   R-later       the Later section: New run beside Ask agent on every row with a design, Queued / Queued, but blocked /
//                 the missing file named on the rows that need them, nothing on the chunk without a design
//   R-panel       the chunk panel: New run is the accent button, Work on beside it in the plain look, the drift line is there
//                 and New run still opens
//   R-goal        New run on a row opens the launcher with the design's project, goal, spec, board and shape, and this chunk
//   R-tab         the prefill names the source brainstorm and carries what hears the run
//   R-close       closing the launcher leaves the chunk as it was
//   R-plan        New run on a plan design: an orchestrator start from the plan with its path, no goal; it holds when the
//                 dialog's own project reset and the profile have settled
//   R-tab-gone    a source tab that is gone: no brainstorm and no handback, and the launcher is open all the same
//   R-spec-gone   a spec that is not on disk turns New run off and names the file, on the row and on the panel; one that goes
//                 between the draw and the press opens nothing and turns the button off
//   R-board-gone  a board that is not on disk opens New run without it, with one line in the launcher that goes with the draft
//   R-queued      a waiting entry replaces New run with Queued (or Queued, but blocked: <reason>); the chunk stays in Later
//   R-unqueued    the entries removed, New run is back and the chunk is still in Later
//   R-started     a deferred run made with the chunk: it has left Later, sits in the plan with the run attached, no New run
//   R-cancelled   the run cancelled: the chunk is pending in the plan and New run is back on its panel

import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";

const NAME = "save-design-run";
const PROJECT = "verify-save-design-run";
const TITLE = "verify-save-design-run";
const AGENT_NAME = "design source agent";
const GONE_TAB = "save-design-run-gone-tab";
const GRID_KEY = "agent.grids";
const GRID_EMPTY = { project: null, grids: {} };
const RPC = { timeout: 60000 };

const PLAN_CHUNK = "Plan one";
const L = {
    GOAL: "Dark mode for the Brief",
    PLAN: "Export the audit log",
    GONE_TAB: "Sync the roster",
    SPEC_GONE: "Rework the tray",
    BOARD_GONE: "Retire the toolbar",
    PRESS: "Reread at the press",
    QUEUED: "Cache the briefing",
    BLOCKED: "Trim the logs",
    RUN: "Move the sidebar",
    PLAIN: "Think about names",
};
const LATER_COUNT = Object.keys(L).length;
const QUEUE_GOAL = "verify save-design-run: the queued run";
const FILL_GOAL = "verify save-design-run: the run that never lands";

const nap = (ms) => new Promise((r) => setTimeout(r, ms));
const norm = (s) => (s || "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
const git = (cwd, ...args) =>
    execFileSync("git", ["-c", "user.name=verify", "-c", "user.email=verify@example.invalid", ...args], { cwd, stdio: "ignore" });

const FLAT = `const flat = (el) => (el?.textContent ?? '').replace(/\\s+/g, ' ').trim();`;

// the Later section's rows as drawn: the New run control on each (its state, its element, whether it is a button that can be
// pressed, its look, whether it comes before Ask agent) and the words beside it that name a missing file
const READ_ROWS = `(() => {
    ${FLAT}
    const rows = [...document.querySelectorAll('[data-later-row]')].map((r) => {
        const run = r.querySelector('[data-design-run]');
        const ask = r.querySelector('[data-later-ask]');
        const reason = r.querySelector('[data-design-run-reason]');
        return {
            label: r.dataset.laterLabel,
            ask: !!ask,
            run: run
                ? {
                      state: run.dataset.state,
                      tag: run.tagName,
                      text: flat(run),
                      disabled: run.disabled === true,
                      accent: run.className.includes('bg-accentbg'),
                      beforeAsk: !!ask && !!(run.compareDocumentPosition(ask) & Node.DOCUMENT_POSITION_FOLLOWING),
                  }
                : null,
            reason: reason ? flat(reason) : null,
        };
    });
    return { count: rows.length, rows, region: document.querySelector('[data-jarvis-brief-region="later-chunks"]') != null };
})()`;

// the chunk panel's head: the control, Work on, and the drift line under the label
const READ_PANEL = `(() => {
    ${FLAT}
    const head = document.querySelector('[data-jarvis-chunk-head]');
    if (!head) return { head: false };
    const run = head.querySelector('[data-design-run]');
    const work = head.querySelector('[data-jarvis-chunk-work]');
    const reason = head.querySelector('[data-design-run-reason]');
    const drift = document.querySelector('[data-jarvis-chunk-drift]');
    return {
        head: true,
        chunk: document.querySelector('[data-jarvis-chunk-view]')?.dataset.jarvisChunkView ?? null,
        position: flat(head.querySelector('[data-jarvis-chunk-position]')) || null,
        run: run
            ? {
                  label: run.dataset.designRun,
                  state: run.dataset.state,
                  tag: run.tagName,
                  text: flat(run),
                  disabled: run.disabled === true,
                  accent: run.className.includes('bg-accentbg'),
              }
            : null,
        reason: reason ? flat(reason) : null,
        work: work ? { kind: work.dataset.jarvisChunkWork, text: flat(work), accent: work.className.includes('bg-accentbg') } : null,
        runBeforeWork: !!run && !!work && !!(run.compareDocumentPosition(work) & Node.DOCUMENT_POSITION_FOLLOWING),
        drift: drift ? { kind: drift.dataset.jarvisChunkDrift, text: flat(drift) } : null,
    };
})()`;

// what the launcher holds once a prefill has been applied: the atoms the prefill fills, and what is drawn of them
const READ_LAUNCHER = `
    const S = await mod("app/view/agents/launcherstore.ts");
    const R = await mod("app/view/agents/runconfigstore.ts");
    const g = (a) => globalStore.get(a);
    return {
        open: document.querySelector('[data-launcher]') != null,
        project: g(S.launcherProjectAtom),
        goal: g(S.launcherGoalAtom),
        spec: g(S.launcherSpecPathAtom),
        prototype: g(S.launcherPrototypeAtom),
        chunks: g(S.launcherChunksAtom),
        brainstorm: g(S.launcherBrainstormAtom),
        handback: g(S.launcherHandbackAtom) != null,
        note: g(S.launcherPrefillNoteAtom),
        shape: g(R.runShapeAtom),
        start: g(R.startAtom),
        plan: g(R.planPathAtom),
        touched: g(R.configTouchedAtom),
        planInput: document.querySelector('[data-jarvis-plan-path]')?.value ?? null,
        noteShown: flat(document.querySelector('[data-launcher-prefill-note]')) || null,
        primary: (() => {
            const b = document.querySelector('[data-launcher-primary]');
            return b ? { mode: b.getAttribute('data-launcher-primary'), disabled: b.disabled === true } : null;
        })(),
    };`;

const rowSel = (label) => `[data-later-row][data-later-label=${JSON.stringify(label)}]`;
const runIn = (label) => `${rowSel(label)} [data-design-run]`;
const clickExpr = (sel) => `document.querySelector(${JSON.stringify(sel)})?.click() ?? null`;
const CLOSE_LAUNCHER = `document.querySelector('[data-launcher] button[aria-label="Close"]')?.click() ?? null`;
const CLOSE_SHEET = `document.querySelector('[data-jarvis-chunk-head] button[aria-label="Close (Esc)"]')?.click() ?? null`;

export default function (kit) {
    const { waveService, briefNap, briefViewport, briefDeleteEfforts, polishWaitFor, polishReload } = kit;
    const { makeTab, closeTabs } = AC.tabFixtures({ waveService });

    const rows = (h) => h.ev(READ_ROWS).catch(() => null);
    const panel = (h) => h.ev(READ_PANEL).catch(() => null);
    const launcher = (h) => AC.agentPage(h, READ_LAUNCHER).catch(() => null);
    const rowOf = (facts, label) => facts?.rows?.find((r) => r.label === label) ?? null;

    // reads until `ok` holds for what was read, or `ms` pass; the last read comes back either way
    async function until(read, ok, ms = 10_000) {
        let last = null;
        for (let waited = 0; waited < ms; waited += 250) {
            last = await read();
            if (last != null && ok(last)) return last;
            await nap(250);
        }
        return last;
    }
    const serverChunk = async (h, oid, label) => {
        const effort = (await h.rpc("effortget", { effortoid: oid }))?.effort;
        return (effort?.chunks ?? []).find((c) => c.label === label) ?? null;
    };
    const hasRun = (chunk) => (chunk?.workrefs ?? []).some((w) => w.kind === "run");
    const closeLauncher = async (h) => {
        await h.ev(CLOSE_LAUNCHER);
        return polishWaitFor(h, `document.querySelector('[data-launcher]') == null`, 5000);
    };
    // the launcher after a press: opened, with the prefill applied (its project picked and its chunk in)
    const launcherUp = (h, ms = 10_000) => until(() => launcher(h), (f) => f.open && f.project === PROJECT && f.chunks.length === 1, ms);
    // the Brief on the Later section with every row drawn and the files read (a row whose spec is gone settles to off)
    const later = (h, ok, ms = 20_000) => until(() => rows(h), (f) => f.count === LATER_COUNT && ok(f), ms);
    const showLater = async (h) => {
        await h.ev(CLOSE_SHEET);
        await h.ev(`document.querySelector('[data-jarvis-brief-region="later-chunks"]')?.scrollIntoView({ block: 'center' })`);
        await briefNap(300);
    };
    const openPanelFromRow = async (h, label) => {
        await h.ev(CLOSE_SHEET);
        await h.ev(clickExpr(`${rowSel(label)} [data-later-open]`));
        return until(() => panel(h), (f) => f.head === true && f.chunk === label && f.run != null);
    };

    const scenario = {
        name: NAME,
        surface: "jarvis",
        async arrange(h) {
            const ctx = {
                dir: mkdtempSync(join(tmpdir(), "verify-save-design-run-")),
                prevGrid: await h.ev(`localStorage.getItem(${JSON.stringify(GRID_KEY)})`),
                entryIds: [],
                oids: {},
            };
            let at = "writing the project";
            try {
                const f = (name) => join(ctx.dir, name);
                ctx.files = {
                    spec: f("spec.md"),
                    plan: f("plan.md"),
                    board: f("Main.dc.html"),
                    brainstorm: f("brainstorm.json"),
                    press: f("press-spec.md"),
                    goneSpec: f("gone-spec.md"),
                    goneBoard: f("gone-board.dc.html"),
                    blockedPlan: f("blocked-plan.md"),
                };
                writeFileSync(ctx.files.spec, "# Spec\n\nDark mode for the Brief.\n");
                writeFileSync(ctx.files.plan, "# Plan\n\n### Task 1: Do nothing\n\nMake no change.\n");
                writeFileSync(ctx.files.board, "<!doctype html><title>board</title>\n");
                writeFileSync(ctx.files.brainstorm, "{}\n");
                writeFileSync(ctx.files.press, "# Spec\n\nRead again at the press.\n");
                writeFileSync(ctx.files.blockedPlan, "# Plan\n\n### Task 1: Do nothing\n\nMake no change.\n");
                git(ctx.dir, "init", "-q");
                git(ctx.dir, "add", "-A");
                git(ctx.dir, "commit", "-q", "-m", "one");
                at = "registering the project";
                await h.rpc("createproject", { name: PROJECT, path: ctx.dir });
                ctx.project = PROJECT;
                let known = false;
                for (let waited = 0; waited < 30000 && !known; waited += 250) {
                    known = (await h.rpc("getfullconfig", null))?.projects?.[PROJECT] != null;
                    if (!known) await nap(250);
                }
                if (!known) throw new Error(`project ${PROJECT} never reached the config`);
                const channels = (await h.rpc("getchannels", null))?.channels ?? [];
                ctx.channelId = channels.find((c) => norm(c.projectpath) === norm(ctx.dir))?.oid ?? "";
                if (ctx.channelId === "") throw new Error("createproject made no channel for the project");

                at = "resetting the grid";
                await h.ev(`localStorage.setItem(${JSON.stringify(GRID_KEY)}, ${JSON.stringify(JSON.stringify(GRID_EMPTY))})`);
                await polishReload(h);
                await h.goto("agent");
                at = "making the source tab";
                ctx.tab = await makeTab(h, ctx, { label: AGENT_NAME });
                at = "setting the roster";
                const now = Date.now();
                await AC.setRoster(h, [
                    {
                        project: PROJECT,
                        state: "idle",
                        idleSince: now - 3_600_000,
                        task: "Design the dark mode",
                        agent: "claude",
                        model: "opus",
                        id: ctx.tab.tabId,
                        name: AGENT_NAME,
                        blockId: ctx.tab.blockId,
                    },
                ]);

                at = "seeding the initiative";
                const note = "Saved from an approved design.";
                const base = { project: PROJECT };
                const brainstorm = (tab) => ({ tab, path: ctx.files.brainstorm });
                const laterOp = (label, design) => ({ op: "addChunk", label, later: true, note, design });
                const effort = await h.rpc("effortcreate", { title: TITLE, project: PROJECT, chunks: [{ label: PLAN_CHUNK }] });
                ctx.oids.a = effort.effortoid;
                await h.rpc("effortmutate", {
                    effortoid: ctx.oids.a,
                    author: "you",
                    ops: [
                        laterOp(L.GOAL, {
                            ...base,
                            title: "Dark mode",
                            spec: ctx.files.spec,
                            board: ctx.files.board,
                            shape: "orchestrator",
                            brainstorm: brainstorm(ctx.tab.tabId),
                        }),
                        laterOp(L.PLAN, { ...base, title: "Audit export", plan: ctx.files.plan, shape: "orchestrator" }),
                        laterOp(L.GONE_TAB, {
                            ...base,
                            title: "Roster sync",
                            spec: ctx.files.spec,
                            shape: "orchestrator",
                            brainstorm: brainstorm(GONE_TAB),
                        }),
                        laterOp(L.SPEC_GONE, { ...base, title: "Tray", spec: ctx.files.goneSpec, shape: "orchestrator" }),
                        laterOp(L.BOARD_GONE, {
                            ...base,
                            title: "Toolbar",
                            spec: ctx.files.spec,
                            board: ctx.files.goneBoard,
                            shape: "quick",
                        }),
                        laterOp(L.PRESS, { ...base, title: "Press", spec: ctx.files.press, shape: "quick" }),
                        laterOp(L.QUEUED, { ...base, title: "Briefing cache", spec: ctx.files.spec, shape: "quick" }),
                        laterOp(L.BLOCKED, { ...base, title: "Log trim", spec: ctx.files.spec, shape: "quick" }),
                        laterOp(L.RUN, { ...base, title: "Sidebar", spec: ctx.files.spec, shape: "quick" }),
                        { op: "addChunk", label: L.PLAIN, later: true, note: "Think about names, later." },
                    ],
                });

                at = "making the run that never lands";
                // a commit after the chunks were written, so the panel has drift to show
                await nap(1500);
                writeFileSync(join(ctx.dir, "later.txt"), "two\n");
                git(ctx.dir, "add", "-A");
                git(ctx.dir, "commit", "-q", "-m", "two");

                ctx.prevMax = (await h.rpc("getfullconfig", null))?.settings?.["runs:maxactive"] ?? null;
                const wslist = await h.rpc("workspacelist", null);
                ctx.workspaceId = ctx.workspaceId ?? wslist[0].workspacedata.oid;
                const fill = await h.rpc(
                    "createrun",
                    {
                        channelid: ctx.channelId,
                        workspaceid: ctx.workspaceId,
                        goal: FILL_GOAL,
                        runtime: "claude",
                        mode: "quick",
                        deferstart: true,
                    },
                    RPC
                );
                ctx.fillId = fill.run.id ?? fill.run.oid;
                // the cap is held at what is active, so an entry that waits for room only does not start
                const active = (await h.rpc("runqueuelist", null))?.active ?? 0;
                if (active < 1) throw new Error("the run that never lands is not counted as active");
                await h.rpc("setconfig", { "runs:maxactive": active });

                at = "queueing the runs";
                const ref = (label) => ({ effortoid: ctx.oids.a, chunklabel: label });
                const forEntry = { channelid: ctx.channelId, workspaceid: ctx.workspaceId, runtime: "claude", deferstart: true };
                const queued = await h.rpc(
                    "runqueueadd",
                    {
                        data: { ...forEntry, mode: "quick", goal: QUEUE_GOAL, chunks: [ref(L.QUEUED)] },
                        after: [ctx.fillId],
                    },
                    RPC
                );
                ctx.entryIds.push(queued.id);
                const blocked = await h.rpc(
                    "runqueueadd",
                    { data: { ...forEntry, mode: "orchestrator", planpath: ctx.files.blockedPlan, chunks: [ref(L.BLOCKED)] } },
                    RPC
                );
                ctx.entryIds.push(blocked.id);
                // its plan gone, the entry's start fails reading it, which blocks it. The loop may be mid-evaluation, and a
                // Start now then answers "another queued run is starting" and blocks nothing: try again until it is blocked
                rmSync(ctx.files.blockedPlan);
                for (let i = 0; i < 8 && !ctx.blocked; i++) {
                    try {
                        await h.rpc("runqueuestartnow", { id: blocked.id }, RPC);
                    } catch (e) {
                        ctx.blockedError = String(e?.message ?? e);
                    }
                    ctx.blocked = (await kit.rqList(h)).find((x) => x.id === blocked.id)?.state === "blocked";
                    if (!ctx.blocked) await nap(500);
                }
            } catch (e) {
                ctx.arrangeError = `${at}: ${String(e?.message ?? e)}`;
            }
            return ctx;
        },

        async assert(h, ctx) {
            const steps = [];
            const rec = (step, ok, detail) =>
                steps.push({ step, ok: ok === true, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
            const arranged = ctx.arrangeError == null && ctx.blocked === true;
            rec(
                "0. the initiative holds ten later chunks, nine with a design; the queue holds one entry waiting on a run and one blocked; the source agent is in the roster",
                arranged,
                ctx.arrangeError ?? JSON.stringify({ blocked: ctx.blocked, blockedError: ctx.blockedError ?? null, entries: ctx.entryIds })
            );
            if (!arranged) return steps;
            const oid = ctx.oids.a;
            const oref = `effort:${oid}`;
            const tabId = ctx.tab.tabId;
            const brainstormRef = { tab: tabId, path: ctx.files.brainstorm };
            const chunkRef = (label) => [{ effortoid: oid, chunklabel: label }];
            const SETTLED = (f) =>
                [L.GOAL, L.PLAN, L.GONE_TAB, L.BOARD_GONE, L.PRESS, L.RUN].every((l) => rowOf(f, l)?.run?.state === "new") &&
                rowOf(f, L.SPEC_GONE)?.run?.state === "off" &&
                rowOf(f, L.QUEUED)?.run?.state === "queued" &&
                rowOf(f, L.BLOCKED)?.run?.state === "blocked";
            try {
                await briefViewport(h, 1600, 1000);
                await h.goto("jarvis");

                // R-later. the Later section (board Around, third block)
                const first = await later(h, SETTLED);
                await showLater(h);
                await h.shot("cdp-shots/save-design-run-later.png");
                const newRows = [L.GOAL, L.PLAN, L.GONE_TAB, L.BOARD_GONE, L.PRESS, L.RUN].map((l) => rowOf(first, l));
                rec(
                    "R-later. every row with a design draws New run, an accent button before Ask agent: a waiting entry reads Queued, a blocked one Queued, but blocked: <reason>, and a spec that is gone turns it off and names the file beside it; the chunk with no design draws as before",
                    first?.region === true &&
                        first.count === LATER_COUNT &&
                        newRows.every(
                            (r) =>
                                r?.run?.tag === "BUTTON" &&
                                r.run.text === "New run" &&
                                r.run.disabled === false &&
                                r.run.accent === true &&
                                r.run.beforeAsk === true &&
                                r.reason == null
                        ) &&
                        rowOf(first, L.QUEUED)?.run?.tag === "SPAN" &&
                        rowOf(first, L.QUEUED).run.text === "Queued" &&
                        rowOf(first, L.BLOCKED)?.run?.tag === "SPAN" &&
                        rowOf(first, L.BLOCKED).run.text.startsWith("Queued, but blocked") &&
                        rowOf(first, L.SPEC_GONE)?.run?.tag === "BUTTON" &&
                        rowOf(first, L.SPEC_GONE).run.disabled === true &&
                        rowOf(first, L.SPEC_GONE).reason === "gone-spec.md is not on disk" &&
                        rowOf(first, L.PLAIN)?.run == null &&
                        rowOf(first, L.PLAIN)?.ask === true,
                    first
                );

                // R-panel. the chunk panel: New run accent, Work on plain beside it, the drift line there and nothing stopped
                const p1 = await openPanelFromRow(h, L.GOAL);
                await until(() => panel(h), (f) => f.drift != null, 8000);
                const p1b = await panel(h);
                await briefNap(300);
                await h.shot("cdp-shots/save-design-run-panel.png");
                rec(
                    "R-panel. a later chunk's panel draws New run as the accent button with Work on beside it in the plain look; the drift line reads as today and New run still opens",
                    p1?.head === true &&
                        p1b?.run?.state === "new" &&
                        p1b.run.tag === "BUTTON" &&
                        p1b.run.text === "New run" &&
                        p1b.run.accent === true &&
                        p1b.run.disabled === false &&
                        p1b.work?.accent === false &&
                        p1b.runBeforeWork === true &&
                        /^Written/.test(p1b.drift?.text ?? ""),
                    p1b
                );
                await h.ev(CLOSE_SHEET);

                // R-goal and R-tab. New run on the goal design's row opens the launcher filled in
                await showLater(h);
                await h.ev(clickExpr(runIn(L.GOAL)));
                const goal = await launcherUp(h);
                await briefNap(400);
                await h.shot("cdp-shots/save-design-run-goal.png");
                rec(
                    "R-goal. New run opens the launcher with the design's project, this chunk, the goal Approve would have written, the spec, the board and an orchestrator shape (a board rides only an orchestrator run), on a goal start",
                    goal?.open === true &&
                        goal.project === PROJECT &&
                        JSON.stringify(goal.chunks) === JSON.stringify(chunkRef(L.GOAL)) &&
                        goal.goal === `Build Dark mode as specified in ${ctx.files.spec}.` &&
                        goal.spec === ctx.files.spec &&
                        goal.prototype === ctx.files.board &&
                        goal.shape === "orchestrator" &&
                        goal.start === "goal" &&
                        goal.plan === "" &&
                        goal.note === "",
                    goal
                );
                rec(
                    "R-tab. the prefill names the source brainstorm (its tab and brainstorm.json) and carries what the agent hears the run's start through",
                    goal?.open === true && JSON.stringify(goal.brainstorm) === JSON.stringify(brainstormRef) && goal.handback === true,
                    { brainstorm: goal?.brainstorm, handback: goal?.handback, tab: tabId }
                );

                // R-close. closing the launcher writes nothing: the chunk is as it was
                const closed = await closeLauncher(h);
                await showLater(h);
                const afterClose = await later(h, SETTLED, 8000);
                const goalChunk = await serverChunk(h, oid, L.GOAL);
                const queueAfter = await kit.rqList(h);
                await h.shot("cdp-shots/save-design-run-closed.png");
                rec(
                    "R-close. closing the launcher leaves the chunk as it was: still later and pending with its design and no run, its row still on Later with New run, and no queue entry names it",
                    closed === true &&
                        goalChunk?.later === true &&
                        goalChunk.status === "pending" &&
                        goalChunk.design != null &&
                        !hasRun(goalChunk) &&
                        rowOf(afterClose, L.GOAL)?.run?.state === "new" &&
                        !queueAfter.some((e) => (e.data?.chunks ?? []).some((c) => c.chunklabel === L.GOAL)),
                    { closed, chunk: goalChunk && { later: goalChunk.later, status: goalChunk.status, workrefs: goalChunk.workrefs, design: goalChunk.design != null }, queue: queueAfter.map((e) => e.id) }
                );

                // R-plan. a plan design, from its panel: an orchestrator start from the plan, no goal, and it holds once the
                // dialog's own project reset and the profile have had their say
                const p2 = await openPanelFromRow(h, L.PLAN);
                await h.ev(clickExpr(`[data-jarvis-chunk-head] [data-design-run=${JSON.stringify(L.PLAN)}]`));
                const plan0 = await launcherUp(h);
                await nap(2500);
                const plan = await launcher(h);
                await briefNap(300);
                await h.shot("cdp-shots/save-design-run-plan.png");
                rec(
                    "R-plan. New run from a plan design's panel opens an orchestrator start from the plan with its path in the field and no goal, and the start is still the plan's after the dialog has reset its configuration and the project's profile has arrived",
                    p2?.run?.state === "new" &&
                        plan0?.open === true &&
                        plan?.open === true &&
                        plan.project === PROJECT &&
                        plan.start === "plan" &&
                        plan.plan === ctx.files.plan &&
                        plan.planInput === ctx.files.plan &&
                        plan.goal === "" &&
                        plan.shape === "orchestrator" &&
                        plan.touched === false &&
                        JSON.stringify(plan.chunks) === JSON.stringify(chunkRef(L.PLAN)) &&
                        plan.brainstorm == null &&
                        plan.handback === false,
                    { plan0, plan }
                );
                await closeLauncher(h);

                // R-tab-gone. the source tab is not in the roster: no brainstorm and no handback, and the launcher is up all the same
                await h.ev(CLOSE_SHEET);
                await showLater(h);
                await h.ev(clickExpr(runIn(L.GONE_TAB)));
                const gone = await launcherUp(h);
                await briefNap(300);
                await h.shot("cdp-shots/save-design-run-tab-gone.png");
                rec(
                    "R-tab-gone. a design whose source tab is gone opens New run filled in with no brainstorm and no handback, and the launcher offers its start all the same (Start is not pressed: it would launch an agent)",
                    gone?.open === true &&
                        gone.project === PROJECT &&
                        gone.goal === `Build Roster sync as specified in ${ctx.files.spec}.` &&
                        JSON.stringify(gone.chunks) === JSON.stringify(chunkRef(L.GONE_TAB)) &&
                        gone.brainstorm == null &&
                        gone.handback === false &&
                        gone.start === "goal" &&
                        gone.primary != null,
                    gone
                );
                await closeLauncher(h);

                // R-spec-gone. the spec is gone: off, the file named, on the row and on the panel; one that goes after the draw is
                // found at the press
                await showLater(h);
                await openPanelFromRow(h, L.SPEC_GONE);
                // the control is drawn before the read of the file lands: read the panel until it has settled to off
                const gonePanel = await until(
                    () => panel(h),
                    (f) => f.head === true && f.chunk === L.SPEC_GONE && f.run?.state === "off",
                    10_000
                );
                await briefNap(300);
                await h.shot("cdp-shots/save-design-run-spec-gone.png");
                await h.ev(CLOSE_SHEET);
                await showLater(h);
                rmSync(ctx.files.press);
                await h.ev(clickExpr(runIn(L.PRESS)));
                await nap(800);
                const launchedGone = await launcher(h);
                const afterPress = await later(h, (f) => rowOf(f, L.PRESS)?.run?.state === "off", 8000);
                await h.shot("cdp-shots/save-design-run-press-gone.png");
                rec(
                    "R-spec-gone. a spec that is not on disk turns New run off on the row and on the panel and names gone-spec.md beside it; a spec removed after the row was drawn is found at the press: the launcher does not open and New run turns off naming press-spec.md",
                    rowOf(first, L.SPEC_GONE)?.run?.disabled === true &&
                        rowOf(first, L.SPEC_GONE).reason === "gone-spec.md is not on disk" &&
                        gonePanel?.run?.state === "off" &&
                        gonePanel.run.disabled === true &&
                        gonePanel.reason === "gone-spec.md is not on disk" &&
                        launchedGone?.open === false &&
                        rowOf(afterPress, L.PRESS)?.run?.disabled === true &&
                        rowOf(afterPress, L.PRESS)?.reason === "press-spec.md is not on disk",
                    { gonePanel, launchedGone: launchedGone?.open, press: rowOf(afterPress, L.PRESS) }
                );

                // R-board-gone. the board is gone: New run opens without it, with one line that goes with the draft
                await h.ev(clickExpr(runIn(L.BOARD_GONE)));
                const board = await launcherUp(h);
                await briefNap(400);
                await h.shot("cdp-shots/save-design-run-board-gone.png");
                const kept = await closeLauncher(h).then(() => launcher(h));
                await AC.agentPage(h, `const S = await mod("app/view/agents/launcherstore.ts"); S.clearLauncherDraft(); return true;`);
                const cleared = await launcher(h);
                rec(
                    "R-board-gone. a board that is not on disk opens New run without it and with one line in the launcher saying so; the line stays through a close and goes with the draft",
                    board?.open === true &&
                        board.prototype === "" &&
                        board.goal === `Build Toolbar as specified in ${ctx.files.spec}.` &&
                        board.note === "gone-board.dc.html is not on disk, so this opens without the board." &&
                        board.noteShown === board.note &&
                        kept?.note === board.note &&
                        cleared?.note === "",
                    { board, keptNote: kept?.note, clearedNote: cleared?.note }
                );

                // R-queued. a waiting entry stands in for New run, and the chunks stay in Later
                await showLater(h);
                const queued = await later(
                    h,
                    (f) => rowOf(f, L.QUEUED)?.run?.state === "queued" && rowOf(f, L.BLOCKED)?.run?.state === "blocked",
                    8000
                );
                const queuedChunk = await serverChunk(h, oid, L.QUEUED);
                const blockedChunk = await serverChunk(h, oid, L.BLOCKED);
                const entries = await kit.rqList(h);
                // the row's text has its whitespace collapsed, as the reason is drawn
                const blockedReason = (entries.find((e) => e.id === ctx.entryIds[1])?.reason ?? "").replace(/\s+/g, " ").trim();
                const panelQueued = await openPanelFromRow(h, L.QUEUED).catch(() => null);
                await h.shot("cdp-shots/save-design-run-queued.png");
                await h.ev(CLOSE_SHEET);
                rec(
                    "R-queued. while an entry waits, New run reads Queued (Queued, but blocked: <reason> for a blocked one) and the chunk stays in Later",
                    rowOf(queued, L.QUEUED)?.run?.text === "Queued" &&
                        rowOf(queued, L.QUEUED).run.tag === "SPAN" &&
                        rowOf(queued, L.BLOCKED)?.run?.text ===
                            (blockedReason !== "" ? `Queued, but blocked: ${blockedReason}` : "Queued, but blocked") &&
                        queuedChunk?.later === true &&
                        blockedChunk?.later === true &&
                        !hasRun(queuedChunk) &&
                        !hasRun(blockedChunk),
                    { queued: rowOf(queued, L.QUEUED), blocked: rowOf(queued, L.BLOCKED), blockedReason, panelQueued: panelQueued?.run }
                );

                // R-unqueued. the entries removed, New run is back on both, and both chunks are still in Later
                await showLater(h);
                for (const id of ctx.entryIds) await h.rpc("runqueueremove", { id }, RPC).catch(() => {});
                const unqueued = await later(
                    h,
                    (f) => rowOf(f, L.QUEUED)?.run?.state === "new" && rowOf(f, L.BLOCKED)?.run?.state === "new",
                    15_000
                );
                await h.shot("cdp-shots/save-design-run-unqueued.png");
                rec(
                    "R-unqueued. with the entries removed New run is back on both chunks, which are still in Later",
                    rowOf(unqueued, L.QUEUED)?.run?.state === "new" &&
                        rowOf(unqueued, L.BLOCKED)?.run?.state === "new" &&
                        (await serverChunk(h, oid, L.QUEUED))?.later === true &&
                        (await serverChunk(h, oid, L.BLOCKED))?.later === true,
                    { queued: rowOf(unqueued, L.QUEUED), blocked: rowOf(unqueued, L.BLOCKED) }
                );
                ctx.entryIds = [];

                // R-started. a run made with the chunk (deferred: it spawns nothing): the chunk leaves Later, sits in the plan
                // with the run attached, and shows no New run
                const made = await h.rpc(
                    "createrun",
                    {
                        channelid: ctx.channelId,
                        workspaceid: ctx.workspaceId,
                        goal: "verify save-design-run: the run that took the chunk",
                        runtime: "claude",
                        mode: "quick",
                        deferstart: true,
                        chunks: chunkRef(L.RUN),
                    },
                    RPC
                );
                ctx.runId = made.run.id ?? made.run.oid;
                let started = null;
                for (let waited = 0; waited < 10_000 && !hasRun(started); waited += 250) {
                    started = await serverChunk(h, oid, L.RUN);
                    if (!hasRun(started)) await nap(250);
                }
                // the Brief hears runchunks:changed and reads itself again, with no click and no reload
                const gone5 = await until(() => rows(h), (f) => rowOf(f, L.RUN) == null && f.count === LATER_COUNT - 1, 20_000);
                await AC.agentPage(
                    h,
                    `const S = await mod("app/view/jarvis/initiativesheetstore.ts"); S.openInitiativeChunk(${JSON.stringify(oref)}, ${JSON.stringify(L.RUN)}); return true;`
                );
                // open is not enough: the panel has its position once the detail is read again, and no New run
                const p5 = await until(
                    () => panel(h),
                    (f) => f.head === true && f.chunk === L.RUN && f.run == null && /^chunk \d+ \/ \d+$/.test(f.position ?? ""),
                    20_000
                );
                await briefNap(300);
                await h.shot("cdp-shots/save-design-run-started.png");
                rec(
                    "R-started. once a run holds the chunk it has left Later, sits in the plan (it has a position) with the run attached, and its panel shows no New run",
                    started?.later !== true &&
                        hasRun(started) &&
                        started.design != null &&
                        rowOf(gone5, L.RUN) == null &&
                        p5?.head === true &&
                        p5.run == null &&
                        /^chunk \d+ \/ \d+$/.test(p5.position ?? ""),
                    { started: started && { later: started.later, status: started.status, workrefs: started.workrefs }, p5 }
                );

                // R-cancelled. the run cancelled: the chunk is pending in the plan, with its design, and New run is back
                await h.rpc("cancelrun", { channelid: ctx.channelId, runid: ctx.runId }, RPC);
                let released = null;
                for (let waited = 0; waited < 10_000 && (released == null || hasRun(released)); waited += 250) {
                    released = await serverChunk(h, oid, L.RUN);
                    if (hasRun(released)) await nap(250);
                }
                // New run alone was true of the stale panel: it is back with the chunk in the plan once it has its position too
                const p6 = await until(
                    () => panel(h),
                    (f) => f.head === true && f.run?.state === "new" && /^chunk \d+ \/ \d+$/.test(f.position ?? ""),
                    20_000
                );
                await briefNap(300);
                await h.shot("cdp-shots/save-design-run-cancelled.png");
                rec(
                    "R-cancelled. a cancelled run leaves the chunk pending in the plan with its design, and New run is back on its panel",
                    released != null &&
                        !hasRun(released) &&
                        released.status === "pending" &&
                        released.later !== true &&
                        released.design != null &&
                        p6?.run?.state === "new" &&
                        p6.run.tag === "BUTTON" &&
                        /^chunk \d+ \/ \d+$/.test(p6.position ?? ""),
                    { released: released && { later: released.later, status: released.status, workrefs: released.workrefs }, p6 }
                );
            } catch (e) {
                rec("the steps ran to the end", false, String(e?.message ?? e));
            }
            return steps;
        },

        async teardown(h, ctx) {
            const step = async (what, fn) => {
                try {
                    await fn();
                } catch (e) {
                    console.error(`save-design-run teardown: ${what} failed: ${e?.message ?? e}`);
                }
            };
            await step("close the launcher and the sheet", async () => {
                await h.ev(CLOSE_LAUNCHER);
                await h.ev(CLOSE_SHEET);
            });
            await step("end the launcher's draft", () =>
                AC.agentPage(h, `const S = await mod("app/view/agents/launcherstore.ts"); S.endLauncherDraft(); return true;`)
            );
            // the entries go before the cap is restored, so restoring it cannot start one
            await step("remove the entries", async () => {
                for (const e of await kit.rqList(h)) {
                    if (ctx.entryIds.includes(e.id) || e.data?.goal === QUEUE_GOAL || e.data?.channelid === ctx.channelId) {
                        await h.rpc("runqueueremove", { id: e.id });
                    }
                }
            });
            await step("cancel the runs", async () => {
                if (!ctx.channelId) return;
                const runs = (await h.rpc("getchannelruns", { channelid: ctx.channelId }))?.runs ?? [];
                for (const run of runs) {
                    if (run.status !== "cancelled") await h.rpc("cancelrun", { channelid: ctx.channelId, runid: run.id });
                }
            });
            await step("delete the initiative", () => briefDeleteEfforts(h, TITLE));
            if ("prevMax" in ctx) {
                await step("restore runs:maxactive", () => h.rpc("setconfig", { "runs:maxactive": ctx.prevMax }));
            }
            await step("restore the roster", () => AC.restoreRoster(h));
            await step("close the fixture tab", () => closeTabs(h, ctx));
            if (ctx.project) {
                // deleteproject leaves the channel createproject made, so that goes too
                await step("remove the project", async () => {
                    await h.rpc("deleteproject", { name: ctx.project });
                    const channels = (await h.rpc("getchannels", null))?.channels ?? [];
                    for (const c of channels.filter((c) => norm(c.projectpath) === norm(ctx.dir))) {
                        await h.rpc("deletechannel", { channelid: c.oid });
                    }
                });
            }
            await step("restore the grid", () =>
                h.ev(
                    ctx.prevGrid == null
                        ? `localStorage.removeItem(${JSON.stringify(GRID_KEY)})`
                        : `localStorage.setItem(${JSON.stringify(GRID_KEY)}, ${JSON.stringify(ctx.prevGrid)})`
                )
            );
            await step("remove the project folder", () => rmSync(ctx.dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 }));
            await step("clear the viewport", () => h.cdp("Emulation.clearDeviceMetricsOverride"));
            await step("reload onto the live roster", () => polishReload(h));
            await step("go home", () => h.goto("cockpit"));
        },
    };

    return [scenario];
}
