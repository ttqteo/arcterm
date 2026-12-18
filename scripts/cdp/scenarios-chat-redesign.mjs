// The Chat redesign (docs/superpowers/specs/2026-11-11-chat-redesign-design.md, plan 2026-11-11-chat-redesign.md Task 7):
// a floating message box that changes shape by state, step lines that fold into one worded line, the frosted suggestion
// panel, the type rhythm, the brainstorm question card in the conversation, the jump button, and frame timing while
// blocks stream in. It is written against the spec's DOM contract ("Builder decisions"), not against the components:
// [data-chat-box][data-chat-box-state], [data-chat-box-layout] (row or grown: the one-line box of
// 2026-11-17-chat-calm-turn-design.md section 6, steps 1, 2, 6b, 18 and 18d), [data-chat-under] (the model and
// context under the box), [data-chat-fade], [data-chat-send], [data-chat-stop],
// [data-chat-action-chip] (diff or terminal, each once it has something to show: steps 2, 6b, 20),
// [data-chat-suggest-chip] (step 18, the suggested replies; window.__chatSuggestFake answers their model call),
// [data-chat-suggest-panel], [data-chat-step][data-chat-step-running], [data-chat-step-chip], [data-chat-step-more],
// [data-chat-step-fold] and [data-chat-step-calls] (step 7b, a run of edits of one file as one line),
// [data-chat-bscard][data-chat-bscard-state], [data-chat-bscard-option], [data-chat-bscard-send],
// [data-chat-bscard-open], [data-chat-bscard-kind], [data-chat-bscard-answered], [data-chat-jump], and the existing
// data-chat-* attributes agent-chat reads. ([data-chat-bscard-pointer] is read only to assert it is gone: the builder check
// and the run are cards now, which scenarios-chat-brainstorm-review.mjs reads.)
//
// One fixture Claude agent over a real tab, a fixture roster row for it (the page's dev mock roster), a throwaway git
// project registered with the app (the `@` list needs a registered project), and a fixture transcript the steps append
// to the way Claude Code does. kit holds scenarios.mjs's helpers.
//
// The brainstorm card (steps 10 to 14c) is drawn only while the right rail is closed or on another tab: the first question of
// a brainstorm opens the rail on its Brainstorm tab, once, and while the rail shows that tab Chat draws one line that points to
// it in place of the question card (docs/superpowers/specs/2026-12-14-brainstorm-in-right-rail-design.md decisions 5 and 7,
// P7). Step 10 closes the rail once the question has opened it, and step 15, which detaches the brainstorm, puts it back as it
// was for the steps that measure the box beside it. scenarios-chat-brainstorm-review.mjs step 1c reads the line itself.
//
// Frame timing (step 16): `requestAnimationFrame` intervals while 30 assistant blocks land ~150 ms apart and the
// view follows the tail, with the bar at p95 <= 20 ms. Frame intervals are wall time, so they measure the machine as
// much as Chat: the step also reads the machine's CPU load over the same seconds (frametiming.mjs) and judges only the
// frames drawn while other processes left the machine at most half busy. A sample the machine never left quiet long
// enough is a skip that names the load, not a failure. The detail also carries the renderer main thread's CPU time per
// block (Performance.getMetrics ThreadTime): Chat's own cost, which other processes barely move, for a later bar.
//   main baseline (before the redesign, measured 2026-11-11 on main at 741a8c38a in a dev app of its own, one run on a
//   machine shared with other agents; steps 1-15 fail there except 8, since main has today's Chat):
//   p95 26.7 ms, worst frame 53.5 ms, p50 13.4 ms over 503 frames. main is already over the 20 ms bar at the p95.

import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";
import { waitDrawn } from "./drawn.mjs";
import { MIN_QUIET_MS, OTHERS_MAX, judgeFrames, loadWindows, startLoadSampler } from "./frametiming.mjs";

const NAME = "chat redesign main";
const PROJECT = "verify-chat-redesign";
const TOPIC = "sync-retry-policy";
const SENT_KEY = "chat.brainstorm.sent";
const HINTS_KEY = "brainstorm.hintsSeen";
const WAIT_MS = 15000;
const SHORT_MS = 5000;

// the frame-timing step: how many blocks, how far apart, and the bar
const BLOCKS = 30;
const BLOCK_GAP_MS = 150;
const FRAME_P95_MAX_MS = 20;
// the frames measured after the last block shows: its row's opening motion
const FRAME_SETTLE_MS = 1500;
// round trips that put the page's clock on the load sampler's: the shortest one is kept
const CLOCK_TRIPS = 5;

// --- the fixture transcript ---------------------------------------------------------------------------------------

const MARK_READ = "RETRY_MARK_READ";
const FILES = ["src/sync/client.ts", "src/sync/retry.ts", "src/sync/log.ts", "src/sync/config.ts", "src/sync/queue.ts"];
const ANSWER = "Exponential backoff";
const PROSE =
    "The sync client retries a failed request, and each attempt logs what it sent and what came back, so a stuck sync is easy to trace in the field. ";

// a reply with a heading and a paragraph: the type rhythm step reads both
const REPLY = `## What changed\n\nThe client now retries three times with exponential backoff. ${PROSE.repeat(2)}The retry count lives in one place, so changing it later is a one-line edit.`;

// --- the brainstorm fixtures --------------------------------------------------------------------------------------

const PARTS = [
    { id: "intent", title: "Intent and why", state: "yours", body: "The sync client survives a flaky network." },
    { id: "policy", title: "Retry policy", state: "asked", body: "" },
    { id: "logging", title: "What it logs", state: "open", body: "" },
];
const OPTIONS = [
    {
        label: "Exponential backoff",
        detail: "Wait twice as long after each failure, up to a cap.",
        pick: true,
        pros: ["Gentle on a struggling server.", "Needs no tuning per environment."],
        cons: ["Slower to recover from a one-off blip."],
    },
    { label: "Fixed delay", detail: "Wait the same time between every attempt." },
    { label: "No retry", detail: "Fail at once and let the caller decide." },
];
const READ = "Backoff is the safe default: a fixed delay is simpler but hammers a struggling server, and no retry pushes the work onto every caller.";
const Q1 = {
    n: 1,
    part: "policy",
    text: "Which retry policy should the sync client use?",
    why: "A flaky network fails in bursts, so a retry that waits longer each time is gentler on the server than one that retries at once.",
    read: READ,
    options: OPTIONS,
};
const APPROACHES = ["Backoff with jitter", "Fixed delay", "Circuit breaker", "Retry budget", "Queue and replay"].map((name) => ({
    name,
    description: `${name} for the sync client's requests.`,
    facts: ["The client has one entry point for requests."],
}));
const WEIGHING = { n: 1, part: "policy", text: Q1.text, why: Q1.why, approaches: APPROACHES };
const brainstormFile = (over) => ({
    v: 1,
    title: "Sync client retries",
    spec: "docs/superpowers/specs/2026-11-11-sync-retry-design.md",
    question: Q1,
    working: null,
    parts: PARTS,
    history: [],
    done: false,
    check: null,
    run: null,
    ...over,
});
const ANSWERED_PARTS = PARTS.map((p) => (p.id === "intent" ? p : { ...p, state: "yours", body: "Exponential backoff, capped at 30 seconds." }));
const ANSWERED_HISTORY = [{ kind: "question", n: 1, q: Q1.text, a: ANSWER, into: ["policy"], options: OPTIONS, picked: 0, part: "policy" }];
const CHECK_STAGE = brainstormFile({
    question: null,
    done: true,
    parts: ANSWERED_PARTS,
    history: ANSWERED_HISTORY,
    check: {
        yours: [{ q: "Should a failed sync also page on-call, or only log?", why: "Paging needs the client to hold the on-call credentials." }],
        calls: [],
        answered: [],
        touched: [],
    },
});
const FILES_BRAINSTORM = {
    open: brainstormFile({}),
    weighing: brainstormFile({ question: WEIGHING, working: "The judge is weighing 5 approaches." }),
    multi: brainstormFile({ question: { ...Q1, multi: true } }),
    answered: brainstormFile({ question: null, parts: ANSWERED_PARTS, history: ANSWERED_HISTORY }),
    check: CHECK_STAGE,
};
const QUESTION_PLACEHOLDER = "Answer question 1 in your own words, or pick A–C above";

// --- page expressions -----------------------------------------------------------------------------------------------

const layerOf = (id) => `document.querySelector('[data-agent-chat="${id}"]')`;
const scrollerOf = (id) => `document.querySelector('[data-agent-chat="${id}"] .overflow-y-auto')`;
const boxOf = (id) => `${layerOf(id)}?.querySelector("[data-chat-box]")`;
const stateOf = (id) => `${boxOf(id)}?.getAttribute("data-chat-box-state") ?? null`;
const inputOf = (id) => `${layerOf(id)}?.querySelector("[data-chat-input]")`;
// an element a reader can see: it has a size and is not faded out or hidden
const SEEN = `((el) => { if (!el) return false; const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none" && Number(cs.opacity) > 0.05; })`;
const FLAT = `((el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim())`;
const lastFold = (id) => `[...(${layerOf(id)}?.querySelectorAll("[data-chat-work]") ?? [])].pop()?.querySelector("[data-fold]")`;
// A finished turn is one "Worked for" line over its answer (docs/superpowers/specs/2026-12-16-chat-calm-work-design.md): its
// stretches are inside it, out of sight until the line is pressed. The last turn's line, and whether the last stretch is drawn
const lastTurnLine = (id) => `[...(${layerOf(id)}?.querySelectorAll("[data-chat-turn-fold]") ?? [])].pop()`;
const lastStretchShown = (id) => `(() => { const w = [...(${layerOf(id)}?.querySelectorAll("[data-chat-work]") ?? [])].pop(); return !!w && w.getClientRects().length > 0; })()`;
// What waitDrawn waits on in the steps below (its root and its `still`: a value read once a frame, the same on the last three).
// None of them throws. Values are rounded to 0.1 px.
const px1 = `((n) => Math.round(n * 10) / 10)`;
// the box of the element `expr` names, or null
const rectStill = (expr) => `(() => { const r = (${expr})?.getBoundingClientRect(); return r ? [r.top, r.left, r.width, r.height].map(${px1}) : null; })()`;
// the composer's wrapper (the chips over the box are in it), and its box's rect with the top of each chip: the box's height
// follows a ResizeObserver and then a spring, and the chips that fit are decided by one and leave on an exit
const composerOf = (id) => `${layerOf(id)}?.querySelector("[data-agent-chat-composer]")`;
const composerStill = (id) => `(() => {
    const layer = ${layerOf(id)};
    const chips = [...(layer?.querySelectorAll("[data-chat-action-chip], [data-chat-suggest-chip]") ?? [])];
    return [${rectStill(`${layerOf(id)}?.querySelector("[data-chat-box]")`)}, chips.map((c) => ${px1}(c.getBoundingClientRect().top))];
})()`;
// the stretch of the last turn: how many [data-chat-step] rows are drawn (they go when their exit ends) and its height (its
// fold closes on a spring)
const stretchStill = (id) => `(() => {
    const layer = ${layerOf(id)};
    const w = [...(layer?.querySelectorAll("[data-chat-work]") ?? [])].pop();
    return [layer?.querySelectorAll("[data-chat-step]").length ?? null, w == null ? null : ${px1}(w.getBoundingClientRect().height)];
})()`;
// The composer's geometry (chat-compact-composer/Main.dc.html): the box and its layout (row or grown), `+`, the well,
// Send and Stop in it, the model and context on the line under it, and the chips (actions or replies) over it
const composerGeo = (id) => `(() => {
    const layer = ${layerOf(id)};
    const box = layer?.querySelector("[data-chat-box]");
    if (!box) return null;
    const R = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), h: Math.round(r.height) }; };
    const under = layer.querySelector("[data-chat-under]");
    return {
        layout: box.getAttribute("data-chat-box-layout"),
        box: R(box),
        plus: R(box.querySelector("[data-chat-plus]")),
        well: R(box.querySelector("[data-chat-well]")),
        send: R(box.querySelector("[data-chat-send]")),
        stop: R(box.querySelector("[data-chat-stop]")),
        under: R(under),
        model: R(under?.querySelector("[data-chat-model], [data-chat-model-label]")),
        context: R(under?.querySelector("[data-chat-context]")),
        chips: [...layer.querySelectorAll("[data-chat-action-chip], [data-chat-suggest-chip]")].map(R),
    };
})()`;
const mid = (r) => (r.top + r.bottom) / 2;
// one row 44px high: + at the left, the well, Send (or Stop) at the right, on the box's middle line
const oneRow = (g) => {
    const ctl = g?.send ?? g?.stop;
    return (
        g?.layout === "row" && Math.abs(g.box.h - 44) <= 1 && g.plus != null && g.well != null && ctl != null &&
        Math.abs(mid(g.plus) - mid(g.box)) <= 2 && Math.abs(mid(ctl) - mid(g.box)) <= 2 && g.plus.right <= g.well.left && g.well.right <= ctl.left
    );
};
// the model and the context under the box, at its right
const underBox = (g) =>
    g?.model != null && g.context != null && g.model.top >= g.box.bottom && g.context.top >= g.box.bottom &&
    g.box.right - g.context.right <= 16 && g.model.right <= g.context.left;
// the chips over the box
const chipsAbove = (g) => (g?.chips.length ?? 0) > 0 && g.chips.every((c) => c.bottom <= g.box.top);
// grown: the well on top, + and Send under it in one row at the bottom
const grownRows = (g) =>
    g?.layout === "grown" && g.box.h > 44 && g.plus != null && g.send != null && g.well != null &&
    g.plus.top >= g.well.bottom - 1 && g.send.top >= g.well.bottom - 1 && Math.abs(mid(g.plus) - mid(g.send)) <= 2 && g.plus.left < g.send.left;

const KEYS = {
    escape: { key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 },
    backspace: { key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 },
    enter: { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 },
    tab: { key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 },
    shiftEnter: { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 8 },
};

export default function (kit) {
    const { waveService, polishWaitFor, polishNap, ahReload, waitForProjectInConfig, UI_ROUTE, GRID_KEY, GRID_EMPTY, bsSeeHints, bsHoldAgent } = kit;
    const { makeTab, closeTabs } = AC.tabFixtures({ waveService });
    // the rail's visibility is a key too: step 10 closes the rail, and the teardown puts it back
    const LS_KEYS = [GRID_KEY, "agent.chatmode", SENT_KEY, HINTS_KEY, "agent.rail.visible"];

    // The rail beside Chat: the key of the tab on show ("brainstorm", "overview", ...), null while the rail is hidden (its tab
    // strip is drawn only while it is open), and the rail's visibility, read and set through its own atom (railstore.ts)
    const RAIL_TAB = `document.querySelector('aside[aria-label="Agent details"] [role="tablist"][aria-label="Agent panel"] [role="tab"][aria-selected="true"]')?.getAttribute("data-rail-key") ?? null`;
    const railVisible = (h) => AC.agentPage(h, `const R = await mod("app/view/agents/railstore.ts"); return globalStore.get(R.railVisibleAtom);`);
    const setRailVisible = (h, on) =>
        AC.agentPage(h, `const R = await mod("app/view/agents/railstore.ts"); globalStore.set(R.railVisibleAtom, ${JSON.stringify(on)}); return true;`);

    // A palette row by its key: Mod+P, the query typed, the row clicked (so another row ranked above it for the query cannot
    // run instead). The footer's version tag is gone, so About arcterm is how What's new opens now. Returns what went wrong,
    // or null.
    const PALETTE_INPUT = `document.querySelector('input[data-palette-input]')`;
    const PALETTE_TOGGLE = `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', code: 'KeyP', ${process.platform === "darwin" ? "metaKey" : "ctrlKey"}: true, bubbles: true }))`;
    const PALETTE_CLOSE = `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }))`;
    async function openPaletteRow(h, query, key) {
        const row = `${PALETTE_INPUT}?.closest('[role="dialog"]')?.querySelector('button[data-palette-key="${key}"]')`;
        // Mod+P toggles, so a palette an earlier step left open is closed first
        if (await h.ev(`!!${PALETTE_INPUT}`)) {
            await h.ev(PALETTE_CLOSE);
            await polishWaitFor(h, `!${PALETTE_INPUT}`, 2000);
        }
        await h.ev(PALETTE_TOGGLE);
        if (!(await polishWaitFor(h, `!!${PALETTE_INPUT}`, 4000))) return "Mod+P did not open the palette";
        await h.ev(`(() => {
            const el = ${PALETTE_INPUT};
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, ${JSON.stringify(query)});
            el.dispatchEvent(new Event("input", { bubbles: true }));
            return true;
        })()`);
        if (!(await polishWaitFor(h, `!!${row}`, 4000))) return `the palette has no ${key} row for "${query}"`;
        await h.ev(`${row}.click()`);
        return null;
    }

    const ts = (ctx, offsetMs = 0) => ({ cwd: ctx.dir, ts: new Date(Date.now() + offsetMs).toISOString() });
    const append = (ctx, ...lines) => appendFileSync(ctx.transcript, lines.join("\n") + "\n");

    // the roster row of the one agent; `patch` is the state under test (working, with its activity)
    const roster = (ctx, patch = {}) => [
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
            ...patch,
        },
    ];
    const WORKING = { state: "working", activity: "Reading retry.ts", activeMs: 30_000, idleSince: undefined };

    async function key(h, k) {
        for (const type of ["keyDown", "keyUp"]) await h.cdp("Input.dispatchKeyEvent", { type, ...k });
    }
    // the box emptied as a person does it: focus, Ctrl/Cmd+A, Backspace
    async function clearBox(h, id) {
        await h.ev(`(${inputOf(id)})?.focus()`);
        const mac = await h.ev(`/Mac/i.test(navigator.platform)`);
        for (const type of ["keyDown", "keyUp"]) {
            await h.cdp("Input.dispatchKeyEvent", { type, key: "a", code: "KeyA", windowsVirtualKeyCode: 65, modifiers: mac ? 4 : 2, commands: ["selectAll"] });
        }
        await key(h, KEYS.backspace);
        await polishNap(150);
    }
    async function typeInBox(h, id, text) {
        await h.ev(`(${inputOf(id)})?.focus()`);
        await h.cdp("Input.insertText", { text });
    }
    async function shot(h, name) {
        try {
            await h.shot(`cdp-shots/chat-redesign-${name}.png`);
        } catch (e) {
            console.error(`chat-redesign: the shot ${name} failed: ${e?.message ?? e}`);
        }
    }

    // writes the brainstorm file and has the page read it now: the agent's hook reveals after each write, which attaches
    // the brainstorm (the first time) and polls it
    async function writeBrainstorm(h, ctx, file) {
        mkdirSync(dirname(ctx.bsFile), { recursive: true });
        writeFileSync(ctx.bsFile, JSON.stringify(file, null, 2));
        await h.rpc("uireveal", { address: `brainstorm:${TOPIC}`, callerblockid: ctx.tab.blockId, callercwd: ctx.cwd }, UI_ROUTE);
    }
    // the card's state and what is in it, read in one call
    const readCard = (h, id) =>
        h.ev(`(() => {
            const flat = ${FLAT};
            const layer = ${layerOf(id)};
            const card = layer?.querySelector("[data-chat-bscard]");
            return {
                card: !!card,
                state: card?.getAttribute("data-chat-bscard-state") ?? null,
                options: layer?.querySelectorAll("[data-chat-bscard-option]").length ?? 0,
                ticks: card?.querySelectorAll('input[type="checkbox"], [role="checkbox"], [aria-checked]').length ?? 0,
                send: !!layer?.querySelector("[data-chat-bscard-send]"),
                open: !!layer?.querySelector("[data-chat-bscard-open]"),
                pointer: !!layer?.querySelector("[data-chat-bscard-pointer]"),
                checkCard: !!layer?.querySelector('[data-chat-bscard-kind="check"]'),
                answered: [...(layer?.querySelectorAll("[data-chat-bscard-answered]") ?? [])].map(flat),
                amber: !!card?.querySelector('[class*="bg-asking"], [class*="bg-warning"]'),
                waitingText: flat(card).includes("Waiting on you"),
                text: flat(card).slice(0, 200),
            };
        })()`);

    const scenario = {
        name: "chat-redesign",
        surface: "agent",
        async arrange(h) {
            const ctx = {
                dir: mkdtempSync(join(tmpdir(), "verify-chat-redesign-")),
                cwd: mkdtempSync(join(tmpdir(), "verify-chat-redesign-project-")),
                prev: {},
            };
            let at = "reading the keys";
            try {
                for (const k of LS_KEYS) ctx.prev[k] = await h.ev(`localStorage.getItem(${JSON.stringify(k)})`);
                at = "making the project";
                const git = (...args) => execFileSync("git", ["-C", ctx.cwd, "-c", "user.email=v@v", "-c", "user.name=v", ...args], { stdio: "pipe" });
                git("init", "-q", "--initial-branch=main");
                for (const f of [...FILES, "README.md", "notes.txt"]) {
                    mkdirSync(dirname(join(ctx.cwd, f)), { recursive: true });
                    writeFileSync(join(ctx.cwd, f), `// ${f}\nexport const retries = 0;\n`);
                }
                git("add", ".");
                git("commit", "-qm", "seed");
                ctx.bsFile = join(ctx.cwd, ".superpowers", "brainstorm", TOPIC, "brainstorm.json");
                await h.rpc("createproject", { name: PROJECT, path: ctx.cwd });
                ctx.project = PROJECT;
                await waitForProjectInConfig(h, PROJECT);

                at = "writing the transcript";
                // 24 earlier turns, so the conversation scrolls, then the request this run answers
                const base = Date.now() - 3_600_000;
                const o = (sec) => ({ cwd: ctx.dir, ts: new Date(base + sec * 1000).toISOString() });
                const lines = [];
                for (let i = 0; i < 24; i++) {
                    lines.push(AC.userText(`question ${i}: how does part ${i} of the sync client work?`, o(i * 10)));
                    lines.push(AC.assistantText(`Reply ${i}. ${PROSE.repeat(4)}`, o(i * 10 + 2)));
                }
                lines.push(AC.userText("make the sync client retry a failed request", o(300)));
                ctx.transcript = AC.writeTranscript(ctx.dir, "chat-redesign-main", lines);

                at = "resetting the grid";
                await h.ev(`localStorage.setItem(${JSON.stringify(GRID_KEY)}, ${JSON.stringify(JSON.stringify(GRID_EMPTY))})`);
                await h.ev(`localStorage.removeItem("agent.chatmode")`);
                await h.ev(`localStorage.removeItem(${JSON.stringify(SENT_KEY)})`);
                // the Brainstorm pane's first-open hint card is not what this scenario reads
                if (typeof bsSeeHints === "function") await bsSeeHints(h);
                if (!(await ahReload(h))) throw new Error("the page did not come back after the reload");
                // the suggested replies' model call is answered here, empty until step 18 sets its answers: no haiku call
                // runs, and no chip the steps before do not expect lands in the box
                await h.ev(`(() => { window.__chatSuggestFake = () => []; return true; })()`);
                await h.goto("agent");
                at = "making the tab";
                // a shell controller, as bsArrangeAgent / openCanvasTerminal give a terminal: a line the page sends the agent (the
                // brainstorm card's pick, step 14c) is typed there
                ctx.tab = await makeTab(h, ctx, { label: NAME, blockMeta: { view: "term", controller: "shell", "cmd:cwd": "~" } });
                at = "setting the roster";
                await AC.setRoster(h, roster(ctx));
                // A shell at its prompt with nothing under it reads as an agent that exited, and AgentPrompt refuses every line sent
                // to it (unreachablePrompt, "back at its shell prompt, its agent gone"): a nested shell stands in for the agent, so
                // the lines the cards send are typed. It is typed with the agent's terminal on screen, where its scrollback reads,
                // and the agent goes back to Chat after (scenarios-chat-brainstorm-review.mjs does the same). A hold that failed is
                // kept for step 14c, whose typed reply and clicked option send lines, and does not stop the steps that send none
                at = "holding the terminal";
                await AC.focusAgent(h, ctx.tab.tabId);
                await h.ev(`window.__arcChatMode.set(${JSON.stringify(ctx.tab.tabId)}, "terminal")`);
                const termUp = await polishWaitFor(h, `!!document.querySelector('[data-agent-terminal="${ctx.tab.tabId}"]')`, WAIT_MS);
                ctx.hold = termUp ? await bsHoldAgent(h, { blockId: ctx.tab.blockId }) : { ok: false, why: "the agent's terminal never showed" };
                await h.ev(`window.__arcChatMode.set(${JSON.stringify(ctx.tab.tabId)}, "chat")`);
            } catch (e) {
                ctx.arrangeError = `${at}: ${String(e?.message ?? e)}`;
            }
            return ctx;
        },

        async assert(h, ctx) {
            const steps = [];
            const rec = (step, ok, detail) => steps.push({ step, ok: ok === true, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
            if (ctx.arrangeError != null) {
                rec("0. the fixture agent, its project and its transcript", false, ctx.arrangeError);
                return steps;
            }
            const A = ctx.tab.tabId;
            // a step that throws is a failed step, not the end of the run: the ones after it read what they need themselves
            const run = async (name, fn) => {
                try {
                    await fn(name);
                } catch (e) {
                    rec(name, false, `the step threw: ${String(e?.message ?? e)}`);
                }
            };
            const setRoster = (patch) => AC.setRoster(h, roster(ctx, patch));
            const toState = (want, ms = WAIT_MS) => polishWaitFor(h, `(${stateOf(A)}) === ${JSON.stringify(want)}`, ms);
            await h.cdp("Emulation.setFocusEmulationEnabled", { enabled: true });

            // 1. the box, idle: one row 44px high (+, the text, Send) with its fade, the model and context under it as
            // plain text at its right (Main.dc.html, the first board)
            await run("1. box idle", async (name) => {
                await AC.focusAgent(h, A);
                await polishWaitFor(h, `(${layerOf(A)}?.querySelectorAll("[data-chat-item]").length ?? 0) >= 6`, WAIT_MS);
                const idle = await toState("idle");
                const got = await h.ev(`(() => {
                    const layer = ${layerOf(A)};
                    const box = layer?.querySelector("[data-chat-box]");
                    const cs = box ? getComputedStyle(box) : null;
                    return {
                        state: box?.getAttribute("data-chat-box-state") ?? null,
                        radii: cs ? [cs.borderTopLeftRadius, cs.borderTopRightRadius, cs.borderBottomRightRadius, cs.borderBottomLeftRadius] : null,
                        fade: !!layer?.querySelector("[data-chat-fade]"),
                        send: !!layer?.querySelector("[data-chat-send]"),
                    };
                })()`);
                await polishWaitFor(h, `!!${layerOf(A)}?.querySelector("[data-chat-under] [data-chat-context]")`, SHORT_MS);
                await polishNap(400);
                const geo = await h.ev(composerGeo(A));
                await shot(h, "1-box-idle");
                rec(
                    `${name}: [data-chat-box] is in state idle with radius 14px and the fade under it, one row 44px high with + at its left, the text, and Send at its right; the model and the context ring sit under the box at its right, as plain text`,
                    idle && got.state === "idle" && got.radii?.every((r) => r === "14px") && got.fade && got.send && oneRow(geo) && underBox(geo),
                    { ...got, geo }
                );
            });

            // 2. the agent working: the box runs, with Stop in place of Send; a turn that has edited nothing and runs no long
            // command draws no action chip (6b and 20 draw them)
            await run("2. box running", async (name) => {
                await setRoster(WORKING);
                const running = await toState("running");
                // past the line's 1 s hold, so a chip that would come has come
                await polishNap(1600);
                const got = await h.ev(`(() => {
                    const layer = ${layerOf(A)};
                    return {
                        state: layer?.querySelector("[data-chat-box]")?.getAttribute("data-chat-box-state") ?? null,
                        actions: [...(layer?.querySelectorAll("[data-chat-action-chip]") ?? [])].map(${FLAT}),
                        stop: !!layer?.querySelector("[data-chat-stop]"),
                        send: !!layer?.querySelector("[data-chat-send]"),
                    };
                })()`);
                const geo = await h.ev(composerGeo(A));
                await shot(h, "2-box-running");
                rec(
                    `${name}: state running with Stop, still one row 44px high with Stop where Send was, and no [data-chat-action-chip] while the turn has edited nothing and runs no long command`,
                    running && got.state === "running" && got.actions.length === 0 && got.stop && oneRow(geo) && geo.stop != null,
                    { ...got, geo }
                );
            });

            // 3. files dragged over the box: a drop zone; leaving puts the state back
            await run("3. box drop", async (name) => {
                await setRoster({});
                await toState("idle");
                const fire = (target, type) =>
                    h.ev(`(() => {
                        const layer = ${layerOf(A)};
                        const el = ${target === "box" ? `layer?.querySelector("[data-chat-box]")` : `layer?.querySelector("[data-chat-input]")`};
                        if (!el) return false;
                        window.__crDrag ??= (() => { const dt = new DataTransfer(); dt.items.add(new File(["drop body"], "drop-note.txt", { type: "text/plain" })); return dt; })();
                        el.dispatchEvent(new DragEvent(${JSON.stringify(type)}, { bubbles: true, cancelable: true, dataTransfer: window.__crDrag }));
                        return true;
                    })()`);
                await fire("box", "dragenter");
                await fire("box", "dragover");
                let over = await toState("drop", 2000);
                let via = "the box";
                if (!over) {
                    // a handler on a descendant of the box
                    await fire("input", "dragenter");
                    await fire("input", "dragover");
                    over = await toState("drop", 2000);
                    via = "the editor";
                }
                const during = await h.ev(`({ state: ${stateOf(A)}, text: ${FLAT}(${boxOf(A)}).slice(0, 160) })`);
                await shot(h, "3-box-drop");
                await fire(via === "the box" ? "box" : "input", "dragleave");
                const back = await toState("idle", SHORT_MS);
                await h.ev(`delete window.__crDrag`);
                rec(`${name}: dragenter and dragover with a file put the box in state drop (a zone saying so); dragleave puts it back to idle`, over && back, { via, during, back });
            });

            // 3b. the drop area is the whole Chat pane: files dragged over the conversation, away from the box, make the
            // box the drop zone too
            await run("3b. pane drop", async (name) => {
                await setRoster({});
                await toState("idle");
                const fire = (type) =>
                    h.ev(`(() => {
                        const el = ${layerOf(A)}?.querySelector("[data-chat-scroller]");
                        if (!el) return false;
                        window.__crDrag ??= (() => { const dt = new DataTransfer(); dt.items.add(new File(["drop body"], "drop-note.txt", { type: "text/plain" })); return dt; })();
                        el.dispatchEvent(new DragEvent(${JSON.stringify(type)}, { bubbles: true, cancelable: true, dataTransfer: window.__crDrag }));
                        return true;
                    })()`);
                const fired = await fire("dragenter");
                await fire("dragover");
                const over = await toState("drop", 2000);
                await shot(h, "3b-pane-drop");
                await fire("dragleave");
                const back = await toState("idle", SHORT_MS);
                await h.ev(`delete window.__crDrag`);
                rec(`${name}: dragenter and dragover with a file on [data-chat-scroller] put the box in state drop; dragleave puts it back to idle`, fired && over && back, { fired, over, back });
            });

            // 4. `/` opens the frosted panel above the box
            await run("4. slash panel open", async (name) => {
                await typeInBox(h, A, "/");
                const up = await polishWaitFor(h, `!!document.querySelector("[data-chat-suggest-panel] [data-chat-slash]")`, SHORT_MS);
                const suggest = await toState("suggest", SHORT_MS);
                // the panel springs in: read it once it has settled
                await polishNap(600);
                const got = await h.ev(`(() => {
                    const seen = ${SEEN};
                    const panel = document.querySelector("[data-chat-suggest-panel]");
                    const list = panel?.querySelector("[data-chat-slash]");
                    // the panel itself or the list inside it carries the blur
                    const blurs = [panel, list].filter(Boolean).map((el) => getComputedStyle(el).backdropFilter);
                    return { visible: seen(list), blurs, state: ${stateOf(A)}, rows: panel?.querySelectorAll("[data-chat-slash-item]").length ?? 0, panel: !!panel, listAnywhere: !!document.querySelector("[data-chat-slash]") };
                })()`);
                await shot(h, "4-slash-panel");
                await key(h, KEYS.escape);
                const closed = await polishWaitFor(h, `!document.querySelector("[data-chat-suggest-panel]")`, SHORT_MS);
                await clearBox(h, A);
                const idle = await toState("idle", SHORT_MS);
                rec(
                    `${name}: / opens [data-chat-suggest-panel] holding [data-chat-slash], visible, with a blur(18px) backdrop-filter and the box in state suggest; Escape closes it`,
                    up && suggest && got.visible && got.blurs.some((b) => (b ?? "").includes("blur(18px)")) && got.state === "suggest" && closed && idle,
                    { ...got, closed, idle }
                );
            });

            // 4a. a dialog opened over the box hides the panel until it closes: the panel sits at z-80, above the dialogs'
            // z-70, so the launcher's own box can show it; What's new opened from the footer drew under it (2026-12-10), and
            // opens now from the palette's About arcterm row
            await run("4a. slash panel under a dialog", async (name) => {
                await clearBox(h, A);
                await typeInBox(h, A, "/");
                const up = await polishWaitFor(h, `!!document.querySelector("[data-chat-suggest-panel] [data-chat-slash]")`, SHORT_MS);
                const fault = await openPaletteRow(h, "About arcterm", "cmd:about");
                const dialog = fault == null && (await polishWaitFor(h, `!!document.querySelector("[data-whats-new]")`, 4000));
                const hidden = await polishWaitFor(h, `!document.querySelector("[data-chat-suggest-panel]")`, SHORT_MS);
                await shot(h, "4a-slash-under-dialog");
                await key(h, KEYS.escape);
                const shut = await polishWaitFor(h, `!document.querySelector("[data-whats-new]")`, 4000);
                const back = await polishWaitFor(h, `!!document.querySelector("[data-chat-suggest-panel] [data-chat-slash]")`, SHORT_MS);
                // the palette and then the sheet hand focus back to the box the person typed in, with its caret after the `/`
                // (focus() on a contenteditable alone puts it at the start, and the menu reads the caret: modalfocus.ts)
                const focusBack = await h.ev(`document.activeElement === (${inputOf(A)})`);
                await key(h, KEYS.escape);
                await polishWaitFor(h, `!document.querySelector("[data-chat-suggest-panel]")`, SHORT_MS);
                await clearBox(h, A);
                await toState("idle", SHORT_MS);
                rec(
                    `${name}: with / typed, the palette's About arcterm row opens [data-whats-new] and [data-chat-suggest-panel] goes; Escape shuts What's new, the Chat box has the focus again and the panel comes back`,
                    up && dialog && hidden && shut && back && focusBack,
                    { up, fault, dialog, hidden, shut, back, focusBack }
                );
            });

            // 4b. a command Chat answers itself runs on one click: /cont, then the context row, empties the box and draws the
            // context card, with nothing sent to the agent
            await run("4b. in-chat command runs on pick", async (name) => {
                await clearBox(h, A);
                await typeInBox(h, A, "/cont");
                const up = await polishWaitFor(h, `!!document.querySelector('[data-chat-suggest-panel] [data-chat-slash-item="context"]')`, SHORT_MS);
                const group = await h.ev(`document.querySelector("[data-chat-suggest-panel] [data-chat-slash-group]")?.getAttribute("data-chat-slash-group") ?? null`);
                // a row picks on mousedown (the box keeps the focus), as a real click starts
                await h.ev(`document.querySelector('[data-chat-suggest-panel] [data-chat-slash-item="context"]')?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }))`);
                const card = await polishWaitFor(h, `!!${layerOf(A)}?.querySelector('[data-chat-local="context"]')`, SHORT_MS);
                const got = await h.ev(`({ text: (${inputOf(A)})?.innerText.replace(/\\n$/, "") ?? null, panel: !!document.querySelector("[data-chat-suggest-panel]") })`);
                await shot(h, "4b-in-chat-run");
                rec(
                    `${name}: /cont lists context under In Chat; a click on it draws the [data-chat-local="context"] card and leaves the box empty with the panel shut`,
                    up && group === "In Chat" && card && got.text === "" && !got.panel,
                    { up, group, card, ...got }
                );
            });

            // 5. `@` opens the same panel with the mention list
            await run("5. mention panel open", async (name) => {
                await typeInBox(h, A, "@");
                const up = await polishWaitFor(h, `!!document.querySelector("[data-chat-suggest-panel] [data-chat-mentions]")`, SHORT_MS);
                const suggest = await toState("suggest", SHORT_MS);
                await polishNap(600);
                const got = await h.ev(`(() => {
                    const seen = ${SEEN};
                    const panel = document.querySelector("[data-chat-suggest-panel]");
                    const list = panel?.querySelector("[data-chat-mentions]");
                    const blurs = [panel, list].filter(Boolean).map((el) => getComputedStyle(el).backdropFilter);
                    return { visible: seen(list), blurs, state: ${stateOf(A)}, rows: panel?.querySelectorAll("[data-chat-mention]").length ?? 0, note: list?.querySelector("[data-picker-note]")?.textContent.trim() ?? null, panel: !!panel, listAnywhere: !!document.querySelector("[data-chat-mentions]") };
                })()`);
                await shot(h, "5-mention-panel");
                await key(h, KEYS.escape);
                const closed = await polishWaitFor(h, `!document.querySelector("[data-chat-suggest-panel]")`, SHORT_MS);
                await clearBox(h, A);
                const idle = await toState("idle", SHORT_MS);
                rec(
                    `${name}: @ opens [data-chat-suggest-panel] holding the mention list, visible, with the same blur(18px) and the box in state suggest; Escape closes it`,
                    up && suggest && got.visible && got.blurs.some((b) => (b ?? "").includes("blur(18px)")) && got.state === "suggest" && closed && idle,
                    { ...got, closed, idle }
                );
            });

            // 6. a working agent whose last stretch has a tool in flight: step lines, one running
            await run("6. steps running", async (name) => {
                const u = (sec) => ts(ctx, sec * 1000);
                const file = (f) => join(ctx.cwd, f);
                append(
                    ctx,
                    AC.assistantText("I will read the sync client and search for its retries first.", u(-20)),
                    AC.toolUse("toolu_cr_read", "Read", { file_path: file(FILES[0]) }, u(-18)),
                    AC.toolResult("toolu_cr_read", `${MARK_READ}\nexport const retries = 0;`, u(-17)),
                    AC.toolUse("toolu_cr_grep", "Grep", { pattern: "retries" }, u(-15)),
                    AC.toolResult("toolu_cr_grep", FILES.map((f, i) => `${f}:${i + 1}:export const retries = 0;`).join("\n"), u(-14)),
                    ...FILES.slice(0, 4).flatMap((f, i) => [
                        AC.toolUse(`toolu_cr_edit${i}`, "Edit", { file_path: file(f), old_string: "export const retries = 0;", new_string: "export const retries = 3;\nexport const backoff = true;" }, u(-12 + i)),
                        AC.toolResult(`toolu_cr_edit${i}`, "The file has been updated successfully.", u(-11 + i)),
                    ]),
                    // two more edits of the last file in a row: with the one before, one "Edit config.ts ×3" line (step 7b)
                    ...[0, 1].flatMap((i) => [
                        AC.toolUse(`toolu_cr_again${i}`, "Edit", { file_path: file(FILES[3]), old_string: `export const backoff = ${i === 0};`, new_string: `export const backoff = ${i !== 0};` }, u(-7 + i)),
                        AC.toolResult(`toolu_cr_again${i}`, "The file has been updated successfully.", u(-6 + i)),
                    ]),
                    // the last call has no result yet: it is in flight
                    AC.toolUse("toolu_cr_inflight", "Read", { file_path: file(FILES[1]) }, u(-3))
                );
                await setRoster(WORKING);
                const up = await polishWaitFor(h, `${lastFold(A)}?.getAttribute("data-fold-state") === "running"`, WAIT_MS);
                // the stretch still growing opens on its own, so the person sees the agent at work, with no click
                await polishNap(400);
                const openFirst = await h.ev(`({ expanded: ${lastFold(A)}?.getAttribute("aria-expanded") ?? null })`);
                const lines = await polishWaitFor(h, `${layerOf(A)}?.querySelectorAll("[data-chat-tools] [data-chat-step]").length >= 5`, SHORT_MS);
                await h.ev(`(() => { const r = ${layerOf(A)}?.querySelector("[data-chat-step-running]"); r?.scrollIntoView({ block: "center" }); return true; })()`);
                await polishNap(400);
                const got = await h.ev(`(() => {
                    const layer = ${layerOf(A)};
                    const running = [...(layer?.querySelectorAll("[data-chat-step-running]") ?? [])];
                    return {
                        fold: ${FLAT}(${lastFold(A)}),
                        foldState: ${lastFold(A)}?.getAttribute("data-fold-state") ?? null,
                        sentence: ${lastFold(A)}?.querySelector("[data-fold-sentence]")?.textContent.trim() ?? "",
                        steps: layer?.querySelectorAll("[data-chat-tools] [data-chat-step]").length ?? 0,
                        running: running.length,
                        runningHasToolRunning: running.every((r) => r.hasAttribute("data-tool-running") || !!r.querySelector("[data-tool-running]") || !!r.closest("[data-tool-running]")),
                        runningText: ${FLAT}(running[0]).slice(0, 120),
                    };
                })()`);
                await shot(h, "6-steps-running");
                rec(
                    `${name}: the running stretch is open with no click; its [data-chat-step] lines sit inside [data-chat-tools], exactly one [data-chat-step-running] also carries data-tool-running, and the [data-chat-work] [data-fold] header says what the call in flight is doing: Reading retry.ts, counting up`,
                    up && openFirst.expanded === "true" && lines && got.steps >= 5 && got.running === 1 && got.runningHasToolRunning && got.foldState === "running" && got.sentence === "Reading retry.ts" && /· \d+s$/.test(got.fold),
                    { openFirst, ...got }
                );
            });

            // 6b. the same turn has edited files, and its tool in flight is a Read: Show the diff alone
            await run("6b. running chips diff", async (name) => {
                const shown = await polishWaitFor(h, `!!${layerOf(A)}?.querySelector('[data-chat-action-chip="diff"]')`, SHORT_MS);
                const actions = await h.ev(`[...(${layerOf(A)}?.querySelectorAll("[data-chat-action-chip]") ?? [])].map(${FLAT})`);
                await polishNap(400);
                const geo = await h.ev(composerGeo(A));
                await shot(h, "6b-running-chips");
                rec(
                    `${name}: a working turn that edited files offers [data-chat-action-chip="diff"] Show the diff above the box, which stays one row with Stop, and no Open the terminal while no command runs`,
                    shown && actions.join(",") === "Show the diff" && chipsAbove(geo) && oneRow(geo) && geo.stop != null,
                    { shown, actions, geo }
                );
            });

            // 7. a call that touched many files shows chips and +N; clicking a finished step opens its output under it
            await run("7. step detail", async (name) => {
                const got = await h.ev(`(() => {
                    const flat = ${FLAT};
                    const steps = [...(${layerOf(A)}?.querySelectorAll("[data-chat-tools] [data-chat-step]") ?? [])];
                    return steps.map((s) => ({ text: flat(s).slice(0, 90), chips: s.querySelectorAll("[data-chat-step-chip]").length, more: s.querySelector("[data-chat-step-more]")?.textContent.trim() ?? null, running: s.hasAttribute("data-chat-step-running") }));
                })()`);
                // the Grep listed hits in five files: three chips and +2
                const many = got.find((s) => s.chips >= 3 && s.more != null && /^\+\d+/.test(s.more));
                const markBefore = await h.ev(`(${FLAT}(${layerOf(A)}?.querySelector("[data-chat-tools]"))).includes(${JSON.stringify(MARK_READ)})`);
                const spot = await h.ev(`(() => {
                    const flat = ${FLAT};
                    const step = [...(${layerOf(A)}?.querySelectorAll("[data-chat-tools] [data-chat-step]") ?? [])].find((s) => !s.hasAttribute("data-chat-step-running") && /read/i.test(flat(s)) && flat(s).includes("client.ts"));
                    if (!step) return null;
                    step.scrollIntoView({ block: "center" });
                    const r = step.getBoundingClientRect();
                    // the left end of the line (its icon and verb), clear of the chips
                    return { x: r.left + 24, y: r.top + r.height / 2 };
                })()`);
                let opened = false;
                let under = null;
                if (spot != null) {
                    await polishNap(300);
                    const p = await h.ev(`(() => { const s = [...(${layerOf(A)}?.querySelectorAll("[data-chat-tools] [data-chat-step]") ?? [])].find((s) => !s.hasAttribute("data-chat-step-running") && ${FLAT}(s).includes("client.ts")); const r = s.getBoundingClientRect(); return { x: r.left + 24, y: r.top + r.height / 2 }; })()`);
                    await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: p.x, y: p.y });
                    await h.cdp("Input.dispatchMouseEvent", { type: "mousePressed", x: p.x, y: p.y, button: "left", clickCount: 1 });
                    await h.cdp("Input.dispatchMouseEvent", { type: "mouseReleased", x: p.x, y: p.y, button: "left", clickCount: 1 });
                    opened = await polishWaitFor(h, `(${FLAT}(${layerOf(A)}?.querySelector("[data-chat-tools]"))).includes(${JSON.stringify(MARK_READ)})`, SHORT_MS);
                    await polishNap(500);
                    // the output is below the step it belongs to
                    under = await h.ev(`(() => {
                        const flat = ${FLAT};
                        const layer = ${layerOf(A)};
                        const step = [...(layer?.querySelectorAll("[data-chat-tools] [data-chat-step]") ?? [])].find((s) => !s.hasAttribute("data-chat-step-running") && flat(s).includes("client.ts"));
                        const hit = [...(layer?.querySelectorAll("[data-chat-tools] *") ?? [])].filter((e) => e.children.length === 0 && (e.textContent ?? "").includes(${JSON.stringify(MARK_READ)})).pop();
                        if (!step || !hit) return null;
                        return { below: hit.getBoundingClientRect().top >= step.getBoundingClientRect().top + step.getBoundingClientRect().height / 2 - 1, inside: step.contains(hit) || !!(step.compareDocumentPosition(hit) & Node.DOCUMENT_POSITION_FOLLOWING) };
                    })()`);
                }
                await shot(h, "7-step-detail");
                rec(
                    `${name}: a step shows [data-chat-step-chip]s and a [data-chat-step-more] +N; clicking a finished step opens its output under it`,
                    many != null && markBefore === false && spot != null && opened && under?.below === true && under.inside === true,
                    { many, markBefore, spot, opened, under, steps: got.slice(0, 8) }
                );
            });

            // 7b. three edits of one file in a row are one line, "Edit config.ts ×3", that opens to the three calls
            await run("7b. step fold", async (name) => {
                const FOLD = `${layerOf(A)}?.querySelector("[data-chat-tools] [data-chat-step-fold]")`;
                const before = await h.ev(`(() => {
                    const fold = ${FOLD};
                    fold?.scrollIntoView({ block: "center" });
                    return { text: ${FLAT}(fold), count: fold?.getAttribute("data-chat-step-fold") ?? null, chips: fold?.querySelectorAll("[data-chat-step-chip]").length ?? 0, calls: !!fold?.parentElement?.querySelector("[data-chat-step-calls]") };
                })()`);
                await polishNap(300);
                const p = await h.ev(`(() => { const r = ${FOLD}?.getBoundingClientRect(); return r ? { x: r.left + 24, y: r.top + r.height / 2 } : null; })()`);
                let calls = null;
                if (p != null) {
                    await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: p.x, y: p.y });
                    await h.cdp("Input.dispatchMouseEvent", { type: "mousePressed", x: p.x, y: p.y, button: "left", clickCount: 1 });
                    await h.cdp("Input.dispatchMouseEvent", { type: "mouseReleased", x: p.x, y: p.y, button: "left", clickCount: 1 });
                    await polishWaitFor(h, `!!${FOLD}?.parentElement?.querySelector("[data-chat-step-calls]")`, SHORT_MS);
                    await polishNap(500);
                    calls = await h.ev(`(() => {
                        const list = ${FOLD}?.parentElement?.querySelector("[data-chat-step-calls]");
                        const lines = [...(list?.querySelectorAll("[data-chat-step]") ?? [])];
                        return { lines: lines.length, chips: lines.reduce((n, l) => n + l.querySelectorAll("[data-chat-step-chip]").length, 0), expanded: ${FOLD}?.getAttribute("aria-expanded") };
                    })()`);
                }
                await shot(h, "7b-step-fold");
                rec(
                    `${name}: one [data-chat-step-fold]="3" row reads Edited config.ts ×3 with one chip, closed; a click opens [data-chat-step-calls] with its three calls, chipless`,
                    before.count === "3" && /Edited\s*config\.ts\s*×3/.test(before.text) && before.chips === 1 && !before.calls && calls?.lines === 3 && calls.chips === 0 && calls.expanded === "true",
                    { before, calls }
                );
            });

            // 8. the tools finish and the reply lands: the stretch folds into its sentence
            await run("8. steps folded", async (name) => {
                const u = (sec) => ts(ctx, sec * 1000);
                // the stretch is open only because it was growing (steps 6 to 7b pressed rows inside it, never its line):
                // once the reply lands it folds on its own
                append(ctx, AC.toolResult("toolu_cr_inflight", "export const delay = 100;", u(0)), AC.assistantText(REPLY, u(1)));
                await setRoster({});
                // the fold flips with the roster, before the transcript re-read draws the reply row: wait for both, then for the arrival spring (0.35 s) to finish
                const folded = await polishWaitFor(h, `${lastFold(A)}?.getAttribute("data-fold-state") === "done" && (${layerOf(A)}?.textContent ?? "").includes("What changed")`, WAIT_MS);
                await polishNap(700);
                await h.ev(`(() => { const s = ${scrollerOf(A)}; if (s) s.scrollTop = s.scrollHeight; return true; })()`);
                await polishNap(400);
                // the stretch's rows are gone only when their exit has drawn to its end, and its fold closes on a spring
                await waitDrawn(h, layerOf(A), stretchStill(A));
                const got = await h.ev(`(() => {
                    const layer = ${layerOf(A)};
                    return { fold: ${FLAT}(${lastFold(A)}), sentence: ${lastFold(A)}?.querySelector("[data-fold-sentence]")?.textContent.trim() ?? "", counts: ${lastFold(A)}?.querySelector("[data-fold-counts]")?.textContent.trim() ?? null, steps: layer?.querySelectorAll("[data-chat-step]").length ?? 0, reply: (layer?.textContent ?? "").includes("What changed") };
                })()`);
                // the turn is over, so it is one "Worked for" line over its reply, the stretch inside it out of sight
                const turn = await h.ev(`(() => { const l = ${lastTurnLine(A)}; return { lines: ${layerOf(A)}?.querySelectorAll("[data-chat-turn-fold]").length ?? 0, expanded: l?.getAttribute("aria-expanded") ?? null, text: ${FLAT}(l), inWork: l?.closest("[data-chat-work]") != null, shown: ${lastStretchShown(A)} }; })()`);
                await shot(h, "8-turn-folded");
                // pressed, it draws the stretch, whose own line is the one read above
                await h.ev(`${lastTurnLine(A)}?.click()`);
                const turnOpen = await polishWaitFor(h, lastStretchShown(A), SHORT_MS);
                await polishNap(500);
                await shot(h, "8-steps-folded");
                // folded again, so the steps below see the conversation as before
                await h.ev(`${lastTurnLine(A)}?.click()`);
                await polishWaitFor(h, `!(${lastStretchShown(A)})`, SHORT_MS);
                rec(
                    `${name}: with the reply landed the turn is one [data-chat-turn-fold] "Worked for …" line over its reply, its stretch out of sight; pressed, the stretch is the [data-chat-work] [data-fold] line reading Edited 4 files, read 2 files and searched, then its +N −N lines and its time, and no [data-chat-step] is left`,
                    folded && turn.lines >= 1 && turn.expanded === "false" && turn.text.startsWith("Worked") && !turn.inWork && !turn.shown && turnOpen &&
                        got.sentence === "Edited 4 files, read 2 files and searched" && /^\+\d+−\d+$/.test(got.counts ?? "") && /· \d+s$/.test(got.fold) && got.steps === 0 && got.reply,
                    { turn, turnOpen, ...got }
                );
            });

            // 9. the type rhythm of the Chat column
            await run("9. type rhythm", async (name) => {
                const got = await h.ev(`(() => {
                    const layer = ${layerOf(A)};
                    const style = (el) => { if (!el) return null; const cs = getComputedStyle(el); return { size: cs.fontSize, line: cs.lineHeight, weight: cs.fontWeight, radius: cs.borderTopLeftRadius, spacing: cs.letterSpacing }; };
                    const proses = [...(layer?.querySelectorAll("[data-chat-prose]") ?? [])];
                    const reply = proses.find((p) => (p.textContent ?? "").includes("What changed")) ?? proses.at(-1);
                    const para = reply?.querySelector("p") ?? reply;
                    const heading = reply?.querySelector("h1, h2, h3, h4");
                    const you = layer?.querySelector("[data-chat-you]");
                    // the bubble is the element with the radius: the wrapper or the first element inside it
                    const bubble = [you, you?.firstElementChild, you?.querySelector("div")].filter(Boolean).find((e) => getComputedStyle(e).borderTopLeftRadius === "16px") ?? you;
                    return { para: style(para), heading: style(heading), headingTag: heading?.tagName ?? null, root: style(layer?.querySelector("[data-chat-conversation]")), bubble: style(bubble) };
                })()`);
                await shot(h, "9-type-rhythm");
                const px = (v) => parseFloat(v ?? "");
                const line = px(got.para?.line);
                // main's 9cf760ecb: line 1.65 (23.1px at 14px, the band is ±0.2 for float rounding) and no tracking, which
                // computes as the keyword `normal` (a `0px` would be the same)
                const noTracking = got.root?.spacing === "normal" || px(got.root?.spacing) === 0;
                rec(
                    `${name}: prose computes 14px with line-height 22.9-23.3px (1.65), a reply heading 15px weight 600, [data-chat-conversation] letter-spacing normal (no tracking), a user bubble radius 16px`,
                    got.para?.size === "14px" && line >= 22.9 && line <= 23.3 && got.heading?.size === "15px" && Number(got.heading?.weight) === 600 &&
                        noTracking && got.bubble?.radius === "16px",
                    got
                );
            });

            // 10-14b. the brainstorm question card
            await run("10. brainstorm card open", async (name) => {
                // the rail as it is now, for step 15 to put back
                ctx.railWas = await railVisible(h);
                await AC.focusAgent(h, A);
                await writeBrainstorm(h, ctx, FILES_BRAINSTORM.open);
                // The question's first open puts the rail on the Brainstorm tab a beat after the file is read, and Chat then draws
                // its pointer line, not the card: wait for it, then close the rail so the card is what Chat draws. It stays closed,
                // since the first open comes once per brainstorm (the steps after rewrite the same file)
                const railOpened = await polishWaitFor(h, `(${RAIL_TAB}) === "brainstorm"`, SHORT_MS);
                await setRailVisible(h, false);
                const up = await polishWaitFor(h, `${layerOf(A)}?.querySelector('[data-chat-bscard][data-chat-bscard-state="waiting"]') != null`, WAIT_MS);
                await polishNap(600);
                await h.ev(`(() => { const s = ${scrollerOf(A)}; if (s) s.scrollTop = s.scrollHeight; return true; })()`);
                await polishNap(400);
                const card = await readCard(h, A);
                // the placeholder is the sibling the editor draws while the box is empty; any aria-hidden text in the box counts
                const holders = await h.ev(`(() => {
                    const flat = ${FLAT};
                    const layer = ${layerOf(A)};
                    const input = layer?.querySelector("[data-chat-input]");
                    const near = [...(input?.parentElement?.querySelectorAll(":scope > [aria-hidden]") ?? [])].map(flat);
                    const inBox = [...(layer?.querySelector("[data-chat-box]")?.querySelectorAll("[aria-hidden]") ?? [])].map(flat);
                    return { near, inBox: inBox.filter((t) => t !== "").slice(0, 6), attr: input?.getAttribute("aria-placeholder") ?? input?.getAttribute("data-placeholder") ?? null };
                })()`);
                const placeholder = [...holders.near, ...holders.inBox, holders.attr].includes(QUESTION_PLACEHOLDER);
                await shot(h, "10-brainstorm-card-open");
                rec(
                    `${name}: [data-chat-bscard] in state waiting with three [data-chat-bscard-option] rows (the rail closed, so Chat draws the card and not the pointer line), and the box's placeholder reads "${QUESTION_PLACEHOLDER}"`,
                    up && card.state === "waiting" && card.options === 3 && placeholder,
                    { card, holders, railOpened, railWas: ctx.railWas }
                );
            });

            await run("11. brainstorm card weighing", async (name) => {
                await writeBrainstorm(h, ctx, FILES_BRAINSTORM.weighing);
                const weighing = await polishWaitFor(h, `${layerOf(A)}?.querySelector('[data-chat-bscard][data-chat-bscard-state="weighing"]') != null`, WAIT_MS);
                await polishNap(600);
                const card = await readCard(h, A);
                await shot(h, "11-brainstorm-card-weighing");
                rec(`${name}: the question with no options yet is in state weighing and draws no option rows`, weighing && card.state === "weighing" && card.options === 0, card);
            });

            await run("12. brainstorm card multi", async (name) => {
                await writeBrainstorm(h, ctx, FILES_BRAINSTORM.multi);
                const up = await polishWaitFor(h, `(${layerOf(A)}?.querySelectorAll("[data-chat-bscard-option]").length ?? 0) === 3 && ${layerOf(A)}?.querySelector("[data-chat-bscard-send]") != null`, WAIT_MS);
                await polishNap(600);
                const card = await readCard(h, A);
                await shot(h, "12-brainstorm-card-multi");
                rec(`${name}: a multi-answer question draws tick boxes on its three options and a [data-chat-bscard-send] button`, up && card.options === 3 && card.ticks >= 3 && card.send, card);
            });

            await run("13. brainstorm card static", async (name) => {
                // back to the plain question, then the agent's process exits (the event the Brainstorm pane reads for its exited card)
                await writeBrainstorm(h, ctx, FILES_BRAINSTORM.open);
                await polishWaitFor(h, `${layerOf(A)}?.querySelector('[data-chat-bscard][data-chat-bscard-state="waiting"]') != null`, WAIT_MS);
                await h.rpc("eventpublish", {
                    event: "controllerstatus",
                    scopes: [`block:${ctx.tab.blockId}`],
                    data: { blockid: ctx.tab.blockId, shellprocstatus: "done", shellprocexitcode: 1 },
                });
                ctx.exited = true;
                const isStatic = await polishWaitFor(h, `${layerOf(A)}?.querySelector('[data-chat-bscard][data-chat-bscard-state="static"]') != null`, WAIT_MS);
                await polishNap(600);
                const card = await readCard(h, A);
                await shot(h, "13-brainstorm-card-static");
                await h.rpc("eventpublish", {
                    event: "controllerstatus",
                    scopes: [`block:${ctx.tab.blockId}`],
                    data: { blockid: ctx.tab.blockId, shellprocstatus: "running", shellprocexitcode: 0 },
                });
                ctx.exited = false;
                rec(`${name}: once the agent has exited the card is in state static with no amber dot, and [data-chat-bscard-open] is still there`, isStatic && card.state === "static" && !card.amber && !card.waitingText && card.open, card);
            });

            await run("14. brainstorm card folded", async (name) => {
                await polishWaitFor(h, `${layerOf(A)}?.querySelector('[data-chat-bscard][data-chat-bscard-state="waiting"]') != null`, WAIT_MS);
                // what Arc stores when the answer goes to the agent: the first user message with this text after the record is the answer
                const record = { topic: TOPIC, n: 1, part: "policy", text: ANSWER, sentAt: Date.now(), seen: 0 };
                const wrote = await h.ev(`(() => {
                    try {
                        const all = JSON.parse(localStorage.getItem(${JSON.stringify(SENT_KEY)}) ?? "{}");
                        all[${JSON.stringify(A)}] = [...(all[${JSON.stringify(A)}] ?? []), ${JSON.stringify(record)}];
                        localStorage.setItem(${JSON.stringify(SENT_KEY)}, JSON.stringify(all));
                        return true;
                    } catch (e) { return String(e); }
                })()`);
                // the store reads the key again (no reload: that drops the injected roster): its reader through the page
                const reread = await AC.agentPage(
                    h,
                    `const S = await mod("app/view/agents/chatbrainstormstore.ts");
                    const got = S.brainstormAnswers(${JSON.stringify(A)});
                    return Array.isArray(got) ? got.length : -1;`
                ).catch((e) => `unreadable: ${String(e?.message ?? e)}`);
                append(ctx, AC.userText(ANSWER, ts(ctx)));
                await writeBrainstorm(h, ctx, FILES_BRAINSTORM.answered);
                const row = `(${layerOf(A)}?.querySelectorAll("[data-chat-bscard-answered]").length ?? 0) >= 1`;
                let via = "the stored record";
                let folded = await polishWaitFor(h, row, 8000);
                if (!folded) {
                    // the store holds its records in memory and was not told of the write: record it as a send does, to judge the fold itself
                    via = "recordBrainstormAnswer (the store did not re-read localStorage)";
                    await AC.agentPage(
                        h,
                        `const S = await mod("app/view/agents/chatbrainstormstore.ts");
                        S.recordBrainstormAnswer(${JSON.stringify(A)}, ${JSON.stringify(record)});
                        return true;`
                    ).catch(() => {});
                    folded = await polishWaitFor(h, row, WAIT_MS);
                }
                await polishNap(700);
                const got = await h.ev(`(() => {
                    const flat = ${FLAT};
                    const layer = ${layerOf(A)};
                    return {
                        answered: [...(layer?.querySelectorAll("[data-chat-bscard-answered]") ?? [])].map(flat),
                        bubbles: [...(layer?.querySelectorAll("[data-chat-you]") ?? [])].filter((e) => (e.textContent ?? "").includes(${JSON.stringify(ANSWER)})).length,
                        waitingCard: !!layer?.querySelector("[data-chat-bscard]"),
                    };
                })()`);
                await shot(h, "14-brainstorm-card-folded");
                rec(
                    `${name}: the answered question folds into a [data-chat-bscard-answered] row naming question 1 and the answer, and no user bubble with that text is left`,
                    wrote === true && folded && got.answered.some((t) => t.includes("Question 1") && t.includes(ANSWER)) && got.bubbles === 0,
                    { wrote, reread, via, ...got }
                );
            });

            // 14a. the ✓ row opens into the question as it was asked: the file's history holds question 1, so the row is a
            // toggle; open, it shows the question and every option with the picked one ticked; a second click folds it
            await run("14a. answered row opens", async (name) => {
                const ROW = `${layerOf(A)}?.querySelector('[data-chat-bscard-answered][data-chat-bscard-n="1"]')`;
                const ASKED = `${layerOf(A)}?.querySelector("[data-chat-bscard-asked]")`;
                const toggle = await h.ev(`(() => {
                    const r = ${ROW};
                    if (r?.tagName !== "BUTTON") return r ? "not a button" : "no row";
                    r.click();
                    return r.getAttribute("aria-expanded");
                })()`);
                const opened = await polishWaitFor(h, `!!${ASKED}`, SHORT_MS);
                await polishNap(500);
                const asked = await h.ev(`(() => {
                    const flat = ${FLAT};
                    const el = ${ASKED};
                    return {
                        expanded: ${ROW}?.getAttribute("aria-expanded") ?? null,
                        text: flat(el),
                        picked: [...(el?.querySelectorAll("li[data-picked]") ?? [])].map(flat),
                        others: (el?.querySelectorAll("li:not([data-picked])") ?? []).length,
                    };
                })()`);
                await shot(h, "14a-answered-row-open");
                await h.ev(`${ROW}?.click()`);
                const folded = await polishWaitFor(h, `!${ASKED}`, SHORT_MS);
                rec(
                    `${name}: the question 1 row is a button; open ([aria-expanded=true]) it shows [data-chat-bscard-asked] with the question and all ${OPTIONS.length} options, ${JSON.stringify(OPTIONS[0].label)} ticked; a second click folds it`,
                    opened &&
                        asked.expanded === "true" &&
                        asked.text.includes(Q1.text) &&
                        asked.picked.length === 1 &&
                        asked.picked[0].includes(OPTIONS[0].label) &&
                        asked.others === OPTIONS.length - 1 &&
                        folded,
                    { toggle, opened, asked, folded }
                );
            });

            await run("14b. brainstorm card builder check", async (name) => {
                // the builder check: no open question, the check is a card of its own in Chat (chat-brainstorm-review reads it
                // in full); the one-line pointer to the Brainstorm tab is gone
                await writeBrainstorm(h, ctx, FILES_BRAINSTORM.check);
                const up = await polishWaitFor(h, `${layerOf(A)}?.querySelector('[data-chat-bscard-kind="check"]') != null`, WAIT_MS);
                await polishNap(600);
                const card = await readCard(h, A);
                await shot(h, "14b-brainstorm-card-check");
                rec(
                    `${name}: at the builder check the card is [data-chat-bscard-kind="check"], there is no [data-chat-bscard-pointer] line, and no [data-chat-bscard-option] row is drawn`,
                    up && card.checkCard && !card.pointer && card.options === 0,
                    card
                );
            });

            // 14c. a question typed back while the card waits is no answer: the card holds its place as working, naming
            // the line sent (the reply is the agent's to take), and waits again once the agent rewrites the file still
            // asking it, the same end row throughout (the card never leaves and comes back); the typed message's ✓ row
            // says "You replied" and a clicked option's says "You picked"
            await run("14c. brainstorm card typed reply", async (name) => {
                const TYPED = "should the cap stay at 30 seconds?";
                const questionCard = `${layerOf(A)}?.querySelector('[data-chat-bscard-kind="question"]')`;
                // the answered rows as [text, label at the row's end], read from the page
                const rows = () =>
                    h.ev(`(() => {
                        const flat = ${FLAT};
                        return [...(${layerOf(A)}?.querySelectorAll("[data-chat-bscard-answered]") ?? [])].map((r) => ({
                            text: flat(r),
                            label: flat(r.querySelector("[data-chat-bscard-trailing]")),
                        }));
                    })()`);
                // step 14 left an answer to question 1 on record; a file written since, asking 1, brings the card back
                await writeBrainstorm(h, ctx, FILES_BRAINSTORM.open);
                const waiting = await polishWaitFor(h, `${questionCard}?.getAttribute("data-chat-bscard-state") === "waiting"`, WAIT_MS);
                await polishNap(600);
                // the end row the card lives in, kept to tell whether it is the same element when the card waits again
                const SLOT = `${layerOf(A)}?.querySelector("[data-chat-brainstorm-row]")`;
                await h.ev(`(() => { window.__bsSlot = ${SLOT}; return true; })()`);
                // 1. a question typed back in the box, sent
                await clearBox(h, A);
                await typeInBox(h, A, TYPED);
                await key(h, KEYS.enter);
                // the box empties once the message went (an empty editor reads "\\n")
                const sentOk = await polishWaitFor(h, `((${inputOf(A)})?.innerText ?? "x").trim() === ""`, SHORT_MS);
                // the message lands in the transcript the way the harness writes it
                append(ctx, AC.userText(TYPED, ts(ctx)));
                const held = await polishWaitFor(
                    h,
                    `${questionCard}?.getAttribute("data-chat-bscard-state") === "working" && (${questionCard}?.querySelector("[data-chat-bscard-sent]")?.textContent ?? "").includes(${JSON.stringify(TYPED)})`,
                    WAIT_MS
                );
                const replied = await polishWaitFor(
                    h,
                    `[...(${layerOf(A)}?.querySelectorAll("[data-chat-bscard-answered]") ?? [])].some((r) => (r.textContent ?? "").includes(${JSON.stringify(TYPED)}))`,
                    WAIT_MS
                );
                await polishNap(500);
                const whileHeld = await rows();
                await shot(h, "14c-typed-reply-held");
                // 2. the agent rewrites the file, still asking question 1, later than the record
                await polishNap(400);
                await writeBrainstorm(
                    h,
                    ctx,
                    brainstormFile({ question: { ...Q1, why: "The cap is one constant either way, so keeping it at 30 seconds costs nothing." } })
                );
                // 3. the question card is drawn again
                const back = await polishWaitFor(h, `${questionCard}?.getAttribute("data-chat-bscard-state") === "waiting"`, WAIT_MS);
                await polishNap(600);
                const sameSlot = await h.ev(`(() => { const el = ${SLOT}; return el != null && el === window.__bsSlot; })()`);
                const whenBack = await rows();
                await shot(h, "14c-typed-reply-back");
                // 4. the typed message's row reads "You replied"; step 14's answer, a record with no flag, still "You picked"
                // (reported in the detail, not judged here: that row belongs to step 14)
                const typedRow = whenBack.find((r) => r.text.includes(TYPED));
                const oldRow = whenBack.find((r) => r.text.includes(ANSWER));
                // 5. a click on an option of the card the agent asked again: its row reads "You picked"
                const OPTION = "Fixed delay";
                const clicked = await h.ev(`(() => {
                    const b = ${layerOf(A)}?.querySelector('[data-chat-bscard-kind="question"] [data-chat-bscard-option="1"]');
                    if (!b || b.disabled) return false;
                    b.click();
                    return true;
                })()`);
                append(ctx, AC.userText(OPTION, ts(ctx)));
                const picked = await polishWaitFor(
                    h,
                    `[...(${layerOf(A)}?.querySelectorAll("[data-chat-bscard-answered]") ?? [])].some((r) => (r.textContent ?? "").includes(${JSON.stringify(OPTION)}))`,
                    WAIT_MS
                );
                await polishNap(500);
                const whenPicked = await rows();
                await shot(h, "14c-picked");
                const pickedRow = whenPicked.find((r) => r.text.includes(OPTION));
                rec(
                    `${name}: a question typed in the box holds the card as working with [data-chat-bscard-sent] naming it, and its [data-chat-bscard-answered] row reads "You replied"; once the file is rewritten still asking question 1 the card waits again in the same [data-chat-brainstorm-row] element; a clicked option's row reads "You picked"`,
                    ctx.hold?.ok === true && waiting && sentOk && held && replied && back && sameSlot === true && typedRow?.label === "You replied" && clicked && picked &&
                        pickedRow?.label === "You picked",
                    { hold: ctx.hold, waiting, sentOk, held, replied, whileHeld, back, sameSlot, whenBack, oldRow, clicked, picked, whenPicked }
                );
            });

            // 15. the jump button: scrolled up it shows, a click goes back to the tail
            await run("15. jump button", async (name) => {
                // the brainstorm is not what these last steps measure: detach it
                await AC.agentPage(
                    h,
                    `const S = await mod("app/view/agents/brainstormstore.ts");
                    S.detachBrainstorm(${JSON.stringify(A)});
                    return true;`
                ).catch(() => {});
                // the rail is back as it was before step 10 closed it, so the steps from here measure the box beside it as they did
                if (ctx.railWas != null) await setRailVisible(h, ctx.railWas).catch(() => {});
                await polishNap(500);
                await h.ev(`(() => { const s = ${scrollerOf(A)}; if (s) s.scrollTop = s.scrollHeight; return true; })()`);
                await polishNap(500);
                const scrolled = await h.ev(`(() => {
                    const s = ${scrollerOf(A)};
                    if (!s) return null;
                    s.scrollTop = 0;
                    s.dispatchEvent(new Event("scroll"));
                    return { top: Math.round(s.scrollTop), height: s.scrollHeight, client: s.clientHeight };
                })()`);
                const shown = await polishWaitFor(h, `${SEEN}(${layerOf(A)}?.querySelector("[data-chat-jump]"))`, SHORT_MS);
                await polishNap(500);
                // the pill's height is read once it has scaled in (31 for 32 on the way)
                const JUMP = `${layerOf(A)}?.querySelector("[data-chat-jump]")`;
                await waitDrawn(h, JUMP, rectStill(JUMP));
                const geo = await h.ev(`(() => {
                    const j = ${layerOf(A)}?.querySelector("[data-chat-jump]");
                    const b = ${boxOf(A)};
                    if (!j) return null;
                    const r = j.getBoundingClientRect();
                    const br = b?.getBoundingClientRect();
                    return { w: Math.round(r.width), h: Math.round(r.height), aboveBox: br ? r.bottom <= br.top + 1 : null, key: j.querySelector("kbd")?.textContent ?? null, title: j.getAttribute("title") ?? "" };
                })()`);
                await shot(h, "15-jump-visible");
                await h.ev(`${layerOf(A)}?.querySelector("[data-chat-jump]")?.click()`);
                const atEnd = await polishWaitFor(h, `(() => { const s = ${scrollerOf(A)}; return !!s && s.scrollHeight - s.scrollTop - s.clientHeight <= 8; })()`, SHORT_MS);
                const gone = await polishWaitFor(h, `!${SEEN}(${layerOf(A)}?.querySelector("[data-chat-jump]"))`, SHORT_MS);
                await shot(h, "15-jump-gone");
                // a key that is itself an arrow (Ctrl+↓ on Windows, ⌘↓ on a Mac) would say ↓ twice: the button is the round ↓
                // alone then (32 px wide), its key in the tooltip; any other key is named in a kbd on a wider pill
                const keyShown = geo == null ? false : geo.key == null ? geo.w === 32 && /↓/.test(geo.title) : geo.w > 32 && /↓/.test(geo.key);
                rec(`${name}: scrolled up [data-chat-jump] is visible (32 px high, above the box, naming its key in a kbd or, for an arrow key, in its tooltip on the round ↓); a click returns to the end and it leaves`, shown && geo?.h === 32 && keyShown && geo.aboveBox === true && atEnd && gone, { scrolled, shown, geo, atEnd, gone });
            });

            // 16. frame timing while 30 blocks stream in. Frame intervals are wall time, which other processes stretch as
            // much as Chat's own work does, so the step reads the machine's load over the same seconds (frametiming.mjs)
            // and judges only the frames drawn while the machine was quiet. A sample the machine never left quiet for
            // MIN_QUIET_MS cannot say anything about Chat: it is a skip that names the load it read
            await run("16. frame timing", async (name) => {
                await setRoster(WORKING);
                const step = `${name}: while ${BLOCKS} blocks land ${BLOCK_GAP_MS} ms apart the view follows the tail to the end, and the frames drawn while other processes kept at most ${Math.round(OTHERS_MAX * 100)}% of the machine busy have a p95 interval of at most ${FRAME_P95_MAX_MS} ms`;
                const atEnd = `(() => { const s = ${scrollerOf(A)}; return !!s && s.scrollHeight - s.scrollTop - s.clientHeight <= 8; })()`;
                await h.ev(`(() => { const s = ${scrollerOf(A)}; if (s) s.scrollTop = s.scrollHeight; return true; })()`);
                await polishWaitFor(h, atEnd, SHORT_MS);
                // the renderer's CPU over the sample: its share comes out of the machine's load, and its main thread's time
                // is Chat's own cost. A page that does not report them still runs the step, with the whole machine's load
                // counted as other processes'
                await h.cdp("Performance.enable").catch(() => {});
                const metrics = async () => Object.fromEntries(((await h.cdp("Performance.getMetrics").catch(() => null))?.metrics ?? []).map((m) => [m.name, m.value]));
                // the page's clock on the sampler's (performance.now() here): sampler = page + offsetMs, off by at most half
                // the shortest round trip
                let clock = null;
                for (let i = 0; i < CLOCK_TRIPS; i++) {
                    const a = performance.now();
                    const p = await h.ev("performance.now()");
                    const b = performance.now();
                    if (clock == null || b - a < clock.rttMs) clock = { rttMs: b - a, offsetMs: (a + b) / 2 - p };
                }
                const sampler = startLoadSampler();
                let snaps = null;
                try {
                    const t0 = performance.now();
                    const m0 = await metrics();
                    const from = performance.now();
                    await h.ev(`(() => {
                        const f = { on: true, times: [] };
                        window.__crFrames = f;
                        const tick = (t) => {
                            if (!f.on) return;
                            f.times.push(t);
                            requestAnimationFrame(tick);
                        };
                        requestAnimationFrame(tick);
                        return true;
                    })()`);
                    for (let i = 0; i < BLOCKS; i++) {
                        append(ctx, AC.assistantText(`Block ${i + 1} of ${BLOCKS}. ${PROSE}`, ts(ctx)));
                        await polishNap(BLOCK_GAP_MS);
                    }
                    // the last block drawn and the view at the end, waited on: a loaded machine draws them later than any
                    // fixed nap allows. The frames keep being measured through the last row's opening motion after it
                    const followed = await polishWaitFor(h, `(${FLAT}(${layerOf(A)})).includes("Block ${BLOCKS} of ${BLOCKS}.") && ${atEnd}`, WAIT_MS);
                    await polishNap(FRAME_SETTLE_MS);
                    const frames = await h.ev(`(() => { const f = window.__crFrames; if (!f) return null; f.on = false; delete window.__crFrames; return f.times; })()`);
                    const to = performance.now();
                    const m1 = await metrics();
                    const t1 = performance.now();
                    snaps = sampler.stop();

                    const cpus = snaps[0].cpus;
                    const num = (v) => typeof v === "number" && Number.isFinite(v);
                    const rendererShare = num(m0.ProcessTime) && num(m1.ProcessTime) ? ((m1.ProcessTime - m0.ProcessTime) * 1000) / (cpus * (t1 - t0)) : null;
                    const mainCpuMs = num(m0.ThreadTime) && num(m1.ThreadTime) ? (m1.ThreadTime - m0.ThreadTime) * 1000 : null;
                    const verdict = judgeFrames({
                        frames: frames ?? [],
                        offsetMs: clock.offsetMs,
                        slackMs: clock.rttMs / 2,
                        windows: loadWindows(snaps),
                        span: { from, to },
                        rendererShare: rendererShare ?? 0,
                        barMs: FRAME_P95_MAX_MS,
                    });
                    await shot(h, "16-frame-timing");
                    const detail = {
                        ...verdict,
                        followedTail: followed,
                        cpus,
                        rendererPct: rendererShare == null ? null : Math.round(rendererShare * 100),
                        clockRttMs: Math.round(clock.rttMs * 10) / 10,
                        mainThreadCpuMs: mainCpuMs == null ? null : { total: Math.round(mainCpuMs), perBlock: Math.round((mainCpuMs / BLOCKS) * 10) / 10 },
                    };
                    if (followed && !verdict.judged) {
                        const busy = `other processes kept over ${Math.round(OTHERS_MAX * 100)}% of the machine busy for all but ${verdict.quietMs} ms of the ${verdict.spanMs} ms sample (less than the ${MIN_QUIET_MS} ms it needs), so its frames measured the machine, not Chat`;
                        steps.push({ step, ok: false, skip: true, detail: `${busy}: ${JSON.stringify(detail)}` });
                        return;
                    }
                    rec(step, followed && verdict.met, detail);
                } finally {
                    // the sampler's timer would keep the run's node process alive past a step that threw
                    if (snaps == null) sampler.stop();
                }
            });

            // an image pasted into the box, as a person's Ctrl+V does
            const pasteImage = () =>
                h.ev(`(() => {
                    const box = ${inputOf(A)};
                    if (!box) return { ok: false, why: "no box" };
                    box.focus();
                    // a 320x200 picture drawn here, so the zoom has something to fit
                    const c = document.createElement("canvas");
                    c.width = 320;
                    c.height = 200;
                    const g = c.getContext("2d");
                    g.fillStyle = "#d97757";
                    g.fillRect(0, 0, 320, 200);
                    g.fillStyle = "#30302e";
                    g.fillRect(40, 40, 240, 120);
                    const bin = atob(c.toDataURL("image/png").split(",")[1]);
                    const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
                    const dt = new DataTransfer();
                    dt.items.add(new File([bytes], "shot.png", { type: "image/png" }));
                    const ev = new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true });
                    box.dispatchEvent(ev);
                    return { ok: true, taken: ev.defaultPrevented };
                })()`);

            // 17. an image pasted into the box: its chip opens it full size, and Escape closes it with the image still attached
            await run("17. pasted image opens", async (name) => {
                const pasted = await pasteImage();
                const chip = await polishWaitFor(h, `!!${layerOf(A)}?.querySelector("[data-attachment-chip] [data-attachment-open]")`, SHORT_MS);
                await h.ev(`${layerOf(A)}?.querySelector("[data-attachment-open]")?.click()`);
                const opened = await polishWaitFor(h, `!!document.querySelector("[data-image-zoom] [data-image-zoom-img]")`, SHORT_MS);
                await polishNap(400);
                const zoom = await h.ev(`(() => {
                    const img = document.querySelector("[data-image-zoom-img]");
                    const r = img?.getBoundingClientRect();
                    return img ? { src: img.getAttribute("src")?.slice(0, 5), w: Math.round(r.width), h: Math.round(r.height) } : null;
                })()`);
                await shot(h, "17-image-zoom");
                await key(h, KEYS.escape);
                const closed = await polishWaitFor(h, `!document.querySelector("[data-image-zoom]")`, SHORT_MS);
                const kept = await h.ev(`!!${layerOf(A)}?.querySelector("[data-attachment-chip] [data-attachment-open]")`);
                // take the image back out, so the box is as the steps before left it
                await h.ev(`${layerOf(A)}?.querySelector('[data-attachment-chip] button[title="Remove"]')?.click()`);
                rec(
                    `${name}: a pasted image shows a chip whose [data-attachment-open] opens [data-image-zoom] with the image drawn; Escape closes it and the image stays attached`,
                    pasted.ok && chip && opened && zoom != null && zoom.w > 0 && closed && kept,
                    { pasted, chip, opened, zoom, closed, kept }
                );
            });

            // 18. suggested replies: a turn that ends on a question offers the model's answers (the recommended one spelled
            // out first), a click sends one; a turn that ends on a statement offers the one next step the model names
            await run("18. suggested replies", async (name) => {
                await clearBox(h, A);
                await h.ev(`(() => {
                    window.__crSuggestAsked = [];
                    window.__chatSuggestFake = (d) => {
                        window.__crSuggestAsked.push(d);
                        return d.question ? ["B, ẩn thẻ Pin", "A", "C"] : ["vẽ tôi xem"];
                    };
                    return true;
                })()`);
                const chipsNow = `[...(${layerOf(A)}?.querySelectorAll("[data-chat-suggest-chip]") ?? [])].map((b) => ({ text: ${FLAT}(b.querySelector("span.truncate") ?? b), source: b.getAttribute("data-chat-suggest-chip") }))`;
                append(
                    ctx,
                    AC.userText("vẽ 3 phương án bố cục cho trang Jarvis", ts(ctx, -2000)),
                    AC.assistantText(
                        'Ba phương án: A cột phải tự cuộn, B cột phải thành tab, C cân lại hai cột. Theo tôi B gọn nhất.\n\nBạn chọn A, B hay C, và có ẩn thẻ "Pin an initiative" không?',
                        ts(ctx, -1000)
                    )
                );
                await setRoster({ idleSince: Date.now() });
                const shown = await polishWaitFor(h, `(${chipsNow}).length === 3`, WAIT_MS);
                await polishNap(400);
                await waitDrawn(h, composerOf(A), composerStill(A));
                const question = await h.ev(`({ chips: ${chipsNow}, asked: window.__crSuggestAsked.at(-1) ?? null })`);
                const geo = await h.ev(composerGeo(A));
                await shot(h, "18-suggest-question");
                await h.ev(`${layerOf(A)}?.querySelector("[data-chat-suggest-chip]")?.click()`);
                const sent = await polishWaitFor(
                    h,
                    `[...(${layerOf(A)}?.querySelectorAll("[data-chat-you], [data-chat-pending]") ?? [])].some((el) => ${FLAT}(el).includes("B, ẩn thẻ Pin")) && (${chipsNow}).length === 0`,
                    WAIT_MS
                );
                append(
                    ctx,
                    AC.userText("B, ẩn thẻ Pin", ts(ctx, 0)),
                    AC.assistantText("Xong: trang Jarvis giờ có bốn tab, và thẻ Pin ẩn khi đã ghim một initiative.", ts(ctx, 500))
                );
                await setRoster({ idleSince: Date.now() + 1000 });
                const next = await polishWaitFor(h, `(${chipsNow}).some((c) => c.text === "vẽ tôi xem")`, WAIT_MS);
                await polishNap(300);
                const statement = await h.ev(`({ chips: ${chipsNow}, asked: window.__crSuggestAsked.at(-1) ?? null })`);
                await shot(h, "18-suggest-next");
                const q = question.chips;
                rec(
                    `${name}: a question offers [data-chat-suggest-chip="model"] B, ẩn thẻ Pin · A · C above the one-row box, asked as a question with the person's last message; a click sends it (its bubble, pending or landed) and the chips go; a statement offers vẽ tôi xem`,
                    shown &&
                        chipsAbove(geo) &&
                        oneRow(geo) &&
                        q.map((c) => c.text).join(" · ") === "B, ẩn thẻ Pin · A · C" &&
                        q.every((c) => c.source === "model") &&
                        question.asked?.question === true &&
                        (question.asked?.recent ?? []).includes("vẽ 3 phương án bố cục cho trang Jarvis") &&
                        sent &&
                        next &&
                        statement.chips.length === 1 &&
                        statement.asked?.question !== true,
                    { question, geo, sent, statement }
                );
            });

            // 18b. a narrow box (a float window) keeps the suggested replies on one line: of three long answers, those that
            // fit whole are drawn (the first always), the rest left out, and the row is one chip tall
            await run("18b. suggested replies stay on one line", async (name) => {
                await clearBox(h, A);
                const LONG = ["Có, mở bundle ca mồi đầu giải thích giúp", "Không cần, tôi tự chấm luôn", "Để tôi đọc lại phần thứ tự làm trước đã"];
                await h.ev(`(() => { window.__chatSuggestFake = () => ${JSON.stringify(LONG)}; return true; })()`);
                append(
                    ctx,
                    AC.userText("hướng dẫn tôi cách chấm", ts(ctx, -1000)),
                    AC.assistantText("Mỗi check là một kiểu giả. Bạn muốn mình mở bundle ca đầu giải thích, hay tự chấm?", ts(ctx, 0))
                );
                await setRoster({ idleSince: Date.now() + 2000 });
                // the chips sit over the box, in the composer's wrapper: that is what a float window narrows
                const BOX = `${layerOf(A)}?.querySelector("[data-agent-chat-composer]")`;
                const up = await polishWaitFor(h, `[...(${layerOf(A)}?.querySelectorAll("[data-chat-suggest-chip]") ?? [])].some((b) => b.title.includes(${JSON.stringify(LONG[0])}))`, WAIT_MS);
                // as narrow as the float window's box in the report (about 560 px)
                await h.ev(`(() => { const b = ${BOX}; if (b) { b.dataset.crWas = b.style.maxWidth; b.style.maxWidth = "560px"; } return true; })()`);
                await polishNap(400);
                // which chips fit is decided by a ResizeObserver, and the ones that do not leave on an exit
                await waitDrawn(h, BOX, composerStill(A));
                const line = await h.ev(`(() => {
                    const row = ${layerOf(A)}?.querySelector("[data-chat-suggest]");
                    const chips = [...(row?.querySelectorAll("[data-chat-suggest-chip]") ?? [])];
                    const label = (b) => b.querySelector("span.truncate");
                    return {
                        tops: chips.map((b) => Math.round(b.getBoundingClientRect().top)),
                        rowH: row ? Math.round(row.getBoundingClientRect().height) : null,
                        rowW: row ? Math.round(row.getBoundingClientRect().width) : null,
                        right: chips.length ? Math.round(chips.at(-1).getBoundingClientRect().right - row.getBoundingClientRect().right) : null,
                        cut: chips.map((b) => { const l = label(b); return !!l && l.scrollWidth > l.clientWidth + 1; }),
                        titles: chips.map((b) => b.title),
                        rowWrapW: row ? Math.round(row.getBoundingClientRect().width) : null,
                    };
                })()`);
                await shot(h, "18b-suggest-one-line");
                await h.ev(`(() => { const b = ${BOX}; if (b) { b.style.maxWidth = b.dataset.crWas ?? ""; delete b.dataset.crWas; } delete window.__chatSuggestFake; return true; })()`);
                rec(
                    `${name}: over a 560 px box only the long answers that fit whole stay (one or two, the first first), on one line (one top, the row at most 30 px tall, the last chip inside the row), none ending in … unless it is alone`,
                    up &&
                        line.tops.length >= 1 &&
                        line.tops.length < 3 &&
                        new Set(line.tops).size === 1 &&
                        line.rowH != null && line.rowH <= 30 &&
                        line.right != null && line.right <= 1 &&
                        (line.tops.length === 1 || !line.cut.some(Boolean)) &&
                        (line.titles[0] ?? "").includes(LONG[0]) &&
                        line.titles.every((t) => LONG.some((l) => t.includes(l))),
                    line
                );
            });

            // 18c. over typed text, Shift+Enter on the chip Tab picked adds its text after the typed words (one space
            // between), sends nothing and lets go of the pick; only Enter, taken twice, replaces what was typed
            await run("18c. Shift+Enter adds a suggestion after the typed text", async (name) => {
                const FIRST = "Có, mở bundle ca mồi đầu giải thích giúp";
                await h.ev(`(() => { window.__chatSuggestFake = () => ${JSON.stringify([FIRST, "Không cần, tôi tự chấm luôn"])}; return true; })()`);
                append(
                    ctx,
                    AC.userText("chấm thử ca đầu", ts(ctx, -1000)),
                    AC.assistantText("Ca đầu cần mở witness.js. Bạn muốn mình mở và giải thích, hay tự đọc?", ts(ctx, 0))
                );
                await setRoster({ idleSince: Date.now() + 4000 });
                const chipUp = await polishWaitFor(h, `[...(${layerOf(A)}?.querySelectorAll("[data-chat-suggest-chip]") ?? [])].some((b) => b.title.includes(${JSON.stringify(FIRST)}))`, WAIT_MS);
                await clearBox(h, A);
                await typeInBox(h, A, "hello");
                await key(h, KEYS.tab);
                const picked = await polishWaitFor(h, `!!${layerOf(A)}?.querySelector("[data-chat-suggest-picked]")`, 3000);
                const sentBefore = await h.ev(`${layerOf(A)}?.querySelectorAll("[data-chat-you], [data-chat-pending]").length ?? 0`);
                await key(h, KEYS.shiftEnter);
                const want = "hello " + FIRST;
                const filled = await polishWaitFor(h, `((${inputOf(A)})?.innerText ?? "").replace(/\\n$/, "") === ${JSON.stringify(want)}`, 3000);
                const after = await h.ev(`({
                    text: ((${inputOf(A)})?.innerText ?? "").replace(/\\n$/, ""),
                    picked: !!${layerOf(A)}?.querySelector("[data-chat-suggest-picked]"),
                    sent: ${layerOf(A)}?.querySelectorAll("[data-chat-you], [data-chat-pending]").length ?? 0,
                })`);
                await shot(h, "18c-shift-enter-appends");
                await clearBox(h, A);
                await h.ev(`(() => { delete window.__chatSuggestFake; return true; })()`);
                rec(
                    `${name}: hello in the box, Tab picks the first chip and Shift+Enter makes the box read hello ${FIRST}, nothing is sent and no chip stays picked`,
                    chipUp && picked && filled && after.text === want && !after.picked && after.sent === sentBefore,
                    { chipUp, picked, filled, after, sentBefore }
                );
            });

            // 18c1. typing over the chips: "dong" starts "đóng gói lại đi" (marks aside), which lights its matched letters, fades the
            // chip it does not match and shows the rest as grey ghost text in the box; Tab puts the chip's whole text in, marks
            // and all, and sends nothing. "push" starts a later word of the other chip: it lights, with no ghost text
            await run("18c1. typed text lights its chip and ghosts the rest", async (name) => {
                const PACK = "đóng gói lại đi";
                const SHIP = "build rồi push luôn";
                await h.ev(`(() => { window.__chatSuggestFake = () => ${JSON.stringify([SHIP, PACK])}; return true; })()`);
                append(
                    ctx,
                    AC.userText("xong chưa", ts(ctx, -1000)),
                    AC.assistantText("Xong phần sửa. Giờ build rồi push, hay đóng gói lại trước?", ts(ctx, 0))
                );
                await setRoster({ idleSince: Date.now() + 4000 });
                const chipsOf = `[...(${layerOf(A)}?.querySelectorAll("[data-chat-suggest-chip]") ?? [])]`;
                const chipUp = await polishWaitFor(h, `${chipsOf}.some((b) => b.title.includes(${JSON.stringify(PACK)})) && ${chipsOf}.some((b) => b.title.includes(${JSON.stringify(SHIP)}))`, WAIT_MS);
                const read = `(() => {
                    const chip = (t) => ${chipsOf}.find((b) => b.title.includes(t));
                    const st = (b) => b ? { hit: b.querySelector("[data-chat-suggest-hit]")?.textContent ?? null, match: b.hasAttribute("data-chat-suggest-match"), faded: b.hasAttribute("data-chat-suggest-faded") } : null;
                    return {
                        pack: st(chip(${JSON.stringify(PACK)})),
                        ship: st(chip(${JSON.stringify(SHIP)})),
                        ghost: ${layerOf(A)}?.querySelector("[data-chat-ghost]")?.textContent ?? "",
                        text: ((${inputOf(A)})?.innerText ?? "").replace(/\\n$/, ""),
                    };
                })()`;
                await clearBox(h, A);
                const sentBefore = await h.ev(`${layerOf(A)}?.querySelectorAll("[data-chat-you], [data-chat-pending]").length ?? 0`);
                await typeInBox(h, A, "dong");
                const lit = await polishWaitFor(h, `${read}.ghost === " gói lại đi"`, 3000);
                const typed = await h.ev(read);
                await shot(h, "18c1-typeahead-ghost");
                await key(h, KEYS.tab);
                const took = await polishWaitFor(h, `${read}.text === ${JSON.stringify(PACK)}`, 3000);
                const taken = await h.ev(read);
                await clearBox(h, A);
                await typeInBox(h, A, "push");
                await polishWaitFor(h, `${read}.ship?.match === true`, 3000);
                const mid = await h.ev(read);
                await shot(h, "18c1-typeahead-word");
                const sent = await h.ev(`${layerOf(A)}?.querySelectorAll("[data-chat-you], [data-chat-pending]").length ?? 0`);
                await clearBox(h, A);
                await h.ev(`(() => { delete window.__chatSuggestFake; return true; })()`);
                rec(
                    `${name}: "dong" lights "đóng" on ${PACK}, fades ${SHIP} and ghosts " gói lại đi"; Tab makes the box read ${PACK}; "push" lights "push" on ${SHIP} with no ghost and fades ${PACK}; nothing is sent`,
                    chipUp && lit &&
                        typed.pack?.hit === "đóng" && typed.pack.match && !typed.pack.faded && typed.ship?.faded === true &&
                        took && taken.text === PACK &&
                        mid.ship?.hit === "push" && mid.ghost === "" && mid.pack?.faded === true &&
                        sent === sentBefore,
                    { chipUp, lit, typed, took, taken, mid, sent, sentBefore }
                );
            });

            // 18c2. a yes-or-no question gets ok and không at once, before the model answers; the model's answers that say
            // more than yes or no join after them, and a bare "ok làm đi" does not
            await run("18c2. a yes-or-no question offers ok and không at once", async (name) => {
                await clearBox(h, A);
                await h.ev(`(() => {
                    window.__crYesNoRelease = null;
                    window.__chatSuggestFake = () => new Promise((res) => { window.__crYesNoRelease = () => res(["ok làm đi", "build rồi push luôn"]); });
                    return true;
                })()`);
                const chipsNow = `[...(${layerOf(A)}?.querySelectorAll("[data-chat-suggest-chip]") ?? [])].map((b) => ({ text: ${FLAT}(b.querySelector("span.truncate") ?? b), source: b.getAttribute("data-chat-suggest-chip") }))`;
                append(
                    ctx,
                    AC.userText("sửa lỗi thẻ gợi ý đi", ts(ctx, -1000)),
                    AC.assistantText("Đã sửa xong, test pass. Có muốn mình build luôn không?", ts(ctx, 0))
                );
                await setRoster({ idleSince: Date.now() + 6000 });
                const early = await polishWaitFor(h, `(${chipsNow}).map((c) => c.text).join("|") === "ok|không"`, 3000);
                const before = await h.ev(`({ chips: ${chipsNow}, asked: typeof window.__crYesNoRelease === "function" })`);
                await shot(h, "18c2-yes-no-early");
                await h.ev(`(() => { window.__crYesNoRelease?.(); return true; })()`);
                const later = await polishWaitFor(h, `(${chipsNow}).some((c) => c.text === "build rồi push luôn")`, 3000);
                await polishNap(300);
                const after = await h.ev(`({ chips: ${chipsNow} })`);
                await shot(h, "18c2-yes-no-model");
                await h.ev(`(() => { delete window.__chatSuggestFake; delete window.__crYesNoRelease; return true; })()`);
                rec(
                    `${name}: while the model's call is still out the row reads ok · không ([data-chat-suggest-chip="rule"]); once it answers, build rồi push luôn joins after them and ok làm đi does not`,
                    early &&
                        before.asked &&
                        before.chips.every((c) => c.source === "rule") &&
                        later &&
                        after.chips.map((c) => c.text).join(" · ") === "ok · không · build rồi push luôn",
                    { before, after }
                );
            });

            // 18d. two lines of text and an image: the box grows, the text and the attachment on top and + and Send in a
            // row at the bottom (Main.dc.html, the fourth board); emptied, it is one row again
            await run("18d. several lines grow the box", async (name) => {
                await clearBox(h, A);
                await typeInBox(h, A, "như này nhìn rất rối");
                const before = await h.ev(composerGeo(A));
                await key(h, KEYS.shiftEnter);
                await h.cdp("Input.insertText", { text: "so với ảnh Desktop thì dòng nào nên bỏ trước?" });
                const grewText = await polishWaitFor(h, `${boxOf(A)}?.getAttribute("data-chat-box-layout") === "grown"`, SHORT_MS);
                await polishNap(700);
                await waitDrawn(h, composerOf(A), composerStill(A));
                const lines = await h.ev(composerGeo(A));
                const pasted = await pasteImage();
                const chip = await polishWaitFor(h, `!!${boxOf(A)}?.querySelector("[data-attachment-chip]")`, SHORT_MS);
                // past the height spring
                await polishNap(900);
                await waitDrawn(h, composerOf(A), composerStill(A));
                const grown = await h.ev(composerGeo(A));
                const order = await h.ev(`(() => {
                    const box = ${boxOf(A)};
                    const a = box?.querySelector("[data-attachment-chip]")?.getBoundingClientRect();
                    const w = box?.querySelector("[data-chat-well]")?.getBoundingClientRect();
                    return a && w ? { chipAboveText: a.bottom <= w.top + 1 } : null;
                })()`);
                await shot(h, "18d-several-lines");
                await h.ev(`${boxOf(A)}?.querySelector('[data-attachment-chip] button[title="Remove"]')?.click()`);
                await clearBox(h, A);
                const back = await polishWaitFor(h, `${boxOf(A)}?.getAttribute("data-chat-box-layout") === "row"`, SHORT_MS);
                await polishNap(900);
                await waitDrawn(h, composerOf(A), composerStill(A));
                const after = await h.ev(composerGeo(A));
                rec(
                    `${name}: one line typed keeps the box one row; a second line (Shift+Enter) grows it ([data-chat-box-layout] grown) with the text on top and + and Send in a row under it; a pasted image adds its chip above the text; emptied, the box is one row 44px high again`,
                    oneRow(before) && grewText && grownRows(lines) && pasted.ok && chip && grownRows(grown) && grown.box.h > lines.box.h && order?.chipAboveText === true && back && oneRow(after),
                    { before, lines, pasted, chip, grown, order, back, after }
                );
            });

            // 20. a new turn whose command has run 15 s with no result yet: Open the terminal alone (it edited nothing)
            await run("20. running chips terminal", async (name) => {
                append(
                    ctx,
                    AC.userText("chạy test đi", ts(ctx, -16_000)),
                    AC.toolUse("toolu_cr_longbash", "Bash", { command: "npm test" }, ts(ctx, -15_000))
                );
                await setRoster(WORKING);
                const shown = await polishWaitFor(h, `!!${layerOf(A)}?.querySelector('[data-chat-action-chip="terminal"]')`, WAIT_MS);
                await polishNap(300);
                const actions = await h.ev(`[...(${layerOf(A)}?.querySelectorAll("[data-chat-action-chip]") ?? [])].map(${FLAT})`);
                const sentence = await h.ev(`${lastFold(A)}?.querySelector("[data-fold-sentence]")?.textContent.trim() ?? null`);
                await shot(h, "20-running-terminal");
                rec(
                    `${name}: a command running 10 s or more offers [data-chat-action-chip="terminal"] Open the terminal, and no Show the diff in a turn that edited nothing; the fold, for a command with no description, reads Running npm test`,
                    shown && actions.join(",") === "Open the terminal" && sentence === "Running npm test",
                    { shown, actions, sentence }
                );
                await setRoster({});
            });

            // 21. a command with a description: its line says the description in place of Ran and the command, and the
            // command shows at the top of the line once opened; a command with none keeps Ran and its first line
            await run("21. described command", async (name) => {
                append(
                    ctx,
                    AC.toolResult("toolu_cr_longbash", "24 passing", ts(ctx, -2_000)),
                    AC.toolUse("toolu_cr_described", "Bash", { command: "curl -s localhost:5174/health", description: "Confirmed the server is no longer running" }, ts(ctx, -1_500)),
                    AC.toolResult("toolu_cr_described", "curl: (7) Failed to connect", ts(ctx, -1_000)),
                    AC.assistantText("The tests pass and the server is down.", ts(ctx, -500))
                );
                await setRoster({});
                const lastWork = `[...(${layerOf(A)}?.querySelectorAll("[data-chat-work]") ?? [])].pop()`;
                const lines = `[...(${lastWork}?.querySelectorAll("[data-chat-step]") ?? [])]`;
                const folded = await polishWaitFor(h, `(${lastFold(A)}?.querySelector("[data-fold-sentence]")?.textContent.trim() ?? "") === "Ran 2 commands"`, WAIT_MS);
                // the turn is over, so its stretch is inside its "Worked for" line: pressed, the turn draws it
                const turnShut = await h.ev(`${lastTurnLine(A)}?.getAttribute("aria-expanded") ?? null`);
                await h.ev(`${lastTurnLine(A)}?.click()`);
                const turnOpen = await polishWaitFor(h, lastStretchShown(A), SHORT_MS);
                await polishNap(450);
                await h.ev(`${lastFold(A)}?.click()`);
                const opened = await polishWaitFor(h, `${lines}.length === 2`, SHORT_MS);
                await polishNap(450);
                await h.ev(`${lines}[1]?.click()`);
                const detail = await polishWaitFor(h, `!!${lines}[1]?.parentElement?.querySelector("[data-tool-panel]")`, SHORT_MS);
                await polishNap(450);
                const got = await h.ev(`(() => {
                    const [plain, described] = ${lines};
                    const chip = (s, kind) => s?.querySelector('[data-chat-step-chip="' + kind + '"]')?.textContent.trim() ?? null;
                    return {
                        plain: { text: ${FLAT}(plain).slice(0, 80), command: chip(plain, "command") },
                        described: {
                            text: ${FLAT}(described).slice(0, 80),
                            description: chip(described, "description"),
                            command: chip(described, "command"),
                            panel: ${FLAT}(described?.parentElement?.querySelector("[data-tool-panel]")).slice(0, 200),
                        },
                    };
                })()`);
                await shot(h, "21-described-command");
                rec(
                    `${name}: the stretch folds into Ran 2 commands (inside the finished turn's "Worked for" line, which draws it once pressed); opened, npm test is its command's first line alone (no verb), the described call reads Confirmed the server is no longer running with no Ran and no command chip, and opening it shows curl -s localhost:5174/health`,
                    folded && turnShut === "false" && turnOpen && opened && detail &&
                        got.plain.text === "npm test" && got.plain.command === "npm test" &&
                        got.described.description === "Confirmed the server is no longer running" &&
                        got.described.command == null && !got.described.text.startsWith("Ran") &&
                        got.described.panel.includes("curl -s localhost:5174/health"),
                    { folded, turnShut, turnOpen, opened, detail, got }
                );
            });

            return steps;
        },

        async teardown(h, ctx) {
            const step = async (what, fn) => {
                try {
                    await fn();
                } catch (e) {
                    console.error(`chat-redesign teardown: ${what} failed: ${e?.message ?? e}`);
                }
            };
            await step("remove the probes", () =>
                h.ev(
                    `(() => { if (window.__crFrames) window.__crFrames.on = false; delete window.__crFrames; delete window.__crDrag; delete window.__chatSuggestFake; delete window.__crSuggestAsked; return true; })()`
                )
            );
            if (ctx.tab != null) {
                await step("clear the exit", () =>
                    h.rpc("eventpublish", {
                        event: "controllerstatus",
                        scopes: [`block:${ctx.tab.blockId}`],
                        data: { blockid: ctx.tab.blockId, shellprocstatus: "running", shellprocexitcode: 0 },
                    })
                );
                await step("detach the brainstorm", () =>
                    AC.agentPage(h, `const S = await mod("app/view/agents/brainstormstore.ts"); S.detachBrainstorm(${JSON.stringify(ctx.tab.tabId)}); return true;`)
                );
            }
            await step("restore the roster", () => AC.restoreRoster(h));
            await step("close the fixture tab", () => closeTabs(h, ctx));
            if (ctx.project != null) {
                // deleteproject leaves the channel createproject made, so that goes too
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
            // wavesrv's transcript watch can hold the fixture file for a moment after its agent is gone
            for (const dir of [ctx.dir, ctx.cwd]) {
                if (dir) await step(`remove ${dir}`, () => rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 }));
            }
            await step("go home", () => h.goto("cockpit"));
        },
    };

    return [scenario];
}
