// The Ask tab of the Agent panel (docs/superpowers/specs/2026-12-08-ask-in-side-chat-design.md and
// 2026-12-15-btw-side-chat-design.md, canvas rail-ask-side-chat), one scenario:
//
//   rail-ask-side-chat: a fixture Claude agent on Chat whose rail shows the Ask tab, the side chats on the right rail. The
//   tab draws a tab per chat of the agent, oldest first, and shows one of them; the box at its foot adds to the chat shown,
//   or starts a new one in the New side chat tab, where a staged passage waits. The steps cover the pane: a
//   question about a passage starting its chat, sent with its quote, the answer arriving in pieces with "Answering · N s"
//   and the green dot on the tab while the person is on another rail tab (step 2), a follow-up landing in the same chat
//   and held by the limiter showing "Waiting for a slot" with no clock (3), an answered message with exactly one button
//   that puts the answer into the agent's chat box (4), a failed turn drawing the red line with no Retry and the box ready
//   (5), and the tab and its chat coming back after a page reload with the chats wavesrv answers the rail's read with, the
//   feed opening at its end (6). Step 1 is the way in, which comes first: a passage selected in Chat
//   gives the floating bar three buttons (↩ q, Copy c, Ask a) and the right-click menu an Ask privately item under Copy,
//   and the Ask button and the `a` key (with the rail folded away) open the Ask tab with the passage above the box and
//   the caret in it, writing no chat, and Esc is the way back out: with words in the box it is the box's own, with the box
//   empty it takes the passage back (and with no chat the tab with it). Step 4 also checks the pane's drawing against the
//   canvas (an icon on the insert button, a turn's quote in the full column) and step 5 the alert icon of the failed line.
//   Step 7: a second passage, asked from the right-click menu, is staged in the New side chat tab beside the earlier chat's
//   (a link to the earlier chat shows that chat and leaves the passage waiting), and its question starts a second chat in a
//   tab of its own. Step 8 folds a long passage. Step 9: ten tabs overflow the strip; tabs are opened by a press and by the
//   keyboard, closed by × and a middle click, reopened from the menu and from the empty new tab, and a /btw chat's first
//   question wears the /btw tag. Step 10 is who answered: the head names the shown chat's engine (sonnet with its fallback
//   on a tooltip, then "session fork"), a session fork shows "Answering · N s" and no streamed text or caret, and an answer
//   by another engine wears its own label. Step 10b: a fork that fails and falls back to sonnet shows sonnet waiting
//   ("Waiting for a slot", no clock of the fork's, the head naming sonnet with the fork's reason on its tooltip) until
//   sonnet starts and answers. Step 11: two chats run a question each at once, a third tab keeps its draft. Step 12: an
//   asleep fallback answer offers "Ask the whole session", whose press asks the same question again in the same chat with
//   engine "resumed". Step 12b: that press on an earlier chat, with a passage staged, asks into that chat
//   (no new chat, the passage still staged in the new tab, another chat's box free). Step 13: Esc in the empty box puts the caret in Chat's box (with
//   words typed it is the box's own).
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
import { waitDrawn } from "./drawn.mjs";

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
// the box's words: with a passage staged (a new chat), otherwise a follow-up into the newest chat, and while the newest
// chat runs a turn
const PLACEHOLDER = "Ask about this passage…";
const FOLLOW_UP = "Follow up…";
// Ask widens with File's grip (wideTabOf), so the pane opens at the remembered wide width, never Overview's 300px.
// The exact number depends on the window (clampWideWidth against wideWidthMax), so the steps only check it is wide.
const WIDE_MIN = 360;
const LOCKED = "Waiting for the answer…";
// "at the end of the scroll": within the pane's own NEAR_END_PX (railaskpane.tsx), since a label or a button opening under
// the last answer grows the feed after it was scrolled
const END_PX = 48;
// the /btw chats of step 9, enough of them (with step 7's two) that their tabs overflow the strip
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
// step 11: a follow-up typed while the scroll is parked at an earlier chat, which goes into the newest chat all the same
const QY = "and does the same hold for a pause under a minute";
// step 12's chat W, answered by sonnet because the agent sleeps, and what its question is asked again as
const QW = "what did the agent change in the runner so far";
const ANSWER_W1 = "From its recent turns: the cache TTL flag, and the runner now passes it on resume.";
const ANSWER_W2 = "From the whole session: the TTL flag, the resume path and two tests it added along the way.";
// step 12b's chat V, answered by sonnet because the agent sleeps like W, the chat U asked after it (so V is an earlier chat,
// in the middle of the scroll), and what V's question is asked again as
const QV = "which flag did the agent add to the runner";
const ANSWER_V1 = "From its recent turns: a --cache-ttl flag, passed on when the session resumes.";
const ANSWER_V2 = "From the whole session: --cache-ttl, set in the runner and read again on resume, with a test of its default.";
const QU = "and was that flag tested";
const ANSWER_U = "Not yet: only the flags passed to claude have a test.";

// --- page expressions -------------------------------------------------------------------------------------------------

const layerOf = (id) => `document.querySelector('[data-agent-chat="${id}"]')`;
const ASIDE = `document.querySelector('aside[aria-label="Agent details"]')`;
const TAB = `${ASIDE}?.querySelector('[data-rail-tab="ask"]')`;
const PANE = `${ASIDE}?.querySelector("[data-rail-ask]")`;
const ASIDE_WIDTH = `Math.round(${ASIDE}?.getBoundingClientRect().width ?? 0)`;
const TAB_SELECTED = `${TAB}?.getAttribute("aria-selected") === "true"`;
const TAB_DOT = `(${TAB}?.querySelector("[data-rail-tab-dot]")?.className ?? "").includes("bg-working")`;
const SELECTED_TAB = `${ASIDE}?.querySelector('[role="tab"][aria-selected="true"]')?.dataset.railTab ?? null`;

// The turns of the pane as drawn, every chat's, in the scroll's order (the oldest chat first, each chat's turns oldest first):
// the chat whose wrapper holds it, what each says (the quote, the question, the answer text), the /btw tag over the question,
// its state line, whether that line wears the green dot, the streaming caret, the failure line, the label of the engine that
// answered when it is not the head's (and its tooltip), and the buttons under it.
const TURNS = `(() => {
    const flat = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();
    return [...(${PANE}?.querySelectorAll("[data-rail-ask-turn]") ?? [])].map((t) => {
        const state = t.querySelector("[data-rail-ask-state]");
        const error = t.querySelector("[data-rail-ask-error]");
        const model = t.querySelector("[data-rail-ask-turn-model]");
        return {
            id: t.getAttribute("data-rail-ask-turn"),
            chat: t.closest("[data-rail-ask-chat]")?.getAttribute("data-rail-ask-chat") ?? null,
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
// the turns of one chat of the scroll
const turnsOf = (chatId) => `(${TURNS}).filter((t) => t.chat === ${JSON.stringify(chatId)})`;
// The feed as drawn: the one chat whose tab is shown (none in the New side chat tab). The chat's wrapper: its id, how many turns it
// holds, its first question (what Chat's link names it by), whether the /btw tag is over that question, whether a rule is
// drawn above it (every wrapper but the first), where its top stands against the feed's own top edge, and whether its first
// question is wholly in the feed's view. And how far the feed is scrolled, whether it scrolls vertically, whether it has
// anything to scroll to, and whether it overflows sideways (it must not).
const FEED = `(() => {
    const flat = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();
    const feed = ${PANE}?.querySelector("[data-rail-ask-feed]");
    if (!feed) return null;
    const f = feed.getBoundingClientRect();
    const style = getComputedStyle(feed);
    return {
        scrollTop: Math.round(feed.scrollTop),
        fromEnd: Math.round(feed.scrollHeight - feed.scrollTop - feed.clientHeight),
        overflows: feed.scrollHeight > feed.clientHeight + 1,
        sideways: feed.scrollWidth > feed.clientWidth + 1,
        scrollsY: style.overflowY === "auto" || style.overflowY === "scroll",
        // the strip over the feed (none while the agent has no chat): each tab's chat id ("new" for the New side chat tab), its
        // words, whether it is the one shown, its green dot and its ×, and whether the strip offers the menu of every chat
        tabs: [...${PANE}.querySelectorAll("[data-rail-ask-tab]")].map((t) => ({
            id: t.getAttribute("data-rail-ask-tab"),
            text: flat(t),
            on: t.querySelector('[role="tab"]')?.getAttribute("aria-selected") === "true",
            dot: !!t.querySelector("[data-rail-ask-tab-dot]"),
            close: !!t.querySelector("[data-rail-ask-tab-close]"),
        })),
        all: !!${PANE}.querySelector("[data-rail-ask-all]"),
        chats: [...feed.querySelectorAll("[data-rail-ask-chat]")].map((w) => {
            const q = w.querySelector("[data-rail-ask-question]");
            const qr = q?.getBoundingClientRect();
            return {
                id: w.getAttribute("data-rail-ask-chat"),
                turns: w.querySelectorAll("[data-rail-ask-turn]").length,
                first: flat(q),
                btw: !!w.querySelector("[data-rail-ask-btw]"),
                rule: parseFloat(getComputedStyle(w).borderTopWidth) > 0,
                top: Math.round(w.getBoundingClientRect().top - f.top),
                shown: !!qr && qr.top >= f.top - 1 && qr.bottom <= f.bottom + 1,
            };
        }),
    };
})()`;
// the head's line: the newest chat's engine (its latest message's), with why sonnet answered on its tooltip; null model while
// the block has no chat
const HEAD = `(() => {
    const m = ${PANE}?.querySelector("[data-rail-ask-model]");
    const head = ${PANE}?.querySelector("[data-rail-ask-head]");
    return {
        model: m ? (m.textContent ?? "").trim() : null,
        why: m?.getAttribute("title") ?? null,
        note: (head?.textContent ?? "").includes("Nothing is sent to the agent"),
    };
})()`;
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
// the quote and, for waitDrawn's `still`, its box and its body's (rounded to 0.1 px): the fold opens and closes on a height
// spring run by JS frames, which getAnimations cannot see. It never throws
const QUOTE_EL = `${PANE}?.querySelector("[data-rail-ask-quote]")`;
const QUOTE_STILL = `(() => {
    const q = ${QUOTE_EL};
    const px = (el) => (el == null ? null : Math.round(el.getBoundingClientRect().height * 10) / 10);
    return [px(q), px(q?.querySelector("[data-rail-ask-quote-body]"))];
})()`;

const QUOTE_ABOVE_BOX = `(() => {
    const el = ${PANE}?.querySelector("[data-rail-ask-quote]");
    return el == null ? null : (el.textContent ?? "").replace(/\\s+/g, " ").trim();
})()`;
// where the staged passage stands: outside the scroll, under it and wholly above the box
const QUOTE_PLACE = `(() => {
    const q = ${PANE}?.querySelector("[data-rail-ask-quote]");
    const feed = ${PANE}?.querySelector("[data-rail-ask-feed]");
    const box = ${PANE}?.querySelector("[data-rail-ask-input]");
    if (!q || !feed || !box) return null;
    const qr = q.getBoundingClientRect();
    return {
        outsideFeed: !feed.contains(q),
        belowFeed: qr.top >= feed.getBoundingClientRect().bottom - 1,
        aboveBox: qr.bottom <= box.getBoundingClientRect().top + 1,
    };
})()`;
// whether the pane draws its empty-scroll line (a passage staged and no chat yet)
const EMPTY_LINE = `!!${PANE}?.querySelector("[data-rail-ask-empty]")`;
// the "Ask the whole session" buttons of the pane: how many, and which chat's wrapper each is in
const WHOLE_BUTTONS = `[...(${PANE}?.querySelectorAll("[data-rail-ask-whole]") ?? [])].map((b) => b.closest("[data-rail-ask-chat]")?.getAttribute("data-rail-ask-chat") ?? null)`;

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
            // Ask is a wide tab (wideTabOf), so the rail widens from Overview's 300px when it opens on Ask: a measure
            // taken right after a click can catch it mid-way. Read until it stops moving.
            // The page has to draw it: two equal reads 40 ms apart are also what a window that draws nothing gives, so the
            // wait is for frames, and for the width to be the same on the last three of them.
            const width = async () => {
                await waitDrawn(h, ASIDE, ASIDE_WIDTH);
                return h.ev(ASIDE_WIDTH);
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
            // the chats the steps name, as the fake made them: c1 the passage's, c2 the second passage's, e, f, w, v and u step
            // 10's, 10b's, 12's and 12b's (v the chat whose whole-session press is tested, u the chat asked after it)
            const ids = { c1: null, c2: null, e: null, f: null, w: null, v: null, u: null };
            const scroll = () => h.ev(FEED);
            const turnsIn = (chatId) => h.ev(turnsOf(chatId));
            const head = () => h.ev(HEAD);
            // the app's tip host borrows a title while the pointer rests on its element: the pointer goes to a corner before a
            // step reads one
            const park = () => h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: 4, y: 4 });
            // the whole of Chat's link: showSideChat, which also opens the Ask tab and takes the caret on the next frame
            const showChat = (id) =>
                AC.agentPage(h, `const S = await mod("app/view/agents/sidechatstore.ts"); S.showSideChat(${JSON.stringify(A)}, ${JSON.stringify(B)}, ${JSON.stringify(id)}); return true;`);
            // a press on a tab of the strip ("new" for the New side chat tab), and true once that tab is the one shown
            const tabShown = (id) => polishWaitFor(h, `(${FEED})?.tabs.find((t) => t.id === ${JSON.stringify(id)})?.on === true`, SHORT_MS);
            async function pressTab(id) {
                await h.ev(`${PANE}?.querySelector('[data-rail-ask-tab="${id}"]')?.scrollIntoView({ block: "nearest", inline: "center" })`);
                await polishNap(150);
                await mouse(h, await h.ev(centerOf(`${PANE}?.querySelector('[data-rail-ask-tab="${id}"] [role="tab"]')`)), "left");
                return tabShown(id);
            }
            const tabIds = (s) => (s?.tabs ?? []).map((t) => t.id).join();
            const onId = (s) => s?.tabs.find((t) => t.on)?.id ?? null;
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
                    `${name} (the menu): right-clicking the selection lists Reply, Copy, Copy as markdown, Ask privately, Add to words, Save as idea, Save for later, Add note in that order, Ask privately wearing the a accel`,
                    menuUp &&
                        JSON.stringify(menu.items) === JSON.stringify(["Reply", "Copy", "Copy as markdown", "Ask privately", "Add to words", "Save as idea", "Save for later", "Add note"]) &&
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
                    scroll: await scroll(),
                    empty: await h.ev(EMPTY_LINE),
                    place: await h.ev(QUOTE_PLACE),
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
                    scroll: await scroll(),
                    empty: await h.ev(EMPTY_LINE),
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

                // the person goes to another rail tab: the tab wears the green dot, and the answer keeps arriving; the open
                // panel keeps Ask's width on Overview (holdRailWidth: a tab switch never makes it narrower)
                const widthAsk = await width();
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
                    `${name} (staged): with no question asked the strip has no Ask tab; once the passage is staged and openRailAsk ran, the Ask tab is selected, the pane shows the passage above its box (${JSON.stringify(PASSAGE.slice(0, 24))}…), under a scroll that holds no chat yet and says so, and the caret is in the box, empty and enabled, and the rail is at its wide width`,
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
                        // a passage and no chat yet: the scroll holds no chat and says what to do, the passage stands under it
                        // and above the box, no engine in the head, only its one-line note
                        staged.scroll?.chats.length === 0 &&
                        staged.empty === true &&
                        staged.place?.outsideFeed === true &&
                        staged.place.belowFeed === true &&
                        staged.place.aboveBox === true &&
                        staged.head?.model === null &&
                        staged.head.note === true,
                    { ready, noTabYet, opened, staged }
                );
                rec(
                    `${name} (sent): Enter sends the question once, with the passage as its quote and the agent's own turns as they are now (the person's ${JSON.stringify(REQUEST)} and the agent's reply), asking no chat by id (the passage makes it a new one, and it is no /btw); the passage leaves the box, the turn draws the quote and the question, and the scroll holds that one chat (its first question the one asked, no rule above it, no empty-scroll line), open`,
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
                        afterSend.scroll?.chats.length === 1 &&
                        afterSend.scroll.chats[0].id === ids.c1 &&
                        afterSend.scroll.chats[0].first === Q1 &&
                        afterSend.scroll.chats[0].turns === 1 &&
                        afterSend.scroll.chats[0].btw === false &&
                        afterSend.scroll.chats[0].rule === false &&
                        afterSend.scroll.fromEnd <= END_PX &&
                        afterSend.empty === false &&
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
                    `${name} (on another tab): on Overview the Ask tab wears the green dot, the pane is gone and the rail keeps Ask's width (a tab switch never narrows it); the answer went on arriving meanwhile, so coming back shows the second piece, then the third, and a done turn has no state line, no caret and no dot on the tab`,
                    away &&
                        dotAway === true &&
                        widthAsk >= WIDE_MIN &&
                        Math.abs(widthAway - widthAsk) <= 2 &&
                        back &&
                        second &&
                        third &&
                        done &&
                        dotGone &&
                        Math.abs(widthBack - widthAsk) <= 2,
                    { away, dotAway, widthAsk, widthAway, back, second, third, done, dotGone, widthBack }
                );
            });

            // 3. A follow-up lands in the newest chat (no passage is staged, so it asks the chat by id and no new chat starts),
            // and a slot is not free: the limiter holds it, and the turn says "Waiting for a slot" with no clock and no dot,
            // instead of seconds that stand still; the box stays locked. Then it gets its slot and answers.
            await run("3. a follow-up waits for a slot in the newest chat", async (name) => {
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
                const after = { scroll: await scroll(), turns: await turns(), box: await box() };
                rec(
                    `${name}: the second question goes out with no quote (none was staged) into the newest chat (its id), its turn reads exactly "Waiting for a slot" with no seconds, no green dot and no caret, and still does a second later; the box is locked ("${LOCKED}"); when the call starts and ends the turn answers, in the same chat: one chat still in the scroll, holding two turns, and the box says "${FOLLOW_UP}"`,
                    sent &&
                        ask2?.question === Q2 &&
                        ask2.quote === undefined &&
                        ask2.chatid === ids.c1 &&
                        joined === ids.c1 &&
                        after.scroll?.chats.length === 1 &&
                        after.scroll.chats[0].id === ids.c1 &&
                        after.scroll.chats[0].turns === 2 &&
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
            // agent and draws the chat that answer carries, in the scroll, and the Ask tab is back, the scroll open at its end.
            // (The fake stands for wavesrv here, so what this shows is the rail's own read and what it draws from it; that a
            // chat outlives a restart is the store's Go tests.) The fake is installed on the new document before the app runs,
            // so the rail's first read is the one it answers.
            await run("6. the tab and its chat after a reload", async (name) => {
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
                const afterScroll = await scroll();
                const afterHead = await head();
                await shot(h, "6-reload");
                rec(
                    `${name}: after the reload the rail asked SideChatList once for this agent's block (${B.slice(0, 8)}…), the Ask tab is in the strip (the panel is back on Overview, which the read does not change), and opening it draws the chat's three turns as they were: ${before.map((m) => m.state).join(", ")}, with their questions, the answers and the failure line, at the rail's wide width, as the one chat of the scroll (its first question the one asked), the scroll open at its end, with sonnet in the head`,
                    reloaded &&
                        tab &&
                        Array.isArray(read) &&
                        read.length >= 1 &&
                        read.every((d) => d.blockid === B) &&
                        onOverview === "overview" &&
                        Math.abs(w0 - 300) <= 2 &&
                        shown &&
                        drawn &&
                        afterScroll?.chats.length === 1 &&
                        afterScroll.chats[0].id === ids.c1 &&
                        afterScroll.chats[0].first === Q1 &&
                        afterScroll.chats[0].turns === before.length &&
                        afterScroll.fromEnd <= END_PX &&
                        afterHead?.model === "sonnet" &&
                        all.map((t) => t.id).join() === before.map((m) => m.id).join() &&
                        all.map((t) => t.state).join() === before.map((m) => m.state).join() &&
                        all.map((t) => t.question).join("|") === before.map((m) => m.question).join("|") &&
                        all[0]?.quote === PASSAGE &&
                        all[0]?.text === ANSWER_1 &&
                        all[1]?.text === ANSWER_2 &&
                        all[2]?.error === FAILED_LINE &&
                        w >= WIDE_MIN,
                    { reloaded, tab, lists: read?.length ?? null, onOverview, w0, shown, drawn, before, all, w, afterScroll, afterHead }
                );
            });

            // 7. A second passage starts a second chat, in a tab of its own. After the reload the Ask pane holds step 6's chat; a
            // second passage of Chat's reply, asked from the right-click menu, opens the New side chat tab beside it with the
            // passage staged above the box (nothing is made until a question is sent: the store still holds one chat). A link to
            // the first chat pressed meanwhile (showSideChat, what Chat's link calls) shows that chat's tab, its box asking a
            // follow-up, and the passage waits in the new tab. The question sent there starts a second chat: the new tab becomes
            // its tab, shown. A link to the first chat shows its three turns again, and the tabs survive a trip to Overview.
            await run("7. a second passage starts a second chat in its own tab", async (name) => {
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
                    turns: (await turns()).map((t) => t.id),
                    empty: await h.ev(EMPTY_LINE),
                    place: await h.ev(QUOTE_PLACE),
                    scroll: await scroll(),
                    head: await head(),
                    menuGone: await h.ev(`document.querySelector("[data-context-menu]") == null`),
                    selected: await h.ev(SELECTED_TEXT),
                };
                await shot(h, "7-staged");

                // a link to the first chat pressed with the passage staged (Chat's own link is showSideChat): its tab is
                // shown, and the passage waits in the new tab
                await showChat(ids.c1);
                await polishNap(500);
                const afterLink = {
                    quote: await h.ev(QUOTE_ABOVE_BOX),
                    box: await box(),
                    store: await h.ev(STORE),
                    scroll: await scroll(),
                    empty: await h.ev(EMPTY_LINE),
                };

                const newShown = await pressTab("new");
                await polishNap(300);
                const backInNew = { quote: await h.ev(QUOTE_ABOVE_BOX), box: await box() };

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
                const after = await turnsIn(ids.c2);
                // the new tab folds away as the chat's opens: read the strip once it has
                await polishNap(600);
                const atEnd = await polishWaitFor(h, `(${FEED})?.fromEnd <= ${END_PX}`, SHORT_MS);
                const storeAfter = await h.ev(STORE);
                const scrollAfter = await scroll();
                const firstAfter = await turnsIn(ids.c1);
                const panes = await h.ev(
                    `({ panes: document.querySelectorAll("[data-rail-ask]").length, feeds: document.querySelectorAll("[data-rail-ask-feed]").length, tabs: ${ASIDE}?.querySelectorAll('[data-rail-tab="ask"]').length ?? 0 })`
                );
                await shot(h, "7-second-chat");

                // a link to the first chat, now that no passage is staged: its tab is shown with its turns, the caret in its box
                await park();
                await showChat(ids.c1);
                const linked = await tabShown(ids.c1);
                await polishNap(300);
                const linkedScroll = await scroll();
                const linkedTurns = await turns();
                const linkedBox = await box();
                const linkedStore = await h.ev(STORE);
                await shot(h, "7-first-chat");

                // the tab is still there after switching to Overview and back, the scroll with it
                await h.ev(`${ASIDE}?.querySelector('[data-rail-tab="overview"]')?.click()`);
                const away = await polishWaitFor(h, `!${PANE} && !!${TAB}`, SHORT_MS);
                await h.ev(`${TAB}?.click()`);
                const back = await polishWaitFor(h, `!!${PANE} && (${TAB_SELECTED}) && (${TURNS}).length === ${before.length}`, SHORT_MS);
                const again = await turns();
                const w = await width();
                const againScroll = await scroll();

                const idsOf = (list) => list.map((c) => c.id).join();
                const firstIds = before.map((m) => m.id).join();
                rec(
                    `${name} (staged): the second passage (${JSON.stringify(PASSAGE_2)}) asked from the right-click menu closes the menu, clears the selection and is staged above the box of the New side chat tab, which stands after the first chat's and is shown, with the caret in the box (it asks "${PLACEHOLDER}") and no engine in the head; the store still holds its one chat of ${before.length} messages; a link to the first chat pressed meanwhile (showSideChat) shows that chat's tab, its box asking "${FOLLOW_UP}" with no passage over it, while the passage waits in the new tab, where a press shows it again`,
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
                        afterMenu.turns.length === 0 &&
                        afterMenu.empty === true &&
                        afterMenu.place?.outsideFeed === true &&
                        afterMenu.place.belowFeed === true &&
                        afterMenu.place.aboveBox === true &&
                        afterMenu.scroll?.chats.length === 0 &&
                        tabIds(afterMenu.scroll) === `${ids.c1},new` &&
                        onId(afterMenu.scroll) === "new" &&
                        afterMenu.head?.model === null &&
                        idsOf(afterMenu.store.chats[B] ?? []) === ids.c1 &&
                        afterMenu.store.chats[B][0].n === before.length &&
                        afterMenu.store.pending?.[B] === PASSAGE_2 &&
                        afterLink.store.open[B] === ids.c1 &&
                        afterLink.store.pending?.[B] === PASSAGE_2 &&
                        afterLink.quote === null &&
                        afterLink.box?.placeholder === FOLLOW_UP &&
                        afterLink.box.focused === true &&
                        afterLink.empty === false &&
                        afterLink.scroll?.chats.length === 1 &&
                        afterLink.scroll.chats[0].id === ids.c1 &&
                        tabIds(afterLink.scroll) === `${ids.c1},new` &&
                        onId(afterLink.scroll) === ids.c1 &&
                        newShown &&
                        backInNew.quote === PASSAGE_2 &&
                        backInNew.box?.placeholder === PLACEHOLDER &&
                        backInNew.box.focused === true,
                    { chatUp, before, storeBefore, sel, menuUp, staged, afterMenu, afterLink, newShown, backInNew }
                );
                rec(
                    `${name} (sent): the question goes out for this block with the second passage as its quote and no chat named (a new one, no /btw); the new tab gives way to the new chat's, shown after the first's, its one turn under its own quote, answered, and the passage is gone from the box; the feed draws that chat alone, at its end with its question in view; the store holds two chats, the first still of ${before.length} messages; there is one pane, one feed and one Ask tab`,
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
                        firstAfter.length === 0 &&
                        tabIds(scrollAfter) === `${ids.c1},${ids.c2}` &&
                        onId(scrollAfter) === ids.c2 &&
                        scrollAfter.tabs[0].text === Q1 &&
                        scrollAfter.tabs[1].text === Q4 &&
                        idsOf(scrollAfter.chats) === ids.c2 &&
                        scrollAfter.chats[0].turns === 1 &&
                        atEnd &&
                        scrollAfter.chats[0].shown === true &&
                        scrollAfter.sideways === false &&
                        idsOf(storeAfter.chats[B] ?? []) === `${ids.c2},${ids.c1}` &&
                        storeAfter.chats[B][0].n === 1 &&
                        storeAfter.chats[B][1].n === before.length &&
                        storeAfter.open[B] === ids.c2 &&
                        Object.keys(storeAfter.pending).length === 0 &&
                        panes?.panes === 1 &&
                        panes.feeds === 1 &&
                        panes.tabs === 1,
                    { sent, ask4, drawn, done, after: after.map((t) => ({ id: t.id, state: t.state, quote: t.quote })), scrollAfter, storeAfter, panes }
                );
                rec(
                    `${name} (the first chat's link): pressing the link to the first chat shows its tab with its ${before.length} turns alone in the feed, the caret in the box asking "${FOLLOW_UP}", and the store's open chat is the first; on Overview the Ask tab is still in the strip, and coming back to it shows the same tab, its turns and both tabs, at the rail's wide width`,
                    linked &&
                        linkedTurns.map((t) => t.id).join() === firstIds &&
                        idsOf(linkedScroll?.chats ?? []) === ids.c1 &&
                        tabIds(linkedScroll) === `${ids.c1},${ids.c2}` &&
                        linkedBox?.focused === true &&
                        linkedBox.disabled === false &&
                        linkedBox.placeholder === FOLLOW_UP &&
                        linkedStore.open[B] === ids.c1 &&
                        away &&
                        back &&
                        again.map((t) => t.id).join() === firstIds &&
                        tabIds(againScroll) === `${ids.c1},${ids.c2}` &&
                        onId(againScroll) === ids.c1 &&
                        w >= WIDE_MIN,
                    { linked, linkedScroll, linkedTurns: linkedTurns.map((t) => ({ id: t.id, chat: t.chat, state: t.state })), linkedBox, linkedStore, away, back, again: again.map((t) => ({ id: t.id, state: t.state })), againScroll, w }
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
                await waitDrawn(h, QUOTE_EL, QUOTE_STILL);
                const open = await h.ev(QUOTE_FOLD);
                await shot(h, "8-open");
                await press();
                await polishNap(600);
                await waitDrawn(h, QUOTE_EL, QUOTE_STILL);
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

            // 9. Enough chats fill the strip. Eight /btw chats, each asked the way a composer asks one, join step 7's two: ten tabs,
            // oldest first, the newest shown and kept in view, the strip scrolling sideways (the pane does not) with the ⌄ menu
            // beside it. A press on a tab shows its chat; the arrow keys move between tabs and Enter shows one. The × closes the
            // tab shown and the next one is shown; a middle click closes a tab that is not shown; both chats are kept: the menu
            // lists them under Closed, and choosing one brings its tab back where it was. The + opens the New side chat tab,
            // empty, its box asking a question; it closes like any tab. With every tab closed the new tab is all there is, with
            // no ×, and it offers to reopen the chat closed last. A /btw chat's first question wears the /btw tag.
            await run("9. many chats are tabs that open, close and come back", async (name) => {
                await park();
                for (const q of BTWS) await askBtw(q);
                await h.ev(SETTLE);
                const total = 2 + BTWS.length;
                const grown = await polishWaitFor(h, `(${FEED})?.tabs.length === ${total}`, SHORT_MS);
                const free = await polishWaitFor(h, `(() => { const b = ${BOX}; return b != null && b.disabled === false && b.focused === true; })()`, SHORT_MS);
                await polishNap(900);
                // the fake keeps its chats newest first, as the store does; the strip draws them the other way round
                const oldestFirst = (await h.ev(`window.${FAKE_KEY}.chats.map((c) => c.id)`)).slice().reverse();
                const newestChatId = oldestFirst[oldestFirst.length - 1];
                const STRIP = `(() => {
                    const strip = ${PANE}?.querySelector('[role="tablist"]');
                    const on = strip?.querySelector('[aria-selected="true"]')?.parentElement;
                    if (!strip || !on) return null;
                    const s = strip.getBoundingClientRect();
                    const o = on.getBoundingClientRect();
                    return {
                        overflows: strip.scrollWidth > strip.clientWidth + 1,
                        inView: o.left >= s.left - 1 && o.right <= s.right + 1,
                        inPane: ${PANE}.querySelector("[data-rail-ask-new]").getBoundingClientRect().right <= ${PANE}.getBoundingClientRect().right + 1,
                        minWidth: Math.min(...[...strip.querySelectorAll("[data-rail-ask-tab]")].map((t) => Math.round(t.getBoundingClientRect().width))),
                    };
                })()`;
                // The tabs' widths are on a spring and the strip is scrolled in onAnimationComplete, so the STRIP read is taken
                // once the page has drawn it and it holds still. A throw in it reads as null here: the read below throws as it did.
                await waitDrawn(
                    h,
                    `${PANE}?.querySelector('[role="tablist"]')`,
                    `(() => { try { return ${STRIP}; } catch { return null; } })()`
                );
                const tabEl = (id, inner) => `${PANE}?.querySelector('[data-rail-ask-tab="${id}"] ${inner}')`;
                const end = await scroll();
                const endStrip = await h.ev(STRIP);
                const endTurns = await turnsIn(newestChatId);
                const endStore = await h.ev(STORE);
                await shot(h, "9-strip");

                // a press on the second chat's tab, then the arrow keys from it: the next tab takes the focus, and Enter shows it
                const pressed = await pressTab(ids.c2);
                await polishNap(400);
                const second = await scroll();
                const secondBox = await box();
                await h.ev(`${tabEl(ids.c2, '[role="tab"]')}?.focus()`);
                await key(h, { key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 });
                await polishNap(150);
                const arrowTo = await h.ev(`document.activeElement?.closest("[data-rail-ask-tab]")?.getAttribute("data-rail-ask-tab") ?? null`);
                const arrowShows = onId(await scroll());
                await key(h, { ...KEYS.enter, text: "\r" });
                const entered = await tabShown(oldestFirst[2]);
                await polishNap(200);
                const enteredBox = await box();
                await pressTab(ids.c2);
                await polishNap(300);

                // the × of the tab shown, and a middle click on one that is not
                await mouse(h, await h.ev(centerOf(tabEl(ids.c2, "[data-rail-ask-tab-close]"))), "left");
                const closedOne = await polishWaitFor(h, `(${FEED})?.tabs.length === ${total - 1}`, SHORT_MS);
                const afterClose = await scroll();
                await h.ev(`${tabEl(ids.c1, '[role="tab"]')}?.scrollIntoView({ block: "nearest", inline: "center" })`);
                await polishNap(200);
                const mid = await h.ev(centerOf(tabEl(ids.c1, '[role="tab"]')));
                for (const type of ["mousePressed", "mouseReleased"]) {
                    await h.cdp("Input.dispatchMouseEvent", { type, x: Math.round(mid?.x ?? 0), y: Math.round(mid?.y ?? 0), button: "middle", buttons: type === "mousePressed" ? 4 : 0, clickCount: 1 });
                }
                const closedTwo = await polishWaitFor(h, `(${FEED})?.tabs.length === ${total - 2}`, SHORT_MS);
                const afterMiddle = await scroll();
                const storeClosed = await h.ev(STORE);

                // the menu lists every chat, and choosing a closed one brings its tab back where it was
                await mouse(h, await h.ev(centerOf(`${PANE}?.querySelector("[data-rail-ask-all]")`)), "left");
                const menuUp = await polishWaitFor(h, `document.querySelectorAll("[data-rail-ask-menu-chat]").length === ${total}`, SHORT_MS);
                await polishNap(300);
                const menuText = await h.ev(`document.querySelector("[data-context-menu]")?.textContent ?? ""`);
                await shot(h, "9-menu");
                await mouse(h, await h.ev(centerOf(`document.querySelector('[data-rail-ask-menu-chat="${ids.c2}"]')`)), "left");
                const reopened = await tabShown(ids.c2);
                await polishNap(600);
                const afterMenu = await scroll();

                // the +: an empty tab of its own, and its ×
                await mouse(h, await h.ev(centerOf(`${PANE}?.querySelector("[data-rail-ask-new]")`)), "left");
                const newUp = await tabShown("new");
                await polishNap(600);
                const fresh = { scroll: await scroll(), box: await box(), none: await h.ev(`!!${PANE}?.querySelector("[data-rail-ask-none]")`), head: await head() };
                await shot(h, "9-new");
                await mouse(h, await h.ev(centerOf(tabEl("new", "[data-rail-ask-tab-close]"))), "left");
                const newGone = await polishWaitFor(h, `(${FEED})?.tabs.some((t) => t.id === "new") === false`, SHORT_MS);
                const afterNew = await scroll();
                await park();

                // the new tab's width on every frame: opened and closed at rest, then + × + × 100 ms apart, each cutting the last short
                await polishNap(600);
                const moved = await h.ev(`(async () => {
                    const at = (sel) => ${PANE}?.querySelector(sel);
                    const nap = (ms) => new Promise((done) => setTimeout(done, ms));
                    const open = () => at("[data-rail-ask-new]").click();
                    const close = () => at('[data-rail-ask-tab="new"] [data-rail-ask-tab-close]')?.click();
                    let widths = [];
                    let on = true;
                    const tick = () => {
                        widths.push(Math.round(at('[data-rail-ask-tab="new"]')?.getBoundingClientRect().width ?? 0));
                        if (on) requestAnimationFrame(tick);
                    };
                    requestAnimationFrame(tick);
                    open();
                    await nap(900);
                    const opening = widths;
                    widths = [];
                    close();
                    await nap(900);
                    const closing = widths;
                    for (const press of [open, close, open, close]) {
                        press();
                        await nap(100);
                    }
                    await nap(1000);
                    on = false;
                    const full = opening.at(-1);
                    const between = (list) => new Set(list.filter((w) => w > 2 && w < full - 2)).size;
                    return {
                        full,
                        openSteps: between(opening),
                        closeSteps: between(closing),
                        closedTo: closing.at(-1),
                        opening: [...new Set(opening)].slice(0, 40),
                        left: [...${PANE}.querySelectorAll("[data-rail-ask-tab]")].map((t) => [t.getAttribute("data-rail-ask-tab"), Math.round(t.getBoundingClientRect().width), getComputedStyle(t).opacity]),
                    };
                })()`);

                // every tab closed, as the store closes one: the new tab alone, and the way back to the chat closed last
                await AC.agentPage(
                    h,
                    `const S = await mod("app/view/agents/sidechatstore.ts");
                    for (const id of ${JSON.stringify(oldestFirst.filter((id) => id !== ids.c1))}) S.closeSideChat(${JSON.stringify(B)}, id);
                    return true;`
                );
                await polishWaitFor(h, `(${FEED})?.tabs.length === 1`, SHORT_MS);
                await polishNap(500);
                const bare = await scroll();
                const reopenText = await h.ev(`${PANE}?.querySelector("[data-rail-ask-reopen]")?.textContent ?? ""`);
                await shot(h, "9-all-closed");
                await mouse(h, await h.ev(centerOf(`${PANE}?.querySelector("[data-rail-ask-reopen]")`)), "left");
                const backOne = await tabShown(newestChatId);
                await park();
                // and the rest, for the steps after this one
                await AC.agentPage(
                    h,
                    `const S = await mod("app/view/agents/sidechatstore.ts");
                    for (const id of ${JSON.stringify(oldestFirst)}) S.openSideChat(${JSON.stringify(B)}, id);
                    return true;`
                );
                await polishWaitFor(h, `(${FEED})?.tabs.length === ${total}`, SHORT_MS);
                await polishNap(600);
                const restored = await scroll();
                const texts = [Q1, Q4, ...BTWS];
                rec(
                    `${name} (the strip): ${total} tabs, oldest first, each named by its chat's first question, the newest shown and whole in view with its one /btw question tagged in the feed; only the shown tab has a ×; the strip scrolls sideways, no tab is narrower than 95px, the + stays inside the pane, the feed does not scroll sideways, and the menu button is there`,
                    grown &&
                        free &&
                        tabIds(end) === oldestFirst.join() &&
                        end.tabs.map((t) => t.text).join("|") === texts.join("|") &&
                        onId(end) === newestChatId &&
                        end.tabs.filter((t) => t.close).map((t) => t.id).join() === newestChatId &&
                        end.chats.length === 1 &&
                        end.chats[0].id === newestChatId &&
                        end.chats[0].btw === true &&
                        end.sideways === false &&
                        end.all === true &&
                        endStrip?.overflows === true &&
                        endStrip.inView === true &&
                        endStrip.inPane === true &&
                        endStrip.minWidth >= 95 &&
                        endTurns.length === 1 &&
                        endTurns[0].tag === "/btw" &&
                        endStore.open[B] === newestChatId,
                    { grown, free, end, endStrip, endTurns, endStore, oldestFirst }
                );
                rec(
                    `${name} (opening): a press on the second chat's tab shows that chat alone, the caret in its box; ArrowRight moves the focus to the next tab and shows nothing by itself, Enter shows it and puts the caret in the box`,
                    pressed &&
                        onId(second) === ids.c2 &&
                        second.chats.map((c) => c.id).join() === ids.c2 &&
                        secondBox?.focused === true &&
                        secondBox.placeholder === FOLLOW_UP &&
                        arrowTo === oldestFirst[2] &&
                        arrowShows === ids.c2 &&
                        entered &&
                        enteredBox?.focused === true,
                    { pressed, second, secondBox, arrowTo, arrowShows, entered, enteredBox }
                );
                rec(
                    `${name} (closing): the × closes the second chat's tab and shows the one after it; a middle click closes the first chat's tab and leaves the one shown; the store still holds all ${total} chats; the menu lists them all, two under Closed, and choosing the second brings its tab back, shown, in its place`,
                    closedOne &&
                        onId(afterClose) === oldestFirst[2] &&
                        closedTwo &&
                        onId(afterMiddle) === oldestFirst[2] &&
                        tabIds(afterMiddle) === oldestFirst.slice(2).join() &&
                        storeClosed.chats[B]?.length === total &&
                        menuUp &&
                        menuText.includes("Closed") &&
                        reopened &&
                        tabIds(afterMenu) === oldestFirst.slice(1).join(),
                    { closedOne, afterClose, closedTwo, afterMiddle, menuUp, menuText, reopened, afterMenu }
                );
                rec(
                    `${name} (the motion): the new tab widens in from nothing and narrows out through widths between (${moved?.openSteps} and ${moved?.closeSteps} seen), never in one frame; + × + × pressed 100 ms apart leave no new tab behind and every other tab at its full width and opacity`,
                    moved?.full >= 95 &&
                        moved.openSteps >= 3 &&
                        moved.closeSteps >= 3 &&
                        moved.closedTo === 0 &&
                        moved.left.length === total - 1 &&
                        moved.left.every(([id, w, o]) => id !== "new" && w >= 95 && o === "1"),
                    moved
                );
                rec(
                    `${name} (the new tab): + opens the New side chat tab at the end, shown, empty ("No messages yet"), no engine in the head, the caret in its box asking a quick question; its × closes it and the chat shown before is back; with every tab closed the new tab stands alone with no ×, and its Reopen button names the chat closed last and brings it back`,
                    newUp &&
                        fresh.scroll.tabs.at(-1).id === "new" &&
                        fresh.scroll.chats.length === 0 &&
                        fresh.none === true &&
                        fresh.head.model === null &&
                        fresh.box?.focused === true &&
                        fresh.box.placeholder === "Ask a quick question…" &&
                        newGone &&
                        onId(afterNew) === ids.c2 &&
                        tabIds(bare) === "new" &&
                        bare.tabs[0].close === false &&
                        reopenText.includes(BTWS[BTWS.length - 1]) &&
                        backOne &&
                        tabIds(restored) === oldestFirst.join(),
                    { newUp, fresh, newGone, afterNew, bare, reopenText, backOne, restored }
                );
            });

            // 10. Who answered. The head names the shown chat's engine (its latest message's), with why sonnet answered on its
            // tooltip; an answer by another engine wears its own small label. Chat E starts as a /btw that the fork could not
            // answer, so sonnet did and says why: its tab is the last and is shown, the head reads "sonnet" and the turn, being the
            // head's engine, wears no label. Its follow-up (the box adds to the chat shown) goes to the session fork, which does
            // not stream: the turn is "Answering · N s" and nothing else, no text and no caret, until the answer lands whole; the
            // head now reads "session fork", and the first answer, sonnet's, wears its own label with the fallback on its tooltip.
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
                const sonnetScroll = await scroll();
                const sonnetStore = await h.ev(STORE);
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
                    `${name} (sonnet's fallback): E starts as a /btw whose fork could not answer; its answer is drawn, the head reads "sonnet" with why on its tooltip (${JSON.stringify(FORK_TIP)}), and the turn, answered by the head's own engine, wears no label; E's tab is the last (after the ${BTWS.length + 2} before it) and is shown, its /btw question the first of its wrapper, and the feed sits at its end`,
                    e1Done &&
                        sonnetHead.model === "sonnet" &&
                        sonnetHead.why === FORK_TIP &&
                        sonnetTurn?.model === null &&
                        sonnetTurn.tag === "/btw" &&
                        sonnetScroll?.tabs.length === BTWS.length + 3 &&
                        sonnetScroll.tabs.at(-1).id === ids.e &&
                        onId(sonnetScroll) === ids.e &&
                        sonnetScroll.chats.length === 1 &&
                        sonnetScroll.chats[0].first === QE1 &&
                        sonnetScroll.chats[0].btw === true &&
                        sonnetScroll.fromEnd <= END_PX &&
                        sonnetStore.open[B] === ids.e,
                    { e1Done, sonnetHead, sonnetTurn, sonnetScroll, sonnetStore }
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

            // 11. Two questions run at once, each in its own tab. In the second passage's chat a follow-up goes into that chat (the
            // one shown, not the newest) and locks its box while it runs. Another tab's box is free meanwhile: chat F takes a
            // question of its own, and a tab whose chat runs wears the green dot. A draft typed in a third tab stays in it. When
            // the first answer lands its tab loses the dot, and coming back to it shows the answer with the box free.
            await run("11. two tabs run a question each, and each keeps its own draft", async (name) => {
                await park();
                await pressTab(ids.c2);
                await polishNap(300);
                const n0 = (await asked()).length;
                await ask(QY);
                const sent = await polishWaitFor(h, `window.${FAKE_KEY}.asked.length === ${n0 + 1}`, SHORT_MS);
                const ask3 = (await asked())[n0] ?? null;
                const y = await newestId();
                const yChat = await newestChat();
                await push(y, "answering", { answer: "" }, 0);
                await turnShows(y, `t.state === "answering"`);
                const lockedBox = await box();

                // another tab while that one runs: its box is free, and takes a question of its own
                await pressTab(ids.f);
                await polishNap(300);
                const otherBox = await box();
                const otherScroll = await scroll();
                await ask(QY);
                const sentToo = await polishWaitFor(h, `window.${FAKE_KEY}.asked.length === ${n0 + 2}`, SHORT_MS);
                const ask4 = (await asked())[n0 + 1] ?? null;
                const z = await newestId();
                await push(z, "answering", { answer: "" }, 0);
                await turnShows(z, `t.state === "answering"`);

                // a draft in a third tab, left there
                await pressTab(ids.c1);
                await polishNap(300);
                await h.cdp("Input.insertText", { text: WORD });
                await polishNap(150);
                const draftIn = await box();
                const bothRun = await scroll();
                await shot(h, "11-two-run");
                await push(y, "done", { answer: "Held for now." });
                const dotGone = await polishWaitFor(h, `(${FEED})?.tabs.find((t) => t.id === ${JSON.stringify(ids.c2)})?.dot === false`, SHORT_MS);
                await pressTab(ids.c2);
                await polishNap(300);
                const freeBox = await box();
                const c2Turns = await turnsIn(ids.c2);
                await push(z, "done", { answer: "Held too." });
                await pressTab(ids.c1);
                await polishNap(300);
                const draftBack = await box();
                await h.ev(`(() => {
                    const el = ${PANE}?.querySelector("[data-rail-ask-input]");
                    if (!el) return false;
                    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(el, "");
                    el.dispatchEvent(new Event("input", { bubbles: true }));
                    return true;
                })()`);
                const dots = (s) => s.tabs.filter((t) => t.dot).map((t) => t.id).sort().join();
                rec(
                    `${name}: a follow-up in the second passage's tab goes into that chat by its id and locks its box ("${LOCKED}"); chat F's box is free meanwhile ("${FOLLOW_UP}") and the second passage's tab wears the green dot; F takes its own question, and both tabs wear the dot; a word typed in a third tab stays there; when the first answer lands its dot goes and its tab shows the answer with the box free and empty; the third tab still holds its word`,
                    sent &&
                        ask3?.chatid === ids.c2 &&
                        ask3.quote === undefined &&
                        yChat === ids.c2 &&
                        lockedBox?.disabled === true &&
                        lockedBox.placeholder === LOCKED &&
                        otherBox?.disabled === false &&
                        otherBox.placeholder === FOLLOW_UP &&
                        otherBox.focused === true &&
                        dots(otherScroll) === ids.c2 &&
                        sentToo &&
                        ask4?.chatid === ids.f &&
                        draftIn?.value === WORD &&
                        dots(bothRun) === [ids.c2, ids.f].sort().join() &&
                        dotGone &&
                        freeBox?.disabled === false &&
                        freeBox.value === "" &&
                        c2Turns.length === 2 &&
                        c2Turns[1].text === "Held for now." &&
                        draftBack?.value === WORD,
                    { sent, ask3, yChat, lockedBox, otherBox, otherScroll, sentToo, ask4, draftIn, bothRun, dotGone, freeBox, c2Turns: c2Turns.map((t) => t.text), draftBack }
                );
            });

            // 12. A sonnet answer given because the agent sleeps offers "Ask the whole session", under the answer and only on the
            // chat's last turn. Pressing it asks the same question in the same chat with engine "resumed" (no passage, nothing
            // typed into the agent), the new turn is drawn under the old one in that chat's wrapper, the button is gone (the
            // answer is no longer the last), the head reads "resumed session" (this chat is the newest), and the sonnet answer
            // wears its own label with why on its tooltip.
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
                // the button opens under the answer after the feed followed the answer to its end: bring it into view to press it
                await h.ev(`${PANE}?.querySelector("[data-rail-ask-whole]")?.scrollIntoView({ block: "nearest" })`);
                await polishNap(300);
                await mouse(h, await h.ev(centerOf(`${PANE}?.querySelector("[data-rail-ask-whole]")`)), "left");
                const sent = await polishWaitFor(h, `window.${FAKE_KEY}.asked.length === ${n0 + 1}`, SHORT_MS);
                const ask5 = (await asked())[n0] ?? null;
                const w2 = await newestId();
                const drawn = await turnShows(w2, `t.question === ${JSON.stringify(QW)}`);
                await park();
                const during = await turnsIn(ids.w);
                const duringHead = await head();
                const duringBox = await box();
                await shot(h, "12-resumed");
                await push(w2, "answering", { answer: "" }, 0);
                await push(w2, "done", { answer: ANSWER_W2 });
                const w2Done = await turnShows(w2, `t.state === "done" && t.text === ${JSON.stringify(ANSWER_W2)}`);
                const after = await turnsIn(ids.w);
                const afterHead = await head();
                // the button folds away on the spring and stays in the DOM until that exit ends
                await polishWaitFor(h, `(${PANE}?.querySelectorAll("[data-rail-ask-whole]").length ?? 0) === 0`, SHORT_MS);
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

            // 12b. "Ask the whole session" pressed on an earlier chat, with a passage staged. Chat V is a /btw answered by sonnet
            // because the agent sleeps, and a newer chat U is asked after it. A passage is staged meanwhile, in the new tab. V's
            // tab still has the button under its answer; pressing it asks V's question again in V by its id with engine "resumed"
            // and takes no passage: no chat is added, the new turn is drawn in V, the head names the resumed session, and the
            // passage waits in the new tab. With the passage taken back U's box is free while V's turn still runs.
            await run("12b. the whole session asked again in an earlier chat, with a passage staged", async (name) => {
                await park();
                await h.ev(`window.${FAKE_KEY}.next = { model: "sonnet", fallback: "asleep" }`);
                await askBtw(QV);
                ids.v = await newestChat();
                const v1 = await newestId();
                await push(v1, "answering", { answer: "" }, 0);
                await push(v1, "done", { answer: ANSWER_V1 });
                const v1Done = await turnShows(v1, `t.state === "done" && t.text === ${JSON.stringify(ANSWER_V1)}`);
                // a newer chat after it, answered by sonnet with no fallback (no button under it): V is no longer the newest
                await askBtw(QU);
                ids.u = await newestChat();
                const u1 = await newestId();
                await push(u1, "answering", { answer: "" }, 0);
                await push(u1, "done", { answer: ANSWER_U });
                const u1Done = await turnShows(u1, `t.state === "done" && t.text === ${JSON.stringify(ANSWER_U)}`);
                // the passage, staged as the quote menu's `a` stages it
                await AC.agentPage(h, `const S = await mod("app/view/agents/sidechatstore.ts"); S.setPendingQuote(${JSON.stringify(B)}, ${JSON.stringify(PASSAGE_2)}); return true;`);
                const staged = await polishWaitFor(h, `(${QUOTE_ABOVE_BOX}) === ${JSON.stringify(PASSAGE_2)}`, SHORT_MS);
                await polishNap(300);
                const offered = {
                    scroll: await scroll(),
                    buttons: await h.ev(WHOLE_BUTTONS),
                    box: await box(),
                    head: await head(),
                    store: await h.ev(STORE),
                };
                const chatsBefore = (offered.scroll?.tabs ?? []).map((t) => t.id);
                const vShown = await pressTab(ids.v);
                await polishNap(400);
                const vButtons = await h.ev(WHOLE_BUTTONS);
                await shot(h, "12b-offered");

                // V's button may be out of the feed's view: bring it there, then press it
                const BUTTON = `${PANE}?.querySelector('[data-rail-ask-chat="${ids.v}"] [data-rail-ask-whole]')`;
                await h.ev(`${BUTTON}?.scrollIntoView({ block: "center" })`);
                await polishNap(300);
                const sentBefore = await sentToAgent();
                const n0 = (await asked()).length;
                await mouse(h, await h.ev(centerOf(BUTTON)), "left");
                const sent = await polishWaitFor(h, `window.${FAKE_KEY}.asked.length === ${n0 + 1}`, SHORT_MS);
                const ask6 = (await asked())[n0] ?? null;
                const v2 = await newestId();
                const askedChat = await newestChat();
                const drawn = await turnShows(v2, `t.question === ${JSON.stringify(QV)}`);
                await park();
                const during = {
                    scroll: await scroll(),
                    vTurns: await turnsIn(ids.v),
                    uTurns: await turnsIn(ids.u),
                    box: await box(),
                    head: await head(),
                    store: await h.ev(STORE),
                    quote: await h.ev(QUOTE_ABOVE_BOX),
                };
                await shot(h, "12b-resumed");

                // the passage is still in its tab; taken back, while V's turn is still queued, U's box is free
                await pressTab("new");
                const kept = await h.ev(QUOTE_ABOVE_BOX);
                await AC.agentPage(h, `const S = await mod("app/view/agents/sidechatstore.ts"); S.clearPendingQuote(${JSON.stringify(B)}); return true;`);
                await polishNap(400);
                await pressTab(ids.u);
                const freed = await polishWaitFor(h, `(() => { const b = ${BOX}; return b != null && b.disabled === false && b.placeholder === ${JSON.stringify(FOLLOW_UP)}; })()`, SHORT_MS);
                const freeBox = await box();
                const uScroll = await scroll();
                await pressTab(ids.v);
                const v2Running = await turn(v2);
                await push(v2, "answering", { answer: "" }, 0);
                await push(v2, "done", { answer: ANSWER_V2 });
                const v2Done = await turnShows(v2, `t.state === "done" && t.text === ${JSON.stringify(ANSWER_V2)}`);
                // the button under V's first answer folds away on the spring once the press adds V's second turn, and stays
                // in the DOM until that exit ends: give it the time, as one read can land mid-exit on a busy machine
                await polishWaitFor(h, `(${WHOLE_BUTTONS}).length === 0`, SHORT_MS);
                const after = {
                    vTurns: await turnsIn(ids.v),
                    buttons: await h.ev(WHOLE_BUTTONS),
                    scroll: await scroll(),
                    store: await h.ev(STORE),
                };
                const sentAfter = await sentToAgent();
                await pressTab(ids.u);
                rec(
                    `${name} (offered): with V (a /btw answered by sonnet because the agent sleeps) followed by the newer chat U, and a passage staged, the tabs end with V, U and the new tab, which is shown, its box asking "${PLACEHOLDER}" and no engine in the head; V's tab has the one "Ask the whole session" button`,
                    v1Done &&
                        u1Done &&
                        staged &&
                        chatsBefore.slice(-3).join() === `${ids.v},${ids.u},new` &&
                        onId(offered.scroll) === "new" &&
                        offered.buttons.length === 0 &&
                        vShown &&
                        vButtons.join() === ids.v &&
                        offered.box?.placeholder === PLACEHOLDER &&
                        offered.head.model === null &&
                        offered.store.pending?.[B] === PASSAGE_2,
                    { v1Done, u1Done, staged, chatsBefore, offered, vShown, vButtons }
                );
                rec(
                    `${name} (pressed): the press asks V's question (${JSON.stringify(QV)}) again in V by its id with engine "resumed", no passage even though one is staged, and sends the agent nothing; no tab is added, V is still the one shown with its two turns and its box locked, the head reads "resumed session", and the passage is still staged in the new tab`,
                    sent &&
                        ask6?.chatid === ids.v &&
                        ask6.question === QV &&
                        ask6.engine === "resumed" &&
                        ask6.quote === undefined &&
                        ask6.btw === undefined &&
                        askedChat === ids.v &&
                        sentBefore === 0 &&
                        sentAfter === 0 &&
                        drawn &&
                        tabIds(during.scroll) === chatsBefore.join() &&
                        onId(during.scroll) === ids.v &&
                        during.vTurns.length === 2 &&
                        during.vTurns[1].id === v2 &&
                        during.store.chats[B]?.length === offered.store.chats[B]?.length &&
                        during.store.pending?.[B] === PASSAGE_2 &&
                        during.quote === null &&
                        during.box?.placeholder === LOCKED &&
                        during.head.model === "resumed session" &&
                        kept === PASSAGE_2,
                    { sent, ask6, askedChat, drawn, kept, during: { ...during, vTurns: during.vTurns.map((t) => t.id), uTurns: during.uTurns.map((t) => t.id) }, sentBefore, sentAfter }
                );
                rec(
                    `${name} (free): with the passage taken back and V's turn still waiting for a slot, U's box is free ("${FOLLOW_UP}", enabled) while V's tab wears the green dot; when V's answer lands V holds two answered turns, the first wearing its "sonnet" label (the head names the resumed session), and no "Ask the whole session" button is left`,
                    freed &&
                        freeBox?.disabled === false &&
                        freeBox.placeholder === FOLLOW_UP &&
                        uScroll?.tabs.find((t) => t.id === ids.v)?.dot === true &&
                        v2Running?.state === "queued" &&
                        v2Done &&
                        after.vTurns.length === 2 &&
                        after.vTurns[0].model === "sonnet" &&
                        after.vTurns[1].text === ANSWER_V2 &&
                        after.vTurns[1].model === null &&
                        after.buttons.length === 0 &&
                        Object.keys(after.store.pending).length === 0,
                    { freed, freeBox, v2Running, v2Done, after: { ...after, vTurns: after.vTurns.map((t) => ({ id: t.id, model: t.model, text: t.text })) } }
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
                const startScroll = await scroll();
                const startTurns = (await turns()).map((t) => t.id);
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
                    scroll: await scroll(),
                    turns: (await turns()).map((t) => t.id),
                    store: await h.ev(STORE),
                    chatBoxText: await AC.agentPage(h, `const C = await mod("app/view/agents/chatinsert.ts"); return C.chatBoxText(${JSON.stringify(A)});`),
                };
                await shot(h, "13-esc");
                const nothingSent = (await sentToAgent()) === 0;
                rec(
                    `${name}: with the caret in the Ask box and the box empty, no passage staged (the caret is in the pane's box, not Chat's); with ${JSON.stringify(WORD)} typed Esc is the box's own (the word and the caret stay in the pane's box, the caret is not in Chat), and with the box emptied again Esc puts the caret in the agent's chat box; the Ask tab, its pane and its tabs (the same ones, the same one shown, the same turns) stay as they were, the chat box has no text of its own put there, and the agent was sent nothing`,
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
                        startScroll?.tabs.length === BTWS.length + 7 &&
                        tabIds(after.scroll) === tabIds(startScroll) &&
                        onId(after.scroll) === ids.u &&
                        after.turns.join() === startTurns.join() &&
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
