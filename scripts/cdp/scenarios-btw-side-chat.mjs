// A /btw as a side chat (docs/superpowers/specs/2026-12-15-btw-side-chat-design.md, board AskThreads.dc.html), one scenario:
//
//   btw-side-chat: a /btw typed in Chat starts a side chat of its own in the rail's Ask tab and Chat keeps a one-line link
//   where it was typed. The Ask tab draws a tab per chat, oldest first, and shows one; its box adds to the chat shown.
//   Three fixture Claude agents: A (awake, steps 1-6), S (asleep, step 7) and C (idle on the
//   Cockpit, step 8). Steps: 1 `/btw Which tests cover the TTL change?` opens the rail on Ask (folded away until then) with
//   one chat in the scroll, the `/btw` tag on its question and the caret in the Ask box, and nothing typed into the agent's
//   block, no wake and no pending bubble in Chat; 2 the link `[data-chat-btw-link]` drawn after the last message, on the
//   right, naming the side chat; 3 a second /btw adds a second chat in a tab of its own, shown, and a second link under the
//   first; 4 the board's state (two tabs, the newest answered by the session fork and followed up in the same chat, the head
//   reading "session fork", the links in Chat), shot for the Prototype and for What's new's retake; 5 pressing the first link
//   in Chat from another rail tab opens the Ask tab on the first chat's tab, with the caret in its box; 6 a failed ask (the
//   fake rejects) raises the error toast, puts the /btw back in Chat's
//   box and adds no chat and no link; 7 a /btw to the sleeping agent sends no wake, opens the rail on Ask with the new chat
//   in the scroll, and shows sonnet's answer with its "asleep" fallback and the agent still asleep; 8 a /btw typed in an
//   agent row's composer on the Cockpit raises the info toast, opens no rail there, and the agent's Ask tab holds the chat
//   once the agent is opened.
//
// No model runs: the side chat's two commands are answered by the DEV-only window.__sideChatFake (sidechatstore.ts), which
// keeps the chats as wavesrv would store them, and the states of an answer are driven by window.__sideChatPush, the
// stand-in for a sidechat:update event. The RPC mock records what is typed into the agents' blocks and refuses every wake,
// to show that the side chat puts nothing there. Keys and presses are real CDP input events. The toast log reads the
// notification store as scenarios-agent-start-failed.mjs does.
//
// A fixture Claude agent over a real tab and the page's dev mock roster, as scenarios-rail-ask.mjs makes them.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";

const NAME = "btw-side-chat";
const WAIT_MS = 15000;
const SHORT_MS = 5000;
const PROJECT = "verify-btw-side-chat";
const NAME_A = "btw awake";
const NAME_S = "btw asleep";
const NAME_C = "btw cockpit";
const MOCK_KEY = "__btwMock";
const FAKE_KEY = "__btwFake";
const TOAST_LOG = "__btwToastLog";
const KEYS_TO_KEEP = ["agent.chatmode", "agent.rail.visible", "agent.rail.tab", "cockpit.rail.sections"];
const KEYS = {
    enter: { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 },
};

// the record the agent's last reply came from: where the first /btw's link goes
const REPLY_UUID = "btw-a1";
const REQUEST = "why does parseFrame crash on an empty frame";
const REPLY = "Found it. parseFrame reads the length prefix before it checks that any bytes are left. Guarding the read fixes the crash.";
const Q1 = "Which tests cover the TTL change?";
const A1 = "None yet. runner_test.go checks the flags passed to claude, but not the TTL.";
const Q2 = "Where do the 12 pauses come from?";
const A2 = "From the long talks: 4 of the 12 pauses were longer than five minutes.";
const FOLLOW = "Where would a TTL test go?";
const FOLLOW_ANSWER = "Beside the flag test in runner_test.go, so both read the same command line.";
const Q_FAIL = "Which file sets the TTL?";
const Q_SLEEP = "What did the agent change first?";
const A_SLEEP = "It guarded the length-prefix read in parseFrame.";
const Q_COCKPIT = "Is the cache still warm after a resume?";
// Task 6's toasts (agentsubmit.ts): the ask that went to the side (info, "<agent name>'s Ask tab has the answer"), and the one
// that did not (error, the rejection's own message)
const TOAST_ASKED = "Asked on the side";
const TOAST_FAILED = "Couldn't ask on the side";
const FAIL_WORDS = "wavesrv is unreachable";
// the head's label for the session's own fork (sidechatmodel.ts engineLabel)
const HEAD_FORK = "session fork";
// a long answer, so the scroll of step 5 has somewhere to go: sixteen short paragraphs, far taller than the pane's feed
const LONG_ANSWER = Array.from(
    { length: 16 },
    (_, i) => `Paragraph ${i + 1}: a pause shorter than the TTL leaves the cache warm after a resume, and a longer one does not.`
).join("\n\n");
// "at the end of the scroll": within the pane's own NEAR_END_PX (railaskpane.tsx), since a label or button opening under the
// last answer grows the feed after it was scrolled
const END_PX = 48;

// --- page expressions -------------------------------------------------------------------------------------------------

const layerOf = (id) => `document.querySelector('[data-agent-chat="${id}"]')`;
const ASIDE = `document.querySelector('aside[aria-label="Agent details"]')`;
const TAB = `${ASIDE}?.querySelector('[data-rail-tab="ask"]')`;
const PANE = `${ASIDE}?.querySelector("[data-rail-ask]")`;
// the rail strip's own selected tab, told by data-rail-tab
const SELECTED_TAB = `${ASIDE}?.querySelector('[role="tab"][data-rail-tab][aria-selected="true"]')?.dataset.railTab ?? null`;
const RAIL_OPEN = `(async () => {
    ${AC.PAGE_LIB}
    const R = await mod("app/view/agents/railstore.ts");
    return globalStore.get(R.railVisibleAtom);
})()`;
const setRail = (h, visible) =>
    AC.agentPage(h, `const R = await mod("app/view/agents/railstore.ts"); globalStore.set(R.railVisibleAtom, ${visible}); return true;`);
const centerOf = (expr) =>
    `(() => { const el = ${expr}; if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`;

// Chat's box (a Lexical editor) and what it holds. A /btw at its start is the command badge, which draws `btw` without the
// slash, so the text is read by the shared reader that puts the `/name` back (acVal), then collapsed and trimmed
const chatBox = (id) => `document.querySelector('[data-agent-chat="${id}"] [data-agent-chat-composer] [data-chat-input]')`;
const boxText = (id) => `((v) => (v == null ? null : v.replace(/\\s+/g, " ").trim()))(${AC.acVal(chatBox(id))})`;
const pendingBubbles = (id) => `(${layerOf(id)})?.querySelectorAll("[data-chat-pending]").length ?? -1`;

// The Ask tab's scroll as drawn: every chat of the agent in one feed, oldest first. Each chat's wrapper: its id, how many
// turns it holds, its first question (what Chat's link names it by), whether the /btw tag is over that question, whether a
// rule is drawn above it (every wrapper but the first), where its top stands against the feed's own top edge, and whether its
// first question is wholly in the feed's view. And how far the feed is scrolled, and whether it scrolls at all.
const FEED = `(() => {
    const flat = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();
    const feed = ${PANE}?.querySelector("[data-rail-ask-feed]");
    if (!feed) return null;
    const f = feed.getBoundingClientRect();
    return {
        scrollTop: Math.round(feed.scrollTop),
        fromEnd: Math.round(feed.scrollHeight - feed.scrollTop - feed.clientHeight),
        overflows: feed.scrollHeight > feed.clientHeight + 1,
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
// every turn of the pane as drawn, oldest chat first and each chat's turns oldest first (`chat` is the wrapper's chat id),
// with the /btw tag over the first question of a /btw chat, the state line and the caret
const TURNS = `(() => {
    const flat = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();
    return [...(${PANE}?.querySelectorAll("[data-rail-ask-turn]") ?? [])].map((t) => {
        const state = t.querySelector("[data-rail-ask-state]");
        const text = t.querySelector("[data-rail-ask-text]");
        return {
            id: t.getAttribute("data-rail-ask-turn"),
            chat: t.closest("[data-rail-ask-chat]")?.getAttribute("data-rail-ask-chat") ?? null,
            state: t.getAttribute("data-state"),
            question: flat(t.querySelector("[data-rail-ask-question]")),
            text: text ? flat(text) : null,
            line: state ? flat(state) : null,
            caret: !!t.querySelector("[data-rail-ask-caret]"),
            label: t.querySelector("[data-rail-ask-turn-model]") ? flat(t.querySelector("[data-rail-ask-turn-model]")) : null,
        };
    });
})()`;
// the turns of one chat of the scroll
const turnsOf = (chatId) => `(${TURNS}).filter((t) => t.chat === ${JSON.stringify(chatId)})`;
// the /btw tag: a mono word of its own on the first question of a /btw chat, before its bubble (the first one of the pane)
const BTW_TAG = `(() => {
    const tag = ${PANE}?.querySelector("[data-rail-ask-btw]");
    const q = ${PANE}?.querySelector("[data-rail-ask-question]");
    return !!tag && (tag.textContent ?? "").trim() === "/btw" && !!q && !!(tag.compareDocumentPosition(q) & Node.DOCUMENT_POSITION_FOLLOWING);
})()`;
// the head's label of who answered, with every place its tooltip could be written (the title, the label, the markup)
const MODEL = `(() => {
    const el = ${PANE}?.querySelector("[data-rail-ask-model]");
    return el ? { text: (el.textContent ?? "").replace(/\\s+/g, " ").trim(), html: el.outerHTML, title: el.getAttribute("title") } : null;
})()`;
const WHOLE = `(() => {
    const b = ${PANE}?.querySelector("[data-rail-ask-whole]");
    return b ? (b.textContent ?? "").replace(/\\s+/g, " ").trim() : null;
})()`;
const ASK_BOX = `(() => {
    const el = ${PANE}?.querySelector("[data-rail-ask-input]");
    return el == null ? null : { value: el.value, placeholder: el.placeholder, disabled: el.disabled, focused: document.activeElement === el };
})()`;
// The links Chat keeps, in the order drawn, each with whether anything but links follows it, the words before it and the
// side it sits on. `after`: the rows after its own, `before`: the text of the row above
const LINKS = (id) => `(() => {
    const flat = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();
    const layer = ${layerOf(id)};
    if (!layer) return null;
    const rows = [...layer.querySelectorAll("[data-chat-item]")];
    const links = [...layer.querySelectorAll("[data-chat-btw-link]")];
    return links.map((l) => {
        const at = rows.findIndex((r) => r.contains(l));
        const row = rows[at]?.getBoundingClientRect();
        const box = l.getBoundingClientRect();
        return {
            chatId: l.getAttribute("data-chat-btw-link"),
            label: l.getAttribute("aria-label"),
            text: flat(l),
            onlyLinksAfter: rows.slice(at + 1).every((r) => r.querySelector("[data-chat-btw-link]") != null),
            before: at > 0 ? flat(rows[at - 1]) : "",
            onRight: row != null && box.left + box.width / 2 > row.left + row.width / 2,
        };
    });
})()`;
const STORE = `(async () => {
    ${AC.PAGE_LIB}
    const S = await mod("app/view/agents/sidechatstore.ts");
    const chats = globalStore.get(S.sideChatAtom);
    return {
        chats: Object.fromEntries(Object.entries(chats).map(([k, list]) => [k, list.map((c) => c.id)])),
        open: globalStore.get(S.openChatIdsAtom),
    };
})()`;

// the fake the page answers the side chat's two commands with: every ask as the command got it, and the chats as wavesrv
// would keep them. A block marked asleep gets sonnet and its "asleep" fallback, queued, as wavesrv answers it; any other
// is the session fork, answering at once. `fail` makes an ask reject, as a wavesrv that cannot be reached does.
const FAKES = `(() => {
    const F = (window.${FAKE_KEY} = { asked: [], lists: [], chats: {}, n: 0, fail: null, asleep: {} });
    const copy = (x) => JSON.parse(JSON.stringify(x));
    const newestFirst = (blockid) =>
        Object.values(F.chats).filter((c) => c.blockid === blockid).sort((a, b) => b.messages[0].ts - a.messages[0].ts);
    window.__sideChatFake = (cmd, data) => {
        if (cmd === "list") {
            F.lists.push(copy(data));
            return copy(newestFirst(data.blockid));
        }
        F.asked.push(copy(data));
        if (F.fail != null) return Promise.reject(new Error(F.fail));
        F.n += 1;
        const now = Date.now() + F.n;
        const asleep = F.asleep[data.blockid] === true;
        const msg = asleep
            ? { id: "m" + F.n, question: data.question, state: "queued", model: "sonnet", fallback: "asleep", ts: now }
            : { id: "m" + F.n, question: data.question, state: "answering", model: data.engine || "session", ts: now, startts: now };
        if (data.quote) msg.quote = data.quote;
        let chat = data.chatid ? F.chats[data.chatid] : null;
        if (chat) {
            chat.messages.push(msg);
            chat.ts = now;
        } else {
            chat = { id: "c" + F.n, blockid: data.blockid, btw: data.btw === true, anchor: data.anchor || "", messages: [msg], ts: now };
            F.chats[chat.id] = chat;
        }
        return copy(chat);
    };
    return true;
})()`;
// a sidechat:update for a chat's message, kept in the fake's chat too (what a read would answer), then pushed through the
// store's seam
const PUSH = (chatId, msgId, state, extra = {}) => `(() => {
    const F = window.${FAKE_KEY};
    const c = F.chats[${JSON.stringify(chatId)}];
    const m = c.messages.find((x) => x.id === ${JSON.stringify(msgId)});
    const u = { blockid: c.blockid, chatid: c.id, msgid: m.id, state: ${JSON.stringify(state)}, ...${JSON.stringify(extra)} };
    if (u.state === "done" || u.state === "failed") u.endts = Date.now();
    Object.assign(m, { state: u.state, answer: u.answer, error: u.error }, u.model ? { model: u.model } : {}, u.fallback ? { fallback: u.fallback } : {});
    window.__sideChatPush(u);
    return true;
})()`;

export default function (kit) {
    const { waveService, polishWaitFor, polishNap, ahReload, GRID_KEY, GRID_EMPTY } = kit;
    const { makeTab, closeTabs } = AC.tabFixtures({ waveService });

    const roster = (ctx) => {
        const row = (tab, name, transcript, patch = {}) => ({
            project: PROJECT,
            task: "",
            agent: "claude",
            model: "opus",
            state: "idle",
            idleSince: Date.now() - 60_000,
            usage: { contextpct: 20 },
            id: tab.tabId,
            name,
            blockId: tab.blockId,
            transcriptPath: transcript,
            cwd: ctx.dir,
            ...patch,
        });
        return [
            row(ctx.A, NAME_A, ctx.transcripts.A),
            row(ctx.S, NAME_S, ctx.transcripts.S, { sleeping: { since: Date.now() - 60_000, freedBytes: 0 } }),
            // longer idle than the grace, so the Cockpit lists it in its Idle list with a composer of its own
            row(ctx.C, NAME_C, ctx.transcripts.C, { idleSince: Date.now() - 600_000 }),
        ];
    };

    async function pressKey(h, k) {
        for (const type of ["keyDown", "keyUp"]) await h.cdp("Input.dispatchKeyEvent", { type, ...k });
        await polishNap(250);
    }
    // a real press and release at a point (a click)
    async function mouse(h, at) {
        if (at == null) return false;
        const x = Math.round(at.x);
        const y = Math.round(at.y);
        await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
        for (const type of ["mousePressed", "mouseReleased"]) {
            await h.cdp("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mousePressed" ? 1 : 0, clickCount: 1 });
        }
        await polishNap(300);
        return true;
    }
    async function shot(h, name) {
        try {
            await h.shot(`cdp-shots/btw-side-chat-${name}.png`);
        } catch (e) {
            console.error(`${NAME}: the shot ${name} failed: ${e?.message ?? e}`);
        }
    }

    // --- the RPC mock ---------------------------------------------------------------------------------------------------

    // Stands in for wavesrv on what is typed into the agents' blocks (they have no controller): each controllerinput for
    // one of them is recorded by block, decoded, and answered with null; a wake of any agent is counted and refused, so a
    // /btw that woke one would fail where it stands. Every other call goes on to whatever client was installed before.
    async function installMock(h, blockIds) {
        const got = await AC.agentPage(
            h,
            `const api = (await mod("app/store/wshclientapi.ts")).RpcApi;
            if (!api || typeof api.setMockRpcClient !== "function") return "no-api";
            if (window.${MOCK_KEY}) return "already-installed";
            const prev = api.mockClient ?? null;
            const blocks = ${JSON.stringify(blockIds)};
            const m = { api, prev, inputs: {}, wakes: [] };
            api.setMockRpcClient({
                mockWshRpcCall(client, command, data, opts) {
                    if (command === "controllerinput" && blocks.includes(data?.blockid)) {
                        // only what carries bytes is something typed into an agent: the page also sends this command with no
                        // bytes at all (a terminal resize)
                        if (data.inputdata64) {
                            (m.inputs[data.blockid] ??= []).push(new TextDecoder().decode(Uint8Array.from(atob(data.inputdata64), (c) => c.charCodeAt(0))));
                        }
                        return Promise.resolve(null);
                    }
                    if (command === "agentswake") {
                        m.wakes.push(data?.tab ?? null);
                        return Promise.reject(new Error("btw-side-chat: a /btw must not wake an agent"));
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

    // --- the toast log ----------------------------------------------------------------------------------------------------

    // Every toast the stack ever held from here on, by id (title, its eyebrow's label, its message): a toast lives 6 s, and
    // the log keeps it past that. The stack's own atom is read through a subscription, the app's module instance.
    const startToastLog = (h) =>
        AC.agentPage(
            h,
            `const { toastsAtom } = await mod("app/cockpit/notificationstore.ts");
            if (window.${TOAST_LOG}) return "already-started";
            const seen = new Map();
            const note = () => {
                for (const t of globalStore.get(toastsAtom)) {
                    if (!seen.has(t.id)) seen.set(t.id, { title: t.title, label: t.eyebrow?.label ?? null, message: t.message });
                }
            };
            note();
            window.${TOAST_LOG} = { seen, unsub: globalStore.sub(toastsAtom, note) };
            return "started";`
        );
    const toastsTitled = (title) =>
        `(() => { const l = window.${TOAST_LOG}; return l ? [...l.seen.values()].filter((t) => t.title === ${JSON.stringify(title)}) : null; })()`;
    const stopToastLog = (h) =>
        h.ev(`(() => {
            const l = window.${TOAST_LOG};
            if (!l) return false;
            l.unsub();
            delete window.${TOAST_LOG};
            return true;
        })()`);

    const scenario = {
        name: NAME,
        surface: "agent",
        async arrange(h) {
            const ctx = { dir: mkdtempSync(join(tmpdir(), "verify-btw-side-chat-")), prev: {}, transcripts: {} };
            let at = "reading the keys";
            try {
                for (const k of [GRID_KEY, ...KEYS_TO_KEEP]) ctx.prev[k] = await h.ev(`localStorage.getItem(${JSON.stringify(k)})`);

                // each agent's transcript: your request and the agent's reply, with record uuids, so a /btw has an anchor
                // (the last record of the conversation) and its link has a place to follow
                at = "writing the transcripts";
                for (const key of ["A", "S", "C"]) {
                    ctx.transcripts[key] = AC.writeTranscript(ctx.dir, `btw-${key}`, [
                        AC.userText(REQUEST, { cwd: ctx.dir, uuid: `btw-u-${key}`, ts: new Date(Date.now() - 600_000).toISOString() }),
                        AC.assistantText(REPLY, {
                            cwd: ctx.dir,
                            uuid: key === "A" ? REPLY_UUID : `btw-r-${key}`,
                            ts: new Date(Date.now() - 598_000).toISOString(),
                        }),
                    ]);
                }

                // a known rail: open, on Overview, and the agents on Chat
                at = "resetting the stores";
                await h.ev(`localStorage.setItem(${JSON.stringify(GRID_KEY)}, ${JSON.stringify(JSON.stringify(GRID_EMPTY))})`);
                await h.ev(`(() => {
                    localStorage.setItem("agent.rail.visible", "true");
                    for (const k of ["agent.chatmode", "agent.rail.tab", "cockpit.rail.sections"]) localStorage.removeItem(k);
                })()`);
                if (!(await ahReload(h))) throw new Error("the page did not come back after the reload");
                await h.goto("agent");

                at = "making the tabs";
                ctx.A = await makeTab(h, ctx, { label: NAME_A });
                ctx.S = await makeTab(h, ctx, { label: NAME_S });
                ctx.C = await makeTab(h, ctx, { label: NAME_C });

                // installed before the roster, so the rail's first read of a block's chats is answered by the fake
                at = "installing the fake and the RPC mock";
                await h.ev(FAKES);
                await h.ev(`window.${FAKE_KEY}.asleep[${JSON.stringify(ctx.S.blockId)}] = true`);
                await installMock(h, [ctx.A.blockId, ctx.S.blockId, ctx.C.blockId]);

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
                rec("0. the fixture agents, their transcripts, the fake and the RPC mock", false, ctx.arrangeError);
                return steps;
            }
            const { A, S, C } = ctx;
            await h.cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
            await AC.focusAgent(h, A.tabId);
            await startToastLog(h);

            const askedAll = () => h.ev(`window.${FAKE_KEY}.asked`);
            const askedCount = async () => (await askedAll()).length;
            // xterm tells the pty when the terminal gains or loses the DOM focus (ESC [ I and ESC [ O), which opening a pane
            // does: those bytes are the terminal's own, not a message the side chat put there
            const typedTo = async (blockId) =>
                ((await h.ev(`window.${MOCK_KEY}?.inputs?.[${JSON.stringify(blockId)}] ?? []`)) ?? []).filter(
                    (b) => b !== "\u001b[I" && b !== "\u001b[O"
                );
            const wakes = () => h.ev(`window.${MOCK_KEY}?.wakes ?? []`);
            const chatIds = (blockId) => h.ev(`Object.values(window.${FAKE_KEY}.chats).filter((c) => c.blockid === ${JSON.stringify(blockId)}).map((c) => c.id)`);
            const lastMsgId = (chatId) => h.ev(`window.${FAKE_KEY}.chats[${JSON.stringify(chatId)}].messages.at(-1).id`);
            const push = (chatId, msgId, state, extra) => h.ev(PUSH(chatId, msgId, state, extra));

            // types text into an agent's Chat box through the page's own input path, then Enter. A slash menu that still held
            // the first Enter would leave the text where it was: a second Enter then sends it (an empty box ignores it)
            async function sendFromChat(tabId, text, wantAsked) {
                await h.ev(`(${chatBox(tabId)})?.focus()`);
                await h.cdp("Input.insertText", { text });
                await polishNap(150);
                const typed = await h.ev(boxText(tabId));
                await pressKey(h, KEYS.enter);
                let went = await polishWaitFor(h, `window.${FAKE_KEY}.asked.length >= ${wantAsked}`, 2500);
                if (!went) {
                    await pressKey(h, KEYS.enter);
                    went = await polishWaitFor(h, `window.${FAKE_KEY}.asked.length >= ${wantAsked}`, SHORT_MS);
                }
                return { typed, went };
            }
            // what the person does in the Ask box: the caret is in it, they type, Enter sends
            async function askInRail(text) {
                await h.ev(`${PANE}?.querySelector("[data-rail-ask-input]")?.focus()`);
                await h.cdp("Input.insertText", { text });
                await polishNap(150);
                await pressKey(h, KEYS.enter);
            }

            // the agent's own Chat is up with its reply, and its box is mounted
            const ready = await polishWaitFor(
                h,
                `(${layerOf(A.tabId)}?.textContent ?? "").includes("Guarding the read fixes the crash") && !!${chatBox(A.tabId)} && !!${ASIDE}`,
                WAIT_MS
            );
            await polishNap(500);

            let chat1 = null;
            let chat2 = null;

            // 1. The /btw typed in Chat's box starts a side chat in the Ask tab, and nothing reaches the agent. The rail is
            // folded away first: the /btw shows it, on Ask, with the caret in the Ask box.
            await run("1. A /btw typed in Chat opens the Ask tab with its side chat", async (name) => {
                await setRail(h, false);
                const folded = await polishWaitFor(h, `!${PANE}`, SHORT_MS);
                await polishNap(300);
                const before = await askedCount();
                const sent = await sendFromChat(A.tabId, `/btw ${Q1}`, before + 1);
                const opened = await polishWaitFor(h, `!!${PANE} && (${SELECTED_TAB}) === "ask"`, SHORT_MS);
                await polishNap(600);
                const asked = (await askedAll()).slice(before);
                chat1 = (await chatIds(A.blockId))[0] ?? null;
                const read = {
                    railOpen: await h.ev(RAIL_OPEN),
                    tab: await h.ev(SELECTED_TAB),
                    feed: await h.ev(FEED),
                    turns: await h.ev(TURNS),
                    tag: await h.ev(BTW_TAG),
                    lockedBox: await h.ev(ASK_BOX),
                    chatBox: await h.ev(boxText(A.tabId)),
                    pending: await h.ev(pendingBubbles(A.tabId)),
                    typedToAgent: await typedTo(A.blockId),
                    wakes: await wakes(),
                    store: await h.ev(STORE),
                };
                await shot(h, "1-opened");
                // The box is locked while the newest chat's turn runs, and a locked box holds no caret: the pane puts it there
                // when the answer lands and the box unlocks. The fork answers the first chat here, so the caret has a place.
                await push(chat1, await lastMsgId(chat1), "done", { answer: A1, model: "session" });
                const caret = await polishWaitFor(h, `(${ASK_BOX})?.focused === true`, SHORT_MS);
                read.askBox = await h.ev(ASK_BOX);
                rec(
                    `${name}: typing \`/btw ${Q1}\` and Enter folds the rail back out on Ask with one chat in the scroll (no rule above it), its first question the one typed, the /btw tag over the question and the box locked ("Waiting for the answer…") while the fork answers; the caret is in the box once the answer lands; the Chat box is empty, no bubble is pending, and nothing is typed into the agent or woken`,
                    ready &&
                        folded &&
                        sent.typed === `/btw ${Q1}` &&
                        sent.went &&
                        asked.length === 1 &&
                        asked[0].btw === true &&
                        asked[0].question === Q1 &&
                        asked[0].blockid === A.blockId &&
                        asked[0].anchor === REPLY_UUID &&
                        asked[0].chatid == null &&
                        opened &&
                        read.railOpen === true &&
                        read.tab === "ask" &&
                        read.feed?.chats.length === 1 &&
                        read.feed.chats[0].id === chat1 &&
                        read.feed.chats[0].rule === false &&
                        read.feed.chats[0].btw === true &&
                        read.feed.chats[0].turns === 1 &&
                        read.feed.chats[0].first.includes("Which tests cover") &&
                        read.turns.length === 1 &&
                        read.turns[0].question === Q1 &&
                        read.turns[0].state === "answering" &&
                        read.tag === true &&
                        read.lockedBox?.disabled === true &&
                        read.lockedBox?.placeholder === "Waiting for the answer…" &&
                        caret &&
                        read.askBox?.disabled === false &&
                        read.chatBox === "" &&
                        read.pending === 0 &&
                        read.typedToAgent.length === 0 &&
                        read.wakes.length === 0 &&
                        read.store.open?.[A.blockId] === chat1,
                    { sent, asked, read, chat1, folded, caret }
                );
            });

            // 1b. The side chat reads as Chat does: an answer's type, a question's bubble and the box's frame compute to the
            // same values as the agent's own Chat beside it, and Send is there, dimmed while the box is empty
            await run("1b. The side chat is drawn in Chat's own styles", async (name) => {
                const look = await h.ev(`(() => {
                    const pick = (el, keys) => {
                        if (!el) return null;
                        const s = getComputedStyle(el);
                        return Object.fromEntries(keys.map((k) => [k, s[k]]));
                    };
                    const layer = ${layerOf(A.tabId)};
                    const bubbleIn = (text) =>
                        [...(layer?.querySelectorAll("[data-chat-item] div") ?? [])].find(
                            (d) => d.className.includes?.("bg-surface-raised") && (d.textContent ?? "").includes(text)
                        );
                    const TYPE = ["fontSize", "lineHeight", "color", "letterSpacing"];
                    const BUBBLE = ["fontSize", "lineHeight", "color", "backgroundColor", "borderTopLeftRadius", "borderTopRightRadius", "borderTopWidth", "paddingLeft", "paddingTop"];
                    const FRAME = ["backgroundColor", "borderTopLeftRadius", "borderTopWidth", "boxShadow"];
                    const send = ${PANE}?.querySelector("[data-rail-ask-send]");
                    return {
                        answer: pick(${PANE}?.querySelector("[data-rail-ask-text] .agent-md"), TYPE),
                        reply: pick(layer?.querySelector("[data-chat-item] .agent-md[data-md-sections]"), TYPE),
                        question: pick(${PANE}?.querySelector("[data-rail-ask-question]"), BUBBLE),
                        bubble: pick(bubbleIn(${JSON.stringify(REQUEST.slice(0, 20))}), BUBBLE),
                        askBox: pick(${PANE}?.querySelector("[data-rail-ask-box]"), FRAME),
                        chatBox: pick(layer?.querySelector("[data-chat-box]"), FRAME),
                        send: send ? { disabled: send.disabled, width: Math.round(send.getBoundingClientRect().width) } : null,
                    };
                })()`);
                await shot(h, "1b-look");
                const same = (a, b) => a != null && b != null && JSON.stringify(a) === JSON.stringify(b);
                rec(
                    `${name}: the answer's type matches the reply's, the question's bubble matches yours, the box's frame matches Chat's, and a 28px Send is disabled on the empty box`,
                    same(look.answer, look.reply) &&
                        same(look.question, look.bubble) &&
                        same(look.askBox, look.chatBox) &&
                        look.send?.disabled === true &&
                        look.send.width === 28,
                    look
                );
            });

            // 2. Chat keeps a one-line link where the /btw was typed: after the agent's last message, on the right, and it
            // is the one thing a /btw leaves in the conversation (no answer card, nothing typed into the session)
            await run("2. Chat draws the link to the side chat after the last message", async (name) => {
                const up = await polishWaitFor(h, `!!${layerOf(A.tabId)}?.querySelector('[data-chat-btw-link="${chat1}"]')`, SHORT_MS);
                await polishNap(500);
                const links = await h.ev(LINKS(A.tabId));
                const card = await h.ev(`${layerOf(A.tabId)}?.querySelectorAll("[data-chat-btw]").length ?? -1`);
                await shot(h, "2-link");
                rec(
                    `${name}: one link, named "Open the side chat: ${Q1}", on the right under the reply it was typed after, with only links after it, and no answer card in Chat`,
                    up &&
                        links?.length === 1 &&
                        links[0].chatId === chat1 &&
                        links[0].label === `Open the side chat: ${Q1}` &&
                        links[0].text.includes("/btw") &&
                        links[0].text.includes(Q1) &&
                        links[0].text.includes("side chat") &&
                        links[0].before.includes("Guarding the read fixes the crash") &&
                        links[0].onlyLinksAfter === true &&
                        links[0].onRight === true &&
                        card === 0,
                    { links, card }
                );
            });

            // 3. A second /btw starts a second chat in a tab of its own after the first's, and shows it; and a second link under the
            // first in Chat (links stand in the order the chats started)
            await run("3. A second /btw adds a second tab, and a second link", async (name) => {
                await h.ev(`document.activeElement?.blur()`);
                const before = await askedCount();
                const sent = await sendFromChat(A.tabId, `/btw ${Q2}`, before + 1);
                chat2 = (await chatIds(A.blockId)).find((id) => id !== chat1) ?? null;
                const two = await polishWaitFor(h, `(${FEED})?.tabs.length === 2`, SHORT_MS);
                await polishNap(500);
                const asked = (await askedAll()).slice(before);
                const feed = await h.ev(FEED);
                const links = await h.ev(LINKS(A.tabId));
                await shot(h, "3-two-chats");
                rec(
                    `${name}: the new chat's tab stands after the first's and is the one shown, each named by its /btw question, the green dot on the new one alone; the feed draws the new chat alone, its question in view, and Chat draws the older link above the newer, both after the last message`,
                    sent.went &&
                        asked.length === 1 &&
                        asked[0].btw === true &&
                        asked[0].chatid == null &&
                        asked[0].question === Q2 &&
                        two &&
                        feed?.tabs.map((t) => t.id).join() === [chat1, chat2].join() &&
                        feed.tabs.map((t) => t.text).join("|") === [Q1, Q2].join("|") &&
                        feed.tabs.map((t) => t.on).join() === "false,true" &&
                        feed.tabs.map((t) => t.dot).join() === "false,true" &&
                        feed.chats.map((c) => c.id).join() === chat2 &&
                        feed.chats[0].btw === true &&
                        feed.chats[0].turns === 1 &&
                        feed.fromEnd <= END_PX &&
                        feed.chats[0].shown === true &&
                        links?.map((l) => l.chatId).join() === [chat1, chat2].join() &&
                        links.every((l) => l.onlyLinksAfter === true && l.before.length > 0),
                    { sent, asked, feed, links, chat1, chat2 }
                );
            });

            // 4. The board's state: the newest chat answered by the session fork (a fork does not stream: its turn says
            // Answering and holds no text until the answer lands whole), a follow-up in the same chat answered too (the box
            // adds to the chat shown), the head reading "session fork", the two tabs and the links in Chat.
            // Shot for the Prototype and for What's new's retake.
            await run("4. The board's state: two tabs, the newest answered by the session fork and followed up", async (name) => {
                const m1 = await lastMsgId(chat2);
                const answering = await h.ev(turnsOf(chat2));
                await push(chat2, m1, "done", { answer: A2, model: "session" });
                await polishWaitFor(h, `(${TURNS}).some((t) => t.text != null && t.text.includes(${JSON.stringify(A2.slice(0, 20))}))`, SHORT_MS);
                const before = await askedCount();
                await askInRail(FOLLOW);
                const followed = await polishWaitFor(h, `window.${FAKE_KEY}.asked.length >= ${before + 1}`, SHORT_MS);
                const followAsk = (await askedAll())[before] ?? null;
                const m2 = await lastMsgId(chat2);
                await push(chat2, m2, "done", { answer: FOLLOW_ANSWER, model: "session" });
                await polishWaitFor(h, `(${TURNS}).some((t) => t.text != null && t.text.includes(${JSON.stringify(FOLLOW_ANSWER.slice(0, 20))}))`, SHORT_MS);
                await polishNap(600);
                const turns = await h.ev(turnsOf(chat2));
                // the other tab's chat is not drawn
                const firstTurns = await h.ev(turnsOf(chat1));
                const model = await h.ev(MODEL);
                const feed = await h.ev(FEED);
                const links = await h.ev(LINKS(A.tabId));
                const askBox = await h.ev(ASK_BOX);
                await shot(h, "4-board");
                const picture = await (h.whatsnewShot?.(NAME, { selector: 'aside[aria-label="Agent details"]' }) ?? Promise.resolve(null)).catch((e) => ({
                    error: String(e?.message ?? e),
                }));
                rec(
                    `${name}: while the fork works the turn says Answering and draws no text and no caret; then the newest chat holds both turns answered, the follow-up asked in it (chatid: the box adds to the chat shown), the feed draws that chat alone and sits at its end, both tabs stand in the strip, the head reads "${HEAD_FORK}", and Chat still holds both links`,
                    answering.length === 1 &&
                        answering[0].state === "answering" &&
                        (answering[0].line ?? "").startsWith("Answering") &&
                        answering[0].text == null &&
                        answering[0].caret === false &&
                        followed &&
                        followAsk?.chatid === chat2 &&
                        followAsk?.question === FOLLOW &&
                        followAsk?.btw !== true &&
                        turns.length === 2 &&
                        turns[0].question === Q2 &&
                        (turns[0].text ?? "").includes(A2.slice(0, 20)) &&
                        turns[1].question === FOLLOW &&
                        (turns[1].text ?? "").includes(FOLLOW_ANSWER.slice(0, 20)) &&
                        turns.every((t) => t.state === "done" && t.caret === false) &&
                        firstTurns.length === 0 &&
                        model?.text === HEAD_FORK &&
                        feed?.tabs.map((t) => t.id).join() === [chat1, chat2].join() &&
                        feed.chats.length === 1 &&
                        feed.chats[0].turns === 2 &&
                        feed.fromEnd <= END_PX &&
                        links?.map((l) => l.chatId).join() === [chat1, chat2].join() &&
                        askBox?.placeholder === "Follow up…",
                    { answering, followAsk, turns, firstTurns, model: model?.text, feed, links, askBox, picture }
                );
            });

            // 5. Pressing the first link in Chat opens the first chat: from another rail tab the rail goes to Ask with the first
            // chat's tab shown and the caret in the Ask box. The second chat's last answer is made long first and its feed
            // scrolled up, so that going back to its tab shows where it was left.
            await run("5. Pressing the first link in Chat shows the first chat's tab", async (name) => {
                await push(chat2, await lastMsgId(chat2), "done", { answer: LONG_ANSWER, model: "session" });
                await polishWaitFor(h, `(${FEED})?.overflows === true && (${FEED})?.fromEnd <= ${END_PX}`, SHORT_MS);
                await polishNap(300);
                const atEnd = await h.ev(FEED);
                await h.ev(`(() => { const f = ${PANE}?.querySelector("[data-rail-ask-feed]"); f.scrollTop = 40; return true; })()`);
                await polishNap(200);
                const overview = await mouse(h, await h.ev(centerOf(`${ASIDE}?.querySelector('[data-rail-tab="overview"]')`)));
                const away = await polishWaitFor(h, `(${SELECTED_TAB}) === "overview"`, SHORT_MS);
                await h.ev(`document.activeElement?.blur()`);
                const pressed = await mouse(h, await h.ev(centerOf(`${layerOf(A.tabId)}?.querySelector('[data-chat-btw-link="${chat1}"]')`)));
                const back = await polishWaitFor(h, `!!${PANE} && (${SELECTED_TAB}) === "ask"`, SHORT_MS);
                await polishNap(600);
                const feed = await h.ev(FEED);
                const turns = await h.ev(TURNS);
                const store = await h.ev(STORE);
                const askBox = await h.ev(ASK_BOX);
                await shot(h, "5-first-link");
                await mouse(h, await h.ev(centerOf(`${PANE}?.querySelector('[data-rail-ask-tab="${chat2}"] [role="tab"]')`)));
                await polishNap(500);
                const secondAgain = await h.ev(FEED);
                rec(
                    `${name}: before the press the second chat's feed overflows and sits at its end; from Overview, the press puts the rail on Ask with the first chat's tab shown, its one turn alone in the feed, and the caret in the Ask box; the second chat's tab then opens where its feed was left (40px down), not at its end`,
                    atEnd?.overflows === true &&
                        atEnd.fromEnd <= END_PX &&
                        overview &&
                        away &&
                        pressed &&
                        back &&
                        feed?.tabs.map((t) => t.on).join() === "true,false" &&
                        feed.chats.map((c) => c.id).join() === chat1 &&
                        feed.chats[0].shown === true &&
                        turns.map((t) => t.question).join("|") === Q1 &&
                        secondAgain?.chats[0]?.id === chat2 &&
                        Math.abs(secondAgain.scrollTop - 40) <= 2 &&
                        (turns[0].text ?? "").includes(A1.slice(0, 16)) &&
                        store.open?.[A.blockId] === chat1 &&
                        askBox?.focused === true,
                    { atEnd, overview, away, pressed, back, feed, secondAgain, turns: turns.map((t) => ({ id: t.id, chat: t.chat, question: t.question })), open: store.open, askBox }
                );
            });

            // 6. A failed ask (wavesrv unreachable: the fake rejects): the error toast, the /btw back in Chat's box exactly as
            // typed, and no chat and no link added; nothing is typed into the agent
            await run("6. A failed /btw raises the error toast and comes back to Chat's box", async (name) => {
                await h.ev(`window.${FAKE_KEY}.fail = ${JSON.stringify(FAIL_WORDS)}`);
                await h.ev(`document.activeElement?.blur()`);
                const before = await askedCount();
                const chatsBefore = (await h.ev(FEED))?.tabs.length ?? -1;
                const linksBefore = (await h.ev(LINKS(A.tabId))).length;
                const text = `/btw ${Q_FAIL}`;
                const sent = await sendFromChat(A.tabId, text, before + 1);
                const toast = await polishWaitFor(h, `(${toastsTitled(TOAST_FAILED)})?.length > 0`, SHORT_MS);
                const back = await polishWaitFor(h, `(${boxText(A.tabId)}) === ${JSON.stringify(text)}`, SHORT_MS);
                await polishNap(400);
                const toasts = await h.ev(toastsTitled(TOAST_FAILED));
                const feed = await h.ev(FEED);
                const links = await h.ev(LINKS(A.tabId));
                const store = await h.ev(STORE);
                const typedToAgent = await typedTo(A.blockId);
                const pending = await h.ev(pendingBubbles(A.tabId));
                await shot(h, "6-failed");
                // the fake answers again, and the box is emptied the way a person empties it, so nothing later sends it
                await h.ev(`window.${FAKE_KEY}.fail = null`);
                await h.ev(`(${chatBox(A.tabId)})?.focus()`);
                const ctrlOrMeta = (await h.ev(`/Mac/i.test(navigator.platform)`)) ? 4 : 2;
                for (const type of ["keyDown", "keyUp"]) await h.cdp("Input.dispatchKeyEvent", { type, key: "a", code: "KeyA", windowsVirtualKeyCode: 65, modifiers: ctrlOrMeta, commands: ["selectAll"] });
                await pressKey(h, { key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 });
                rec(
                    `${name}: the toast "${TOAST_FAILED}" comes with the failure's own words, the Chat box holds \`${text}\` again, the scroll holds as many chats as before (no third chat) and so do the links, the store holds the same two chats, and nothing is typed into the agent or left pending`,
                    sent.went &&
                        toast &&
                        toasts?.length === 1 &&
                        (toasts[0].message ?? "").includes(FAIL_WORDS) &&
                        back &&
                        chatsBefore === 2 &&
                        feed?.tabs.length === chatsBefore &&
                        links?.length === linksBefore &&
                        store.chats?.[A.blockId]?.length === 2 &&
                        typedToAgent.length === 0 &&
                        pending === 0,
                    { sent, toasts, chatsBefore, chats: feed?.tabs.length ?? null, linksBefore, links: links?.length, store: store.chats, typedToAgent, pending }
                );
            });

            // 7. A /btw to the sleeping agent: no wake, the rail on Ask with the new chat in the scroll, sonnet's answer with its
            // "asleep" fallback (the fake answers as wavesrv does for a sleeping block), the agent still asleep. "Ask the whole
            // session" is under the answer of a Claude agent.
            await run("7. A /btw to a sleeping agent is answered by sonnet and wakes nothing", async (name) => {
                await AC.focusAgent(h, S.tabId);
                const up = await polishWaitFor(h, `!!${chatBox(S.tabId)} && !!${layerOf(S.tabId)}?.querySelector("[data-chat-asleep]")`, WAIT_MS);
                await polishNap(500);
                await setRail(h, true);
                const before = await askedCount();
                const sent = await sendFromChat(S.tabId, `/btw ${Q_SLEEP}`, before + 1);
                const opened = await polishWaitFor(h, `!!${PANE} && (${SELECTED_TAB}) === "ask" && ${PANE}?.getAttribute("data-rail-ask") === ${JSON.stringify(S.blockId)}`, SHORT_MS);
                await polishNap(500);
                const asked = (await askedAll()).slice(before);
                const chatS = (await chatIds(S.blockId))[0] ?? null;
                const m = chatS != null ? await lastMsgId(chatS) : null;
                const queued = await h.ev(TURNS);
                if (chatS != null) {
                    await push(chatS, m, "answering", { model: "sonnet", fallback: "asleep", startts: Date.now() });
                    await polishNap(300);
                    await push(chatS, m, "done", { answer: A_SLEEP, model: "sonnet", fallback: "asleep" });
                }
                await polishWaitFor(h, `(${TURNS}).some((t) => t.text != null && t.text.includes(${JSON.stringify(A_SLEEP.slice(0, 16))}))`, SHORT_MS);
                await polishNap(500);
                const read = {
                    feed: await h.ev(FEED),
                    turns: await h.ev(TURNS),
                    tag: await h.ev(BTW_TAG),
                    model: await h.ev(MODEL),
                    whole: await h.ev(WHOLE),
                    typedToAgent: await typedTo(S.blockId),
                    wakes: await wakes(),
                    stillAsleep: await h.ev(`!!${layerOf(S.tabId)}?.querySelector("[data-chat-asleep]")`),
                    chatBox: await h.ev(boxText(S.tabId)),
                };
                // the tooltip that says why sonnet answered: written on the label as an attribute, or drawn when it is hovered
                const modelAt = await h.ev(centerOf(`${PANE}?.querySelector("[data-rail-ask-model]")`));
                if (modelAt != null) {
                    await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: Math.round(modelAt.x), y: Math.round(modelAt.y) });
                    await polishNap(900);
                }
                read.tip = await h.ev(`document.body.innerText.includes("This agent is asleep")`);
                await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: 5 });
                await shot(h, "7-asleep");
                rec(
                    `${name}: no wake and nothing typed into the agent; the rail is on Ask with the new chat as the one chat of the scroll, its /btw question the first; the head reads "sonnet" and says the agent is asleep; "Ask the whole session" is under the answer; Chat still says Asleep`,
                    up &&
                        sent.went &&
                        asked.length === 1 &&
                        asked[0].btw === true &&
                        asked[0].blockid === S.blockId &&
                        asked[0].question === Q_SLEEP &&
                        opened &&
                        queued.length === 1 &&
                        queued[0].state === "queued" &&
                        read.feed?.chats.length === 1 &&
                        read.feed.chats[0].id === chatS &&
                        read.feed.chats[0].first === Q_SLEEP &&
                        read.feed.chats[0].rule === false &&
                        read.tag === true &&
                        read.turns.length === 1 &&
                        (read.turns[0].text ?? "").includes(A_SLEEP.slice(0, 16)) &&
                        read.model?.text === "sonnet" &&
                        (/asleep/i.test(read.model?.html ?? "") || read.tip === true) &&
                        (read.whole ?? "").includes("Ask the whole session") &&
                        read.typedToAgent.length === 0 &&
                        read.wakes.length === 0 &&
                        read.stillAsleep === true &&
                        read.chatBox === "",
                    { sent, asked, queued, read, chatS }
                );
            });

            // 8. A /btw from an agent row on the Cockpit: the box has no rail beside it, so the chat starts, an info toast says
            // so, and the agent's Ask tab holds the chat once the agent is opened. The rail stays folded away on the Cockpit.
            await run("8. A /btw typed in a Cockpit row's composer starts the chat and says where it is", async (name) => {
                await setRail(h, false);
                const liveOnlyWas = await AC.agentPage(
                    h,
                    `const model = agentsModel();
                    const was = globalStore.get(model.liveOnlyAtom);
                    globalStore.set(model.liveOnlyAtom, false);
                    return was;`
                );
                ctx.liveOnlyWas = liveOnlyWas;
                await h.goto("cockpit");
                const IDLE = `document.querySelector("[data-cockpit-surface] [data-idle-section]")`;
                const idleUp = await polishWaitFor(h, `!!${IDLE}`, WAIT_MS);
                if (idleUp && !(await h.ev(`${IDLE}.hasAttribute("data-open")`))) {
                    await h.ev(`${IDLE}.querySelector("h2")?.click()`);
                }
                const composerExpr = `[...document.querySelectorAll("[data-idle-section] [data-agent-composer] textarea")].find((t) => t.placeholder === ${JSON.stringify(`message ${NAME_C}…`)})`;
                const composer = await polishWaitFor(h, `!!(${composerExpr})`, SHORT_MS);
                const before = await askedCount();
                let typedIn = null;
                if (composer) {
                    await h.ev(`(${composerExpr})?.focus()`);
                    await h.cdp("Input.insertText", { text: `/btw ${Q_COCKPIT}` });
                    typedIn = await h.ev(`(${composerExpr})?.value ?? null`);
                    await pressKey(h, KEYS.enter);
                }
                const went = await polishWaitFor(h, `window.${FAKE_KEY}.asked.length >= ${before + 1}`, SHORT_MS);
                const toasted = await polishWaitFor(h, `(${toastsTitled(TOAST_ASKED)})?.length > 0`, SHORT_MS);
                await polishNap(400);
                const asked = (await askedAll()).slice(before);
                const toasts = await h.ev(toastsTitled(TOAST_ASKED));
                const railAfter = await h.ev(RAIL_OPEN);
                const boxAfter = await h.ev(`(${composerExpr})?.value ?? null`);
                await shot(h, "8-cockpit");
                // then the agent is opened: its Ask tab is in the strip and holds the chat
                await h.goto("agent");
                await AC.focusAgent(h, C.tabId);
                await setRail(h, true);
                const tabUp = await polishWaitFor(h, `!!${TAB}`, WAIT_MS);
                // a DOM click, as scenarios-rail-ask.mjs presses the tab: the rail is still sliding in, so a press at the tab's
                // centre read a moment ago can land where the tab no longer is
                await h.ev(`${TAB}?.click()`);
                const askUp = await polishWaitFor(h, `!!${PANE} && (${SELECTED_TAB}) === "ask"`, SHORT_MS);
                await polishNap(400);
                const feed = await h.ev(FEED);
                const turns = await h.ev(TURNS);
                const chatC = (await chatIds(C.blockId))[0] ?? null;
                await shot(h, "8-agent-ask");
                rec(
                    `${name}: the toast "${TOAST_ASKED}" says "${NAME_C}'s Ask tab has the answer", the box lets go of the text, no rail opens on the Cockpit, nothing is typed into the agent or woken; opening the agent shows its Ask tab with the one chat in the scroll, its first question the one typed`,
                    idleUp &&
                        composer &&
                        typedIn === `/btw ${Q_COCKPIT}` &&
                        went &&
                        asked.length === 1 &&
                        asked[0].btw === true &&
                        asked[0].blockid === C.blockId &&
                        asked[0].question === Q_COCKPIT &&
                        toasted &&
                        toasts?.length === 1 &&
                        toasts[0].message === `${NAME_C}'s Ask tab has the answer` &&
                        boxAfter === "" &&
                        railAfter === false &&
                        (await typedTo(C.blockId)).length === 0 &&
                        (await wakes()).length === 0 &&
                        tabUp &&
                        askUp &&
                        feed?.chats.length === 1 &&
                        feed.chats[0].id === chatC &&
                        feed.chats[0].first.includes("Is the cache still warm") &&
                        feed.chats[0].btw === true &&
                        turns.length === 1 &&
                        turns[0].question === Q_COCKPIT,
                    { idleUp, composer, typedIn, asked, toasts, boxAfter, railAfter, tabUp, askUp, feed, turns, chatC }
                );
            });

            return steps;
        },

        async teardown(h, ctx) {
            const step = async (what, fn) => {
                try {
                    await fn();
                } catch (e) {
                    console.error(`${NAME} teardown: ${what} failed: ${e?.message ?? e}`);
                }
            };
            await step("stop the toast log", () => stopToastLog(h));
            await step("remove the fake and forget the chats", () =>
                h.ev(`(() => { delete window.__sideChatFake; delete window.${FAKE_KEY}; window.__sideChatReset?.(); return true; })()`)
            );
            await step("remove the RPC mock", () => removeMock(h));
            if (ctx.liveOnlyWas != null) {
                await step("put the Live only setting back", () =>
                    AC.agentPage(h, `globalStore.set(agentsModel().liveOnlyAtom, ${JSON.stringify(ctx.liveOnlyWas)}); return true;`)
                );
            }
            await step("restore the roster", () => AC.restoreRoster(h));
            await step("close the fixture tabs", () => closeTabs(h, ctx));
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
