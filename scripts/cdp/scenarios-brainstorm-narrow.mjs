// brainstorm-narrow: brainstorm mode at narrow widths. Chat's question card is held to 640, 440 and 360px (a board open
// beside Chat, a split grid), and the rail's Brainstorm tab is checked at its own widths, the 600px it opens at and the 360px
// minimum its grip's Home key sets (docs/superpowers/specs/2026-12-14-brainstorm-in-right-rail-design.md P5, P8): the question,
// the judge's wait and the design to confirm are the tab's while the brainstorm talks, and the center's stacked column is
// only the review's now. At each width nothing may be squeezed to a word a line or pushed past the edge. The fixture is
// chat-brainstorm-review's: one Claude agent over a real tab, a fixture roster row, a throwaway project with a brainstorm
// file the steps rewrite.
//
// What is drawn: a question whose options carry pros and cons, the agent's pick and one board per option (so each row has
// its Board chip and the footer reads "Pros and cons are there too" beside Decided 8), a judge weighing five approaches,
// and a design to confirm. What each width is judged by (AUDIT): an element whose own text has three or more words drawn
// under 90px wide on as many lines as words (squeezed), and an element past the right edge of the nearest box that clips
// it, when that box is the audited root or above it (overflow).
//
// Chat draws its question card only while the rail is closed or on another tab, so step 1 closes the rail the question's
// first open made, and the later steps open it again on Brainstorm.

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";

const NAME = "brainstorm narrow";
const PROJECT = "verify-brainstorm-narrow";
const TOPIC = "harness-method";
const HINTS_KEY = "brainstorm.hintsSeen";
const WAIT_MS = 15000;
const WIDTHS = [640, 440, 360];
const BOARDS = ["A-opus-proposer.dc.html", "B-same-model.dc.html", "C-gepa-default.dc.html"];

const DECIDED = [
    ["goal", "Goal", "Show the harness beats direct best-of-k at the same token budget."],
    ["baseline", "Baseline", "Direct best-of-k with the study's own model."],
    ["budget", "Token budget", "The direct run's tokens per case cap every arm."],
    ["split", "Train and test", "Cases split once, before any search."],
    ["leak", "Leak gate", "No test case is read while the harness is trained."],
    ["fitness", "Fitness", "Tier-2 pass per case under the token cap."],
    ["search", "Search", "GEPA over the harness's prompt and tools."],
    ["report", "What is reported", "Pass rate with its interval, and tokens per case."],
];

const yours = (id, title, gist) => ({ id, title, state: "yours", body: gist, gist, from: "answer" });

const QUESTION = {
    n: 8,
    part: "proposer",
    text: "Which model writes the harness edits, and how is it kept apart from the model the cases run on?",
    why: "GEPA has two roles: a proposer that reads the traces and writes edits, and a task model that runs inside the harness. The task model is fixed by the headline's token parity, so the choice is the proposer's.",
    read: "Lean (a): a strong proposer only runs at train time, so it cannot leak into the test, and the task model stays the study's.",
    options: [
        {
            label: "Proposer = strong model (Opus); task model = the study's",
            detail: "Opus writes the edits at train time; the cases run on the study's model for token parity.",
            pick: true,
            pros: ["The best harness §18 can find."],
            cons: ["Train costs more."],
        },
        {
            label: "Proposer = the study's model (DeepSeek)",
            detail: "One model writes the edits and runs the cases.",
            pros: ["A single-model story."],
            cons: ["A weak proposer may cap §18."],
        },
        {
            label: "Proposer = GEPA's default reflection model",
            detail: "Use the model GEPA ships for reflection.",
            pros: ["No choice to defend."],
            cons: ["Not tuned to this harness."],
        },
    ],
};

const APPROACHES = [
    { name: "Strong proposer, fixed task model", description: "Opus proposes at train time, the study's model runs the cases.", facts: ["consult.go counts cache reads.", "The harness is frozen after train."] },
    { name: "Single model throughout", description: "The study's model proposes and runs.", facts: ["Pilot 07/11: Sonnet refused the harness step."] },
    { name: "GEPA's default reflection", description: "The model GEPA ships.", facts: [] },
    { name: "Two proposers, keep the better harness", description: "Run both proposers and keep the harness that scores higher on train.", facts: ["Doubles the train cost."] },
    { name: "Proposer rotates per generation", description: "Alternate the proposer each generation of the search.", facts: ["GEPA takes one reflection model per run."] },
];

const base = (over = {}) => ({
    v: 1,
    title: "Harness method on the board",
    spec: "docs/superpowers/specs/2026-11-30-harness-method-design.md",
    canvas: TOPIC,
    question: null,
    working: null,
    parts: [
        ...DECIDED.map(([id, t, g]) => yours(id, t, g)),
        { id: "proposer", title: "Proposer model", state: "asked", body: "", boards: BOARDS },
    ],
    history: [],
    done: false,
    check: null,
    run: null,
    ...over,
});

const FILES = {
    question: base({ question: QUESTION }),
    judging: base({
        question: { n: 8, part: "proposer", text: QUESTION.text, why: QUESTION.why, approaches: APPROACHES },
        working: "The judge is weighing 5 approaches.",
    }),
    review: base({
        done: true,
        parts: [
            ...DECIDED.map(([id, t, g], i) =>
                i < 3 ? { id, title: t, state: "guess", body: g, gist: g, from: "agent's call" } : yours(id, t, g)
            ),
            { id: "proposer", title: "Proposer model", state: "yours", body: "Opus proposes.", gist: "Opus proposes.", boards: [BOARDS[0]] },
        ],
    }),
};

const layerOf = (id) => `document.querySelector('[data-agent-chat="${id}"]')`;
const cardOf = (id) => `${layerOf(id)}?.querySelector('[data-chat-bscard-kind="question"]')`;
const PANE = `document.querySelector("[data-brainstorm-pane]")`;
// the rail's Brainstorm tab: its root, the talk view in it, the "Review the design" button, and the grip on the rail's left edge
const TAB = `document.querySelector("[data-rail-brainstorm]")`;
const TALK = `document.querySelector("[data-brainstorm-talk]")`;
const TAB_REVIEW = `document.querySelector("[data-rail-brainstorm-review]")`;
const GRIP = `document.querySelector('aside[aria-label="Agent details"] [role="separator"][aria-label="Resize panel"]')`;
// the rail's own keys, which the scenario changes (the grip's stored width, whether the rail is open and its tab) and puts back
const RAIL_KEYS = ["agent.rail.visible", "agent.rail.tab", "agent.rail.brainstormWidth"];

// what is squeezed or pushed out inside `root` (see the header)
const AUDIT = (rootExpr) => `(() => {
    const root = ${rootExpr};
    if (!root) return null;
    const rb = root.getBoundingClientRect();
    const bad = [];
    const clipper = (el) => {
        for (let a = el.parentElement; a; a = a.parentElement) {
            const s = getComputedStyle(a);
            if (s.overflowX !== "visible" || a === root) return a;
        }
        return root;
    };
    for (const el of root.querySelectorAll("*")) {
        const cs = getComputedStyle(el);
        if (cs.display === "none" || cs.visibility === "hidden") continue;
        const b = el.getBoundingClientRect();
        if (b.width === 0 || b.height === 0) continue;
        const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(" ").trim();
        const words = own === "" ? 0 : own.split(/\\s+/).length;
        if (words >= 3 && cs.textOverflow !== "ellipsis") {
            const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.4;
            const lines = Math.round(b.height / lh);
            if (b.width < 90 && lines >= Math.min(words, 3)) bad.push({ kind: "squeezed", text: own.slice(0, 48), w: Math.round(b.width), lines });
        }
        const c = clipper(el);
        if (c === root || c.contains(root)) {
            if (b.right > rb.right + 1) bad.push({ kind: "overflow", tag: el.tagName.toLowerCase(), text: (el.textContent ?? "").trim().slice(0, 48), over: Math.round(b.right - rb.right) });
        }
        if ((cs.overflowX === "auto" || cs.overflowX === "scroll") && el.scrollWidth > el.clientWidth + 1) {
            bad.push({ kind: "hscroll", tag: el.tagName.toLowerCase(), over: el.scrollWidth - el.clientWidth });
        }
    }
    return { w: Math.round(rb.width), n: bad.length, bad: bad.slice(0, 8) };
})()`;

export default function (kit) {
    const { waveService, polishWaitFor, polishNap, ahReload, waitForProjectInConfig, UI_ROUTE, GRID_KEY, GRID_EMPTY, bsSeeHints } = kit;
    const { makeTab, closeTabs } = AC.tabFixtures({ waveService });
    const LS_KEYS = [GRID_KEY, "agent.chatmode", HINTS_KEY, ...RAIL_KEYS];

    // This scenario's kit is CBR_KIT, which has not got scenarios.mjs's talk-phase helpers (bsShowTalk, bsCloseRail, bsRailTab of
    // BS_KIT), so these are theirs, kept to what the steps use. The rail is aside[aria-label="Agent details"]; its tab strip is
    // drawn only while it is open (collapsed it is one button labelled like the aside, and the strip's own collapse button is
    // "Collapse panel"), and its tabs carry data-rail-key
    const DETAILS = `document.querySelector('aside[aria-label="Agent details"]')`;
    const DETAILS_TABS = `${DETAILS}?.querySelector('[role="tablist"][aria-label="Agent panel"]')`;
    // the key of the rail's tab on show ("brainstorm", ...), null while the rail is hidden
    const bsRailTab = (h) => h.ev(`${DETAILS_TABS}?.querySelector('[role="tab"][aria-selected="true"]')?.getAttribute("data-rail-key") ?? null`);
    // the rail open on the Brainstorm tab; true once its talk view or its timeline is drawn
    async function bsShowTalk(h) {
        if ((await bsRailTab(h)) == null) {
            await h.ev(`${DETAILS}?.querySelector('button[aria-label="Agent details"]')?.click()`);
            await polishWaitFor(h, `!!${DETAILS_TABS}`, 2000);
        }
        if ((await bsRailTab(h)) !== "brainstorm") {
            await h.ev(`${DETAILS_TABS}?.querySelector('[role="tab"][data-rail-key="brainstorm"]')?.click()`);
        }
        return polishWaitFor(h, `!!${TALK} || !!${DETAILS}?.querySelector("[data-rail-brainstorm]")`, 3000);
    }
    // the rail hidden with its own collapse button; true once its tab strip is gone
    async function bsCloseRail(h) {
        if ((await bsRailTab(h)) == null) return true;
        await h.ev(`${DETAILS}?.querySelector('button[aria-label="Collapse panel"]')?.click()`);
        return polishWaitFor(h, `!${DETAILS_TABS}`, 3000);
    }

    const rosterRows = (ctx) => [
        {
            project: PROJECT,
            task: "",
            agent: "claude",
            model: "opus",
            state: "idle",
            idleSince: Date.now() - 60_000,
            usage: { contextpct: 42 },
            id: ctx.tab.tabId,
            name: NAME,
            blockId: ctx.tab.blockId,
            transcriptPath: ctx.transcript,
        },
    ];

    async function writeBrainstorm(h, ctx, file) {
        mkdirSync(dirname(ctx.bsFile), { recursive: true });
        writeFileSync(ctx.bsFile, JSON.stringify(file, null, 2));
        await h.rpc("uireveal", { address: `brainstorm:${TOPIC}`, callerblockid: ctx.tab.blockId, callercwd: ctx.cwd }, UI_ROUTE);
    }

    return [
        {
            name: "brainstorm-narrow",
            surface: "agent",
            async arrange(h) {
                const ctx = {
                    dir: mkdtempSync(join(tmpdir(), "verify-bsn-")),
                    cwd: mkdtempSync(join(tmpdir(), "verify-bsn-project-")),
                    prev: {},
                };
                let at = "reading the keys";
                try {
                    for (const k of LS_KEYS) ctx.prev[k] = await h.ev(`localStorage.getItem(${JSON.stringify(k)})`);
                    at = "making the project";
                    const git = (...args) => execFileSync("git", ["-C", ctx.cwd, "-c", "user.email=v@v", "-c", "user.name=v", ...args], { stdio: "pipe" });
                    git("init", "-q", "--initial-branch=main");
                    writeFileSync(join(ctx.cwd, "README.md"), "# harness\n");
                    git("add", ".");
                    git("commit", "-qm", "seed");
                    ctx.bsFile = join(ctx.cwd, ".superpowers", "brainstorm", TOPIC, "brainstorm.json");
                    const project = join(ctx.cwd, ".superpowers", "design", TOPIC, "project");
                    mkdirSync(project, { recursive: true });
                    for (const b of BOARDS) writeFileSync(join(project, b), `<!doctype html><title>${b}</title><p>${b}</p>`);
                    writeFileSync(join(project, "canvas.json"), JSON.stringify({ boards: Object.fromEntries(BOARDS.map((b) => [b, { w: 1440 }])), order: BOARDS }));
                    await h.rpc("createproject", { name: PROJECT, path: ctx.cwd });
                    ctx.project = PROJECT;
                    await waitForProjectInConfig(h, PROJECT);
                    at = "writing the transcript";
                    const t = (s) => ({ cwd: ctx.dir, ts: new Date(Date.now() - 3_600_000 + s * 1000).toISOString() });
                    ctx.transcript = AC.writeTranscript(ctx.dir, "brainstorm-narrow", [
                        AC.userText("brainstorm the harness method", t(0)),
                        AC.assistantText("Question 8 is on the card.", t(2)),
                    ]);
                    at = "resetting the grid";
                    await h.ev(`localStorage.setItem(${JSON.stringify(GRID_KEY)}, ${JSON.stringify(JSON.stringify(GRID_EMPTY))})`);
                    await h.ev(`localStorage.removeItem("agent.chatmode")`);
                    // a fresh Brainstorm tab: no dragged width, so it opens at its default, and the rail's tab is the context's
                    await h.ev(`(() => { for (const k of ${JSON.stringify(["agent.rail.brainstormWidth", "agent.rail.tab"])}) localStorage.removeItem(k); return true; })()`);
                    if (typeof bsSeeHints === "function") await bsSeeHints(h);
                    if (!(await ahReload(h))) throw new Error("the page did not come back after the reload");
                    await h.goto("agent");
                    at = "making the tab";
                    ctx.tab = await makeTab(h, ctx, { label: NAME, blockMeta: { view: "term", controller: "shell", "cmd:cwd": "~" } });
                    await AC.setRoster(h, rosterRows(ctx));
                } catch (e) {
                    ctx.arrangeError = `${at}: ${String(e?.message ?? e)}`;
                }
                return ctx;
            },

            async assert(h, ctx) {
                const steps = [];
                const rec = (step, ok, detail) => steps.push({ step, ok: !!ok, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
                if (ctx.arrangeError != null) {
                    rec("0. the fixture agent and its project", false, ctx.arrangeError);
                    return steps;
                }
                const A = ctx.tab.tabId;
                const shot = async (name) => {
                    try {
                        await h.shot(`cdp-shots/brainstorm-narrow-${name}.png`);
                    } catch (e) {
                        console.error(`brainstorm-narrow: the shot ${name} failed: ${e?.message ?? e}`);
                    }
                };
                const view = (v) =>
                    AC.agentPage(h, `const V = await mod("app/view/agents/agentview.ts"); V.setAgentView(${JSON.stringify(A)}, ${JSON.stringify(v)}, Date.now()); return true;`);
                // holds the audited root to a width; null lets it go
                const hold = (rootExpr, w) =>
                    h.ev(`(() => { const c = ${rootExpr}; if (!c) return false; ${w == null ? `c.style.removeProperty("max-width")` : `c.style.maxWidth = "${w}px"`}; return true; })()`);
                const sweep = async (label, rootExpr, auditExpr) => {
                    for (const w of WIDTHS) {
                        await hold(rootExpr, w);
                        await polishNap(450);
                        const got = await h.ev(AUDIT(auditExpr));
                        await shot(`${label}-${w}`);
                        rec(`${label} at ${w}px: nothing squeezed to a word a line or past the edge`, got != null && got.n === 0, got ?? "the root is not drawn");
                    }
                    await hold(rootExpr, null);
                };

                // The rail's Brainstorm tab at the widths a person gets it at: where it opens (the default, read from the grip), then
                // its minimum, which the grip's Home key sets. `rootExpr` is audited as it stands, since the rail's width is the
                // grip's, not a max-width held on it. The grip's value is the width the audit judges, so a step names it
                const gripNow = () => h.ev(`(() => { const g = ${GRIP}; return g ? { now: Number(g.getAttribute("aria-valuenow")), min: Number(g.getAttribute("aria-valuemin")), max: Number(g.getAttribute("aria-valuemax")) } : null; })()`);
                const homeKey = async () => {
                    const was = await gripNow();
                    if (was == null) return null;
                    await h.ev(`(() => { const g = ${GRIP}; g.focus(); g.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", code: "Home", bubbles: true, cancelable: true })); return true; })()`);
                    await polishWaitFor(h, `Number(${GRIP}?.getAttribute("aria-valuenow")) === ${was.min}`, 3000);
                    await polishNap(450);
                    return gripNow();
                };
                const auditTab = async (label, rootExpr) => {
                    await polishNap(450);
                    const grip = await gripNow();
                    const got = await h.ev(AUDIT(rootExpr));
                    await shot(`${label}-${grip?.now ?? "x"}`);
                    rec(`${label} at ${grip?.now ?? "?"}px: nothing squeezed to a word a line or past the edge`, grip != null && got != null && got.n === 0, { grip, audit: got ?? "the root is not drawn" });
                    return grip;
                };
                // the tab at its default, then its minimum (the width stays there for the steps after it)
                const sweepTab = async (label, rootExpr, atDefault = true) => {
                    if (atDefault) await auditTab(label, rootExpr);
                    const min = await homeKey();
                    rec(`${label}: the grip's Home key sets the tab's minimum, ${min?.min ?? "?"}px`, min != null && min.now === min.min, min);
                    await auditTab(label, rootExpr);
                };

                // 1. the question card in Chat: options with a pick and a Board chip each, the footer with Decided 8. The question's
                // first open puts the rail on Brainstorm and Chat gives its card way to a line that points there, so the rail is
                // closed once it has opened (the first open comes once per brainstorm, so it stays closed)
                await AC.focusAgent(h, A);
                await view("chat");
                await writeBrainstorm(h, ctx, FILES.question);
                await polishWaitFor(h, `${TALK} != null`, 5000);
                const railClosed = await bsCloseRail(h);
                const card = await polishWaitFor(h, `${cardOf(A)}?.getAttribute("data-chat-bscard-state") === "waiting"`, WAIT_MS);
                rec("1. the question card waits on the user (the rail closed, so Chat draws it)", card && railClosed, { card, railClosed });
                if (card) {
                    const conv = `${cardOf(A)}?.closest("[data-chat-conversation]")`;
                    await h.ev(`(() => { ${cardOf(A)}?.scrollIntoView({ block: "end" }); return true; })()`);
                    await sweep("1-chat-question", conv, cardOf(A));
                }

                // 2. the same question in the Brainstorm tab: at the width it opens at, then at its 360px minimum
                const shown = await bsShowTalk(h);
                const tabQ = await polishWaitFor(h, `!!${TALK}?.querySelector("[data-brainstorm-question]")`, WAIT_MS);
                rec("2. the Brainstorm tab shows the question", shown && tabQ && !(await h.ev(`!!${PANE}`)), { shown, tabQ });
                if (tabQ) await sweepTab("2-tab-question", TAB);

                // 3. the judge weighing five approaches, in the tab at its minimum
                await writeBrainstorm(h, ctx, FILES.judging);
                const judging = await polishWaitFor(h, `!!${TALK}?.querySelector("[data-brainstorm-approach]")`, WAIT_MS);
                rec("3. the tab lists the approaches the judge weighs", judging, { judging });
                if (judging) await auditTab("3-tab-judging", TAB);

                // 4. a design to confirm: the tab offers Review the design under its timeline, and the review itself is the
                // center's, as the stacked column the pane's widths hold
                await writeBrainstorm(h, ctx, FILES.review);
                const offer = await polishWaitFor(h, `!!${TAB_REVIEW}`, WAIT_MS);
                rec("4. the tab offers Review the design", offer && (await bsRailTab(h)) === "brainstorm", { offer });
                if (offer) await auditTab("4-tab-review", TAB);
                const opened = offer ? await h.ev(`(() => { const b = ${TAB_REVIEW}; const t = b?.matches("button") ? b : b?.querySelector("button"); t?.click(); return !!t; })()`) : false;
                const review = opened && (await polishWaitFor(h, `!!${PANE}?.querySelector("[data-brainstorm-review], [data-brainstorm-confirm-all]")`, WAIT_MS));
                rec("4b. Review the design puts the review in the center, asking to confirm the design", review, { opened, review });
                if (review) await sweep("4-pane-review", PANE, PANE);
                return steps;
            },

            async teardown(h, ctx) {
                const step = async (what, fn) => {
                    try {
                        await fn();
                    } catch (e) {
                        console.error(`brainstorm-narrow teardown: ${what} failed: ${e?.message ?? e}`);
                    }
                };
                if (ctx.tab != null) {
                    await step("detach the brainstorm", () =>
                        AC.agentPage(h, `const S = await mod("app/view/agents/brainstormstore.ts"); S.detachBrainstorm(${JSON.stringify(ctx.tab.tabId)}); return true;`)
                    );
                }
                await step("restore the roster", () => AC.restoreRoster(h));
                await step("close the fixture tab", () => closeTabs(h, ctx));
                if (ctx.project != null) {
                    await step("remove the project", async () => {
                        await h.rpc("deleteproject", { name: ctx.project });
                        const norm = (p) => (p || "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
                        const channels = (await h.rpc("getchannels", null))?.channels ?? [];
                        for (const c of channels.filter((c) => norm(c.projectpath) === norm(ctx.cwd))) {
                            await h.rpc("deletechannel", { channelid: c.oid });
                        }
                    });
                }
                await step("restore the keys", () =>
                    h.ev(`(() => {
                        for (const [k, v] of Object.entries(${JSON.stringify(ctx.prev ?? {})})) {
                            if (v == null) localStorage.removeItem(k);
                            else localStorage.setItem(k, v);
                        }
                        return true;
                    })()`)
                );
                await step("reload onto the live roster", () => ahReload(h));
                for (const dir of [ctx.dir, ctx.cwd]) {
                    if (dir) await step(`remove ${dir}`, () => rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 }));
                }
                await step("go home", () => h.goto("cockpit"));
            },
        },
    ];
}
