// English study mode (docs/superpowers/specs/2026-12-09-english-study-mode-design.md): the Study tab on the Agent
// surface's rail, its Today and Notebook sub-tabs. The scenario study-rail shows the board Study.dc.html:
//
//   study-rail: a fixture Claude agent whose rail has the Study tab, last of the icon tabs and at Overview's own width,
//   with a dot while today's practice is not done (1). Today (1-6): the first question with an empty box and a Check that
//   waits for an answer (1); a typed answer checked, the box busy meanwhile, then the Fix rows, Read this aloud with
//   Listen and `Next: STAR story` (2); Next to the star question with its `from <file>` line (3); a failed check keeping
//   the answer and saying so, and the retry that works (4); all three done: the summary line and no dot (5); the nudge,
//   `English only has been off for 4 days.` with its two buttons, Turn it back on and Not this week each reaching
//   StudySet (6). Notebook (7-9): Review N cards, the newest words first with their sentences and the `you looked up` tag,
//   and the mistakes met more than once with their counts (7); the empty first week, with and without English only on
//   (8). Quick translate (9): an English word shows Add to notebook and counts one lookup, the button sends the word with
//   source lookup and reads Added, and a sentence of more than four words shows no button and counts nothing. Review N
//   cards opening the Study surface (10, which needs the Words route of the Study surface task).
//
// The study RPCs are stubbed in the page, as scenarios-chat-suggest-card.mjs mocks wavesrv: window.__studyRailMock answers
// studystate, studyset, studytoday, studytodaycheck, studywords, studycount and studywordadd from its own data and records
// the calls it was given; no real agent runs and no model is called. Quick translate's engine is stubbed the way
// rail-translate does it (window.__arcTranslateStub), so Google is never asked. Every other call goes on to whatever client
// was installed before. The scenario changes the data between steps and has the stores read it again (a stand-in for a
// `study:changed` event). Keys, typing and clicks are real CDP input events.
//
// A fixture Claude agent over a real tab and the page's dev mock roster, as scenarios-rail-ask.mjs makes them.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";

const WAIT_MS = 15000;
const SHORT_MS = 5000;
const PROJECT = "verify-study-rail";
const NAME = "study rail";
const MOCK_KEY = "__studyRailMock";
// translate.pair and translate.history: step 9 types into Quick translate, which keeps its pair and its history there
const KEYS_TO_KEEP = [
    "agent.chatmode",
    "agent.rail.visible",
    "agent.rail.tab",
    "cockpit.rail.sections",
    "translate.pair",
    "translate.history",
];
// how long the stubbed Check takes, long enough to read its busy state
const CHECK_MS = 1500;

// --- what wavesrv would answer ----------------------------------------------------------------------------------------

const DATE = "2026-12-09";
const NOTES = "C:\\verify-study-notes";
const STATE = (patch = {}) => ({
    englishonly: true,
    level: "Easy",
    levelsince: Date.now() - 86_400_000,
    offdays: 0,
    nudge: false,
    todaydone: 0,
    due: 12,
    words: 4,
    notesdir: NOTES,
    ...patch,
});
const INTRO_Q = "Introduce yourself in about one minute.";
const STAR_Q = "Tell me about a time you fixed a production incident under pressure.";
const TECH_Q = "Explain your thesis in two minutes.";
const TODAY = (patch = {}) => ({
    date: DATE,
    notesdir: NOTES,
    items: [
        { kind: "intro", question: INTRO_Q, done: false },
        { kind: "star", question: STAR_Q, file: "interview-answers.md", heading: "Payment incident", done: false },
        { kind: "technical", question: TECH_Q, file: "thesis-notes.md", heading: "Summary", done: false },
    ],
    ...patch,
});
// what Check answers for each item, by index
const RESULTS = [
    {
        fixes: [
            { wrong: "I am working", right: "I have been working", why: "nói về cả khoảng thời gian: present perfect", kind: "present perfect" },
            { wrong: "since 3 years", right: "for 3 years", why: "for đi với khoảng thời gian", kind: "for vs since" },
        ],
        readaloud: "Hi, I'm Quang. I've been working as a software engineer for three years, mostly on backend systems.",
    },
    {
        fixes: [
            { wrong: "is down", right: "went down", why: "kể chuyện quá khứ dùng quá khứ đơn", kind: "past tense in stories" },
            { wrong: "check / see", right: "checked / saw", why: "cùng lỗi trên", kind: "past tense in stories" },
        ],
        readaloud:
            "Last year, our payment service went down at night. I checked the logs, found the connection pool was full, restarted it, and added a limit so it couldn't happen again.",
    },
    { fixes: [], readaloud: "My thesis asks whether a model can spot a rare attack in network logs." },
];
const SUMMARY = "Done for today. Most common slip: past tense in stories.";
const ANSWER_1 = "I am working as a software engineer since 3 years.";
const ANSWER_2 = "Last year our payment service is down in the night. I check the log and see the pool is full.";
const NUDGE_STATE = (patch = {}) => STATE({ englishonly: false, offdays: 4, nudge: true, todaydone: 3, ...patch });

const t0 = Date.now();
const WORDS = {
    words: [
        { word: "flaky", pos: "adj", vi: "không ổn định, lúc được lúc không", sentence: "The Windows test is flaky: it fails about once in ten runs.", source: "reply", added: t0 - 4000 },
        { word: "strip", pos: "v", vi: "bỏ bớt (symbols, metadata)", sentence: "Do you want to keep them, or should I strip them?", source: "reply", added: t0 - 3000 },
        { word: "heads-up", pos: "n", vi: "báo trước một tiếng", sentence: "Heads-up: the installer is 3 MB bigger.", source: "paste", added: t0 - 2000 },
        { word: "workaround", pos: "n", vi: "cách lách tạm", sentence: "This is a workaround until the upstream fix lands.", source: "lookup", tags: ["looked up"], added: t0 - 1000 },
    ].map((w) => ({ due: t0, interval: 0, strength: 0, reps: 0, lapses: 0, ...w })),
    mistakes: [
        { kind: "present tense in past stories", week: 1, total: 5 },
        { kind: "is + verb", example: '"is fail" → "is failing / failed"', week: 2, total: 7 },
        { kind: "missing the", week: 1, total: 1 },
        { kind: "discuss about", example: '"discuss about" → "discuss"', week: 0, total: 3 },
    ],
};
const EMPTY_WORDS = { words: [], mistakes: [] };
// the board's empty Notebook, and the same line once English only is on
const EMPTY_OFF =
    "Words worth learning from the replies you read land here, each with the sentence it came from. Turn on English only in any chat to start.";
const EMPTY_ON = "Words worth learning from the replies you read land here, each with the sentence it came from.";

// Quick translate (step 9): an English word, the Vietnamese the stub gives it, and a sentence too long to be a lookup
const LOOKUP_WORD = "regression";
const LOOKUP_VI = "lỗi tái phát";
const LOOKUP_SENTENCE = "The regression test is flaky on Windows today";

// --- page expressions -------------------------------------------------------------------------------------------------

const ASIDE = `document.querySelector('aside[aria-label="Agent details"]')`;
const TAB = `${ASIDE}?.querySelector('[data-rail-tab="study"]')`;
const PANE = `${ASIDE}?.querySelector("[data-rail-study]")`;
const ASIDE_WIDTH = `Math.round(${ASIDE}?.getBoundingClientRect().width ?? 0)`;
const TAB_DOT = `!!${TAB}?.querySelector("[data-rail-tab-dot]")`;
const FLAT = `((el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim())`;

// the Today sub-tab as drawn: null while the pane is not on screen
const TODAY_READ = `(() => {
    const flat = ${FLAT};
    const pane = ${PANE};
    if (!pane) return null;
    const q = (s) => pane.querySelector(s);
    const text = (s) => (q(s) ? flat(q(s)) : null);
    const check = q("[data-study-check]");
    const answer = q("[data-study-answer]");
    const listen = q("[data-study-listen]");
    return {
        sub: pane.querySelector('[data-study-sub][aria-selected="true"]')?.getAttribute("data-study-sub") ?? null,
        subDot: !!q('[data-study-sub="today"] [data-study-sub-dot]'),
        loading: !!q("[data-study-loading]"),
        nudge: text("[data-study-nudge]"),
        nudgeOn: text("[data-study-nudge-on]"),
        nudgeSnooze: text("[data-study-nudge-snooze]"),
        steps: [...pane.querySelectorAll("[data-study-step]")].map((s) => ({ kind: s.getAttribute("data-study-step"), state: s.getAttribute("data-study-step-state"), text: flat(s) })),
        question: text("[data-study-question]"),
        from: text("[data-study-from]"),
        answer: answer ? { value: answer.value, placeholder: answer.getAttribute("placeholder"), disabled: answer.disabled } : null,
        check: check ? { text: flat(check), disabled: check.getAttribute("aria-disabled") === "true", busy: check.getAttribute("aria-busy") === "true" } : null,
        error: text("[data-study-error]"),
        result: !!q("[data-study-result]"),
        yourAnswer: text("[data-study-your-answer]"),
        fixes: [...pane.querySelectorAll("[data-study-fix]")].map((f) => ({ wrong: flat(f.querySelector("[data-study-wrong]")), right: flat(f.querySelector("[data-study-right]")), why: flat(f.querySelector("[data-study-why]")) })),
        noFix: text("[data-study-nofix]"),
        aloud: text("[data-study-aloud-text]"),
        aloudLabel: text("[data-study-aloud] span"),
        listen: listen ? { text: flat(listen), title: listen.getAttribute("title"), ariaDisabled: listen.getAttribute("aria-disabled") } : null,
        next: text("[data-study-next]"),
        done: text("[data-study-done]"),
        pickNotes: text("[data-study-pick-notes]"),
    };
})()`;

// the Notebook sub-tab as drawn
const NOTEBOOK_READ = `(() => {
    const flat = ${FLAT};
    const pane = ${PANE};
    if (!pane) return null;
    const q = (s) => pane.querySelector(s);
    return {
        sub: pane.querySelector('[data-study-sub][aria-selected="true"]')?.getAttribute("data-study-sub") ?? null,
        loading: !!q("[data-study-loading]"),
        empty: q("[data-study-notebook-empty]") ? flat(q("[data-study-notebook-empty]")) : null,
        review: q("[data-study-review]") ? flat(q("[data-study-review]")) : null,
        words: [...pane.querySelectorAll("[data-study-word]")].map((w) => ({
            word: w.getAttribute("data-study-word"),
            text: flat(w),
            lookedUp: !!w.querySelector("[data-study-looked-up]"),
            sentence: w.children[1] ? flat(w.children[1]) : null,
        })),
        mistakes: [...pane.querySelectorAll("[data-study-mistake]")].map((m) => ({ kind: m.getAttribute("data-study-mistake"), text: flat(m) })),
        heads: [...pane.querySelectorAll("section > div:first-child")].map((el) => flat(el)),
    };
})()`;

// Quick translate's panel, its box and Add to notebook button as drawn (null while the button is not there)
const TRANSLATE_NAV = `document.querySelector("[data-nav-translate]")`;
const TRANSLATE_PANEL = `document.querySelector("[data-translate-panel]")`;
const TRANSLATE_INPUT = `document.querySelector("[data-translate-input]")`;
const TRANSLATE_OUTPUT = `(document.querySelector("[data-translate-output]")?.textContent ?? "")`;
const ADD_BUTTON = `document.querySelector("[data-translate-add]")`;
const ADD_READ = `(() => {
    const flat = ${FLAT};
    const b = ${ADD_BUTTON};
    return b
        ? {
              text: flat(b),
              added: b.hasAttribute("data-added"),
              ariaDisabled: b.getAttribute("aria-disabled"),
              error: document.querySelector("[data-translate-add-error]") ? flat(document.querySelector("[data-translate-add-error]")) : null,
          }
        : null;
})()`;
// the stub of Quick translate's engine, as rail-translate has it: the word has a Vietnamese answer, anything else is
// echoed behind its target; every request lands in window.__studyRailTranslateSeen
const TRANSLATE_STUB = `(() => {
    const vi = ${JSON.stringify({ [LOOKUP_WORD]: LOOKUP_VI })};
    window.__studyRailTranslateSeen = [];
    window.__arcTranslateStub = (req) => {
        window.__studyRailTranslateSeen.push(req);
        return {
            translation: (req.target === "vi" && vi[req.text]) || "[" + req.target + "] " + req.text,
            source: req.source === "auto" ? "en" : req.source,
        };
    };
    return true;
})()`;
const TRANSLATE_CLEANUP = `(() => {
    delete window.__arcTranslateStub;
    delete window.__studyRailTranslateSeen;
    return true;
})()`;

// the icon tabs in the strip's order, so the last one can be named
const STRIP = `(() => {
    const strip = ${ASIDE}?.querySelector('[role="tablist"][aria-label="Agent panel"]');
    const tabs = [...(strip?.querySelectorAll('[role="tab"][data-rail-tab]') ?? [])];
    return { tabs: tabs.map((t) => t.getAttribute("data-rail-tab")), selected: tabs.find((t) => t.getAttribute("aria-selected") === "true")?.getAttribute("data-rail-tab") ?? null };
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

    // --- input ------------------------------------------------------------------------------------------------------

    // A mouse click at the middle of the element `expr` evaluates to; false when none is drawn. Something still moving
    // into place is clicked where it settles.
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
        if (box == null) return false;
        await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: box.x, y: box.y });
        for (const type of ["mousePressed", "mouseReleased"]) {
            await h.cdp("Input.dispatchMouseEvent", { type, x: box.x, y: box.y, button: "left", clickCount: 1 });
        }
        await polishNap(300);
        return true;
    }

    // what the person does: the caret goes into the box and they type
    async function typeInto(h, expr, text) {
        await h.ev(`${expr}?.focus()`);
        await h.cdp("Input.insertText", { text });
        await polishNap(200);
    }

    // what the person does in a box that already holds text: select it all and type over it
    async function retype(h, expr, text) {
        await h.ev(`(() => { const i = ${expr}; i.focus(); i.select(); return true; })()`);
        await h.cdp("Input.insertText", { text });
        await polishNap(200);
    }

    // Quick translate's language pair through its selects, the setter React does not wrap and then the change event it
    // listens for (as rail-translate does); true once both read as asked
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
            await h.shot(`cdp-shots/study-rail-${name}.png`);
        } catch (e) {
            console.error(`study-rail: the shot ${name} failed: ${e?.message ?? e}`);
        }
    }

    // the aside springs between widths when a tab changes it: read until it stops moving
    async function width(h) {
        let prev = -1;
        for (let i = 0; i < 60; i++) {
            const w = await h.ev(ASIDE_WIDTH);
            if (w === prev) return w;
            prev = w;
            await polishNap(40);
        }
        return prev;
    }

    // --- the RPC mock -----------------------------------------------------------------------------------------------

    // Stands in for wavesrv on the study commands: each is answered from window.<MOCK_KEY>.data (a copy, as the wire
    // would give one) and the writes are recorded in .calls. A Check marks its item done with RESULTS[index] after
    // CHECK_MS, or fails while .failCheck is set; StudySet changes the state as wavesrv does. Every other call goes on to
    // whatever client was installed before.
    async function installMock(h, blockId) {
        const got = await AC.agentPage(
            h,
            `const api = (await mod("app/store/wshclientapi.ts")).RpcApi;
            if (!api || typeof api.setMockRpcClient !== "function") return "no-api";
            if (window.${MOCK_KEY}) return "already-installed";
            const prev = api.mockClient ?? null;
            const copy = (v) => JSON.parse(JSON.stringify(v));
            const m = { api, prev, calls: [], failCheck: false, data: { state: ${JSON.stringify(STATE())}, today: ${JSON.stringify(TODAY())}, words: ${JSON.stringify(WORDS)} } };
            const results = ${JSON.stringify(RESULTS)};
            const summary = ${JSON.stringify(SUMMARY)};
            api.setMockRpcClient({
                mockWshRpcCall(client, command, data, opts) {
                    switch (command) {
                        case "studystate":
                            return Promise.resolve(copy(m.data.state));
                        case "studytoday":
                            return Promise.resolve(copy(m.data.today));
                        case "studywords":
                            return Promise.resolve(copy(m.data.words));
                        case "studyset": {
                            m.calls.push({ command, data });
                            const s = m.data.state;
                            if (data?.englishonly != null) {
                                s.englishonly = data.englishonly;
                                if (data.englishonly) { s.nudge = false; s.offdays = 0; }
                            }
                            if (data?.level) s.level = data.level;
                            if (data?.snooze) s.nudge = false;
                            return Promise.resolve(copy(s));
                        }
                        // Quick translate's two calls (step 9): a lookup is counted, a word is added to the notebook
                        case "studycount":
                            m.calls.push({ command, data });
                            return Promise.resolve(null);
                        case "studywordadd":
                            m.calls.push({ command, data });
                            return Promise.resolve({
                                word: data.word,
                                vi: data.vi,
                                source: data.source,
                                added: Date.now(),
                                due: Date.now(),
                                interval: 0,
                                strength: 0,
                                reps: 0,
                                lapses: 0,
                            });
                        case "studytodaycheck": {
                            m.calls.push({ command, data });
                            return new Promise((resolve, reject) => {
                                setTimeout(() => {
                                    if (m.failCheck) {
                                        reject(new Error("the check call failed"));
                                        return;
                                    }
                                    const t = m.data.today;
                                    Object.assign(t.items[data.index], results[data.index] ?? { fixes: [], readaloud: "" }, { done: true, answer: data.answer });
                                    m.data.state.todaydone = t.items.filter((x) => x.done).length;
                                    if (m.data.state.todaydone === t.items.length) t.summary = summary;
                                    resolve(copy(t));
                                }, ${CHECK_MS});
                            });
                        }
                        default:
                            return prev ? prev.mockWshRpcCall(client, command, data, opts) : client.wshRpcCall(command, data, opts);
                    }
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
    const mockCalls = (h, command) =>
        h.ev(`(window.${MOCK_KEY}?.calls ?? []).filter((c) => c.command === ${JSON.stringify(command)})`);
    const clearMockCalls = (h) => h.ev(`(() => { if (window.${MOCK_KEY}) window.${MOCK_KEY}.calls.length = 0; return true; })()`);
    // replaces parts of the stub's data (state, today, words), then has the stores read it again: what a study:changed
    // event does
    const setData = (h, patch) =>
        AC.agentPage(
            h,
            `Object.assign(window.${MOCK_KEY}.data, ${JSON.stringify(patch)});
            const S = await mod("app/view/study/studystore.ts");
            const R = await mod("app/view/study/studyrailstore.ts");
            await Promise.all([S.loadStudyState(), R.loadStudyToday(), R.loadStudyWords()]);
            return true;`
        );
    const setFailCheck = (h, on) => h.ev(`(() => { window.${MOCK_KEY}.failCheck = ${on}; return true; })()`);

    const scenario = {
        name: "study-rail",
        surface: "agent",
        async arrange(h) {
            const ctx = { dir: mkdtempSync(join(tmpdir(), "verify-study-rail-")), prev: {} };
            let at = "reading the keys";
            try {
                for (const k of [GRID_KEY, ...KEYS_TO_KEEP]) ctx.prev[k] = await h.ev(`localStorage.getItem(${JSON.stringify(k)})`);

                at = "writing the transcript";
                ctx.transcript = AC.writeTranscript(ctx.dir, "study-rail-session", [
                    AC.userText("why does the build fail", { cwd: ctx.dir, ts: new Date(Date.now() - 600_000).toISOString() }),
                    AC.assistantText("The build fails because the lockfile is stale.", { cwd: ctx.dir, ts: new Date(Date.now() - 598_000).toISOString() }),
                ]);

                // a known rail: open, on Overview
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

                // installed before the roster, so the tab's first read of the state is answered by the stub
                at = "installing the RPC mock";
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
                rec("0. the fixture agent, its transcript and the RPC mock", false, ctx.arrangeError);
                return steps;
            }
            const A = ctx.tab.tabId;
            await h.cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
            await AC.focusAgent(h, A);

            const today = () => h.ev(TODAY_READ);
            const notebook = () => h.ev(NOTEBOOK_READ);
            const until = (expr, ms = SHORT_MS) => polishWaitFor(h, expr, ms);
            const tabDot = () => h.ev(TAB_DOT);
            const sameSteps = (got, want) => JSON.stringify((got ?? []).map((s) => s.state)) === JSON.stringify(want);

            // the tab shows once the agent is on the roster; its state is the stub's
            await until(`!!${TAB}`, WAIT_MS);
            const overviewWidth = await width(h);

            // 1. the tab, then Today at the start of the day
            await run("1. today start", async (name) => {
                const strip = await h.ev(STRIP);
                const dotBefore = await tabDot();
                const opened = await click(h, TAB);
                const up = await until(`!!${PANE}?.querySelector("[data-study-question]")`, WAIT_MS);
                const studyWidth = await width(h);
                const got = await today();
                const after = await h.ev(STRIP);
                await shot(h, "1-today-start");
                rec(
                    `${name}: the Study tab is the last icon tab, wears a dot (todaydone 0), opens at Overview's width (${overviewWidth}px) on Today with the dot on that sub-tab; the first step is current, the box is empty with "Type your answer in English", and Check waits for an answer`,
                    strip.tabs.at(-1) === "study" &&
                        dotBefore &&
                        opened &&
                        up &&
                        after.selected === "study" &&
                        studyWidth === overviewWidth &&
                        got != null &&
                        got.sub === "today" &&
                        got.subDot &&
                        sameSteps(got.steps, ["current", "todo", "todo"]) &&
                        got.steps[0].text === "Introduce yourself" &&
                        got.steps[2].text === "Explain a technical topic in 2 minutes" &&
                        got.question === INTRO_Q &&
                        got.from == null &&
                        got.answer?.value === "" &&
                        got.answer?.placeholder === "Type your answer in English" &&
                        got.check?.text === "Check" &&
                        got.check?.disabled === true &&
                        got.nudge == null &&
                        got.pickNotes == null,
                    { strip, dotBefore, opened, up, overviewWidth, studyWidth, got }
                );
            });

            // 2. a typed answer, checked: busy meanwhile, then the result
            await run("2. checked", async (name) => {
                await typeInto(h, `${PANE}?.querySelector("[data-study-answer]")`, ANSWER_1);
                const typed = await today();
                await clearMockCalls(h);
                const pressed = await click(h, `${PANE}?.querySelector("[data-study-check]")`);
                // the stub takes CHECK_MS: the box is locked and the button says so
                const busy = await today();
                const up = await until(`!!${PANE}?.querySelector("[data-study-result]")`, WAIT_MS);
                await polishNap(400);
                const got = await today();
                const calls = await mockCalls(h, "studytodaycheck");
                const dot = await tabDot();
                await shot(h, "2-checked");
                rec(
                    `${name}: typing enables Check; Check sends StudyTodayCheck{index 0, the answer}, the box locks and the button reads "Checking…" while it runs, then the result shows: the typed answer, two Fix rows (wrong → right · why), Read this aloud with the shorter version, Listen, and "Next: STAR story"; the tab keeps its dot (1 of 3 done)`,
                    typed.check?.disabled === false &&
                        pressed &&
                        calls.length === 1 &&
                        calls[0].data.index === 0 &&
                        calls[0].data.answer === ANSWER_1 &&
                        busy.check?.busy === true &&
                        busy.check?.text === "Checking…" &&
                        busy.answer?.disabled === true &&
                        up &&
                        got.result &&
                        got.question == null &&
                        got.yourAnswer === ANSWER_1 &&
                        got.fixes.length === 2 &&
                        got.fixes[0].wrong === "I am working" &&
                        got.fixes[0].right === "I have been working" &&
                        got.fixes[0].why.startsWith("· ") &&
                        got.fixes[1].wrong === "since 3 years" &&
                        got.aloudLabel === "Read this aloud" &&
                        got.aloud === `"${RESULTS[0].readaloud}"` &&
                        got.listen?.text === "Listen" &&
                        got.next === "Next: STAR story" &&
                        sameSteps(got.steps, ["current", "todo", "todo"]) &&
                        dot,
                    { typed, busy, calls, got, dot }
                );
            });

            // 3. Next: the star question, with the file it came from
            await run("3. next question", async (name) => {
                const pressed = await click(h, `${PANE}?.querySelector("[data-study-next]")`);
                const up = await until(`!!${PANE}?.querySelector("[data-study-question]")`, WAIT_MS);
                const got = await today();
                await shot(h, "3-next-question");
                rec(
                    `${name}: Next leaves the result for the STAR question: the first step is done (a check), the second current, the question shows "from interview-answers.md", and the box is empty`,
                    pressed &&
                        up &&
                        got.result === false &&
                        sameSteps(got.steps, ["done", "current", "todo"]) &&
                        got.question === STAR_Q &&
                        got.from === "from interview-answers.md" &&
                        got.answer?.value === "" &&
                        got.check?.disabled === true,
                    { pressed, up, got }
                );
            });

            // 4. a check that fails keeps the answer and says so; the retry works
            await run("4. a failed check", async (name) => {
                await typeInto(h, `${PANE}?.querySelector("[data-study-answer]")`, ANSWER_2);
                await setFailCheck(h, true);
                await clearMockCalls(h);
                await click(h, `${PANE}?.querySelector("[data-study-check]")`);
                const failed = await until(`!!${PANE}?.querySelector("[data-study-error]")`, WAIT_MS);
                const got = await today();
                await shot(h, "4-check-failed");
                await setFailCheck(h, false);
                const retried = await click(h, `${PANE}?.querySelector("[data-study-check]")`);
                const ok = await until(`!!${PANE}?.querySelector("[data-study-result]")`, WAIT_MS);
                await polishNap(400);
                const after = await today();
                const calls = await mockCalls(h, "studytodaycheck");
                await shot(h, "4-retried");
                // item 2's result, then on to the third question
                const nexted = await click(h, `${PANE}?.querySelector("[data-study-next]")`);
                const third = await until(`${PANE}?.querySelector("[data-study-question]")?.textContent === ${JSON.stringify(TECH_Q)}`, WAIT_MS);
                rec(
                    `${name}: a failed Check shows "Could not check your answer. Try again.", keeps the typed answer in the box and leaves Check ready; the retry sends the same answer again and the result shows (two Fix rows, "Next: technical topic"); Next asks the third question`,
                    failed &&
                        got.error === "Could not check your answer. Try again." &&
                        got.answer?.value === ANSWER_2 &&
                        got.answer?.disabled === false &&
                        got.check?.text === "Check" &&
                        got.check?.disabled === false &&
                        retried &&
                        ok &&
                        calls.length === 2 &&
                        calls.every((c) => c.data.index === 1 && c.data.answer === ANSWER_2) &&
                        after.error == null &&
                        after.fixes.length === 2 &&
                        after.fixes[0].right === "went down" &&
                        after.next === "Next: technical topic" &&
                        nexted &&
                        third,
                    { failed, got, retried, ok, calls, after, nexted, third }
                );
            });

            // 5. all three done: the summary and no dot
            await run("5. done", async (name) => {
                const items = TODAY().items.map((it, i) => ({ ...it, ...RESULTS[i], done: true, answer: "an answer" }));
                await setData(h, { state: STATE({ todaydone: 3 }), today: TODAY({ items, summary: SUMMARY }) });
                const up = await until(`!!${PANE}?.querySelector("[data-study-done]")`, WAIT_MS);
                await polishNap(300);
                const got = await today();
                const dot = await tabDot();
                await shot(h, "5-done");
                rec(
                    `${name}: with the three items done the pane is the summary line "${SUMMARY}" (and the tomorrow line), no step list, no question, no box, the tab has no dot and neither has the Today sub-tab`,
                    up &&
                        got.done != null &&
                        got.done.startsWith(SUMMARY) &&
                        got.done.endsWith("Back tomorrow with three new questions.") &&
                        got.steps.length === 0 &&
                        got.question == null &&
                        got.answer == null &&
                        got.subDot === false &&
                        dot === false,
                    { up, got, dot }
                );
            });

            // 6. English only off for 4 days: the nudge, and each of its two buttons
            await run("6. nudge", async (name) => {
                await setData(h, { state: NUDGE_STATE() });
                const up = await until(`!!${PANE}?.querySelector("[data-study-nudge]")`, WAIT_MS);
                const got = await today();
                const dot = await tabDot();
                await shot(h, "6-nudge");
                await clearMockCalls(h);
                const on = await click(h, `${PANE}?.querySelector("[data-study-nudge-on]")`);
                const gone = await until(`!${PANE}?.querySelector("[data-study-nudge]")`, WAIT_MS);
                const sets = await mockCalls(h, "studyset");
                const dotAfter = await tabDot();
                // and the other way out
                await setData(h, { state: NUDGE_STATE() });
                await until(`!!${PANE}?.querySelector("[data-study-nudge]")`, WAIT_MS);
                await clearMockCalls(h);
                const snooze = await click(h, `${PANE}?.querySelector("[data-study-nudge-snooze]")`);
                const snoozed = await until(`!${PANE}?.querySelector("[data-study-nudge]")`, WAIT_MS);
                const sets2 = await mockCalls(h, "studyset");
                rec(
                    `${name}: with OffDays 4 and Nudge the tab wears its dot though all three are done and Today opens with "English only has been off for 4 days." and the buttons "Turn it back on" and "Not this week"; Turn it back on sends StudySet{englishonly: true} and the nudge and the dot go; Not this week sends StudySet{snooze: true} and the nudge goes`,
                    up &&
                        got.nudge != null &&
                        got.nudge.startsWith("English only has been off for 4 days.") &&
                        got.nudgeOn === "Turn it back on" &&
                        got.nudgeSnooze === "Not this week" &&
                        dot &&
                        on &&
                        sets.length === 1 &&
                        sets[0].data.englishonly === true &&
                        gone &&
                        dotAfter === false &&
                        snooze &&
                        sets2.length === 1 &&
                        sets2[0].data.snooze === true &&
                        snoozed,
                    { up, got, dot, on, sets, gone, dotAfter, snooze, sets2, snoozed }
                );
            });

            // 7. Notebook: the review button, the newest words first, the mistakes met more than once
            await run("7. notebook", async (name) => {
                await setData(h, { state: STATE({ todaydone: 3 }), words: WORDS });
                const opened = await click(h, `${PANE}?.querySelector('[data-study-sub="notebook"]')`);
                const up = await until(`!!${PANE}?.querySelector("[data-study-words]")`, WAIT_MS);
                await polishNap(300);
                const got = await notebook();
                await shot(h, "7-notebook");
                const order = got?.words.map((w) => w.word);
                rec(
                    `${name}: the Notebook sub-tab shows "Review 12 cards", the four words newest first (workaround, heads-up, strip, flaky) as "word pos · Vietnamese" with the quoted sentence under each and "you looked up" on workaround only, then "Mistakes you repeat" with is + verb 7×, present tense in past stories 5×, discuss about 3× (missing the, met once, is left out)`,
                    opened &&
                        up &&
                        got.sub === "notebook" &&
                        got.review === "Review 12 cards" &&
                        JSON.stringify(order) === JSON.stringify(["workaround", "heads-up", "strip", "flaky"]) &&
                        got.words[0].lookedUp === true &&
                        got.words.slice(1).every((w) => !w.lookedUp) &&
                        got.words[3].text.startsWith("flaky adj · không ổn định, lúc được lúc không") &&
                        got.words[3].sentence === '"The Windows test is flaky: it fails about once in ten runs."' &&
                        got.words[0].text.includes("· you looked up") &&
                        got.heads.includes("Words") &&
                        got.heads.includes("Mistakes you repeat") &&
                        JSON.stringify(got.mistakes.map((m) => m.kind)) === JSON.stringify(["is + verb", "present tense in past stories", "discuss about"]) &&
                        got.mistakes[0].text.endsWith("7×") &&
                        got.mistakes[1].text.endsWith("5×") &&
                        got.mistakes[2].text.endsWith("3×"),
                    { opened, up, got }
                );
            });

            // 8. Notebook with nothing in it: where words come from, with or without the invitation
            await run("8. notebook empty", async (name) => {
                await setData(h, { state: STATE({ englishonly: false, due: 0, words: 0 }), words: EMPTY_WORDS });
                const up = await until(`!!${PANE}?.querySelector("[data-study-notebook-empty]")`, WAIT_MS);
                const off = await notebook();
                await shot(h, "8-notebook-empty");
                await setData(h, { state: STATE({ englishonly: true, due: 0, words: 0 }) });
                await polishNap(300);
                const on = await notebook();
                rec(
                    `${name}: with no words the Notebook says where they come from, ending "Turn on English only in any chat to start." while English only is off and without that sentence once it is on; no review button, no word rows`,
                    up &&
                        off.empty === EMPTY_OFF &&
                        off.review == null &&
                        off.words.length === 0 &&
                        on.empty === EMPTY_ON &&
                        on.review == null,
                    { up, off, on }
                );
            });

            // 9. Quick translate: an English word is a lookup (counted, and it can go into the notebook); a sentence is not.
            // Before step 10, which leaves the Agent surface for the Study surface.
            await run("9. lookup", async (name) => {
                await h.ev(TRANSLATE_STUB);
                await clearMockCalls(h);
                // the rail's Translate button toggles the panel, so press it only when the panel is not up already
                const opened = (await h.ev(`!!${TRANSLATE_PANEL}`)) || (await click(h, TRANSLATE_NAV));
                const up = await until(`!!${TRANSLATE_PANEL}`, WAIT_MS);
                const paired = await setTranslatePair(h, "en", "vi");
                await retype(h, TRANSLATE_INPUT, LOOKUP_WORD);
                const shown = await until(`!!${ADD_BUTTON}`, WAIT_MS);
                await until(`(window.${MOCK_KEY}?.calls ?? []).some((c) => c.command === "studycount")`, WAIT_MS);
                const output = await h.ev(TRANSLATE_OUTPUT);
                const before = await h.ev(ADD_READ);
                const counts = await mockCalls(h, "studycount");
                // the key wavesrv gets is the word's study key, the same twin Chat uses
                const key = await AC.agentPage(h, `return (await mod("app/view/study/studykey.ts")).studyKey(${JSON.stringify(LOOKUP_WORD)});`);
                await shot(h, "9-lookup");

                const pressed = await click(h, ADD_BUTTON);
                const added = await until(`!!document.querySelector("[data-translate-add][data-added]")`, WAIT_MS);
                const after = await h.ev(ADD_READ);
                const adds = await mockCalls(h, "studywordadd");
                await shot(h, "9-added");

                // a sentence of seven words is no lookup: no button, no count
                await retype(h, TRANSLATE_INPUT, LOOKUP_SENTENCE);
                const answered = await until(`${TRANSLATE_OUTPUT}.startsWith("[vi] ")`, WAIT_MS);
                await polishNap(300);
                const sentenceButton = await h.ev(ADD_READ);
                const countsAfter = await mockCalls(h, "studycount");

                // leave the store and the rail as they were: the box emptied, the panel closed
                await h.ev(`document.querySelector("[data-translate-clear]")?.click() ?? false`);
                await click(h, TRANSLATE_NAV);
                const closed = await until(`!${TRANSLATE_PANEL}`, WAIT_MS);
                await h.ev(TRANSLATE_CLEANUP);
                rec(
                    `${name}: in Quick translate (en to vi) the word "${LOOKUP_WORD}" is answered "${LOOKUP_VI}", shows "Add to notebook" (not yet added) and has sent one StudyCount{event lookup, key = the word's study key}; pressing it sends one StudyWordAdd{word, vi "${LOOKUP_VI}", source lookup} and the button reads "Added" with no error; a seven-word sentence shows no button and counts nothing more; the panel closes`,
                    opened &&
                        up &&
                        paired &&
                        shown &&
                        output === LOOKUP_VI &&
                        before?.text === "Add to notebook" &&
                        before.added === false &&
                        before.ariaDisabled !== "true" &&
                        before.error == null &&
                        counts.length === 1 &&
                        counts[0].data.event === "lookup" &&
                        typeof key === "string" &&
                        key !== "" &&
                        counts[0].data.key === key &&
                        pressed &&
                        added &&
                        adds.length === 1 &&
                        adds[0].data.word === LOOKUP_WORD &&
                        adds[0].data.vi === LOOKUP_VI &&
                        adds[0].data.source === "lookup" &&
                        after?.text === "Added" &&
                        after.added === true &&
                        after.ariaDisabled === "true" &&
                        after.error == null &&
                        answered &&
                        sentenceButton == null &&
                        countsAfter.length === 1 &&
                        closed,
                    { opened, up, paired, shown, output, before, counts, key, pressed, added, after, adds, answered, sentenceButton, countsAfter, closed }
                );
            });

            // 10. Review N cards is the way to the cards: the Study surface's Words
            await run("10. review opens words", async (name) => {
                await setData(h, { state: STATE({ todaydone: 3 }), words: WORDS });
                await until(`!!${PANE}?.querySelector("[data-study-review]")`, WAIT_MS);
                const clicked = await click(h, `${PANE}?.querySelector("[data-study-review]")`);
                const surface = await AC.agentPage(
                    h,
                    `const model = agentsModel();
                    const ok = await until(() => globalStore.get(model.surfaceAtom) === "study", 5000);
                    return { ok, surface: globalStore.get(model.surfaceAtom) };`
                );
                await shot(h, "10-review-words");
                rec(
                    `${name}: Review 12 cards opens the Study surface (the router's study:words address, which the Study surface task adds)`,
                    clicked && surface.ok === true,
                    { clicked, surface }
                );
            });

            return steps;
        },

        async teardown(h, ctx) {
            const step = async (what, fn) => {
                try {
                    await fn();
                } catch (e) {
                    console.error(`study-rail teardown: ${what} failed: ${e?.message ?? e}`);
                }
            };
            await step("back to the Agent surface", () => AC.focusAgent(h, ctx.tab?.tabId));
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
