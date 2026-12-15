// The Ask tab of the Agent panel (docs/superpowers/specs/2026-12-08-ask-in-side-chat-design.md and
// 2026-12-15-btw-side-chat-design.md, canvas rail-ask-side-chat), one scenario:
//
//   rail-ask-side-chat: a fixture Claude agent on Chat whose rail shows the Ask tab, the side chats on the right rail. The
//   steps cover the pane: a question about a passage starting its chat and its chip, sent with its quote, the answer
//   arriving in pieces with "Answering · N s" and the green dot on the tab while the person is on another rail tab (step
//   2), a follow-up landing in the open chat and held by the limiter showing "Waiting for a slot" with no clock (3), an
//   answered message with exactly one button that puts the answer into the agent's chat box (4), a failed turn drawing
//   the red line with no Retry and the box ready (5), and the tab and its chip coming back after a page reload with the
//   chats wavesrv answers the rail's read with (6). Step 1 is the way in, which comes first: a passage selected in Chat
//   gives the floating bar three buttons (↩ q, Copy c, Ask a) and the right-click menu an Ask privately item under Copy,
//   and the Ask button and the `a` key (with the rail folded away) open the Ask tab with the passage above the box and
//   the caret in it, writing no chat, and Esc is the way back out: with words in the box it is the box's own, with the box
//   empty it takes the passage back (and with no chat the tab with it). Step 4 also checks the pane's drawing against the
//   canvas (an icon on the insert button, a turn's quote in the full column) and step 5 the alert icon of the failed line.
//   Step 7: a second passage, asked from the right-click menu, puts the pane in new-chat mode (no chip marked, an empty
//   feed) and starts a second chat, two chips newest first with the new one open, and pressing the older chip shows its
//   turns again. Step 8 folds a long passage. Step 9: enough chats overflow the head, which scrolls sideways (a wheel turn
//   too) and keeps the open chip in view, and a /btw chat's first question wears the /btw tag. Step 10 is who answered: the
//   head names the engine (sonnet with its fallback on a tooltip, then "session fork"), a session fork shows "Answering ·
//   N s" and no streamed text or caret, and an answer by another engine wears its own label. Step 10b: a fork that fails
//   and falls back to sonnet shows sonnet waiting ("Waiting for a slot", no clock of the fork's, the head naming sonnet
//   with the fork's reason on its tooltip) until sonnet starts and answers. Step 11: the box is locked
//   while the open chat's turn runs and free while only another chat's runs. Step 12: an asleep fallback answer offers
//   "Ask the whole session", whose press asks the same question again in the same chat with engine "resumed". Step 13:
//   Esc in the empty box puts the caret in Chat's box (with words typed it is the box's own).
//
// No model runs: the side chat's two commands are answered by the DEV-only window.__sideChatFake (sidechatstore.ts), and
// the states of a turn are driven by window.__sideChatPush, the stand-in for a sidechat:update event. The chats the fake
// keeps are what wavesrv would have stored, so a reload (step 6) installs them again and the rail's own read gets them
// back. The fake answers an ask with the engine `window.__raFake.next` names ("session" or "sonnet", with a fallback) and
// then forgets it. The RPC mock records what is typed into the agent's block, to show that nothing of the side chat
// reaches the agent. Keys are real CDP input events.
//
// A fixture Claude agent over a real tab and the page's dev mock roster, as scenarios-chat-judge.mjs makes them.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";

const WAIT_MS = 15000;
const SHORT_MS = 5000;
const PROJECT = "verify-rail-ask";
const NAME = "rail ask";
const MOCK_KEY = "__railAskMock";
const FAKE_KEY = "__raFake";
const KEYS_TO_KEEP = ["agent.chatmode", "agent.rail.visible", "agent.rail.tab", "cockpit.rail.sections"];
const KEYS = {
    enter: { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 },
    escape: { key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 },
};
// the floating bar's three buttons side by side (chatquoteask.ts: BTN_W 38, BTN_GAP 2)
const BTN_W = 38;
const BTN_GAP = 2;

// what the person asked the agent, and the agent's reply, which holds the passage the questions are about
const REQUEST = "why does parseFrame crash on an empty frame";
const PASSAGE = "parseFrame reads the length prefix before it checks that any bytes are left, so an empty frame indexes past the end.";
const REPLY = `Found it. ${PASSAGE} Guarding the read fixes the crash.`;
// the questions, and what the side chat answers (the first in three pieces)
const Q1 = "why does the order of those two checks matter";
const PIECES = [
    "Reading the prefix first",
    "Reading the prefix first assumes a byte is there, and an empty frame has none,",
    "Reading the prefix first assumes a byte is there, and an empty frame has none, so the check has to come before it.",
];
const ANSWER_1 = PIECES[2];
const Q2 = "and what about a frame of one byte";
const ANSWER_2 = "One byte is enough for the prefix but not for the body, so the second check still has to run.";
const Q3 = "which test would catch this";
// the second passage (step 7), the reply's last sentence, and its question and answer
const PASSAGE_2 = "Guarding the read fixes the crash.";
// a passage of several paragraphs, for the fold (step 8): the quote keeps these line breaks
const LONG_PASSAGE = [
    "parseFrame reads the length prefix before it checks that any bytes are left.",
    "",
    "An empty frame therefore indexes past the end of the buffer, and the read panics instead of returning the error the caller expects.",
    "",
    "Guarding the read fixes the crash, but a frame of one byte still has a prefix and no body, so the second check has to stay.",
].join("\n");
// the quote's three folded lines, as railaskpane.tsx sets them (QUOTE_FOLD_PX)
const QUOTE_FOLD_PX = 48;
const Q4 = "is guarding enough or should the frame be rejected";
// the word typed into the box to show that Esc leaves it and the passage alone (step 1)
const WORD = "why";
const ANSWER_4 = "Guarding stops the crash; rejecting an empty frame up front also tells the sender it was malformed.";
const RAW_ERROR = "exit status 1";
// the sentence a failed turn shows (railaskpane.tsx FAILED_LINE)
const FAILED_LINE = "claude exited before it answered. Ask again in the box below; if it keeps failing, this agent is out of quota.";
// the box's words: with a passage staged (new-chat mode), with a chat open, and while the open chat runs a turn
const PLACEHOLDER = "Ask about this passage…";
const FOLLOW_UP = "Follow up…";
// Ask widens with File's grip (wideTabOf), so the pane opens at the remembered wide width, never Overview's 300px.
// The exact number depends on the window (clampWideWidth against wideWidthMax), so the steps only check it is wide.
const WIDE_MIN = 360;
const LOCKED = "Waiting for the answer…";
// the chip's widest (railaskpane.tsx max-w-[170px])
const CHIP_MAX = 170;
// the /btw chats of step 9, enough of them (with step 7's two) that their chips cannot fit the head; each is cut to the
// chip's width, so every one is as wide as a chip goes
const BTWS = [
    "which tests cover the TTL change in the runner",
    "where would a TTL test go in this package",
    "does the resume flag change the cache key",
    "how long is a pause before the cache expires",
    "who calls parseFrame besides the reader loop",
    "what does an empty frame return today",
    "is the length prefix big or little endian",
    "why is the second check kept for one byte",
];
// step 10's chat E: sonnet answers its first question because the fork could not, the fork its second
const FORK_WHY = "fork: nothing-to-fork";
// what sidechatmodel.ts fallbackText says of that fallback and of "asleep" (the head's and a turn's label's tooltip)
const FORK_TIP = "The session fork could not answer (nothing-to-fork), so sonnet did, from the agent's recent turns.";
const ASLEEP_TIP = "This agent is asleep, so sonnet answered from its recent turns. It was not woken.";
const QE1 = "does the fork see the tool results too";
const ANSWER_E1 = "Only what the session wrote down, so a tool's output is there if the agent read it.";
const QE2 = "and what about a file it never opened";
const ANSWER_E2 = "No: the fork answers from the conversation, with no tools to go and read it.";
// step 10b's chat F: the fork is answering and then fails, so sonnet takes the same message over
const FALLBACK_529 = "fork: the API answered an error (529)";
// what sidechatmodel.ts fallbackText says of that fallback
const FALLBACK_529_TIP = "The session fork could not answer (the API answered an error (529)), so sonnet did, from the agent's recent turns.";
const QF = "what did the fork read before it failed";
const ANSWER_F = "Sonnet answers from the agent's recent turns: the fork's call failed before it read the session.";
// step 11: a follow-up into another chat while the open one is idle
const QY = "and does the same hold for a pause under a minute";
// step 12's chat W, answered by sonnet because the agent sleeps, and what its question is asked again as
const QW = "what did the agent change in the runner so far";
const ANSWER_W1 = "From its recent turns: the cache TTL flag, and the runner now passes it on resume.";
const ANSWER_W2 = "From the whole session: the TTL flag, the resume path and two tests it added along the way.";

// --- page expressions -------------------------------------------------------------------------------------------------

const layerOf = (id) => `document.querySelector('[data-agent-chat="${id}"]')`;
const ASIDE = `document.querySelector('aside[aria-label="Agent details"]')`;
const TAB = `${ASIDE}?.querySelector('[data-rail-tab="ask"]')`;
const PANE = `${ASIDE}?.querySelector("[data-rail-ask]")`;
const ASIDE_WIDTH = `Math.round(${ASIDE}?.getBoundingClientRect().width ?? 0)`;
const TAB_SELECTED = `${TAB}?.getAttribute("aria-selected") === "true"`;
const TAB_DOT = `(${TAB}?.querySelector("[data-rail-tab-dot]")?.className ?? "").includes("bg-working")`;
const SELECTED_TAB = `${ASIDE}?.querySelector('[role="tab"][aria-selected="true"]')?.dataset.railTab ?? null`;

// The turns of the pane as drawn, oldest first: what each says (the quote, the question, the answer text), the /btw tag over
// the question, its state line, whether that line wears the green dot, the streaming caret, the failure line, the label of
// the engine that answered when it is not the head's (and its tooltip), and the buttons under it.
const TURNS = `(() => {
    const flat = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();
    return [...(${PANE}?.querySelectorAll("[data-rail-ask-turn]") ?? [])].map((t) => {
        const state = t.querySelector("[data-rail-ask-state]");
        const error = t.querySelector("[data-rail-ask-error]");
        const model = t.querySelector("[data-rail-ask-turn-model]");
        return {
            id: t.getAttribute("data-rail-ask-turn"),
            state: t.getAttribute("data-state"),
            tag: t.querySelector("[data-rail-ask-btw]") ? flat(t.querySelector("[data-rail-ask-btw]")) : null,
            model: model ? flat(model) : null,
            modelTitle: model?.getAttribute("title") ?? null,
            quote: t.querySelector("[data-rail-ask-turn-quote]") ? flat(t.querySelector("[data-rail-ask-turn-quote]")) : null,
            question: flat(t.querySelector("[data-rail-ask-question]")),
            text: t.querySelector("[data-rail-ask-text]") ? flat(t.querySelector("[data-rail-ask-text]")) : null,
            line: state ? flat(state) : null,
            dot: !!state?.querySelector(".bg-working"),
            caret: !!t.querySelector("[data-rail-ask-caret]"),
            error: error ? flat(error) : null,
            errorTitle: error?.getAttribute("title") ?? null,
            errorIcon: error ? !!error.querySelector("svg") : null,
            // the turn's action buttons; the quote's own fold/open control is not one of them
            buttons: [...t.querySelectorAll("button:not([data-rail-ask-quote-toggle])")].map((b) => flat(b)),
        };
    });
})()`;
// Where the first quoted turn's quote and question bubble sit, against the feed's content box and the turn's own column: the
// quote takes the column's full width from its left edge (the canvas's drawing), and only the bubble under it is pushed right.
const QUOTE_GEOMETRY = `(() => {
    const feed = ${PANE}?.querySelector("[data-rail-ask-feed]");
    const quote = ${PANE}?.querySelector("[data-rail-ask-turn-quote]");
    const turn = quote?.closest("[data-rail-ask-turn]");
    const bubble = turn?.querySelector("[data-rail-ask-question]");
    if (!feed || !quote || !turn || !bubble) return null;
    const f = feed.getBoundingClientRect();
    const q = quote.getBoundingClientRect();
    const t = turn.getBoundingClientRect();
    const b = bubble.getBoundingClientRect();
    return {
        feedContentLeft: f.left + (parseFloat(getComputedStyle(feed).paddingLeft) || 0),
        turnLeft: t.left,
        turnWidth: t.width,
        quoteLeft: q.left,
        quoteWidth: q.width,
        bubbleLeft: b.left,
        bubbleRight: b.right,
        quoteRight: q.right,
    };
})()`;
const turnOf = (id) => `(${TURNS}).find((t) => t.id === ${JSON.stringify(id)}) ?? null`;
// The chip row as drawn, newest first: each chip's chat, text, whether it is the open one (data-open and aria-selected must
// agree), and whether it lies wholly inside the row's own box; and how far the row scrolls sideways.
const CHIPS = `(() => {
    const flat = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();
    const row = ${PANE}?.querySelector("[data-rail-ask-chips]");
    if (!row) return null;
    const rr = row.getBoundingClientRect();
    return {
        role: row.getAttribute("role"),
        scrollLeft: Math.round(row.scrollLeft),
        scrollWidth: row.scrollWidth,
        clientWidth: row.clientWidth,
        chips: [...row.querySelectorAll("[data-rail-ask-chip]")].map((c) => {
            const r = c.getBoundingClientRect();
            return {
                id: c.getAttribute("data-rail-ask-chip"),
                role: c.getAttribute("role"),
                text: flat(c),
                open: c.hasAttribute("data-open"),
                selected: c.getAttribute("aria-selected"),
                inView: r.left >= rr.left - 1 && r.right <= rr.right + 1,
                width: Math.round(r.width),
            };
        }),
    };
})()`;
// the head's line: the open chat's engine, with why sonnet answered on its tooltip; null model while no chat is open
const HEAD = `(() => {
    const m = ${PANE}?.querySelector("[data-rail-ask-model]");
    const head = ${PANE}?.querySelector("[data-rail-ask-head]");
    return {
        model: m ? (m.textContent ?? "").trim() : null,
        why: m?.getAttribute("title") ?? null,
        note: (head?.textContent ?? "").includes("Nothing is sent to the agent"),
    };
})()`;
const chipOf = (id) => `${PANE}?.querySelector('[data-rail-ask-chip="${id}"]')`;
const BOX = `(() => {
    const el = ${PANE}?.querySelector("[data-rail-ask-input]");
    return el == null ? null : { disabled: el.disabled, placeholder: el.placeholder, value: el.value, focused: document.activeElement === el };
})()`;
// The staged quote as the fold draws it: whether it is the open/fold control at all, its chevron, the title that control
// wears, the box's drawn height, and how many line breaks of the passage survived.
const QUOTE_FOLD = `(() => {
    const q = ${PANE}?.querySelector("[data-rail-ask-quote]");
    const btn = q?.querySelector("[data-rail-ask-quote-toggle]");
    if (!q) return null;
    return {
        toggle: !!btn,
        chevron: btn ? !!btn.querySelector("svg") : false,
        title: btn?.getAttribute("title") ?? null,
        expanded: btn?.getAttribute("aria-expanded") ?? null,
        height: Math.round(q.getBoundingClientRect().height),
        bodyHeight: Math.round(q.querySelector("[data-rail-ask-quote-body]")?.getBoundingClientRect().height ?? 0),
        breaks: (q.textContent ?? "").split("\\n").length,
    };
})()`;

const QUOTE_ABOVE_BOX = `(() => {
    const el = ${PANE}?.querySelector("[data-rail-ask-quote]");
    return el == null ? null : (el.textContent ?? "").replace(/\\s+/g, " ").trim();
})()`;

// --- the way in (steps 1 and 7): the selection in Chat, its floating bar and its right-click menu ---------------------------

// the first prose of the agent's Chat that holds `phrase`
const proseWith = (id, phrase) =>
    `[...(${layerOf(id)}?.querySelectorAll("[data-chat-prose]") ?? [])].find((el) => (el.textContent ?? "").includes(${JSON.stringify(phrase)}))`;
// selects `phrase` inside the element `elExpr` names, as a drag would; true when it was found
const SELECT = (elExpr, phrase) => `(() => {
    const el = ${elExpr};
    if (!el) return false;
    const sel = window.getSelection();
    sel.removeAllRanges();
    const range = document.createRange();
    const phrase = ${JSON.stringify(phrase)};
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        const i = n.data.indexOf(phrase);
        if (i >= 0) {
            range.setStart(n, i);
            range.setEnd(n, i + phrase.length);
            sel.addRange(range);
            return true;
        }
    }
    return false;
})()`;
// the middle of the selection's first line, where a right-click lands on it
const SELECTION_POINT = `(() => {
    const s = window.getSelection();
    const r = s.rangeCount ? s.getRangeAt(0).getClientRects()[0] : null;
    return r ? { x: r.left + Math.min(r.width / 2, 40), y: r.top + r.height / 2 } : null;
})()`;
const centerOf = (expr) =>
    `(() => { const el = ${expr}; if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`;
const ASK_BUTTON = `document.querySelector("[data-chat-quote-ask]")`;
const ASK_ITEM = `document.querySelector("[data-context-menu] [data-chat-ask]")`;
// the floating bar as drawn: its width and, left to right, each button's label, key hint and place
const BAR = `(() => {
    const bar = document.querySelector("[data-chat-quote-bar]");
    if (bar == null) return null;
    const r = bar.getBoundingClientRect();
    const buttons = [...bar.querySelectorAll("button")].map((b) => {
        const br = b.getBoundingClientRect();
        return {
            label: b.getAttribute("aria-label"),
            hint: (b.textContent ?? "").trim().toLowerCase(),
            icon: !!b.querySelector("svg"),
            left: br.left,
            right: br.right,
            top: Math.round(br.top),
            width: Math.round(br.width),
        };
    });
    return { width: Math.round(r.width), right: Math.round(r.right), vw: window.innerWidth, buttons };
})()`;
// the right-click menu's items in order, and whether Ask privately wears its a accel
const MENU = `(() => {
    const items = [...document.querySelectorAll("[data-context-menu] [data-menu-item]")].map((el) => el.getAttribute("data-menu-item"));
    const ask = ${ASK_ITEM};
    return { items, askAccel: ask ? /ask privately\\s*a$/i.test((ask.textContent ?? "").trim()) : null };
})()`;
// what the side chat holds: the blocks that have chats, each block's chats (newest first, with their message counts), the
// chat each block has open and the staged passages; a staged passage makes no chat
const STORE = `(async () => {
    ${AC.PAGE_LIB}
    const S = await mod("app/view/agents/sidechatstore.ts");
    const all = globalStore.get(S.sideChatAtom);
    return {
        blocks: Object.keys(all),
        chats: Object.fromEntries(Object.entries(all).map(([k, list]) => [k, list.map((c) => ({ id: c.id, n: (c.messages ?? []).length, btw: c.btw === true }))])),
        open: globalStore.get(S.openChatIdsAtom),
        pending: globalStore.get(S.pendingQuotesAtom),
    };
})()`;
const RAIL_OPEN = `(async () => {
    ${AC.PAGE_LIB}
    const R = await mod("app/view/agents/railstore.ts");
    return globalStore.get(R.railVisibleAtom);
})()`;
const SELECTED_TEXT = `window.getSelection().toString()`;

// the fake the page answers the side chat's two commands with, and what it kept: every ask (as the command got it), every
// read, and the chats as wavesrv would store them, newest first. `preset` is those chats, from before a reload. An ask
// into `chatid` adds to that chat, any other starts one (a /btw's carries btw and anchor); the message is made with the
// engine `next` names ({ model, fallback }, once), else sonnet, and the resumed engine when the ask says so. A session
// message is answering from the start, as wavesrv's is; the rest are queued. `lastId` and `lastChat` are the message and
// the chat the newest ask made or joined.
const FAKES = (preset) => `(() => {
    const F = (window.${FAKE_KEY} = {
        asked: [],
        lists: [],
        chats: ${JSON.stringify(preset ?? [])},
        n: ${(preset ?? []).reduce((n, c) => n + c.messages.length, 0)},
        k: ${(preset ?? []).length},
        clock: Date.now(),
        next: null,
        lastId: null,
        lastChat: null,
    });
    const copy = (t) => (t == null ? null : JSON.parse(JSON.stringify(t)));
    // strictly rising, so two chats asked in one millisecond still sort the way they were asked
    const tick = () => (F.clock = Math.max(F.clock + 1, Date.now()));
    window.__sideChatFake = (cmd, data) => {
        if (cmd === "list") {
            F.lists.push(data);
            return copy(F.chats.filter((c) => c.blockid === data.blockid));
        }
        F.asked.push(data);
        F.n += 1;
        const next = F.next ?? {};
        F.next = null;
        const model = data.engine === "resumed" ? "resumed" : next.model ?? "sonnet";
        const ts = tick();
        const msg = { id: "m" + F.n, question: data.question, state: model === "session" ? "answering" : "queued", model, ts };
        if (model === "session") msg.startts = ts;
        if (next.fallback) msg.fallback = next.fallback;
        if (data.quote) msg.quote = data.quote;
        let chat = data.chatid ? F.chats.find((c) => c.id === data.chatid) : null;
        if (chat == null) {
            F.k += 1;
            chat = { id: "c" + F.k, blockid: data.blockid, messages: [], ts };
            if (data.btw) chat.btw = true;
            if (data.anchor) chat.anchor = data.anchor;
            F.chats.unshift(chat);
        }
        chat.messages.push(msg);
        chat.ts = ts;
        F.lastId = msg.id;
        F.lastChat = chat.id;
        return copy(chat);
    };
    return true;
})()`;

// a sidechat:update for message `msgid`: kept in the fake's chat too (what a read would answer), then pushed through the
// store's seam. `startAgo`: the call began that many ms ago.
const PUSH = (msgid, state, extra = {}, startAgo = null) => `(() => {
    const F = window.${FAKE_KEY};
    const chat = F.chats.find((c) => c.messages.some((x) => x.id === ${JSON.stringify(msgid)}));
    const u = { blockid: chat.blockid, chatid: chat.id, msgid: ${JSON.stringify(msgid)}, state: ${JSON.stringify(state)}, ...${JSON.stringify(extra)} };
    if (${startAgo == null ? "false" : "true"}) u.startts = Date.now() - ${startAgo ?? 0};
    if (${state === "done" || state === "failed" ? "true" : "false"}) u.endts = Date.now();
    const m = chat.messages.find((x) => x.id === u.msgid);
    Object.assign(m, { state: u.state, answer: u.answer, error: u.error }, u.startts ? { startts: u.startts } : {}, u.endts ? { endts: u.endts } : {});
    for (const k of ["model", "fallback", "tokens"]) if (u[k] != null) m[k] = u[k];
    window.__sideChatPush(u);
    return true;
})()`;
// every message of the fake's chats that has not ended ends as done, through the store's seam: what the answers do while
// the scenario is looking at something else
const SETTLE = `(() => {
    const F = window.${FAKE_KEY};
    for (const chat of F.chats) {
        for (const m of chat.messages) {
            if (m.state === "done" || m.state === "failed") continue;
            m.state = "done";
            m.answer = "Settled: " + m.id;
            m.endts = Date.now();
            window.__sideChatPush({ blockid: chat.blockid, chatid: chat.id, msgid: m.id, state: "done", answer: m.answer, endts: m.endts });
        }
    }
    return true;
})()`;

export default function (kit) {
    const { waveService, polishWaitFor, polishNap, ahReload, GRID_KEY, GRID_EMPTY } = kit;
    const { makeTab, closeTabs } = AC.tabFixtures({ waveService });

    const roster = (ctx, patch = {}) => [
        {
            project: PROJECT,
            task: "",
            agent: "claude",
            model: "opus",
            state: "idle",
            idleSince: Date.now() - 60_000,
            usage: { contextpct: 20 },
            id: ctx.tab.tabId,
            name: NAME,
            blockId: ctx.tab.blockId,
            transcriptPath: ctx.transcript,
            cwd: ctx.dir,
            ...patch,
        },
    ];

    async function key(h, k, modifiers = 0) {
        for (const type of ["keyDown", "keyUp"]) await h.cdp("Input.dispatchKeyEvent", { type, ...k, modifiers });
        await polishNap(300);
    }
    // a real press and release at a point (a click), or a right-click; the menu reads the selection from the press
    async function mouse(h, at, button = "left") {
        if (at == null) return false;
        const x = Math.round(at.x);
        const y = Math.round(at.y);
        await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
        for (const type of ["mousePressed", "mouseReleased"]) {
            await h.cdp("Input.dispatchMouseEvent", { type, x, y, button, clickCount: 1 });
        }
        await polishNap(250);
        return true;
    }
    // the a key, as a person presses it (text on the press, so a box that took it would show it)
    async function pressA(h) {
        await h.cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "a", code: "KeyA", text: "a", windowsVirtualKeyCode: 65 });
        await h.cdp("Input.dispatchKeyEvent", { type: "keyUp", key: "a", code: "KeyA", windowsVirtualKeyCode: 65 });
        await polishNap(300);
    }
    async function shot(h, name) {
        try {
            await h.shot(`cdp-shots/rail-ask-${name}.png`);
        } catch (e) {
            console.error(`rail-ask-side-chat: the shot ${name} failed: ${e?.message ?? e}`);
        }
    }

    // --- the RPC mock -----------------------------------------------------------------------------------------------

    // Stands in for wavesrv on what is typed into the agent's block (it has no controller): each controllerinput for that
    // block is recorded in window.<MOCK_KEY>.inputs, decoded, and answered with null; every other call goes on to whatever
    // client was installed before. The side chat must put nothing there.
    async function installMock(h, blockId) {
        const got = await AC.agentPage(
            h,
            `const api = (await mod("app/store/wshclientapi.ts")).RpcApi;
            if (!api || typeof api.setMockRpcClient !== "function") return "no-api";
            if (window.${MOCK_KEY}) return "already-installed";
            const prev = api.mockClient ?? null;
            const m = { api, prev, inputs: [] };
            api.setMockRpcClient({
                mockWshRpcCall(client, command, data, opts) {
                    if (command === "controllerinput" && data?.blockid === ${JSON.stringify(blockId)}) {
                        // only what carries bytes is something typed into the agent: the page also sends this command with
                        // no bytes at all (a terminal resize), three times before any step here has run
                        if (data.inputdata64) {
                            m.inputs.push(new TextDecoder().decode(Uint8Array.from(atob(data.inputdata64), (c) => c.charCodeAt(0))));
                        }
                        return Promise.resolve(null);
                    }
                    return prev ? prev.mockWshRpcCall(client, command, data, opts) : client.wshRpcCall(command, data, opts);
                },
                mockWshRpcStream(client, command, data, opts) {
                    return prev ? prev.mockWshRpcStream(client, command, data, opts) : client.wshRpcStream(command, data, opts);
                },
            });
            window.${MOCK_KEY} = m;
            return "installed";`
        );
        if (got !== "installed") throw new Error(`the RPC mock: ${got}`);
    }
    const removeMock = (h) =>
        AC.agentPage(
            h,
            `const m = window.${MOCK_KEY};
            if (m) { m.api.setMockRpcClient(m.prev); delete window.${MOCK_KEY}; }
            return true;`
        );

    const scenario = {
        name: "rail-ask-side-chat",
        surface: "agent",
        async arrange(h) {
            const ctx = { dir: mkdtempSync(join(tmpdir(), "verify-rail-ask-")), prev: {} };
            let at = "reading the keys";
            try {
                for (const k of [GRID_KEY, ...KEYS_TO_KEEP]) ctx.prev[k] = await h.ev(`localStorage.getItem(${JSON.stringify(k)})`);

                at = "writing the transcript";
                ctx.transcript = AC.writeTranscript(ctx.dir, "rail-ask-session", [
                    AC.userText(REQUEST, { cwd: ctx.dir, ts: new Date(Date.now() - 600_000).toISOString() }),
                    AC.assistantText(REPLY, { cwd: ctx.dir, ts: new Date(Date.now() - 598_000).toISOString() }),
                ]);

                // a known rail: open, on Overview, and the agent on Chat
                at = "resetting the stores";
                await h.ev(`localStorage.setItem(${JSON.stringify(GRID_KEY)}, ${JSON.stringify(JSON.stringify(GRID_EMPTY))})`);
                await h.ev(`(() => {
                    localStorage.setItem("agent.rail.visible", "true");
                    for (const k of ["agent.chatmode", "agent.rail.tab", "cockpit.rail.sections"]) localStorage.removeItem(k);
                })()`);
                if (!(await ahReload(h))) throw new Error("the page did not come back after the reload");
                await h.goto("agent");

                at = "making the tab";
                ctx.tab = await makeTab(h, ctx, { label: NAME });

                // installed before the roster, so the rail's first read of the chats is answered by the fake
                at = "installing the fake and the RPC mock";
                await h.ev(FAKES(null));
                await installMock(h, ctx.tab.blockId);

                at = "setting the roster";
                await AC.setRoster(h, roster(ctx));
            } catch (e) {
                ctx.arrangeError = `${at}: ${String(e?.message ?? e)}`;
            }
            return ctx;
        },

        async assert(h, ctx) {
            const steps = [];
            const rec = (step, ok, detail) => steps.push({ step, ok: ok === true, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
            // a step that throws is a failed step, not the end of the run: the ones after it read what they need themselves
            const run = async (name, fn) => {
                try {
                    await fn(name);
                } catch (e) {
                    rec(name, false, `the step threw: ${String(e?.message ?? e)}`);
                }
            };
            if (ctx.arrangeError != null) {
                rec("0. the fixture agent, its transcript, the fake and the RPC mock", false, ctx.arrangeError);
                return steps;
            }
            const A = ctx.tab.tabId;
            const B = ctx.tab.blockId;
            await h.cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
            await AC.focusAgent(h, A);

            const turns = () => h.ev(TURNS);
            const turn = (id) => h.ev(turnOf(id));
            const box = () => h.ev(BOX);
            // Ask is a wide tab (wideTabOf), so the rail springs between Overview's 300px and the wide width when the
            // tab changes: a measure taken right after a click catches it mid-way. Read until it stops moving.
            const width = async () => {
                let prev = -1;
                for (let i = 0; i < 60; i++) {
                    const w = await h.ev(ASIDE_WIDTH);
                    if (w === prev) return w;
                    prev = w;
                    await polishNap(40);
                }
                return prev;
            };
            const push = (msgid, state, extra, startAgo) => h.ev(PUSH(msgid, state, extra, startAgo));
            const asked = () => h.ev(`window.${FAKE_KEY}.asked`);
            const sentInputs = () => h.ev(`window.${MOCK_KEY}?.inputs ?? []`);
            // xterm tells the pty when the terminal gains or loses the DOM focus ([I and [O), which opening
            // the pane does: those bytes are the terminal's own, not a message the side chat put there
            const typed = async () => (await sentInputs()).filter((b) => b !== "[I" && b !== "[O");
            const sentToAgent = async () => (await typed()).length;
            // what the person does: the caret is in the box, they type, Enter sends
            async function ask(text) {
                await h.ev(`${PANE}?.querySelector("[data-rail-ask-input]")?.focus()`);
                await h.cdp("Input.insertText", { text });
                await polishNap(150);
                await key(h, KEYS.enter);
            }
            // the message the newest ask made, and the chat it went into, which the fake made when it answered the ask
            const newestId = () => h.ev(`window.${FAKE_KEY}.lastId`);
            const newestChat = () => h.ev(`window.${FAKE_KEY}.lastChat`);
            const turnShows = (id, test) => polishWaitFor(h, `(() => { const t = ${turnOf(id)}; return t != null && (${test}); })()`, SHORT_MS);
            // the chats the steps name, as the fake made them: c1 the passage's, c2 the second passage's, e, f and w step 10's, 10b's and 12's
            const ids = { c1: null, c2: null, e: null, f: null, w: null };
            const chips = () => h.ev(CHIPS);
            const head = () => h.ev(HEAD);
            // the app's tip host borrows a title while the pointer rests on its element: the pointer goes to a corner before a
            // step reads one
            const park = () => h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: 4, y: 4 });
            // what the person does to a chip: it is brought into the row's view (a chip out past the edge cannot be pressed),
            // then a real press and release on it
            async function pressChip(id) {
                await h.ev(`${chipOf(id)}?.scrollIntoView({ inline: "nearest", block: "nearest" })`);
                await polishNap(200);
                return mouse(h, await h.ev(centerOf(chipOf(id))), "left");
            }
            // a /btw as a composer asks it: a new chat in the store (a btw ask, no passage), which opens
            const askBtw = (question) =>
                AC.agentPage(
                    h,
                    `const S = await mod("app/view/agents/sidechatstore.ts");
                    await S.askSideChat(${JSON.stringify(B)}, { question: ${JSON.stringify(question)}, turns: [], btw: true, anchor: "" });
                    return true;`
                );

            // the agent's own Chat is up with its reply, which the questions are about, and its chat box is mounted
            const ready = await polishWaitFor(
                h,
                `(${layerOf(A)}?.textContent ?? "").includes(${JSON.stringify(PASSAGE)}) && !!${layerOf(A)}?.querySelector("[data-chat-input]") && !!${ASIDE}`,
                WAIT_MS
            );
            await polishNap(500);
            // before anything is staged or asked the agent has no side chat, so the strip has no Ask tab
            const noTabYet = await h.ev(`${TAB} == null`);

            // 1. The way in, and the only way in. With a passage selected in Chat the floating bar has three buttons, ↩ q,
            // Copy c and Ask a, side by side, and the right-click menu lists Ask privately right after Copy. The Ask button
            // opens the Ask tab with the passage above the box and the caret in it; with the rail folded away the a key
            // shows it again and opens the tab the same way. Neither writes a chat (nothing is asked), so taking the
            // passage back (Esc in the empty box) leaves no tab, and the step ends as it began: no staged passage, no chat,
            // on Overview.
            await run("1. Ask privately from the selection", async (name) => {
                // nothing focused, so the a key is not taken by a box
                const clean = () => h.ev(`document.activeElement?.blur()`);
                const read = async () => ({
                    quote: await h.ev(QUOTE_ABOVE_BOX),
                    box: await box(),
                    tab: await h.ev(SELECTED_TAB),
                    store: await h.ev(STORE),
                    selected: await h.ev(SELECTED_TEXT),
                    barGone: await h.ev(`document.querySelector("[data-chat-quote-bar]") == null`),
                    railOpen: await h.ev(RAIL_OPEN),
                    w: await width(),
                });

                // the bar: three buttons side by side with their key hints
                await clean();
                const sel = await h.ev(SELECT(proseWith(A, PASSAGE), PASSAGE));
                const barUp = await polishWaitFor(h, `!!${ASK_BUTTON}`, SHORT_MS);
                const bar = await h.ev(BAR);
                await shot(h, "1-bar");

                // the right-click menu: Ask privately after Copy, wearing a; it is closed again without choosing
                const rightAt = await h.ev(SELECTION_POINT);
                await mouse(h, rightAt, "right");
                const menuUp = await polishWaitFor(h, `!!${ASK_ITEM}`, SHORT_MS);
                const menu = await h.ev(MENU);
                await shot(h, "1-menu");
                await key(h, KEYS.escape);
                const menuGone = await polishWaitFor(h, `document.querySelector("[data-context-menu]") == null`, SHORT_MS);

                // the Ask button: the passage is staged and the Ask tab opens, caret in the box, no chat made
                await clean();
                const sel2 = await h.ev(SELECT(proseWith(A, PASSAGE), PASSAGE));
                await polishWaitFor(h, `!!${ASK_BUTTON}`, SHORT_MS);
                const askAt = await h.ev(centerOf(ASK_BUTTON));
                await mouse(h, askAt, "left");
                const byButton = await polishWaitFor(h, `!!${PANE} && (${TAB_SELECTED})`, SHORT_MS);
                await polishNap(400);
                const afterButton = await read();
                await shot(h, "1-opened");

                // the person changes their mind, with the caret still in the box. Esc with words in it is the box's own: the
                // passage stays staged, the words stay and the tab stays. With the box emptied again Esc takes the passage back
                // and, with no chat, the tab goes with it. (The box is emptied the way an edit empties it, the textarea's own
                // value setter and an input event, so React's onChange sees it as typing; the key itself is a real press.)
                await h.cdp("Input.insertText", { text: WORD });
                await polishNap(150);
                const typedBox = await box();
                await key(h, KEYS.escape);
                const afterEscWords = {
                    quote: await h.ev(QUOTE_ABOVE_BOX),
                    box: await box(),
                    tab: await h.ev(SELECTED_TAB),
                    pane: await h.ev(`!!${PANE}`),
                    pending: (await h.ev(STORE)).pending?.[B] ?? null,
                };
                await h.ev(`(() => {
                    const el = ${PANE}?.querySelector("[data-rail-ask-input]");
                    if (!el) return false;
                    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(el, "");
                    el.dispatchEvent(new Event("input", { bubbles: true }));
                    return true;
                })()`);
                await polishNap(150);
                const emptied = { quote: await h.ev(QUOTE_ABOVE_BOX), box: await box() };
                await key(h, KEYS.escape);
                const tabGone = await polishWaitFor(h, `!${TAB} && !${PANE}`, SHORT_MS);
                const overview = await polishWaitFor(h, `(${SELECTED_TAB}) === "overview"`, SHORT_MS);
                const afterClear = await read();

                // the rail is folded away: the a key shows it, with the Ask tab selected and the same state as the button gave
                await clean();
                await AC.agentPage(h, `const R = await mod("app/view/agents/railstore.ts"); globalStore.set(R.railVisibleAtom, false); return true;`);
                const folded = await polishWaitFor(h, `!${PANE}`, SHORT_MS);
                const railBefore = await h.ev(RAIL_OPEN);
                await polishNap(300);
                const sel3 = await h.ev(SELECT(proseWith(A, PASSAGE), PASSAGE));
                const upFolded = await polishWaitFor(h, `!!${ASK_BUTTON}`, SHORT_MS);
                await pressA(h);
                const byKey = await polishWaitFor(h, `!!${PANE} && (${TAB_SELECTED})`, SHORT_MS);
                await polishNap(400);
                const afterKey = await read();

                // changed their mind again, with the passage the a key staged: Esc in the empty box takes it back here too,
                // nothing was asked, so nothing is left, and the panel is back on Overview
                await key(h, KEYS.escape);
                const goneAgain = await polishWaitFor(h, `!${TAB} && !${PANE}`, SHORT_MS);
                const end = await read();
                const nothingAsked = (await asked()).length === 0;
                const nothingSent = (await sentToAgent()) === 0;

                const gaps = bar?.buttons.slice(1).map((b, i) => b.left - bar.buttons[i].right) ?? [];
                rec(
                    `${name} (the bar): with a passage of Chat selected the floating bar has three buttons side by side, ↩ q, Copy and Ask a (each an icon, the three keys hinted, q, c and a; ${BTN_W}px wide, ${BTN_GAP}px apart), ${BTN_W * 3 + BTN_GAP * 2}px in all and inside the window`,
                    sel &&
                        barUp &&
                        bar != null &&
                        bar.buttons.map((b) => b.label).join() === "Reply,Copy,Ask privately" &&
                        bar.buttons.map((b) => b.hint).join() === "q,c,a" &&
                        bar.buttons.every((b) => b.icon && b.width === BTN_W && b.top === bar.buttons[0].top) &&
                        gaps.length === 2 &&
                        gaps.every((g) => Math.abs(g - BTN_GAP) < 0.6) &&
                        Math.abs(bar.width - (BTN_W * 3 + BTN_GAP * 2)) <= 1 &&
                        bar.right <= bar.vw,
                    { sel, barUp, bar, gaps }
                );
                rec(
                    `${name} (the menu): right-clicking the selection lists Reply, Copy, Ask privately, Add to words, Save as idea, Save for later, Add note in that order, Ask privately wearing the a accel`,
                    menuUp &&
                        JSON.stringify(menu.items) === JSON.stringify(["Reply", "Copy", "Ask privately", "Add to words", "Save as idea", "Save for later", "Add note"]) &&
                        menu.askAccel === true &&
                        menuGone,
                    { menuUp, menu, menuGone }
                );
                rec(
                    `${name} (the Ask button): pressing it opens the Ask tab at the rail's wide width with the passage above the box (${JSON.stringify(PASSAGE.slice(0, 24))}…) and the caret in the empty box; the selection and the bar are gone, no chat was made (the passage is only staged) and nothing was asked or sent to the agent`,
                    sel2 &&
                        byButton &&
                        afterButton.tab === "ask" &&
                        afterButton.quote === PASSAGE &&
                        afterButton.box?.focused === true &&
                        afterButton.box.disabled === false &&
                        afterButton.box.value === "" &&
                        afterButton.selected === "" &&
                        afterButton.barGone === true &&
                        afterButton.store.blocks.length === 0 &&
                        afterButton.store.pending?.[B] === PASSAGE &&
                        afterButton.w >= WIDE_MIN &&
                        nothingAsked &&
                        nothingSent,
                    { sel2, byButton, afterButton, nothingAsked, nothingSent, inputs: await sentInputs() }
                );
                rec(
                    `${name} (the a key): with the rail folded away and the passage selected, a shows the rail and opens the Ask tab the same way (the passage above the box, the caret in it, still no chat)`,
                    tabGone &&
                        afterClear.store.blocks.length === 0 &&
                        Object.keys(afterClear.store.pending).length === 0 &&
                        folded &&
                        railBefore === false &&
                        sel3 &&
                        upFolded &&
                        byKey &&
                        afterKey.railOpen === true &&
                        afterKey.tab === "ask" &&
                        afterKey.quote === PASSAGE &&
                        afterKey.box?.focused === true &&
                        afterKey.box.value === "" &&
                        afterKey.selected === "" &&
                        afterKey.barGone === true &&
                        afterKey.store.blocks.length === 0 &&
                        afterKey.store.pending?.[B] === PASSAGE &&
                        afterKey.w >= WIDE_MIN,
                    { tabGone, afterClear, folded, railBefore, sel3, upFolded, byKey, afterKey }
                );
                rec(
                    `${name} (Esc): with words (${JSON.stringify(WORD)}) in the box Esc is the box's own, so the passage, the words and the Ask tab stay and the caret stays in the box; with the box emptied again Esc takes the passage back, and with no chat yet the Ask tab and its pane go with it and the panel falls back to Overview; the staged passage is gone and no chat was made`,
                    byButton &&
                        typedBox?.value === WORD &&
                        afterEscWords.quote === PASSAGE &&
                        afterEscWords.box?.value === WORD &&
                        afterEscWords.box.focused === true &&
                        afterEscWords.tab === "ask" &&
                        afterEscWords.pane === true &&
                        afterEscWords.pending === PASSAGE &&
                        emptied.box?.value === "" &&
                        emptied.quote === PASSAGE &&
                        tabGone &&
                        overview &&
                        afterClear.quote == null &&
                        afterClear.tab === "overview" &&
                        afterClear.store.blocks.length === 0 &&
                        Object.keys(afterClear.store.pending).length === 0,
                    { byButton, typedBox, afterEscWords, emptied, tabGone, overview, afterClear }
                );
                rec(
                    `${name} (changing your mind): taking the passage back with Esc, here after the a key, leaves no Ask tab, no staged passage and no chat, and the panel on Overview, as the step began; nothing was asked and the agent was sent nothing`,
                    goneAgain &&
                        end.tab === "overview" &&
                        end.store.blocks.length === 0 &&
                        Object.keys(end.store.pending).length === 0 &&
                        end.railOpen === true &&
                        nothingAsked &&
                        nothingSent,
                    { goneAgain, end, nothingAsked, nothingSent }
                );
            });

            // 2. A passage is staged and the Ask tab opened (what Chat's `a` does; step 1 drives that key). The caret
            // is in the box with the passage above it. A question sent takes the quote with it: the quote and the question
            // are drawn, the answer arrives in pieces with "Answering · N s" counted from the call's own start and the
            // streaming caret, and a green dot sits on the tab while the person is on another rail tab.
            await run("2. a question streams in", async (name) => {
                await AC.agentPage(
                    h,
                    `const S = await mod("app/view/agents/sidechatstore.ts");
                    const R = await mod("app/view/agents/agentrailstore.ts");
                    S.setPendingQuote(${JSON.stringify(B)}, ${JSON.stringify(PASSAGE)});
                    R.openRailAsk(${JSON.stringify(A)});
                    return true;`
                );
                const opened = await polishWaitFor(h, `!!${PANE} && (${TAB_SELECTED})`, SHORT_MS);
                await polishNap(400);
                const staged = {
                    quote: await h.ev(QUOTE_ABOVE_BOX),
                    box: await box(),
                    tabs: await h.ev(`${SELECTED_TAB}`),
                    w: await width(),
                    chips: await chips(),
                    head: await head(),
                };
                await shot(h, "2-staged");

                await ask(Q1);
                const sent = await polishWaitFor(h, `window.${FAKE_KEY}.asked.length === 1`, SHORT_MS);
                const ask1 = (await asked())[0] ?? null;
                const id = await newestId();
                ids.c1 = await newestChat();
                const drawn = await turnShows(id, `t.question === ${JSON.stringify(Q1)}`);
                const afterSend = {
                    quote: await h.ev(QUOTE_ABOVE_BOX),
                    turn: await turn(id),
                    box: await box(),
                    chips: await chips(),
                    head: await head(),
                    store: await h.ev(STORE),
                };

                // the call starts four seconds ago (so the clock must count from there, not from the question) and says its first piece
                await push(id, "answering", { answer: PIECES[0] }, 4000);
                const first = await turnShows(id, `t.text === ${JSON.stringify(PIECES[0])}`);
                const t1 = await turn(id);
                const n1 = Number(/^Answering · (\d+) s$/.exec(t1?.line ?? "")?.[1] ?? NaN);
                await polishNap(1300);
                const n2 = Number(/^Answering · (\d+) s$/.exec((await turn(id))?.line ?? "")?.[1] ?? NaN);
                await shot(h, "2-answering");

                // the person goes to another rail tab: the tab wears the green dot, and the answer keeps arriving
                await h.ev(`${ASIDE}?.querySelector('[data-rail-tab="overview"]')?.click()`);
                const away = await polishWaitFor(h, `!${PANE} && !(${TAB_SELECTED})`, SHORT_MS);
                const dotAway = await h.ev(TAB_DOT);
                const widthAway = await width();
                await push(id, "answering", { answer: PIECES[1] });
                await polishNap(400);
                await shot(h, "2-away");
                await h.ev(`${TAB}?.click()`);
                const back = await polishWaitFor(h, `!!${PANE}`, SHORT_MS);
                const second = await turnShows(id, `t.text === ${JSON.stringify(PIECES[1])}`);
                const widthBack = await width();

                // and the last piece, then done
                await push(id, "answering", { answer: PIECES[2] });
                const third = await turnShows(id, `t.text === ${JSON.stringify(PIECES[2])}`);
                await push(id, "done", { answer: ANSWER_1 });
                const done = await turnShows(id, `t.state === "done" && t.line == null && !t.caret`);
                const dotGone = !(await h.ev(TAB_DOT));
                await shot(h, "2-done");
                // What's new's picture of this feature (CHANGELOG's big line)
                await h.whatsnewShot("rail-ask", { selector: 'aside[aria-label="Agent details"]', version: "1.17.0" }).catch((e) => console.log(`whatsnew shot rail-ask: ${e.message}`));

                rec(
                    `${name} (staged): with no question asked the strip has no Ask tab; once the passage is staged and openRailAsk ran, the Ask tab is selected, the pane shows the passage above its box (${JSON.stringify(PASSAGE.slice(0, 24))}…) and the caret is in the box, empty and enabled, and the rail is at its wide width`,
                    ready &&
                        noTabYet === true &&
                        opened &&
                        staged.quote === PASSAGE &&
                        staged.tabs === "ask" &&
                        staged.box?.focused === true &&
                        staged.box.disabled === false &&
                        staged.box.value === "" &&
                        staged.box.placeholder === PLACEHOLDER &&
                        staged.w >= WIDE_MIN &&
                        // new-chat mode with no chat yet: no chip row, no engine in the head, only its one-line note
                        staged.chips === null &&
                        staged.head?.model === null &&
                        staged.head.note === true,
                    { ready, noTabYet, opened, staged }
                );
                rec(
                    `${name} (sent): Enter sends the question once, with the passage as its quote and the agent's own turns as they are now (the person's ${JSON.stringify(REQUEST)} and the agent's reply), asking no chat by id (the passage makes it a new one, and it is no /btw); the passage leaves the box, the turn draws the quote and the question, and the chat starts with one chip, open`,
                    sent &&
                        ask1?.blockid === B &&
                        ask1.question === Q1 &&
                        ask1.quote === PASSAGE &&
                        ask1.chatid === undefined &&
                        ask1.btw === undefined &&
                        Array.isArray(ask1.turns) &&
                        ask1.turns.some((t) => t.startsWith("person: ") && t.includes(REQUEST)) &&
                        ask1.turns.some((t) => t.startsWith("agent: ") && t.includes("Found it.")) &&
                        drawn &&
                        afterSend.quote == null &&
                        afterSend.turn?.quote === PASSAGE &&
                        afterSend.turn.question === Q1 &&
                        afterSend.turn.tag === null &&
                        afterSend.chips?.role === "tablist" &&
                        afterSend.chips.chips.length === 1 &&
                        afterSend.chips.chips[0].id === ids.c1 &&
                        afterSend.chips.chips[0].text === Q1 &&
                        afterSend.chips.chips[0].open === true &&
                        afterSend.chips.chips[0].selected === "true" &&
                        afterSend.chips.chips[0].role === "tab" &&
                        afterSend.store.open[B] === ids.c1,
                    { sent, ask1, drawn, afterSend }
                );
                rec(
                    `${name} (answering): the first piece draws with the green dot, the streaming caret and "Answering · N s" counted from the call's start (4 s ago: N is ${n1}, a second behind at most since the pane's clock ticks once a second, then ${n2} a second and a bit later), and the box is locked ("${LOCKED}"); the head names sonnet, which is answering`,
                    first &&
                        t1?.state === "answering" &&
                        t1.dot === true &&
                        t1.caret === true &&
                        n1 >= 3 &&
                        n1 <= 7 &&
                        n2 > n1 &&
                        t1.buttons.length === 0 &&
                        afterSend.box?.disabled === true &&
                        afterSend.box.placeholder === LOCKED &&
                        afterSend.head?.model === "sonnet",
                    { first, t1, n1, n2, box: afterSend.box, head: afterSend.head }
                );
                rec(
                    `${name} (on another tab): on Overview the Ask tab wears the green dot, the pane is gone and the rail is back to Overview's 300px; the answer went on arriving meanwhile, so coming back shows the second piece, then the third, and a done turn has no state line, no caret and no dot on the tab`,
                    away &&
                        dotAway === true &&
                        Math.abs(widthAway - 300) <= 2 &&
                        back &&
                        second &&
                        third &&
                        done &&
                        dotGone &&
                        widthBack >= WIDE_MIN,
                    { away, dotAway, widthAway, back, second, third, done, dotGone, widthBack }
                );
            });

            // 3. A follow-up lands in the open chat (no passage is staged, so it asks the chat by id and no new chat starts),
            // and a slot is not free: the limiter holds it, and the turn says "Waiting for a slot" with no clock and no dot,
            // instead of seconds that stand still; the box stays locked. Then it gets its slot and answers.
            await run("3. a follow-up waits for a slot in the open chat", async (name) => {
                await ask(Q2);
                const sent = await polishWaitFor(h, `window.${FAKE_KEY}.asked.length === 2`, SHORT_MS);
                const ask2 = (await asked())[1] ?? null;
                const id = await newestId();
                const joined = await newestChat();
                const queued = await turnShows(id, `t.state === "queued"`);
                const t1 = await turn(id);
                const b1 = await box();
                await polishNap(1300);
                const t2 = await turn(id);
                await shot(h, "3-queued");
                const w = await width();
                // it gets its slot, and answers
                await push(id, "answering", { answer: "" }, 0);
                await turnShows(id, `t.state === "answering"`);
                await push(id, "done", { answer: ANSWER_2 });
                const done = await turnShows(id, `t.state === "done" && t.text === ${JSON.stringify(ANSWER_2)}`);
                const after = { chips: await chips(), turns: await turns(), box: await box() };
                rec(
                    `${name}: the second question goes out with no quote (none was staged) into the open chat (its id), its turn reads exactly "Waiting for a slot" with no seconds, no green dot and no caret, and still does a second later; the box is locked ("${LOCKED}"); when the call starts and ends the turn answers, in the same chat: one chip still, two turns, and the box says "${FOLLOW_UP}"`,
                    sent &&
                        ask2?.question === Q2 &&
                        ask2.quote === undefined &&
                        ask2.chatid === ids.c1 &&
                        joined === ids.c1 &&
                        after.chips?.chips.length === 1 &&
                        after.turns.length === 2 &&
                        after.box?.placeholder === FOLLOW_UP &&
                        queued &&
                        t1?.line === "Waiting for a slot" &&
                        t1.dot === false &&
                        t1.caret === false &&
                        t1.quote === null &&
                        t1.text === null &&
                        t2?.line === "Waiting for a slot" &&
                        b1?.disabled === true &&
                        b1.placeholder === LOCKED &&
                        w >= WIDE_MIN &&
                        done,
                    { sent, ask2, queued, t1, t2, b1, w, done }
                );
            });

            // 4. An answered message carries no button of its own: a passage of it travels through Chat's own floating
            // bar (QuoteMenu, mounted over the pane), whose Reply puts it in the agent's chat box as a quote. Nothing is
            // sent: the agent is not asked anything.
            await run("4. a passage of an answer goes to the agent's chat box", async (name) => {
                const sentBefore = await sentToAgent();
                const all = await turns();
                const one = all.map((t) => ({ id: t.id, buttons: t.buttons }));
                const geometry = await h.ev(QUOTE_GEOMETRY);
                await AC.agentPage(
                    h,
                    `const C = await mod("app/view/agents/chatinsert.ts");
                    return C.replaceChatBox(${JSON.stringify(A)}, "keep this: ");`
                );
                const id = (await newestId()) ?? "m2";
                // the person selects a sentence of the answer; the bar is Chat's own, drawn in a portal
                const picked = await h.ev(SELECT(`${PANE}?.querySelector('[data-rail-ask-turn="${id}"] [data-rail-ask-text]')`, ANSWER_2));
                const barUp = await polishWaitFor(h, `!!document.querySelector("[data-chat-quote-bar]")`, SHORT_MS);
                const bar = await h.ev(BAR);
                const replyAt = await h.ev(centerOf(`document.querySelector("[data-chat-quote-button]")`));
                await mouse(h, replyAt, "left");
                const text = await AC.agentPage(
                    h,
                    `const C = await mod("app/view/agents/chatinsert.ts");
                    for (let i = 0; i < 40 && !C.chatBoxText(${JSON.stringify(A)}).includes(${JSON.stringify(ANSWER_2)}); i++) await nap(100);
                    return C.chatBoxText(${JSON.stringify(A)});`
                );
                await shot(h, "4-into-box");
                const sentAfter = await sentToAgent();
                const stillThere = await turn(id);
                const barGone = await polishWaitFor(h, `document.querySelector("[data-chat-quote-bar]") == null`, SHORT_MS);
                // the draft is the person's to edit: put it back as it was, so the steps after it start from an empty box
                await AC.agentPage(h, `const C = await mod("app/view/agents/chatinsert.ts"); return C.replaceChatBox(${JSON.stringify(A)}, "");`);
                rec(
                    `${name}: an answered turn carries no button of its own; selecting a sentence of an answer raises Chat's floating bar with Reply and Copy alone (no Ask privately: the pane is not Chat), and Reply puts that sentence in the agent's chat box as a quote block under what was already typed there ("keep this: ", whose trailing space withChatQuote drops), leaving the turn as it was and sending the agent nothing`,
                    one.length === 2 &&
                        one.every((t) => t.buttons.length === 0) &&
                        picked &&
                        barUp &&
                        bar?.buttons.map((b) => b.label).join() === "Reply,Copy" &&
                        text.startsWith("keep this:") &&
                        text.includes("> " + ANSWER_2) &&
                        barGone &&
                        stillThere?.state === "done" &&
                        sentBefore === 0 &&
                        sentAfter === 0,
                    { one, picked, barUp, bar, text, stillThere, barGone, sentBefore, sentAfter }
                );
                rec(
                    `${name} (the quote): a turn's quote stands in the turn's full column from the feed's own left edge, as the canvas draws it (its left within 2px of the feed's content left and of the turn's, its width the turn's), and only the question bubble under it is pushed right, ending where the quote ends`,
                    geometry != null &&
                        Math.abs(geometry.quoteLeft - geometry.feedContentLeft) <= 2 &&
                        Math.abs(geometry.quoteLeft - geometry.turnLeft) <= 2 &&
                        Math.abs(geometry.quoteWidth - geometry.turnWidth) <= 2 &&
                        geometry.bubbleLeft - geometry.quoteLeft > 4 &&
                        Math.abs(geometry.bubbleRight - geometry.quoteRight) <= 2,
                    { geometry }
                );
            });

            // 5. A turn that fails: one red line with the quota sentence (the raw error on its tooltip), no Retry and no other
            // button, and the box is open again with the caret in it, ready for the next question.
            await run("5. a failed turn", async (name) => {
                await ask(Q3);
                const sent = await polishWaitFor(h, `window.${FAKE_KEY}.asked.length === 3`, SHORT_MS);
                const id = await newestId();
                await turnShows(id, `t.state === "queued"`);
                await push(id, "answering", { answer: "" }, 0);
                await turnShows(id, `t.state === "answering"`);
                await push(id, "failed", { error: RAW_ERROR });
                const failed = await turnShows(id, `t.state === "failed" && t.error != null`);
                // the box takes the caret again once it unlocks
                const open = await polishWaitFor(h, `(() => { const b = ${BOX}; return b != null && b.disabled === false && b.focused === true; })()`, SHORT_MS);
                const t = await turn(id);
                const b = await box();
                const w = await width();
                await shot(h, "5-failed");
                rec(
                    `${name}: the failed turn draws the red line (an alert icon, then "${FAILED_LINE}") with the raw error ("${RAW_ERROR}") as its tooltip, no state line, no caret and no button at all (no Retry), the box is enabled with "${FOLLOW_UP}" and the caret in it, and the pane is at its wide width`,
                    sent &&
                        failed &&
                        t?.error === FAILED_LINE &&
                        t.errorIcon === true &&
                        t.errorTitle === RAW_ERROR &&
                        t.line === null &&
                        t.caret === false &&
                        t.text === null &&
                        t.buttons.length === 0 &&
                        open &&
                        b?.placeholder === FOLLOW_UP &&
                        b.value === "" &&
                        w >= WIDE_MIN,
                    { sent, failed, t, open, b, w }
                );
            });

            // 6. After a page reload the app has forgotten the chats, but wavesrv has them: the rail asks SideChatList for its
            // agent and draws the chat that answer carries, with its chip, and the Ask tab is back. (The fake stands for
            // wavesrv here, so what this shows is the rail's own read and what it draws from it; that a chat outlives a
            // restart is the store's Go tests.) The fake is installed on the new document before the app runs, so the rail's
            // first read is the one it answers.
            await run("6. the tab and its chip after a reload", async (name) => {
                const kept = await h.ev(`window.${FAKE_KEY}.chats`);
                const before = (kept?.[0]?.messages ?? []).map((m) => ({ id: m.id, state: m.state, question: m.question }));
                const added = await h.cdp("Page.addScriptToEvaluateOnNewDocument", { source: FAKES(kept) });
                ctx.fakeScriptId = added?.identifier;
                const reloaded = await ahReload(h);
                await h.goto("agent");
                await AC.setRoster(h, roster(ctx));
                await AC.focusAgent(h, A);
                const tab = await polishWaitFor(h, `!!${TAB}`, WAIT_MS);
                const read = await h.ev(`window.${FAKE_KEY}?.lists ?? null`);
                const onOverview = await h.ev(SELECTED_TAB);
                const w0 = await width();
                await h.ev(`${TAB}?.click()`);
                const shown = await polishWaitFor(h, `!!${PANE} && (${TAB_SELECTED})`, SHORT_MS);
                const drawn = await polishWaitFor(h, `(${TURNS}).length === ${before.length}`, SHORT_MS);
                const all = await turns();
                const w = await width();
                const afterChips = await chips();
                const afterHead = await head();
                await shot(h, "6-reload");
                rec(
                    `${name}: after the reload the rail asked SideChatList once for this agent's block (${B.slice(0, 8)}…), the Ask tab is in the strip (the panel is back on Overview, which the read does not change), and opening it draws the chat's three turns as they were: ${before.map((m) => m.state).join(", ")}, with their questions, the answers and the failure line, at the rail's wide width, under its one chip (the chat's first question), which is the open one since none was chosen, with sonnet in the head`,
                    reloaded &&
                        tab &&
                        Array.isArray(read) &&
                        read.length >= 1 &&
                        read.every((d) => d.blockid === B) &&
                        onOverview === "overview" &&
                        Math.abs(w0 - 300) <= 2 &&
                        shown &&
                        drawn &&
                        afterChips?.chips.length === 1 &&
                        afterChips.chips[0].id === ids.c1 &&
                        afterChips.chips[0].text === Q1 &&
                        afterChips.chips[0].open === true &&
                        afterHead?.model === "sonnet" &&
                        all.map((t) => t.id).join() === before.map((m) => m.id).join() &&
                        all.map((t) => t.state).join() === before.map((m) => m.state).join() &&
                        all.map((t) => t.question).join("|") === before.map((m) => m.question).join("|") &&
                        all[0]?.quote === PASSAGE &&
                        all[0]?.text === ANSWER_1 &&
                        all[1]?.text === ANSWER_2 &&
                        all[2]?.error === FAILED_LINE &&
                        w >= WIDE_MIN,
                    { reloaded, tab, lists: read?.length ?? null, onOverview, w0, shown, drawn, before, all, w, afterChips, afterHead }
                );
            });

            // 7. A second passage starts a second chat. After the reload the Ask pane holds step 6's chat, three turns under
            // its one chip; a second passage of Chat's reply, asked from the right-click menu, is staged above the box and
            // puts the pane in new-chat mode (nothing is made until a question is sent: the chat keeps its three messages,
            // its chip stays but is no longer marked, the feed is empty and the box asks about the passage), and the question
            // sent with it starts a second chat: two chips, newest first, the new one open with its one turn. Pressing the
            // older chip opens its chat again, with its three turns. The tab and the open chat survive a trip to Overview.
            await run("7. a second passage starts a second chat", async (name) => {
                const chatUp = await polishWaitFor(h, `(${layerOf(A)}?.textContent ?? "").includes(${JSON.stringify(PASSAGE_2)})`, WAIT_MS);
                const before = (await turns()).map((t) => ({ id: t.id, state: t.state, question: t.question }));
                const storeBefore = await h.ev(STORE);

                // the second passage, asked from the right-click menu: Ask privately is the third row
                await h.ev(`document.activeElement?.blur()`);
                const sel = await h.ev(SELECT(proseWith(A, PASSAGE_2), PASSAGE_2));
                await polishWaitFor(h, `!!${ASK_BUTTON}`, SHORT_MS);
                await mouse(h, await h.ev(SELECTION_POINT), "right");
                const menuUp = await polishWaitFor(h, `!!${ASK_ITEM}`, SHORT_MS);
                await mouse(h, await h.ev(centerOf(ASK_ITEM)), "left");
                const staged = await polishWaitFor(h, `(${QUOTE_ABOVE_BOX}) === ${JSON.stringify(PASSAGE_2)}`, SHORT_MS);
                await polishNap(300);
                const afterMenu = {
                    quote: await h.ev(QUOTE_ABOVE_BOX),
                    box: await box(),
                    tab: await h.ev(SELECTED_TAB),
                    store: await h.ev(STORE),
                    turns: (await turns()).length,
                    empty: await h.ev(`!!${PANE}?.querySelector("[data-rail-ask-empty]")`),
                    chips: await chips(),
                    head: await head(),
                    menuGone: await h.ev(`document.querySelector("[data-context-menu]") == null`),
                    selected: await h.ev(SELECTED_TEXT),
                };
                await shot(h, "7-staged");

                // the question sent with it: no chat named, so a new one, quoting the second passage
                const askedBefore = (await asked()).length;
                await ask(Q4);
                const sent = await polishWaitFor(h, `window.${FAKE_KEY}.asked.length === ${askedBefore + 1}`, SHORT_MS);
                const ask4 = (await asked())[askedBefore] ?? null;
                const id = await newestId();
                ids.c2 = await newestChat();
                const drawn = await turnShows(id, `t.question === ${JSON.stringify(Q4)} && t.quote === ${JSON.stringify(PASSAGE_2)}`);
                await push(id, "answering", { answer: "" }, 0);
                await turnShows(id, `t.state === "answering"`);
                await push(id, "done", { answer: ANSWER_4 });
                const done = await turnShows(id, `t.state === "done" && t.text === ${JSON.stringify(ANSWER_4)}`);
                const after = await turns();
                const storeAfter = await h.ev(STORE);
                const chipsAfter = await chips();
                const panes = await h.ev(
                    `({ panes: document.querySelectorAll("[data-rail-ask]").length, feeds: document.querySelectorAll("[data-rail-ask-feed]").length, tabs: ${ASIDE}?.querySelectorAll('[data-rail-tab="ask"]').length ?? 0 })`
                );
                await shot(h, "7-second-chat");

                // the older chip: pressed with the pointer, it opens that chat, with its three turns and the caret in the box
                await park();
                await pressChip(ids.c1);
                const switched = await polishWaitFor(h, `(${TURNS}).length === ${before.length} && (${CHIPS})?.chips.find((c) => c.id === ${JSON.stringify(ids.c1)})?.open === true`, SHORT_MS);
                await polishNap(300);
                const olderTurns = await turns();
                const olderChips = await chips();
                const olderBox = await box();
                const olderStore = await h.ev(STORE);
                await shot(h, "7-older-chip");

                // the tab is still there after switching to Overview and back, on the same open chat
                await h.ev(`${ASIDE}?.querySelector('[data-rail-tab="overview"]')?.click()`);
                const away = await polishWaitFor(h, `!${PANE} && !!${TAB}`, SHORT_MS);
                await h.ev(`${TAB}?.click()`);
                const back = await polishWaitFor(h, `!!${PANE} && (${TAB_SELECTED}) && (${TURNS}).length === ${before.length}`, SHORT_MS);
                const again = await turns();
                const againChips = await chips();
                const w = await width();

                const idsOf = (list) => list.map((c) => c.id).join();
                rec(
                    `${name} (staged): the second passage (${JSON.stringify(PASSAGE_2)}) asked from the right-click menu closes the menu, clears the selection and is staged above the empty box with the caret in it (the box asks "${PLACEHOLDER}"); the pane is in new-chat mode: the feed is empty with its start line, the first chat's chip is still there but marked no longer, and the head names no engine; the store still holds its one chat of ${before.length} messages, since a staged passage makes no message and no chat`,
                    chatUp &&
                        before.length === 3 &&
                        idsOf(storeBefore.chats[B] ?? []) === ids.c1 &&
                        sel &&
                        menuUp &&
                        staged &&
                        afterMenu.quote === PASSAGE_2 &&
                        afterMenu.box?.focused === true &&
                        afterMenu.box.value === "" &&
                        afterMenu.box.placeholder === PLACEHOLDER &&
                        afterMenu.tab === "ask" &&
                        afterMenu.menuGone === true &&
                        afterMenu.selected === "" &&
                        afterMenu.turns === 0 &&
                        afterMenu.empty === true &&
                        afterMenu.chips?.chips.length === 1 &&
                        afterMenu.chips.chips[0].open === false &&
                        afterMenu.chips.chips[0].selected === "false" &&
                        afterMenu.head?.model === null &&
                        idsOf(afterMenu.store.chats[B] ?? []) === ids.c1 &&
                        afterMenu.store.chats[B][0].n === before.length &&
                        afterMenu.store.pending?.[B] === PASSAGE_2,
                    { chatUp, before, storeBefore, sel, menuUp, staged, afterMenu }
                );
                rec(
                    `${name} (sent): the question goes out for this block with the second passage as its quote and no chat named (a new one, no /btw); its chat opens with the one turn under its own quote, answered, and the passage is gone from the box; the head's row now holds two chips, newest first (${Q4.slice(0, 20)}…, then ${Q1.slice(0, 20)}…), the new one marked and the first chat's not; the store holds two chats, the first still of ${before.length} messages; there is one pane, one list and one Ask tab`,
                    sent &&
                        ask4?.blockid === B &&
                        ask4.question === Q4 &&
                        ask4.quote === PASSAGE_2 &&
                        ask4.chatid === undefined &&
                        ask4.btw === undefined &&
                        ids.c2 != null &&
                        ids.c2 !== ids.c1 &&
                        drawn &&
                        done &&
                        after.length === 1 &&
                        after[0].quote === PASSAGE_2 &&
                        after[0].text === ANSWER_4 &&
                        after[0].tag === null &&
                        idsOf(chipsAfter?.chips ?? []) === `${ids.c2},${ids.c1}` &&
                        chipsAfter.chips[0].text === Q4 &&
                        chipsAfter.chips[1].text === Q1 &&
                        chipsAfter.chips[0].open === true &&
                        chipsAfter.chips[0].selected === "true" &&
                        chipsAfter.chips[1].open === false &&
                        chipsAfter.chips[1].selected === "false" &&
                        idsOf(storeAfter.chats[B] ?? []) === `${ids.c2},${ids.c1}` &&
                        storeAfter.chats[B][0].n === 1 &&
                        storeAfter.chats[B][1].n === before.length &&
                        storeAfter.open[B] === ids.c2 &&
                        Object.keys(storeAfter.pending).length === 0 &&
                        panes?.panes === 1 &&
                        panes.feeds === 1 &&
                        panes.tabs === 1,
                    { sent, ask4, drawn, done, after: after.map((t) => ({ id: t.id, state: t.state, quote: t.quote })), chipsAfter, storeAfter, panes }
                );
                rec(
                    `${name} (the older chip): pressing it opens its chat again: its ${before.length} turns as they were (the new chat's turn is gone from the feed), its chip marked and the new one's not, the caret in the box asking "${FOLLOW_UP}"; on Overview the Ask tab is still in the strip, and coming back to it shows the same open chat and chips, at the rail's wide width`,
                    switched &&
                        olderTurns.map((t) => `${t.id}:${t.state}:${t.question}`).join("|") === before.map((m) => `${m.id}:${m.state}:${m.question}`).join("|") &&
                        idsOf(olderChips?.chips ?? []) === `${ids.c2},${ids.c1}` &&
                        olderChips.chips[1].open === true &&
                        olderChips.chips[1].selected === "true" &&
                        olderChips.chips[0].open === false &&
                        olderBox?.focused === true &&
                        olderBox.disabled === false &&
                        olderBox.placeholder === FOLLOW_UP &&
                        olderStore.open[B] === ids.c1 &&
                        away &&
                        back &&
                        again.map((t) => t.id).join() === before.map((m) => m.id).join() &&
                        idsOf(againChips?.chips ?? []) === `${ids.c2},${ids.c1}` &&
                        againChips.chips[1].open === true &&
                        w >= WIDE_MIN,
                    { switched, olderTurns: olderTurns.map((t) => ({ id: t.id, state: t.state })), olderChips, olderBox, olderStore, away, back, again: again.map((t) => ({ id: t.id, state: t.state })), againChips, w }
                );
            });

            // 8. A passage of several paragraphs: the quote keeps its own line breaks, folds to three of its 16px lines
            // behind a chevron, and the whole block is the control that opens it in place. Nothing here is a tooltip.
            await run("8. a long passage folds and opens in place", async (name) => {
                await AC.agentPage(
                    h,
                    `const S = await mod("app/view/agents/sidechatstore.ts");
                    const R = await mod("app/view/agents/agentrailstore.ts");
                    S.setPendingQuote(${JSON.stringify(B)}, ${JSON.stringify(LONG_PASSAGE)});
                    R.openRailAsk(${JSON.stringify(A)});
                    return true;`
                );
                const opened = await polishWaitFor(h, `!!${PANE} && (${TAB_SELECTED})`, SHORT_MS);
                await polishNap(500);
                // the staged passage's own control: every turn's quote carries the same mark, and the first of those is
                // the one a bare query finds, in the feed above
                const STAGED_TOGGLE = `${PANE}?.querySelector("[data-rail-ask-quote] [data-rail-ask-quote-toggle]")`;
                const press = async () => {
                    const at = await h.ev(centerOf(STAGED_TOGGLE));
                    return { at, pressed: await mouse(h, at, "left") };
                };
                const folded = await h.ev(QUOTE_FOLD);
                await shot(h, "8-folded");
                const press1 = await press();
                await polishNap(600);
                const open = await h.ev(QUOTE_FOLD);
                await shot(h, "8-open");
                await press();
                await polishNap(600);
                const refolded = await h.ev(QUOTE_FOLD);
                rec(
                    `${name}: the staged passage keeps its own line breaks, folds to three lines (${QUOTE_FOLD_PX}px) under a chevron, opens to its whole height when the block is pressed (aria-expanded), and folds back to the same three lines. The title names the press; the app's own tip host borrows that attribute while the pointer rests on it, so only the first read checks it`,
                    opened &&
                        folded?.toggle === true &&
                        folded.chevron === true &&
                        folded.title === "Show the whole passage" &&
                        folded.breaks > 1 &&
                        Math.abs(folded.bodyHeight - QUOTE_FOLD_PX) <= 2 &&
                        folded.expanded === "false" &&
                        open?.expanded === "true" &&
                        open.bodyHeight > folded.bodyHeight + 16 &&
                        refolded?.expanded === "false" &&
                        Math.abs(refolded.bodyHeight - folded.bodyHeight) <= 2,
                    { folded, press1, open, refolded }
                );
                await AC.agentPage(
                    h,
                    `const S = await mod("app/view/agents/sidechatstore.ts");
                    S.clearPendingQuote(${JSON.stringify(B)});
                    return true;`
                );
            });

            // 9. Enough chats to overflow the head. Eight /btw chats, each asked the way a composer asks one, join step 7's
            // two: ten chips, newest first, each new chat opening as it is asked. The row scrolls sideways instead of
            // wrapping or squeezing: the open chip stays in view, so opening the oldest chat from outside the row (as a link in
            // Chat does) slides the row to it, and a turn of the wheel over the row scrolls it too, since a mouse has no other
            // way. A /btw chat's first question wears the /btw tag; the passage chat's turns do not.
            await run("9. the chips overflow the head and scroll sideways", async (name) => {
                await park();
                for (const q of BTWS) await askBtw(q);
                await h.ev(SETTLE);
                const total = 2 + BTWS.length;
                const grown = await polishWaitFor(h, `(${CHIPS})?.chips.length === ${total}`, SHORT_MS);
                // the last ask opened its chat, which is settled now, and the box unlocks and takes the caret
                const free = await polishWaitFor(h, `(() => { const b = ${BOX}; return b != null && b.disabled === false && b.focused === true; })()`, SHORT_MS);
                // the last chip folds open on the spring: measure the widths once it has settled
                await polishNap(900);
                const fakeIds = await h.ev(`window.${FAKE_KEY}.chats.map((c) => c.id)`);
                const newest = await chips();
                const newestTurns = await turns();
                const newestHead = await head();
                await shot(h, "9-overflow");

                // the oldest chat opens from outside the row: the row slides until its chip is in view
                const open = (id) =>
                    AC.agentPage(h, `const S = await mod("app/view/agents/sidechatstore.ts"); S.openSideChat(${JSON.stringify(B)}, ${JSON.stringify(id)}); return true;`);
                await open(ids.c1);
                const atOldest = await polishWaitFor(
                    h,
                    `(() => { const c = ${CHIPS}; const o = c?.chips.find((x) => x.id === ${JSON.stringify(ids.c1)}); return o?.open === true && o.inView === true && c.scrollLeft > 0; })()`,
                    SHORT_MS
                );
                await polishNap(300);
                const oldest = await chips();
                const oldestTurns = await turns();
                await shot(h, "9-oldest");

                // a turn of the wheel over the row (deltaY only, as a mouse sends it) scrolls it back toward the newest
                const rowAt = await h.ev(centerOf(`${PANE}?.querySelector("[data-rail-ask-chips]")`));
                const scrolledBefore = oldest?.scrollLeft ?? 0;
                await h.cdp("Input.dispatchMouseEvent", { type: "mouseWheel", x: Math.round(rowAt?.x ?? 0), y: Math.round(rowAt?.y ?? 0), deltaX: 0, deltaY: -160 });
                await polishNap(400);
                const scrolledAfter = (await chips())?.scrollLeft ?? 0;
                await park();

                // and the newest again: back at the row's start
                await open(fakeIds[0]);
                const atNewest = await polishWaitFor(
                    h,
                    `(() => { const c = ${CHIPS}; const o = c?.chips[0]; return o?.id === ${JSON.stringify(fakeIds[0])} && o.open === true && o.inView === true && c.scrollLeft <= 1; })()`,
                    SHORT_MS
                );
                await park();
                const texts = BTWS.slice().reverse().concat([Q4, Q1]);
                rec(
                    `${name} (the row): ${total} chips, newest first (the eight /btw questions, newest at the left, then ${Q4.slice(0, 16)}… and ${Q1.slice(0, 16)}…), each a tab with its chat's first question for its text, cut to ${CHIP_MAX}px; they overflow the head (the row's scroll width is past its width) and the newest, which is open, is in view at the start; opening the oldest chat from outside the row slides it into view with its three turns (and no /btw tag: a passage chat), a turn of the wheel scrolls the row back (${scrolledBefore} → ${scrolledAfter}px), and the newest opens at the start again`,
                    grown &&
                        free &&
                        newest?.role === "tablist" &&
                        newest.chips.map((c) => c.id).join() === fakeIds.join() &&
                        newest.chips.map((c) => c.text).join("|") === texts.join("|") &&
                        newest.chips.every((c) => c.role === "tab" && c.width <= CHIP_MAX + 1) &&
                        newest.chips.some((c) => c.width >= CHIP_MAX - 1) &&
                        newest.scrollWidth > newest.clientWidth + 8 &&
                        newest.chips.filter((c) => c.open).length === 1 &&
                        newest.chips[0].open === true &&
                        newest.chips[0].selected === "true" &&
                        newest.chips[0].inView === true &&
                        atOldest &&
                        oldest.chips.filter((c) => c.open).map((c) => c.id).join() === ids.c1 &&
                        oldest.scrollLeft > 0 &&
                        oldestTurns.length === 3 &&
                        oldestTurns.every((t) => t.tag === null) &&
                        scrolledBefore > 0 &&
                        scrolledAfter < scrolledBefore &&
                        atNewest,
                    { grown, free, newest, oldest, scrolledBefore, scrolledAfter, atOldest, atNewest, fakeIds }
                );
                rec(
                    `${name} (the /btw tag): the newest chat, a /btw, opened as it was asked and shows its one question (${JSON.stringify(BTWS[BTWS.length - 1])}) with the mono /btw tag over it, the box free with the caret in it; sonnet is named in the head`,
                    newestTurns.length === 1 &&
                        newestTurns[0].question === BTWS[BTWS.length - 1] &&
                        newestTurns[0].tag === "/btw" &&
                        newestTurns[0].state === "done" &&
                        newestHead?.model === "sonnet" &&
                        newestHead.note === true,
                    { newestTurns, newestHead }
                );
            });

            // 10. Who answered. The head names the open chat's engine (its latest message's), with why sonnet answered on its
            // tooltip; an answer by another engine wears its own small label. Chat E starts as a /btw that the fork could not
            // answer, so sonnet did and says why: the head reads "sonnet" and the turn, being the head's engine, wears no label.
            // Its follow-up goes to the session fork, which does not stream: the turn is "Answering · N s" and nothing else, no
            // text and no caret, until the answer lands whole; the head now reads "session fork", and the first answer, sonnet's,
            // wears its own label with the fallback on its tooltip.
            await run("10. the head names who answered, and a fork does not stream", async (name) => {
                await park();
                await h.ev(`window.${FAKE_KEY}.next = { model: "sonnet", fallback: ${JSON.stringify(FORK_WHY)} }`);
                await askBtw(QE1);
                ids.e = await newestChat();
                const e1 = await newestId();
                await push(e1, "answering", { answer: "" }, 0);
                await push(e1, "done", { answer: ANSWER_E1, tokens: 1234 });
                const e1Done = await turnShows(e1, `t.state === "done" && t.text === ${JSON.stringify(ANSWER_E1)}`);
                const sonnetHead = await head();
                const sonnetTurn = await turn(e1);
                const sonnetChips = await chips();
                await shot(h, "10-sonnet");

                // the follow-up, on the fork: wavesrv makes the message answering from the start
                await h.ev(`window.${FAKE_KEY}.next = { model: "session" }`);
                const n0 = (await asked()).length;
                await ask(QE2);
                const sent = await polishWaitFor(h, `window.${FAKE_KEY}.asked.length === ${n0 + 1}`, SHORT_MS);
                const ask2 = (await asked())[n0] ?? null;
                const e2 = await newestId();
                const answering = await turnShows(e2, `t.state === "answering" && t.line != null`);
                const f1 = await turn(e2);
                const n1 = Number(/^Answering · (\d+) s$/.exec(f1?.line ?? "")?.[1] ?? NaN);
                await polishNap(1400);
                const f2 = await turn(e2);
                const n2 = Number(/^Answering · (\d+) s$/.exec(f2?.line ?? "")?.[1] ?? NaN);
                const forkHead = await head();
                const forkBox = await box();
                const e1During = await turn(e1);
                await shot(h, "10-fork");

                await push(e2, "done", { answer: ANSWER_E2, tokens: 5678 });
                const e2Done = await turnShows(e2, `t.state === "done" && t.text === ${JSON.stringify(ANSWER_E2)} && !t.caret && t.line == null`);
                const doneHead = await head();
                const e2Turn = await turn(e2);
                const e1After = await turn(e1);
                await shot(h, "10-done");

                rec(
                    `${name} (sonnet's fallback): E starts as a /btw whose fork could not answer; its answer is drawn, the head reads "sonnet" with why on its tooltip (${JSON.stringify(FORK_TIP)}), and the turn, answered by the head's own engine, wears no label; E is the open chat and the first chip`,
                    e1Done &&
                        sonnetHead.model === "sonnet" &&
                        sonnetHead.why === FORK_TIP &&
                        sonnetTurn?.model === null &&
                        sonnetTurn.tag === "/btw" &&
                        sonnetChips?.chips[0].id === ids.e &&
                        sonnetChips.chips[0].open === true &&
                        sonnetChips.chips[0].text === QE1,
                    { e1Done, sonnetHead, sonnetTurn, sonnetChips }
                );
                rec(
                    `${name} (the fork): the follow-up goes into E by its id (no engine asked for, no /btw); the fork's turn is "Answering · N s" (${n1}, then ${n2} a second and a bit later) with the green dot and no text and no streaming caret, the box locked ("${LOCKED}"), the head reads "session fork" with no tooltip (it was no fallback), and the first answer now wears its own "sonnet" label with the fallback on its tooltip`,
                    sent &&
                        ask2?.chatid === ids.e &&
                        ask2.question === QE2 &&
                        ask2.engine === undefined &&
                        ask2.btw === undefined &&
                        answering &&
                        f1?.state === "answering" &&
                        f1.dot === true &&
                        f1.text === null &&
                        f1.caret === false &&
                        f1.tag === null &&
                        f2?.text === null &&
                        f2.caret === false &&
                        n2 >= 1 &&
                        n2 >= n1 &&
                        forkBox?.disabled === true &&
                        forkBox.placeholder === LOCKED &&
                        forkHead.model === "session fork" &&
                        forkHead.why === null &&
                        e1During?.model === "sonnet" &&
                        e1During.modelTitle === FORK_TIP,
                    { sent, ask2, answering, f1, f2, n1, n2, forkHead, forkBox, e1During }
                );
                rec(
                    `${name} (answered): the fork's answer lands whole, drawn as markdown with no caret and no state line, the head still reads "session fork" and the turn, the head's own engine, has no label; the first answer keeps its "sonnet" label and its fallback tooltip`,
                    e2Done &&
                        e2Turn?.text === ANSWER_E2 &&
                        e2Turn.caret === false &&
                        e2Turn.line === null &&
                        e2Turn.model === null &&
                        e2Turn.buttons.length === 0 &&
                        doneHead.model === "session fork" &&
                        e1After?.model === "sonnet" &&
                        e1After.modelTitle === FORK_TIP &&
                        e1After.buttons.length === 0,
                    { e2Done, e2Turn, doneHead, e1After }
                );
            });

            // 10b. A fork that falls back to sonnet shows sonnet waiting. A /btw is answered by the session fork, which counts
            // "Answering · N s"; the fork's call fails, and wavesrv turns the same message into a sonnet call: it publishes it
            // queued, by sonnet, with the fork's reason and no start. The turn then reads "Waiting for a slot" (no seconds, no
            // green dot, and no clock still running on the fork's start), and the head reads "sonnet" with the reason on its
            // tooltip, until sonnet starts: then the turn counts from sonnet's own start and the answer lands.
            await run("10b. a fork that falls back to sonnet shows sonnet waiting for a slot", async (name) => {
                await park();
                await h.ev(`window.${FAKE_KEY}.next = { model: "session" }`);
                await askBtw(QF);
                ids.f = await newestChat();
                const f1 = await newestId();
                await push(f1, "answering", { model: "session", answer: "" }, 0);
                const forkUp = await turnShows(f1, `t.state === "answering" && t.line != null && t.line.startsWith("Answering")`);
                const forking = await turn(f1);
                const forkHead = await head();
                await shot(h, "10b-fork");

                // the fork failed: the same message, queued, by sonnet, with the reason and no start
                await push(f1, "queued", { model: "sonnet", fallback: FALLBACK_529 });
                const waitUp = await turnShows(f1, `t.state === "queued" && t.line === "Waiting for a slot"`);
                const waiting = await turn(f1);
                const waitHead = await head();
                const waitBox = await box();
                await polishNap(1400);
                const waitingLater = await turn(f1);
                await shot(h, "10b-waiting");

                // sonnet gets a slot: the clock counts from its own start, and the answer lands
                await push(f1, "answering", { model: "sonnet", fallback: FALLBACK_529, answer: "" }, 0);
                const sonnetUp = await turnShows(f1, `t.state === "answering" && t.line != null && t.line.startsWith("Answering")`);
                const sonnetTurn = await turn(f1);
                const sonnetHead = await head();
                await push(f1, "done", { model: "sonnet", fallback: FALLBACK_529, answer: ANSWER_F });
                const doneUp = await turnShows(f1, `t.state === "done" && t.text === ${JSON.stringify(ANSWER_F)} && t.line == null`);
                const doneTurn = await turn(f1);
                const doneHead = await head();
                await shot(h, "10b-done");

                rec(
                    `${name} (the fork): the fork's first turn of a /btw is "Answering · N s" with the green dot and the head reads "session fork" with no tooltip`,
                    forkUp &&
                        forking?.state === "answering" &&
                        forking.dot === true &&
                        /^Answering · \d+ s$/.test(forking.line ?? "") &&
                        forking.tag === "/btw" &&
                        forkHead.model === "session fork" &&
                        forkHead.why === null,
                    { forkUp, forking, forkHead }
                );
                rec(
                    `${name} (waiting): after the fallback the turn reads exactly "Waiting for a slot" with no seconds, no green dot, no text and no caret, and still does a second later (the fork's clock does not run on); the head reads "sonnet" with the fork's reason on its tooltip (${JSON.stringify(FALLBACK_529_TIP)}); the box stays locked ("${LOCKED}")`,
                    waitUp &&
                        waiting?.state === "queued" &&
                        waiting.line === "Waiting for a slot" &&
                        waiting.dot === false &&
                        waiting.text === null &&
                        waiting.caret === false &&
                        waitingLater?.line === "Waiting for a slot" &&
                        waitingLater.dot === false &&
                        waitHead.model === "sonnet" &&
                        waitHead.why === FALLBACK_529_TIP &&
                        waitBox?.disabled === true &&
                        waitBox.placeholder === LOCKED,
                    { waitUp, waiting, waitingLater, waitHead, waitBox }
                );
                rec(
                    `${name} (sonnet answers): when sonnet starts, the turn is "Answering · N s" with the green dot, the head still reads "sonnet" with the reason; the answer then lands whole with no state line and no caret, the head still reads "sonnet" with the reason`,
                    sonnetUp &&
                        sonnetTurn?.state === "answering" &&
                        sonnetTurn.dot === true &&
                        /^Answering · \d+ s$/.test(sonnetTurn.line ?? "") &&
                        sonnetHead.model === "sonnet" &&
                        sonnetHead.why === FALLBACK_529_TIP &&
                        doneUp &&
                        doneTurn?.text === ANSWER_F &&
                        doneTurn.caret === false &&
                        doneTurn.line === null &&
                        doneTurn.model === null &&
                        doneHead.model === "sonnet" &&
                        doneHead.why === FALLBACK_529_TIP,
                    { sonnetUp, sonnetTurn, sonnetHead, doneUp, doneTurn, doneHead }
                );
            });

            // 11. The box locks for the open chat's own turn only. A follow-up is typed into the second passage's chat and
            // left running: with that chat open the box is locked; pressing E's chip, a chat that is idle, frees the box and
            // takes the caret there even though another chat is still answering; pressing the running chat's chip locks it
            // again; and when its answer lands the box is free and has the caret.
            await run("11. a turn running in another chat does not lock the box", async (name) => {
                await park();
                await pressChip(ids.c2);
                const yOpen = await polishWaitFor(h, `(${CHIPS})?.chips.find((c) => c.id === ${JSON.stringify(ids.c2)})?.open === true`, SHORT_MS);
                const n0 = (await asked()).length;
                await ask(QY);
                const sent = await polishWaitFor(h, `window.${FAKE_KEY}.asked.length === ${n0 + 1}`, SHORT_MS);
                const ask3 = (await asked())[n0] ?? null;
                const y = await newestId();
                await push(y, "answering", { answer: "" }, 0);
                await turnShows(y, `t.state === "answering"`);
                const lockedY = await box();

                await pressChip(ids.e);
                const eOpen = await polishWaitFor(h, `(${CHIPS})?.chips.find((c) => c.id === ${JSON.stringify(ids.e)})?.open === true`, SHORT_MS);
                await polishNap(300);
                const freeE = await box();
                const eTurns = await turns();
                await shot(h, "11-free");

                await pressChip(ids.c2);
                const yAgain = await polishWaitFor(h, `(${CHIPS})?.chips.find((c) => c.id === ${JSON.stringify(ids.c2)})?.open === true`, SHORT_MS);
                await polishNap(300);
                const lockedAgain = await box();
                const yTurns = await turns();
                await shot(h, "11-locked");

                await push(y, "done", { answer: "Held for now." });
                const unlocked = await polishWaitFor(h, `(() => { const b = ${BOX}; return b != null && b.disabled === false && b.focused === true; })()`, SHORT_MS);
                const freeY = await box();
                rec(
                    `${name}: a follow-up typed into the second passage's chat goes in by its id and runs, and its box is locked ("${LOCKED}", disabled); pressing the idle chat E's chip opens it with the box enabled ("${FOLLOW_UP}") and the caret in it while the other chat's turn still runs; pressing the running chat's chip locks the box again, with its ${yTurns.length} turns, the last answering; when that answer lands the box is free ("${FOLLOW_UP}") and has the caret`,
                    yOpen &&
                        sent &&
                        ask3?.chatid === ids.c2 &&
                        ask3.question === QY &&
                        lockedY?.disabled === true &&
                        lockedY.placeholder === LOCKED &&
                        eOpen &&
                        freeE?.disabled === false &&
                        freeE.placeholder === FOLLOW_UP &&
                        freeE.focused === true &&
                        eTurns.length === 2 &&
                        eTurns.every((t) => t.state === "done") &&
                        yAgain &&
                        lockedAgain?.disabled === true &&
                        lockedAgain.placeholder === LOCKED &&
                        yTurns.length === 2 &&
                        yTurns[1].state === "answering" &&
                        unlocked &&
                        freeY?.disabled === false &&
                        freeY.placeholder === FOLLOW_UP,
                    { yOpen, sent, ask3, lockedY, eOpen, freeE, eTurns: eTurns.map((t) => t.state), yAgain, lockedAgain, yTurns: yTurns.map((t) => t.state), unlocked, freeY }
                );
            });

            // 12. A sonnet answer given because the agent sleeps offers "Ask the whole session", under the answer and only on the
            // chat's last turn. Pressing it asks the same question in the same chat with engine "resumed" (no passage, nothing
            // typed into the agent), the new turn is drawn under the old one, the button is gone (the answer is no longer the
            // last), the head reads "resumed session", and the sonnet answer wears its own label with why on its tooltip.
            await run("12. an asleep answer offers the whole session", async (name) => {
                await park();
                await h.ev(`window.${FAKE_KEY}.next = { model: "sonnet", fallback: "asleep" }`);
                await askBtw(QW);
                ids.w = await newestChat();
                const w1 = await newestId();
                await push(w1, "answering", { answer: "" }, 0);
                await push(w1, "done", { answer: ANSWER_W1 });
                const w1Done = await turnShows(w1, `t.state === "done" && t.text === ${JSON.stringify(ANSWER_W1)}`);
                const offered = await turn(w1);
                const offeredHead = await head();
                const button = await h.ev(`(() => { const b = ${PANE}?.querySelector("[data-rail-ask-whole]"); return b == null ? null : { text: (b.textContent ?? "").trim(), disabled: b.disabled, count: ${PANE}.querySelectorAll("[data-rail-ask-whole]").length }; })()`);
                await shot(h, "12-offered");
                const sentBefore = await sentToAgent();
                const n0 = (await asked()).length;
                await mouse(h, await h.ev(centerOf(`${PANE}?.querySelector("[data-rail-ask-whole]")`)), "left");
                const sent = await polishWaitFor(h, `window.${FAKE_KEY}.asked.length === ${n0 + 1}`, SHORT_MS);
                const ask5 = (await asked())[n0] ?? null;
                const w2 = await newestId();
                const drawn = await turnShows(w2, `t.question === ${JSON.stringify(QW)}`);
                await park();
                const during = await turns();
                const duringHead = await head();
                const duringBox = await box();
                await shot(h, "12-resumed");
                await push(w2, "answering", { answer: "" }, 0);
                await push(w2, "done", { answer: ANSWER_W2 });
                const w2Done = await turnShows(w2, `t.state === "done" && t.text === ${JSON.stringify(ANSWER_W2)}`);
                const after = await turns();
                const afterHead = await head();
                const afterButtons = await h.ev(`${PANE}?.querySelectorAll("[data-rail-ask-whole]").length ?? 0`);
                const sentAfter = await sentToAgent();
                rec(
                    `${name} (offered): a /btw answered by sonnet because the agent sleeps shows exactly one "Ask the whole session" button under its answer, enabled, the head reads "sonnet" with the asleep reason on its tooltip, and the turn (the head's engine) wears no label`,
                    w1Done &&
                        offered?.buttons.join("|") === "Ask the whole session" &&
                        button?.text === "Ask the whole session" &&
                        button.disabled === false &&
                        button.count === 1 &&
                        offered.model === null &&
                        offeredHead.model === "sonnet" &&
                        offeredHead.why === ASLEEP_TIP,
                    { w1Done, offered, offeredHead, button }
                );
                rec(
                    `${name} (pressed): the press asks the same question (${JSON.stringify(QW)}) in the same chat by its id with engine "resumed", no passage, and sends the agent nothing; the new turn is drawn under the old one while the box is locked, the head reads "resumed session", the old answer wears its "sonnet" label with the asleep reason on its tooltip and no button, and when the new answer lands the chat has two turns and no button at all`,
                    sent &&
                        ask5?.chatid === ids.w &&
                        ask5.question === QW &&
                        ask5.engine === "resumed" &&
                        ask5.quote === undefined &&
                        ask5.btw === undefined &&
                        sentBefore === 0 &&
                        sentAfter === 0 &&
                        drawn &&
                        during.length === 2 &&
                        during[0].id === w1 &&
                        during[1].id === w2 &&
                        during[0].model === "sonnet" &&
                        during[0].modelTitle === ASLEEP_TIP &&
                        during[0].buttons.length === 0 &&
                        duringHead.model === "resumed session" &&
                        duringBox?.disabled === true &&
                        w2Done &&
                        after.length === 2 &&
                        after[1].text === ANSWER_W2 &&
                        after[1].model === null &&
                        afterHead.model === "resumed session" &&
                        afterButtons === 0,
                    { sent, ask5, sentBefore, sentAfter, drawn, during: during.map((t) => ({ id: t.id, model: t.model, buttons: t.buttons })), duringHead, duringBox, w2Done, after: after.map((t) => ({ id: t.id, model: t.model, buttons: t.buttons })), afterHead, afterButtons }
                );
            });

            // 13. Esc in the empty box is the way back to Chat: the caret goes to the agent's chat box and the Ask tab stays
            // where it is. With words in the box Esc is the box's own, so the words, the box's caret and the tab all stay.
            await run("13. Esc in the empty box goes back to Chat", async (name) => {
                const CHAT_FOCUSED = `(() => { const el = document.activeElement; const box = ${layerOf(A)}?.querySelector("[data-chat-input]"); return !!el && !!box && (el === box || box.contains(el)); })()`;
                await h.ev(`${PANE}?.querySelector("[data-rail-ask-input]")?.focus()`);
                await polishNap(150);
                const startBox = await box();
                const startChat = await h.ev(CHAT_FOCUSED);
                await h.cdp("Input.insertText", { text: WORD });
                await polishNap(150);
                const typedBox = await box();
                await key(h, KEYS.escape);
                const afterWords = { box: await box(), chat: await h.ev(CHAT_FOCUSED), tab: await h.ev(SELECTED_TAB) };
                // the box is emptied the way an edit empties it (step 1 does the same), so React's onChange sees it
                await h.ev(`(() => {
                    const el = ${PANE}?.querySelector("[data-rail-ask-input]");
                    if (!el) return false;
                    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(el, "");
                    el.dispatchEvent(new Event("input", { bubbles: true }));
                    return true;
                })()`);
                await polishNap(150);
                const emptied = await box();
                await key(h, KEYS.escape);
                const inChat = await polishWaitFor(h, CHAT_FOCUSED, SHORT_MS);
                const after = {
                    paneBox: await box(),
                    tab: await h.ev(SELECTED_TAB),
                    pane: await h.ev(`!!${PANE}`),
                    chips: await chips(),
                    store: await h.ev(STORE),
                    chatBoxText: await AC.agentPage(h, `const C = await mod("app/view/agents/chatinsert.ts"); return C.chatBoxText(${JSON.stringify(A)});`),
                };
                await shot(h, "13-esc");
                const nothingSent = (await sentToAgent()) === 0;
                rec(
                    `${name}: with the caret in the Ask box and the box empty, no passage staged (the caret is in the pane's box, not Chat's); with ${JSON.stringify(WORD)} typed Esc is the box's own (the word and the caret stay in the pane's box, the caret is not in Chat), and with the box emptied again Esc puts the caret in the agent's chat box; the Ask tab, its pane and the open chat stay as they were, the chat box has no text of its own put there, and the agent was sent nothing`,
                    startBox?.focused === true &&
                        startBox.value === "" &&
                        startChat === false &&
                        typedBox?.value === WORD &&
                        afterWords.box?.value === WORD &&
                        afterWords.box.focused === true &&
                        afterWords.chat === false &&
                        afterWords.tab === "ask" &&
                        emptied?.value === "" &&
                        inChat &&
                        after.paneBox?.focused === false &&
                        after.tab === "ask" &&
                        after.pane === true &&
                        after.chips?.chips.filter((c) => c.open).map((c) => c.id).join() === ids.w &&
                        Object.keys(after.store.pending).length === 0 &&
                        after.chatBoxText === "" &&
                        nothingSent,
                    { startBox, startChat, typedBox, afterWords, emptied, inChat, after, nothingSent }
                );
            });

            return steps;
        },

        async teardown(h, ctx) {
            const step = async (what, fn) => {
                try {
                    await fn();
                } catch (e) {
                    console.error(`rail-ask-side-chat teardown: ${what} failed: ${e?.message ?? e}`);
                }
            };
            await step("remove the fake's new-document script", async () => {
                if (ctx.fakeScriptId != null) await h.cdp("Page.removeScriptToEvaluateOnNewDocument", { identifier: ctx.fakeScriptId });
            });
            await step("remove the fake and forget the chats", () =>
                h.ev(`(() => { delete window.__sideChatFake; delete window.${FAKE_KEY}; window.__sideChatReset?.(); return true; })()`)
            );
            await step("remove the RPC mock", () => removeMock(h));
            await step("restore the roster", () => AC.restoreRoster(h));
            await step("close the fixture tab", () => closeTabs(h, ctx));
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
            if (ctx.dir) await step(`remove ${ctx.dir}`, () => rmSync(ctx.dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 }));
            await step("go home", () => h.goto("cockpit"));
        },
    };

    return [scenario];
}
