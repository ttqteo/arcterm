// conductor-tree: a conductor's row in the Agent tree holds the runs it started, and shows its progress
// (docs/superpowers/specs/2026-12-16-kael-sync-conductor-tree-row-design.md, "DOM contract" and "The scenario
// `conductor-tree`"; frontend/app/view/agents/agenttreemodel.ts buildAgentTree, conductorrowmodel.ts, agenttree.tsx
// ParentRow). kit is scenarios.mjs's JARVIS_KIT (waveService, polishWaitFor, briefReload, briefViewport).
//
// Two initiatives of its own, made through effortcreate and deleted in teardown, each given a conductor record by the dev
// app's fixture door (effortconductorseed): A is handed off and driving, with two chunks done and one active; B is at its
// check-in with a plan that grew past its baseline. No agent is launched (AGENTS.md: a real agent costs tokens): the roster
// goes in the page's dev mock roster (agent-page-fixtures.mjs), and the runs and dags the rows read go into the page's
// object cache only, as scenarios-run-nesting.mjs does. A's conductor has three runs (`conductoreffort` = A's bare oid):
//   run 1  a lead and a worker, tasks still to start (its `queued` fold); the lead is a REAL tab with nothing running in
//          it, since a link to a run selects only a tab with a terminal (runlineage.ts runTreeAgent);
//   run 2  a lead and a worker on done tasks, the run complete (its `done` fold); first in the roster, so the tree has to
//          move it under the unfinished runs;
//   run 3  no lead, two workers, one of them asking.
// A person's run on the same initiative has no `conductoreffort`: it stays a top-level row. Every fixture row sits in one
// folder, in the roster's order (the list is By project, as verify.mjs pins it), so A's item is first and B's conductor and
// the person's run come below it. The conductors' tabs are no real tabs: the records only name them, and a pause needs none.
//   1. nested: A's conductor row at depth 0 with the compass (mark `working`, pulsing), the runs chip reading `3 runs` and
//      the count `D/T chunks` (D and T read off the server's summary) whose title names the next chunk, on a line of its own
//      and drawn whole (a width, its text not clipped: the tree is a fixed 280px, and beside the chips and the columns the
//      count was cut); run 1's lead and run 3's row at depth 1 with their workers and the queued fold at depth 2, run 2's
//      lead at depth 1 after them with its done fold at depth 2; the person's run at depth 0 below A's item
//  1b. run ×: hovered, run 3's leadless row and run 2's lead row each show button[data-run-close="<runId>"] (opacity 0
//      until then), the row menu's Close run
//   2. folded: the runs chip folds the runs away (label Show runs, `1 asking` for the asking worker, the count still reading
//      `D/T chunks`, drawn whole beside it) and unfolds them again; the person's run, a top-level row below, is sampled on
//      every animation frame of both and its `top` passes between the two ends, one copy of it on every frame
//      (surfaces-spring/springprobe.mjs)
//   3. linked: with the runs folded again, openRunFromAgent (what Chat's run card calls) on run 1 opens the fold: the lead's
//      row is drawn at depth 1 and is the focused agent
//   4. check-in: B's conductor reads `check-in`, wears the asking wash, has no runs chip, and its count reads `plan grew from
//      <baseline> to <chunktotal> chunks`, drawn whole; A's conductor shows no word
//   5. opened: a click on A's count opens the initiative in Jarvis (its sheet under its title) and leaves step 3's lead the
//      focused agent: the click did not select the row
//   6. paused: Pause on that sheet's band, then the Agent surface again: A's mark is `muted` and does not pulse, the count
//      still reads `D/T chunks`, drawn whole, no word. The scenario never loads the summaries itself: the act reloads the row
//      (Task 7)
//   7. finished: A's record seeded as finished on main and the summaries loaded: mark `success`, the count reads
//      `D/T chunks done` with its check, drawn whole
//   8. kickoff: B's conductor given a kickoff brainstorm in the page's store. While it is open the row draws the
//      brainstorm's line and no count; handed off, the file still attached, the brainstorm's line is gone and the count
//      reads `plan grew from <baseline> to <chunktotal> chunks` again, drawn whole
//   9. gone: with A's conductor out of the roster, its runs are top-level rows at depth 0
//
// DOM contract: the tree is [data-agent-tree]; an agent's row [data-agent-row="<tab>"] and a run with no lead
// [data-agent-run-row="<runId>"], each with [data-tree-depth]; a fold [data-tree-fold="done|queued"]. A conductor's row also
// carries [data-conductor-row]; inside it svg[data-conductor-mark="<tone>"], the runs chip (button, aria-label Hide runs or
// Show runs), [data-conductor-asking], button[data-conductor-line] (svg[data-conductor-done] inside it when done, its text
// in the one span; the button is alone on its line, under the one that holds the chips and the columns), [data-conductor-word]
// and, while a brainstorm's line stands for the count, [data-brainstorm-tree-line].

import * as AC from "./agent-page-fixtures.mjs";
import { between, readSampler, singleCopy, startSampler } from "./surfaces-spring/springprobe.mjs";

const NAME = "conductor-tree";
const PROJECT = "verify-conductor-tree";
const PREFIX = "verify-conductor-tree";
// the topic of the kickoff step 8 gives B's conductor; its file is never written (see attachKickoff)
const KICKOFF_TOPIC = "conductor-tree-kickoff";
const TITLES = { a: `${PREFIX} driving`, b: `${PREFIX} check-in` };
const WAIT_MS = 10_000;
// the sheet and the Brief's rows draw after a Jarvis load of the initiative
const SHEET_WAIT_MS = 15_000;
const VIEWPORT = { width: 1440, height: 1000 };

// A's plan: two chunks done and one active, so the count reads 2/6 and the title names "Wire the fold"
const CHUNKS_A = ["Model the rows", "Draw the rows", "Wire the fold", "Link the runs", "Write the docs", "Ship it"];
const DONE_A = CHUNKS_A.slice(0, 2);
const ACTIVE_A = CHUNKS_A[2];
// B's plan: five counted chunks against a baseline of two
const CHUNKS_B = ["Chunk one", "Chunk two", "Chunk three", "Chunk four", "Chunk five"];
const BASELINE_B = 2;

// the fixture agents' ids; the lead of run 1 is a real tab, so its id is made in arrange (ctx.lead1)
const ID = {
    condA: "fx-ct-cond-a",
    condB: "fx-ct-cond-b",
    person: "fx-ct-person",
    lead2: "fx-ct-lead-2",
    w1: "fx-ct-r1-w1",
    w2: "fx-ct-r2-w1",
    w3a: "fx-ct-r3-w1",
    w3b: "fx-ct-r3-w2",
};
const RUN = { person: "fx-ct-run-person", r1: "fx-ct-run-1", r2: "fx-ct-run-2", r3: "fx-ct-run-3" };
const DAG = { person: "fx-ct-dag-person", r1: "fx-ct-dag-1", r2: "fx-ct-dag-2", r3: "fx-ct-dag-3" };
// each task worker's own run
const CHILD = { w1: "fx-ct-run-1-a1", w2: "fx-ct-run-2-b1", w3a: "fx-ct-run-3-c1", w3b: "fx-ct-run-3-c2" };

const q = (s) => JSON.stringify(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const TREE = "[data-agent-tree]";
const rowSel = (id) => `${TREE} [data-agent-row="${id}"]`;
const condSel = (id) => `${rowSel(id)}[data-conductor-row]`;
const chipSel = (id) => `${condSel(id)} button[aria-label="Hide runs"], ${condSel(id)} button[aria-label="Show runs"]`;
const lineSel = (id) => `${condSel(id)} button[data-conductor-line]`;
const SHEET = '[data-jarvis-brief-sheet="effort"]';
const BAND = `${SHEET} [data-conductor-band]`;
const $ = (sel) => `document.querySelector(${q(sel)})`;

// a real click at the middle-left of the element `expr` evaluates to, in two parts so a step can start its sampler between
// them: locate scrolls the element into view and gives its point (null when none is drawn), press clicks there
async function locate(h, expr) {
    return h.ev(`(() => {
        const el = ${expr};
        if (!el) return null;
        el.scrollIntoView({ block: "center", behavior: "instant" });
        const b = el.getBoundingClientRect();
        return { x: Math.round(b.x + Math.min(40, b.width / 2)), y: Math.round(b.y + b.height / 2) };
    })()`);
}
async function press(h, at) {
    await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: at.x, y: at.y });
    for (const type of ["mousePressed", "mouseReleased"]) {
        await h.cdp("Input.dispatchMouseEvent", { type, x: at.x, y: at.y, button: "left", clickCount: 1 });
    }
}
async function mouse(h, expr) {
    const at = await locate(h, expr);
    if (at == null) return false;
    await press(h, at);
    return true;
}

// a Node-side wait on a predicate that reads the server
async function pollNode(fn, ms = WAIT_MS, every = 250) {
    for (let waited = 0; waited < ms; waited += every) {
        if (await Promise.resolve(fn()).catch(() => false)) return true;
        await sleep(every);
    }
    return false;
}

const seed = (h, oid, conductor) => h.rpc("effortconductorseed", { effortoid: oid, ...(conductor ? { conductor } : {}) });
const serverRecord = async (h, oid) => (await h.rpc("effortget", { effortoid: oid }))?.effort?.conductor ?? null;
// the initiative's summary as the server lists it (what the tree's store loads): done, total, the active chunk
const summaryOf = async (h, oid) => ((await h.rpc("effortlist", {}))?.efforts ?? []).find((e) => e.oref === `effort:${oid}`) ?? null;

const loadSummaries = (h) =>
    AC.agentPage(
        h,
        `const S = await mod("app/view/agents/conductorsummarystore.ts");
        await S.loadConductorSummaries();
        return true;`
    );

// the surface and the focused agent, from the app's one AgentsViewModel
const readLanding = (h) =>
    AC.agentPage(
        h,
        `const m = agentsModel();
        return { surface: globalStore.get(m.surfaceAtom), focus: globalStore.get(m.focusIdAtom) };`
    );

// A kickoff brainstorm for the conductor `id`, in the page's store only. A real file could not stay open: the poller reads an
// attached brainstorm's file every few seconds and sets `handedOff` by itself when the kickoff's initiative was handed off
// (brainstormpoller.ts readHandedOff), as B's is. A state with `removed: true` is not polled (pollAndMerge), so the file put
// in it is the file every view draws, and `handedOff` is only what the step writes. The file is a settled design with its
// kickoff record, the shape scenarios-conductor-kickoff.mjs draws (every part the person's, nothing asked, `done`), so the
// row can draw it. The roster has no `brainstormFile` for the tab, so reconcileBrainstorms leaves the state be.
const kickoffFile = (effort) => ({
    v: 1,
    title: "Initiative kickoff",
    spec: "docs/superpowers/specs/conductor-tree-kickoff-design.md",
    canvas: KICKOFF_TOPIC,
    question: null,
    working: null,
    parts: [{ id: "intent", title: "Intent and why", state: "yours", body: "The conductor's count is back once the kickoff is handed off." }],
    history: [],
    done: true,
    check: null,
    run: null,
    kickoff: {
        effort,
        done: "The conductor's row reads its count for the whole initiative.",
        notdoing: "No second row for the kickoff.",
        failedif: "The row still reads in progress after the hand-off.",
        landing: "main",
    },
});
const attachKickoff = (h, id, effort) =>
    AC.agentPage(
        h,
        `const S = await mod("app/view/agents/brainstormstore.ts");
        S.detachBrainstorm(${q(id)});
        S.attachBrainstorm(${q(id)}, { topic: ${q(KICKOFF_TOPIC)}, cwd: ${q(`${AC.FIXTURE_DIR}\\${PROJECT}`)} }, Date.now());
        S.updateBrainstorm(${q(id)}, (s) => ({ ...s, file: ${JSON.stringify(kickoffFile(effort))}, removed: true }));
        return true;`
    );
// what Hand off writes into the state (setKickoffHandedOff), the file staying attached: nothing clears it afterwards
const handOffKickoff = (h, id) =>
    AC.agentPage(
        h,
        `const S = await mod("app/view/agents/brainstormstore.ts");
        S.updateBrainstorm(${q(id)}, (s) => ({ ...s, handedOff: true }));
        return true;`
    );
const detachKickoff = (h, id) =>
    AC.agentPage(
        h,
        `const S = await mod("app/view/agents/brainstormstore.ts");
        S.detachBrainstorm(${q(id)});
        return true;`
    );

const seedObjects = (h, objs) =>
    AC.agentPage(
        h,
        `for (const obj of ${JSON.stringify(objs)}) {
            const oref = WOS.makeORef(obj.otype, obj.oid);
            await WOS.loadAndPinWaveObject(oref).catch(() => null);
            WOS.setObjectValue(obj);
        }
        return true;`
    );

// the fixture's runs and dags, in the shape lineageOf (runlineage.ts) reads them: a lead run holds its dag by dagoref, the
// dag names each task's worker run, and a worker's run holds the same dagoref
function objects(ctx) {
    const now = ctx.now;
    const cwd = `${AC.FIXTURE_DIR}\\${PROJECT}`;
    const lead = (key, goal, status, phase, tab, extra = {}) => ({
        otype: "run",
        oid: RUN[key],
        id: RUN[key],
        version: 1,
        goal,
        mode: "orchestrator",
        status,
        phases: tab == null ? [] : [{ kind: "lead", state: phase, workerorefs: [`tab:${tab}`] }],
        projectpath: cwd,
        dagoref: DAG[key],
        createdts: now - 600_000,
        ...extra,
    });
    const dag = (key, title, status, tasks) => ({
        otype: "dag",
        oid: DAG[key],
        id: DAG[key],
        version: 1,
        runid: RUN[key],
        channelid: "",
        title,
        parallelism: 2,
        tasks,
        status,
        failures: 0,
        createdts: now - 600_000,
        updatedts: now,
    });
    const child = (key, runId, status) => ({
        otype: "run",
        oid: runId,
        id: runId,
        version: 1,
        goal: "fixture task run",
        mode: "orchestrator",
        status,
        phases: [],
        projectpath: cwd,
        dagoref: DAG[key],
        createdts: now - 300_000,
    });
    // the stamp that nests a run under its conductor (Run.conductoreffort: A's bare oid)
    const stamped = { conductoreffort: ctx.oids.a };
    return [
        // run 1: a lead (the real tab), a worker at work, two tasks still to start
        lead("r1", "Draw the conductor's rows", "executing", "running", ctx.lead1, stamped),
        dag("r1", "Draw the conductor's rows", "running", [
            { id: "A1", label: "Draw the row", state: "running", runid: CHILD.w1 },
            { id: "A2", label: "Draw the fold", state: "pending" },
            { id: "A3", label: "Draw the count", state: "pending" },
        ]),
        child("r1", CHILD.w1, "executing"),
        // run 2: complete, its two tasks done
        lead("r2", "Model the conductor's rows", "done", "done", ID.lead2, stamped),
        dag("r2", "Model the conductor's rows", "done", [
            { id: "B1", label: "Model the row", state: "done", runid: CHILD.w2 },
            { id: "B2", label: "Model the summary", state: "done" },
        ]),
        child("r2", CHILD.w2, "done"),
        // run 3: no lead tab, two workers at work
        lead("r3", "Wire the conductor's fold", "executing", "running", null, stamped),
        dag("r3", "Wire the conductor's fold", "running", [
            { id: "C1", label: "Wire the chip", state: "running", runid: CHILD.w3a },
            { id: "C2", label: "Wire the link", state: "running", runid: CHILD.w3b },
        ]),
        child("r3", CHILD.w3a, "executing"),
        child("r3", CHILD.w3b, "executing"),
        // the person's run on the same initiative: no stamp
        lead("person", "Tidy the docs", "executing", "running", ID.person),
        dag("person", "Tidy the docs", "running", [{ id: "P1", label: "Tidy the docs", state: "running" }]),
    ];
}

// the roster, in this order: A's conductor, B's conductor, the person's run, then the conductor's runs' agents (run 2 first,
// so the tree must move it behind the unfinished ones). `without` drops ids, step 9's roster has no conductor of A
function roster(ctx, without = []) {
    const now = ctx.now;
    const idle = (ms) => ({ state: "idle", idleSince: now - ms });
    const working = (ms) => ({ state: "working", activeMs: ms });
    return [
        { id: ID.condA, name: "Conductor of A", task: "Drive the initiative", model: "opus", ...working(900_000), effortId: ctx.oids.a, conductor: true },
        { id: ID.condB, name: "Conductor of B", task: "Drive the initiative", model: "opus", ...idle(120_000), effortId: ctx.oids.b, conductor: true },
        { id: ID.person, name: "Run of the person", task: "Tidy the docs", ...working(90_000), effortId: ctx.oids.a, runId: RUN.person },
        { id: ID.lead2, name: "Lead of run 2", task: "Model the conductor's rows", ...idle(300_000), runId: RUN.r2 },
        { id: ID.w2, name: "Worker of run 2", task: "Model the row", ...idle(300_000), runId: CHILD.w2 },
        { id: ctx.lead1, name: "Lead of run 1", task: "Draw the conductor's rows", ...idle(60_000), blockId: ctx.blockId1, runId: RUN.r1 },
        { id: ID.w1, name: "Worker of run 1", task: "Draw the row", ...working(60_000), runId: CHILD.w1 },
        { id: ID.w3a, name: "First worker of run 3", task: "Wire the chip", ...working(45_000), runId: CHILD.w3a },
        {
            id: ID.w3b,
            name: "Second worker of run 3",
            task: "Wire the link",
            state: "asking",
            blockedMs: 45_000,
            ask: { askId: "fx-ct-ask", questions: [{ question: "Open the fold or leave it folded?", options: [{ label: "Open" }, { label: "Folded" }] }] },
            runId: CHILD.w3b,
        },
    ]
        .filter((a) => !without.includes(a.id))
        .map((a) => ({ agent: "claude", model: "sonnet 4.5", project: PROJECT, ...a }));
}

// the conductor records: A is driving (a baseline of six, so six chunks are no check-in), B is at its check-in
const recordA = (extra = {}) => ({
    tab: ID.condA,
    harness: "claude",
    goal: "drive the conductor's tree row",
    landing: "main",
    baseline: CHUNKS_A.length,
    handoffts: Date.now() - 3_600_000,
    planned: CHUNKS_A,
    ...extra,
});
const recordB = () => ({
    tab: ID.condB,
    harness: "claude",
    goal: "plan more than it started with",
    landing: "main",
    baseline: BASELINE_B,
    handoffts: Date.now() - 3_600_000,
    planned: CHUNKS_B.slice(0, BASELINE_B),
    checkin: true,
});

// the tree's rows in document order: an agent's row, a run with no lead, a fold, a task with no agent
const READ_TREE = `(() => {
    const sel = ${q(`${TREE} [data-agent-row], ${TREE} [data-agent-run-row], ${TREE} [data-tree-fold], ${TREE} [data-tree-task]`)};
    return [...document.querySelectorAll(sel)].map((el) => {
        const fold = el.getAttribute("data-tree-fold");
        const depth = el.getAttribute("data-tree-depth");
        return {
            kind: el.hasAttribute("data-agent-run-row") ? "run" : fold != null ? "fold:" + fold : el.hasAttribute("data-agent-row") ? "row" : "task",
            id: el.getAttribute("data-agent-row") ?? el.getAttribute("data-agent-run-row") ?? el.getAttribute("data-tree-task"),
            depth: depth == null ? null : Number(depth),
        };
    });
})()`;

// a conductor's row as drawn, in one pass; null when it is not drawn
const readCond = (h, id) =>
    h.ev(`(() => {
        const row = ${$(condSel(id))};
        if (!row) return null;
        const t = (el) => (el?.innerText ?? "").replace(/\\s+/g, " ").trim();
        const mark = row.querySelector("svg[data-conductor-mark]");
        const chip = row.querySelector('button[aria-label="Hide runs"], button[aria-label="Show runs"]');
        const line = row.querySelector("button[data-conductor-line]");
        const lineText = line?.querySelector("span");
        const asking = row.querySelector("[data-conductor-asking]");
        const word = row.querySelector("[data-conductor-word]");
        return {
            depth: row.hasAttribute("data-tree-depth") ? Number(row.getAttribute("data-tree-depth")) : null,
            tone: mark?.getAttribute("data-conductor-mark") ?? null,
            pulse: mark != null && (mark.getAttribute("class") ?? "").split(/\\s+/).includes("pulse-dot"),
            chip: chip ? { label: chip.getAttribute("aria-label"), expanded: chip.getAttribute("aria-expanded"), title: chip.getAttribute("title") } : null,
            asking: asking ? t(asking) : null,
            // width: the button's own, 0 when the line squeezed it to nothing. clipped: its text span is cut by its edge (the
            // ellipsis), 1px being the rounding of the two figures. own: nothing else on its line, no runs chip and no column
            line: line
                ? {
                      text: t(line),
                      title: line.getAttribute("title"),
                      done: line.querySelector("svg[data-conductor-done]") != null,
                      width: line.clientWidth,
                      clipped: lineText == null || lineText.scrollWidth > lineText.clientWidth + 1,
                      own: line.parentElement != null && line.parentElement.querySelector('button[aria-label$=" runs"], [data-agent-ram]') == null,
                  }
                : null,
            // the brainstorm's line, which stands for the count while a kickoff is open
            brainstorm: row.querySelector("[data-brainstorm-tree-line]") != null,
            word: word ? t(word) : null,
            tint: row.classList.contains("asking-tint"),
        };
    })()`);

// ---- the pure checks over the rows READ_TREE reads ----------------------------------------------------------------------

const shape = (rows) => (rows ?? []).map((r) => `${r.kind === "row" ? "" : r.kind + ":"}${r.id ?? ""}@${r.depth}`).join(" ");
const indexOf = (rows, kind, id) => rows.findIndex((r) => r.kind === kind && (id == null || r.id === id));
// the rows under rows[i]: the ones after it that sit deeper than it
function below(rows, i) {
    const out = [];
    for (let j = i + 1; j < rows.length && rows[j].depth != null && rows[j].depth > rows[i].depth; j++) out.push(rows[j]);
    return out;
}

// step 1: A's conductor holds run 1 and run 3 (unfinished) and then run 2 (complete), one level in, each with its workers and
// folds one level further; the person's run and B's conductor are top-level rows after the whole item
function nestedProblems(rows, ids) {
    const problems = [];
    const at = (kind, id, name, depth) => {
        const i = indexOf(rows, kind, id);
        if (i < 0) problems.push(`no row for ${name}`);
        else if (rows[i].depth !== depth) problems.push(`${name} is at depth ${rows[i].depth}, want ${depth}`);
        return i;
    };
    const iCond = at("row", ids.condA, "A's conductor", 0);
    const iL1 = at("row", ids.lead1, "run 1's lead", 1);
    const iR3 = at("run", ids.run3, "run 3's row", 1);
    const iL2 = at("row", ids.lead2, "run 2's lead", 1);
    const iCondB = at("row", ids.condB, "B's conductor", 0);
    const iPerson = at("row", ids.person, "the person's run", 0);
    const has = (i, kind, id, depth, name) => {
        if (i < 0) return;
        const hit = below(rows, i).some((r) => r.kind === kind && (id == null || r.id === id) && r.depth === depth);
        if (!hit) problems.push(`${name} is not at depth ${depth} under its run`);
    };
    has(iL1, "row", ids.w1, 2, "run 1's worker");
    has(iL1, "fold:queued", null, 2, "run 1's queued fold");
    has(iR3, "row", ids.w3a, 2, "run 3's first worker");
    has(iR3, "row", ids.w3b, 2, "run 3's second worker");
    has(iL2, "fold:done", null, 2, "run 2's done fold");
    if (iCond >= 0) {
        const inside = below(rows, iCond).length;
        for (const [name, i] of [["run 1", iL1], ["run 3", iR3], ["run 2", iL2]]) {
            if (i >= 0 && !(i > iCond && i <= iCond + inside)) problems.push(`${name} is not under A's conductor`);
        }
        const lastNested = Math.max(iL1 + below(rows, iL1).length, iR3 + below(rows, iR3).length, iL2 + below(rows, iL2).length);
        if (iCondB >= 0 && iCondB < lastNested) problems.push("B's conductor is drawn inside A's item");
        if (iPerson >= 0 && iPerson < lastNested) problems.push("the person's run is drawn inside A's item");
    }
    if (iL2 >= 0 && ((iL1 >= 0 && iL1 > iL2) || (iR3 >= 0 && iR3 > iL2))) {
        problems.push("the complete run (run 2) is not after the unfinished ones");
    }
    return problems;
}

// step 2: the conductor's row and the top-level rows stay, and nothing nested is drawn
function foldedProblems(rows, ids) {
    const problems = [];
    const nested = [ids.lead1, ids.lead2, ids.run3, ids.w1, ids.w2, ids.w3a, ids.w3b];
    const left = rows.filter((r) => nested.includes(r.id) || r.kind.startsWith("fold:"));
    if (left.length > 0) problems.push(`rows still drawn under the folded conductor: ${shape(left)}`);
    for (const [name, id] of [["A's conductor", ids.condA], ["B's conductor", ids.condB], ["the person's run", ids.person]]) {
        if (indexOf(rows, "row", id) < 0) problems.push(`no row for ${name}`);
    }
    return problems;
}

// the count drawn whole, which steps 1, 2, 4, 6 and 7 and the hand-off of step 8 ask of the row whose count they read: its
// text reads the same when it is cut, so the button has to be wider than 0 (the line squeezed it to nothing beside the
// `1 asking` badge), its text not cut by its edge (`2/6 chu…`), and it has its line to itself
function wholeProblems(line, name) {
    if (line == null) return [`${name}: no count is drawn`];
    const problems = [];
    if (!(line.width > 0)) problems.push(`${name}: the count is ${line.width}px wide`);
    if (line.clipped) problems.push(`${name}: the count's text is cut by its edge (${JSON.stringify(line.text)})`);
    if (!line.own) problems.push(`${name}: the count shares its line with the runs chip or the columns`);
    return problems;
}

// step 9: the conductor's runs, its tab gone, are top-level rows
function goneProblems(rows, ids) {
    const problems = [];
    if (indexOf(rows, "row", ids.condA) >= 0) problems.push("A's conductor is still drawn");
    for (const [kind, id, name] of [["row", ids.lead1, "run 1's lead"], ["row", ids.lead2, "run 2's lead"], ["run", ids.run3, "run 3's row"]]) {
        const i = indexOf(rows, kind, id);
        if (i < 0) problems.push(`no row for ${name}`);
        else if (rows[i].depth !== 0) problems.push(`${name} is at depth ${rows[i].depth}, want 0`);
    }
    return problems;
}

// ---- the scenario ------------------------------------------------------------------------------------------------------

const motion = (samples) => ({
    between: between(samples, "top"),
    singleCopy: singleCopy(samples),
    firstTop: samples[0]?.rect?.top ?? null,
    lastTop: samples[samples.length - 1]?.rect?.top ?? null,
    frames: samples.length,
});

// what a fold's or an unfold's samples must show of the person's row: a `top` strictly between its two ends on some frame
// (it moved there, it did not jump) and never two copies in one frame. A failure names the first and last `top` and the
// number of frames.
function motionProblems(label, m) {
    const where = `top ${m.firstTop} to ${m.lastTop} over ${m.frames} frames`;
    const problems = [];
    if (!m.between) problems.push(`${label}: the person's row did not pass between its two places (${where})`);
    if (!m.singleCopy) problems.push(`${label}: the person's row was drawn twice in one frame (${where})`);
    return problems;
}

const conductorTree = (kit) => {
    const { polishWaitFor } = kit;
    const { makeTab, closeTabs } = AC.tabFixtures({ waveService: kit.waveService });
    const shot = (h, name) => h.shot(`cdp-shots/${NAME}-${name}.png`);
    const wait = (h, expr, ms = WAIT_MS) => polishWaitFor(h, expr, ms);
    const readTree = async (h) => (await h.ev(READ_TREE)) ?? [];

    // the fixture's ids as the pure checks take them
    const idsOf = (ctx) => ({ ...ID, lead1: ctx.lead1, run3: RUN.r3 });

    // the conductor's runs chip pressed once; the row is the chip's own, so a fold state needs the label it wears
    const chipPress = (h, id) => mouse(h, $(chipSel(id)));
    const chipLabel = `(${$(chipSel(ID.condA))})?.getAttribute("aria-label")`;
    // the nested rows are drawn: run 2's lead at depth 1 and A's count both stand
    const NESTED_UP = `!!${$(`${rowSel(ID.lead2)}[data-tree-depth="1"]`)} && !!${$(lineSel(ID.condA))}`;
    // none of the conductor's runs is drawn
    const NESTED_GONE = (ctx) =>
        `[${[ID.lead2, ctx.lead1].map((id) => $(rowSel(id))).join(", ")}, ${$(`${TREE} [data-agent-run-row="${RUN.r3}"]`)}].every((el) => el == null)`;

    return {
        name: NAME,
        surface: "agent",

        async arrange(h) {
            const ctx = { now: Date.now(), oids: {} };
            try {
                await h.goto("agent");
                await h.cdp("Emulation.setDeviceMetricsOverride", { ...VIEWPORT, deviceScaleFactor: 1, mobile: false });
                // a run that stopped half way left these behind
                const left = (await h.rpc("effortlist", {}))?.efforts ?? [];
                for (const e of left.filter((x) => String(x.title).startsWith(PREFIX))) {
                    const oid = e.oref.replace(/^effort:/, "");
                    await seed(h, oid).catch(() => {});
                    await h.rpc("effortdelete", { effortoid: oid }).catch(() => {});
                }
                const make = async (key, labels) => {
                    const made = await h.rpc("effortcreate", { title: TITLES[key], project: PROJECT, chunks: labels.map((label) => ({ label })) });
                    ctx.oids[key] = made.effortoid;
                };
                await make("a", CHUNKS_A);
                await make("b", CHUNKS_B);
                // A's progress: two chunks done, one active, three still to come
                await h.rpc("effortmutate", {
                    effortoid: ctx.oids.a,
                    ops: [
                        ...DONE_A.map((chunk) => ({ op: "setChunkStatus", chunk, status: "done" })),
                        { op: "setChunkStatus", chunk: ACTIVE_A, status: "active" },
                    ],
                    author: "you",
                });
                // the records go in last: a conductor's record makes the server owe it lines for what the person edits
                await seed(h, ctx.oids.a, recordA());
                await seed(h, ctx.oids.b, recordB());
                // run 1's lead is a real tab, with nothing running in it, so a link to the run has a terminal to select
                const tab = await makeTab(h, ctx, { label: PROJECT });
                ctx.lead1 = tab.tabId;
                ctx.blockId1 = tab.blockId;
                // a fold left from an earlier run of the scenario in this page would hide the rows
                await AC.agentPage(
                    h,
                    `const S = await mod("app/view/agents/runlineagestore.ts");
                    globalStore.set(S.treeFoldsAtom, (f) => ({ ...f, collapsed: new Set() }));
                    return true;`
                );
                await seedObjects(h, objects(ctx));
                await AC.setRoster(h, roster(ctx));
            } catch (e) {
                ctx.arrangeError = String(e?.message ?? e);
            }
            return ctx;
        },

        async assert(h, ctx) {
            if (ctx.arrangeError != null) {
                return [{ step: "0. two initiatives with conductor records, a tab, the runs and the roster were made", ok: false, detail: ctx.arrangeError }];
            }
            const steps = [];
            const step = async (name, run) => {
                try {
                    const r = await run();
                    steps.push({ step: name, ok: r.ok === true, detail: r.detail });
                } catch (e) {
                    steps.push({ step: name, ok: false, detail: `the step threw: ${String(e?.message ?? e)}` });
                }
            };
            const ids = idsOf(ctx);
            // the count the tree must read for A, off the server's summary
            const summary = await summaryOf(h, ctx.oids.a).catch(() => null);
            const wantCount = summary == null ? null : `${summary.done}/${summary.total} chunks`;

            await step("1. the conductor's runs sit under its row, one level in, with the runs chip, the count and its folds at depth 2", async () => {
                await loadSummaries(h);
                const up = await wait(h, `${NESTED_UP} && /chunks/.test(${$(lineSel(ID.condA))}?.innerText ?? "")`);
                const rows = await readTree(h);
                const cond = await readCond(h, ID.condA);
                await shot(h, "1-nested");
                const problems = nestedProblems(rows, ids);
                if (!up) problems.unshift("the nested rows and the count were not drawn in time");
                if (summary == null || !(summary.done > 0 && summary.done < summary.total) || !summary.activechunk) {
                    problems.push(`the fixture initiative's summary is ${JSON.stringify(summary)}, want some chunks done and one next`);
                }
                if (cond == null) problems.push("A's conductor row is not drawn");
                else {
                    if (cond.tone !== "working" || cond.pulse !== true) problems.push(`the mark is ${cond.tone}${cond.pulse ? " pulsing" : ""}, want working pulsing`);
                    if (cond.chip?.label !== "Hide runs" || cond.chip?.expanded !== "true" || cond.chip?.title !== "3 runs") {
                        problems.push(`the runs chip is ${JSON.stringify(cond.chip)}, want Hide runs, expanded, titled "3 runs"`);
                    }
                    if (cond.line?.text !== wantCount) problems.push(`the count reads ${JSON.stringify(cond.line?.text)}, want ${JSON.stringify(wantCount)}`);
                    const wantTitle = `Next: ${summary?.activechunk}\n\nOpen the initiative`;
                    if (cond.line?.title !== wantTitle) problems.push(`the count's title is ${JSON.stringify(cond.line?.title)}, want ${JSON.stringify(wantTitle)}`);
                    problems.push(...wholeProblems(cond.line, "A's count"));
                }
                return { ok: problems.length === 0, detail: problems.join("; ") || `${shape(rows)}; row ${JSON.stringify(cond)}` };
            });

            await step("1b. hovered, a leadless run's row and a run's lead row each show a × that closes the run", async () => {
                const problems = [];
                const shown = (row, runId) =>
                    `(() => { const b = ${$(`${row} button[data-run-close="${runId}"]`)}; return b != null && getComputedStyle(b).opacity === "1" && b.getAttribute("aria-label")?.startsWith("Close "); })()`;
                const cases = [
                    { label: "run 3's leadless row", row: `${TREE} [data-agent-run-row="${RUN.r3}"]`, runId: RUN.r3 },
                    { label: "run 2's lead row", row: rowSel(ID.lead2), runId: RUN.r2 },
                ];
                for (const c of cases) {
                    const hidden = await h.ev(`(() => { const b = ${$(`${c.row} button[data-run-close="${c.runId}"]`)}; return b == null ? "none" : getComputedStyle(b).opacity; })()`);
                    if (hidden !== "0") problems.push(`${c.label}: before the hover its × is ${hidden}, want drawn at opacity 0`);
                    const at = await locate(h, $(c.row));
                    if (at == null) {
                        problems.push(`${c.label} is not drawn`);
                        continue;
                    }
                    await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: at.x, y: at.y });
                    if (!(await wait(h, shown(c.row, c.runId), 3_000))) problems.push(`${c.label}: hovered, its × did not show`);
                    else if (c.runId === RUN.r3) await shot(h, "1b-run-close");
                }
                await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1400, y: 980 });
                return { ok: problems.length === 0, detail: problems.join("; ") || "both rows show their run's × on hover" };
            });

            await step("2. the runs chip folds the runs away and back, the person's run below moving between its two places both ways", async () => {
                const person = `${rowSel(ID.person)}`;
                const problems = [];
                const detail = {};
                // each way: reveal the chip, start the sampler, press, read the window (900 ms) whole before anything else
                const sample = async () => {
                    const at = await locate(h, $(chipSel(ID.condA)));
                    if (at == null) return null;
                    await h.ev(startSampler(person));
                    await press(h, at);
                    return motion(await h.ev(readSampler()));
                };
                const folding = await sample();
                if (folding == null) return { ok: false, detail: "no runs chip to press" };
                const folded = await wait(h, `${chipLabel} === "Show runs" && ${NESTED_GONE(ctx)}`);
                const rowsFolded = await readTree(h);
                const condFolded = await readCond(h, ID.condA);
                await shot(h, "2-folded");
                detail.fold = folding;
                if (!folded) problems.push("the runs did not leave the tree within the wait");
                problems.push(...foldedProblems(rowsFolded, ids));
                if (condFolded?.chip?.expanded !== "false") problems.push(`the chip's aria-expanded is ${condFolded?.chip?.expanded}, want false`);
                if (condFolded?.asking !== "1 asking") problems.push(`the folded row shows ${JSON.stringify(condFolded?.asking)}, want "1 asking"`);
                // beside the asking badge the count was squeezed to nothing, and its click with it
                if (condFolded?.line?.text !== wantCount) problems.push(`the folded row's count reads ${JSON.stringify(condFolded?.line?.text)}, want ${JSON.stringify(wantCount)}`);
                problems.push(...wholeProblems(condFolded?.line, "the folded row's count"));
                problems.push(...motionProblems("folding", folding));
                const unfolding = await sample();
                if (unfolding == null) return { ok: false, detail: `no runs chip to press to unfold; ${problems.join("; ")}` };
                const unfolded = await wait(h, `${chipLabel} === "Hide runs" && ${NESTED_UP}`);
                const rowsUnfolded = await readTree(h);
                const condUnfolded = await readCond(h, ID.condA);
                await shot(h, "2-unfolded");
                detail.unfold = unfolding;
                if (!unfolded) problems.push("the runs did not come back within the wait");
                problems.push(...nestedProblems(rowsUnfolded, ids));
                if (condUnfolded?.asking != null) problems.push(`the open row still shows ${JSON.stringify(condUnfolded.asking)}, want no asking badge`);
                problems.push(...motionProblems("unfolding", unfolding));
                return { ok: problems.length === 0, detail: problems.join("; ") || JSON.stringify(detail) };
            });

            await step("3. a link to a run (Chat's run card) opens the conductor's fold and selects the run's lead", async () => {
                const problems = [];
                // fold again, so the link has a fold to open
                if (!(await chipPress(h, ID.condA))) return { ok: false, detail: "no runs chip to press" };
                const folded = await wait(h, `${chipLabel} === "Show runs" && ${NESTED_GONE(ctx)}`);
                if (!folded) return { ok: false, detail: "the runs did not fold before the link" };
                await AC.agentPage(
                    h,
                    `const R = await mod("app/view/agents/runopen.ts");
                    await R.openRunFromAgent(agentsModel(), ${q(RUN.r1)});
                    return true;`
                );
                const drawn = await wait(h, `!!${$(`${rowSel(ctx.lead1)}[data-tree-depth="1"]`)} && ${chipLabel} === "Hide runs"`);
                const landing = await readLanding(h);
                const rows = await readTree(h);
                await shot(h, "3-linked");
                if (!drawn) problems.push(`the lead's row was not drawn at depth 1 with the fold open (${shape(rows)})`);
                if (landing.focus !== ctx.lead1) problems.push(`the focused agent is "${landing.focus}", want the run's lead ${ctx.lead1}`);
                if (landing.surface !== "agent") problems.push(`the surface is "${landing.surface}", want agent`);
                return { ok: problems.length === 0, detail: problems.join("; ") || `landed on ${landing.surface} / ${landing.focus}` };
            });

            await step("4. at the check-in the conductor's row says check-in, wears the asking wash and counts the plan's growth", async () => {
                const wantLine = `plan grew from ${BASELINE_B} to ${CHUNKS_B.length} chunks`;
                await wait(h, `(${$(lineSel(ID.condB))}?.innerText ?? "").includes("plan grew")`);
                const b = await readCond(h, ID.condB);
                const a = await readCond(h, ID.condA);
                await shot(h, "4-checkin");
                const problems = [];
                if (b == null) return { ok: false, detail: "B's conductor row is not drawn" };
                if (b.word !== "check-in") problems.push(`the word reads ${JSON.stringify(b.word)}, want check-in`);
                if (!b.tint) problems.push("the row wears no asking wash (asking-tint)");
                if (b.line?.text !== wantLine) problems.push(`the count reads ${JSON.stringify(b.line?.text)}, want ${JSON.stringify(wantLine)}`);
                problems.push(...wholeProblems(b.line, "B's count"));
                if (b.tone !== "warning" || b.pulse) problems.push(`the mark is ${b.tone}${b.pulse ? " pulsing" : ""}, want warning, still`);
                if (b.chip != null) problems.push(`the row has a runs chip ${JSON.stringify(b.chip)}, want none: it has no runs`);
                if (a?.word != null) problems.push(`A's conductor shows the word ${JSON.stringify(a.word)}, want none`);
                return { ok: problems.length === 0, detail: problems.join("; ") || `B ${JSON.stringify(b)}; A word ${JSON.stringify(a?.word)}` };
            });

            await step("5. a click on the count opens the initiative in Jarvis and leaves the focused agent where it was", async () => {
                if (!(await mouse(h, $(lineSel(ID.condA))))) return { ok: false, detail: "no count to press" };
                const sheet = `(() => {
                    const sheets = document.querySelectorAll(${q(SHEET)});
                    const s = sheets.length === 1 ? sheets[0] : null;
                    return (s?.querySelector("[data-jarvis-initiative-sheet-title]")?.textContent ?? "").trim() === ${q(TITLES.a)} && s?.querySelector("[data-conductor-band]") != null;
                })()`;
                const opened = await wait(h, sheet, SHEET_WAIT_MS);
                const landing = await readLanding(h);
                await shot(h, "5-opened");
                const problems = [];
                if (!opened) problems.push(`the sheet of "${TITLES.a}" with its band did not draw`);
                if (landing.surface !== "jarvis") problems.push(`the surface is "${landing.surface}", want jarvis`);
                if (landing.focus !== ctx.lead1) problems.push(`the focused agent is "${landing.focus}", want step 3's lead ${ctx.lead1}: the click selected a row`);
                return { ok: problems.length === 0, detail: problems.join("; ") || `landed on ${landing.surface}, focus ${landing.focus}` };
            });

            await step("6. Pause on the band mutes the conductor's row on its own: no summaries are loaded by the scenario", async () => {
                // no loadSummaries here: the act reloads the row (the band's readAgain)
                if (!(await mouse(h, $(`${BAND} [data-conductor-control="pause"]`)))) return { ok: false, detail: "no Pause to press on the open sheet's band" };
                const paused = await pollNode(async () => ((await serverRecord(h, ctx.oids.a))?.pausedts ?? 0) > 0, 8_000);
                await h.goto("agent");
                const muted = await wait(h, `${$(`${condSel(ID.condA)} svg[data-conductor-mark="muted"]`)} != null`);
                const a = await readCond(h, ID.condA);
                await shot(h, "6-paused");
                const problems = [];
                if (!paused) problems.push("pausedts was not set on the server within 8 s");
                if (!muted) problems.push(`the mark did not turn muted (the row reads ${JSON.stringify(a)})`);
                if (a?.pulse) problems.push("the muted mark still pulses");
                if (a?.line?.text !== wantCount) problems.push(`the count reads ${JSON.stringify(a?.line?.text)}, want ${JSON.stringify(wantCount)}`);
                problems.push(...wholeProblems(a?.line, "A's count"));
                if (a?.word != null) problems.push(`the row shows the word ${JSON.stringify(a.word)}, want none`);
                return { ok: problems.length === 0, detail: problems.join("; ") || `row ${JSON.stringify(a)}` };
            });

            await step("7. a finished conductor's mark is success and its count reads D/T chunks done with a check", async () => {
                // finished on the main landing, no pause: the record the conductor leaves when it has nothing to merge
                await seed(h, ctx.oids.a, recordA({ finished: true, report: "Everything the initiative planned has shipped." }));
                await loadSummaries(h);
                const done = await wait(h, `${$(`${condSel(ID.condA)} svg[data-conductor-mark="success"]`)} != null && ${$(`${lineSel(ID.condA)} svg[data-conductor-done]`)} != null`);
                const a = await readCond(h, ID.condA);
                await shot(h, "7-finished");
                const problems = [];
                if (!done) problems.push(`the row did not turn finished (it reads ${JSON.stringify(a)})`);
                if (a?.pulse) problems.push("the success mark pulses");
                if (a?.line?.text !== `${wantCount} done`) problems.push(`the count reads ${JSON.stringify(a?.line?.text)}, want ${JSON.stringify(`${wantCount} done`)}`);
                if (a?.line?.done !== true) problems.push("the count has no finished check");
                problems.push(...wholeProblems(a?.line, "A's finished count"));
                if (a?.word != null) problems.push(`the row shows the word ${JSON.stringify(a.word)}, want none`);
                return { ok: problems.length === 0, detail: problems.join("; ") || `row ${JSON.stringify(a)}` };
            });

            await step("8. a kickoff open on the conductor draws the brainstorm's line and no count, and once it is handed off the count is back, drawn whole", async () => {
                const problems = [];
                const wantLine = `plan grew from ${BASELINE_B} to ${CHUNKS_B.length} chunks`;
                const brainstormLine = $(`${condSel(ID.condB)} [data-brainstorm-tree-line]`);
                let detail;
                try {
                    await attachKickoff(h, ID.condB, ctx.oids.b);
                    // open: the brainstorm's line stands for the count
                    const open = await wait(h, `${brainstormLine} != null && ${$(lineSel(ID.condB))} == null`);
                    const whileOpen = await readCond(h, ID.condB);
                    await shot(h, "8-kickoff");
                    if (!open) problems.push(`the open kickoff did not give the row its brainstorm's line and no count (the row reads ${JSON.stringify(whileOpen)})`);
                    if (whileOpen?.brainstorm !== true) problems.push("the open kickoff has no [data-brainstorm-tree-line] on the row");
                    if (whileOpen?.line != null) problems.push(`the row draws a count ${JSON.stringify(whileOpen.line.text)} beside the open kickoff's line`);
                    // handed off, the file still attached: nothing clears it, and the row must read its count again
                    await handOffKickoff(h, ID.condB);
                    const back = await wait(h, `${brainstormLine} == null && (${$(lineSel(ID.condB))}?.innerText ?? "").includes("plan grew")`);
                    // the count's line opens on the tree's reveal (140 ms): the shot is of the settled row
                    await sleep(400);
                    const handed = await readCond(h, ID.condB);
                    await shot(h, "8-handed-off");
                    if (!back) problems.push(`the count did not come back once the kickoff was handed off (the row reads ${JSON.stringify(handed)})`);
                    if (handed?.brainstorm !== false) problems.push("the handed-off kickoff still draws its brainstorm's line (it reads in progress for the whole initiative)");
                    if (handed?.line?.text !== wantLine) problems.push(`the count reads ${JSON.stringify(handed?.line?.text)}, want ${JSON.stringify(wantLine)}`);
                    problems.push(...wholeProblems(handed?.line, "B's count after the hand-off"));
                    detail = `open ${JSON.stringify(whileOpen)}; handed off ${JSON.stringify(handed)}`;
                } finally {
                    // the state is the page's: the row reads its own file again, and no later step sees the kickoff
                    await detachKickoff(h, ID.condB).catch(() => {});
                }
                return { ok: problems.length === 0, detail: problems.join("; ") || detail };
            });

            await step("9. with the conductor's tab gone, its runs are top-level rows", async () => {
                await AC.setRoster(h, roster(ctx, [ID.condA]));
                const gone = await wait(h, `!${$(rowSel(ID.condA))} && ${$(`${rowSel(ctx.lead1)}[data-tree-depth="0"]`)} != null && ${$(`${rowSel(ID.lead2)}[data-tree-depth="0"]`)} != null && ${$(`${TREE} [data-agent-run-row="${RUN.r3}"][data-tree-depth="0"]`)} != null`);
                const rows = await readTree(h);
                await shot(h, "9-gone");
                const problems = goneProblems(rows, ids);
                if (!gone && problems.length === 0) problems.push("the rows were not settled within the wait");
                return { ok: problems.length === 0, detail: problems.join("; ") || shape(rows) };
            });

            return steps;
        },

        async teardown(h, ctx) {
            const step = async (what, fn) => {
                try {
                    await fn();
                } catch (e) {
                    console.error(`conductor-tree teardown: ${what} failed: ${e?.message ?? e}`);
                }
            };
            // step 8 detaches it itself; a step that threw before that leaves it in the page's store
            await step("detach the kickoff brainstorm", () => detachKickoff(h, ID.condB));
            await step("put the roster back", () => AC.restoreRoster(h));
            for (const oid of Object.values(ctx.oids ?? {})) {
                await step("clear a seeded record", () => seed(h, oid));
            }
            await step("close the tab", () => closeTabs(h, ctx));
            for (const oid of Object.values(ctx.oids ?? {})) {
                await step("delete an initiative", () => h.rpc("effortdelete", { effortoid: oid }));
            }
            await step("clear the viewport", () => h.cdp("Emulation.clearDeviceMetricsOverride", {}));
            // the seeded runs and dags stay in the page's cache under ids nothing else names; a reload drops them and the folds
            await step("reload onto the live app", () => kit.briefReload(h));
        },
    };
};

export default function (kit) {
    return [conductorTree(kit)];
}
