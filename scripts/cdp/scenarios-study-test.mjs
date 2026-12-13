// English study mode, five more features (docs/superpowers/specs/2026-12-10-study-five-features-design.md): the Test tab (the
// monthly test) and the Overview chart of its results. The scenario study-test:
//
//   study-test: 1 not started: the Test tab is the fifth tab, the header reads "A rough level check, once a month", and the
//   page says what the test checks, "about 25 minutes", "A rough level, not an official one." and offers Start. 2 writing:
//   Start shows "Writing your test" while the paper is written, then the writing part with its task and an empty box;
//   typing updates the count against the aim of 120 and, a second later, sends one StudyTestSave with the text. 3 reading:
//   Next shows the text and its 5 questions with 4 choices each; the picks check their radios and are saved. 4 listening:
//   the passage is not on the page; Play hands the passage to the voice (a stubbed speechSynthesis.speak records it), the
//   second Play reads it again, then Play is disabled and says no plays are left; the 3 picks are saved. 5 submit: the
//   review page lists the three parts done, Submit shows "Grading your test", sends the whole draft and no save (a change
//   made just before it leaves none behind), and the result shows the four levels, how many answers were right, the rubric
//   (three bare lines from wavesrv, labelled Grammar, Words and Clarity by the page), the work-on lines, the passage now, and
//   no level suggestion (the result is one step from the level). A start or submit that fails with wavesrv's `study: `
//   prefix is shown without it. 6 suggestion: a result two steps from the level says so with Change level to
//   Hard and Keep Easy; Keep says the level stays and drops the buttons, Change level sends StudySet{level: Hard}. 7 chart:
//   the Overview with two months of results draws the test chart under the two weekly ones (one line per skill with its own
//   mark, A2-C1 and the months on the axes, the note "A rough level, not an official one") and a hover names the month. 8
//   failed start: a start that fails keeps the Start page, says why and offers Try again, which starts the test. 9 failed
//   submit: a submit that fails stays on the review page with the answers, says why and offers Try again, which grades it.
//
// The study RPCs are stubbed in the page, as scenarios-study-surface.mjs does with installMock: window.__studyTestMock
// answers studystate, studyset, studyoverview, studytest, studyteststart, studytestsave and studytestsubmit from its own data
// and records the calls it was given; no real agent runs and no model is called. Every other call goes on to whatever
// client was installed before. speechSynthesis.speak is replaced by a recorder and getVoices by an empty list, so nothing is
// read aloud on the machine. Keys, typing and clicks are real CDP input events.

import * as AC from "./agent-page-fixtures.mjs";

const WAIT_MS = 15000;
const SHORT_MS = 5000;
const MOCK_KEY = "__studyTestMock";
const SPOKEN_KEY = "__studyTestSpoken";
const MONTH = "2026-12";
// how long the stubbed Start and Submit take, long enough to read their waiting pages
const START_MS = 900;
const GRADE_MS = 1500;
// the save is debounced a second after the last change
const SAVE_WAIT_MS = 1600;

// --- what wavesrv would answer -----------------------------------------------------------------------------------------

const PROMPT =
    "Write an email to your team, about 120 words. Say what you fixed this week and what you need from them next week.";
const READING_TEXT =
    "Last month the platform team moved its builds to a shared cache. At first the change looked small, but the average build time fell from eleven minutes to four. The team also found that two old test suites ran twice, and removed one of them. Next quarter they plan to give every project its own cache key, so that one broken build cannot slow the others.";
// a phrase only the listening passage has: the page must not draw it before the test is done
const LISTEN_MARK = "release freeze on Thursday";
const LISTEN_TEXT =
    "Good morning, everyone. This is the weekly update from the release team. We have a release freeze on Thursday, so please merge your changes by Wednesday evening. The new build goes out on Friday morning, and we will send the notes before lunch.";
const question = (text, choices) => ({ question: text, choices, answer: -1, picked: -1 });
const READING_QUESTIONS = [
    question("What did the platform team move?", ["Its tests", "Its builds", "Its office", "Its servers"]),
    question("How long is a build now?", ["Four minutes", "Eleven minutes", "One hour", "Two minutes"]),
    question("What did the team remove?", ["A cache", "A project", "An old test suite", "A build tool"]),
    question("What is planned for next quarter?", ["A new office", "A smaller team", "A cache key for each project", "Fewer tests"]),
    question("Why give every project a cache key?", ["To save money", "So one build cannot slow the others", "To hide errors", "To train new people"]),
];
const LISTEN_QUESTIONS = [
    question("When is the release freeze?", ["Monday", "Wednesday", "Thursday", "Friday"]),
    question("When must changes be merged?", ["By Wednesday evening", "On Friday", "After lunch", "On Monday"]),
    question("When does the new build go out?", ["Thursday night", "Friday morning", "Wednesday", "Next week"]),
];
const READING_ANSWERS = [1, 0, 2, 2, 1];
const LISTEN_ANSWERS = [2, 0, 1];
const PAPER = {
    month: MONTH,
    state: "in-progress",
    started: Date.now(),
    writingprompt: PROMPT,
    writing: "",
    reading: { text: READING_TEXT, questions: READING_QUESTIONS },
    listening: { text: LISTEN_TEXT, questions: LISTEN_QUESTIONS },
};
const RESULT = {
    month: MONTH,
    writing: "B1",
    reading: "B1",
    listening: "B2",
    overall: "B1",
    readingright: 3,
    readingtotal: 5,
    listeningright: 2,
    listeningtotal: 3,
    // three bare lines, grammar then words then clarity: the page adds the labels
    rubric: [
        "Your sentences are clear, with a few slips in tenses.",
        "You use common words well and few work phrases.",
        "The email says what you did and what you need.",
    ],
    workon: ["Use the past simple for finished work.", "Add two work phrases to every email."],
    level: "Easy",
    submitted: Date.now(),
};
// two steps above Easy: the test suggests Hard
const SUGGEST_RESULT = { ...RESULT, writing: "B2", reading: "B2", listening: "C1", overall: "B2", suggest: "Hard" };
const TEST_RESULTS = [
    { ...RESULT, month: "2026-11", writing: "B1", reading: "A2", listening: "B1", overall: "B1", readingright: 2, listeningright: 1 },
    { ...RESULT, month: MONTH, writing: "B2", reading: "B1", listening: "B2", overall: "B2" },
];
const WEEKS = [2, 1.8, 1.5, 1.2, 1.1, 0.9].map((rate, i) => ({ week: `2026-W${44 + i}`, mistakespermsg: rate, level: "Easy" }));
const OVERVIEW = {
    englishpct: 62,
    englishpctlast: 48,
    mistakespermsg: 0.9,
    mistakespermsglast: 1.1,
    viopened: 3,
    replies: 21,
    practicedays: 4,
    weeks: WEEKS,
    mistakes: [{ kind: "Past tense in stories", example: '"is down" → "went down"', week: 4, total: 9 }],
    recaps: [],
    learned: 14,
    due: 6,
};
const STATE = {
    englishonly: true,
    level: "Easy",
    levelsince: new Date(2026, 11, 3, 9, 0, 0).getTime(),
    offdays: 0,
    nudge: false,
    todaydone: 0,
    due: 0,
    words: 0,
    notesdir: "",
};

// --- reading the page --------------------------------------------------------------------------------------------------

const SURF = `document.querySelector("[data-study-surface]")`;
const FLAT = `((el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim())`;

// the Test tab as drawn: null while the surface is not on screen
const TEST_READ = `(() => {
    const flat = ${FLAT};
    const s = ${SURF};
    if (!s) return null;
    const q = (sel) => s.querySelector(sel);
    const text = (sel) => (q(sel) ? flat(q(sel)) : null);
    const t = q("[data-study-test]");
    const level = (l) => ({ key: l.getAttribute("data-study-test-level"), label: flat(l.children[0]), level: flat(l.querySelector("[data-study-test-level-value]")), sub: flat(l.querySelector("[data-study-test-level-sub]")) });
    const lines = (sel) => [...(q(sel)?.children ?? [])].slice(1).map(flat);
    return {
        tab: s.getAttribute("data-study-tab"),
        header: text("[data-study-header]"),
        tabs: [...s.querySelectorAll("[data-study-tab-btn]")].map((b) => ({ id: b.getAttribute("data-study-tab-btn"), selected: b.getAttribute("aria-selected") === "true" })),
        drawn: !!t,
        phase: t?.getAttribute("data-study-test-phase") ?? null,
        loading: text("[data-study-test-loading]"),
        intro: text("[data-study-test-intro]"),
        rough: text("[data-study-test-rough]"),
        start: q("[data-study-test-start]") ? { text: flat(q("[data-study-test-start]")), disabled: q("[data-study-test-start]").disabled } : null,
        error: text("[data-study-test-error]"),
        waiting: text("[data-study-test-waiting]"),
        steps: [...s.querySelectorAll("[data-study-test-step]")].map((b) => ({ id: b.getAttribute("data-study-test-step"), current: b.getAttribute("aria-current") === "step", done: !!b.querySelector('[aria-label="done"]'), text: flat(b) })),
        back: text("[data-study-test-back]"),
        next: text("[data-study-test-next]"),
        prompt: text("[data-study-test-prompt]"),
        writing: q("[data-study-test-writing]") ? q("[data-study-test-writing]").value : null,
        count: text("[data-study-test-count]"),
        saveError: text("[data-study-test-save-error]"),
        readingText: text("[data-study-test-reading-text]"),
        questions: [...s.querySelectorAll("[data-study-test-q]")].map((f) => ({ id: f.getAttribute("data-study-test-q"), question: flat(f.querySelector("legend")), choices: [...f.querySelectorAll("label")].map(flat), picked: [...f.querySelectorAll("input")].findIndex((i) => i.checked) })),
        play: q("[data-study-test-play]") ? { text: flat(q("[data-study-test-play]")), disabled: q("[data-study-test-play]").disabled } : null,
        plays: text("[data-study-test-plays]"),
        passageDrawn: s.textContent.includes(${JSON.stringify(LISTEN_MARK)}),
        reviews: [...s.querySelectorAll("[data-study-test-review]")].map((r) => ({ id: r.getAttribute("data-study-test-review"), done: r.getAttribute("data-done") === "true", text: flat(r) })),
        reason: text("[data-study-test-reason]"),
        submit: q("[data-study-test-submit]") ? { text: flat(q("[data-study-test-submit]")), disabled: q("[data-study-test-submit]").disabled } : null,
        result: q("[data-study-test-result]")
            ? {
                  rough: text("[data-study-test-result] [data-study-test-rough]"),
                  levels: [...s.querySelectorAll("[data-study-test-level]")].map(level),
                  rubric: [...(q("[data-study-test-rubric]")?.children ?? [])].slice(1).map((r) => [flat(r.children[0]), flat(r.children[1])]),
                  workon: lines("[data-study-test-workon]"),
                  passage: q("[data-study-test-passage]") ? flat(q("[data-study-test-passage]")) : null,
                  suggest: text("[data-study-test-suggest]"),
                  change: text("[data-study-test-change]"),
                  keep: text("[data-study-test-keep]"),
                  suggestDone: text("[data-study-test-suggest-done]"),
              }
            : null,
    };
})()`;

// the test chart of the Overview as drawn
const TEST_CHART_READ = `(() => {
    const flat = ${FLAT};
    const fig = document.querySelector('[data-study-chart="test"]');
    if (!fig) return null;
    const svg = fig.querySelector('svg[role="img"]');
    const caption = [...fig.querySelectorAll("figcaption span")].map(flat);
    return {
        order: [...document.querySelectorAll("[data-study-chart]")].map((f) => f.getAttribute("data-study-chart")),
        title: caption[0] ?? null,
        note: caption[1] ?? null,
        label: svg?.getAttribute("aria-label") ?? null,
        lines: [...(svg?.querySelectorAll("polyline") ?? [])].map((p) => ({ skill: p.getAttribute("data-study-test-line"), vertices: p.getAttribute("points").trim().split(/\\s+/).length })),
        shifts: [...(svg?.querySelectorAll("polyline") ?? [])].map((p) => p.getAttribute("transform")),
        marks: { circles: svg?.querySelectorAll("circle").length ?? 0, squares: svg?.querySelectorAll('rect:not([fill="transparent"])').length ?? 0, diamonds: svg?.querySelectorAll("polygon").length ?? 0 },
        texts: [...(svg?.querySelectorAll("text") ?? [])].map(flat),
        legend: [...fig.querySelectorAll("[data-study-chart-legend] li")].map(flat),
        tableHead: [...fig.querySelectorAll("table thead th")].map(flat),
        tableRows: [...fig.querySelectorAll("table tbody tr")].map((r) => [...r.children].map(flat).join(" | ")),
        tip: fig.querySelector("[data-study-chart-tip]") ? flat(fig.querySelector("[data-study-chart-tip]")) : null,
        size: svg ? { w: Math.round(svg.getBoundingClientRect().width), h: Math.round(svg.getBoundingClientRect().height) } : null,
    };
})()`;

export default function (kit) {
    const { polishWaitFor, polishNap } = kit;

    // --- input ----------------------------------------------------------------------------------------------------------

    // A mouse click at the middle of the element `expr` evaluates to; false when none is drawn. Something still moving into
    // place is clicked where it settles.
    async function click(h, expr) {
        // the tab's panel scrolls: a question or a button below the fold is brought into view first, or the press lands on nothing
        await h.ev(`(() => { const el = ${expr}; el?.scrollIntoView({ block: "center" }); return !!el; })()`);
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

    // the pointer over the element `expr` evaluates to, `fx` of the way across it
    async function hoverAt(h, expr, fx) {
        const box = await h.ev(`(() => {
            const el = ${expr};
            if (!el) return null;
            el.scrollIntoView({ block: "center" });
            const r = el.getBoundingClientRect();
            return { x: Math.round(r.x + r.width * ${fx}), y: Math.round(r.y + r.height / 2) };
        })()`);
        if (box == null) return false;
        await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: box.x, y: box.y });
        await polishNap(200);
        return true;
    }

    async function typeInto(h, expr, text) {
        await h.ev(`${expr}?.focus()`);
        await h.cdp("Input.insertText", { text });
        await polishNap(250);
    }

    async function shot(h, scenario, name) {
        try {
            // from the top of the tab, not from wherever the last click scrolled it to
            await h.ev(`(() => { ${SURF}?.querySelector('[role="tabpanel"]')?.scrollTo(0, 0); return true; })()`);
            await polishNap(150);
            await h.shot(`cdp-shots/${scenario}-${name}.png`);
        } catch (e) {
            console.error(`${scenario}: the shot ${name} failed: ${e?.message ?? e}`);
        }
    }

    // --- the RPC mock and the voice -------------------------------------------------------------------------------------

    // Stands in for wavesrv on the study commands: each is answered from window.<MOCK_KEY>.data (a copy, as the wire would
    // give one) and the calls are recorded in .calls. The paper is the one test of the month: Start writes it after START_MS
    // (or answers the one in progress), Save keeps what was sent, Submit grades after GRADE_MS and shows the right answers.
    // Every other call goes on to whatever client was installed before.
    async function installMock(h) {
        const got = await AC.agentPage(
            h,
            `const api = (await mod("app/store/wshclientapi.ts")).RpcApi;
            if (!api || typeof api.setMockRpcClient !== "function") return "no-api";
            if (window.${MOCK_KEY}) return "already-installed";
            const prev = api.mockClient ?? null;
            const copy = (v) => JSON.parse(JSON.stringify(v));
            const wait = (ms) => new Promise((r) => setTimeout(r, ms));
            const m = {
                api, prev, calls: [], failStart: false, failSubmit: false,
                data: {
                    state: ${JSON.stringify(STATE)},
                    overview: ${JSON.stringify({ ...OVERVIEW, tests: [] })},
                    test: { month: ${JSON.stringify(MONTH)} },
                    paper: ${JSON.stringify(PAPER)},
                    result: ${JSON.stringify(RESULT)},
                },
            };
            const keep = (t, d) => {
                t.writing = d.writing ?? t.writing;
                (d.reading ?? []).forEach((p, i) => { if (t.reading.questions[i]) t.reading.questions[i].picked = p; });
                (d.listening ?? []).forEach((p, i) => { if (t.listening.questions[i]) t.listening.questions[i].picked = p; });
            };
            api.setMockRpcClient({
                mockWshRpcCall(client, command, data, opts) {
                    switch (command) {
                        case "studystate":
                            return Promise.resolve(copy(m.data.state));
                        case "studyset": {
                            m.calls.push({ command, data });
                            if (data?.level) { m.data.state.level = data.level; m.data.state.levelsince = Date.now(); }
                            return Promise.resolve(copy(m.data.state));
                        }
                        case "studyoverview": {
                            m.calls.push({ command, data });
                            return Promise.resolve(copy(m.data.overview));
                        }
                        case "studytest":
                            return Promise.resolve(copy(m.data.test));
                        case "studyteststart": {
                            m.calls.push({ command, data });
                            return wait(${START_MS}).then(() => {
                                if (m.failStart) throw new Error("study: the model did not answer");
                                if (m.data.test.state !== "in-progress") m.data.test = copy(m.data.paper);
                                return copy(m.data.test);
                            });
                        }
                        case "studytestsave": {
                            m.calls.push({ command, data });
                            keep(m.data.test, data);
                            return Promise.resolve(copy(m.data.test));
                        }
                        case "studytestsubmit": {
                            m.calls.push({ command, data });
                            keep(m.data.test, data);
                            return wait(${GRADE_MS}).then(() => {
                                if (m.failSubmit) throw new Error("study: grading did not answer");
                                const t = m.data.test;
                                t.reading.questions.forEach((q, i) => { q.answer = ${JSON.stringify(READING_ANSWERS)}[i]; });
                                t.listening.questions.forEach((q, i) => { q.answer = ${JSON.stringify(LISTEN_ANSWERS)}[i]; });
                                t.state = "done";
                                t.result = copy(m.data.result);
                                return copy(t);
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
        h.ev(`(window.${MOCK_KEY}?.calls ?? []).filter((c) => c.command === ${JSON.stringify(command)}).map((c) => c.data)`);
    const clearMockCalls = (h) => h.ev(`(() => { if (window.${MOCK_KEY}) window.${MOCK_KEY}.calls.length = 0; return true; })()`);
    const setMock = (h, patch) => h.ev(`(() => { Object.assign(window.${MOCK_KEY}, ${JSON.stringify(patch)}); return true; })()`);
    // replaces parts of the stub's data (the test, the result, the overview), then has the stores read it again: what a
    // study:changed event does
    const setData = (h, patch) =>
        AC.agentPage(
            h,
            `Object.assign(window.${MOCK_KEY}.data, ${JSON.stringify(patch)});
            const T = await mod("app/view/study/studyteststore.ts");
            const SS = await mod("app/view/study/studysurfacestore.ts");
            await Promise.all([T.loadStudyTest(), SS.loadStudyOverview()]);
            return true;`
        );

    // speechSynthesis.speak records what the page hands it, getVoices lists none (a webview often has none, and the page then
    // reads in the language alone), so nothing is read aloud on the machine
    const installSpeech = (h) =>
        h.ev(`(() => {
            window.${SPOKEN_KEY} = [];
            const s = window.speechSynthesis;
            if (!s) return false;
            s.speak = (u) => { window.${SPOKEN_KEY}.push(u.text); };
            s.getVoices = () => [];
            return true;
        })()`);
    const removeSpeech = (h) =>
        h.ev(`(() => {
            const s = window.speechSynthesis;
            if (s) { delete s.speak; delete s.getVoices; }
            delete window.${SPOKEN_KEY};
            return true;
        })()`);
    const spoken = (h) => h.ev(`window.${SPOKEN_KEY} ?? []`);

    // the test's atoms as a fresh visit finds them
    const resetTest = (h) =>
        AC.agentPage(
            h,
            `const T = await mod("app/view/study/studyteststore.ts");
            for (const a of [T.studyTestAtom, T.studyTestDraftAtom, T.studyTestStepAtom, T.studyTestActionErrorAtom, T.studyTestSaveErrorAtom, T.studyTestLoadErrorAtom, T.studyTestKeptAtom]) globalStore.set(a, null);
            globalStore.set(T.studyTestBusyAtom, null);
            globalStore.set(T.studyTestPlaysAtom, { month: "", played: 0 });
            return true;`
        );
    const openTab = (h, tab) =>
        AC.agentPage(
            h,
            `const SS = await mod("app/view/study/studysurfacestore.ts");
            SS.openStudyTab(${JSON.stringify(tab)});
            return true;`
        );
    // a draft of every answer and the review page, as a person who answered everything has
    const fillDraft = (h) =>
        AC.agentPage(
            h,
            `const T = await mod("app/view/study/studyteststore.ts");
            globalStore.set(T.studyTestDraftAtom, { month: ${JSON.stringify(MONTH)}, draft: { writing: "Hi team, the build is red again.", reading: ${JSON.stringify(READING_ANSWERS)}, listening: ${JSON.stringify(LISTEN_ANSWERS)} } });
            T.goToStudyTestStep("review");
            return true;`
        );
    const keptAtom = (h, month) =>
        AC.agentPage(
            h,
            `const T = await mod("app/view/study/studyteststore.ts");
            globalStore.set(T.studyTestKeptAtom, ${JSON.stringify(month)});
            return true;`
        );

    function lifecycle(label) {
        return {
            async arrange(h) {
                const ctx = {};
                try {
                    await installMock(h);
                    if (!(await installSpeech(h))) throw new Error("this page has no speechSynthesis");
                    await resetTest(h);
                    await openTab(h, "test");
                } catch (e) {
                    ctx.arrangeError = String(e?.message ?? e);
                }
                return ctx;
            },
            async teardown(h) {
                const step = async (what, fn) => {
                    try {
                        await fn();
                    } catch (e) {
                        console.error(`${label} teardown: ${what} failed: ${e?.message ?? e}`);
                    }
                };
                await step("reset the test", () => resetTest(h));
                await step("back to the Overview", () => openTab(h, "overview"));
                await step("remove the voice stub", () => removeSpeech(h));
                await step("remove the RPC mock", () => removeMock(h));
                await step("go home", () => h.goto("cockpit"));
            },
        };
    }

    const makeRun = (steps) => {
        const rec = (step, ok, detail) => steps.push({ step, ok: ok === true, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
        // a step that throws is a failed step, not the end of the run: the ones after it read what they need themselves
        const run = async (name, fn) => {
            try {
                await fn(name);
            } catch (e) {
                rec(name, false, `the step threw: ${String(e?.message ?? e)}`);
            }
        };
        return { rec, run };
    };

    // --- study-test -----------------------------------------------------------------------------------------------------

    const studyTest = {
        name: "study-test",
        surface: "study",
        ...lifecycle("study-test"),

        async assert(h, ctx) {
            const steps = [];
            const { rec, run } = makeRun(steps);
            if (ctx.arrangeError != null) {
                rec("0. the RPC mock and the voice", false, ctx.arrangeError);
                return steps;
            }
            const until = (expr, ms = SHORT_MS) => polishWaitFor(h, expr, ms);
            const read = () => h.ev(TEST_READ);
            const clickIn = (sel) => click(h, `${SURF}?.querySelector(${JSON.stringify(sel)})`);
            const WRITING = "Hi team, the build is red again.";
            const PICKS = [1, 0, 3, 2, 1];
            const LISTEN_PICKS = LISTEN_ANSWERS;
            const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

            await until(`!!document.querySelector("[data-study-test-intro]")`, WAIT_MS);
            await polishNap(400);

            // 1. the page before the test
            await run("1. not started", async (name) => {
                const got = await read();
                await shot(h, "study-test", "1-not-started");
                rec(
                    `${name}: the Test tab is the fifth tab and selected, the header reads "A rough level check, once a month", and the page says what the test is, "about 25 minutes", "A rough level, not an official one." and offers Start the test; no test has been started`,
                    got?.tab === "test" &&
                        got.tabs.map((t) => t.id).join() === "overview,words,read,tips,test" &&
                        got.tabs[4].selected === true &&
                        got.header === "A rough level check, once a month" &&
                        got.phase === "none" &&
                        got.intro?.includes("about 25 minutes") === true &&
                        got.intro.includes("Check your English once a month") &&
                        got.rough === "A rough level, not an official one." &&
                        got.start?.text === "Start the test" &&
                        got.start.disabled === false &&
                        got.error == null &&
                        (await mockCalls(h, "studyteststart")).length === 0,
                    { tab: got?.tab, tabs: got?.tabs, header: got?.header, phase: got?.phase, intro: got?.intro, rough: got?.rough, start: got?.start, error: got?.error }
                );
            });

            // 2. Start writes the paper; the writing part with its count and its save
            await run("2. writing", async (name) => {
                await clearMockCalls(h);
                const clicked = await clickIn("[data-study-test-start]");
                const waiting = await read();
                const arrived = await until(`!!document.querySelector("[data-study-test-writing]")`, WAIT_MS);
                await polishNap(300);
                const first = await read();
                const typedAt = await (async () => {
                    await typeInto(h, `${SURF}?.querySelector("[data-study-test-writing]")`, WRITING);
                    return read();
                })();
                const savedEarly = (await mockCalls(h, "studytestsave")).length;
                await polishNap(SAVE_WAIT_MS);
                const saves = await mockCalls(h, "studytestsave");
                await shot(h, "study-test", "2-writing");
                rec(
                    `${name}: Start shows "Writing your test" while the paper is written, then the writing part: step 1 of 4 current, the task, an empty box and "About 120 words"; typing "${WRITING}" makes the count "7 words · about 120" at once and sends nothing yet, and a second later exactly one StudyTestSave carries the text with no pick`,
                    clicked &&
                        waiting?.phase === "starting" &&
                        waiting.waiting?.startsWith("Writing your test") === true &&
                        arrived &&
                        first?.phase === "writing" &&
                        first.steps.map((s) => s.id).join() === "writing,reading,listening,review" &&
                        first.steps[0].current === true &&
                        first.steps.slice(1).every((s) => s.current === false) &&
                        first.prompt === PROMPT &&
                        first.writing === "" &&
                        first.count === "About 120 words" &&
                        first.next === "Next: Reading" &&
                        first.back == null &&
                        typedAt?.writing === WRITING &&
                        typedAt.count === "7 words · about 120" &&
                        savedEarly === 0 &&
                        saves.length === 1 &&
                        same(saves[0], { writing: WRITING, reading: [-1, -1, -1, -1, -1], listening: [-1, -1, -1] }) &&
                        (await mockCalls(h, "studyteststart")).length === 1,
                    { clicked, waiting: waiting?.waiting, phase: first?.phase, steps: first?.steps, prompt: first?.prompt, count: first?.count, next: first?.next, typed: typedAt?.count, savedEarly, saves }
                );
            });

            // 3. the reading part
            await run("3. reading", async (name) => {
                const next = await clickIn("[data-study-test-next]");
                await polishNap(200);
                const before = await read();
                const picked = [];
                for (let i = 0; i < PICKS.length; i++) {
                    picked.push(await clickIn(`[data-study-test-q="reading-${i}"] label:nth-of-type(${PICKS[i] + 1})`));
                }
                const after = await read();
                await polishNap(SAVE_WAIT_MS);
                const saves = await mockCalls(h, "studytestsave");
                // wavesrv publishes nothing for a save: the test it answers with is the one the page then holds
                const held = await AC.agentPage(
                    h,
                    `const T = await mod("app/view/study/studyteststore.ts");
                    return globalStore.get(T.studyTestAtom)?.reading?.questions.map((q) => q.picked) ?? null;`
                );
                await shot(h, "study-test", "3-reading");
                rec(
                    `${name}: Next shows step 2 with the text and 5 questions of 4 choices each, none picked, and Writing marked done; clicking a choice in each question checks that radio only, and once the picks settle the last StudyTestSave carries the writing and the five picks [1,0,3,2,1]`,
                    next &&
                        before?.phase === "reading" &&
                        before.steps[1].current === true &&
                        before.steps[0].done === true &&
                        before.readingText === READING_TEXT &&
                        before.questions.length === 5 &&
                        before.questions.every((q, i) => q.id === `reading-${i}` && q.choices.length === 4 && q.picked === -1) &&
                        before.questions[0].question === `1. ${READING_QUESTIONS[0].question}` &&
                        before.back === "Back: Writing" &&
                        before.next === "Next: Listening" &&
                        picked.every(Boolean) &&
                        same(after?.questions.map((q) => q.picked), PICKS) &&
                        same(saves.at(-1), { writing: WRITING, reading: PICKS, listening: [-1, -1, -1] }) &&
                        same(held, PICKS),
                    { next, held, phase: before?.phase, steps: before?.steps, questions: before?.questions.length, picks: after?.questions.map((q) => q.picked), lastSave: saves.at(-1), saveCount: saves.length }
                );
            });

            // 4. the listening part: the voice reads the passage twice and the text never shows
            await run("4. listening", async (name) => {
                const next = await clickIn("[data-study-test-next]");
                await polishNap(200);
                const before = await read();
                const played1 = await clickIn("[data-study-test-play]");
                const one = await read();
                const spoken1 = await spoken(h);
                const played2 = await clickIn("[data-study-test-play]");
                const two = await read();
                const spoken2 = await spoken(h);
                const third = await clickIn("[data-study-test-play]");
                const spoken3 = await spoken(h);
                const picked = [];
                for (let i = 0; i < LISTEN_PICKS.length; i++) {
                    picked.push(await clickIn(`[data-study-test-q="listening-${i}"] label:nth-of-type(${LISTEN_PICKS[i] + 1})`));
                }
                const after = await read();
                await polishNap(SAVE_WAIT_MS);
                const saves = await mockCalls(h, "studytestsave");
                await shot(h, "study-test", "4-listening");
                rec(
                    `${name}: Next shows step 3 with "You can play it 2 times." and Play, 3 questions, and the passage nowhere on the page; the first Play hands the whole passage to the voice once ("1 play left.", Play again), the second Play a second time and then Play is disabled with "No plays left. Answer from what you heard."; a press on the disabled button reads nothing; the three picks are saved after the five of reading`,
                    next &&
                        before?.phase === "listening" &&
                        before.steps[2].current === true &&
                        before.steps[1].done === true &&
                        before.plays === "You can play it 2 times." &&
                        before.play?.text === "Play" &&
                        before.play.disabled === false &&
                        before.passageDrawn === false &&
                        before.questions.length === 3 &&
                        before.questions.every((q) => q.choices.length === 4 && q.picked === -1) &&
                        played1 &&
                        same(spoken1, [LISTEN_TEXT]) &&
                        one?.plays === "1 play left." &&
                        one.play?.text === "Play again" &&
                        one.play.disabled === false &&
                        played2 &&
                        same(spoken2, [LISTEN_TEXT, LISTEN_TEXT]) &&
                        two?.plays === "No plays left. Answer from what you heard." &&
                        two.play?.disabled === true &&
                        two.passageDrawn === false &&
                        third &&
                        spoken3.length === 2 &&
                        picked.every(Boolean) &&
                        same(after?.questions.map((q) => q.picked), LISTEN_PICKS) &&
                        same(saves.at(-1), { writing: WRITING, reading: PICKS, listening: LISTEN_PICKS }),
                    { next, phase: before?.phase, plays: before?.plays, play: before?.play, passageDrawn: before?.passageDrawn, afterOne: { plays: one?.plays, play: one?.play }, afterTwo: { plays: two?.plays, play: two?.play }, spoken: spoken3.length, picks: after?.questions.map((q) => q.picked), lastSave: saves.at(-1) }
                );
            });

            // 5. Submit: the review, the wait, the result
            await run("5. submit and result", async (name) => {
                const next = await clickIn("[data-study-test-next]");
                await polishNap(200);
                const review = await read();
                // a change just before Submit leaves a save waiting for its second: Submit must drop it, since wavesrv holds
                // its lock through the grading and the answers go with the Submit
                await clearMockCalls(h);
                await AC.agentPage(
                    h,
                    `const T = await mod("app/view/study/studyteststore.ts");
                    T.setStudyTestWriting(${JSON.stringify(WRITING)});
                    return true;`
                );
                const clicked = await clickIn("[data-study-test-submit]");
                const grading = await read();
                const arrived = await until(`!!document.querySelector("[data-study-test-result]")`, WAIT_MS);
                await polishNap(1300);
                const got = await read();
                const sent = await mockCalls(h, "studytestsubmit");
                const savedMeanwhile = await mockCalls(h, "studytestsave");
                await shot(h, "study-test", "5-result");
                // What's new's picture of this feature (CHANGELOG's big line)
                await h.whatsnewShot("study-test", { selector: "[data-study-surface]", version: "1.18.0", align: "top" }).catch((e) => console.log(`whatsnew shot study-test: ${e.message}`));
                const r = got?.result;
                rec(
                    `${name}: the Submit step lists Writing, Reading and Listening as done with "7 words", "5 of 5 answered" and "3 of 3 answered" and offers Submit the test; Submit shows "Grading your test" and sends the whole draft once; the result then shows Overall B1, Writing B1, Reading B1 (3 of 5 right) and Listening B2 (2 of 3 right), the three rubric lines, the two work-on lines, "A rough level, not an official one.", the passage (now on the page), and no suggestion`,
                    next &&
                        review?.phase === "review" &&
                        review.steps[3].current === true &&
                        review.reviews.map((x) => `${x.id}:${x.done}:${x.text}`).join("|") ===
                            "writing:true:Writing7 words|reading:true:Reading5 of 5 answered|listening:true:Listening3 of 3 answered" &&
                        review.reason == null &&
                        review.submit?.text === "Submit the test" &&
                        review.submit.disabled === false &&
                        review.next == null &&
                        clicked &&
                        grading?.phase === "grading" &&
                        grading.waiting?.startsWith("Grading your test") === true &&
                        arrived &&
                        sent.length === 1 &&
                        same(sent[0], { writing: WRITING, reading: PICKS, listening: LISTEN_PICKS }) &&
                        savedMeanwhile.length === 0 &&
                        got?.phase === "done" &&
                        same(r?.levels.map((l) => `${l.key}:${l.level}:${l.sub}`), ["overall:B1:", "writing:B1:", "reading:B1:3 of 5 right", "listening:B2:2 of 3 right"]) &&
                        r.rough?.startsWith("A rough level, not an official one.") === true &&
                        same(r.rubric, [["Grammar", RESULT.rubric[0]], ["Words", RESULT.rubric[1]], ["Clarity", RESULT.rubric[2]]]) &&
                        same(r.workon, RESULT.workon) &&
                        r.passage?.includes(LISTEN_MARK) === true &&
                        r.suggest == null &&
                        r.suggestDone == null &&
                        got.steps.length === 0,
                    { next, review: review?.reviews, submit: review?.submit, grading: grading?.waiting, sent, saves: savedMeanwhile.length, levels: r?.levels, rubric: r?.rubric, workon: r?.workon, rough: r?.rough, suggest: r?.suggest, passage: r?.passage?.slice(0, 60) }
                );
            });

            // 6. a result far from the level: the suggestion
            await run("6. suggestion", async (name) => {
                await setData(h, { result: SUGGEST_RESULT });
                await setData(h, { test: { ...PAPER, state: "done", writing: WRITING, result: SUGGEST_RESULT } });
                await until(`!!document.querySelector("[data-study-test-suggest]")`, WAIT_MS);
                const asked = (await read())?.result;
                await shot(h, "study-test", "6-suggest");
                // Keep: the level stays and the buttons go
                await clickIn("[data-study-test-keep]");
                const kept = (await read())?.result;
                await keptAtom(h, null);
                await until(`!!document.querySelector("[data-study-test-change]")`);
                // Change level: StudySet{level: Hard}, then the line says it is done
                await clearMockCalls(h);
                const clicked = await clickIn("[data-study-test-change]");
                await polishNap(300);
                const sets = await mockCalls(h, "studyset");
                const changed = (await read())?.result;
                rec(
                    `${name}: a result of B2 on Easy says "Your overall result, B2, is above your level, Easy. Hard may fit you better." with Change level to Hard and Keep Easy; Keep drops both and says "Your level stays Easy."; Change level sends StudySet{level: Hard} and the line then says "Your level is Hard now."`,
                    asked?.suggest === "Your overall result, B2, is above your level, Easy. Hard may fit you better.Change level to HardKeep Easy" &&
                        asked.change === "Change level to Hard" &&
                        asked.keep === "Keep Easy" &&
                        asked.suggestDone == null &&
                        kept?.suggest == null &&
                        kept.suggestDone === "Your level stays Easy." &&
                        clicked &&
                        sets.length === 1 &&
                        same(sets[0], { level: "Hard" }) &&
                        changed?.suggest == null &&
                        changed.suggestDone === "Your level is Hard now." &&
                        same(changed.levels.map((l) => l.level), ["B2", "B2", "B2", "C1"]),
                    { asked: { suggest: asked?.suggest, change: asked?.change, keep: asked?.keep }, kept: kept?.suggestDone, sets, changed: changed?.suggestDone, levels: changed?.levels.map((l) => l.level) }
                );
            });

            // 7. the Overview chart of two months
            await run("7. overview chart", async (name) => {
                await setData(h, { overview: { ...OVERVIEW, tests: TEST_RESULTS } });
                const tab = await clickIn('[data-study-tab-btn="overview"]');
                const drawn = await until(`!!document.querySelector('[data-study-chart="test"]')`, WAIT_MS);
                await polishNap(400);
                const chart = await h.ev(TEST_CHART_READ);
                const hovered = await hoverAt(h, `document.querySelector('[data-study-chart="test"] svg rect[fill="transparent"]')`, 0.98);
                const tip = (await h.ev(TEST_CHART_READ))?.tip;
                await shot(h, "study-test", "7-overview");
                const per = (skill) => chart?.lines.find((l) => l.skill === skill)?.vertices;
                rec(
                    `${name}: the Overview draws "Level on the monthly test" under the two weekly charts, noting "A rough level, not an official one", with a legend of Writing, Reading and Listening, one line of two vertices for each skill and one mark per skill per month (circle, square, diamond) with each skill shifted a few pixels sideways so skills at the same level in a month do not hide each other (writing and listening tie in both months of the fixture), C1 to A2 and Nov 2026 to Dec 2026 on the axes and a table of two months for a screen reader; hovering the last month names it with its overall and each skill`,
                    tab &&
                        drawn &&
                        same(chart?.order, ["mistakes", "level", "test"]) &&
                        chart.title === "Level on the monthly test" &&
                        chart.note === "A rough level, not an official one" &&
                        per("writing") === 2 &&
                        per("reading") === 2 &&
                        per("listening") === 2 &&
                        same(chart.marks, { circles: 2, squares: 2, diamonds: 2 }) &&
                        same(chart.shifts, ["translate(-7 0)", "translate(0 0)", "translate(7 0)"]) &&
                        same(chart.legend, ["Writing", "Reading", "Listening"]) &&
                        ["C1", "B2", "B1", "A2", "Nov 2026", "Dec 2026"].every((t) => chart.texts.includes(t)) &&
                        same(chart.tableHead, ["Month", "Overall", "Writing", "Reading", "Listening"]) &&
                        same(chart.tableRows, ["Nov 2026 | B1 | B1 | A2 | B1", "Dec 2026 | B2 | B2 | B1 | B2"]) &&
                        chart.size?.h === 150 &&
                        hovered &&
                        tip === "Dec 2026 · Overall B2 · Writing B2 · Reading B1 · Listening B2",
                    { tab, order: chart?.order, title: chart?.title, note: chart?.note, lines: chart?.lines, marks: chart?.marks, legend: chart?.legend, texts: chart?.texts, rows: chart?.tableRows, size: chart?.size, tip }
                );
            });

            // 8. a failed start
            await run("8. failed start", async (name) => {
                await setMock(h, { failStart: true });
                await setData(h, { test: { month: MONTH } });
                await resetTest(h);
                await openTab(h, "test");
                await until(`!!document.querySelector("[data-study-test-intro]")`, WAIT_MS);
                await clearMockCalls(h);
                const clicked = await clickIn("[data-study-test-start]");
                await until(`!!document.querySelector("[data-study-test-error]")`, WAIT_MS);
                await polishNap(200);
                const failed = await read();
                await shot(h, "study-test", "8-start-failed");
                await setMock(h, { failStart: false });
                const retried = await clickIn("[data-study-test-start]");
                const arrived = await until(`!!document.querySelector("[data-study-test-writing]")`, WAIT_MS);
                const got = await read();
                rec(
                    `${name}: a Start that fails keeps the Start page, says "Could not start the test: the model did not answer." and the button now reads Try again; Try again asks again and the writing part opens`,
                    clicked &&
                        failed?.phase === "none" &&
                        failed.error === "Could not start the test: the model did not answer." &&
                        failed.start?.text === "Try again" &&
                        retried &&
                        arrived &&
                        got?.phase === "writing" &&
                        got.error == null &&
                        (await mockCalls(h, "studyteststart")).length === 2,
                    { clicked, phase: failed?.phase, error: failed?.error, start: failed?.start, retried, arrived, after: got?.phase }
                );
            });

            // 9. a failed submit
            await run("9. failed submit", async (name) => {
                await setMock(h, { failSubmit: true });
                await fillDraft(h);
                await until(`!!document.querySelector("[data-study-test-submit]")`, WAIT_MS);
                await clearMockCalls(h);
                const clicked = await clickIn("[data-study-test-submit]");
                const grading = await read();
                await until(`!!document.querySelector("[data-study-test-error]")`, WAIT_MS);
                await polishNap(200);
                const failed = await read();
                await setMock(h, { failSubmit: false });
                const retried = await clickIn("[data-study-test-submit]");
                const arrived = await until(`!!document.querySelector("[data-study-test-result]")`, WAIT_MS);
                const got = await read();
                rec(
                    `${name}: a Submit that fails stays on the Submit step with the answers, says "Could not grade your test: grading did not answer. Your answers are saved." and the button reads Try again; Try again grades it and the result shows`,
                    clicked &&
                        grading?.phase === "grading" &&
                        failed?.phase === "review" &&
                        failed.error === "Could not grade your test: grading did not answer. Your answers are saved." &&
                        failed.submit?.text === "Try again" &&
                        failed.submit.disabled === false &&
                        retried &&
                        arrived &&
                        got?.phase === "done" &&
                        (await mockCalls(h, "studytestsubmit")).length === 2,
                    { clicked, grading: grading?.phase, phase: failed?.phase, error: failed?.error, submit: failed?.submit, retried, arrived, after: got?.phase }
                );
            });

            return steps;
        },
    };

    return [studyTest];
}
