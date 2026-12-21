// sidecar-full and sidecar-small: the Sidecar window's dashboard in its two forms (docs/superpowers/specs/
// 2026-12-17-sidecar-simple-design.md, plan 2026-12-17-sidecar-simple.md Task 4; the boards Full.dc.html and Small.dc.html under
// .superpowers/design/sidecar-simple/project/). Both drive the real Tauri host (host: true scenarios): Ctrl+P → Open Sidecar
// opens the second window, whose page this attaches to by url (attach.mjs attachByUrl) next to the main page, and the roster
// is a generated fixture (public/cockpit-fixtures/active.json, loaded with window.__reloadDevMockRoster). The bridge in the
// main window turns it into the snapshot the page draws.
//
// sidecar-full is the full window, the page pinned to 1280x800 (the board's size, where the root font size is 16 px, so the
// board's pixels are exact): the window calls, the waiting state before the first snapshot, F11, then the named states
// (F-calm, F-ask, F-many, F-long, F-slow, F-keys, F-run, F-worker, F-elsewhere, F-failed, F-strain, F-critical, F-overflow,
// F-resources, F-resources-ask, F-usage, F-column, F-sizes, F-light). sidecar-small is the small form: at 900 px wide, the real S button (the
// window shrinks to 340x640 and pins), the states the small form has (S-calm, S-ask, S-slow, S-keys, S-run, S-failed,
// S-critical, S-overflow, S-resources, S-resources-ask, S-usage), the pin and S again. A step's text starts with its id; each has its
// own shot, named after it.
//
// The roster is built per state (rosterOf): the calm one keeps two working agents and one that just finished; the others add
// an asking agent, a second ask with a multi-select question, a finished agent whose last message asks something (the
// question row), a run's lead (idle 40 min) with two workers, or 16 working agents; the two parked agents (idle 40 min,
// asleep) are in every roster and never have a line. What waits beyond the agents comes through the bridge's DEV seams on
// the main page (frontend/app/cockpit/sidecarbridge.tsx): window.__sidecarAttention (the Jarvis rows: a plan gate, a failed
// task, a slow chunk), window.__sidecarLineage (a Lineage: the run, its lead and its workers, so they go through the real
// rules), window.__sidecarMachine / __sidecarHeavy / __sidecarFeed / __sidecarRefresh (the strain), __sidecarHold and
// __sidecarActs (the hold, and every act the page sent). Real keys go to the Sidecar page with Input.dispatchKeyEvent. The
// scenario changes only the roster file, the seams and the two windows; teardown puts them back, closes Sidecar with its own
// close button (so it does not reopen at the next launch) and reloads the main page onto the live roster. The small form is
// reached with the real S button, which calls the host's `sidecar_form` command, so teardown leaves the small form and unpins
// if a step failed.
//
// A scenario's ask ids carry its own tag and epoch (askIdOf): the main window keeps an answered ask's id in its sent set for
// as long as it runs, so the small scenario would otherwise open on an ask the full one already answered.

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { attachByUrl, waitFor } from "./attach.mjs";

const FULL = "sidecar-full";
const SMALL = "sidecar-small";
const FIXTURE = new URL("../../public/cockpit-fixtures/active.json", import.meta.url);
const SIDECAR_URL = /\/sidecar\.html(?:[?#]|$)/i;
// Sidecar's page is drawn when its title bar is: it has no nav and no RPC client, which the main page's readiness needs
const SIDECAR_READY = `!!document.querySelector("[data-sidecar-titlebar]")`;
// the size every shape assert of the full form is made at (Full.dc.html's): the page is pinned to it so the layout does not
// depend on the screen the window opened on
const FULL_VIEWPORT = { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false };
const NARROW_VIEWPORT = { width: 900, height: 800, deviceScaleFactor: 1, mobile: false };
// F-sizes: the sizes the names must be readable at, and the smallest computed font size of a name at each (the root font size
// is clamp(14px, min(1.25vw, 2vh), 40px) and a name is 1.4375em of it: 20.1, 31.1 and 41.4 px)
const SIZE_STEPS = [
    { width: 1100, height: 700, minName: 19 },
    { width: 1920, height: 1080, minName: 30 },
    { width: 2560, height: 1440, minName: 40 },
];
// how long the idle cost is read over (the step "F-light")
const IDLE_MS = 10_000;
// a chart's line draws once a series has two points, two polls (2 s apart) after Resources opens; the reads before that are
// "measuring"
const CHART_WAIT_MS = 15_000;
// the keys step: how long the stubbed `answeragent` call takes to fail, so the ask's Sent mark stays up while the page reads it
const ANSWER_FAILS_AFTER_MS = 2500;
// a roster older than this is built again at the next state: a finished agent leaves the list 5 minutes after it finished
const ROSTER_MAX_AGE_MS = 120_000;
const MIN_WINDOW = { w: 340, h: 640 };
const SMALL_BREAK_PX = 1100; // layoutFor (sidecarlayout.ts): the full window from this width, the small form under it
const SIZE_SLACK = 2; // px: the window's size read back through the screen's scale
const MIN = 60_000;
const MB = 1024 * 1024;
const GIB = 1024 ** 3;
const ON_MAC = process.platform === "darwin";
const NOT_RUN = "Not run (fixture)"; // the note a Stop or Sleep act leaves on its row while __sidecarHeavy is set
// the host gives Sidecar its own AppUserModelID (src-tauri/src/sidecar.rs, sidecar_app_id): <identifier>-dev.sidecar in a dev
// build. The identifier is the one the dev app runs with, read from its Tauri config and not written here: `identifier` of
// src-tauri/tauri.conf.json, replaced by the platform file's when that file has one (tauri.windows.conf.json sets
// dev.arcterm.app, tauri.macos.conf.json none), as Tauri merges them
const tauriConf = (name) => {
    const url = new URL(`../../src-tauri/${name}`, import.meta.url);
    return existsSync(url) ? JSON.parse(readFileSync(url, "utf8")) : {};
};
const appIdOf = () => {
    const platformFile = { win32: "tauri.windows.conf.json", darwin: "tauri.macos.conf.json", linux: "tauri.linux.conf.json" }[process.platform];
    const identifier = tauriConf("tauri.conf.json").identifier;
    return `${(platformFile && tauriConf(platformFile).identifier) || identifier}-dev.sidecar`;
};
const APP_ID = appIdOf();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// polls an async check until it is truthy, false past ms (attach.mjs waitFor, which takes an expression, over a function)
const until = (check, ms, pollMs = 250) => waitFor(check, "", ms, pollMs);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---- the roster -------------------------------------------------------------------------------------------------------

const PROJECTS = ["arcterm", "vnstock-js", "mit-thesis", "cuscofi-app", "portfolio-journal"];
const RUNTIMES = [
    { agent: "claude", model: "opus 5.5" },
    { agent: "claude", model: "sonnet 5.5" },
    { agent: "pi" },
    { agent: "codex", model: "gpt-5" },
];
const NAMES = ["quill", "loom", "pike", "ember", "cobalt", "sable", "fennel", "lumen", "mica", "orrin"];
const SAYS = [
    "Read the failing test and traced it to the retry loop in the price feed client.",
    "The backoff never resets after a success, so one outage slows every request that comes after it.",
    "Added a reset on success and a cap of 30 seconds. Running the package tests next.",
    "Two tests still fail: both assume the old fixed delay. Updating them to read the clock they are given.",
];
const TOOLS = [
    ["read", "feed/client.go"],
    ["read", "feed/backoff.go"],
    ["edited", "feed/backoff.go", "ok"],
    ["ran", "go test ./feed/ -run Retry", "fail"],
];

// n message-and-tool pairs, starting at a seed so neighbouring agents do not repeat each other
function narration(seed, pairs) {
    const out = [];
    for (let k = 0; k < pairs; k++) {
        const j = (seed + k) % SAYS.length;
        const [verb, target, outcome] = TOOLS[j];
        out.push({ kind: "message", text: SAYS[j] });
        out.push({ kind: "action", verb, target, ...(outcome ? { outcome } : {}) });
    }
    return out;
}

const blockOf = (id) => id.replace("fx-sc-", "fx-sc-blk-");
const TERMINAL_ID = "fx-sc-term";
const WORK_ID = "fx-sc-work1"; // working 90 min: an agent of no run
const WORK2_ID = "fx-sc-work2";
const ASK_ID = "fx-sc-ask1"; // asking, answerable with 1-9
const MULTI_ID = "fx-sc-ask2"; // asking, a multi-select ask: answered in the main window
const QUESTION_ID = "fx-sc-askq"; // finished, its last message asks something
const DONE_ID = "fx-sc-done"; // finished, its last message ends in a period
const LEAD_ID = "fx-sc-lead"; // the run's lead, idle 40 min: past the 5 minute grace, kept by its run
const WA_ID = "fx-sc-wa"; // the worker of the run's task t8
const WB_ID = "fx-sc-wb"; // the worker of t9
// the two agents the list leaves out, as the Cockpit folds them into its Idle list: one idle 40 min, one asleep
const PARKED_ID = "fx-sc-parked";
const ASLEEP_ID = "fx-sc-asleep";
const PARKED_IDS = [PARKED_ID, ASLEEP_ID];
const RUN_ID = "fx-sc-run";
const RUN_TITLE = "A simpler Sidecar";
const OVERFLOW_COUNT = 16;
const OVERFLOW_IDS = Array.from({ length: OVERFLOW_COUNT }, (_, i) => `fx-sc-ov${String(i + 1).padStart(2, "0")}`);
const ASK_QUESTION = "Merge into main?";
const ASK_OPTIONS = ["Merge", "Keep the branch"];
// about 400 characters: the card sets it at 22 px and cuts it at 6 lines (decision 3), the whole text in its title
const LONG_QUESTION =
    "The migration touches the sessions table, which the live agents still read, and the dry run shows that two of the three backfills would hold a lock for about forty seconds each. I can run them now and let the readers stall, run them one at a time with the readers paused, or leave them for tonight and ship the rest of the change first. Which do you want, and should I tell the other workers before I start?";
const LONG_OPTIONS = ["Run now", "One at a time", "Tonight"];
const WORKER_QUESTION = "Retry the migration with the new schema?";
const WORKER_OPTIONS = ["Retry", "Skip it"];
const QUESTION_SAY = "Xong. Bạn chọn (a) hay (b)?";
const QUESTION_ROW = "Bạn chọn (a) hay (b)?"; // the last sentence of it: the row's text
const DONE_SAY = "Done. The branch is ready and every test passes.";
// the keys of the Needs you cards (sidecarneeds.ts): `ask:<agent>`, `q:<agent>`, a Jarvis row's own key
const NEED = {
    ask: `ask:${ASK_ID}`,
    multi: `ask:${MULTI_ID}`,
    gate: `dag-gate:${RUN_ID}:1`,
    question: `q:${QUESTION_ID}`,
    failed: `dag-blocked:${RUN_ID}:t8`,
    worker: `ask:${WA_ID}`,
    slow: "chunk-due:fx-sc-chunk",
};

// an ask's id is its own to the scenario, the roster build (its epoch) and the agent
const askIdOf = (id, tag) => `fx-sc-a-${id}-${tag}`;

// one agent as the cockpit's roster has it (AgentVM, frontend/app/view/agents/agentsviewmodel.ts). Every age is fixed
// (stateSince, idleSince, sleeping.since): the bridge re-emits on any change, and an age that moves with `now` would make
// every build of the snapshot differ
function agentOf(kind, i, now, id, extra = {}) {
    const rt = RUNTIMES[i % RUNTIMES.length];
    const base = {
        id,
        name: extra.name ?? NAMES[i % NAMES.length],
        task: `Task ${i + 1}`,
        project: PROJECTS[i % PROJECTS.length],
        ...rt,
        blockId: blockOf(id),
        usage: { contextpct: 18 + ((i * 7) % 70) },
    };
    switch (kind) {
        case "ask":
            return {
                ...base,
                state: "asking",
                blockedMs: extra.blockedMs,
                stateSince: now - extra.blockedMs,
                previousInfo: narration(i, 3),
                ask: { askId: extra.askId, oref: `block:${base.blockId}`, questions: extra.questions },
            };
        case "work":
            return { ...base, state: "working", activeMs: extra.activeMs, stateSince: now - extra.activeMs, previousInfo: narration(i, 3) };
        case "review":
            // just finished, inside the Cockpit's 5 minute grace (IDLE_GRACE_MS), with something edited: a review tile. The
            // last message is the one the question heuristic reads, with no user entry after it
            return {
                ...base,
                state: "idle",
                idleSince: now - extra.agoMs,
                edited: true,
                previousInfo: [...narration(i, 2), { kind: "message", text: extra.say }],
            };
        case "idle":
            // past the grace: parked in the Cockpit's Idle list, off the list unless a run keeps it
            return { ...base, state: "idle", idleSince: now - 40 * MIN, previousInfo: narration(i, 3) };
        case "sleep":
            // asleep, long idle: parked too
            return { ...base, state: "idle", idleSince: now - 120 * MIN, sleeping: { since: now - 30 * MIN, freedBytes: 250 * MB } };
        default:
            throw new Error(`unknown agent kind ${kind}`);
    }
}

const terminalOf = () => ({ id: TERMINAL_ID, name: "zsh", task: "", state: "idle", kind: "terminal", project: "arcterm", blockId: "fx-sc-blk-term", running: false });
const parked = (now) => [agentOf("idle", 7, now, PARKED_ID), agentOf("sleep", 8, now, ASLEEP_ID)];

// an asking agent with one single-select question
function askOf(now, tag, id, i, blockedMs, question, options, header = "MERGE") {
    return agentOf("ask", i, now, id, {
        blockedMs,
        askId: askIdOf(id, tag),
        questions: [{ header, question, options: options.map((label) => ({ label })) }],
    });
}

// The rosters, by what each state needs. `calm` keeps the two working agents and the finished one (nothing of them waits on
// you); `ask` adds the answerable ask; `long` the same ask with a 400 character question; `full` both asks, the multi-select
// one and the question row; `run` a lead idle 40 min with two working workers (the Lineage names them); `worker` the same with
// one worker asking; `many` 16 working agents.
function rosterOf(now, tag, kind) {
    const work = agentOf("work", 2, now, WORK_ID, { activeMs: 90 * MIN });
    const work2 = agentOf("work", 3, now, WORK2_ID, { activeMs: 14 * MIN });
    const done = agentOf("review", 5, now, DONE_ID, { agoMs: 50_000, say: DONE_SAY });
    switch (kind) {
        case "calm":
            return [terminalOf(), work, work2, done, ...parked(now)];
        case "ask":
            return [terminalOf(), askOf(now, tag, ASK_ID, 0, 20 * MIN, ASK_QUESTION, ASK_OPTIONS), work, work2, done, ...parked(now)];
        case "long":
            return [terminalOf(), askOf(now, tag, ASK_ID, 0, 20 * MIN, LONG_QUESTION, LONG_OPTIONS, "MIGRATION"), work, work2, done, ...parked(now)];
        case "full": {
            const multi = agentOf("ask", 1, now, MULTI_ID, {
                blockedMs: 12 * MIN,
                askId: askIdOf(MULTI_ID, tag),
                questions: [
                    {
                        header: "CHECKS",
                        question: "Which checks should run before the merge?",
                        multiSelect: true,
                        options: [{ label: "Unit tests" }, { label: "Typecheck" }, { label: "Lint" }],
                    },
                ],
            });
            const question = agentOf("review", 4, now, QUESTION_ID, { agoMs: 30_000, say: QUESTION_SAY });
            return [terminalOf(), askOf(now, tag, ASK_ID, 0, 20 * MIN, ASK_QUESTION, ASK_OPTIONS), multi, work, work2, question, done, ...parked(now)];
        }
        case "run":
        case "worker": {
            const lead = agentOf("idle", 6, now, LEAD_ID);
            const wa =
                kind === "worker"
                    ? askOf(now, tag, WA_ID, 9, 6 * MIN, WORKER_QUESTION, WORKER_OPTIONS, "RETRY")
                    : agentOf("work", 9, now, WA_ID, { activeMs: 30 * MIN });
            const wb = agentOf("work", 1, now, WB_ID, { activeMs: 20 * MIN, name: "dune" });
            return [terminalOf(), work, lead, wa, wb, done, ...parked(now)];
        }
        case "many":
            return [
                terminalOf(),
                ...OVERFLOW_IDS.map((id, i) => agentOf("work", i, now, id, { activeMs: (40 - i) * MIN, name: `agent ${String(i + 1).padStart(2, "0")}` })),
                ...parked(now),
            ];
        default:
            throw new Error(`unknown roster ${kind}`);
    }
}

// The run, as the bridge's lineage seam takes it (a Lineage, runlineage.ts): 9 tasks, 7 done, t8 and t9 running, each with
// a worker; the lead is the idle agent. `leadless` has the run and nobody in the roster who leads it. `created` is the
// run's own clock: its line reads `run · 7 of 9 · 1h 34m`
function lineageOf(kind, created) {
    if (kind == null) return null;
    const tasks = Array.from({ length: 9 }, (_, i) => ({ id: `t${i + 1}`, label: `Task ${i + 1}`, state: i < 7 ? "done" : "running" }));
    const lead = kind === "run";
    return {
        roles: lead
            ? {
                  [LEAD_ID]: { kind: "lead", runId: RUN_ID },
                  [WA_ID]: { kind: "worker", leadRunId: RUN_ID, taskId: "t8" },
                  [WB_ID]: { kind: "worker", leadRunId: RUN_ID, taskId: "t9" },
              }
            : {},
        runs: {
            [RUN_ID]: {
                runId: RUN_ID,
                channelId: "fx-sc-chan",
                title: RUN_TITLE,
                project: "arcterm",
                leadStarted: lead,
                leadTabIds: lead ? [LEAD_ID] : [],
                createdTs: created,
                status: "running",
                dag: { id: "fx-sc-dag", runid: RUN_ID, channelid: "fx-sc-chan", title: RUN_TITLE, status: "running", tasks },
            },
        },
        origins: {},
    };
}

// the Jarvis rows, with fixed ages (relative to the roster's `now`, so the rows sort the same whenever the roster is built)
const gateItem = (now) => ({
    kind: "dag-gate",
    key: NEED.gate,
    channelid: "fx-sc-chan",
    channelname: RUN_TITLE,
    runid: RUN_ID,
    source: RUN_TITLE,
    text: "Plan gate: approve phase 2 before the workers start?",
    action: "Review",
    phaseidx: 1,
    waitingsince: now - 9 * MIN,
});
// a task of the run that failed its check: what fails the run (a dag-blocked item with retry naming the run and the task),
// the oldest thing waiting. Its task is t8, whose worker is WA_ID
const failedItem = (now) => ({
    kind: "dag-blocked",
    key: NEED.failed,
    channelid: "fx-sc-chan",
    channelname: RUN_TITLE,
    runid: RUN_ID,
    taskid: "t8",
    source: RUN_TITLE,
    text: "Task 8 failed its check twice",
    action: "Retry",
    phaseidx: 0,
    waitingsince: now - 25 * MIN,
    retry: true,
});
// a chunk past its due day: it can wait (the `1 can wait` of the bottom text), never in the number
const slowItem = (now) => ({
    kind: "chunk-due",
    key: NEED.slow,
    channelid: "fx-sc-chan",
    channelname: RUN_TITLE,
    source: RUN_TITLE,
    text: "Re-measure Sidecar's RAM on a release build",
    action: "Open",
    phaseidx: 0,
    waitingsince: now - 3 * 60 * MIN,
});
const ATTENTION = { gate: gateItem, failed: failedItem, slow: slowItem };

// ---- the states -------------------------------------------------------------------------------------------------------

// what each state is made of and what it shows: the roster, the run (a lineage), the attention items, the strain, the cards
// of the urgent needs in order (the slow ones are closed), the agents' list in order, the screen's state, the number's tone
// and the alert frame (sidecarpagemodel.ts screenState, coreTone, frameOf; sidecarsnapshot.ts listTiles)
const STATES = {
    calm: { roster: "calm", lineage: null, attention: ["slow"], strain: null, needs: [], list: [WORK_ID, WORK2_ID, DONE_ID], screen: "calm", tone: "muted", frame: "none" },
    ask: { roster: "ask", lineage: null, attention: ["slow"], strain: null, needs: [NEED.ask], list: [ASK_ID, WORK_ID, WORK2_ID, DONE_ID], screen: "normal", tone: "warning", frame: "none" },
    // the board's two asks, a gate and a question: the answerable ask first (the question row's agent stands with the asking ones)
    many: {
        roster: "full",
        lineage: null,
        attention: ["gate", "slow"],
        strain: null,
        needs: [NEED.ask, NEED.multi, NEED.gate, NEED.question],
        list: [ASK_ID, MULTI_ID, QUESTION_ID, WORK_ID, WORK2_ID, DONE_ID],
        screen: "normal",
        tone: "warning",
        frame: "none",
    },
    long: { roster: "long", lineage: null, attention: ["slow"], strain: null, needs: [NEED.ask], list: [ASK_ID, WORK_ID, WORK2_ID, DONE_ID], screen: "normal", tone: "warning", frame: "none" },
    // the lead (idle 40 min) stands with the working agents; its two workers have no line
    run: { roster: "run", lineage: "run", attention: ["slow"], strain: null, needs: [], list: [WORK_ID, LEAD_ID, DONE_ID], screen: "calm", tone: "muted", frame: "none" },
    worker: {
        roster: "worker",
        lineage: "run",
        attention: ["slow"],
        strain: null,
        needs: [NEED.worker],
        list: [WA_ID, WORK_ID, LEAD_ID, DONE_ID],
        screen: "normal",
        tone: "warning",
        frame: "none",
    },
    // a run whose lead is not in the roster
    elsewhere: { roster: "calm", lineage: "leadless", attention: ["slow"], strain: null, needs: [], list: [WORK_ID, WORK2_ID, DONE_ID], screen: "calm", tone: "muted", frame: "none" },
    // t8 failed: the run's lead and the task's worker say `failed` and stand first
    failed: {
        roster: "run",
        lineage: "run",
        attention: ["failed", "gate", "slow"],
        strain: null,
        needs: [NEED.failed, NEED.gate],
        list: [WA_ID, LEAD_ID, WORK_ID, DONE_ID],
        screen: "failed",
        tone: "error",
        frame: "error",
    },
    high: {
        roster: "full",
        lineage: null,
        attention: ["gate", "slow"],
        strain: "amber",
        needs: [NEED.ask, NEED.multi, NEED.gate, NEED.question],
        list: [ASK_ID, MULTI_ID, QUESTION_ID, WORK_ID, WORK2_ID, DONE_ID],
        screen: "high",
        tone: "warning",
        frame: "warning",
    },
    critical: {
        roster: "full",
        lineage: null,
        attention: ["gate", "slow"],
        strain: "red",
        needs: [NEED.ask, NEED.multi, NEED.gate, NEED.question],
        list: [ASK_ID, MULTI_ID, QUESTION_ID, WORK_ID, WORK2_ID, DONE_ID],
        screen: "critical",
        tone: "warning",
        frame: "error",
    },
    overflow: { roster: "many", lineage: null, attention: ["slow"], strain: null, needs: [], list: OVERFLOW_IDS, screen: "calm", tone: "muted", frame: "none" },
};

// ---- the strain's readings (the band's seams) -------------------------------------------------------------------------

// the three agents the band names. By RAM the heaviest first is the working agent; by CPU it is the asking one, so a step
// can tell which measure drew the rows. The third is the parked idle agent: the band ranks the whole roster, since an idle
// agent holding memory is the one to put to sleep, though the list draws no line for it
const HEAVY = [
    { id: WORK_ID, ram: 3.2 * GIB, procRam: 2.6 * GIB, ramPid: 4101, ramCommand: "node vite dev", cpu: 55, procCpu: 48, cpuPid: 5101, cpuCommand: "esbuild --watch" },
    { id: ASK_ID, ram: 1.9 * GIB, procRam: 1.4 * GIB, ramPid: 4102, ramCommand: "go test ./...", cpu: 80, procCpu: 74, cpuPid: 5102, cpuCommand: "go test ./feed/..." },
    // under half a GB, so the band prints it in whole MB (formatBytes)
    { id: PARKED_ID, ram: 420 * MB, procRam: 300 * MB, ramPid: 4103, ramCommand: "cargo build", cpu: 20, procCpu: 17, cpuPid: 5103, cpuCommand: "cargo check" },
];
const HEAVY_BY_RAM = HEAVY.map((h) => h.id);
const HEAVY_BY_CPU = [...HEAVY].sort((a, b) => b.cpu - a.cpu).map((h) => h.id);

// what GetConsumersCommand and AgentCpuCommand answer (frontend/types/gotypes.d.ts), for the bridge's __sidecarHeavy seam
const consumersOf = (rows) => ({
    totalbytes: 32 * GIB,
    availablebytes: 2 * GIB,
    windowms: 0,
    swapusedbytes: 0,
    agents: rows.map((h) => ({
        tabid: h.id,
        blockid: blockOf(h.id),
        rambytes: h.ram,
        tokensread: false,
        heaviest: { pid: h.ramPid, command: h.ramCommand, bytes: h.procRam },
    })),
});
const agentCpuOf = (rows) => ({
    supported: true,
    ready: true,
    agents: rows.map((h) => ({ blockid: blockOf(h.id), cpu: h.cpu, top: { pid: h.cpuPid, command: h.cpuCommand, cpu: h.procCpu } })),
});
const heavyFixture = () => ({ consumers: consumersOf(HEAVY), agentcpu: agentCpuOf(HEAVY) });
// one agent named: the working one, by RAM (F-critical)
const heavyOne = () => ({ consumers: consumersOf([HEAVY[0]]), agentcpu: agentCpuOf([HEAVY[0]]) });
// the bridge's machine seam: a MachineStatsData
const machineOf = (o) => ({ memtotal: 32 * GIB, memavailable: 14 * GIB, pressure: "normal", cpupct: 20, swaptotal: 16 * GIB, swapused: 0, disks: [], ...o });
const MACHINE_AMBER = machineOf({ pressure: "high", memavailable: 2.1 * GIB, cpupct: 30 });
const MACHINE_CPU = machineOf({ pressure: "normal", memavailable: 14 * GIB, cpupct: 95 });
const MACHINE_RED = machineOf({ pressure: "critical", memavailable: 0.6 * GIB, swapused: 9.2 * GIB, cpupct: 95 });
// 20% CPU: the figure the title bar must NOT show once Resources has its own reading (F-resources)
const MACHINE_CALM = machineOf({});
// board E's red line names the OS: strainmodel's osName
const OS_NAME = process.platform === "win32" ? "Windows" : ON_MAC ? "macOS" : "The system";

// ---- driving the two pages ---------------------------------------------------------------------------------------------

// Writes the roster file and has the page read it. Vite serves a file made after it started only once its watcher has
// seen it, and a read before then is dropped silently (devmock.ts), so the roster is read once the server answers with
// exactly the text written.
async function loadRoster(h, agents) {
    mkdirSync(new URL(".", FIXTURE), { recursive: true });
    const text = JSON.stringify(agents, null, 2);
    writeFileSync(FIXTURE, text);
    const served = await waitFor(
        h.ev,
        `fetch("/cockpit-fixtures/active.json", { cache: "no-store" })
            .then((r) => (r.ok ? r.text() : null))
            .then((t) => t === ${JSON.stringify(text)})
            .catch(() => false)`,
        15_000
    );
    if (!served) throw new Error("the dev server did not serve the roster file just written");
    await h.ev("window.__reloadDevMockRoster()");
}

// Mod+P as the palette's own handler reads it, then the row by its binding id
const PALETTE_INPUT = `document.querySelector('input[data-palette-input]')`;
const PALETTE_TOGGLE = `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', code: 'KeyP', ${ON_MAC ? "metaKey" : "ctrlKey"}: true, bubbles: true }))`;
const PALETTE_CLOSE = `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }))`;
const PALETTE_TYPE = (text) => `(() => {
    const el = ${PALETTE_INPUT};
    if (!el) return false;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, ${JSON.stringify(text)});
    el.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
})()`;
const SIDECAR_ROW = `document.querySelector('button[data-palette-key="open-sidecar"]')`;

// Ctrl+P, "Open Sidecar", the row. Returns what went wrong, or null
async function openSidecarFromPalette(h) {
    // Ctrl+P toggles, so a palette an earlier step left open is closed first
    if (await h.ev(`!!${PALETTE_INPUT}`)) {
        await h.ev(PALETTE_CLOSE);
        await waitFor(h.ev, `!${PALETTE_INPUT}`, 2000);
    }
    await h.ev(PALETTE_TOGGLE);
    if (!(await waitFor(h.ev, `!!${PALETTE_INPUT}`, 4000))) return "Ctrl+P did not open the palette";
    await h.ev(PALETTE_TYPE("Open Sidecar"));
    if (!(await waitFor(h.ev, `!!${SIDECAR_ROW}`, 4000))) return "the palette has no Open Sidecar row";
    await h.ev(`${SIDECAR_ROW}.click()`);
    return null;
}

// the keys the page's handlers read (sidecar.tsx: F11; sidecardashboard.tsx: arrows, Enter, 1-9; the Resources view: Escape)
const KEYS = {
    ArrowUp: { code: "ArrowUp", vk: 38 },
    ArrowDown: { code: "ArrowDown", vk: 40 },
    ArrowLeft: { code: "ArrowLeft", vk: 37 },
    ArrowRight: { code: "ArrowRight", vk: 39 },
    Enter: { code: "Enter", vk: 13, text: "\r" },
    F11: { code: "F11", vk: 122 },
    1: { code: "Digit1", vk: 49, text: "1" },
    2: { code: "Digit2", vk: 50, text: "2" },
};
// a real key press on the page: keyDown then keyUp
async function press(side, key) {
    const k = KEYS[key];
    const base = { key, code: k.code, windowsVirtualKeyCode: k.vk };
    await side.cdp("Input.dispatchKeyEvent", { type: "keyDown", ...base, ...(k.text ? { text: k.text } : {}) });
    await side.cdp("Input.dispatchKeyEvent", { type: "keyUp", ...base });
}

// the window calls the page itself may make (capabilities/sidecar.json): the Tauri bridge the page already has
const windowCall = (side, command, args) =>
    side.ev(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(`plugin:window|${command}`)}, ${JSON.stringify({ label: "sidecar", ...args })})`);
const isFullscreen = (side) => windowCall(side, "is_fullscreen");
const setLogicalSize = (side, w, h) => windowCall(side, "set_size", { value: { Logical: { width: w, height: h } } });
const innerSize = (side) => side.ev("({ w: window.innerWidth, h: window.innerHeight })");

// the acts the main page's bridge received after the first `from`, the page's hello left out (it is not an action)
const actsSince = async (h, from) => ((await h.ev("window.__sidecarActs ?? []")) ?? []).slice(from).filter((a) => a?.kind !== "hello");
const actCount = async (h) => (await h.ev("(window.__sidecarActs ?? []).length")) ?? 0;
const rawActs = async (h) => (await h.ev("window.__sidecarActs ?? []")) ?? [];

const has = (selector) => `!!document.querySelector(${JSON.stringify(selector)})`;
const countOf = (selector) => `document.querySelectorAll(${JSON.stringify(selector)}).length`;
// true when the element was there and was clicked (a real click event: React's onClick runs, the buttons keep no focus)
const clickIn = (side, selector) =>
    side.ev(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (el == null) return false; el.click(); return true; })()`);
const near = (a, b) => Math.abs(a - b) <= SIZE_SLACK;
const rowSel = (id) => `[data-sidecar-heavy="${id}"]`;
const needSel = (key) => `[data-sidecar-need="${key}"]`;
const MACHINE_BUTTON = "[data-sidecar-machine]";
const PANEL = '[data-sidecar-resources="panel"]';

// the dashboard as the page draws it, full or small: its attributes, the number, the cards, the agents' lines, the left side
// and the list, the bottom text, the band, the title bar's figures. `.animate-sidecar-ping` is on a child ring, so a ping is
// the element having one inside it
const DASH_READ = `(() => {
    const q = (s, r = document) => r.querySelector(s);
    const all = (s, r = document) => [...r.querySelectorAll(s)];
    const txt = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();
    const pinged = (el) => el != null && el.querySelector(".animate-sidecar-ping") != null;
    const rect = (el) => {
        if (el == null) return null;
        const r = el.getBoundingClientRect();
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    };
    const dash = q("[data-sidecar-dashboard]");
    const full = dash?.dataset.sidecarDashboard === "full";
    const core = q("[data-sidecar-core]");
    const band = q("[data-sidecar-band]");
    const bar = q("[data-sidecar-titlebar]");
    const btn = (n) => q('[data-sidecar-btn="' + n + '"]');
    const page = document.scrollingElement;
    const list = q("[data-sidecar-list]");
    const scroll = q("[data-sidecar-scroll]");
    const bottom = q("[data-sidecar-bottom]");
    const canwait = q("[data-sidecar-canwait]");
    const elsewhere = q("[data-sidecar-runs-elsewhere]");
    const edge = q("[data-sidecar-frame-edge]");
    const machine = q("[data-sidecar-machine]");
    const scrollOf = (el) => (el == null ? null : { rect: rect(el), scrollH: el.scrollHeight, clientH: el.clientHeight, scrollW: el.scrollWidth, clientW: el.clientWidth, top: el.scrollTop, overflowY: getComputedStyle(el).overflowY });
    return {
        kind: dash?.dataset.sidecarDashboard ?? null,
        state: dash?.dataset.sidecarState ?? null,
        frame: dash?.dataset.sidecarFrame ?? null,
        frameShadow: edge == null ? null : getComputedStyle(edge).boxShadow,
        waiting: !!q("[data-sidecar-waiting]"),
        titlebar: bar != null,
        layout: bar?.dataset.sidecarLayout ?? null,
        footer: !!q("[data-sidecar-footer]"),
        dashText: txt(dash),
        rootSize: dash == null ? null : parseFloat(getComputedStyle(dash).fontSize),
        core: core == null ? null : { n: txt(core), tone: core.dataset.coreTone ?? null, rect: rect(core) },
        coreWord: q("[data-sidecar-core-word]") == null ? null : txt(q("[data-sidecar-core-word]")),
        pingCount: document.querySelectorAll(".animate-sidecar-ping").length,
        needs: all("[data-sidecar-need]").map((r) => {
            const text = q("[data-need-text]", r);
            const cs = text == null ? null : getComputedStyle(text);
            const cls = r.getAttribute("class") ?? "";
            return {
                key: r.dataset.sidecarNeed,
                kind: r.dataset.needKind,
                failed: r.dataset.needFailed === "true",
                slow: r.dataset.needSlow === "true",
                selected: r.dataset.selected === "true",
                ping: pinged(r),
                tinted: /(^| )bg-(askingbg|errorbg)( |$)/.test(cls),
                quietBorder: r.classList.contains("border-border"),
                warnBorder: r.classList.contains("border-warning"),
                errorBorder: r.classList.contains("border-error"),
                label: txt(q("[data-need-label]", r)),
                text: txt(text),
                title: text?.getAttribute("title") ?? null,
                textSize: cs == null ? null : parseFloat(cs.fontSize),
                textClamp: cs == null ? null : cs.webkitLineClamp,
                buttons: all("[data-need-act]", r).map((b) => ({ key: b.dataset.needAct, text: txt(b) })),
                howText: txt(r),
                note: q("[data-need-note]", r) == null ? null : txt(q("[data-need-note]", r)),
                rect: rect(r),
            };
        }),
        agents: all("[data-sidecar-agent]").map((a) => {
            const st = q("[data-sidecar-agent-state]", a);
            const ageEl = q("[data-sidecar-agent-age]", a);
            const name = q("[data-sidecar-agent-name]", a);
            const heavy = q("[data-sidecar-heavy-line]", a);
            const runBar = q("[data-sidecar-run-bar]", a);
            return {
                id: a.dataset.sidecarAgent,
                tone: a.dataset.agentTone ?? null,
                selected: a.dataset.selected === "true",
                ping: pinged(a),
                name: txt(name),
                nameSize: name == null ? null : parseFloat(getComputedStyle(name).fontSize),
                // the selected line's name wraps whole, every other is cut to one line
                nameWraps: name != null && getComputedStyle(name).whiteSpace !== "nowrap",
                // the row's whole state; the full form shows only what it adds to its group's heading (shown)
                state: a.dataset.agentState ?? txt(st),
                shown: st == null ? null : txt(st),
                // both forms put the age in a span of its own (data-sidecar-agent-age); null when the line has none (the small
                // form draws no age span while the age is empty)
                age: ageEl == null ? null : txt(ageEl),
                heavy: heavy == null ? null : txt(heavy),
                title: a.getAttribute("title"),
                run:
                    runBar == null
                        ? null
                        : {
                              id: runBar.dataset.sidecarRunBar,
                              // a segment is done (dim), now (bright; error once the run failed) or to do (the border's)
                              segments: [...runBar.children].map((s) =>
                                  s.classList.contains("bg-success/45") ? "done" : s.classList.contains("bg-error") ? "now-error" : s.classList.contains("bg-success") ? "now" : "todo"
                              ),
                          },
                rect: rect(a),
                nameRect: rect(name),
                // the full form's state span; the small form's is the line under the name that holds the state and the age (the
                // state span's parent), so a line drawn under it is measured against the line's box
                stateRect: rect(full ? st : st?.parentElement),
                heavyRect: rect(heavy),
            };
        }),
        groups: all("[data-sidecar-group]").map((g) => ({ group: g.dataset.sidecarGroup, text: txt(g) })),
        left: rect(q("[data-sidecar-left]")),
        list: scrollOf(list),
        scroll: scrollOf(scroll),
        bottom: bottom == null ? null : { rect: rect(bottom), counts: txt(q("[data-sidecar-counts]", bottom)), usage: txt(q("[data-sidecar-usage]", bottom)) },
        canWait: canwait == null ? null : { n: Number(canwait.dataset.sidecarCanwait), text: txt(canwait), expanded: canwait.getAttribute("aria-expanded") },
        runsElsewhere: elsewhere == null ? null : { n: Number(elsewhere.dataset.sidecarRunsElsewhere), text: txt(elsewhere) },
        empty: q("[data-sidecar-empty]") == null ? null : txt(q("[data-sidecar-empty]")),
        more: q("[data-sidecar-more]") == null ? null : txt(q("[data-sidecar-more]")),
        band: band == null ? null : { level: band.dataset.level, rect: rect(band), stop: !!band.querySelector("[data-sidecar-heavy-stop]"), sleep: !!band.querySelector("[data-sidecar-heavy-sleep]") },
        w: window.innerWidth,
        h: window.innerHeight,
        s: btn("small")?.getAttribute("aria-pressed") ?? null,
        pin: btn("pin")?.getAttribute("aria-pressed") ?? null,
        bar: bar == null ? null : { scrollW: bar.scrollWidth, clientW: bar.clientWidth },
        windowButtons: ["minimize", "maximize", "fullscreen"].filter((n) => !!btn(n)),
        machine: machine == null ? null : { text: txt(machine), ram: machine.dataset.ramTone ?? null, cpu: machine.dataset.cpuTone ?? null, tag: machine.tagName },
        overflowX: page.scrollWidth > page.clientWidth + 1,
        overflows: page.scrollHeight > page.clientHeight + 1 || page.scrollWidth > page.clientWidth + 1,
    };
})()`;
const readDash = (side) => side.ev(DASH_READ);

// a frame's box-shadow as computed: no frame draws only zero-sized shadows ("rgba(0, 0, 0, 0) 0px 0px 0px 0px inset")
const noShadow = (s) => s == null || s === "none" || !/(^|[^\d.])[1-9]\d*(\.\d+)?px/.test(s);

// ---- the look: ground, light, idle ------------------------------------------------------------------------------------

// A token as the browser resolves it, read through the same var() pipeline as the element it is compared with: the
// background of a div for `--color-background`
const RESOLVE_BG = (token) => `(() => {
    const probe = document.createElement("div");
    probe.style.cssText = "position:absolute;visibility:hidden;background-color:var(${token})";
    document.body.appendChild(probe);
    const v = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return v;
})()`;

// "Light first" and "Motion": no element has a CSS filter or backdrop-filter, and the one repeating animation is the ping,
// which any element's `animationName` names
const LIGHT_READ = `(() => {
    const filtered = [];
    const all = document.querySelectorAll("*");
    for (const el of all) {
        const cs = getComputedStyle(el);
        const filter = cs.filter ?? "none";
        const backdrop = cs.backdropFilter ?? cs.webkitBackdropFilter ?? "none";
        if (filter !== "none" || backdrop !== "none") {
            filtered.push(el.tagName + "." + (el.getAttribute("class") ?? "").slice(0, 60) + " filter=" + filter + " backdrop=" + backdrop);
        }
    }
    const infinite = document.getAnimations()
        .filter((a) => a.effect?.getComputedTiming().iterations === Infinity)
        .map((a) => a.animationName ?? a.constructor.name);
    const root = document.getElementById("sidecar")?.firstElementChild;
    return {
        elements: all.length,
        filteredCount: filtered.length,
        filtered: filtered.slice(0, 5),
        infiniteCount: infinite.length,
        infinite: [...new Set(infinite)],
        pings: document.querySelectorAll(".animate-sidecar-ping").length,
        reduced: matchMedia("(prefers-reduced-motion: reduce)").matches,
        ground: root == null ? null : getComputedStyle(root).backgroundColor,
    };
})()`;
// needPing: the page has pings on it, so the read must have seen at least one infinite animation (unless the system asks for
// reduced motion, where the pings are hidden and nothing runs)
const lightOk = (l, needPing) =>
    l != null &&
    l.filteredCount === 0 &&
    l.infinite.every((n) => n === "sidecarPing") &&
    (!needPing || l.reduced || l.infinite.includes("sidecarPing"));

// the band, and the title bar's readout with its tones
const BAND_READ = `(() => {
    const band = document.querySelector("[data-sidecar-band]");
    const machine = document.querySelector("[data-sidecar-machine]");
    return {
        core: document.querySelector("[data-sidecar-core]")?.textContent?.trim() ?? null,
        band: band == null ? null : {
            level: band.dataset.level,
            title: band.querySelector("[data-sidecar-band-title]")?.textContent ?? "",
            why: band.querySelector("[data-sidecar-band-why]")?.textContent ?? "",
            finding: band.querySelector("[data-sidecar-band-finding]")?.textContent ?? null,
            rows: [...band.querySelectorAll("[data-sidecar-heavy]")].map((r) => ({
                id: r.dataset.sidecarHeavy,
                text: r.textContent ?? "",
                process: r.querySelector("[data-sidecar-heavy-process]")?.textContent ?? null,
                stop: !!r.querySelector("[data-sidecar-heavy-stop]"),
                sleep: !!r.querySelector("[data-sidecar-heavy-sleep]"),
                confirm: !!r.querySelector("[data-sidecar-confirm]"),
                note: r.querySelector("[data-sidecar-heavy-note]")?.textContent ?? null,
            })),
        },
        ramTone: machine?.dataset.ramTone ?? null,
        cpuTone: machine?.dataset.cpuTone ?? null,
        machine: machine?.textContent ?? null,
    };
})()`;
const readBand = (side) => side.ev(BAND_READ);
const BAND_LEVEL = `document.querySelector("[data-sidecar-band]")?.dataset.level ?? null`;

// the host's form, through its own command (what the S and pin buttons call): null reads it, {small} / {pinned} change it
const sidecarForm = (side, change) => side.ev(`window.__TAURI_INTERNALS__.invoke("sidecar_form", { change: ${JSON.stringify(change)} })`);
// the main window's size and whether it holds the focus: pressing S or the pin must not move either
const mainState = (h) => h.ev("({ w: window.innerWidth, h: window.innerHeight, focus: document.hasFocus() })");

// the bridge's seams on the main page: each sets only what it is given
const setSeams = (h, { machine, heavy }) =>
    h.ev(`(() => {
        ${machine === undefined ? "" : `window.__sidecarMachine = ${JSON.stringify(machine)};`}
        ${heavy === undefined ? "" : `window.__sidecarHeavy = ${JSON.stringify(heavy)};`}
    })()`);
const refresh = (h) => h.ev("window.__sidecarRefresh()");
const setAttention = (h, items) => h.ev(`window.__sidecarAttention(${JSON.stringify(items)})`);
const setLineage = (h, lineage) => h.ev(`window.__sidecarLineage(${JSON.stringify(lineage)})`);
// 27 readings 5 s apart ending now, every one at 95% CPU: the strain model's 120 s CPU streak with no wait. The machine seam
// is set first, with the same CPU and a normal pressure, so no poll between the feed and the refresh reads another one
const feedCpu = (h) =>
    h.ev(`(async () => {
        window.__sidecarMachine = ${JSON.stringify(MACHINE_CPU)};
        const n = Date.now();
        const readings = [];
        for (let i = 0; i < 27; i++) {
            readings.push({ at: n - (26 - i) * 5000 - 1, pressure: "normal", memFree: ${14 * GIB}, memTotal: ${32 * GIB}, cpuPct: 95 });
        }
        window.__sidecarFeed(readings);
        await window.__sidecarRefresh();
    })()`);

// A scenario's steps, numbered as they are recorded so a step added or dropped needs no renumbering
function recorder() {
    const steps = [];
    let n = 0;
    const rec = (step, ok, detail) => steps.push({ step: `${++n}. ${step}`, ok: ok === true, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
    return { steps, rec };
}

// ---- the states, applied ----------------------------------------------------------------------------------------------

// Puts the app in one of the states through the roster file and the seams. The roster is only written again when its kind
// changes (or it has grown old: a finished agent leaves the list 5 minutes after it finished). The attention items and the
// run are dated from the roster's `now`, so the rows sort the same whenever it was built.
async function applyState(h, ctx, name) {
    const spec = STATES[name];
    const key = `${spec.roster}:${ctx.epoch}`;
    if (ctx.rosterKey !== key || Date.now() - ctx.rosterAt > ROSTER_MAX_AGE_MS) {
        ctx.rosterNow = Date.now();
        ctx.rosterAt = ctx.rosterNow;
        await loadRoster(h, rosterOf(ctx.rosterNow, `${ctx.tag}${ctx.epoch}`, spec.roster));
        ctx.rosterKey = key;
    }
    // The state's machine and heavy seams and the strain track started over go in one evaluation, the seams first: the bridge's
    // 5 s machine poll cannot run between them, so it never takes the previous state's seam (F-critical's red one) into the
    // emptied track, where the red level would hold for 30 s per level. A held red band would not step down for a minute
    const { machine, heavy } =
        spec.strain === "amber"
            ? { machine: MACHINE_AMBER, heavy: heavyFixture() }
            : spec.strain === "red"
              ? { machine: MACHINE_RED, heavy: heavyOne() }
              : { machine: MACHINE_CALM, heavy: null };
    await h.ev(`(() => {
        window.__sidecarMachine = ${JSON.stringify(machine)};
        window.__sidecarHeavy = ${JSON.stringify(heavy)};
        window.__sidecarFeed([]);
    })()`);
    await setLineage(h, lineageOf(spec.lineage, ctx.rosterNow - 94 * MIN));
    await setAttention(h, spec.attention.map((k) => ATTENTION[k](ctx.rosterNow)));
    await refresh(h);
}

// waits for the page to show a state with its number, its cards and its lines, then for the 500 ms eases to finish
async function settleState(side, name, form) {
    const spec = STATES[name];
    const shown = await waitFor(
        side.ev,
        `(() => {
            const d = document.querySelector("[data-sidecar-dashboard=${form}]");
            return d != null &&
                d.dataset.sidecarState === ${JSON.stringify(spec.screen)} &&
                document.querySelector("[data-sidecar-core]")?.textContent?.trim() === ${JSON.stringify(String(spec.needs.length))} &&
                document.querySelectorAll("[data-sidecar-need]").length === ${spec.needs.length} &&
                document.querySelectorAll("[data-sidecar-agent]").length === ${spec.list.length};
        })()`,
        15_000
    );
    await sleep(800);
    return shown;
}

// the checks every state shares: the attributes, the number and its tone, the cards in order and the lines in order
function shapeOk(name, got, form) {
    const spec = STATES[name];
    return (
        got.kind === form &&
        got.state === spec.screen &&
        got.frame === spec.frame &&
        got.core?.n === String(spec.needs.length) &&
        got.core.tone === spec.tone &&
        same(got.needs.map((n) => n.key), spec.needs) &&
        same(got.agents.map((a) => a.id), spec.list)
    );
}
const card = (got, key) => got.needs.find((n) => n.key === key);
const line = (got, id) => got.agents.find((a) => a.id === id);
const optionTexts = (options) => options.map((o, i) => `${i + 1} ${o}`);

// What the page looks like when a reload leaves it undrawn, read once for the record: its state, how many elements it holds,
// whether the root has a child, and the last 15 files it loaded with their status and time. Every read is guarded, so one
// that fails shows in its place and the rest still come back.
const TROUBLES_READ = `(() => {
    const g = (fn) => {
        try {
            return fn();
        } catch (e) {
            return "unreadable: " + String(e?.message ?? e);
        }
    };
    return {
        readyState: g(() => document.readyState),
        elements: g(() => document.querySelectorAll("*").length),
        rootHasChild: g(() => {
            const root = document.getElementById("sidecar");
            return root == null ? "no #sidecar" : root.firstChild != null;
        }),
        resources: g(() =>
            performance.getEntriesByType("resource").slice(-15).map((e) => ({ path: e.name.replace(location.origin, ""), status: e.responseStatus, ms: Math.round(e.duration) }))
        ),
    };
})()`;

// Reloads the Sidecar page and waits for it to draw (its title bar), once more if it did not. A Final saw the page boot blank
// once after a reload (round 2: the new page was the bare body, 9 elements, and no error was recorded), cause unknown. The
// retry and `troubles` are here so a Final both goes on and says why: the first attempt is attach.mjs's reload; when its page
// is not drawn within 15 s, the page is read once into `troubles` and reloaded again past the cache, with 30 s to draw. Returns
// `{ attempts, troubles }` (troubles is null after one attempt); throws, with the troubles in its message, when neither drew.
async function reloadSidecar(side) {
    const drawn = `!window.__cdpReloading && ${SIDECAR_READY}`;
    // the marker is gone with the old page, so a page that is drawn and has no marker is the new one
    await side.ev("window.__cdpReloading = true; location.reload()");
    if (await waitFor(side.ev, drawn, 15_000)) return { attempts: 1, troubles: null };
    const troubles = await side.ev(TROUBLES_READ).catch((e) => ({ unreadable: String(e?.message ?? e) }));
    await side.ev("window.__cdpReloading = true").catch(() => {});
    await side.cdp("Page.reload", { ignoreCache: true });
    if (await waitFor(side.ev, drawn, 30_000)) return { attempts: 2, troubles };
    throw new Error(`the Sidecar page did not draw within 15s of a reload, nor within 30s of a second one past the cache: ${JSON.stringify(troubles)}`);
}
// the key a step's detail carries when its reload needed the second attempt
const reloadNote = (reload) => (reload?.attempts > 1 ? { reload } : {});

// the page reloaded (a fresh dashboard: no selection, no slow items open, no hidden band) and, in the full form, pinned to
// the board's size again; the small window has no override to put back. Returns reloadSidecar's record.
async function reloadPage(env) {
    const { side, form } = env;
    const reload = await reloadSidecar(side);
    if (form === "full") await side.cdp("Emulation.setDeviceMetricsOverride", FULL_VIEWPORT);
    await sleep(500);
    return reload;
}

// ---- steps both scenarios share ---------------------------------------------------------------------------------------

// Ctrl+P → Open Sidecar and attach to its page. Returns the page, or null with the failed step recorded
async function openSidecar(h, ctx, rec) {
    const failed = await openSidecarFromPalette(h);
    ctx.opened = failed == null;
    const what = "Ctrl+P → Open Sidecar opens the Sidecar window, and its page can be driven";
    if (failed != null) {
        rec(what, false, failed);
        return null;
    }
    let side;
    let reload = null;
    let reloadError = null;
    try {
        // shots go into the main handle's list, so the contact sheet and shots.json carry them
        side = await attachByUrl(SIDECAR_URL, { pageReady: SIDECAR_READY, shots: h.shots });
        ctx.side = side;
        // the page is not the focused one of the OS: its keys need a page that believes it is
        await side.cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
        // a window an earlier scenario left blank is not drawn: it is reloaded here, so this scenario starts on a page it can drive
        if (!(await side.ready())) {
            try {
                reload = await reloadSidecar(side);
            } catch (e) {
                reloadError = String(e?.message ?? e);
            }
        }
    } catch (e) {
        rec(what, false, String(e?.message ?? e));
        return null;
    }
    const title = await side.ev("document.title").catch(() => null);
    const drawn = (await side.ev(SIDECAR_READY).catch(() => false)) === true;
    rec(what, /sidecar\.html/.test(side.url) && title === "arcterm Sidecar" && drawn, {
        url: side.url,
        title,
        drawn,
        ...(reload != null ? { reload } : {}),
        ...(reloadError != null ? { reloadError } : {}),
    });
    // a page that stayed blank through the retry has nothing to drive: the later steps would each wait out their own timeout
    return drawn ? side : null;
}

const LOG_LINE = /^(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d):(\d\d)\.(\d{3}) (.*)$/;
// the lines of a host log with their time (written in local time by applog.rs)
function logLines(path) {
    return readFileSync(path, "utf8")
        .split(/\r?\n/)
        .flatMap((line) => {
            const m = LOG_LINE.exec(line);
            if (m == null) return [];
            const [, y, mo, d, hh, mm, ss, ms, text] = m;
            return [{ at: new Date(Number(y), Number(mo) - 1, Number(d), Number(hh), Number(mm), Number(ss), Number(ms)).getTime(), text }];
        });
}

// Windows only: the host gives the Sidecar window its own AppUserModelID when it builds it, and says so in the dev app's
// own log (src-tauri/src/sidecar.rs). The log is $ARC_DEV_DATA_DIR/data/waveapp.log, set by final-verify.mjs for the app it
// starts; with it unset this fails rather than read the person's own dev log
async function taskbarIdStep(rec, openedAt) {
    const what = `the host gives Sidecar its own taskbar identity: the dev app's waveapp.log says \`[sidecar] app id ${APP_ID}\` after the open`;
    if (process.platform !== "win32") {
        rec(`${what} (skipped: Windows only)`, true, "skipped: the AppUserModelID and the taskbar button are Windows only");
        return;
    }
    const dir = process.env.ARC_DEV_DATA_DIR;
    if (!dir) {
        rec(
            what,
            false,
            "ARC_DEV_DATA_DIR is not set, so there is no log of this dev app's own to read (scripts/cdp/final-verify.mjs sets it for the app it starts); the person's own dev log under %LOCALAPPDATA% is never read"
        );
        return;
    }
    const path = join(dir, "data", "waveapp.log");
    let after = [];
    let readError = null;
    // written from the main thread a moment after the window is built
    const wrote = await until(
        async () => {
            try {
                after = logLines(path).filter((l) => l.at >= openedAt);
                readError = null;
            } catch (e) {
                readError = String(e?.message ?? e);
                return false;
            }
            return after.some((l) => l.text.startsWith("[sidecar] app id "));
        },
        15_000,
        500
    );
    const idLines = after.filter((l) => l.text.startsWith("[sidecar] app id ")).map((l) => l.text);
    const troubles = after.filter((l) => /setting the window's app id|no window handle for the app id|no memory for the window's app id|making its \d+px icon failed|its icon has no frame/.test(l.text)).map((l) => l.text);
    rec(what, wrote && idLines.length >= 1 && idLines.every((l) => l === `[sidecar] app id ${APP_ID}`) && troubles.length === 0, {
        log: path,
        idLines,
        troubles,
        readError,
    });
}

// the page's own window calls (capabilities/sidecar.json) work: leave full screen (a reopened window may be in it) and, when
// the window opened maximized, leave that too, ask for 200x200, put the first size back, and maximize it again if it was.
// With two screens Sidecar opens maximized on the other one, and there set_size changes what the host reports (inner_size) but
// not the page's innerWidth and innerHeight, which stay at the maximized size: the size is only read once the window is
// unmaximized, and the maximized window is put back at the end, so the steps after see it as it opened. The page's innerWidth
// and innerHeight are logical px, read before any device override pins them, and read by polling (every 250 ms, up to 5 s)
// until two reads in a row agree, not after a fixed wait. Whether the host holds the 340x640 minimum against this call is
// recorded, not asserted: on Windows `min_inner_size` clamps a person dragging an edge and not a programmatic set_size (a
// live run read 200x207 back), so the minimum on a real drag is a hand check (docs/hand-checks.md)
async function windowCallsStep(side, rec) {
    const isMaximized = () => windowCall(side, "is_maximized");
    // the page's size has stopped changing: two reads 300 ms apart agree
    const sizeHolds = async () => {
        const a = await innerSize(side);
        await sleep(300);
        const b = await innerSize(side);
        return a.w === b.w && a.h === b.h;
    };
    // polls the page's size until `ok` holds for it and the last two polls read the same size, then reads it (what it reads
    // at the end of the 5 s when it never does is what the assertion judges)
    const settledSize = async (ok) => {
        let prev = null;
        await until(async () => {
            const s = await innerSize(side);
            const held = prev != null && prev.w === s.w && prev.h === s.h;
            prev = s;
            return held && ok(s);
        }, 5000);
        return innerSize(side);
    };
    const wasFullscreen = await isFullscreen(side);
    if (wasFullscreen) {
        await windowCall(side, "set_fullscreen", { value: false });
        await until(async () => !(await isFullscreen(side)), 5000);
        await sleep(700);
    }
    const wasMaximized = (await isMaximized()) === true;
    let leftMaximized = !wasMaximized;
    if (wasMaximized) {
        await windowCall(side, "toggle_maximize");
        leftMaximized = await until(async () => (await isMaximized()) === false && (await sizeHolds()), 5000);
    }
    const first = await innerSize(side);
    // a window already at the minimum cannot get smaller where the host clamps
    const atMin = first.w <= MIN_WINDOW.w && first.h <= MIN_WINDOW.h;
    await setLogicalSize(side, 200, 200);
    const small = await settledSize((s) => atMin || s.w !== first.w || s.h !== first.h);
    // what the host itself reports (physical px) beside the page's logical read
    const smallPhysical = await windowCall(side, "inner_size");
    const dpr = await side.ev("window.devicePixelRatio");
    await setLogicalSize(side, first.w, first.h);
    const back = await settledSize((s) => Math.abs(s.w - first.w) <= 2 && Math.abs(s.h - first.h) <= 2);
    let maximizedAgain = false;
    if (wasMaximized) {
        await windowCall(side, "toggle_maximize");
        maximizedAgain = await until(async () => (await isMaximized()) === true && (await sizeHolds()), 5000);
    }
    const resized = atMin || small.w < first.w || small.h < first.h;
    const restored = Math.abs(back.w - first.w) <= 2 && Math.abs(back.h - first.h) <= 2;
    rec("the page's own window calls work: it is out of full screen, set_size changes the window's size, and the first size comes back", (await isFullscreen(side)) === false && resized && restored, {
        wasFullscreen,
        wasMaximized,
        leftMaximized,
        maximizedAgain,
        first,
        asked: { w: 200, h: 200 },
        small,
        smallPhysical,
        dpr,
        restored: back,
        hostClampedToMinimum: small.w >= MIN_WINDOW.w && small.h >= MIN_WINDOW.h,
    });
}

// ---- the states both forms draw ---------------------------------------------------------------------------------------
//
// Each takes `env`: { h, ctx, side, rec, shot, form, id, board }, where form is "full" or "small", id "F" or "S" (the step's
// first word) and board the prototype's board. The shot is named after the step.

const stepName = (env, step) => `${env.id}-${step}`;
const shotName = (env, step) => `${env.id.toLowerCase()}-${step}`;
const boardOf = (env) => (env.form === "full" ? "Full.dc.html" : "Small.dc.html");

// F-calm, S-calm (first state of each board): nothing waits
async function calmStep(env) {
    const { h, ctx, side, rec, shot } = env;
    await applyState(h, ctx, "calm");
    const settled = await settleState(side, "calm", env.form);
    const got = await readDash(side);
    await shot(side, shotName(env, "calm"));
    // the list's place, for F-ask: a card arriving on the left must not move or resize it
    if (env.form === "full") ctx.calmList = got.list?.rect ?? null;
    rec(
        `${stepName(env, "calm")} (board ${boardOf(env)}, first state): nothing waits: the number reads 0 in muted beside \`need you\`, no card, no \`All clear\`, \`1 can wait\` and the counts under it, no alert frame, nothing pings, no key hints, and the parked and asleep agents have no line`,
        settled &&
            shapeOk("calm", got, env.form) &&
            got.coreWord === "need you" &&
            got.needs.length === 0 &&
            !/All clear/i.test(got.dashText) &&
            got.canWait?.n === 1 &&
            got.canWait.text === "1 can wait" &&
            noShadow(got.frameShadow) &&
            got.pingCount === 0 &&
            got.footer === false &&
            !/\bEnter\b|\bF11\b|[↑↓]/.test(got.dashText) &&
            /^2 working · 1 for review · 3 idle/.test(got.bottom?.counts ?? "") &&
            /^5h.*Week/.test(got.bottom?.usage ?? "") &&
            !got.agents.some((a) => PARKED_IDS.includes(a.id)) &&
            got.band == null,
        {
            state: got.state,
            frame: got.frame,
            shadow: got.frameShadow,
            core: got.core,
            word: got.coreWord,
            canWait: got.canWait,
            bottom: got.bottom,
            pingCount: got.pingCount,
            footer: got.footer,
            agents: got.agents.map((a) => `${a.id}:${a.state}`),
            needs: got.needs.map((n) => n.key),
        }
    );
}

// F-ask, S-ask (second state of each board): one agent asks
async function askStep(env) {
    const { h, ctx, side, rec, shot } = env;
    await applyState(h, ctx, "ask");
    const settled = await settleState(side, "ask", env.form);
    const got = await readDash(side);
    await shot(side, shotName(env, "ask"));
    const c = card(got, NEED.ask);
    const first = got.agents[0];
    const calm = ctx.calmList;
    // the full form's list does not move when a card arrives on the left: its left edge and width are F-calm's
    const listSteady =
        env.form !== "full" ||
        (calm != null && got.list?.rect != null && Math.abs(got.list.rect.left - calm.left) < 0.5 && Math.abs(got.list.rect.width - calm.width) < 0.5);
    rec(
        `${stepName(env, "ask")} (board ${boardOf(env)}, second state): one agent asks: the number reads 1 in warning beside \`needs you\`, its card has both options (1 ${ASK_OPTIONS[0]}, 2 ${ASK_OPTIONS[1]}) on the warning border, its line is the first of the list as \`asks you\`${env.form === "full" ? ", and the list's left edge and width are F-calm's" : ""}`,
        settled &&
            shapeOk("ask", got, env.form) &&
            got.coreWord === "needs you" &&
            c?.text === ASK_QUESTION &&
            c.kind === "ask" &&
            same(c.buttons.map((b) => b.text), optionTexts(ASK_OPTIONS)) &&
            c.warnBorder === true &&
            c.tinted === true &&
            c.ping === true &&
            first?.id === ASK_ID &&
            first.state === "asks you" &&
            first.tone === "warning" &&
            first.ping === true &&
            listSteady,
        {
            state: got.state,
            core: got.core,
            word: got.coreWord,
            card: c && { key: c.key, text: c.text, buttons: c.buttons, warnBorder: c.warnBorder, tinted: c.tinted, ping: c.ping },
            first: first && { id: first.id, state: first.state, tone: first.tone, ping: first.ping },
            list: got.list?.rect,
            calmList: calm,
            listSteady,
        }
    );
}

// F-many: two asks, a gate and a question, oldest first, the number 4
async function manyStep(env) {
    const { h, ctx, side, rec, shot } = env;
    await applyState(h, ctx, "many");
    const settled = await settleState(side, "many", env.form);
    const got = await readDash(side);
    await shot(side, shotName(env, "many"));
    rec(
        `${stepName(env, "many")}: two asks, a gate and a question wait: the number reads 4 beside \`need you\` and the cards are the ask, the multi-select ask, the gate and the question, oldest first; the question row reads \`${QUESTION_ROW}\`, the answerable ask lists its options, and the agent with the question stands with the asking ones as \`asks you\``,
        settled &&
            shapeOk("many", got, env.form) &&
            got.coreWord === "need you" &&
            same(got.needs.map((n) => n.kind), ["ask", "ask", "jarvis", "question"]) &&
            same(got.needs.map((n) => n.label), ["Asks you", "Asks you", "Gate to approve", "Question"]) &&
            card(got, NEED.ask)?.text === ASK_QUESTION &&
            same(card(got, NEED.ask).buttons.map((b) => b.text), optionTexts(ASK_OPTIONS)) &&
            card(got, NEED.question)?.text === QUESTION_ROW &&
            line(got, QUESTION_ID)?.state === "asks you" &&
            line(got, QUESTION_ID).ping === true &&
            // 2 asks and the question ping; the gate is waited on too (a Jarvis item pings), but it has no agent
            got.needs.every((n) => n.ping === true) &&
            [WORK_ID, WORK2_ID, DONE_ID].every((id) => line(got, id)?.ping === false),
        {
            core: got.core,
            cards: got.needs.map((n) => `${n.key} ${n.label}${n.ping ? " ~" : ""}`),
            lines: got.agents.map((a) => `${a.id}:${a.state}${a.ping ? " ~" : ""}`),
        }
    );
}

// F-long: a question of about 400 characters fits the left side and its options can be reached
async function longStep(env) {
    const { h, ctx, side, rec, shot } = env;
    await applyState(h, ctx, "long");
    const settled = await settleState(side, "long", env.form);
    const got = await readDash(side);
    const c = card(got, NEED.ask);
    // the last option scrolled into view in the left's scroll area, and what a click at its centre would hit
    const reach = await side.ev(`(() => {
        const scroll = document.querySelector("[data-sidecar-scroll]");
        const card = document.querySelector(${JSON.stringify(needSel(NEED.ask))});
        if (scroll == null || card == null) return null;
        const text = card.querySelector("[data-need-text]");
        const lh = parseFloat(getComputedStyle(text).lineHeight);
        const buttons = [...card.querySelectorAll("[data-need-act]")];
        const last = buttons.at(-1);
        last?.scrollIntoView({ block: "nearest" });
        const b = last?.getBoundingClientRect();
        const s = scroll.getBoundingClientRect();
        const c = card.getBoundingClientRect();
        const hit = b == null ? null : document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
        return {
            lines: Math.round(text.getBoundingClientRect().height / lh),
            buttons: buttons.length,
            inside: b != null && b.top >= s.top - 1 && b.bottom <= s.bottom + 1 && b.left >= s.left - 1 && b.right <= s.right + 1,
            hit: hit != null && last.contains(hit),
            cardInside: c.left >= s.left - 1 && c.right <= s.right + 1,
            scrollSideways: scroll.scrollWidth > scroll.clientWidth + 1,
        };
    })()`);
    await shot(side, shotName(env, "long"));
    rec(
        `${stepName(env, "long")}: a question of about 400 characters (${LONG_QUESTION.length}) fits the left side: the card stays inside its scroll area with no sideways scroll, the text is set at 22 px and cut at 6 lines with the whole of it in its title, and the last option scrolls into view and takes a click`,
        settled &&
            LONG_QUESTION.length >= 380 &&
            LONG_QUESTION.length <= 420 &&
            shapeOk("long", got, env.form) &&
            c?.title === LONG_QUESTION &&
            Math.abs((c.textSize ?? 0) - 22) <= 1 &&
            c.textClamp === "6" &&
            same(c.buttons.map((b) => b.text), optionTexts(LONG_OPTIONS)) &&
            reach != null &&
            reach.lines <= 6 &&
            reach.buttons === LONG_OPTIONS.length &&
            reach.inside &&
            reach.hit &&
            reach.cardInside &&
            reach.scrollSideways === false &&
            got.overflowX === false,
        { length: LONG_QUESTION.length, title: c?.title?.length, size: c?.textSize, clamp: c?.textClamp, buttons: c?.buttons, reach, overflowX: got.overflowX }
    );
}

// F-slow, S-slow: a click on `can wait` opens the slow items under the urgent ones, the number unchanged; a second click
// closes them
async function slowStep(env) {
    const { h, ctx, side, rec, shot } = env;
    await applyState(h, ctx, "many");
    const settled = await settleState(side, "many", env.form);
    const before = await readDash(side);
    await clickIn(side, "[data-sidecar-canwait]");
    const opened = await waitFor(side.ev, `${countOf('[data-need-slow="true"]')} === 1`, 4000);
    await sleep(700);
    const open = await readDash(side);
    await shot(side, shotName(env, "slow"));
    await clickIn(side, "[data-sidecar-canwait]");
    const closed = await waitFor(side.ev, `${countOf("[data-need-slow]")} === 0`, 4000);
    await sleep(300);
    const after = await readDash(side);
    const slow = card(open, NEED.slow);
    const urgentKeys = STATES.many.needs;
    rec(
        `${stepName(env, "slow")}: a click on \`1 can wait\` opens the slow item under the urgent ones with the number unchanged (4), as a quiet card (the plain border, no tint, no ping), and a second click closes it`,
        settled &&
            opened &&
            closed &&
            before.canWait?.expanded === "false" &&
            open.canWait?.expanded === "true" &&
            same(open.needs.map((n) => n.key), [...urgentKeys, NEED.slow]) &&
            open.core?.n === before.core?.n &&
            open.core?.n === String(urgentKeys.length) &&
            slow?.slow === true &&
            slow.label === "Due" &&
            slow.ping === false &&
            slow.tinted === false &&
            slow.quietBorder === true &&
            slow.warnBorder === false &&
            slow.errorBorder === false &&
            same(after.needs.map((n) => n.key), urgentKeys) &&
            after.canWait?.expanded === "false" &&
            after.core?.n === before.core?.n,
        {
            before: { core: before.core?.n, expanded: before.canWait?.expanded, cards: before.needs.length },
            open: { core: open.core?.n, expanded: open.canWait?.expanded, cards: open.needs.map((n) => n.key), slow: slow && { label: slow.label, ping: slow.ping, tinted: slow.tinted, quietBorder: slow.quietBorder } },
            after: { core: after.core?.n, expanded: after.canWait?.expanded, cards: after.needs.length },
        }
    );
}

// ---- the strain band (F-strain) ---------------------------------------------------------------------------------------

// the band on the left (the first thing in its scroll area, above the cards), with the heavy jobs, and the title bar's
// figures: the finding, RAM and CPU readings, Stop asked and cancelled, Stop, Sleep, the ×, back in red, stepping down. The
// number is the same throughout: the band is not in it.
async function strainSteps(env) {
    const { h, ctx, side, rec, shot } = env;
    await applyState(h, ctx, "many");
    await settleState(side, "many", "full");
    const number = String(STATES.many.needs.length);

    // a strained machine whose heaviest agents are not read yet: the amber band says it is finding them
    await setSeams(h, { machine: MACHINE_AMBER, heavy: { consumers: consumersOf([]) } });
    await refresh(h);
    const finding = await waitFor(side.ev, has('[data-sidecar-band][data-level="amber"] [data-sidecar-band-finding]'), 10_000);
    let got = await readBand(side);
    await shot(side, "f-strain-finding");
    rec(
        "F-strain (finding): with the memory pressure high and no heaviest agent read yet, the amber band says `Finding the heaviest agents…`, and the number stays 4",
        finding && got.band?.level === "amber" && got.band.finding === "Finding the heaviest agents…" && got.band.rows.length === 0 && got.core === number,
        { band: got.band, core: got.core }
    );

    // the readings come in: three rows by RAM, heaviest first, each with its process and Stop and Sleep; the readout is amber;
    // the two of them the list has a line for say their weight there
    await setSeams(h, { heavy: heavyFixture() });
    await refresh(h);
    const rowsShown = await waitFor(side.ev, `${countOf("[data-sidecar-heavy]")} === 3`, 10_000);
    got = await readBand(side);
    const dash = await readDash(side);
    await shot(side, "f-strain-ram");
    const ids = got.band?.rows.map((r) => r.id) ?? [];
    const heavyLines = dash.agents.filter((a) => a.heavy != null).map((a) => a.id);
    rec(
        "F-strain (RAM): the readings fill the band: 3 rows by RAM (3.2 GB, 1.9 GB, 420 MB), each with its heaviest process, Stop and Sleep agent, the third the idle agent the list has no line for, the two agents the list holds say their weight under their name, the title bar's RAM figure is amber, and the number stays 4",
        rowsShown &&
            !dash.agents.some((a) => a.id === PARKED_ID) &&
            got.band?.level === "amber" &&
            got.band.finding == null &&
            same(ids, HEAVY_BY_RAM) &&
            got.band.rows.every((r) => r.stop && r.sleep && r.process != null) &&
            /3\.2 GB/.test(got.band.rows[0].text) &&
            got.band.rows[0].process.includes("node vite dev") &&
            /420 MB/.test(got.band.rows[2].text) &&
            same([...heavyLines].sort(), [ASK_ID, WORK_ID].sort()) &&
            got.ramTone === "amber" &&
            got.cpuTone === "normal" &&
            /2\.1 GB/.test(got.machine ?? "") &&
            got.core === number,
        { ids, want: HEAVY_BY_RAM, heavyLines, rows: got.band?.rows, ramTone: got.ramTone, cpuTone: got.cpuTone, machine: got.machine, core: got.core }
    );

    // the CPU over 90% for 2 minutes (27 readings 5 s apart, fed in one go) with the memory fine: the band says so, the CPU
    // figure is amber and the rows are the CPU's, in the CPU's order
    await feedCpu(h);
    const cpuSaid = await waitFor(side.ev, `(document.querySelector("[data-sidecar-band-why]")?.textContent ?? "").includes("CPU over 90% for 2 min")`, 10_000);
    const cpuRows = await waitFor(side.ev, `JSON.stringify([...document.querySelectorAll("[data-sidecar-heavy]")].map((r) => r.dataset.sidecarHeavy)) === ${JSON.stringify(JSON.stringify(HEAVY_BY_CPU))}`, 10_000);
    got = await readBand(side);
    await shot(side, "f-strain-cpu");
    rec(
        "F-strain (CPU): the CPU over 90% for 2 minutes keeps the amber band up and says `CPU over 90% for 2 min`; the CPU figure turns amber, the memory one goes back to normal, the rows are the CPU's (80%, 55%, 20%), and the number stays 4",
        cpuSaid &&
            cpuRows &&
            got.band?.level === "amber" &&
            got.cpuTone === "amber" &&
            got.ramTone === "normal" &&
            got.band.rows.length === 3 &&
            /80%/.test(got.band.rows[0].text) &&
            /20%/.test(got.band.rows[2].text) &&
            got.band.rows.every((r) => r.stop && r.sleep) &&
            got.core === number,
        { cpuSaid, cpuRows, why: got.band?.why, rows: got.band?.rows, ramTone: got.ramTone, cpuTone: got.cpuTone, machine: got.machine, core: got.core }
    );

    // Stop asks in place, on the row, about the row's process; Cancel puts the buttons back and sends nothing
    const stopId = HEAVY_BY_CPU[0];
    const stopPid = HEAVY.find((x) => x.id === stopId).cpuPid;
    const beforeAsk = await actCount(h);
    await clickIn(side, `${rowSel(stopId)} [data-sidecar-heavy-stop]`);
    const asked = await waitFor(side.ev, has(`${rowSel(stopId)} [data-sidecar-confirm]`), 3000);
    const confirmText = (await side.ev(`document.querySelector(${JSON.stringify(`${rowSel(stopId)} [data-sidecar-confirm]`)})?.textContent ?? ""`)) ?? "";
    await shot(side, "f-strain-stop-asked");
    await clickIn(side, `${rowSel(stopId)} [data-sidecar-confirm-cancel]`);
    const cancelled = await waitFor(side.ev, `!${has(`${rowSel(stopId)} [data-sidecar-confirm]`)} && ${has(`${rowSel(stopId)} [data-sidecar-heavy-stop]`)}`, 3000);
    await sleep(600);
    const strays = await actsSince(h, beforeAsk);
    rec(
        "F-strain (Stop asked, cancelled): Stop asks in place (`Stop <command>? … the agent keeps running.` with Stop and Cancel) and Cancel puts the row's buttons back with no act sent",
        asked && confirmText.includes("go test ./feed/...") && confirmText.includes("build ends; the agent keeps running") && cancelled && strays.length === 0,
        { asked, confirmText, cancelled, strays }
    );

    // Stop → Stop: the act names the row's process, the bridge does not run it (a fixture) and says so on the row
    const beforeStop = await actCount(h);
    await clickIn(side, `${rowSel(stopId)} [data-sidecar-heavy-stop]`);
    await waitFor(side.ev, has(`${rowSel(stopId)} [data-sidecar-confirm]`), 3000);
    await clickIn(side, `${rowSel(stopId)} [data-sidecar-confirm-stop]`);
    let stopActs = [];
    await until(async () => (stopActs = await actsSince(h, beforeStop)).length > 0, 5000);
    const stopNoted = await waitFor(side.ev, `(document.querySelector(${JSON.stringify(`${rowSel(stopId)} [data-sidecar-heavy-note]`)})?.textContent ?? "") === ${JSON.stringify(NOT_RUN)}`, 5000);
    got = await readBand(side);
    await shot(side, "f-strain-stop");
    rec(
        `F-strain (Stop): confirming Stop sends one stop act for the row's process and the row says \`${NOT_RUN}\`, the confirm gone`,
        stopActs.length === 1 &&
            stopActs[0]?.kind === "stop" &&
            stopActs[0].id === stopId &&
            stopActs[0].pid === stopPid &&
            stopNoted &&
            got.band?.rows.find((r) => r.id === stopId)?.confirm === false,
        { acts: stopActs, wantPid: stopPid, noted: stopNoted, row: got.band?.rows.find((r) => r.id === stopId) }
    );

    // Sleep agent on another row: a sleep act for it and the same note
    const sleepId = HEAVY_BY_CPU[1];
    const beforeSleep = await actCount(h);
    await clickIn(side, `${rowSel(sleepId)} [data-sidecar-heavy-sleep]`);
    let sleepActs = [];
    await until(async () => (sleepActs = await actsSince(h, beforeSleep)).length > 0, 5000);
    const sleepNoted = await waitFor(side.ev, `(document.querySelector(${JSON.stringify(`${rowSel(sleepId)} [data-sidecar-heavy-note]`)})?.textContent ?? "") === ${JSON.stringify(NOT_RUN)}`, 5000);
    await shot(side, "f-strain-sleep");
    rec(
        `F-strain (Sleep): Sleep agent on a row sends one sleep act for that agent and the row says \`${NOT_RUN}\``,
        sleepActs.length === 1 && sleepActs[0]?.kind === "sleep" && sleepActs[0].id === sleepId && sleepNoted,
        { acts: sleepActs, noted: sleepNoted }
    );

    // the × hides the band until its level changes: it stays hidden through a rebuild, the readout stays amber
    await clickIn(side, "[data-sidecar-band-close]");
    const hid = await waitFor(side.ev, `!${has("[data-sidecar-band]")}`, 3000);
    await refresh(h);
    await sleep(1500);
    const stillHidden = await side.ev(`!${has("[data-sidecar-band]")}`);
    got = await readBand(side);
    await shot(side, "f-strain-hidden");
    rec(
        "F-strain (×): the × hides the band, and it stays hidden through the next reading while the level is the same; the title bar's CPU figure stays amber and the number stays 4",
        hid && stillHidden === true && got.band == null && got.cpuTone === "amber" && got.core === number,
        { hid, stillHidden, cpuTone: got.cpuTone, core: got.core }
    );

    // the pressure turns critical: the level changed, so the band is back, red, saying what is coming and naming the OS
    await setSeams(h, { machine: MACHINE_RED });
    await refresh(h);
    const red = await waitFor(side.ev, has('[data-sidecar-band][data-level="red"]'), 10_000);
    await waitFor(side.ev, `${countOf("[data-sidecar-heavy]")} === 3`, 5000);
    got = await readBand(side);
    await shot(side, "f-strain-red");
    rec(
        `F-strain (back in red): critical memory pressure shows the band again, red: \`The machine is about to run out of memory\`, \`RAM critical (0.6 GB free, swap 9.2 GB)\` and \`${OS_NAME} may start killing processes\`, the RAM figure red, the rows by RAM, the number still 4`,
        red &&
            got.band?.level === "red" &&
            got.band.title === "The machine is about to run out of memory" &&
            got.band.why.includes("RAM critical (0.6 GB free, swap 9.2 GB)") &&
            got.band.why.includes(`${OS_NAME} may start killing processes`) &&
            got.ramTone === "red" &&
            same(got.band.rows.map((r) => r.id), HEAVY_BY_RAM) &&
            got.core === number,
        { title: got.band?.title, why: got.band?.why, ramTone: got.ramTone, rows: got.band?.rows.map((r) => r.id), machine: got.machine, core: got.core }
    );

    // back to normal at 20% CPU: the band holds 30 s, steps down to amber, holds 30 s more and clears. A reading is taken
    // every 2.5 s here rather than waiting for the bridge's 5 s poll, so the hold is the only wait.
    await setSeams(h, { machine: MACHINE_CALM });
    const t0 = Date.now();
    await refresh(h);
    let first = "not read";
    let firstRead = false;
    let amberAfter = null;
    let goneAfter = null;
    let coreMoved = false;
    while (Date.now() - t0 < 100_000) {
        const level = await side.ev(BAND_LEVEL);
        if (!firstRead) {
            first = level;
            firstRead = true;
        }
        if ((await side.ev(`document.querySelector("[data-sidecar-core]")?.textContent?.trim() ?? null`)) !== number) coreMoved = true;
        if (level === "amber" && amberAfter == null) {
            amberAfter = Date.now() - t0;
            await shot(side, "f-strain-steps-down");
        }
        if (level == null && amberAfter != null) {
            goneAfter = Date.now() - t0;
            break;
        }
        await sleep(2500);
        await refresh(h);
    }
    await sleep(500);
    got = await readBand(side);
    await shot(side, "f-strain-clear");
    rec(
        "F-strain (stepping down): back to a calm machine the red band holds, steps down to amber after 30 s, and clears 30 s after that, with both figures normal again and the number 4 the whole way",
        first === "red" && amberAfter != null && amberAfter >= 29_000 && goneAfter != null && goneAfter >= 59_000 && got.band == null && got.ramTone === "normal" && got.cpuTone === "normal" && !coreMoved && got.core === number,
        { first, amberAfterMs: amberAfter, goneAfterMs: goneAfter, ramTone: got.ramTone, cpuTone: got.cpuTone, coreMoved, core: got.core }
    );
}

// ---- keys (F-keys, S-keys) --------------------------------------------------------------------------------------------

// the row the selection is on: `needs:<card key>` or `agents:<agent id>`, null with none
const SELECTED_READ = `(() => {
    const e = document.querySelector('[data-selected="true"]');
    if (e == null) return null;
    if (e.dataset.sidecarNeed != null) return "needs:" + e.dataset.sidecarNeed;
    if (e.dataset.sidecarAgent != null) return "agents:" + e.dataset.sidecarAgent;
    return "other";
})()`;

// Real key events: ArrowDown walks the cards (oldest first) and then the agents, ArrowUp walks back, and left and right do
// nothing; a digit answers the selected ask with its key, after which the card is quiet and the number one less; Enter opens
// (a Jarvis card, and an agent's line). The page is reloaded first: a fresh dashboard has no selection to start from.
async function keysStep(env) {
    const { h, ctx, side, rec, shot } = env;
    await applyState(h, ctx, "many");
    const reload = await reloadPage(env);
    const settled = await settleState(side, "many", env.form);
    const cards = STATES.many.needs;
    const lines = STATES.many.list;
    const selected = () => side.ev(SELECTED_READ);
    const key = async (k) => {
        await press(side, k);
        await sleep(250);
        return selected();
    };
    const at = (area, id) => `${area}:${id}`;

    // the walk: nothing selected at first, down takes the first card, left and right change nothing, down walks the cards,
    // then the first agent, and up comes back
    const none = await selected();
    const markWalk = await actCount(h);
    const first = await key("ArrowDown");
    const onLeft = await key("ArrowLeft");
    const onRight = await key("ArrowRight");
    await key("ArrowDown");
    await key("ArrowDown");
    const lastCard = await key("ArrowDown");
    const firstAgent = await key("ArrowDown");
    const onAgent = await readDash(side);
    const picked = onAgent.agents.filter((a) => a.selected);
    const backToCard = await key("ArrowUp");
    await key("ArrowUp");
    await key("ArrowUp");
    const top = await key("ArrowUp");
    const walkActs = await actsSince(h, markWalk);
    await shot(side, shotName(env, "keys"));

    // a digit answers the selected ask. The agents are fixtures, so the answer's RPC fails at once and answerAgentAsk takes
    // the ask's Sent mark back with it: the card says Sent only as long as that call takes. The call fails late here, as an
    // agent slow to answer would, so the mark outlives the bridge's snapshot slot; the unmark and its toast still follow.
    const markAnswer = await actCount(h);
    await h.ev(`(() => {
        const c = window.TabRpcClient;
        window.__answerStub = { own: Object.prototype.hasOwnProperty.call(c, "wshRpcCall"), orig: c.wshRpcCall };
        c.wshRpcCall = function (cmd, ...rest) {
            if (cmd === "answeragent") return new Promise((_, reject) => setTimeout(() => reject(new Error("fixture agent: no answer")), ${ANSWER_FAILS_AFTER_MS}));
            return window.__answerStub.orig.call(this, cmd, ...rest);
        };
    })()`);
    let answered = [];
    let sentShown = false;
    let sent = null;
    let afterAnswer = null;
    try {
        await press(side, "1");
        await until(async () => (answered = await actsSince(h, markAnswer)).length > 0, 5000);
        sentShown = await waitFor(side.ev, `(document.querySelector(${JSON.stringify(needSel(NEED.ask))})?.textContent ?? "").includes("Sent")`, 5000);
        sent = await readDash(side);
        afterAnswer = await selected();
    } finally {
        await h.ev(`(() => {
            const s = window.__answerStub;
            if (!s) return;
            if (s.own) window.TabRpcClient.wshRpcCall = s.orig;
            else delete window.TabRpcClient.wshRpcCall;
            delete window.__answerStub;
        })()`);
    }
    const sentCard = sent == null ? null : card(sent, NEED.ask);

    // Enter on a Jarvis card sends `need`; on an agent's line `open`. Both raise the main window, which goes back to the
    // Cockpit after.
    await key("ArrowDown");
    const toGate = await key("ArrowDown");
    const markGate = await actCount(h);
    await press(side, "Enter");
    let gateActs = [];
    await until(async () => (gateActs = await actsSince(h, markGate)).length > 0, 5000);
    await h.goto("cockpit");
    await key("ArrowDown");
    const toAgent = await key("ArrowDown");
    const markAgent = await actCount(h);
    await press(side, "Enter");
    let agentActs = [];
    await until(async () => (agentActs = await actsSince(h, markAgent)).length > 0, 5000);
    await h.goto("cockpit");

    rec(
        `${stepName(env, "keys")}: real key events walk the ${cards.length} cards and then the agents and back (the selected line's name wraps whole, the others stay cut to one line), left and right do nothing and send nothing; 1 answers the selected ask (\`{answer, option: 0}\` naming its ask) after which its card says Sent, is quiet (no tint, no ping) and the number is one less (${cards.length - 1}), with its line \`answered\`; Enter on the gate sends \`{need, key}\` and on an agent's line \`{open, id}\``,
        settled &&
            none === null &&
            first === at("needs", cards[0]) &&
            onLeft === first &&
            onRight === first &&
            lastCard === at("needs", cards.at(-1)) &&
            firstAgent === at("agents", lines[0]) &&
            picked.length === 1 &&
            picked[0].nameWraps &&
            onAgent.agents.every((a) => a.selected || !a.nameWraps) &&
            backToCard === at("needs", cards.at(-1)) &&
            top === at("needs", cards[0]) &&
            walkActs.length === 0 &&
            answered.length === 1 &&
            answered[0]?.kind === "answer" &&
            answered[0].id === ASK_ID &&
            answered[0].option === 0 &&
            answered[0].key === askIdOf(ASK_ID, `${ctx.tag}${ctx.epoch}`) &&
            sentShown &&
            sentCard != null &&
            sentCard.ping === false &&
            sentCard.tinted === false &&
            sentCard.quietBorder === true &&
            sent.core?.n === String(cards.length - 1) &&
            afterAnswer === at("needs", cards[0]) &&
            line(sent, ASK_ID)?.state === "answered" &&
            line(sent, ASK_ID).tone === "muted" &&
            line(sent, ASK_ID).ping === false &&
            toGate === at("needs", NEED.gate) &&
            gateActs.length === 1 &&
            gateActs[0]?.kind === "need" &&
            gateActs[0].key === NEED.gate &&
            toAgent === at("agents", lines[0]) &&
            agentActs.length === 1 &&
            agentActs[0]?.kind === "open" &&
            agentActs[0].id === lines[0],
        {
            none,
            walk: { first, onLeft, onRight, lastCard, firstAgent, backToCard, top, acts: walkActs },
            answered,
            sentShown,
            sent: sentCard && { ping: sentCard.ping, tinted: sentCard.tinted, quietBorder: sentCard.quietBorder, core: sent.core?.n, line: line(sent, ASK_ID)?.state },
            afterAnswer,
            toGate,
            gateActs,
            toAgent,
            agentActs,
            ...reloadNote(reload),
        }
    );
    // the answer was taken back (the stub's failure), and the ask is asked again: later steps use an ask of their own
    ctx.epoch += 1;
}

// ---- runs (F-run, S-run, F-worker, F-elsewhere) -----------------------------------------------------------------------

// F-run, S-run: a lead idle for 40 minutes stands with the working agents as `run · 7 of 9` with nine segments and the run's
// title on hover; its two working workers have no line and still count in `working`
async function runStep(env) {
    const { h, ctx, side, rec, shot } = env;
    await applyState(h, ctx, "run");
    const settled = await settleState(side, "run", env.form);
    const got = await readDash(side);
    await shot(side, shotName(env, "run"));
    const lead = line(got, LEAD_ID);
    const stateOk = lead != null && lead.state === "run · 7 of 9" && /^1h \d+m$/.test(lead.age ?? "");
    // the full form names each state once, over its group (Working 2: the lead and the working agent), and a line keeps
    // only what it adds: the lead its `run · 7 of 9`, the working agent nothing
    const working = got.agents.filter((a) => a.state === "working" || a.state.startsWith("run · ")).length;
    const groupsOk =
        env.form !== "full" ||
        (got.groups.length > 0 &&
            new Set(got.groups.map((g) => g.group)).size === got.groups.length &&
            got.groups.some((g) => g.group === "working" && g.text === `Working ${working}`) &&
            got.groups.reduce((n, g) => n + Number(g.text.match(/\d+$/)?.[0] ?? 0), 0) === got.agents.length &&
            lead?.shown === "run · 7 of 9" &&
            line(got, WORK_ID)?.shown == null);
    rec(
        `${stepName(env, "run")}: a lead idle for 40 minutes stands with the working agents as \`run · 7 of 9\` with the run's age (1h 34m), nine segments (7 done, the 8th on, 1 to do) and the run's title (\`${RUN_TITLE}\`) on hover; its two working workers have no line and still count in \`working\` (3), and the lead is not among them (4 idle); on the full form each state is a heading over its group (one heading a group, the counts adding up to the lines), the lead and the working agent under \`Working\`, the lead's line keeping \`run · 7 of 9\` and the working one no state word`,
        settled &&
            shapeOk("run", got, env.form) &&
            stateOk &&
            groupsOk &&
            lead.tone === "success" &&
            lead.ping === false &&
            lead.title === RUN_TITLE &&
            lead.run?.id === RUN_ID &&
            same(lead.run.segments, [...Array(7).fill("done"), "now", "todo"]) &&
            line(got, WORK_ID)?.state === "working" &&
            line(got, WA_ID) == null &&
            line(got, WB_ID) == null &&
            /^3 working · 1 for review · 4 idle/.test(got.bottom?.counts ?? "") &&
            got.runsElsewhere == null,
        {
            lead: lead && { state: lead.state, shown: lead.shown, age: lead.age, tone: lead.tone, title: lead.title, run: lead.run },
            lines: got.agents.map((a) => `${a.id}:${a.state}`),
            groups: got.groups,
            counts: got.bottom?.counts,
            runsElsewhere: got.runsElsewhere,
        }
    );
}

// F-worker: one of the run's workers asks and gets a line and a card, and loses the line once it works again
async function workerStep(env) {
    const { h, ctx, side, rec, shot } = env;
    await applyState(h, ctx, "worker");
    const settled = await settleState(side, "worker", env.form);
    const asking = await readDash(side);
    await shot(side, shotName(env, "worker"));
    await applyState(h, ctx, "run");
    const settledAfter = await settleState(side, "run", env.form);
    const works = await readDash(side);
    const wa = line(asking, WA_ID);
    const c = card(asking, NEED.worker);
    rec(
        `${stepName(env, "worker")}: a worker of the run asks: it gets a line (\`asks you\`, first of the list) and a card (its question, ${optionTexts(WORKER_OPTIONS).join(", ")}) with the number 1, the other worker still has none and the lead keeps its run line; once the worker works again its line and its card are gone and the number is 0`,
        settled &&
            settledAfter &&
            shapeOk("worker", asking, env.form) &&
            wa?.state === "asks you" &&
            wa.tone === "warning" &&
            wa.ping === true &&
            c?.text === WORKER_QUESTION &&
            same(c.buttons.map((b) => b.text), optionTexts(WORKER_OPTIONS)) &&
            line(asking, WB_ID) == null &&
            line(asking, LEAD_ID)?.state === "run · 7 of 9" &&
            shapeOk("run", works, env.form) &&
            line(works, WA_ID) == null &&
            card(works, NEED.worker) == null,
        {
            asking: { core: asking.core?.n, lines: asking.agents.map((a) => `${a.id}:${a.state}`), card: c && { text: c.text, buttons: c.buttons } },
            works: { core: works.core?.n, lines: works.agents.map((a) => `${a.id}:${a.state}`), cards: works.needs.map((n) => n.key) },
        }
    );
}

// F-elsewhere: a run with no lead in the roster is the `1 run` of the bottom text, and a click sends `{ kind: "run" }`
async function elsewhereStep(env) {
    const { h, ctx, side, rec, shot } = env;
    await applyState(h, ctx, "elsewhere");
    const settled = await settleState(side, "elsewhere", env.form);
    const waited = await waitFor(side.ev, has("[data-sidecar-runs-elsewhere]"), 5000);
    const got = await readDash(side);
    await shot(side, shotName(env, "elsewhere"));
    const mark = await actCount(h);
    await clickIn(side, "[data-sidecar-runs-elsewhere]");
    let acts = [];
    await until(async () => (acts = await actsSince(h, mark)).length > 0, 5000);
    // the click opened the runs in Jarvis in the main window: back on the Cockpit
    await h.goto("cockpit");
    rec(
        `${stepName(env, "elsewhere")}: a run whose lead is not in the roster reads \`1 run\` in the bottom text (no line for it in the list), and a click on it sends \`{ kind: "run" }\` with no run id`,
        settled &&
            waited &&
            shapeOk("elsewhere", got, env.form) &&
            got.runsElsewhere?.n === 1 &&
            got.runsElsewhere.text === "1 run" &&
            acts.length === 1 &&
            acts[0]?.kind === "run" &&
            acts[0].id === undefined,
        { runsElsewhere: got.runsElsewhere, lines: got.agents.map((a) => a.id), acts }
    );
}

// ---- failed (F-failed, S-failed) --------------------------------------------------------------------------------------

// F-failed, S-failed: a task of the run failed: the number and the frame in error, its card first, and the lead and the
// failed task's worker are `failed` in the list, the lead keeping its bar with the failed task's segment in error
async function failedStep(env) {
    const { h, ctx, side, rec, shot } = env;
    await applyState(h, ctx, "failed");
    const settled = await settleState(side, "failed", env.form);
    const got = await readDash(side);
    await shot(side, shotName(env, "failed"));
    const c = got.needs[0];
    const lead = line(got, LEAD_ID);
    const worker = line(got, WA_ID);
    rec(
        `${stepName(env, "failed")}: a task of the run failed: the number reads ${STATES.failed.needs.length} in error, the window has the error frame, the failed card is first (\`Task failed\`, the error border over its tint), and the run's lead and the failed task's worker both say \`failed\` in the error tone and stand first in the list, the lead keeping its bar with the 8th segment in error`,
        settled &&
            shapeOk("failed", got, env.form) &&
            !noShadow(got.frameShadow) &&
            c?.key === NEED.failed &&
            c.failed === true &&
            c.label === "Task failed" &&
            c.errorBorder === true &&
            c.tinted === true &&
            c.ping === true &&
            worker?.state === "failed" &&
            worker.tone === "error" &&
            worker.ping === true &&
            lead?.state === "failed" &&
            lead.tone === "error" &&
            lead.ping === true &&
            lead.run?.segments.length === 9 &&
            lead.run.segments[7] === "now-error" &&
            got.agents[0].id === WA_ID &&
            got.agents[1].id === LEAD_ID,
        {
            state: got.state,
            frame: got.frame,
            shadow: got.frameShadow,
            core: got.core,
            first: c && { key: c.key, label: c.label, failed: c.failed, tinted: c.tinted },
            lead: lead && { state: lead.state, tone: lead.tone, run: lead.run?.segments },
            worker: worker && { state: worker.state, tone: worker.tone },
            lines: got.agents.map((a) => `${a.id}:${a.state}`),
        }
    );
}

// ---- critical (F-critical, S-critical) --------------------------------------------------------------------------------

// F-critical, S-critical: RAM critical with the red frame, the band above the cards, the heavy agent's weight on its own line
// under its name (the third line in the small form, which has the state and age under the name), the bar's RAM in red
async function criticalStep(env) {
    const { h, ctx, side, rec, shot } = env;
    await applyState(h, ctx, "critical");
    const settled = await settleState(side, "critical", env.form);
    await waitFor(side.ev, `${countOf("[data-sidecar-heavy]")} === 1`, 8000);
    // a band that arrives after the first card and a heavy line after the first read: read once the line is drawn
    await waitFor(side.ev, has("[data-sidecar-heavy-line]"), 5000);
    const got = await readDash(side);
    await shot(side, shotName(env, "critical"));
    const heavy = line(got, WORK_ID);
    const first = got.needs[0];
    const under = heavy?.heavyRect != null && heavy.nameRect != null && heavy.heavyRect.top >= heavy.nameRect.bottom - 1;
    // the small form's line has the state and age under the name: the weight is the third
    const third = env.form === "small" ? under && heavy.stateRect != null && heavy.heavyRect.top >= heavy.stateRect.bottom - 1 : under;
    rec(
        `${stepName(env, "critical")}: RAM critical: the state is \`critical\` with the error frame, the red band is the first thing in the left side, above the cards, the heavy agent's line says \`3.2 GB · node vite dev\` ${env.form === "small" ? "as its third line (under its name and its state)" : "under its name"}, no other line has one, and the title bar's RAM figure is red`,
        settled &&
            shapeOk("critical", got, env.form) &&
            !noShadow(got.frameShadow) &&
            got.band?.level === "red" &&
            got.band.stop &&
            got.band.sleep &&
            first != null &&
            got.band.rect.bottom <= first.rect.top + 1 &&
            heavy?.heavy === "3.2 GB · node vite dev" &&
            third &&
            got.agents.filter((a) => a.heavy != null).length === 1 &&
            got.machine?.ram === "red",
        {
            state: got.state,
            frame: got.frame,
            shadow: got.frameShadow,
            band: got.band,
            firstCard: first && first.rect,
            heavy: heavy && { heavy: heavy.heavy, name: heavy.nameRect, state: heavy.stateRect, line: heavy.heavyRect },
            machine: got.machine,
        }
    );
}

// ---- overflow (F-overflow, S-overflow) --------------------------------------------------------------------------------

// F-overflow, S-overflow: 16 agents awake: every one has a line, the list scrolls, no `+N`; in the small form the number and
// the bottom text stay in view at both ends of the scroll (the full form's left side is not part of the list's scroll)
async function overflowStep(env) {
    const { h, ctx, side, rec, shot } = env;
    await applyState(h, ctx, "overflow");
    const settled = await settleState(side, "overflow", env.form);
    const got = await readDash(side);
    const scrollSel = env.form === "full" ? "[data-sidecar-list]" : "[data-sidecar-scroll]";
    const ends = await side.ev(`(async () => {
        const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
        const sc = document.querySelector(${JSON.stringify(scrollSel)});
        if (sc == null) return null;
        const rect = (el) => {
            const b = el?.getBoundingClientRect();
            return b == null ? null : { top: b.top, bottom: b.bottom, left: b.left, right: b.right };
        };
        const agents = [...document.querySelectorAll("[data-sidecar-agent]")];
        const view = () => ({
            core: rect(document.querySelector("[data-sidecar-core]")),
            bottom: rect(document.querySelector("[data-sidecar-bottom]")),
            first: rect(agents[0]),
            last: rect(agents.at(-1)),
            scroll: rect(sc),
            scrollTop: sc.scrollTop,
        });
        sc.scrollTop = 0;
        await frame();
        await frame();
        const top = view();
        sc.scrollTop = sc.scrollHeight;
        await frame();
        await frame();
        const end = view();
        sc.scrollTop = 0;
        return { top, end, max: sc.scrollHeight - sc.clientHeight, win: { w: window.innerWidth, h: window.innerHeight } };
    })()`);
    await shot(side, shotName(env, "overflow"));
    const inView = (v, win) => v.core != null && v.bottom != null && v.core.top >= 0 && v.core.bottom <= win.h && v.bottom.top >= 0 && v.bottom.bottom <= win.h + 0.5;
    const steady = ends != null && Math.abs(ends.top.core.top - ends.end.core.top) < 0.5 && Math.abs(ends.top.bottom.top - ends.end.bottom.top) < 0.5;
    rec(
        `${stepName(env, "overflow")}: ${OVERFLOW_COUNT} agents awake: every one has a line (the two parked ones none), the list scrolls to its last line, there is no \`+N\` and no more-line, and ${env.form === "small" ? "the number and the bottom text stay in view at both ends of the scroll" : "the number and the bottom text on the left do not move with it"}`,
        settled &&
            shapeOk("overflow", got, env.form) &&
            got.agents.length === OVERFLOW_COUNT &&
            got.agents.every((a) => a.name !== "" && a.state === "working") &&
            !/\+\d/.test(got.dashText) &&
            got.more == null &&
            /^16 working/.test(got.bottom?.counts ?? "") &&
            ends != null &&
            ends.max > 0 &&
            ends.top.scrollTop === 0 &&
            ends.end.scrollTop > 0 &&
            ends.end.last.bottom <= ends.end.scroll.bottom + 1 &&
            ends.top.first.top >= ends.top.scroll.top - 1 &&
            inView(ends.top, ends.win) &&
            inView(ends.end, ends.win) &&
            steady &&
            got.overflowX === false,
        { lines: got.agents.length, counts: got.bottom?.counts, more: got.more, ends, scrollSel }
    );
}

// ---- Resources (F-resources, S-resources, F-resources-ask, S-resources-ask) -------------------------------------------------

// where Resources stands and how it is laid out: three columns side by side in the full form, one stack in the small
const PANEL_READ = `(() => {
    const panel = document.querySelector('[data-sidecar-resources="panel"]');
    if (panel == null) return null;
    const rect = (el) => {
        const b = el?.getBoundingClientRect();
        return b == null ? null : { left: b.left, top: b.top, right: b.right, bottom: b.bottom, width: b.width, height: b.height };
    };
    const near = (a, b) => Math.abs(a - b) <= 1;
    const p = rect(panel);
    const body = rect(panel.parentElement);
    return {
        state: panel.dataset.state ?? null,
        wide: panel.dataset.wide ?? null,
        // a view switched to: it covers the whole body under the title bar
        fills: body != null && near(p.top, body.top) && near(p.bottom, body.bottom) && near(p.left, body.left) && near(p.right, body.right),
        cols: [...panel.querySelectorAll("[data-sidecar-resources-col]")].map((c) => ({ name: c.dataset.sidecarResourcesCol, ...rect(c) })),
        charts: rect(panel.querySelector("[data-sidecar-charts]")),
        firstRow: rect(panel.querySelector("[data-sidecar-resource]")),
        chartTitles: [...panel.querySelectorAll("[data-sidecar-chart]")].map((c) => c.dataset.sidecarChart),
        chartLines: panel.querySelectorAll("[data-sidecar-chart-line]").length,
        notices: [...panel.querySelectorAll("[data-sidecar-resources-notice]")].map((n) => n.dataset.sidecarResourcesNotice),
    };
})()`;
// the bar's CPU figure (the second bold figure of the machine button) and the CPU chart's, read in one go
const CPU_PAIR_READ = `(() => {
    const bars = [...(document.querySelector("[data-sidecar-machine]")?.querySelectorAll("b") ?? [])];
    return {
        bar: bars[1]?.textContent ?? null,
        chart: document.querySelector('[data-sidecar-chart="cpu"] b')?.textContent ?? null,
    };
})()`;
// Sidecar's own row of the Resources view: its figures (CPU, GPU, RAM)
const OWN_ROW_READ = `(() => {
    const row = document.querySelector('[data-sidecar-resource="sidecar"]');
    if (row == null) return null;
    const spans = [...row.querySelectorAll(":scope > div > span")];
    return {
        text: (row.textContent ?? "").replace(/\\s+/g, " ").trim(),
        cpu: spans.at(-3)?.textContent ?? null,
        ram: spans.at(-1)?.textContent ?? null,
        state: document.querySelector('[data-sidecar-resources="panel"]')?.dataset.state ?? null,
    };
})()`;
const RAM_FIGURE = /^\d+(\.\d+)? (MB|GB)$/;

// puts Resources away if a step left it open
async function closeResources(side) {
    if (await side.ev(has(PANEL))) {
        await clickIn(side, MACHINE_BUTTON);
        await waitFor(side.ev, `!${has(PANEL)}`, 3000);
    }
}

// F-resources, S-resources: closed at first, and the page has asked for no readings; a click on the bar's figures shows
// Resources (three columns side by side in the full form, stacked in the small one) with a chart line on Windows; the bar's CPU
// is the CPU chart's figure though the machine seam says 20%; a second click closes it and sends `open: false`
async function resourcesStep(env) {
    const { h, ctx, side, rec, shot } = env;
    const win = process.platform === "win32";
    const what = `${stepName(env, "resources")}: Resources is closed at first and no \`resources\` act was sent; a click on the title bar's figures shows it (${env.form === "full" ? "the charts, arcterm and the other apps as three columns side by side, each its own scroll" : "one stack: the charts, then arcterm's rows"}) covering the body, with ${win ? "a chart line within 15 s, " : ""}the bar's CPU equal to the CPU chart's figure though \`__sidecarMachine\` says 20%; a second click closes it and sends \`open: false\``;
    let detail = {};
    try {
        await applyState(h, ctx, "calm");
        // the page starts over with a log that begins at its hello: a page that never opened Resources has sent no act of it
        await h.ev("window.__sidecarActs = []");
        detail = reloadNote(await reloadPage(env));
        const settled = await settleState(side, "calm", env.form);
        await sleep(1500);
        const before = (await rawActs(h)).map((a) => a?.kind ?? "?");
        const mark = await actCount(h);
        const closedFirst = !(await side.ev(has(PANEL)));
        await clickIn(side, MACHINE_BUTTON);
        const opened = await waitFor(side.ev, has(PANEL), 5000);
        const chartLine = win ? await waitFor(side.ev, has("[data-sidecar-chart-line]"), CHART_WAIT_MS) : null;
        // the bar's CPU against the chart's, read together until a reading differs from the seam's 20%
        const reads = [];
        let proved = false;
        await until(
            async () => {
                const r = await side.ev(CPU_PAIR_READ);
                reads.push(r);
                if (r.chart == null || r.chart === "—") return false;
                proved = r.bar === r.chart && r.chart !== "20%";
                return proved;
            },
            CHART_WAIT_MS + 5000,
            1000
        );
        const read = await side.ev(PANEL_READ);
        const supported = read?.state !== "unsupported";
        const readings = reads.filter((r) => r.chart != null && r.chart !== "—");
        const allEqual = readings.every((r) => r.bar === r.chart);
        await shot(side, shotName(env, "resources"));
        await clickIn(side, MACHINE_BUTTON);
        const closed = await waitFor(side.ev, `!${has(PANEL)}`, 3000);
        await sleep(500);
        const acts = (await actsSince(h, mark)).filter((a) => a?.kind === "resources");
        const layoutOk =
            read != null &&
            read.fills === true &&
            (env.form === "full"
                ? read.wide === "true" &&
                  same(read.cols.map((c) => c.name), ["charts", "arcterm", "others"]) &&
                  read.cols.every((c, i) => Math.abs(c.top - read.cols[0].top) <= 1 && c.width > 80 && (i === 0 || c.left >= read.cols[i - 1].right - 1))
                : read.wide === "false" && read.cols.length === 0 && read.charts != null && read.firstRow != null && read.charts.bottom <= read.firstRow.top + 1) &&
            read.chartTitles.includes("cpu") &&
            read.chartTitles.includes("ram");
        detail = { ...detail, settled, before, closedFirst, opened, closed, platform: process.platform, chartLine: chartLine ?? "skipped: Windows only", read, readings: readings.slice(-3), proved, allEqual, acts };
        rec(
            what + (win ? "" : " (chart line wait skipped: Windows only)") + (supported ? "" : " (unsupported platform: the figures are not read)"),
            settled &&
                !before.includes("resources") &&
                closedFirst &&
                opened &&
                closed &&
                read != null &&
                read.fills === true &&
                // a platform whose processes are not read has one line in place of the columns and the stack
                (supported ? layoutOk : true) &&
                (win ? chartLine === true && read.chartLines >= 1 : true) &&
                (supported ? proved && allEqual : true) &&
                acts.length >= 2 &&
                acts[0].open === true &&
                acts.at(-1).open === false,
            detail
        );
    } catch (e) {
        rec(what, false, { ...detail, error: String(e?.message ?? e) });
    } finally {
        await closeResources(side).catch(() => {});
    }
}

// F-resources-ask, S-resources-ask: an ask arrives while Resources is open: Resources stays, a line above it says `1 needs you
// · <the agent>`, a digit answers nothing, and a click on the line goes back to the question
// F-usage, S-usage: the plan windows at the foot are bars with their percent, coloured as the app bar's meters (amber over
// 60%, red over 85%); with no reading, a dash and no bar. The readings come through window.__sidecarUsage.
const USAGE_READ = `[...document.querySelectorAll("[data-sidecar-meter]")].map((m) => {
    const fill = m.querySelector("[aria-hidden] > span");
    const track = m.querySelector("[aria-hidden]");
    return {
        label: m.dataset.sidecarMeter,
        text: (m.textContent ?? "").trim(),
        ratio: fill && track ? Math.round((fill.getBoundingClientRect().width / track.getBoundingClientRect().width) * 100) : null,
        fill: fill ? [...fill.classList].find((c) => /^bg-/.test(c)) ?? null : null,
    };
})`;

async function usageStep(env) {
    const { h, side, rec, shot } = env;
    const what = `${stepName(env, "usage")}: the 5h window at 30% and the week at 91% are bars: 5h about 30% full in the neutral fill reading \`30%\`, Week about 91% full in red reading \`91%\`; with no reading both show a dash and no bar`;
    let detail = {};
    try {
        await h.ev(`window.__sidecarUsage = { fiveHourPct: 30, weekPct: 91 }`);
        await refresh(h);
        const shown = await waitFor(side.ev, `document.querySelectorAll("[data-sidecar-meter] [aria-hidden]").length === 2`, 8000);
        const bars = await side.ev(USAGE_READ);
        await shot(side, "usage");
        await h.ev(`window.__sidecarUsage = {}`);
        await refresh(h);
        const cleared = await waitFor(side.ev, `document.querySelectorAll("[data-sidecar-meter] [aria-hidden]").length === 0`, 8000);
        const dashes = await side.ev(USAGE_READ);
        await h.ev("delete window.__sidecarUsage");
        await refresh(h);
        const five = bars.find((b) => b.label === "5h");
        const week = bars.find((b) => b.label === "Week");
        detail = { shown, bars, cleared, dashes };
        rec(
            what,
            shown &&
                five?.text === "5h30%" && Math.abs((five.ratio ?? 0) - 30) <= 3 && five.fill === "bg-muted" &&
                week?.text === "Week91%" && Math.abs((week.ratio ?? 0) - 91) <= 3 && week.fill === "bg-error" &&
                cleared &&
                dashes.length === 2 && dashes.every((d) => d.ratio == null && d.text.endsWith("–")),
            detail
        );
    } catch (e) {
        rec(what, false, { ...detail, error: String(e?.message ?? e) });
    }
}

async function resourcesAskStep(env) {
    const { h, ctx, side, rec, shot } = env;
    const who = NAMES[0]; // the ask's agent (agentOf index 0)
    const what = `${stepName(env, "resources-ask")}: an ask arrives while Resources is open: Resources stays open, a \`needs you\` line (\`1 needs you · ${who}\`, in warning) stands above it, a digit answers nothing, and a click on the line goes back to the number and the question`;
    let detail = {};
    try {
        await applyState(h, ctx, "calm");
        const settledCalm = await settleState(side, "calm", env.form);
        await clickIn(side, MACHINE_BUTTON);
        const opened = await waitFor(side.ev, has(PANEL), 5000);
        const quiet = await side.ev(`document.querySelectorAll("[data-sidecar-resources-notice]").length`);
        // the ask arrives
        await applyState(h, ctx, "ask");
        const noticed = await waitFor(side.ev, has('[data-sidecar-resources-notice="needs"]'), 15_000);
        await sleep(500);
        const notice = await side.ev(`(() => {
            const n = document.querySelector('[data-sidecar-resources-notice="needs"]');
            if (n == null) return null;
            const panel = document.querySelector('[data-sidecar-resources="panel"]');
            const body = panel?.querySelector("[data-sidecar-charts], [data-sidecar-resources-col]");
            const b = n.getBoundingClientRect();
            return {
                text: (n.textContent ?? "").replace(/\\s+/g, " ").trim(),
                title: n.title,
                tone: n.dataset.tone ?? null,
                above: body != null && b.bottom <= body.getBoundingClientRect().top + 1,
                panelOpen: panel != null,
                notices: [...panel.querySelectorAll("[data-sidecar-resources-notice]")].map((x) => x.dataset.sidecarResourcesNotice),
            };
        })()`);
        await shot(side, shotName(env, "resources-ask"));
        // a digit while Resources covers the ask: nothing is answered
        const mark = await actCount(h);
        await press(side, "1");
        await sleep(700);
        const strays = await actsSince(h, mark);
        const stillOpen = await side.ev(has(PANEL));
        // a click on the line goes back to the question
        await clickIn(side, '[data-sidecar-resources-notice="needs"]');
        const back = await waitFor(side.ev, `!${has(PANEL)}`, 3000);
        await sleep(300);
        const got = await readDash(side);
        const visible = await side.ev(`(() => {
            const c = document.querySelector(${JSON.stringify(needSel(NEED.ask))});
            if (c == null) return null;
            const r = c.getBoundingClientRect();
            return { visibility: getComputedStyle(c).visibility, height: r.height };
        })()`);
        detail = { settledCalm, opened, quiet, noticed, notice, strays, stillOpen, back, core: got.core, card: card(got, NEED.ask)?.text, visible };
        rec(
            what,
            settledCalm &&
                opened &&
                quiet === 0 &&
                noticed &&
                notice?.panelOpen === true &&
                notice.text.includes(`1 needs you · ${who}`) &&
                notice.tone === "warning" &&
                notice.above === true &&
                same(notice.notices, ["needs"]) &&
                strays.length === 0 &&
                stillOpen === true &&
                back &&
                got.core?.n === "1" &&
                card(got, NEED.ask)?.text === ASK_QUESTION &&
                card(got, NEED.ask).ping === true &&
                visible?.visibility === "visible" &&
                visible.height > 0,
            detail
        );
    } catch (e) {
        rec(what, false, { ...detail, error: String(e?.message ?? e) });
    } finally {
        await closeResources(side).catch(() => {});
    }
}

// ---- the wide wall's Resources column (F-column) ----------------------------------------------------------------------

const WIDE_VIEWPORT = { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false };

// where the column stands beside the dashboard, and what it holds
const COLUMN_READ = `(() => {
    const col = document.querySelector('[data-sidecar-resources="column"]');
    if (col == null) return null;
    const rect = (el) => {
        const b = el?.getBoundingClientRect();
        return b == null ? null : { left: b.left, top: b.top, right: b.right, bottom: b.bottom, width: b.width, height: b.height };
    };
    const charts = [...col.querySelectorAll("[data-sidecar-chart]")];
    return {
        state: col.dataset.state ?? null,
        col: rect(col),
        list: rect(document.querySelector('[data-sidecar-dashboard="full"]')),
        innerWidth: window.innerWidth,
        chartTitles: charts.map((c) => c.dataset.sidecarChart),
        chartTops: charts.map((c) => Math.round(c.getBoundingClientRect().top)),
        chartLines: col.querySelectorAll("[data-sidecar-chart-line]").length,
        rows: col.querySelectorAll("[data-sidecar-resource]").length,
        marks: col.querySelectorAll("[data-sidecar-resource-mark]").length,
        overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
        panel: !!document.querySelector('[data-sidecar-resources="panel"]'),
    };
})()`;

// F-column: at 1920 x 1080 the wall has the Resources column on its right with no click (the charts in one row, arcterm's
// rows with their marks), the page asks for readings on its own, and the dashboard ends where the column starts; back at
// 1280 x 800 the column goes and the page sends `open: false`
async function columnStep(env) {
    const { h, ctx, side, rec, shot } = env;
    const win = process.platform === "win32";
    const what = `${stepName(env, "column")}: at 1920 x 1080 the wall shows the Resources column on its right with no click (CPU, RAM and GPU charts in one row, arcterm's rows with their marks${win ? ", a chart line within 15 s" : ""}), the page sends \`resources\` \`open: true\` on its own and the dashboard ends where the column starts; at 1280 x 800 the column goes and \`open: false\` is sent`;
    let detail = {};
    try {
        await applyState(h, ctx, "calm");
        const settled = await settleState(side, "calm", env.form);
        const mark = await actCount(h);
        await side.cdp("Emulation.setDeviceMetricsOverride", WIDE_VIEWPORT);
        const shown = await waitFor(side.ev, has('[data-sidecar-resources="column"]'), 3000);
        const chartLine = win ? await waitFor(side.ev, has('[data-sidecar-resources="column"] [data-sidecar-chart-line]'), CHART_WAIT_MS) : null;
        await waitFor(side.ev, has('[data-sidecar-resources="column"] [data-sidecar-resource]'), CHART_WAIT_MS);
        const read = await side.ev(COLUMN_READ);
        await shot(side, shotName(env, "column"));
        const opened = (await actsSince(h, mark)).filter((a) => a?.kind === "resources");
        const back = await actCount(h);
        await side.cdp("Emulation.setDeviceMetricsOverride", FULL_VIEWPORT);
        const gone = await waitFor(side.ev, `!${has('[data-sidecar-resources="column"]')}`, 3000);
        await sleep(500);
        const closed = (await actsSince(h, back)).filter((a) => a?.kind === "resources");
        const supported = read?.state !== "unsupported";
        const near = (a, b) => Math.abs(a - b) <= 1;
        const layoutOk =
            read != null &&
            !read.panel &&
            !read.overflowX &&
            near(read.col.right, read.innerWidth) &&
            read.col.width > 560 &&
            read.list != null &&
            read.list.right <= read.col.left + 1 &&
            (supported
                ? same(read.chartTitles, ["cpu", "ram", "gpu"]) && read.chartTops.every((t) => Math.abs(t - read.chartTops[0]) <= 1) && read.rows >= 1 && read.marks >= read.rows
                : true);
        detail = { settled, shown, chartLine: chartLine ?? "skipped: Windows only", read, opened, closed, gone };
        rec(
            what + (supported ? "" : " (unsupported platform: the figures are not read)"),
            settled &&
                shown &&
                layoutOk &&
                (win && supported ? chartLine === true : true) &&
                opened.some((a) => a.open === true) &&
                gone &&
                closed.at(-1)?.open === false,
            detail
        );
    } catch (e) {
        rec(what, false, { ...detail, error: String(e?.message ?? e) });
    } finally {
        await side.cdp("Emulation.setDeviceMetricsOverride", FULL_VIEWPORT).catch(() => {});
    }
}

// ---- sizes and light (F-sizes, F-light) -------------------------------------------------------------------------------

// F-sizes: names grow with the window: at 1100 x 700, 1920 x 1080 and 2560 x 1440 a name's computed size is at least 19, 30
// and 40 px, with no sideways scroll
async function sizesStep(env) {
    const { h, ctx, side, rec, shot } = env;
    await applyState(h, ctx, "ask");
    const settled = await settleState(side, "ask", "full");
    const reads = [];
    try {
        for (const s of SIZE_STEPS) {
            await side.cdp("Emulation.setDeviceMetricsOverride", { width: s.width, height: s.height, deviceScaleFactor: 1, mobile: false });
            await waitFor(side.ev, `window.innerWidth === ${s.width} && window.innerHeight === ${s.height}`, 3000);
            await sleep(700);
            const got = await readDash(side);
            await shot(side, `f-sizes-${s.width}x${s.height}`);
            reads.push({
                size: `${s.width}x${s.height}`,
                minName: s.minName,
                kind: got.kind,
                rootSize: got.rootSize,
                names: got.agents.map((a) => a.nameSize),
                nameSize: got.agents[0]?.nameSize ?? null,
                overflowX: got.overflowX,
                listSideways: got.list == null ? null : got.list.scrollW > got.list.clientW + 1,
            });
        }
    } finally {
        await side.cdp("Emulation.setDeviceMetricsOverride", FULL_VIEWPORT).catch(() => {});
        await sleep(500);
    }
    rec(
        `F-sizes: names are readable at every size: at ${SIZE_STEPS.map((s) => `${s.width} x ${s.height}`).join(", ")} the full form shows and a name's computed size is at least ${SIZE_STEPS.map((s) => s.minName).join(", ")} px, with no sideways scroll`,
        settled &&
            reads.length === SIZE_STEPS.length &&
            reads.every((r) => r.kind === "full" && r.names.length > 0 && r.names.every((n) => n >= r.minName) && r.overflowX === false && r.listSideways === false),
        reads
    );
}

// F-light: no element has a filter or backdrop-filter, the ping is the only endless animation and the page's ground is the
// resolved `--color-background`; what the page costs over IDLE_MS idle (LayoutCount and RecalcStyleCount, the JS heap and
// the DOM nodes); and Sidecar's own RAM from its row in Resources. The last two are read and recorded, not bounded: they are
// the figures docs/open-issues.md "RAM watch" points here for.
async function lightStep(env) {
    const { h, ctx, side, rec, shot } = env;
    await applyState(h, ctx, "many");
    const settled = await settleState(side, "many", "full");
    await shot(side, "f-light");
    const light = await side.ev(LIGHT_READ);
    const ground = await side.ev(RESOLVE_BG("--color-background"));
    rec(
        "F-light: no element on the Sidecar page has a filter or backdrop-filter, the ping (`sidecarPing`) is the only infinite animation (and it is on the page), and the page's ground is the resolved `--color-background`",
        settled && lightOk(light, true) && light.pings > 0 && typeof ground === "string" && ground !== "" && light.ground === ground,
        { ...light, resolved: ground }
    );

    // Performance.getMetrics before and after IDLE_MS of nothing: how often the page lays out and recalculates styles on its
    // own, and what it holds. Passes when the figures are read: it records them, it does not bound them
    const metricsOf = async () => {
        const { metrics } = await side.cdp("Performance.getMetrics", {});
        return Object.fromEntries(metrics.map((m) => [m.name, m.value]));
    };
    let idle = null;
    let idleError = null;
    try {
        await side.cdp("Performance.enable", {});
        const before = await metricsOf();
        await sleep(IDLE_MS);
        const after = await metricsOf();
        const num = (v) => typeof v === "number" && Number.isFinite(v);
        idle = {
            idleMs: IDLE_MS,
            viewport: `${FULL_VIEWPORT.width}x${FULL_VIEWPORT.height}`,
            layoutCountDelta: after.LayoutCount - before.LayoutCount,
            recalcStyleCountDelta: after.RecalcStyleCount - before.RecalcStyleCount,
            jsHeapUsedSize: after.JSHeapUsedSize,
            nodes: after.Nodes,
            read: num(after.LayoutCount) && num(before.LayoutCount) && num(after.RecalcStyleCount) && num(before.RecalcStyleCount) && num(after.JSHeapUsedSize) && num(after.Nodes),
        };
    } catch (e) {
        idleError = String(e?.message ?? e);
    } finally {
        await side.cdp("Performance.disable", {}).catch(() => {});
    }
    rec(
        `F-light (idle cost): LayoutCount and RecalcStyleCount over ${IDLE_MS / 1000} s idle at ${FULL_VIEWPORT.width}x${FULL_VIEWPORT.height}, with the JS heap and the DOM nodes, read and recorded for RAM watch, not bounded`,
        idle?.read === true,
        idle ?? { error: idleError }
    );

    // Sidecar's own RAM: its row in Resources (the processes the host says draw this page), read once the first reading is in
    let own = null;
    let ownError = null;
    try {
        await clickIn(side, MACHINE_BUTTON);
        await waitFor(side.ev, has(PANEL), 5000);
        await until(
            async () => {
                own = await side.ev(OWN_ROW_READ);
                return own?.state === "unsupported" || RAM_FIGURE.test(own?.ram ?? "");
            },
            CHART_WAIT_MS + 5000,
            1000
        );
    } catch (e) {
        ownError = String(e?.message ?? e);
    } finally {
        await closeResources(side).catch(() => {});
    }
    const unsupported = own?.state === "unsupported";
    rec(
        `F-light (Sidecar's own RAM): Sidecar's row in Resources has a RAM figure, read and recorded for RAM watch, not bounded${unsupported ? " (skipped: this platform's processes are not read)" : ""}`,
        unsupported || RAM_FIGURE.test(own?.ram ?? ""),
        own ?? { error: ownError }
    );
}

// ---- the scenarios ----------------------------------------------------------------------------------------------------

// best-effort, so one failed step does not strand the rest
async function teardown(name, h, ctx) {
    const step = async (what, fn) => {
        try {
            await fn();
        } catch (e) {
            console.error(`${name} teardown: ${what} failed: ${e?.message ?? e}`);
        }
    };
    await step("clear the hold, the seams and the act log", () =>
        h.ev(`(() => {
            window.__sidecarHold = false;
            window.__sidecarAttention?.(null);
            window.__sidecarLineage?.(null);
            delete window.__sidecarActs;
            delete window.__sidecarMachine;
            delete window.__sidecarHeavy;
            delete window.__sidecarUsage;
        })()`)
    );
    // a window the scenario opened but never attached to (the attach failed) is found again by url
    if (ctx.opened && ctx.side == null) {
        await step("find the Sidecar window", async () => {
            ctx.side = await attachByUrl(SIDECAR_URL, { pageReady: SIDECAR_READY, shots: h.shots, waitMs: 1500 });
        });
    }
    if (ctx.side != null) {
        const side = ctx.side;
        // a step that failed between S and S again leaves the real window small and on top of everything: put it back (the
        // host's own command, as the buttons call it), before full screen is looked at
        await step("leave the small form and unpin", async () => {
            let form = await sidecarForm(side, null);
            if (form?.small) form = await sidecarForm(side, { small: false });
            if (form?.pinned) await sidecarForm(side, { pinned: false });
        });
        await step("leave full screen", async () => {
            if (await isFullscreen(side)) await windowCall(side, "set_fullscreen", { value: false });
        });
        await step("clear the device override", () => side.cdp("Emulation.clearDeviceMetricsOverride", {}));
        // the title bar's own close is the person's close: the host keeps Sidecar shut at the next launch. A page that is blank
        // has no title bar, so its window is closed by the call the button makes (plugin:window|close, granted by
        // core:window:allow-close in capabilities/sidecar.json): the window does not stay open for the next scenario
        await step("close Sidecar", async () => {
            const clicked = await side.ev(`(() => {
                const b = document.querySelector('[data-sidecar-btn="close"]');
                if (b == null) return false;
                b.click();
                return true;
            })()`);
            if (!clicked) await windowCall(side, "close");
        });
        await sleep(500);
        await step("detach", () => side.close());
    }
    await step("put the roster file back", () => {
        if (ctx.prevFixture != null) writeFileSync(FIXTURE, ctx.prevFixture);
        else rmSync(FIXTURE, { force: true });
    });
    // an absent file leaves the atom on the last roster, so the page itself is reloaded onto the live one
    await step("reload onto the live roster", () => h.reload());
    await step("go home", () => h.goto("cockpit"));
}

// the roster, the seams and the first state the pages open on (one agent asks: the second state of each board)
async function arrange(tag, h) {
    const ctx = {
        prevFixture: existsSync(FIXTURE) ? readFileSync(FIXTURE, "utf8") : null,
        side: null,
        opened: false,
        tag,
        // bumped after a step answers an ask: the next roster's asks carry ids of their own
        epoch: 0,
        rosterKey: null,
        rosterAt: 0,
        rosterNow: Date.now(),
        calmList: null,
    };
    // a throw past this point still returns ctx, so teardown puts back whatever was already changed
    try {
        // the seams of an earlier run that did not tear down would shape the first snapshot
        await h.ev("window.__sidecarHold = false; window.__sidecarActs = []; delete window.__sidecarMachine; delete window.__sidecarHeavy; delete window.__sidecarUsage");
        const seamsHere = await h.ev(`typeof window.__sidecarAttention === "function" && typeof window.__sidecarLineage === "function" && typeof window.__sidecarFeed === "function"`);
        if (seamsHere !== true) throw new Error("the main page has no Sidecar bridge seams (window.__sidecarAttention / __sidecarLineage / __sidecarFeed): is it a dev build?");
        await applyState(h, ctx, "ask");
    } catch (e) {
        ctx.arrangeError = String(e?.message ?? e);
    }
    return ctx;
}

// a step that throws is recorded as failed and the next one runs: one broken step does not strand the rest
async function guarded(env, name, fn) {
    try {
        await fn(env);
    } catch (e) {
        env.rec(`${stepName(env, name)}: the step ran to the end`, false, String(e?.stack ?? e?.message ?? e));
    }
}

export default function () {
    return [
        {
            name: FULL,
            surface: "cockpit",
            host: true,
            // the surface's own shot would be the main cockpit; every shot of this scenario is Sidecar's
            gotoShot: false,
            arrange: (h) => arrange("f", h),
            async assert(h, ctx) {
                const { steps, rec } = recorder();
                if (ctx.arrangeError != null) {
                    rec("the fixture roster is in place", false, ctx.arrangeError);
                    return steps;
                }
                const shot = (side, name) => side.shot(`cdp-shots/${FULL}-${name}.png`);
                try {
                    const openedAt = Date.now();
                    const side = await openSidecar(h, ctx, rec);
                    if (side == null) return steps;

                    await taskbarIdStep(rec, openedAt);
                    await windowCallsStep(side, rec);
                    // only now pin the page: every shape assert below is made at 1280x800
                    await side.cdp("Emulation.setDeviceMetricsOverride", FULL_VIEWPORT);
                    await sleep(400);

                    // before the first snapshot the page says it is waiting, with the title bar and no dashboard; clearing the
                    // hold lets the page's next hello through and the dashboard appears within 5 s
                    await h.ev("window.__sidecarHold = true");
                    const reload = await reloadSidecar(side);
                    await side.cdp("Emulation.setDeviceMetricsOverride", FULL_VIEWPORT);
                    // past the page's 2 s hello resend, so a hold that let one through would show here
                    await sleep(2600);
                    const waiting = await readDash(side);
                    await shot(side, "waiting");
                    await h.ev("window.__sidecarHold = false");
                    const dashShown = await waitFor(side.ev, has('[data-sidecar-dashboard="full"]'), 5000);
                    rec(
                        "before its first snapshot the page shows its waiting state (title bar, no dashboard, no number); with the hold cleared the full dashboard appears within 5s",
                        waiting.waiting && waiting.titlebar && waiting.kind == null && waiting.core == null && dashShown,
                        { waiting: waiting.waiting, titlebar: waiting.titlebar, kind: waiting.kind, core: waiting.core, dashShown, ...reloadNote(reload) }
                    );

                    // F11 toggles full screen: on, then off after a second press
                    const startedFullscreen = await isFullscreen(side);
                    await press(side, "F11");
                    const on = await until(async () => (await isFullscreen(side)) === !startedFullscreen, 5000);
                    const afterFirst = await isFullscreen(side);
                    await press(side, "F11");
                    const off = await until(async () => (await isFullscreen(side)) === startedFullscreen, 5000);
                    const afterSecond = await isFullscreen(side);
                    rec("F11 toggles full screen: isFullscreen() is true after one press and false after a second", startedFullscreen === false && on && afterFirst === true && off && afterSecond === false, {
                        startedFullscreen,
                        afterFirst,
                        afterSecond,
                    });
                    await sleep(500);

                    const env = { h, ctx, side, rec, shot, form: "full", id: "F" };
                    await guarded(env, "calm", calmStep);
                    await guarded(env, "ask", askStep);
                    await guarded(env, "many", manyStep);
                    await guarded(env, "long", longStep);
                    await guarded(env, "slow", slowStep);
                    await guarded(env, "keys", keysStep);
                    await guarded(env, "run", runStep);
                    await guarded(env, "worker", workerStep);
                    await guarded(env, "elsewhere", elsewhereStep);
                    await guarded(env, "failed", failedStep);
                    await guarded(env, "strain", strainSteps);
                    await guarded(env, "critical", criticalStep);
                    await guarded(env, "overflow", overflowStep);
                    await guarded(env, "resources", resourcesStep);
                    await guarded(env, "resources-ask", resourcesAskStep);
                    await guarded(env, "usage", usageStep);
                    await guarded(env, "column", columnStep);
                    await guarded(env, "sizes", sizesStep);
                    await guarded(env, "light", lightStep);
                } catch (e) {
                    rec("the steps ran to the end", false, String(e?.message ?? e));
                }
                return steps;
            },
            teardown: (h, ctx) => teardown(FULL, h, ctx),
        },
        {
            name: SMALL,
            surface: "cockpit",
            host: true,
            gotoShot: false,
            arrange: (h) => arrange("s", h),
            async assert(h, ctx) {
                const { steps, rec } = recorder();
                if (ctx.arrangeError != null) {
                    rec("the fixture roster is in place", false, ctx.arrangeError);
                    return steps;
                }
                const shot = (side, name) => side.shot(`cdp-shots/${SMALL}-${name}.png`);
                try {
                    const side = await openSidecar(h, ctx, rec);
                    if (side == null) return steps;

                    // a Sidecar left small or pinned by an earlier run would turn the S button's first press into a restore
                    const start = await sidecarForm(side, null);
                    if (start?.small) await sidecarForm(side, { small: false });
                    if ((await sidecarForm(side, null))?.pinned) await sidecarForm(side, { pinned: false });
                    await side.cdp("Emulation.clearDeviceMetricsOverride", {});
                    await waitFor(side.ev, has("[data-sidecar-dashboard]"), 15_000);

                    // narrower than 1100 px (900 wide, by the device override) the page is the small form
                    await side.cdp("Emulation.setDeviceMetricsOverride", NARROW_VIEWPORT);
                    const smallShown = await waitFor(side.ev, has('[data-sidecar-dashboard="small"]'), 5000);
                    await settleState(side, "ask", "small");
                    let got = await readDash(side);
                    await shot(side, "narrow");
                    rec(
                        "at 900 px wide the page is the small form: the small dashboard (`data-sidecar-dashboard=\"small\"`), no full form, the number and the card of the ask state, S and the pin both unpressed",
                        smallShown &&
                            got.layout === "small" &&
                            got.kind === "small" &&
                            !(await side.ev(has('[data-sidecar-dashboard="full"]'))) &&
                            got.core?.n === "1" &&
                            same(got.needs.map((n) => n.key), STATES.ask.needs) &&
                            got.s === "false" &&
                            got.pin === "false",
                        { layout: got.layout, kind: got.kind, core: got.core, cards: got.needs.map((n) => n.key), s: got.s, pin: got.pin }
                    );

                    // S: the real window shrinks to 340x640, the small dashboard shows, S and the pin read pressed, the host
                    // says small and pinned, the title bar fits and keeps only S, the pin and close; the main window's size
                    // and focus do not move
                    await side.cdp("Emulation.clearDeviceMetricsOverride", {});
                    await sleep(600);
                    const beforeS = await innerSize(side);
                    const mainBeforeS = await mainState(h);
                    await clickIn(side, '[data-sidecar-btn="small"]');
                    const shrunk = await until(async () => {
                        const s = await innerSize(side);
                        return near(s.w, MIN_WINDOW.w) && near(s.h, MIN_WINDOW.h);
                    }, 10_000);
                    await waitFor(side.ev, `document.querySelector('[data-sidecar-btn="pin"]')?.getAttribute("aria-pressed") === "true"`, 5000);
                    await sleep(500);
                    got = await readDash(side);
                    let form = await sidecarForm(side, null);
                    let mainNow = await mainState(h);
                    await shot(side, "small-s");
                    rec(
                        "S shrinks the window to 340x640 and pins it: the small dashboard shows, S and the pin are pressed, the host's form says small and pinned, the title bar fits and shows no minimize, maximize or full screen, and the main window's size and focus are untouched",
                        shrunk &&
                            near(got.w, MIN_WINDOW.w) &&
                            near(got.h, MIN_WINDOW.h) &&
                            got.layout === "small" &&
                            got.kind === "small" &&
                            got.s === "true" &&
                            got.pin === "true" &&
                            form?.small === true &&
                            form.pinned === true &&
                            got.bar != null &&
                            got.bar.scrollW <= got.bar.clientW &&
                            got.windowButtons.length === 0 &&
                            mainNow.w === mainBeforeS.w &&
                            mainNow.h === mainBeforeS.h &&
                            mainNow.focus === mainBeforeS.focus,
                        { beforeS, after: { w: got.w, h: got.h }, s: got.s, pin: got.pin, form, bar: got.bar, windowButtons: got.windowButtons, overflows: got.overflows, mainBeforeS, mainNow }
                    );

                    // the states the small form has, in that window
                    const env = { h, ctx, side, rec, shot, form: "small", id: "S" };
                    await guarded(env, "calm", calmStep);
                    await guarded(env, "ask", askStep);
                    await guarded(env, "slow", slowStep);
                    await guarded(env, "keys", keysStep);
                    await guarded(env, "run", runStep);
                    await guarded(env, "failed", failedStep);
                    await guarded(env, "critical", criticalStep);
                    await guarded(env, "overflow", overflowStep);
                    await guarded(env, "resources", resourcesStep);
                    await guarded(env, "resources-ask", resourcesAskStep);
                    await guarded(env, "usage", usageStep);

                    // the pin button turns the pin off and on, and aria and the host's form follow each press
                    const pinState = async () => ({
                        form: await sidecarForm(side, null),
                        aria: await side.ev(`document.querySelector('[data-sidecar-btn="pin"]')?.getAttribute("aria-pressed") ?? null`),
                    });
                    await clickIn(side, '[data-sidecar-btn="pin"]');
                    const off = await until(async () => {
                        const p = await pinState();
                        return p.form?.pinned === false && p.aria === "false";
                    }, 5000);
                    const offState = await pinState();
                    await clickIn(side, '[data-sidecar-btn="pin"]');
                    const on = await until(async () => {
                        const p = await pinState();
                        return p.form?.pinned === true && p.aria === "true";
                    }, 5000);
                    const onState = await pinState();
                    await shot(side, "small-pin");
                    rec(
                        "the pin button unpins and pins again: aria-pressed and the host's form follow each press, and the window stays in the small form",
                        off && on && offState.form?.small === true && onState.form?.small === true,
                        { off: offState, on: onState }
                    );

                    // S again puts the window back to the size read before S, in the full form if that size is wide enough,
                    // unpinned
                    const mainBeforeBack = await mainState(h);
                    await clickIn(side, '[data-sidecar-btn="small"]');
                    const back = await until(async () => {
                        const s = await innerSize(side);
                        return near(s.w, beforeS.w) && near(s.h, beforeS.h);
                    }, 10_000);
                    await sleep(700);
                    got = await readDash(side);
                    form = await sidecarForm(side, null);
                    mainNow = await mainState(h);
                    await shot(side, "back");
                    const wantLayout = beforeS.w >= SMALL_BREAK_PX ? "wall" : "small";
                    const wantKind = wantLayout === "wall" ? "full" : "small";
                    rec(
                        `S again returns the window to the size it had before S, unpinned and out of the small form, showing the ${wantKind} dashboard at that width, with the main window's size and focus untouched`,
                        back &&
                            near(got.w, beforeS.w) &&
                            near(got.h, beforeS.h) &&
                            form?.small === false &&
                            form.pinned === false &&
                            got.s === "false" &&
                            got.layout === wantLayout &&
                            got.kind === wantKind &&
                            got.pin === "false" &&
                            mainNow.w === mainBeforeBack.w &&
                            mainNow.h === mainBeforeBack.h &&
                            mainNow.focus === mainBeforeBack.focus,
                        { beforeS, after: { w: got.w, h: got.h }, form, layout: got.layout, kind: got.kind, wantLayout, s: got.s, pin: got.pin, mainBeforeBack, mainNow }
                    );
                } catch (e) {
                    rec("the steps ran to the end", false, String(e?.message ?? e));
                }
                return steps;
            },
            teardown: (h, ctx) => teardown(SMALL, h, ctx),
        },
    ];
}
