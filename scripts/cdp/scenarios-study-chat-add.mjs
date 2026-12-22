// English study mode, five more features (docs/superpowers/specs/2026-12-10-study-five-features-design.md, decision 2 and
// Builder's decisions): Add to words from Chat's selection (the right-click menu's item; the floating bar no longer has a
// button for it, canvas chat-word-meaning) and Quick translate's Add to notebook, which goes through the same addStudyWord.
// One scenario, study-chat-add, in these steps:
//
//   1  the bar         a word selected in a reply raises the floating bar with three buttons, Reply q, Copy c, Ask a (each key
//                      hinted, c since 68515fd06), and no Add to words
//   2  no w key        w with the word selected sends nothing to the notebook: the bar has no w and no shortcut of the Agent
//                      surface has one, so it is typed into the chat box like any letter no shortcut took (chattypeinto.ts,
//                      8c547fd79), and the selection and the bar go with the caret
//   3  the menu        the right-click menu lists Add to words (w) under Ask privately, and choosing it sends
//                      StudyWordAdd{word, sentence: the reply's sentence around it, source chat} for a phrase and toasts
//                      "Added …"
//   4  too long        a selection of 8 words chosen in the menu shows the refusal toast, sends nothing and keeps the
//                      selection to be shortened
//   5  Quick translate Add to notebook sends source lookup with the Vietnamese and toasts "Added …"; the same word added
//                      again after another one (the mock answers existed) toasts that it is already there
//   6  your own words  a phrase selected in a message of yours, which is plain text and no paragraph, is added with the
//                      whole message as its sentence
//
// A fixture Claude agent over a real tab and a written transcript, as scenarios-rail-ask.mjs makes them. No real agent is
// opened and no model is called: window.__studyChatAddMock answers studywordadd (the notebook it keeps answers `existed` for
// a word it has) and studycount, recording every call, and Quick translate's engine is stubbed the way scenarios-study-rail
// does it (window.__arcTranslateStub). Every other call goes on to whatever client was installed before. Keys, clicks and
// right-clicks are real CDP input events.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";

const WAIT_MS = 15000;
const SHORT_MS = 5000;
const PROJECT = "verify-study-chat-add";
const NAME = "study chat add";
const SESSION = "study-chat-add-session";
const MOCK_KEY = "__studyChatAddMock";
// the keys the scenario changes and puts back: Quick translate keeps its pair and its history in localStorage
const KEYS_TO_KEEP = ["agent.chatmode", "agent.rail.visible", "agent.rail.tab", "cockpit.rail.sections", "translate.pair", "translate.history"];
const KEY_W = { key: "w", code: "KeyW", text: "w", windowsVirtualKeyCode: 87 };
const BTN_W = 38;
const BTN_GAP = 2;

// what you typed (plain text, no stop in it) and the agent's reply: three sentences in one paragraph
const REQUEST = "can you check why the build is fail on windows, i think zig is not found";
const S1 = "The nightly job was flaky because the cache went stale.";
const S2 = "I cleared the cache, and the job passes now.";
const S3 = "A short TTL would keep it from drifting again, so please review the change when you can.";
const REPLY = `${S1} ${S2} ${S3}`;
// the selections: a word (step 2), a phrase of four words (3), eight words (4) and a phrase of the message of yours (6)
const WORD = "flaky";
const PHRASE = "keep it from drifting";
const LONG = "I cleared the cache, and the job passes";
const YOURS = "zig is not found";
const REFUSAL = "Pick a word or a short phrase (6 words at most)";
// Quick translate (step 5): an English word with its Vietnamese from the stub, and another to look up between
const LOOKUP_WORD = "regression";
const LOOKUP_VI = "lỗi tái phát";
const OTHER_WORD = "stale";

// --- page expressions -------------------------------------------------------------------------------------------------

const layerOf = (id) => `document.querySelector('[data-agent-chat="${id}"]')`;
// the first prose of the agent's Chat that holds `phrase`
const proseWith = (id, phrase) =>
    `[...(${layerOf(id)}?.querySelectorAll("[data-chat-prose]") ?? [])].find((el) => (el.textContent ?? "").includes(${JSON.stringify(phrase)}))`;
// the bubble of your first message
const YOUR_BUBBLE = (id) => `${layerOf(id)}?.querySelector("[data-chat-conversation] [data-user-prompt]")`;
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
const SELECTED_TEXT = `window.getSelection().toString()`;
// the text of the agent's chat box (where a letter no shortcut took is typed), or null with no box
const CHAT_BOX_TEXT = (id) => `(() => { const b = ${layerOf(id)}?.querySelector("[data-chat-input]"); return b ? (b.textContent ?? "").trim() : null; })()`;
const BAR_UP = `!!document.querySelector("[data-chat-quote-bar]")`;
const ADD_BUTTON = `document.querySelector("[data-chat-quote-add]")`;
const ADD_ITEM = `document.querySelector("[data-context-menu] [data-chat-add-word]")`;
// the floating bar as drawn: its width and, left to right, each button's label, key hint and title
const BAR = `(() => {
    const bar = document.querySelector("[data-chat-quote-bar]");
    if (bar == null) return null;
    const r = bar.getBoundingClientRect();
    const buttons = [...bar.querySelectorAll("button")].map((b) => {
        const br = b.getBoundingClientRect();
        return {
            label: b.getAttribute("aria-label"),
            hint: (b.textContent ?? "").trim().toLowerCase(),
            title: b.getAttribute("title"),
            icon: !!b.querySelector("svg"),
            left: br.left,
            right: br.right,
            top: Math.round(br.top),
            width: Math.round(br.width),
        };
    });
    return { width: Math.round(r.width), right: Math.round(r.right), vw: window.innerWidth, buttons };
})()`;
// the right-click menu's items in order, and whether Add to words wears its w accel
const MENU = `(() => {
    const items = [...document.querySelectorAll("[data-context-menu] [data-menu-item]")].map((el) => el.getAttribute("data-menu-item"));
    const add = ${ADD_ITEM};
    return { items, addAccel: add ? /add to words\\s*w$/i.test((add.textContent ?? "").trim()) : null };
})()`;
// what the toasts on screen say
const TOASTS = `[...document.querySelectorAll("[data-notification-toast]")].map((t) => (t.textContent ?? "").replace(/\\s+/g, " ").trim())`;
const TOAST_HOLDS = (text) => `${TOASTS}.some((t) => t.includes(${JSON.stringify(text)}))`;
const ADDED_TOAST = (word) => `Added “${word}” to your words. Its meaning comes in a moment.`;
const EXISTED_TOAST = (word) => `“${word}” is already in your words.`;

// Quick translate's panel, its box and Add to notebook button as drawn (as scenarios-study-rail has them)
const TRANSLATE_NAV = `document.querySelector("[data-nav-translate]")`;
const TRANSLATE_PANEL = `document.querySelector("[data-translate-panel]")`;
const TRANSLATE_INPUT = `document.querySelector("[data-translate-input]")`;
const TRANSLATE_OUTPUT = `(document.querySelector("[data-translate-output]")?.textContent ?? "")`;
const NOTEBOOK_BUTTON = `document.querySelector("[data-translate-add]")`;
const NOTEBOOK_READ = `(() => {
    const b = ${NOTEBOOK_BUTTON};
    return b
        ? {
              text: (b.textContent ?? "").replace(/\\s+/g, " ").trim(),
              added: b.hasAttribute("data-added"),
              error: document.querySelector("[data-translate-add-error]") != null,
          }
        : null;
})()`;
// the stub of Quick translate's engine: the word has a Vietnamese answer, anything else is echoed behind its target
const TRANSLATE_STUB = `(() => {
    const vi = ${JSON.stringify({ [LOOKUP_WORD]: LOOKUP_VI })};
    window.__arcTranslateStub = (req) => ({
        translation: (req.target === "vi" && vi[req.text]) || "[" + req.target + "] " + req.text,
        source: req.source === "auto" ? "en" : req.source,
    });
    return true;
})()`;
const TRANSLATE_CLEANUP = `(() => { delete window.__arcTranslateStub; return true; })()`;

export default function (kit) {
    const { waveService, polishWaitFor, polishNap, ahReload, GRID_KEY, GRID_EMPTY } = kit;
    const { makeTab, closeTabs } = AC.tabFixtures({ waveService });

    const roster = (ctx) => [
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
        },
    ];

    // --- input ------------------------------------------------------------------------------------------------------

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
    // A click at the middle of the element `expr` evaluates to; false when none is drawn. Something still moving into place is
    // clicked where it settles.
    async function click(h, expr) {
        const measure = () =>
            h.ev(`(() => {
                const el = ${expr};
                if (!el) return null;
                const r = el.getBoundingClientRect();
                return r.width > 0 && r.height > 0 ? { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) } : null;
            })()`);
        let box = await measure();
        for (let i = 0; i < 8 && box != null; i++) {
            await polishNap(120);
            const again = await measure();
            const steady = again != null && again.x === box.x && again.y === box.y;
            box = again;
            if (steady) break;
        }
        return mouse(h, box, "left");
    }
    // the w key, as a person presses it (text on the press, so a box that took it would show it)
    async function pressW(h) {
        await h.cdp("Input.dispatchKeyEvent", { type: "keyDown", ...KEY_W });
        await h.cdp("Input.dispatchKeyEvent", { type: "keyUp", key: KEY_W.key, code: KEY_W.code, windowsVirtualKeyCode: KEY_W.windowsVirtualKeyCode });
        await polishNap(300);
    }
    // what the person does to empty a chat box: select its text and delete it (a box with nothing in it is left as it is)
    async function emptyChatBox(h, id) {
        const there = await h.ev(`(() => {
            const b = ${layerOf(id)}?.querySelector("[data-chat-input]");
            if (!b) return false;
            b.focus();
            document.execCommand("selectAll");
            return true;
        })()`);
        if (!there) return false;
        for (const type of ["keyDown", "keyUp"]) {
            await h.cdp("Input.dispatchKeyEvent", { type, key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 });
        }
        await polishNap(200);
        return true;
    }
    // the Escape key, which closes a right-click menu
    async function pressEscape(h) {
        for (const type of ["keyDown", "keyUp"]) {
            await h.cdp("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
        }
        await polishNap(200);
    }
    // what the person does in a box that already holds text: select it all and type over it
    async function retype(h, expr, text) {
        await h.ev(`(() => { const i = ${expr}; i.focus(); i.select(); return true; })()`);
        await h.cdp("Input.insertText", { text });
        await polishNap(200);
    }
    // Quick translate's language pair through its selects, the setter React does not wrap and then the change event it listens
    // for (as rail-translate does); true once both read as asked
    const setTranslatePair = (h, source, target) =>
        h.ev(`(() => {
            const set = (which, value) => {
                const sel = document.querySelector("[data-translate-" + which + "]");
                if (!sel) return false;
                if (sel.value !== value) {
                    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(sel, value);
                    sel.dispatchEvent(new Event("change", { bubbles: true }));
                }
                return sel.value === value;
            };
            return set("source", ${JSON.stringify(source)}) && set("target", ${JSON.stringify(target)});
        })()`);

    async function shot(h, name) {
        try {
            await h.shot(`cdp-shots/study-chat-add-${name}.png`);
        } catch (e) {
            console.error(`study-chat-add: the shot ${name} failed: ${e?.message ?? e}`);
        }
    }

    // --- the RPC mock -----------------------------------------------------------------------------------------------

    // Stands in for wavesrv on the two study calls an add makes: StudyWordAdd answers the card of the word, `existed` once the
    // notebook it keeps already has it (case aside), and StudyCount (Quick translate counts every lookup) answers nothing; both
    // are recorded in window.<MOCK_KEY>.calls. Every other call goes on to whatever client was installed before.
    async function installMock(h) {
        const got = await AC.agentPage(
            h,
            `const api = (await mod("app/store/wshclientapi.ts")).RpcApi;
            if (!api || typeof api.setMockRpcClient !== "function") return "no-api";
            if (window.${MOCK_KEY}) return "already-installed";
            const prev = api.mockClient ?? null;
            const m = { api, prev, calls: [], have: new Set() };
            api.setMockRpcClient({
                mockWshRpcCall(client, command, data, opts) {
                    if (command === "studywordadd") {
                        m.calls.push({ command, data });
                        const key = String(data.word).toLowerCase();
                        const existed = m.have.has(key);
                        m.have.add(key);
                        return Promise.resolve({
                            word: { word: data.word, vi: data.vi, source: data.source, added: Date.now(), due: Date.now(), interval: 0, strength: 0, reps: 0, lapses: 0 },
                            existed,
                        });
                    }
                    if (command === "studycount") {
                        m.calls.push({ command, data });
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
    const adds = (h) => h.ev(`(window.${MOCK_KEY}?.calls ?? []).filter((c) => c.command === "studywordadd").map((c) => c.data)`);
    // takes every toast down, so a step reads only what it caused
    const clearToasts = async (h) => {
        await AC.agentPage(
            h,
            `const N = await mod("app/cockpit/notificationstore.ts");
            for (const t of globalStore.get(N.toastsAtom)) N.dismissToast(t.id);
            return true;`
        );
        await polishWaitFor(h, `document.querySelectorAll("[data-notification-toast]").length === 0`, SHORT_MS);
    };

    // --- the scenario -----------------------------------------------------------------------------------------------

    const scenario = {
        name: "study-chat-add",
        surface: "agent",
        async arrange(h) {
            const ctx = { dir: mkdtempSync(join(tmpdir(), "verify-study-chat-add-")), prev: {} };
            let at = "reading the keys";
            try {
                for (const k of [GRID_KEY, ...KEYS_TO_KEEP]) ctx.prev[k] = await h.ev(`localStorage.getItem(${JSON.stringify(k)})`);

                at = "writing the transcript";
                ctx.transcript = AC.writeTranscript(ctx.dir, SESSION, [
                    AC.userText(REQUEST, { cwd: ctx.dir, sessionId: SESSION, ts: new Date(Date.now() - 600_000).toISOString() }),
                    AC.assistantText(REPLY, { cwd: ctx.dir, sessionId: SESSION, ts: new Date(Date.now() - 598_000).toISOString() }),
                ]);

                // a known rail: open, Overview, and the agent on Chat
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

                // installed before the roster, so the agent's first reads go through the mock
                at = "installing the RPC mock";
                await installMock(h);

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
                rec("0. the fixture agent, its transcript and the RPC mock", false, ctx.arrangeError);
                return steps;
            }
            const A = ctx.tab.tabId;
            await h.cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
            await AC.focusAgent(h, A);

            const until = (expr, ms = SHORT_MS) => polishWaitFor(h, expr, ms);
            // nothing selected, nothing focused (the w key is not taken by a box) and no toast or menu left from the step before
            const clean = async () => {
                await h.ev(`(() => { document.activeElement?.blur(); window.getSelection().removeAllRanges(); return true; })()`);
                if (await h.ev(`document.querySelector("[data-context-menu]") != null`)) await pressEscape(h);
                await clearToasts(h);
            };

            // the agent's own Chat is up with its reply and its chat box is mounted
            const ready = await until(
                `(${layerOf(A)}?.textContent ?? "").includes(${JSON.stringify(S1)}) && !!${layerOf(A)}?.querySelector("[data-chat-input]")`,
                WAIT_MS
            );
            await polishNap(500);

            // 1. a word selected in a reply raises the bar with three buttons: Reply, Copy and Ask, no Add to words. Each hints
            // its bare key (q, c, a): c copies the selection since 68515fd06
            await run("1. the bar", async (name) => {
                await clean();
                const sel = await h.ev(SELECT(proseWith(A, WORD), WORD));
                const barUp = await until(BAR_UP);
                await polishNap(300);
                const bar = await h.ev(BAR);
                const noAdd = await h.ev(`${ADD_BUTTON} == null`);
                await shot(h, "1-bar");
                const gaps = bar?.buttons.slice(1).map((b, i) => b.left - bar.buttons[i].right) ?? [];
                rec(
                    `${name}: selecting "${WORD}" in the reply raises the floating bar with three buttons side by side, ↩ q, Copy c and Ask privately a (each an icon, its bare key hinted; ${BTN_W}px wide, ${BTN_GAP}px apart), ${BTN_W * 3 + BTN_GAP * 2}px in all and inside the window, and no Add to words button`,
                    ready &&
                        sel &&
                        barUp &&
                        bar != null &&
                        noAdd &&
                        bar.buttons.map((b) => b.label).join() === "Reply,Copy,Ask privately" &&
                        bar.buttons.map((b) => b.hint).join() === "q,c,a" &&
                        bar.buttons.every((b) => b.icon && b.width === BTN_W && b.top === bar.buttons[0].top) &&
                        gaps.length === 2 &&
                        gaps.every((g) => Math.abs(g - BTN_GAP) < 0.6) &&
                        Math.abs(bar.width - (BTN_W * 3 + BTN_GAP * 2)) <= 1 &&
                        bar.right <= bar.vw,
                    { ready, sel, barUp, bar, gaps, noAdd }
                );
            });

            // 2. w is no key of the bar's, and no shortcut of the Agent surface has it: it sends nothing to the notebook. A letter
            // typed with the focus off every field goes into the focused agent's chat box when no shortcut took it (agentsurface.tsx,
            // chattypeinto.ts, 8c547fd79), the bar's capture handler taking q, c and a only, so w lands in the box and the caret
            // goes there with it, off the selection and the bar. The box is emptied after, for the steps that follow.
            await run("2. no w key", async (name) => {
                await clean();
                const before = (await adds(h)).length;
                const sel = await h.ev(SELECT(proseWith(A, WORD), WORD));
                const barUp = await until(BAR_UP);
                await pressW(h);
                await polishNap(600);
                const after = (await adds(h)).length;
                const typed = await h.ev(CHAT_BOX_TEXT(A));
                const stillUp = await h.ev(BAR_UP);
                const selected = await h.ev(SELECTED_TEXT);
                const emptied = await emptyChatBox(h, A);
                rec(
                    `${name}: with "${WORD}" selected, w sends no StudyWordAdd (the call count stays ${before}) and is typed into the chat box like any letter no shortcut took (the box reads "w"), the selection and the bar leaving with the caret`,
                    sel && barUp && after === before && typed === "w" && !stillUp && selected === "",
                    { sel, barUp, before, after, typed, stillUp, selected, emptied }
                );
            });

            // 3. the right-click menu: Add to words under Ask privately wearing w; choosing it adds a phrase with its own sentence
            await run("3. the menu adds a phrase", async (name) => {
                await clean();
                const before = (await adds(h)).length;
                const sel = await h.ev(SELECT(proseWith(A, PHRASE), PHRASE));
                const barUp = await until(BAR_UP);
                await mouse(h, await h.ev(SELECTION_POINT), "right");
                const menuUp = await until(`!!${ADD_ITEM}`);
                const menu = await h.ev(MENU);
                await shot(h, "3-menu");
                const chose = await click(h, ADD_ITEM);
                const toasted = await until(TOAST_HOLDS(ADDED_TOAST(PHRASE)));
                const toasts = await h.ev(TOASTS);
                const sent = (await adds(h)).slice(before);
                const menuGone = await until(`document.querySelector("[data-context-menu]") == null`);
                const selected = await h.ev(SELECTED_TEXT);
                rec(
                    `${name}: right-clicking "${PHRASE}" lists Reply, Copy, Copy as markdown, Ask privately, Add to words (wearing w), Save as idea, Save for later, Add note in that order; choosing Add to words sends one StudyWordAdd{word "${PHRASE}", sentence "${S3}", source chat}, shows its added toast and takes the selection away`,
                    sel &&
                        barUp &&
                        menuUp &&
                        JSON.stringify(menu.items) ===
                            JSON.stringify(["Reply", "Copy", "Copy as markdown", "Ask privately", "Add to words", "Save as idea", "Save for later", "Add note"]) &&
                        menu.addAccel === true &&
                        chose &&
                        sent.length === 1 &&
                        sent[0].word === PHRASE &&
                        sent[0].sentence === S3 &&
                        sent[0].source === "chat" &&
                        toasted &&
                        menuGone &&
                        selected === "",
                    { sel, barUp, menuUp, menu, chose, sent, toasts, toasted, menuGone, selected }
                );
            });

            // 4. eight words are no word: the menu's Add to words shows the refusal toast, sends nothing and the selection stays.
            // The real press on the menu's row collapses the page's selection (the rows are plain text), and a refused add puts
            // it back (chatquotemenu.tsx reselect), a frame after the menu has closed: the step waits for it
            await run("4. eight words are refused", async (name) => {
                await clean();
                const before = (await adds(h)).length;
                const sel = await h.ev(SELECT(proseWith(A, LONG), LONG));
                const barUp = await until(BAR_UP);
                await mouse(h, await h.ev(SELECTION_POINT), "right");
                const menuUp = await until(`!!${ADD_ITEM}`);
                const chose = await click(h, ADD_ITEM);
                const toasted = await until(TOAST_HOLDS(REFUSAL));
                const toasts = await h.ev(TOASTS);
                const after = await adds(h);
                const kept = await until(`${SELECTED_TEXT} === ${JSON.stringify(LONG)}`);
                const selected = await h.ev(SELECTED_TEXT);
                rec(
                    `${name}: with 8 words selected, the menu's Add to words shows the toast "${REFUSAL}" and sends no StudyWordAdd (the call count stays ${before}); the selection stays so it can be shortened`,
                    sel && barUp && menuUp && chose && toasted && after.length === before && kept && selected === LONG,
                    { sel, barUp, menuUp, chose, toasted, toasts, before, after: after.length, kept, selected }
                );
            });

            // 5. Quick translate's Add to notebook is the same add, source lookup; the word again is already there
            await run("5. Quick translate", async (name) => {
                await clean();
                const before = (await adds(h)).length;
                await h.ev(TRANSLATE_STUB);
                // the rail's Translate button toggles the panel, so press it only when the panel is not up already
                const opened = (await h.ev(`!!${TRANSLATE_PANEL}`)) || (await click(h, TRANSLATE_NAV));
                const up = await until(`!!${TRANSLATE_PANEL}`, WAIT_MS);
                const paired = await setTranslatePair(h, "en", "vi");
                await retype(h, TRANSLATE_INPUT, LOOKUP_WORD);
                const shown = await until(`!!${NOTEBOOK_BUTTON}`, WAIT_MS);
                const output = await h.ev(TRANSLATE_OUTPUT);
                const first = await h.ev(NOTEBOOK_READ);

                // the first add: sent as a lookup with its Vietnamese, toasted as added, the button reads Added
                await clearToasts(h);
                const pressed = await click(h, NOTEBOOK_BUTTON);
                const added = await until(`!!document.querySelector("[data-translate-add][data-added]")`, WAIT_MS);
                const toasted = await until(TOAST_HOLDS(ADDED_TOAST(LOOKUP_WORD)));
                const afterFirst = await h.ev(NOTEBOOK_READ);
                const sent = (await adds(h)).slice(before);

                // another word, then the same one again: the button is ready for it, and the notebook (the mock) has it
                await retype(h, TRANSLATE_INPUT, OTHER_WORD);
                await until(`${TRANSLATE_OUTPUT}.startsWith("[vi] ")`, WAIT_MS);
                await retype(h, TRANSLATE_INPUT, LOOKUP_WORD);
                const again = await until(`${TRANSLATE_OUTPUT} === ${JSON.stringify(LOOKUP_VI)} && !!${NOTEBOOK_BUTTON} && !document.querySelector("[data-translate-add][data-added]")`, WAIT_MS);
                await clearToasts(h);
                const pressedAgain = await click(h, NOTEBOOK_BUTTON);
                const existed = await until(TOAST_HOLDS(EXISTED_TOAST(LOOKUP_WORD)));
                await polishNap(300);
                const toastsAgain = await h.ev(TOASTS);
                const afterSecond = await h.ev(NOTEBOOK_READ);
                const sentAll = (await adds(h)).slice(before);
                await shot(h, "5-existed");

                // leave the panel and the rail as they were: the box emptied, the panel closed
                await h.ev(`document.querySelector("[data-translate-clear]")?.click() ?? false`);
                await click(h, TRANSLATE_NAV);
                const closed = await until(`!${TRANSLATE_PANEL}`, WAIT_MS);
                await h.ev(TRANSLATE_CLEANUP);
                rec(
                    `${name}: in Quick translate (en to vi) "${LOOKUP_WORD}" is answered "${LOOKUP_VI}" and shows "Add to notebook"; pressing it sends one StudyWordAdd{word, vi "${LOOKUP_VI}", source lookup} (no sentence), shows "${ADDED_TOAST(LOOKUP_WORD)}" and the button reads "Added"; after "${OTHER_WORD}" the same word added again (the mock answers existed) shows "${EXISTED_TOAST(LOOKUP_WORD)}", sends it a second time and the button reads "Added" with no error line`,
                    opened &&
                        up &&
                        paired &&
                        shown &&
                        output === LOOKUP_VI &&
                        first?.text === "Add to notebook" &&
                        first.added === false &&
                        pressed &&
                        added &&
                        toasted &&
                        sent.length === 1 &&
                        sent[0].word === LOOKUP_WORD &&
                        sent[0].vi === LOOKUP_VI &&
                        sent[0].source === "lookup" &&
                        Object.keys(sent[0]).sort().join() === "source,vi,word" &&
                        afterFirst?.text === "Added" &&
                        afterFirst.added === true &&
                        afterFirst.error === false &&
                        again &&
                        pressedAgain &&
                        existed &&
                        sentAll.length === 2 &&
                        sentAll[1].word === LOOKUP_WORD &&
                        sentAll[1].source === "lookup" &&
                        afterSecond?.text === "Added" &&
                        afterSecond.error === false &&
                        closed,
                    { opened, up, paired, shown, output, first, pressed, added, toasted, afterFirst, sent, again, pressedAgain, existed, toastsAgain, afterSecond, sentAll, closed }
                );
            });

            // 6. a phrase selected in a message of yours (plain text, no paragraph) is added with the whole message as its sentence
            await run("6. your own words", async (name) => {
                await AC.focusAgent(h, A);
                await clean();
                const before = (await adds(h)).length;
                const sel = await h.ev(SELECT(YOUR_BUBBLE(A), YOURS));
                const barUp = await until(BAR_UP);
                await mouse(h, await h.ev(SELECTION_POINT), "right");
                await until(`!!${ADD_ITEM}`);
                await click(h, ADD_ITEM);
                const toasted = await until(TOAST_HOLDS(ADDED_TOAST(YOURS)));
                const sent = (await adds(h)).slice(before);
                rec(
                    `${name}: with "${YOURS}" selected in your own message, the menu's Add to words sends one StudyWordAdd{word "${YOURS}", sentence the whole message (it holds no full stop), source chat} and shows its added toast`,
                    sel &&
                        barUp &&
                        toasted &&
                        sent.length === 1 &&
                        sent[0].word === YOURS &&
                        sent[0].sentence === REQUEST &&
                        sent[0].source === "chat",
                    { sel, barUp, toasted, sent }
                );
            });

            return steps;
        },

        async teardown(h, ctx) {
            const step = async (what, fn) => {
                try {
                    await fn();
                } catch (e) {
                    console.error(`study-chat-add teardown: ${what} failed: ${e?.message ?? e}`);
                }
            };
            await step("clear the selection and the toasts", () => clearToasts(h));
            await step("take down the translate stub", () => h.ev(TRANSLATE_CLEANUP));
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
