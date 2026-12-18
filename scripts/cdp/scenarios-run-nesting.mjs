// run-nesting: a quick run started from an agent's session (`wsh runs start` in its tab, which the run records as
// origintabid) nests under that agent in the Agent tree, and a run its agent started nests one level further
// (docs/superpowers/specs/2026-11-25-kael-sync-agent-tree-nesting-design.md; frontend/app/view/agents/agenttreemodel.ts
// buildAgentTree, runlineage.ts lineageOf, agenttree.tsx Guides). Ported from the fork's agent-workers scenario.
//
// No agent runs: the roster goes in the page's dev mock roster, and each fixture agent's run is a run object seeded in the
// page's object cache only (wavesrv never sees it), which is all lineageOf reads. The agents carry no block, so no terminal
// resyncs, and none is focused.
//   1. the tree draws the starter, its run one level in, that run's own run two levels in, then a run started from the
//      cockpit and one whose origin tab is gone, both at the top; each nested row on one guide per level, 28px and 45px in
//  1b. the pointer on the starter's row lights its run's row; on that run's row it lights the starter and the run under
//      it (runoriginlitstore.ts useOriginLit, useRunLit). The lit mark ([data-origin-lit]) is an accent edge, no fill
//   2. the starter's tab gone from the roster: its row is gone, its run is a top-level row again (no guide) and the run under
//      it follows it one level in (28px, one guide); the cockpit's run and the orphan stay top-level. Where the run lands
//      among the top-level rows is not asserted: a row that was nested has no stored place, so the tree puts it first
//      (treeorder.ts reconcileOrder, newest seen first), and that order is kept in the app's `agent.tree.order`
//   3. a worker an agent started with `wsh agents start` nests the same way, with no run behind it: its roster row names
//      its parent (parentTabId, the tab's agent:parenttab), so a worker sits under the starter one level in (28px) and
//      that worker's own worker two levels in (45px), on one guide per level
//      (docs/superpowers/specs/2026-12-05-kael-sync-agent-workers-design.md, "Where it shows")
//   4. an orchestrator run a brainstorm's Approve started (no origin tab; the brainstorm's file names it) nests under the
//      brainstorming agent one level in (28px, one guide), and that agent's row drops its brainstorm line, which said the
//      run's state; with the agent's tab gone the run's lead is a top-level row again. The brainstorm is put straight into
//      the page's brainstorm store (no file on disk, no poller), its run seeded like the quick runs
//
// After step 4 there is a shot of it for the person to look at (`run-nesting-4-brainstorm.png`).
// DOM contract: the tree is [data-agent-tree], an agent's row [data-agent-row="<tab>"] with [data-tree-depth].
// kit is scenarios.mjs's RT_KIT (polishWaitFor).

import * as AC from "./agent-page-fixtures.mjs";

const NAME = "run-nesting";
const WAIT_MS = 8_000;
const PROJECT = "verify-run-nesting";
const IDS = {
    starter: "fx-nest-starter",
    run: "fx-nest-run",
    grand: "fx-nest-grand",
    cockpit: "fx-nest-cockpit",
    orphan: "fx-nest-orphan",
    // step 3: workers an agent started (no run), each naming the tab that started it
    worker: "fx-nest-worker",
    workerOfWorker: "fx-nest-worker-worker",
    // step 4: a brainstorming agent and the lead of the orchestrator run its Approve started
    brainstormer: "fx-nest-brainstormer",
    bsLead: "fx-nest-bs-lead",
};
const ORDER = [
    IDS.starter,
    IDS.run,
    IDS.grand,
    IDS.cockpit,
    IDS.orphan,
    IDS.worker,
    IDS.workerOfWorker,
    IDS.brainstormer,
    IDS.bsLead,
];
const BS_RUN = "fx-run-bs-approved";
const runOf = (id) => `fx-run-${id.slice("fx-nest-".length)}`;

// the roster in the order the tree must not simply copy: the nested runs come after the top-level rows they go under
const roster = (now, without = []) =>
    [
        { id: IDS.starter, name: "Plan the release", task: "Plan the release", state: "idle", idleSince: now - 120_000 },
        { id: IDS.cockpit, name: "Cockpit quick run", task: "Tidy the docs", state: "working", activeMs: 90_000, runId: runOf(IDS.cockpit) },
        { id: IDS.run, name: "Started by the planner", task: "Write the notes", state: "working", activeMs: 60_000, runId: runOf(IDS.run) },
        { id: IDS.orphan, name: "Origin gone", task: "Check links", state: "idle", idleSince: now - 30_000, runId: runOf(IDS.orphan) },
        { id: IDS.grand, name: "Started by the notes run", task: "Count the words", state: "working", activeMs: 20_000, runId: runOf(IDS.grand) },
    ]
        .filter((a) => !without.includes(a.id))
        .map((a) => ({ agent: "claude", model: "sonnet 4.5", project: PROJECT, ...a }));

// step 3's roster: the starter, a worker it started and that worker's own worker, the deepest first so the tree must place
// each by its parent rather than copy the roster. A worker has no run: lineageOf reads its parent off the row itself
const workerRoster = (now) =>
    [
        { id: IDS.workerOfWorker, name: "Worker of the worker", task: "Count the words", state: "working", activeMs: 20_000, parentTabId: IDS.worker },
        { id: IDS.starter, name: "Plan the release", task: "Plan the release", state: "idle", idleSince: now - 120_000 },
        { id: IDS.worker, name: "Worker of the planner", task: "Write the notes", state: "working", activeMs: 60_000, parentTabId: IDS.starter },
    ].map((a) => ({ agent: "claude", model: "sonnet 4.5", project: PROJECT, ...a }));

// each fixture agent's run: what lineageOf reads its origin from
const runs = (now) =>
    [
        [IDS.run, IDS.starter],
        [IDS.grand, IDS.run],
        [IDS.cockpit, ""],
        [IDS.orphan, "fx-nest-closed-tab"],
    ].map(([agent, origin]) => ({
        otype: "run",
        oid: runOf(agent),
        version: 1,
        goal: "fixture quick run",
        mode: "quick",
        status: "running",
        phases: [],
        createdts: now,
        ...(origin ? { origintabid: origin } : {}),
    }));

// step 4's roster: the run's lead first, so the tree must place it by the brainstorm rather than copy the roster
const brainstormRoster = (now, without = []) =>
    [
        { id: IDS.bsLead, name: "Build Force land", task: "Build Force land", state: "working", activeMs: 40_000, runId: BS_RUN },
        { id: IDS.brainstormer, name: "Force land button", task: "Force land button", state: "idle", idleSince: now - 60_000 },
    ]
        .filter((a) => !without.includes(a.id))
        .map((a) => ({ agent: "claude", model: "sonnet 4.5", project: PROJECT, ...a }));

// the orchestrator run Approve started: no origin tab, its one phase names its lead's tab (runRoleOf reads a lead off it)
const brainstormRun = (now) => ({
    otype: "run",
    oid: BS_RUN,
    version: 1,
    goal: "Build Force land.",
    mode: "orchestrator",
    status: "running",
    phases: [{ workerorefs: [`tab:${IDS.bsLead}`] }],
    createdts: now,
});

// the brainstorming agent's brainstorm, its file naming the run, put in the page's store as the poller would
const setBrainstorm = (h, on) =>
    AC.agentPage(
        h,
        `const B = await mod("app/view/agents/brainstormstore.ts");
        const all = { ...globalStore.get(B.brainstormsAtom) };
        if (${on}) {
            all[${JSON.stringify(IDS.brainstormer)}] = {
                topic: "force-land", path: "C:/verify-run-nesting/.superpowers/brainstorm/force-land/brainstorm.json",
                cwd: "C:/verify-run-nesting", mode: "terminal",
                file: { v: 1, title: "Force land", spec: "", question: null, working: null, parts: [], history: [], done: true, check: null, run: ${JSON.stringify(BS_RUN)} },
                error: null, failedReads: 0, removed: false, modifiedMs: null, lastViewedMs: Date.now(), board: null,
                showDesign: false, designOpen: false, boards: [], base: null, sent: null, sentCheckAt: null,
                review: { cursor: null, open: {} }, starting: null,
            };
        } else {
            delete all[${JSON.stringify(IDS.brainstormer)}];
        }
        globalStore.set(B.brainstormsAtom, all);
        return true;`
    );

const BS_LINE_ON = `document.querySelector('[data-agent-row="${IDS.brainstormer}"] [data-brainstorm-tree-line]') != null`;

const seedRuns = (h, objs) =>
    AC.agentPage(
        h,
        `for (const obj of ${JSON.stringify(objs)}) {
            const oref = WOS.makeORef(obj.otype, obj.oid);
            await WOS.loadAndPinWaveObject(oref).catch(() => null);
            WOS.setObjectValue(obj);
        }
        return true;`
    );

// the fixture's rows in the tree's order: each one's level, left padding and the guides drawn on it
const READ_ROWS = `(() => {
    const ids = ${JSON.stringify(ORDER)};
    return [...document.querySelectorAll("[data-agent-tree] [data-agent-row]")]
        .filter((el) => ids.includes(el.getAttribute("data-agent-row")))
        .map((el) => ({
            id: el.getAttribute("data-agent-row"),
            depth: Number(el.getAttribute("data-tree-depth")),
            pad: Math.round(parseFloat(getComputedStyle(el).paddingLeft)),
            guides: [...el.children].filter((c) => c.tagName === "SPAN" && getComputedStyle(c).position === "absolute" && c.getBoundingClientRect().width <= 1.5).length,
        }));
})()`;

const shape = (rows) => (rows ?? []).map((r) => `${r.id}@${r.depth}`).join(" ");

// step 2's claim as a pure function of the rows READ_ROWS reads: the starter's row gone, the run top-level on no guide, the
// run under it right after it one level in (28px, one guide), the cockpit's run and the orphan top-level on no guide. It
// also runs in the page as the wait's condition, so it takes the ids it names and closes over nothing
function goneNesting(rows, ids) {
    const list = rows ?? [];
    const at = (id) => list.findIndex((r) => r.id === id);
    const top = (id) => at(id) >= 0 && list[at(id)].depth === 0 && list[at(id)].guides === 0;
    const grand = list[at(ids.grand)];
    return (
        list.length === 4 &&
        at(ids.starter) < 0 &&
        top(ids.run) &&
        at(ids.grand) === at(ids.run) + 1 &&
        grand.depth === 1 &&
        grand.pad === 28 &&
        grand.guides === 1 &&
        top(ids.cockpit) &&
        top(ids.orphan)
    );
}

export default function (kit) {
    const { polishWaitFor } = kit;
    return [
        {
            name: NAME,
            surface: "agent",
            async arrange(h) {
                const ctx = { now: Date.now() };
                try {
                    await h.goto("agent");
                    await seedRuns(h, runs(ctx.now));
                    await AC.setRoster(h, roster(ctx.now));
                } catch (e) {
                    ctx.arrangeError = String(e?.message ?? e);
                }
                return ctx;
            },

            async assert(h, ctx) {
                const steps = [];
                const rec = (step, ok, detail) => steps.push({ step, ok: !!ok, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
                if (ctx.arrangeError != null) {
                    rec("0. the fixture roster and its runs", false, ctx.arrangeError);
                    return steps;
                }
                const wantFull = `${IDS.starter}@0 ${IDS.run}@1 ${IDS.grand}@2 ${IDS.cockpit}@0 ${IDS.orphan}@0`;
                const up = await polishWaitFor(h, `${READ_ROWS}.map((r) => r.id + "@" + r.depth).join(" ") === ${JSON.stringify(wantFull)}`, WAIT_MS);
                const full = await h.ev(READ_ROWS);
                await h.shot(`cdp-shots/${NAME}-1-nested.png`);
                const at = (rows, id) => rows?.find((r) => r.id === id);
                rec(
                    "1. a quick run sits under the agent whose session started it, a run of its agent one level further, each on one guide per level (28px, 45px in); a run from the cockpit and one whose origin tab is gone stay top-level rows",
                    up &&
                        shape(full) === wantFull &&
                        at(full, IDS.run)?.pad === 28 &&
                        at(full, IDS.run)?.guides === 1 &&
                        at(full, IDS.grand)?.pad === 45 &&
                        at(full, IDS.grand)?.guides === 2 &&
                        at(full, IDS.cockpit)?.guides === 0 &&
                        at(full, IDS.orphan)?.guides === 0,
                    { up, rows: full }
                );

                // 1b: the hover link, both ways, with a real pointer
                const pointAt = (id) =>
                    h.ev(`(() => {
                        const el = document.querySelector('[data-agent-tree] [data-agent-row="${id}"]');
                        if (!el) return null;
                        el.scrollIntoView({ block: "center", behavior: "instant" });
                        const b = el.getBoundingClientRect();
                        return { x: Math.round(b.x + Math.min(40, b.width / 2)), y: Math.round(b.y + b.height / 2) };
                    })()`);
                const LIT = `(() => {
                    const lit = (id) => {
                        const m = document.querySelector('[data-agent-tree] [data-agent-row="' + id + '"] > [data-origin-lit]');
                        return m == null ? null : { ring: getComputedStyle(m).boxShadow, bg: getComputedStyle(m).backgroundColor };
                    };
                    return Object.fromEntries(${JSON.stringify(ORDER)}.map((id) => [id, lit(id)]).filter(([, v]) => v != null));
                })()`;
                const hoverLit = async (id) => {
                    const at = await pointAt(id);
                    if (at == null) return { drawn: false };
                    await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: at.x, y: at.y });
                    await polishWaitFor(h, `Object.keys(${LIT}).length > 0`, 3_000);
                    return { drawn: true, lit: await h.ev(LIT) };
                };
                const fromAgent = await hoverLit(IDS.starter);
                await h.shot(`cdp-shots/${NAME}-1b-hover-agent.png`);
                const fromRun = await hoverLit(IDS.run);
                await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1400, y: 980 });
                const cleared = await polishWaitFor(h, `Object.keys(${LIT}).length === 0`, 3_000);
                // an edge, not a fill: a box-shadow ring and a clear background
                const edgeOnly = (m) => m != null && m.ring !== "none" && /rgba\(0, 0, 0, 0\)|transparent/.test(m.bg);
                const litIds = (r) => Object.keys(r?.lit ?? {}).sort().join(" ");
                rec(
                    "1b. hovering an agent lights the run it started, and hovering that run lights the agent, with an accent edge and no fill; leaving clears both",
                    fromAgent.drawn &&
                        litIds(fromAgent) === IDS.run &&
                        edgeOnly(fromAgent.lit[IDS.run]) &&
                        fromRun.drawn &&
                        litIds(fromRun) === [IDS.grand, IDS.starter].sort().join(" ") &&
                        edgeOnly(fromRun.lit[IDS.starter]) &&
                        cleared,
                    { fromAgent, fromRun, cleared }
                );

                await AC.setRoster(h, roster(ctx.now, [IDS.starter]));
                const moved = await polishWaitFor(h, `(${goneNesting})(${READ_ROWS}, ${JSON.stringify(IDS)})`, WAIT_MS);
                const gone = await h.ev(READ_ROWS);
                await h.shot(`cdp-shots/${NAME}-2-origin-gone.png`);
                rec(
                    "2. with the starter's tab gone, its run is a top-level row on no guide and the run under it follows it one level in (28px, one guide); the cockpit's run and the orphan stay top-level",
                    moved && goneNesting(gone, IDS),
                    { moved, rows: gone }
                );

                await AC.setRoster(h, workerRoster(ctx.now));
                const wantWorkers = `${IDS.starter}@0 ${IDS.worker}@1 ${IDS.workerOfWorker}@2`;
                const nested = await polishWaitFor(h, `${READ_ROWS}.map((r) => r.id + "@" + r.depth).join(" ") === ${JSON.stringify(wantWorkers)}`, WAIT_MS);
                const workers = await h.ev(READ_ROWS);
                await h.shot(`cdp-shots/${NAME}-3-workers.png`);
                rec(
                    "3. a worker an agent started sits under it one level in (28px, one guide) and that worker's own worker two levels in (45px, two guides), whatever order the roster lists them in",
                    nested &&
                        shape(workers) === wantWorkers &&
                        at(workers, IDS.starter)?.guides === 0 &&
                        at(workers, IDS.worker)?.pad === 28 &&
                        at(workers, IDS.worker)?.guides === 1 &&
                        at(workers, IDS.workerOfWorker)?.pad === 45 &&
                        at(workers, IDS.workerOfWorker)?.guides === 2,
                    { nested, rows: workers }
                );

                await seedRuns(h, [brainstormRun(ctx.now)]);
                await setBrainstorm(h, true);
                await AC.setRoster(h, brainstormRoster(ctx.now));
                const wantBs = `${IDS.brainstormer}@0 ${IDS.bsLead}@1`;
                const bsUp = await polishWaitFor(h, `${READ_ROWS}.map((r) => r.id + "@" + r.depth).join(" ") === ${JSON.stringify(wantBs)}`, WAIT_MS);
                const bsRows = await h.ev(READ_ROWS);
                const lineShown = await h.ev(BS_LINE_ON);
                await h.shot(`cdp-shots/${NAME}-4-brainstorm.png`);
                await AC.setRoster(h, brainstormRoster(ctx.now, [IDS.brainstormer]));
                const wantTop = `${IDS.bsLead}@0`;
                const bsTop = await polishWaitFor(h, `${READ_ROWS}.map((r) => r.id + "@" + r.depth).join(" ") === ${JSON.stringify(wantTop)}`, WAIT_MS);
                const topRows = await h.ev(READ_ROWS);
                rec(
                    "4. the run a brainstorm's Approve started sits under the brainstorming agent one level in (28px, one guide) and that row draws no brainstorm line; with the agent's tab gone the run's lead is a top-level row on no guide",
                    bsUp &&
                        shape(bsRows) === wantBs &&
                        at(bsRows, IDS.bsLead)?.pad === 28 &&
                        at(bsRows, IDS.bsLead)?.guides === 1 &&
                        lineShown === false &&
                        bsTop &&
                        at(topRows, IDS.bsLead)?.guides === 0,
                    { bsUp, rows: bsRows, lineShown, bsTop, top: topRows }
                );
                return steps;
            },

            async teardown(h) {
                // the seeded runs stay in the page's cache under ids nothing else names; the brainstorm and the roster go back
                await setBrainstorm(h, false).catch(() => null);
                await AC.restoreRoster(h);
                await h.goto("cockpit");
            },
        },
    ];
}
