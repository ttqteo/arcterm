// The brainstorm's talk phase in the right rail: the question is drawn in the rail's Brainstorm tab, not in the center
// (docs/superpowers/specs/2026-12-14-brainstorm-in-right-rail-design.md). The two scenarios of this file are written
// against the selectors the tab and the design share, not against the components:
//
//   brainstorm-rail-tab    the tab's width and its own grip, the question in [data-brainstorm-talk], the keys that work only
//                          while the focus is in the tab, the design opened from the tab over Chat and the board dialogs, the
//                          first open once per brainstorm, the judge's wait and the working note, the switch (Question · Decided · Boards), and the
//                          header's, the tree's and Alt+C's doors (decisions 1-7, P2-P12, board A of the Prototype)
//   brainstorm-rail-chat   Chat's pointer line [data-chat-bscard-rail] in place of the question card while the rail shows
//                          Brainstorm, the Confirm the design card kept beside Review the design in the tab with the decisions it
//                          waits on [data-rail-brainstorm-waiting-row="<part>"], the review held while the agent writes up a
//                          press in it, and a second agent's first question opening the rail only once that agent has the
//                          focus (P7, P12)
//
// DOM contract (plan "Shared contract"): the rail is aside[aria-label="Agent details"] and the tab's root is
// [data-rail-brainstorm]; the talk view [data-brainstorm-talk] holds the center's question attributes (data-brainstorm-question,
// -option="i", -answer, -why, -new-findings, -judging, -judge-status, -working, -design-btn); the switch above it has the
// options [data-rail-talk-tab="question|decided|boards"] (role tab, aria-selected) over the views [data-rail-talk-view],
// and the Boards view's board chips are [data-rail-board="<name>"]; [data-rail-brainstorm-review] is Review the design; the tab's grip is the rail's
// [role="separator"][aria-label="Resize panel"] with aria-valuenow and aria-valuemax. In the center the design is
// [data-brainstorm-pane][data-brainstorm-view="design"] with its back chip [data-brainstorm-back] ("Close the design" during
// the talk phase), its own Boards and Decided column [data-brainstorm-board-rail] and no [data-brainstorm-rail-slot]; a
// board opened large over it is [data-brainstorm-board-dialog], one opened over Chat is [data-chat-board-dialog].
//
// One fixture Claude agent (two for brainstorm-rail-chat) over a real tab with a shell controller (so a line sent to it has
// somewhere to go), a fixture roster row for it (the page's dev mock roster), a throwaway git project with a canvas of one
// board registered with the app, and a fixture transcript: as chat-brainstorm-review makes them. The rail starts closed with
// no stored Brainstorm width, and File's width stored at a value of its own (FILE_WIDTH) so a step can tell which of the two
// stored widths a tab used. This run's agents run no CDP: the scenarios are checked by the plan's Final.
//
// `kit` is scenarios.mjs's BS_KIT. Its talk-phase helpers are used as they are: bsShowTalk (the rail on the agent's Brainstorm
// tab), bsOpenDesignFromTab, bsCloseRail, bsRailTab(h) (the shown rail tab's key, null while the rail is hidden) and the talk-aware
// bsRead, whose `talk` field says whether the question was read from [data-brainstorm-talk].

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";

const PROJECT = "verify-brainstorm-rail";
const TOPIC = "sync-retry-rail";
const TOPIC_B = "sync-retry-rail-second";
const NAME_A = "brainstorm rail main";
const NAME_B = "brainstorm rail second";
const WAIT_MS = 15000;
const SHORT_MS = 5000;
const BOARD = "Main.dc.html";

// the keys a scenario touches, saved in arrange and put back in teardown. GRID_KEY and GRID_EMPTY are scenarios.mjs's (the
// kit does not carry them): the empty grid keeps the agent in the one-cell layout
const RAIL_VISIBLE_KEY = "agent.rail.visible";
const RAIL_TAB_KEY = "agent.rail.tab";
const FILE_WIDTH_KEY = "agent.rail.wideWidth";
const BRAINSTORM_WIDTH_KEY = "agent.rail.brainstormWidth";
const SECTIONS_KEY = "cockpit.rail.sections";
const CHATMODE_KEY = "agent.chatmode";
const GRID_KEY = "agent.grids";
const GRID_EMPTY = { project: null, grids: {} };
const SENT_KEY = "chat.brainstorm.sent";
const SEEN_KEY = "chat.brainstorm.seenBoards";
const HINTS_KEY = "brainstorm.hintsSeen";
// the brainstorm rail's dragged width in the details rail's place (brainstormrail.tsx SLOT_WIDTH_KEY)
const SLOT_RAIL_WIDTH_KEY = "brainstorm.slotRailWidth";
const LS_KEYS = [RAIL_VISIBLE_KEY, RAIL_TAB_KEY, FILE_WIDTH_KEY, BRAINSTORM_WIDTH_KEY, SECTIONS_KEY, CHATMODE_KEY, GRID_KEY, SENT_KEY, SEEN_KEY, HINTS_KEY, SLOT_RAIL_WIDTH_KEY];
// the slot's rail opens at this share of its pane (the agent column and the rail), kept between its 280px and what leaves
// the question 360px (brainstormmodel.ts RAIL_DEFAULT_FRAC, RAIL_MIN_W, QUESTION_MIN_W)
const slotRailDefault = (pane) => Math.min(pane - 360, Math.max(280, pane * 0.32));
// File's stored width, set apart from the 520 default and the Brainstorm tab's 600: a tab that used it is told from one that
// did not, and a drag of the Brainstorm tab that moved it shows
const FILE_WIDTH = 480;

// --- the brainstorm --------------------------------------------------------------------------------------------------

const TITLES = { intent: "Intent and why", policy: "Retry policy", limits: "Retry limits", logging: "What it logs" };

// part rows as the rail-tab scenarios write them: a settled part has a gist, an asked one has no body yet, a guess names whose
const part = (id, state, extra = {}) => ({
    id,
    title: TITLES[id],
    state,
    body: state === "asked" ? "" : `${TITLES[id]}: the decision, in a sentence or two. It is settled.`,
    ...(state === "asked" ? {} : { gist: `${TITLES[id]}: settled.` }),
    ...(state === "guess" ? { from: "agent's call" } : {}),
    ...extra,
});

// question 1: three answers with their pros and cons, the judge's pick on the first and one board for its part
const Q1 = {
    n: 1,
    part: "policy",
    text: "Which retry policy should the sync client use?",
    why: "A flaky network fails in bursts, so a retry that waits longer each time is gentler on the server than one that retries at once.",
    read: "Backoff is the safe default: a fixed delay hammers a struggling server, and no retry pushes the work onto every caller.",
    options: [
        {
            label: "Exponential backoff",
            detail: "Wait twice as long after each failure, up to a cap.",
            pick: true,
            pros: ["Gentle on a server that is struggling.", "Ends a burst of failures without a counter.", "One setting: the cap."],
            cons: ["A caller waits longer on a short outage.", "The cap needs a number."],
        },
        {
            label: "Fixed delay",
            detail: "Wait the same time between every attempt.",
            pros: ["Easy to explain.", "Easy to test."],
            cons: ["Hammers a server that is struggling.", "A long outage costs many attempts."],
        },
        {
            label: "No retry",
            detail: "Fail at once and let the caller decide.",
            pros: ["Nothing to tune."],
            cons: ["Every caller grows its own retry.", "A short blip fails a whole sync."],
        },
    ],
    // the file's judge record is { added, dropped } (the parser reads it as kind "weighed"); `kind` is written too, as the
    // plan words it
    judge: { kind: "weighed", added: [], dropped: [{ name: "Retry forever", reason: "a stuck call never answers its caller." }] },
};
// question 2, asked while question 1 stays in Decided so far
const Q2 = {
    n: 2,
    part: "limits",
    text: "How many attempts should the client make before it gives up?",
    why: "A flaky link needs more than the default three, but a long retry hides a real outage from the person waiting.",
    options: [
        { label: "Five attempts", detail: "Then give up and say so.", pick: true },
        { label: "Three attempts", detail: "The library's default." },
    ],
};
// the judge's wait over question 2: its approaches and no options yet
const APPROACHES = [
    { name: "Count the attempts", description: "Give up after a fixed number of tries.", facts: ["One number to tune."] },
    { name: "Cap the total time", description: "Give up after a fixed time, however many tries it took.", facts: [] },
    { name: "Both, whichever comes first", description: "A count and a time limit together.", facts: ["Two numbers to tune."] },
    { name: "Let the caller say", description: "The caller passes its own limit.", facts: [] },
];
const Q2_WAIT = { n: 2, part: "limits", text: Q2.text, why: "You are not sure, so I listed what could bound a retry and handed the list to the judge.", approaches: APPROACHES };
const JUDGE_WORKING = `The judge is weighing ${APPROACHES.length} approaches.`;
const WRITING_UP = "Writing up your answer.";

// question 1 as answered with the second answer, kept in Decided so far once question 2 is open
const ANSWERED_1 = { kind: "question", n: 1, q: Q1.text, a: Q1.options[1].label, into: ["policy"], part: "policy", options: Q1.options, picked: 1, judge: Q1.judge };

const file = (over) => ({
    v: 1,
    title: "Sync client retries",
    spec: "docs/superpowers/specs/2026-12-14-sync-retry-design.md",
    canvas: TOPIC,
    question: Q1,
    working: null,
    parts: [part("intent", "yours"), part("policy", "asked", { boards: [BOARD] })],
    history: [],
    done: false,
    check: null,
    run: null,
    ...over,
});
const Q1_FILE = file({});
const Q2_PARTS = [part("intent", "yours"), part("policy", "yours", { from: "answer 1", boards: [BOARD] }), part("limits", "asked", { boards: [BOARD] })];
const Q2_FILE = file({ question: Q2, parts: Q2_PARTS, history: [ANSWERED_1] });
const JUDGE_FILE = file({ question: Q2_WAIT, working: JUDGE_WORKING, parts: Q2_PARTS, history: [ANSWERED_1] });
const WORKING_FILE = file({ question: null, working: WRITING_UP, parts: Q2_PARTS, history: [ANSWERED_1] });
// the design done with two guesses left to confirm: Chat's Confirm the design card, and the tab's Review the design
const DONE_FILE = file({
    question: null,
    done: true,
    parts: [part("intent", "yours"), part("policy", "yours", { from: "answer 1", boards: [BOARD] }), part("limits", "guess"), part("logging", "guess")],
    history: [ANSWERED_1],
});

// the second agent's first question (no canvas: no board)
const QB = {
    n: 1,
    part: "limits",
    text: "What should the second client cover?",
    why: "It decides how much the second agent has to change.",
    options: [
        { label: "Only its own requests", detail: "The server stays as it is.", pick: true },
        { label: "The server's side too", detail: "Both ends change together." },
    ],
};
const B_FILE = {
    v: 1,
    title: "Second sync client",
    spec: "docs/superpowers/specs/2026-12-14-second-client-design.md",
    question: QB,
    working: null,
    parts: [part("intent", "yours"), part("limits", "asked")],
    history: [],
    done: false,
    check: null,
    run: null,
};

// --- page expressions --------------------------------------------------------------------------------------------------

const FLAT = `((el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim())`;
const ASIDE = `document.querySelector('aside[aria-label="Agent details"]')`;
const TAB = `${ASIDE}?.querySelector("[data-rail-brainstorm]")`;
const TALK = `document.querySelector("[data-brainstorm-talk]")`;
const PANE = `document.querySelector("[data-brainstorm-pane]")`;
const DESIGN = `document.querySelector('[data-brainstorm-pane][data-brainstorm-view="design"]')`;
const BOARD_DIALOG = `document.querySelector("[data-brainstorm-board-dialog]")`;
// a board open over Chat: the dialog's root [data-chat-board-dialog] stays mounted with no board open, so it is the board's own
// preview inside it that says one is open
const CHAT_DIALOG = `document.querySelector("[data-chat-board-dialog] [data-bsband-preview]")`;
const GRIP = `${ASIDE}?.querySelector('[role="separator"][aria-label="Resize panel"]')`;
const WIDTH = `Math.round(${ASIDE}?.getBoundingClientRect().width ?? 0)`;
const GRIP_MAX = `Number(${GRIP}?.getAttribute("aria-valuemax") ?? NaN)`;
// the talk phase's switch (docs/superpowers/specs/2026-12-17-decided-in-rail-design.md): its options
// [data-rail-talk-tab="question|decided|boards"] (role tab, aria-selected), and the view each shows [data-rail-talk-view]
const VIEW_TAB = (name) => `${TAB}?.querySelector('[data-rail-talk-tab="${name}"]')`;
const VIEW = (name) => `${TAB}?.querySelector('[data-rail-talk-view="${name}"]')`;
const CHIP = `${TAB}?.querySelector('[data-rail-board="${BOARD}"]')`;
const layerOf = (id) => `document.querySelector('[data-agent-chat="${id}"]')`;
const inputOf = (id) => `${layerOf(id)}?.querySelector("[data-chat-input]")`;
const lineOf = (id) => `${layerOf(id)}?.querySelector("[data-chat-bscard-rail]")`;
const cardOf = (id, kind) => `${layerOf(id)}?.querySelector('[data-chat-bscard-kind="${kind}"]')`;
const REVIEW_BTN = `${TAB}?.querySelector("[data-rail-brainstorm-review]")`;
// the focus is on no field and off the Agent surface: a bare letter with the focus on the surface off every field is typed into
// Chat's box (chattypingtarget.ts), so a shortcut is tried from the nav rail
const NAV_BUTTON = `document.querySelector("nav button")`;

// keys as a person presses them. A letter goes as keyDown with its text; Enter with its character; Escape bare
const KEYS = {
    a: { key: "a", code: "KeyA", windowsVirtualKeyCode: 65, text: "a" },
    b: { key: "b", code: "KeyB", windowsVirtualKeyCode: 66, text: "b" },
    // the talk phase's switch: Question, Decided, Boards
    1: { key: "1", code: "Digit1", windowsVirtualKeyCode: 49, text: "1" },
    2: { key: "2", code: "Digit2", windowsVirtualKeyCode: 50, text: "2" },
    3: { key: "3", code: "Digit3", windowsVirtualKeyCode: 51, text: "3" },
    "[": { key: "[", code: "BracketLeft", windowsVirtualKeyCode: 219, text: "[" },
    "]": { key: "]", code: "BracketRight", windowsVirtualKeyCode: 221, text: "]" },
    Enter: { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" },
    Escape: { key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 },
    altC: { key: "c", code: "KeyC", windowsVirtualKeyCode: 67, modifiers: 1 },
};

export default function (kit) {
    const {
        waveService,
        polishWaitFor,
        polishNap,
        skipStep,
        UI_ROUTE,
        waitForProjectInConfig,
        bsClosePeek,
        bsSeeHints,
        bsHoldAgent,
        bsRead,
        bsUntil,
        bsClick,
        bsMouseClick,
        bsKeysArrive,
        bsMark,
        bsTyped,
        bsPartSel,
        BS_TYPED_INSTALL,
        BS_TYPED_REMOVE,
        BS_SWITCH,
        BS_VIEWS,
        BS_CHIP,
        bsShowTalk,
        bsOpenDesignFromTab,
        bsCloseRail,
        bsRailTab,
    } = kit;
    const { makeTab, closeTabs } = AC.tabFixtures({ waveService });

    // --- input ----------------------------------------------------------------------------------------------------------

    async function press(h, name, nap = 300) {
        const { text, ...def } = KEYS[name];
        await h.cdp("Input.dispatchKeyEvent", { type: "keyDown", ...def, ...(text != null ? { text } : {}) });
        await h.cdp("Input.dispatchKeyEvent", { type: "keyUp", ...def });
        await polishNap(nap);
    }
    const mouse = (h, type, x, y, extra = {}) => h.cdp("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1, ...extra });

    // drags the open tab's grip `dx` px to the left (the rail is at the window's right edge, so left widens it)
    async function dragGrip(h, dx) {
        const at = await h.ev(`(() => { const g = ${GRIP}; if (!g) return null; const r = g.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
        if (at == null) return false;
        await mouse(h, "mousePressed", at.x, at.y);
        for (const f of [0.25, 0.5, 0.75, 1]) await mouse(h, "mouseMoved", at.x - dx * f, at.y, { buttons: 1 });
        await mouse(h, "mouseReleased", at.x - dx, at.y);
        await polishNap(300);
        return true;
    }

    // a value read until it stops moving: the rail's width slides when it opens and snaps or slides when a tab changes it
    async function settled(h, expr, ms = 3000) {
        let last = null;
        let same = 0;
        for (const start = Date.now(); Date.now() - start < ms; await polishNap(150)) {
            const v = await h.ev(expr);
            same = v === last ? same + 1 : 0;
            last = v;
            if (same >= 2) break;
        }
        return last;
    }

    // --- the rail -------------------------------------------------------------------------------------------------------

    // waits for the shown rail tab to be `key` (null: the rail hidden)
    async function waitRail(h, key, ms = SHORT_MS) {
        for (const start = Date.now(); Date.now() - start < ms; await polishNap(150)) {
            if ((await bsRailTab(h)) === key) return true;
        }
        return false;
    }
    const clickRailTab = (h, key) => h.ev(`${ASIDE}?.querySelector('[role="tab"][data-rail-key="${key}"]')?.click()`);
    // the view the switch shows (its selected option), null with no switch
    const shownView = (h) => h.ev(`${TAB}?.querySelector('[data-rail-talk-tab][aria-selected="true"]')?.getAttribute("data-rail-talk-tab") ?? null`);
    // picks a view by its option; the view shown once it holds (its body drawn, not hidden)
    async function setView(h, name) {
        if ((await shownView(h)) !== name) await h.ev(`${VIEW_TAB(name)}?.click()`);
        await polishWaitFor(h, `${VIEW_TAB(name)}?.getAttribute("aria-selected") === "true" && (${VIEW(name)}?.getClientRects().length ?? 0) > 0`, 2000);
        return shownView(h);
    }
    // the focus into the tab: a click on its question, then the root itself when that left the focus elsewhere. True once inside
    async function focusTab(h) {
        await bsMouseClick(h, `${TALK}?.querySelector("h1") ?? ${TALK} ?? ${TAB}`);
        await polishNap(200);
        const inside = () => h.ev(`!!${TAB} && ${TAB}.contains(document.activeElement)`);
        if (await inside()) return true;
        await h.ev(`${TAB}?.focus?.()`);
        return inside();
    }

    // --- Chat and the center --------------------------------------------------------------------------------------------

    // where the center, the board dialogs and the focus are, in one read
    const center = (h, A) =>
        h.ev(`(() => {
            const flat = ${FLAT};
            const pane = ${PANE};
            const aside = ${ASIDE};
            const chat = ${layerOf(A)};
            const col = document.querySelector("[data-brainstorm-board-rail]");
            const box = chat?.querySelector("[data-chat-input]");
            return {
                pane: !!pane,
                view: pane?.getAttribute("data-brainstorm-view") ?? null,
                chat: !!chat && chat.getBoundingClientRect().width > 0,
                slot: !!document.querySelector("[data-brainstorm-rail-slot]"),
                col: !!col,
                colInCenter: !!col && !(aside?.contains(col) ?? false),
                back: flat(pane?.querySelector("[data-brainstorm-back]")),
                dialog: !!${BOARD_DIALOG},
                chatDialog: !!${CHAT_DIALOG},
                focusInBox: !!box && (box === document.activeElement || box.contains(document.activeElement)),
                mode: window.__arcChatMode?.get(${JSON.stringify(A)}) ?? null,
            };
        })()`);
    const focusBox = (h, A) => h.ev(`(() => { const el = ${inputOf(A)}; el?.focus(); return !!el && (el === document.activeElement || el.contains(document.activeElement)); })()`);
    const boxText = (h, A) => h.ev(`(${FLAT})(${inputOf(A)})`);
    // the box emptied as a person does it: focus, Ctrl/Cmd+A, Backspace as keys (scenarios.mjs acClear, which the kit does not carry).
    // execCommand("selectAll") then ("delete") leaves Chat's Lexical box as it was: the editor has not heard of the new selection yet.
    // True once the box reads empty; false when it is not there or stays full
    async function clearBox(h, A) {
        const there = await h.ev(`(() => { const el = ${inputOf(A)}; if (!el) return false; el.focus(); return true; })()`);
        if (!there) return false;
        const mac = await h.ev(`/Mac/i.test(navigator.platform)`);
        const send = async (k) => {
            for (const type of ["keyDown", "keyUp"]) await h.cdp("Input.dispatchKeyEvent", { type, ...k });
        };
        await send({ key: "a", code: "KeyA", windowsVirtualKeyCode: 65, modifiers: mac ? 4 : 2, commands: ["selectAll"] });
        await send({ key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 });
        return polishWaitFor(h, `(${FLAT})(${inputOf(A)}) === ""`, 2000);
    }
    const focusSurface = (h) => h.ev(`document.activeElement?.blur?.(); document.querySelector("[data-cockpit-surface-wrap]")?.focus?.(); true`);

    // --- the brainstorm file --------------------------------------------------------------------------------------------

    // writes a brainstorm file and has the page read it now: the agent's hook reveals after each write, which attaches the
    // brainstorm (the first time) and polls it. `which` is "a" or "b"
    async function writeBrainstorm(h, ctx, body, which = "a") {
        const path = which === "b" ? ctx.bsFileB : ctx.bsFile;
        const tab = which === "b" ? ctx.tabB : ctx.tab;
        const topic = which === "b" ? TOPIC_B : TOPIC;
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, JSON.stringify(body, null, 2));
        await h.rpc("uireveal", { address: `brainstorm:${topic}`, callerblockid: tab.blockId, callercwd: ctx.cwd }, UI_ROUTE);
    }
    // what the page's store holds of an agent's brainstorm: the center's mode and the open question's number
    const storeOf = (h, id) =>
        AC.agentPage(
            h,
            `const S = await mod("app/view/agents/brainstormstore.ts");
            const s = S.getBrainstorm(${JSON.stringify(id)});
            return { mode: s?.mode ?? null, n: s?.file?.question?.n ?? null, done: s?.file?.done ?? null };`
        );
    const waitStore = async (h, id, want, ms = WAIT_MS) => {
        let s = null;
        for (const start = Date.now(); Date.now() - start < ms; await polishNap(200)) {
            s = await storeOf(h, id).catch(() => null);
            if (s != null && want(s)) return { ...s, ok: true };
        }
        return { ...(s ?? {}), ok: false };
    };
    const setJudgeReading = (h, ctx) =>
        h.rpc("setmeta", {
            oref: `tab:${ctx.tab.tabId}`,
            meta: { "brainstorm:judgestate": "reading", "brainstorm:judgets": Date.now(), "brainstorm:judgerun": "", "brainstorm:judgechannel": "", "brainstorm:judgereason": "" },
        });

    // --- the fixture ----------------------------------------------------------------------------------------------------

    const rosterRow = (ctx, tab, name, transcript) => ({
        project: PROJECT,
        task: "",
        agent: "claude",
        model: "opus",
        state: "idle",
        idleSince: ctx.idleSince,
        usage: { contextpct: 42 },
        id: tab.tabId,
        name,
        blockId: tab.blockId,
        transcriptPath: transcript,
    });
    const rosterRows = (ctx) => [rosterRow(ctx, ctx.tab, NAME_A, ctx.transcript), ...(ctx.tabB != null ? [rosterRow(ctx, ctx.tabB, NAME_B, ctx.transcriptB)] : [])];
    // the agent's turn has ended now: a line sent before it is taken (the pane's sent line settles on it)
    async function agentTook(h, ctx) {
        ctx.idleSince = Date.now();
        await AC.setRoster(h, rosterRows(ctx));
    }

    // a Claude transcript long enough that Chat scrolls, then the request the brainstorm answers
    function writeTranscript(ctx, tag) {
        const base = Date.now() - 3_600_000;
        const o = (sec) => ({ cwd: ctx.dir, ts: new Date(base + sec * 1000).toISOString() });
        const lines = [];
        for (let i = 0; i < 6; i++) {
            lines.push(AC.userText(`question ${i}: how does part ${i} of the sync client work?`, o(i * 10)));
            lines.push(AC.assistantText(`Reply ${i}. The sync client retries a failed request, and each attempt logs what it sent.`, o(i * 10 + 2)));
        }
        lines.push(AC.userText("make the sync client retry a failed request", o(300)));
        return AC.writeTranscript(ctx.dir, `brainstorm-rail-${tag}`, lines);
    }

    // Reloads and waits for the new document's nav rail; the old document carries a mark the new one lacks, so a wait for the nav
    // is not answered by the page being torn down
    async function reload(h) {
        await h.ev("window.__arcBsRailReloading = true");
        try {
            await h.ev("location.reload()");
        } catch {
            /* the evaluate is cut off by the navigation it just started */
        }
        for (let i = 0; i < 120; i++) {
            await polishNap(500);
            const ready = await h.ev(`!window.__arcBsRailReloading && !!document.querySelector("nav button")`).catch(() => false);
            if (ready) return true;
        }
        return false;
    }

    // One agent (two with `second`) in Chat, the rail closed, no Brainstorm width stored. `hold` starts a nested shell in the
    // terminal, so a line sent to the agent is typed and read back (bsTyped)
    async function arrange(h, { second, hold }) {
        const ctx = {
            dir: mkdtempSync(join(tmpdir(), "verify-bsrail-")),
            cwd: mkdtempSync(join(tmpdir(), "verify-bsrail-project-")),
            prev: {},
            idleSince: Date.now() - 60_000,
        };
        let at = "reading the keys";
        try {
            await bsClosePeek(h);
            for (const k of LS_KEYS) ctx.prev[k] = await h.ev(`localStorage.getItem(${JSON.stringify(k)})`);
            at = "making the project";
            const git = (...args) => execFileSync("git", ["-C", ctx.cwd, "-c", "user.email=v@v", "-c", "user.name=v", ...args], { stdio: "pipe" });
            git("init", "-q", "--initial-branch=main");
            writeFileSync(join(ctx.cwd, "README.md"), "# sync client\n");
            git("add", ".");
            git("commit", "-qm", "seed");
            ctx.bsFile = join(ctx.cwd, ".superpowers", "brainstorm", TOPIC, "brainstorm.json");
            ctx.bsFileB = join(ctx.cwd, ".superpowers", "brainstorm", TOPIC_B, "brainstorm.json");
            // the canvas the first agent's file names: one board, which the part of each question lists
            const canvas = join(ctx.cwd, ".superpowers", "design", TOPIC, "project");
            mkdirSync(canvas, { recursive: true });
            writeFileSync(join(canvas, BOARD), `<!doctype html><title>${BOARD}</title><p>${BOARD}</p>`);
            writeFileSync(join(canvas, "canvas.json"), JSON.stringify({ boards: { [BOARD]: { w: 1440 } }, order: [BOARD] }));
            await h.rpc("createproject", { name: PROJECT, path: ctx.cwd });
            ctx.project = PROJECT;
            await waitForProjectInConfig(h, PROJECT);

            at = "writing the transcripts";
            ctx.transcript = writeTranscript(ctx, "a");
            if (second) ctx.transcriptB = writeTranscript(ctx, "b");

            at = "resetting the keys";
            // the rail closed and no tab picked, File's width at a value of its own, no Brainstorm width: a fresh store
            await h.ev(`(() => {
                localStorage.setItem(${JSON.stringify(GRID_KEY)}, ${JSON.stringify(JSON.stringify(GRID_EMPTY))});
                localStorage.setItem(${JSON.stringify(RAIL_VISIBLE_KEY)}, "false");
                localStorage.setItem(${JSON.stringify(FILE_WIDTH_KEY)}, ${JSON.stringify(String(FILE_WIDTH))});
                for (const k of [${JSON.stringify(RAIL_TAB_KEY)}, ${JSON.stringify(BRAINSTORM_WIDTH_KEY)}, ${JSON.stringify(SECTIONS_KEY)}, ${JSON.stringify(CHATMODE_KEY)}, ${JSON.stringify(SENT_KEY)}, ${JSON.stringify(SEEN_KEY)}, ${JSON.stringify(SLOT_RAIL_WIDTH_KEY)}]) localStorage.removeItem(k);
                return true;
            })()`);
            // the Brainstorm pane's first-open hint card is not what these scenarios read
            await bsSeeHints(h);
            if (!(await reload(h))) throw new Error("the page did not come back after the reload");
            await h.goto("agent");

            at = "making the tabs";
            // a shell controller, as the brainstorm scenarios give their agent, so a line sent to it is typed there
            const blockMeta = { view: "term", controller: "shell", "cmd:cwd": "~" };
            ctx.tab = await makeTab(h, ctx, { label: NAME_A, blockMeta });
            if (second) ctx.tabB = await makeTab(h, ctx, { label: NAME_B, blockMeta });
            // the names the kit's helpers read off a scenario's context
            ctx.tabId = ctx.tab.tabId;
            ctx.blockId = ctx.tab.blockId;
            at = "setting the roster";
            await AC.setRoster(h, rosterRows(ctx));

            if (hold) {
                // a shell at its prompt with nothing under it reads as an agent that exited, and a line sent to it is refused: a
                // nested shell stands in for the agent. It is typed with the agent's terminal on screen, and the agent goes back to Chat
                at = "holding the terminal";
                await AC.focusAgent(h, ctx.tab.tabId);
                await h.ev(`window.__arcChatMode.set(${JSON.stringify(ctx.tab.tabId)}, "terminal")`);
                if (!(await polishWaitFor(h, `!!document.querySelector('[data-agent-terminal="${ctx.tab.tabId}"]')`, WAIT_MS))) {
                    throw new Error("the agent's terminal never showed");
                }
                const held = await bsHoldAgent(h, ctx);
                if (!held.ok) throw new Error(`the terminal's stand-in agent did not start: ${held.why} (last row "${held.lastRow}")`);
            }
            at = "putting the agents in Chat";
            for (const t of [ctx.tab, ctx.tabB]) {
                if (t != null) await h.ev(`window.__arcChatMode.set(${JSON.stringify(t.tabId)}, "chat")`);
            }
        } catch (e) {
            ctx.arrangeError = `${at}: ${String(e?.message ?? e)}`;
        }
        return ctx;
    }

    async function teardown(h, ctx, name) {
        const step = async (what, fn) => {
            try {
                await fn();
            } catch (e) {
                console.error(`${name} teardown: ${what} failed: ${e?.message ?? e}`);
            }
        };
        await step("remove the send recorder", () => h.ev(BS_TYPED_REMOVE));
        for (const t of [ctx.tab, ctx.tabB]) {
            if (t == null) continue;
            await step("clear the exit", () =>
                h.rpc("eventpublish", {
                    event: "controllerstatus",
                    scopes: [`block:${t.blockId}`],
                    data: { blockid: t.blockId, shellprocstatus: "running", shellprocexitcode: 0 },
                })
            );
            await step("detach the brainstorm", () =>
                AC.agentPage(h, `const S = await mod("app/view/agents/brainstormstore.ts"); S.detachBrainstorm(${JSON.stringify(t.tabId)}); return true;`)
            );
        }
        await step("restore the roster", () => AC.restoreRoster(h));
        await step("close the fixture tabs", () => closeTabs(h, ctx));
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
        await step("reload onto the live roster", () => reload(h));
        // wavesrv's transcript watch and the canvas server can hold a fixture for a moment after their agent is gone
        for (const dir of [ctx.dir, ctx.cwd]) {
            await step(`remove ${dir}`, () => rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 }));
        }
        await step("go home", () => h.goto("cockpit"));
    }

    // the steps' recorder: a step that throws is a failed step, not the end of the run
    function recorder(h, label) {
        const steps = [];
        const rec = (step, ok, detail) => steps.push({ step, ok: !!ok, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
        const skip = (step, why) => steps.push(skipStep(step, why));
        const run = async (name, fn) => {
            try {
                await fn(name);
            } catch (e) {
                rec(name, false, `the step threw: ${String(e?.message ?? e)}`);
            }
        };
        const shot = async (name) => {
            try {
                await h.shot(`cdp-shots/${label}-${name}.png`);
            } catch (e) {
                console.error(`${label}: the shot ${name} failed: ${e?.message ?? e}`);
            }
        };
        return { steps, rec, skip, run, shot };
    }

    // =======================================================================================================================
    // brainstorm-rail-tab
    // =======================================================================================================================

    const tabScenario = {
        name: "brainstorm-rail-tab",
        surface: "agent",
        arrange: (h) => arrange(h, { second: false, hold: true }),

        async assert(h, ctx) {
            const { steps, rec, skip, run, shot } = recorder(h, "brainstorm-rail-tab");
            if (ctx.arrangeError != null) {
                rec("0. the fixture agent, its project, its transcript and its terminal", false, ctx.arrangeError);
                return steps;
            }
            const A = ctx.tab.tabId;
            const write = (body) => writeBrainstorm(h, ctx, body);
            const read = () => bsRead(h, ctx);
            // the tab's own question, read from [data-brainstorm-talk]
            const talkWait = (want, ms = WAIT_MS) => bsUntil(h, ctx, (s) => s.talk && want(s), ms);
            const asks = (q, options) => (s) => s.question.includes(q.text) && s.options.length === options;

            await h.cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
            await AC.focusAgent(h, A);
            await polishWaitFor(h, `!!${layerOf(A)}`, WAIT_MS);
            const keys = await bsKeysArrive(h);
            const noKeys = "could not verify: CDP keys do not reach the page";

            // 1. question 1 arrives: the rail opens on Brainstorm at min(600, max), the question is in the tab (board A)
            await run("1. the first question opens the rail on Brainstorm, min(600, the grip's max) wide, with Chat in the center and no design pane: the switch on Question, the question with its pros, cons and the judge's pick under it", async (name) => {
                await write(Q1_FILE);
                const opened = await waitRail(h, "brainstorm", WAIT_MS);
                const s = await talkWait(asks(Q1, 3));
                const width = await settled(h, WIDTH);
                const max = await h.ev(GRIP_MAX);
                const c = await center(h, A);
                const view = await shownView(h);
                const labels = await h.ev(`[...(${TAB}?.querySelectorAll("[data-rail-talk-tab]") ?? [])].map((t) => t.innerText.replace(/\\s+/g, " ").trim())`);
                await shot("1-board-a");
                const want = Math.min(600, max);
                rec(
                    name,
                    opened &&
                        s.ok &&
                        Math.abs(width - want) <= 2 &&
                        !c.pane &&
                        c.chat &&
                        s.talk &&
                        s.options.length === 3 &&
                        s.options[0].pick &&
                        /Judge.s pick/.test(s.options[0].text) &&
                        !s.options[1].pick &&
                        !s.options[2].pick &&
                        // pros and cons are drawn, or sit behind their toggle (a question with a board for its part folds them)
                        (s.prosCons > 0 || /pros and cons/i.test(s.prosToggle)) &&
                        view === "question" &&
                        labels?.[0] === "Question" &&
                        /^Decided · \d+$/.test(labels?.[1] ?? "") &&
                        /^Boards · \d+$/.test(labels?.[2] ?? ""),
                    { ...briefOf(s), opened, width, max, want, center: c, view, labels, prosCons: s.prosCons, prosToggle: s.prosToggle, options: s.options.map((o) => o.text.slice(0, 60)) }
                );
            });

            // 2. the grip widens Brainstorm alone
            await run("2. dragging the grip 80px left widens Brainstorm to min(before + 80, max); on Changes the width is File's stored width, unchanged; back on Brainstorm it is the dragged width", async (name) => {
                await bsShowTalk(h, ctx);
                const before = await settled(h, WIDTH);
                const max = await h.ev(GRIP_MAX);
                const dragged = await dragGrip(h, 80);
                const after = await settled(h, WIDTH);
                const want = Math.min(before + 80, max);
                const storedBrainstorm = Number(await h.ev(`localStorage.getItem(${JSON.stringify(BRAINSTORM_WIDTH_KEY)})`));
                await clickRailTab(h, "changes");
                const onChanges = await waitRail(h, "changes");
                const changes = await settled(h, WIDTH);
                const maxChanges = await h.ev(GRIP_MAX);
                const storedFile = await h.ev(`localStorage.getItem(${JSON.stringify(FILE_WIDTH_KEY)})`);
                // what the rail draws on Changes: its grip's value and the tab whose body is in it
                const onChangesDom = await h.ev(`(() => ({
                    grip: ${GRIP}?.getAttribute("aria-valuenow") ?? null,
                    brainstormDrawn: !!${TAB},
                    keys: Object.keys(localStorage).filter((k) => k.startsWith("agent.rail")),
                }))()`);
                await clickRailTab(h, "brainstorm");
                const onBrainstorm = await waitRail(h, "brainstorm");
                const back = await settled(h, WIDTH);
                rec(
                    name,
                    dragged &&
                        Math.abs(after - want) <= 2 &&
                        Math.abs(storedBrainstorm - after) <= 3 &&
                        onChanges &&
                        Math.abs(changes - Math.min(FILE_WIDTH, maxChanges)) <= 2 &&
                        storedFile === String(FILE_WIDTH) &&
                        onBrainstorm &&
                        Math.abs(back - after) <= 2,
                    { dragged, before, after, want, max, storedBrainstorm, changes, maxChanges, storedFile, back, onChangesDom }
                );
            });

            // 3. the letters work only while the focus is in the tab
            await run("3. a typed in Chat's box lands in the box and focuses no answer; with the focus in the tab b focuses answer 1 and Enter sends its label as the answer", async (name) => {
                if (!keys) return skip(name, noKeys);
                await h.ev(BS_TYPED_INSTALL);
                await bsShowTalk(h, ctx);
                const empty = await clearBox(h, A);
                const inBox = await focusBox(h, A);
                await press(h, "a");
                const typed = await h.ev(`(() => {
                    const el = ${inputOf(A)};
                    return { box: (el?.textContent ?? "").trim(), option: document.activeElement?.getAttribute?.("data-brainstorm-option") ?? null, inBox: !!el && el.contains(document.activeElement) };
                })()`);
                // the box must read empty again: step 7 presses b with the box as it is left here
                const emptied = await clearBox(h, A);
                const inTab = await focusTab(h);
                await press(h, "b");
                const option = await h.ev(`document.activeElement?.getAttribute?.("data-brainstorm-option") ?? null`);
                const line = Q1.options[1].label;
                const mark = await bsMark(h, ctx, line);
                await press(h, "Enter");
                const sent = await bsTyped(h, ctx, mark, line);
                rec(name, empty && inBox && typed.box === "a" && typed.option == null && typed.inBox && emptied && inTab && option === "1" && sent.ok, { empty, inBox, typed, emptied, inTab, option, line, ...sent.detail });
            });

            // 3k. the switch's keys: 2 and 3 pick Decided and Boards, where a focuses no answer; 1 goes back to Question
            await run("3k. with the focus in the tab, 2 shows Decided and a then focuses no answer, 3 shows Boards, 1 shows Question again", async (name) => {
                if (!keys) return skip(name, noKeys);
                await bsShowTalk(h, ctx);
                const inTab = await focusTab(h);
                await press(h, "2");
                const decided = await shownView(h);
                await press(h, "a");
                const option = await h.ev(`document.activeElement?.getAttribute?.("data-brainstorm-option") ?? null`);
                await press(h, "3");
                const boards = await shownView(h);
                await press(h, "1");
                const question = await shownView(h);
                const box = await boxText(h, A);
                rec(
                    name,
                    inTab && decided === "decided" && option == null && boards === "boards" && question === "question" && box === "",
                    { inTab, decided, option, boards, question, box }
                );
            });

            // 4. the part link opens the design in the center, the rail keeps the question
            await run("4. question 1 again: its part link opens the design in the center with that row open; the rail keeps the question, the design's own Boards and Decided column is in the center with no rail slot, and the back chip reads Close the design", async (name) => {
                // the agent took the answer and wrote the file again
                await agentTook(h, ctx);
                await write(Q1_FILE);
                const again = await talkWait(asks(Q1, 3));
                const clicked = await bsClick(h, TALK, TITLES.policy);
                const open = await polishWaitFor(h, `!!${DESIGN}`, 4000);
                const rowOpen = await polishWaitFor(h, `${bsPartSel("policy")}?.querySelector("[data-brainstorm-row-toggle]")?.getAttribute("aria-expanded") === "true"`, 3000);
                await polishNap(300);
                const s = await read();
                const c = await center(h, A);
                const tabKey = await bsRailTab(h);
                await shot("4-design-over-chat");
                rec(
                    name,
                    again.ok &&
                        clicked === "clicked" &&
                        open &&
                        rowOpen &&
                        s.view === "design" &&
                        s.talk &&
                        s.question.includes(Q1.text) &&
                        tabKey === "brainstorm" &&
                        c.col &&
                        c.colInCenter &&
                        !c.slot &&
                        s.back === "Close the design",
                    { again: again.ok, clicked, open, rowOpen, view: s.view, talk: s.talk, tabKey, center: c, back: s.back }
                );
            });

            // 5. a board from the tab's Boards view opens large over the design
            await run("5. with the design still open, a board card in the tab's Boards view opens [data-brainstorm-board-dialog] over the center, not a Chat dialog; Esc closes the dialog and leaves the design", async (name) => {
                if (!keys) return skip(name, noKeys);
                const opened = (await setView(h, "boards")) === "boards" ? "true" : "false";
                const chipUp = await polishWaitFor(h, `!!${CHIP}`, 3000);
                const clicked = chipUp ? await bsMouseClick(h, CHIP) : false;
                const dialog = await polishWaitFor(h, `!!${BOARD_DIALOG}`, 5000);
                // the dialog's box against the design's: it covers most of the center, and it is not in the rail
                const where = await h.ev(`(() => {
                    const d = ${BOARD_DIALOG};
                    const p = ${PANE};
                    if (!d || !p) return null;
                    const r = d.getBoundingClientRect();
                    const pr = p.getBoundingClientRect();
                    const w = Math.min(r.right, pr.right) - Math.max(r.left, pr.left);
                    const hh = Math.min(r.bottom, pr.bottom) - Math.max(r.top, pr.top);
                    return { inRail: !!${ASIDE}?.contains(d), overlap: w > 0 && hh > 0 ? Math.round((w * hh) / (pr.width * pr.height) * 100) : 0 };
                })()`);
                await shot("5-board-over-design");
                await press(h, "Escape");
                const closed = await polishWaitFor(h, `!${BOARD_DIALOG}`, 3000);
                const c = await center(h, A);
                // back to the question for the steps after, which read it
                const backToQuestion = (await setView(h, "question")) === "question";
                rec(
                    name,
                    opened === "true" && chipUp && clicked !== false && dialog && where != null && !where.inRail && where.overlap >= 30 && closed && c.view === "design" && !c.chatDialog && backToQuestion,
                    { opened, chipUp, clicked, dialog, where, closed, center: c, backToQuestion }
                );
            });

            // 6. Esc leaves the design
            await run("6. Esc returns to Chat: no design pane, and the question is still in the tab", async (name) => {
                if (!keys) return skip(name, noKeys);
                await press(h, "Escape");
                const gone = await polishWaitFor(h, `!${PANE}`, 4000);
                const c = await center(h, A);
                const s = await read();
                rec(name, gone && c.chat && !c.pane && s.talk && s.question.includes(Q1.text), { gone, center: c, talk: s.talk });
            });

            // 7. b opens the closed rail on Brainstorm with the focus in the tab
            await run("7. with the tab left on Decided and the rail closed, the focus on no field, b opens the rail on Brainstorm on its Question view with the focus inside the tab, and types nothing into Chat's box", async (name) => {
                if (!keys) return skip(name, noKeys);
                // the door asks for the question: a tab left on Decided comes back on Question
                const leftOn = await setView(h, "decided");
                const closed = await bsCloseRail(h);
                // the box is empty before b is pressed: step 3's "a" must not be left in it
                const empty = await clearBox(h, A);
                // off every field and off the Agent surface: on the surface a bare letter is Chat's, not a shortcut
                const parked = await h.ev(`(() => { const b = ${NAV_BUTTON}; b?.focus(); return !!b && document.activeElement === b; })()`);
                await press(h, "b");
                const shown = await waitRail(h, "brainstorm", 4000);
                const focused = await polishWaitFor(h, `!!${TAB} && ${TAB}.contains(document.activeElement)`, 3000);
                const box = await boxText(h, A);
                const view = await shownView(h);
                rec(
                    name,
                    leftOn === "decided" && closed && empty && parked && shown && focused && box === "" && view === "question",
                    { leftOn, closed, empty, parked, shown, focused, box, view }
                );
            });

            // 8. a later question does not reopen a closed rail
            await run("8. with the rail closed, question 2 arrives and the rail stays closed", async (name) => {
                const closed = await bsCloseRail(h);
                await write(Q2_FILE);
                const arrived = await waitStore(h, A, (s) => s.n === 2);
                await polishNap(1500);
                const tabKey = await bsRailTab(h);
                const talk = await h.ev(`!!${TALK}`);
                rec(name, closed && arrived.ok && tabKey == null && !talk, { closed, arrived, tabKey, talk });
            });

            // 9. the judge's wait and the working note in the tab
            await run("9. opened again, the tab shows the judge's wait with its approaches, and the working note when the agent writes with no question open", async (name) => {
                await bsShowTalk(h, ctx);
                await setJudgeReading(h, ctx);
                await write(JUDGE_FILE);
                const wait = await talkWait((s) => s.judging && s.judgeStatus.includes("weighing"));
                const rows = await h.ev(`${TALK}?.querySelectorAll("[data-brainstorm-judging] [data-brainstorm-approach]").length ?? 0`);
                await shot("9-judge-wait");
                const sNow = await read();
                await write(WORKING_FILE);
                const working = await talkWait((s) => s.working.includes(WRITING_UP) && !s.judging);
                const c = await center(h, A);
                await shot("9-working");
                rec(
                    name,
                    wait.ok && wait.talk && rows === APPROACHES.length && !sNow.working.includes(WRITING_UP) && working.ok && working.talk && !c.pane,
                    { judge: { ok: wait.ok, status: wait.judgeStatus, rows }, working: { ok: working.ok, text: working.working, judging: working.judging }, center: c }
                );
            });

            // 10. the switch keeps its view across a tab switch
            await run("10. picking Boards on the switch, then Overview and back: the tab comes back on Boards; Question again for the steps after", async (name) => {
                const boards = await setView(h, "boards");
                await clickRailTab(h, "overview");
                const away = await waitRail(h, "overview");
                const gone = await polishWaitFor(h, `!${TAB}`, 3000);
                await clickRailTab(h, "brainstorm");
                const back = await waitRail(h, "brainstorm");
                await polishWaitFor(h, `!!${VIEW_TAB("boards")}`, 3000);
                const boards2 = await shownView(h);
                const question = await setView(h, "question");
                rec(name, boards === "boards" && away && gone && back && boards2 === "boards" && question === "question", { boards, away, gone, back, boards2, question });
            });

            // 11. ] opens a board over the cell, Esc gives the focus to Chat, the design link opens the design and Esc closes it
            await run("11. in the tab ] opens a board in [data-chat-board-dialog] over the cell and Esc closes it; Esc in the tab moves the focus to Chat's box; the design link opens the design over Chat, and Esc in the tab closes it back to Chat with the focus in Chat's box", async (name) => {
                if (!keys) return skip(name, noKeys);
                await write(Q2_FILE);
                await bsShowTalk(h, ctx);
                const q2 = await talkWait(asks(Q2, 2));
                // the board: the dialog is the cell's, drawn over Chat and not over the rail
                await focusTab(h);
                await press(h, "]");
                const dialog = await polishWaitFor(h, `!!${CHAT_DIALOG}`, 5000);
                const where = await h.ev(`(() => { const d = ${CHAT_DIALOG}; return d ? { inRail: !!${ASIDE}?.contains(d), overDesign: !!${PANE} } : null; })()`);
                await shot("11-board-over-chat");
                await press(h, "Escape");
                const dialogGone = await polishWaitFor(h, `!${CHAT_DIALOG}`, 3000);
                // Esc in the tab: the focus goes to Chat's box
                await focusTab(h);
                await press(h, "Escape");
                const boxFocused = await polishWaitFor(h, `(() => { const el = ${inputOf(A)}; return !!el && el.contains(document.activeElement); })()`, 3000);
                // the design link: the design opens in the center over Chat
                const designOpened = await bsOpenDesignFromTab(h);
                const c1 = await center(h, A);
                // Esc in the tab closes the design: Chat is back and the focus is in its box
                await focusTab(h);
                await press(h, "Escape");
                const designGone = await polishWaitFor(h, `!${PANE}`, 4000);
                const boxAgain = await polishWaitFor(h, `(() => { const el = ${inputOf(A)}; return !!el && el.contains(document.activeElement); })()`, 3000);
                const c2 = await center(h, A);
                rec(
                    name,
                    q2.ok &&
                        dialog &&
                        where != null &&
                        !where.inRail &&
                        !where.overDesign &&
                        dialogGone &&
                        boxFocused &&
                        designOpened &&
                        c1.view === "design" &&
                        designGone &&
                        boxAgain &&
                        c2.chat &&
                        !c2.pane,
                    { q2: q2.ok, dialog, where, dialogGone, boxFocused, designOpened, designView: c1.view, designGone, boxAgain, center: c2 }
                );
            });

            // 12. the other door, the tree's chip; the header lists no Brainstorm while the agent asks (switchListsBrainstorm)
            await run("12. with a question open and the center on Chat, the header's switch lists Chat and Terminal and no Brainstorm, and the tree's brainstorm chip leaves the center on Chat and focuses the Brainstorm tab", async (name) => {
                // a door that has to show the tab: the rail is put on Overview first, so the tab is not already there
                const toOverview = async () => {
                    await clickRailTab(h, "overview");
                    return (await waitRail(h, "overview")) && (await polishWaitFor(h, `!${TAB}`, 3000));
                };
                const landed = async () => {
                    const shown = await waitRail(h, "brainstorm", 4000);
                    const focused = await polishWaitFor(h, `!!${TAB} && ${TAB}.contains(document.activeElement)`, 3000);
                    const c = await center(h, A);
                    const st = await storeOf(h, A);
                    return { shown, focused, pane: c.pane, chat: c.chat, mode: c.mode, store: st.mode };
                };
                const doorOk = (d) => d.shown && d.focused && !d.pane && d.chat && d.mode === "chat" && d.store === "terminal";

                const views = await h.ev(`[...(${BS_VIEWS}?.querySelectorAll("button") ?? [])].map((b) => (b.textContent || b.title).trim())`);
                const noOption = views.length === 2 && !views.some((v) => v.startsWith("Brainstorm"));
                const o2 = await toOverview();
                const chip = await bsMouseClick(h, BS_CHIP(A));
                const viaTree = await landed();
                rec(name, noOption && o2 && chip !== false && doorOk(viaTree), { views, toOverview: o2, chip, viaTree });
            });

            // 12b. Alt+C from Chat never reaches the brainstorm: the rail holds it during the talk phase
            await run("12b. Alt+C from Chat goes to Terminal and back to Chat, never to Brainstorm", async (name) => {
                if (!keys) return skip(name, noKeys);
                const altC = async () => {
                    await h.cdp("Input.dispatchKeyEvent", { type: "keyDown", ...KEYS.altC });
                    await h.cdp("Input.dispatchKeyEvent", { type: "keyUp", ...KEYS.altC });
                };
                await focusBox(h, A);
                await altC();
                const term = await polishWaitFor(h, `window.__arcChatMode.get(${JSON.stringify(A)}) === "terminal"`, 3000);
                const paneAtTerminal = await h.ev(`!!${PANE}`);
                await altC();
                const chat = await polishWaitFor(h, `window.__arcChatMode.get(${JSON.stringify(A)}) === "chat"`, 3000);
                await polishNap(300);
                const paneAtChat = await h.ev(`!!${PANE}`);
                const st = await storeOf(h, A);
                rec(name, term && !paneAtTerminal && chat && !paneAtChat && st.mode === "terminal", { term, paneAtTerminal, chat, paneAtChat, store: st.mode });
            });

            return steps;
        },

        teardown: (h, ctx) => teardown(h, ctx, "brainstorm-rail-tab"),
    };

    // =======================================================================================================================
    // brainstorm-rail-chat
    // =======================================================================================================================

    const chatScenario = {
        name: "brainstorm-rail-chat",
        surface: "agent",
        arrange: (h) => arrange(h, { second: true, hold: false }),

        async assert(h, ctx) {
            const { steps, rec, run, shot } = recorder(h, "brainstorm-rail-chat");
            if (ctx.arrangeError != null) {
                rec("0. the fixture agents, their project and their transcripts", false, ctx.arrangeError);
                return steps;
            }
            const A = ctx.tab.tabId;
            const B = ctx.tabB.tabId;
            const write = (body, which = "a") => writeBrainstorm(h, ctx, body, which);
            // what Chat draws at the end of the conversation: the pointer line, and the two cards the line stands in for
            const chatNow = () =>
                h.ev(`(() => {
                    const flat = ${FLAT};
                    const line = ${lineOf(A)};
                    const q = ${cardOf(A, "question")};
                    const c = ${cardOf(A, "confirm")};
                    return {
                        line: !!line,
                        lineText: flat(line),
                        question: !!q,
                        questionState: q?.getAttribute("data-chat-bscard-state") ?? null,
                        confirm: !!c,
                        confirmState: c?.getAttribute("data-chat-bscard-state") ?? null,
                    };
                })()`);
            const waitChat = async (want, ms = WAIT_MS) => {
                let c = null;
                for (const start = Date.now(); Date.now() - start < ms; await polishNap(200)) {
                    c = await chatNow();
                    if (want(c)) return { ...c, ok: true };
                }
                return { ...(c ?? {}), ok: false };
            };

            await h.cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
            await AC.focusAgent(h, A);
            await polishWaitFor(h, `!!${layerOf(A)}`, WAIT_MS);

            // 1. the rail on Brainstorm: Chat draws the pointer line and no question card
            await run("1. with the rail on Brainstorm and question 1 open, Chat ends with the pointer line naming question 1 and draws no question card", async (name) => {
                await write(Q1_FILE);
                const shown = await bsShowTalk(h, ctx);
                const onTab = await waitRail(h, "brainstorm");
                const chat = await waitChat((c) => c.line && !c.question);
                await shot("1-pointer-line");
                rec(name, shown && onTab && chat.ok && new RegExp(`Question ${Q1.n}\\b`).test(chat.lineText) && /Brainstorm/.test(chat.lineText), { shown, onTab, chat });
            });

            // 2. another tab, or no rail, brings the card back
            await run("2. picking Files shows the question card and the line goes; closing the rail leaves the card", async (name) => {
                // Files when the agent has it, else Overview: either is not Brainstorm
                await clickRailTab(h, "tree");
                let other = "tree";
                if (!(await waitRail(h, "tree", 1500))) {
                    other = "overview";
                    await clickRailTab(h, "overview");
                    await waitRail(h, "overview");
                }
                const card = await waitChat((c) => c.question && !c.line);
                const closed = await bsCloseRail(h);
                await polishNap(600);
                const after = await chatNow();
                rec(name, card.ok && card.questionState === "waiting" && closed && after.question && !after.line, { other, card, closed, after });
            });

            // 3. the line focuses the tab
            await run("3. with the rail on Brainstorm again, clicking the line focuses the tab", async (name) => {
                const shown = await bsShowTalk(h, ctx);
                const line = await waitChat((c) => c.line && !c.question);
                await focusBox(h, A);
                const clicked = await bsMouseClick(h, lineOf(A));
                const focused = await polishWaitFor(h, `!!${TAB} && ${TAB}.contains(document.activeElement)`, 3000);
                rec(name, shown && line.ok && clicked !== false && focused, { shown, line: line.ok, clicked, focused });
            });

            // 4. the design done: the tab's Review the design, and Chat's Confirm card beside it (no line), on Overview too
            await run("4. a done design with guesses to confirm: the tab shows Review the design and Chat shows the Confirm card, not a line, and the header's switch still lists no Brainstorm, since the tab names it; on Overview Confirm shows; back on Brainstorm, Review the design puts the review in the center with the rail slot in the rail's place, its rail at a third of the pane rather than the details rail's 300px, and Brainstorm listed and pressed in the switch", async (name) => {
                // the header's switch as labels and pressed states, a crowded header's iconic segment named by its title
                const views = () =>
                    h.ev(`[...(${BS_VIEWS}?.querySelectorAll("button") ?? [])].map((b) => ({ label: (b.textContent || b.title).trim().replace(/ \\(.*$/, ""), pressed: b.getAttribute("aria-pressed") }))`);
                const bsPressed = (vs) => vs.find((v) => v.label === "Brainstorm")?.pressed ?? null;
                await write(DONE_FILE);
                await bsShowTalk(h, ctx);
                const review = await polishWaitFor(h, `!!${REVIEW_BTN}`, WAIT_MS);
                const onBrainstorm = await waitChat((c) => c.confirm && !c.line);
                const unlisted = await h.ev(`!!${BS_VIEWS} && !${BS_SWITCH}`);
                const viewsDone = await views();
                await clickRailTab(h, "overview");
                const overview = await waitRail(h, "overview");
                const confirm = await waitChat((c) => c.confirm && !c.line);
                await bsShowTalk(h, ctx);
                await polishWaitFor(h, `!!${REVIEW_BTN}`, 4000);
                const clicked = await bsMouseClick(h, REVIEW_BTN);
                const inCenter = await polishWaitFor(h, `!!${PANE}?.querySelector("[data-brainstorm-review]")`, 5000);
                const slot = await polishWaitFor(h, `!!document.querySelector("[data-brainstorm-rail-slot]")`, 3000);
                const tabGone = await h.ev(`!${TAB}`);
                // the rail in the slot and its pane: the row it was portaled from, plus the rail
                const widths = await h.ev(`(() => {
                    const rail = document.querySelector("[data-brainstorm-rail-slot] [data-brainstorm-board-rail]");
                    const row = ${PANE}?.querySelector("[data-brainstorm-rail-row]");
                    return { rail: rail?.offsetWidth ?? null, pane: rail != null && row != null ? row.clientWidth + rail.offsetWidth : null };
                })()`);
                const wide = widths.rail != null && widths.pane != null && Math.abs(widths.rail - slotRailDefault(widths.pane)) <= 2;
                const viewsReview = await views();
                await shot("4-review-in-center");
                rec(
                    name,
                    review && onBrainstorm.ok && unlisted && bsPressed(viewsDone) == null && overview && confirm.ok && clicked !== false && inCenter && slot && tabGone && wide && bsPressed(viewsReview) === "true",
                    { review, onBrainstorm, unlisted, viewsDone, overview, confirm, clicked, inCenter, slot, tabGone, widths, want: widths.pane != null ? Math.round(slotRailDefault(widths.pane)) : null, viewsReview }
                );
            });

            // 4b. a press in the review being written up keeps the review: no flip back to the talk layout, where the rail's
            // folds and the design's own column both drew Decided so far and Boards
            await run("4b. with the review in the center, the agent writing up a press in it (the file's working set) leaves the review as it was: the slot in the rail's place, no Close the design chip, no rail tab, the working note in the review", async (name) => {
                await write({ ...DONE_FILE, working: "Taking in your change." });
                const note = await polishWaitFor(h, `!!${PANE}?.querySelector("[data-brainstorm-working-note]")`, WAIT_MS);
                // held a moment: the flip came on the file's next read, so a layout that holds past it held
                await polishNap(1500);
                const held = await h.ev(`(() => ({
                    review: !!${DESIGN},
                    slot: !!document.querySelector("[data-brainstorm-rail-slot]"),
                    back: !!${PANE}?.querySelector("[data-brainstorm-back]"),
                    tab: !!${TAB},
                    talk: !!${TALK},
                }))()`);
                await shot("4b-review-held-while-writing");
                await write(DONE_FILE);
                const settled = await polishWaitFor(h, `!${PANE}?.querySelector("[data-brainstorm-working-note]")`, WAIT_MS);
                rec(name, note && held.review && held.slot && !held.back && !held.tab && !held.talk && settled, { note, held, settled });
            });

            // 4c. the tab's review lists what the review waits on, and a row opens the review at it
            await run("4c. back in Chat with the rail on Brainstorm, the review lists the two guesses newest first under Review the design; clicking Retry limits puts the review in the center with that row open and in view", async (name) => {
                await bsClick(h, BS_SWITCH, "Chat");
                const left = await polishWaitFor(h, `!${PANE}`, 4000);
                await bsShowTalk(h, ctx);
                const listed = await polishWaitFor(h, `${TAB}?.querySelectorAll("[data-rail-brainstorm-waiting-row]").length === 2`, WAIT_MS);
                const ids = await h.ev(`[...(${TAB}?.querySelectorAll("[data-rail-brainstorm-waiting-row]") ?? [])].map((b) => b.getAttribute("data-rail-brainstorm-waiting-row"))`);
                await shot("4c-waiting-rows");
                const clicked = await bsMouseClick(h, `${TAB}?.querySelector('[data-rail-brainstorm-waiting-row="limits"]')`);
                const ROW = `${PANE}?.querySelector('[data-brainstorm-part="limits"]')`;
                const open = await polishWaitFor(h, `${ROW}?.querySelector("[data-brainstorm-row-toggle]")?.getAttribute("aria-expanded") === "true"`, 5000);
                await polishNap(600);
                const inView = await h.ev(`(() => { const r = ${ROW}?.getBoundingClientRect(); return r != null && r.top >= 0 && r.top < window.innerHeight; })()`);
                await shot("4c-review-at-row");
                rec(name, left && listed && JSON.stringify(ids) === JSON.stringify(["logging", "limits"]) && clicked !== false && open && inView, { left, listed, ids, clicked, open, inView });
            });

            // 5. a second agent's first question
            await run("5. a second, unfocused agent's first question leaves the closed rail closed; focusing that agent opens the rail on its Brainstorm tab", async (name) => {
                // the first agent back in Chat, the rail closed: the state the second agent's question must leave alone
                await bsClick(h, BS_SWITCH, "Chat");
                const left = await polishWaitFor(h, `!${PANE}`, 4000);
                const closed = await bsCloseRail(h);
                await write(B_FILE, "b");
                const arrived = await waitStore(h, B, (s) => s.n === 1);
                await polishNap(1500);
                const stayed = await bsRailTab(h);
                const focusBefore = await AC.agentPage(h, `return globalStore.get(agentsModel().focusIdAtom) ?? null;`);
                await AC.focusAgent(h, B);
                const opened = await waitRail(h, "brainstorm", WAIT_MS);
                const s = await bsUntil(h, ctx, (x) => x.talk && x.question.includes(QB.text), WAIT_MS);
                rec(name, left && closed && arrived.ok && stayed == null && focusBefore === A && opened && s.ok, { left, closed, arrived, stayed, focusBefore, opened, question: s.question?.slice(0, 80) });
            });

            return steps;
        },

        teardown: (h, ctx) => teardown(h, ctx, "brainstorm-rail-chat"),
    };

    return [tabScenario, chatScenario];
}

// the part of a talk read a step's detail keeps
const briefOf = (s) => ({ ok: s.ok, ms: s.ms, view: s.view, talk: s.talk, error: s.error, question: (s.question ?? "").slice(0, 120) });
