// Single source of fake cockpit rosters. Consumed by both gen-cockpit-fixtures.mjs (FE mock)
// and inject-live-agents.mjs (live pipeline). Each scenario is (now) => record[]; records are
// AgentVM-shaped (frontend/app/view/agents/agentsviewmodel.ts). Kept in sync via validate.mjs.

import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Narration helpers (ported from mockagents.ts). No `now` dependency, so module-level consts.
const detectorNarration = [
    { kind: "message", text: "Validated the committed #39 entropy detector against PROD M0001." },
    { kind: "action", verb: "ran", target: "go test ./pkg/detect/...", outcome: "ok" },
    { kind: "action", verb: "edited", target: "entropy_detector.go", outcome: "ok" },
    { kind: "message", text: "Both PROD-groundable now; #40 DNS-tunneling is the highest net-new value." },
];

const waveNarration = [
    { kind: "user", text: "fix the windows packaging backend gotcha and verify the packaged app boots" },
    { kind: "message", text: "Starting with the asarUnpack mapping — the packaged wavesrv wasn't being found at runtime." },
    { kind: "action", verb: "read", target: "electron-builder.config.cjs" },
    { kind: "action", verb: "read", target: "Taskfile.yml" },
    { kind: "message", text: "Found it: dist/bin/** is unpacked, but an orphaned wavesrv from a prior build was shadowing the fresh one." },
    { kind: "action", verb: "ran", target: "rm -rf dist/bin", outcome: "ok" },
    { kind: "action", verb: "ran", target: "task build:backend", outcome: "ok" },
    { kind: "action", verb: "ran", target: "task package", outcome: "ok" },
    { kind: "message", text: "Package built. Pre-seeding the winCodeSign cache to dodge the symlink-privilege failure." },
    { kind: "action", verb: "ran", target: "pwsh ./scripts/seed-wincodesign.ps1", outcome: "ok" },
    { kind: "action", verb: "ran", target: "task package", outcome: "ok" },
    { kind: "message", text: "Signed build produced. Launching the packaged app to confirm the backend handshakes." },
    { kind: "action", verb: "ran", target: "./dist/win-unpacked/Wave.exe", outcome: "ok" },
    { kind: "action", verb: "read", target: "wavesrv.log" },
    { kind: "message", text: "Backend came up clean — websocket bound, domain socket connected, no orphan process." },
    { kind: "action", verb: "ran", target: "go test ./pkg/...", outcome: "fail" },
    { kind: "message", text: "One flaky reaper test failed; re-running to confirm it's the known race, not a regression." },
    { kind: "action", verb: "ran", target: "go test ./pkg/wcore/ -run Reaper -count=3", outcome: "ok" },
    { kind: "message", text: "Confirmed flaky — passes on retry. Packaging fix is solid; writing up the gotcha now." },
];

const graphifyNarration = [
    { kind: "message", text: "Clustering 1031 nodes into communities." },
    { kind: "action", verb: "ran", target: "louvain pass", outcome: "ok" },
];

const scribeNarration = [
    { kind: "message", text: "Drafted release notes for 0.14.5." },
    { kind: "action", verb: "wrote", target: "CHANGELOG.md", outcome: "ok" },
    { kind: "message", text: "Done — ready for your review." },
];

function mixed(now) {
    return [
        {
            id: "mock-ask-1",
            name: "siem-detector",
            project: "siem-platform",
            task: "Entropy detector for SIEM-1662",
            state: "asking",
            model: "opus",
            blockedMs: 180_000,
            blockId: "mock-blk-1",
            usage: {
                contextpct: 84,
                contextmax: 200000,
                costusd: 4.2,
                fivehourpct: 62,
                fivehourreset: Math.floor(now / 1000) + 7860,
                weekpct: 34,
                weekreset: Math.floor(now / 1000) + 342000,
            },
            previousInfo: detectorNarration,
            ask: {
                askId: "a1",
                oref: "block:mock-blk-1",
                questions: [
                    {
                        header: "NEXT TRACK",
                        question: "Which track should I take next on SIEM-1662?",
                        options: [
                            {
                                label: "finalize #39 + build #40 (Recommended)",
                                description: "validate committed #39, extend the skeleton to #40 DNS-tunneling",
                            },
                            { label: "Prep the SOC batch", description: "assemble #18/#23/#39/#40 into one ask" },
                            { label: "Consolidate & commit", description: "close catalog drift, commit doc work" },
                        ],
                    },
                ],
            },
        },
        {
            id: "mock-ask-2",
            name: "loom",
            project: "waveterm",
            task: "Refactor duplicate-session race",
            state: "asking",
            model: "sonnet",
            blockedMs: 240_000,
            blockId: "mock-blk-2",
            previousInfo: [{ kind: "message", text: "Found the race in the session reaper. Need scope before merge." }],
            ask: {
                askId: "a2",
                oref: "block:mock-blk-2",
                questions: [
                    {
                        header: "PRE-MERGE",
                        question: "Which checks should I run before merging? (pick any)",
                        multiSelect: true,
                        options: [
                            { label: "unit" },
                            { label: "integration" },
                            { label: "lint" },
                            { label: "typecheck" },
                        ],
                    },
                ],
            },
        },
        {
            id: "mock-ask-3",
            name: "obsidian",
            project: "vault",
            task: "Vault sync conflict",
            state: "asking",
            model: "haiku",
            blockedMs: 90_000,
            blockId: "mock-blk-3",
            ask: {
                askId: "a3",
                oref: "block:mock-blk-3",
                questions: [
                    {
                        question: "Keep local or remote version of the daily note?",
                        options: [{ label: "Keep local" }, { label: "Keep remote" }],
                    },
                ],
            },
        },
        {
            id: "mock-ask-multi",
            name: "planner",
            project: "waveterm",
            task: "Plan the v0.15 release cut",
            state: "asking",
            model: "opus",
            blockedMs: 60_000,
            blockId: "mock-blk-8",
            previousInfo: [
                { kind: "message", text: "Scoped the v0.15 cut. A few decisions before I draft the plan." },
                { kind: "action", verb: "read", target: "CHANGELOG.md" },
                { kind: "action", verb: "read", target: "package.json" },
            ],
            ask: {
                askId: "a-multi",
                oref: "block:mock-blk-8",
                questions: [
                    {
                        header: "VERSION",
                        question: "What version number should this release be?",
                        options: [
                            { label: "0.15.0 (Recommended)", description: "minor bump — new Agents tab + tabbed asks" },
                            { label: "0.14.6", description: "treat it as a patch" },
                            { label: "1.0.0", description: "call it stable" },
                        ],
                    },
                    {
                        header: "INCLUDE",
                        question: "Which in-flight features make the cut? (pick any)",
                        multiSelect: true,
                        options: [{ label: "Agents tab" }, { label: "Resizable narration" }, { label: "Tabbed asks" }, { label: "Usage bridge" }],
                    },
                    {
                        header: "CHANNEL",
                        question: "Which release channel?",
                        options: [{ label: "Stable" }, { label: "Beta" }],
                    },
                ],
            },
        },
        {
            id: "mock-ask-two",
            name: "migrator",
            project: "waveterm",
            task: "Migrate config store to v2 schema",
            state: "asking",
            model: "sonnet",
            blockedMs: 30_000,
            blockId: "mock-blk-10",
            previousInfo: [
                { kind: "message", text: "Schema v2 migration is ready. Two calls before I run it." },
                { kind: "action", verb: "read", target: "pkg/wconfig/schema.go" },
                { kind: "action", verb: "ran", target: "go test ./pkg/wconfig/...", outcome: "ok" },
            ],
            ask: {
                askId: "a-two",
                oref: "block:mock-blk-10",
                questions: [
                    {
                        header: "BACKUP",
                        question: "Back up the existing config before migrating?",
                        options: [
                            { label: "Yes, snapshot first (Recommended)", description: "copy config dir to a timestamped backup" },
                            { label: "No, migrate in place", description: "faster, but no rollback" },
                        ],
                    },
                    {
                        header: "ON CONFLICT",
                        question: "If a key can't be mapped, what should I do?",
                        options: [{ label: "Keep old value" }, { label: "Use v2 default" }, { label: "Abort migration" }],
                    },
                ],
            },
        },
        {
            id: "mock-ask-noopts",
            name: "detector",
            project: "siem-platform",
            task: "Check scenario implementation status",
            state: "asking",
            model: "sonnet",
            blockedMs: 45_000,
            blockId: "mock-blk-9",
            replySuggestions: ["Yes, implement them", "No, leave stubbed", "Show me the stubs first"],
            previousInfo: [
                { kind: "message", text: "Checked all 12 scenarios; 9 are implemented and passing." },
                { kind: "action", verb: "ran", target: "go test ./pkg/scenario/...", outcome: "ok" },
                { kind: "message", text: "3 scenarios are still stubbed. I'm blocked at the prompt waiting for direction on whether to implement them now." },
            ],
        },
        {
            id: "mock-work-1",
            name: "waveterm",
            project: "waveterm",
            task: "Windows packaging fix",
            state: "working",
            model: "sonnet",
            activeMs: 120_000,
            blockId: "mock-blk-4",
            usage: { contextpct: 71, contextmax: 200000, costusd: 2.1 },
            previousInfo: waveNarration,
        },
        {
            id: "mock-work-2",
            name: "graphify",
            project: "graphify",
            task: "Cluster communities",
            state: "working",
            model: "haiku",
            activeMs: 45_000,
            blockId: "mock-blk-5",
            previousInfo: graphifyNarration,
        },
        {
            id: "mock-idle-1",
            name: "scribe",
            project: "docs",
            task: "Draft release notes",
            state: "idle",
            model: "opus",
            activeMs: 300_000,
            idleSince: now - 30_000, // within the 5m grace -> renders as a panel with a Dismiss button
            blockId: "mock-blk-6",
            usage: { contextpct: 61, contextmax: 200000, costusd: 1.8 },
            previousInfo: scribeNarration,
        },
        {
            id: "mock-idle-2",
            name: "janitor",
            project: "waveterm",
            task: "",
            state: "idle",
            activity: "stopped without asking",
            idleSince: now - 600_000, // past grace -> collapsed Idle section
            blockId: "mock-blk-7",
        },
    ];
}

function allAsking(now) {
    const base = (id, name, project, question, options) => ({
        id,
        name,
        task: question,
        state: "asking",
        model: "sonnet",
        blockedMs: 60_000,
        blockId: `fake-blk-${id}`,
        previousInfo: [{ kind: "message", text: `Working in ${project}; need a decision.` }],
        ask: { askId: id, oref: `block:fake-blk-${id}`, questions: [{ question, options }] },
    });
    return [
        base("aa-1", "siem", "siem-platform", "Which detector to build next?", [
            { label: "DNS tunneling (Recommended)", description: "highest net-new value" },
            { label: "Beaconing" },
            { label: "Lateral movement" },
        ]),
        base("aa-2", "loom", "waveterm", "Run the full suite before merge?", [{ label: "Yes" }, { label: "No, unit only" }]),
        base("aa-3", "obsidian", "vault", "Keep local or remote note?", [{ label: "Local" }, { label: "Remote" }]),
        base("aa-4", "planner", "release", "Cut 0.15 now?", [{ label: "Cut now" }, { label: "Wait for tabbed asks" }]),
        base("aa-5", "migrator", "config", "Back up before migrating?", [{ label: "Snapshot first" }, { label: "In place" }]),
    ];
}

function heavy(now) {
    const states = ["working", "working", "asking", "idle"];
    const projects = ["waveterm", "siem-platform", "vault"];
    return Array.from({ length: 12 }, (_, i) => {
        const state = states[i % states.length];
        const id = `heavy-${i}`;
        const project = projects[i % projects.length];
        const rec = {
            id,
            name: `agent-${i}`,
            task: `Task ${i} in ${project}`,
            state,
            model: ["opus", "sonnet", "haiku"][i % 3],
            blockId: `fake-blk-${id}`,
            previousInfo: Array.from({ length: 6 }, (_, k) =>
                k % 2 === 0
                    ? { kind: "message", text: `Step ${k} of task ${i}: reasoning about the change.` }
                    : { kind: "action", verb: "ran", target: `go test ./pkg/x${k}/...`, outcome: k % 4 === 1 ? "fail" : "ok" }
            ),
        };
        if (state === "working") {
            rec.activeMs = 30_000 + i * 5_000;
        } else if (state === "idle") {
            rec.idleSince = now - (i + 1) * 60_000;
        } else {
            rec.blockedMs = 45_000;
            rec.ask = { askId: id, oref: `block:fake-blk-${id}`, questions: [{ question: `Proceed with task ${i}?`, options: [{ label: "Yes" }, { label: "No" }] }] };
        }
        return rec;
    });
}

function empty() {
    return [];
}

// Two agents asking a Doc review, one on a paper (.tex) and one on a note (.md), each an absolute path to a sample
// in this repo (scripts/cockpit-fixtures/doc-review/); focusing either opens the review in place of its terminal.
// The samples are committed, so the review diffs them against HEAD: edit one locally to see changes. The CDP
// scenario doc-review-mode (scripts/cdp/scenarios.mjs) writes its own, larger roster over a temp repo instead
// (paper-writer, notes-writer and gone-writer; the PDF tab adds chapter-writer).
function docReviewMode() {
    const sample = (name) => join(dirname(fileURLToPath(import.meta.url)), "doc-review", name);
    const asker = (id, name, task, question) => ({
        id,
        name,
        project: "waveterm",
        task,
        state: "asking",
        agent: "claude",
        model: "opus",
        blockedMs: 60_000,
        blockId: `fake-blk-${id}`,
        previousInfo: [{ kind: "message", text: `${task}. Asking for a review.` }],
        ask: {
            askId: `${id}-1`,
            oref: `block:fake-blk-${id}`,
            questions: [
                {
                    header: "Doc review",
                    question,
                    options: [{ label: "Approve" }, { label: "Request changes" }],
                },
            ],
        },
    });
    return [
        asker(
            "dr-paper",
            "paper-writer",
            "Rewrite the method section",
            [
                sample("main.tex"),
                "Rewrote §2 around the review loop and tightened §3.",
                "Pages: 8",
                "- §2.1 Overview: rewritten",
                "- §3 Results: one sentence tightened",
            ].join("\n")
        ),
        asker(
            "dr-notes",
            "notes-writer",
            "Update the next-step note",
            [sample("next_step.md"), "Added the links and the image.", "- 2. Links: three new items", "- 3. An image"].join(
                "\n"
            )
        ),
    ];
}

// the cockpit office's canvas (docs/superpowers/specs/2026-10-15-cockpit-office-design.md): arcterm, mozox and Home,
// every agent state the plan draws. Idle past the Finished window (5 min) is the lounge: tern at the coffee, wren on
// the sofa, scratch out of Home's booth.
function office(now) {
    const said = (text) => [{ kind: "message", text }];
    return [
        { id: "fx-office-loom", name: "loom", project: "arcterm", task: "office plan model", state: "working", agent: "claude", model: "opus", activeMs: 720_000, activity: "running vitest", blockId: "fx-blk-office-loom", previousInfo: said("Laying out the bands.") },
        {
            id: "fx-office-quill", name: "quill", project: "arcterm", task: "merge the gallery", state: "asking", agent: "claude", model: "opus", blockedMs: 180_000, blockId: "fx-blk-office-quill", previousInfo: said("The branch is ready."),
            ask: {
                askId: "fx-office-quill-ask",
                oref: "block:fx-blk-office-quill",
                questions: [{ header: "Merge", question: "Merge wave/7c1e into main now, or wait for the Final shots?", options: [{ label: "Merge now" }, { label: "Wait for the Final shots" }, { label: "Show me the diff first" }] }],
            },
        },
        { id: "fx-office-sable", name: "sable", project: "arcterm", task: "sprite cache", state: "idle", agent: "codex", model: "gpt", idleSince: now - 60_000, blockId: "fx-blk-office-sable", previousInfo: said("Moved the sprite cache into view/office.") },
        { id: "fx-office-harbor", name: "harbor", project: "mozox", task: "invoice rounding", state: "working", agent: "pi", model: "pi", activeMs: 480_000, activity: "go test ./internal/billing", blockId: "fx-blk-office-harbor", previousInfo: said("Fixing the rounding.") },
        { id: "fx-office-pike", name: "pike", project: "mozox", task: "orders lint", state: "working", agent: "claude", model: "sonnet", activeMs: 1_260_000, activity: "npm run lint", blockId: "fx-blk-office-pike", previousInfo: said("Linting the routes.") },
        { id: "fx-office-tern", name: "tern", project: "mozox", task: "webhook retries", state: "idle", agent: "agy", model: "gemini", idleSince: now - 6 * 60_000, blockId: "fx-blk-office-tern", previousInfo: said("Added the retry budget.") },
        { id: "fx-office-wren", name: "wren", project: "mozox", task: "onboarding copy", state: "idle", agent: "claude", model: "sonnet", idleSince: now - 14 * 60_000, blockId: "fx-blk-office-wren", previousInfo: said("Rewrote the onboarding copy.") },
        { id: "fx-office-scratch", name: "scratch", task: "zshrc", state: "idle", agent: "claude", model: "haiku", idleSince: now - 7 * 60_000, blockId: "fx-blk-office-scratch", previousInfo: said("nvm loads lazily now.") },
    ];
}

// the cockpit-office-controls scenario's roster: the office's, and kite, who asks in two parts
function officeControls(now) {
    return [
        ...office(now),
        {
            id: "fx-office-kite", name: "kite", project: "mozox", task: "tray popover", state: "asking", agent: "claude", model: "sonnet", blockedMs: 90_000, blockId: "fx-blk-office-kite", previousInfo: [{ kind: "message", text: "Two things before I build the popover." }],
            ask: {
                askId: "fx-office-kite-ask",
                oref: "block:fx-blk-office-kite",
                questions: [
                    { header: "Branch", question: "Keep the branch name, or rename it?", options: [{ label: "Keep feat/tray" }, { label: "Rename to feat/tray-popover" }] },
                    { header: "Tests", question: "Which tests should it add?", multiSelect: true, options: [{ label: "Unit" }, { label: "CDP" }] },
                ],
            },
        },
    ];
}

// the worker cockpit-office-controls seats at its run's t-1 (scripts/cdp/cockpitofficescenarios.mjs): runId is the
// task's child run, so the run's lineage seats it there
export function officeRunWorker(now, runId) {
    return { id: "fx-office-vole", name: "vole", project: "arcterm", task: "machine stats", state: "working", agent: "claude", model: "sonnet", activeMs: 300_000, activity: "reading the memory-pressure API", runId, blockId: "fx-blk-office-vole", previousInfo: [{ kind: "message", text: "Reading the memory-pressure API." }] };
}

// the cockpit-office-floors scenario's roster: the nine projects of the floors canvas's Main board (its FLOORS list),
// which floor each is on being the arrangement's (OFFICE_FLOORS_LAYOUT in scripts/cdp/cockpitofficescenarios.mjs) and
// their runs the office runs hook's (OFFICE_FLOORS_RUNS there). arcterm holds seven agents in a room that seats four: its
// two asking agents sort so that Changelog pass (c) sits and Tray popover (t) is past the first four, in its chip.
// "idle" is idle past the Finished window, in the lounge; "done" is idle just inside it, asleep at its desk.
function officeFloors(now) {
    const said = (text) => [{ kind: "message", text }];
    const HARNESS = { claude: "sonnet", codex: "gpt", pi: "pi" };
    const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const A = (project, name, state, agent = "claude") => {
        const id = `fx-floors-${slug(project ?? "home")}-${slug(name)}`;
        const base = { id, name, task: name, agent, model: HARNESS[agent], blockId: `fx-blk-${id.slice(3)}`, previousInfo: said(`Working on ${name}.`) };
        if (project) base.project = project;
        if (state === "asking") {
            return {
                ...base,
                state,
                blockedMs: 120_000,
                ask: {
                    askId: `${id}-ask`,
                    oref: `block:${base.blockId}`,
                    questions: [{ header: "Next", question: `Carry on with ${name}?`, options: [{ label: "Carry on" }, { label: "Wait" }] }],
                },
            };
        }
        if (state === "working") return { ...base, state, activeMs: 600_000, activity: "running tests" };
        return { ...base, state: "idle", idleSince: state === "done" ? now - 60_000 : now - 9 * 60_000 };
    };
    return [
        A(undefined, "Scratch notes", "working"),
        A(undefined, "Tidy downloads", "idle", "pi"),
        A("portfolio-journal", "Import broker CSV", "idle"),
        A("vnstock-js", "Docs examples", "done"),
        A("vnstock-js", "MCP watchlist", "working", "codex"),
        A("vnstock-js-docs", "Blog draft", "idle"),
        A("arcterm", "Canvas gallery", "working"),
        A("arcterm", "Changelog pass", "asking"),
        A("arcterm", "Land queue review", "working", "codex"),
        A("arcterm", "Office floors", "working"),
        A("arcterm", "Sleepwatch", "done", "pi"),
        A("arcterm", "Tray popover", "asking"),
        A("arcterm", "Worktree cleanup", "idle"),
        A("cuscofi-app", "Checkout flow", "working"),
        A("cuscofi-app", "Locale fixes", "idle", "pi"),
        A("mit-thesis", "Related work", "idle"),
        A("cuscofi-production", "Nginx certs", "working", "codex"),
        A("chotkeo", "Deal scraper", "asking"),
        A("chotkeo", "Price alerts", "working", "pi"),
    ];
}

// the cockpit office's bench: 48 agents over 6 projects, every state, 2 asking
const BENCH_PROJECTS = ["arcterm", "mozox", "thesis", "cuscofi", "notes", "infra"];
function officeBench(now) {
    const out = [];
    for (let i = 0; i < 48; i++) {
        const slot = Math.floor(i / 6);
        const base = {
            id: `fx-bench-${i}`,
            name: `bench ${String(i).padStart(2, "0")}`,
            project: BENCH_PROJECTS[i % 6],
            task: `bench task ${i}`,
            agent: ["claude", "codex", "pi", "agy"][i % 4],
            model: "sonnet",
            blockId: `fx-blk-bench-${i}`,
            previousInfo: [{ kind: "message", text: `bench agent ${i}` }],
        };
        if (slot === 0 && i < 2) {
            out.push({ ...base, state: "asking", blockedMs: 60_000, ask: { askId: `fx-bench-ask-${i}`, oref: `block:fx-blk-bench-${i}`, questions: [{ header: "Go", question: "Carry on?", options: [{ label: "Yes" }, { label: "No" }] }] } });
        } else if (slot < 4) {
            out.push({ ...base, state: "working", activeMs: 300_000, activity: "working" });
        } else if (slot === 4) {
            out.push({ ...base, state: "idle", idleSince: now - 60_000 });
        } else if (slot < 7) {
            out.push({ ...base, state: "idle", idleSince: now - 6 * 60_000 });
        } else {
            out.push({ ...base, state: "idle", idleSince: now - 12 * 60_000 });
        }
    }
    return out;
}

// the christmas-theme scenario's roster (scripts/cdp/scenarios.mjs, docs/superpowers/specs/2026-11-05-christmas-theme-design.md):
// one project room, north-pole, with one agent finished (idle inside the Finished window, asleep at its desk) and one
// asking. Two desks leave the room's desk row a free place, so it has a tree spot. The run whose done tasks add gifts
// at the room's table is handed to the office through its dev hook (floorsRun in scripts/cdp/cockpitofficescenarios.mjs).
export const CHRISTMAS_ASKER = "fx-xmas-rudolph";
function christmasOffice(now) {
    return [
        {
            id: "fx-xmas-elf",
            name: "elf",
            project: "north-pole",
            task: "wrap the release notes",
            state: "idle",
            agent: "claude",
            model: "sonnet",
            idleSince: now - 60_000,
            blockId: "fx-blk-xmas-elf",
            previousInfo: [{ kind: "message", text: "Wrapped the release notes." }],
        },
        {
            id: CHRISTMAS_ASKER,
            name: "rudolph",
            project: "north-pole",
            task: "route the sleigh",
            state: "asking",
            agent: "claude",
            model: "opus",
            blockedMs: 120_000,
            blockId: "fx-blk-xmas-rudolph",
            previousInfo: [{ kind: "message", text: "Two routes over the fjord. Need a pick." }],
            ask: {
                askId: "fx-xmas-rudolph-ask",
                oref: "block:fx-blk-xmas-rudolph",
                questions: [
                    {
                        header: "Route",
                        question: "Fly the coast or cross the fjord?",
                        options: [{ label: "The coast (Recommended)" }, { label: "The fjord" }],
                    },
                ],
            },
        },
    ];
}

// the agent-header scenario's roster (scripts/cdp/scenarios-agent-header.mjs, docs/superpowers/specs/2026-12-17-agent-header-
// compact-design.md): one agent per case of the header's boards. `links` holds what the scenario made for it: the lead's
// real run, the worker's run (seeded in the page with a dag that names its task), the Chat agent's initiative, the busy
// agent's initiative and the one run it started, and the lead run a finished worker belongs to. Without them
// (`npm run cockpit:fixtures -- agent-header`) the lead and the worker read as plain sessions, and the busy agent and the
// finished worker are left out. The worker sits before the lead, so the run's lineage is built from the worker's dag,
// which names its task.
//   plain   idle, two runs it started (the run menu)      busy    working, an initiative and one run (Menus-working)
//   chat    working, an initiative                        ship    idle, edited: Ship (the scenario reads its repo as dirty)
//   worker  a run's worker with a heavy command queued    done    idle, its last turn committed: ✓ Close
//   lead    asking, a run's lead                          review  asking a Spec review: the amber review button
//   failed  its start failed                              asleep  its process freed
//   canvas  holds a canvas (the Canvas option)            ended   a done task's worker: no terminal (Menus-ended)
export const AGENT_HEADER_IDS = {
    plain: "fx-hdr-plain",
    chat: "fx-hdr-chat",
    worker: "fx-hdr-worker",
    lead: "fx-hdr-lead",
    failed: "fx-hdr-failed",
    busy: "fx-hdr-busy",
    ship: "fx-hdr-ship",
    done: "fx-hdr-done",
    review: "fx-hdr-review",
    asleep: "fx-hdr-asleep",
    canvas: "fx-hdr-canvas",
};
// the finished worker's id is its lead run's: ended:<run>:<task> (frontend/app/view/agents/runlineage.ts endedWorkerId)
export const AGENT_HEADER_ENDED_TASK = "T4";
export const AGENT_HEADER_REVIEW_DOC = "docs/superpowers/specs/2026-12-17-agent-header-compact-design.md";
export function agentHeader(now, links = {}) {
    const said = (text) => [{ kind: "message", text }];
    const blk = (id) => `fx-blk-${id.slice(3)}`;
    const ctx = (contextpct) => ({ contextpct, contextmax: 200000 });
    const { plain, chat, worker, lead, failed, busy, ship, done, review, asleep, canvas } = AGENT_HEADER_IDS;
    const more = [
        ...(links.busyEffortId != null
            ? [{ id: busy, name: "Quiet hours for notifications", project: "mit-thesis", task: "Quiet hours", state: "working", agent: "claude", model: "opus 4.5", usage: ctx(33), activeMs: 150_000, activity: "editing notify.ts", blockId: blk(busy), previousInfo: said("Adding the quiet hours."), effortId: links.busyEffortId }]
            : []),
        { id: ship, name: "Rewrite the evaluation chapter and rerun every experiment", project: "mit-thesis", task: "Rewrite the evaluation", state: "idle", agent: "claude", model: "sonnet 4.5", usage: ctx(48), idleSince: now - 45_000, edited: true, blockId: blk(ship), previousInfo: said("Rewrote the evaluation.") },
        { id: done, name: "Update the changelog", project: "mit-thesis", task: "Update the changelog", state: "idle", agent: "claude", model: "opus 4.5", usage: ctx(27), idleSince: now - 20_000, committed: true, blockId: blk(done), previousInfo: said("Committed the changelog.") },
        {
            id: review,
            name: "Write the header spec",
            project: "mit-thesis",
            task: "Write the header spec",
            state: "asking",
            agent: "claude",
            model: "opus 4.5",
            usage: ctx(55),
            blockedMs: 40_000,
            blockId: blk(review),
            previousInfo: said("The spec is written."),
            ask: {
                askId: "fx-hdr-review-ask",
                oref: `block:${blk(review)}`,
                questions: [{ header: "Spec review", question: [AGENT_HEADER_REVIEW_DOC, "One row in the top bar.", "- 1. Place", "- 3. The header row"].join("\n"), options: [{ label: "Approve" }, { label: "Request changes" }] }],
            },
        },
        { id: asleep, name: "Plan the ASIACCS rebuttal", project: "mit-thesis", task: "Plan the rebuttal", state: "idle", agent: "claude", model: "opus 4.5", usage: ctx(37), idleSince: now - 3_600_000, sleeping: { since: now - 3_000_000, freedBytes: 320_000_000 }, blockId: blk(asleep), previousInfo: said("Planned the rebuttal.") },
        { id: canvas, name: "Sketch the new header", project: "mit-thesis", task: "Sketch the header", state: "idle", agent: "claude", model: "sonnet 4.5", usage: ctx(21), idleSince: now - 90_000, blockId: blk(canvas), previousInfo: said("Drew the boards.") },
        ...(links.endedRunId != null
            ? [{ id: `ended:${links.endedRunId}:${AGENT_HEADER_ENDED_TASK}`, name: "Parse the ledger", project: "arcterm", task: "Parse the ledger", state: "idle", agent: "claude", model: "sonnet 4.5", idleSince: now - 600_000, previousInfo: said("Parsed the ledger.") }]
            : []),
    ];
    return [
        { id: plain, name: "Pull history and sync", project: "mit-thesis", task: "Pull history and sync", state: "idle", agent: "claude", model: "opus 4.5", usage: ctx(42), idleSince: now - 60_000, blockId: blk(plain), previousInfo: said("Synced the pull history.") },
        { id: chat, name: "Fix table 4.2 and chapter 5 figures", project: "mit-thesis", task: "Fix table 4.2", state: "working", agent: "claude", model: "sonnet 4.5", usage: ctx(59), activeMs: 240_000, activity: "editing chapter5.tex", blockId: blk(chat), previousInfo: said("Fixing table 4.2."), ...(links.effortId ? { effortId: links.effortId } : {}) },
        { id: worker, name: "servicesmodel worker", project: "arcterm", task: "Write servicesmodel.ts", state: "working", agent: "claude", model: "sonnet 4.5", usage: ctx(64), activeMs: 120_000, activity: "running the build", blockId: blk(worker), previousInfo: said("Writing servicesmodel.ts."), ...(links.workerRunId ? { runId: links.workerRunId } : {}) },
        {
            id: lead,
            name: "Schedule runs",
            project: "arcterm",
            task: "Schedule runs",
            state: "asking",
            agent: "claude",
            model: "opus 4.5",
            usage: ctx(61),
            blockedMs: 90_000,
            blockId: blk(lead),
            previousInfo: said("Two ways to keep the schedule."),
            ask: { askId: "fx-hdr-lead-ask", oref: `block:${blk(lead)}`, questions: [{ header: "Store", question: "Where should the schedule live?", options: [{ label: "The run store (Recommended)" }, { label: "A config file" }] }] },
            ...(links.leadRunId ? { runId: links.leadRunId } : {}),
        },
        { id: failed, name: "Check secrets before push", project: "arcterm", task: "Check secrets before push", state: "idle", agent: "claude", startError: "claude: command not found", idleSince: now - 30_000, blockId: blk(failed), previousInfo: [] },
        ...more,
    ];
}

export const SCENARIOS = {
    "agent-header": agentHeader,
    "christmas-office": christmasOffice,
    office,
    "office-controls": officeControls,
    "office-floors": officeFloors,
    "office-bench": officeBench,
    mixed,
    "all-asking": allAsking,
    heavy,
    empty,
    "doc-review-mode": docReviewMode,
};
