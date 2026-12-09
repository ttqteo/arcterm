// English study mode (docs/superpowers/specs/2026-12-09-english-study-mode-design.md): the Study surface, its Overview and
// Words tabs. The scenarios study-surface-overview and study-surface-words show the boards Dashboard.dc.html and
// Words.dc.html:
//
//   study-surface-overview: the Overview with a Monday recap. 1 recap: Easy → Medium with its reason, the top mistakes and
//   the ten words, Keep Easy and Change level; Keep Easy reaches StudySet{level: Easy} and the card says the level is the
//   person's own; Change level opens the four levels. 2 tiles and charts: the four tiles with the week's numbers and the two
//   single-series charts drawn from the stubbed weeks, the latest week ringed, a hover naming the week. 3 range: 4 weeks, 12
//   weeks and All each ask StudyOverview for that many weeks (12, 4 and 0) and redraw. 4 mistakes and words: the table's rows
//   with the week's and the range's counts, the ten words, and Review these 10 opening Words with exactly those cards. 5 empty:
//   a first day with no data says where the numbers come from, and Turn on English only reaches StudySet.
//
//   study-surface-words: the notebook and its review card. 1 list: every word with its meaning, its sentence with the word in
//   bold, four strength dots and when it comes back; the Due filter narrows it, and the search finds a word typed without
//   its marks. 2 card: the first due card with a gap and its hint, a digit before the answer and a digit in the search box
//   grading nothing, Space showing the answer, the four grades with their intervals, key 3 reaching StudyReview{grade: good}
//   and the next card coming face down. 3 done: no card left, which says when the next one comes, and no key grades.
//
// The study RPCs are stubbed in the page, as scenarios-chat-suggest-card.mjs mocks wavesrv: window.__studySurfaceMock answers
// studystate, studyset, studyoverview, studywords and studyreview from its own data (a review is scheduled by the rule of
// pkg/study/srs.go) and records the calls it was given; no real agent runs and no model is called. Every other call goes on to
// whatever client was installed before. The scenarios change the data between steps and have the stores read it again (a
// stand-in for a `study:changed` event). Keys and clicks are real CDP input events.

import * as AC from "./agent-page-fixtures.mjs";

const WAIT_MS = 15000;
const SHORT_MS = 5000;
const MOCK_KEY = "__studySurfaceMock";
const DAY = 86_400_000;
const HOUR = 3_600_000;

// --- what wavesrv would answer -----------------------------------------------------------------------------------------

const LEVEL_SINCE = new Date(2026, 11, 3, 9, 0, 0).getTime();
const RECAP_WORDS = [
    "flaky",
    "strip",
    "heads-up",
    "workaround",
    "roll back",
    "edge case",
    "regression",
    "out of scope",
    "blocker",
    "trade-off",
];
const REASON =
    "Bạn mở Tóm tắt tiếng Việt ít hẳn và lỗi mỗi tin giảm, nên agent sẽ viết câu dài hơn và dùng thêm cụm từ văn phòng.";
const RECAP = {
    week: "2026-W49",
    from: "2026-12-01",
    to: "2026-12-07",
    oldlevel: "Easy",
    newlevel: "Medium",
    reason: REASON,
    top: [
        { kind: "Past tense in stories", example: '"is down" → "went down"', week: 4, total: 9 },
        { kind: "is + verb", example: '"is fail" → "is failing"', week: 3, total: 7 },
        { kind: 'Missing "the"', example: '"check log" → "check the logs"', week: 2, total: 6 },
    ],
    words: RECAP_WORDS,
};
// twenty weeks, oldest first: the range asks for the last 4, 12 or all of them; the level steps up once, at W46
const MISTAKE_RATES = [2, 2, 1.9, 1.8, 1.6, 1.4, 1.5, 1.3, 1.2, 1.1, 1.0, 0.9, 0.9, 0.8, 0.7, 0.8, 0.7, 0.6, 0.6, 0.5];
const WEEKS = MISTAKE_RATES.map((rate, i) => ({
    week: `2026-W${30 + i}`,
    mistakespermsg: rate,
    level: 30 + i < 46 ? "Easy" : "Medium",
}));
const OVERVIEW = {
    recap: RECAP,
    englishpct: 62,
    englishpctlast: 48,
    mistakespermsg: 0.6,
    mistakespermsglast: 0.7,
    viopened: 3,
    replies: 21,
    practicedays: 4,
    weeks: WEEKS,
    mistakes: [
        { kind: "Past tense in stories", example: '"is down" → "went down"', week: 4, total: 9 },
        { kind: "is + verb", example: '"is fail" → "is failing"', week: 3, total: 7 },
        { kind: 'Missing "the"', example: '"check log" → "check the logs"', week: 2, total: 6 },
        { kind: '"discuss about"', week: 0, total: 3 },
    ],
    recaps: [
        { week: "2026-W48", from: "2026-11-24", to: "2026-11-30", oldlevel: "Easy", newlevel: "Easy", reason: "Fewer than 10 messages this week." },
        { week: "2026-W47", from: "2026-11-17", to: "2026-11-23", oldlevel: "Medium", newlevel: "Easy", reason: "Lỗi mỗi tin tăng nhiều." },
    ],
    learned: 14,
    due: 6,
};
const EMPTY_OVERVIEW = {
    englishpct: 0,
    englishpctlast: 0,
    mistakespermsg: 0,
    mistakespermsglast: 0,
    viopened: 0,
    replies: 0,
    practicedays: 0,
    weeks: [],
    mistakes: [],
    recaps: [],
    learned: 0,
    due: 0,
};

// the notebook, due times as offsets from the moment the page reads it (the stub adds Date.now())
const w = (word, vi, sentence, patch = {}) => ({
    word,
    vi,
    pos: "n",
    ipa: "",
    also: "",
    sentence,
    source: "reply",
    addedAgo: 10 * DAY,
    dueIn: 0,
    interval: 0,
    strength: 0,
    reps: 0,
    lapses: 0,
    ...patch,
});
const NOTEBOOK = [
    w("flaky", "không ổn định, lúc được lúc không", "The Windows test is flaky: it fails about once in ten runs.", {
        pos: "adj",
        ipa: "ˈfleɪ.ki",
        also: '"a flaky network", "the CI is flaky today"',
        dueIn: -DAY,
        interval: 1,
        strength: 1,
        reps: 1,
    }),
    w("strip", "bỏ bớt (symbols)", "Do you want to keep them, or should I strip them?", {
        pos: "v",
        dueIn: -2 * HOUR,
        reps: 2,
        lapses: 1,
    }),
    w("heads-up", "báo trước", "Heads-up: the installer is 3 MB bigger.", {
        source: "paste",
        dueIn: 4 * DAY,
        interval: 4,
        strength: 2,
        reps: 3,
    }),
    w("workaround", "cách lách tạm", "This is a workaround until the upstream fix lands.", {
        source: "lookup",
        tags: ["looked up"],
        dueIn: DAY,
        interval: 1,
        strength: 1,
        reps: 1,
    }),
    w("roll back", "quay về bản trước", "Let's roll back the last commit and try again.", {
        pos: "v",
        tags: ["you wrote it"],
        dueIn: 30 * DAY,
        interval: 25,
        strength: 3,
        reps: 5,
    }),
    w("edge case", "trường hợp biên", "That edge case only shows up on Windows.", { addedAgo: 3 * DAY, dueIn: -3 * HOUR }),
    w("regression", "lỗi hồi quy", "This is a regression from the last release.", { addedAgo: 2 * DAY, dueIn: -HOUR }),
    w("out of scope", "ngoài phạm vi", "Mac signing is out of scope for this change.", { pos: "adj", addedAgo: DAY, dueIn: -4 * HOUR }),
    w("blocker", "việc đang chặn", "The missing key is a blocker.", { dueIn: 2 * DAY, interval: 2, strength: 1, reps: 2 }),
    w("trade-off", "sự đánh đổi", "There is a trade-off between speed and size.", { source: "paste", dueIn: 3 * DAY, interval: 3, strength: 1, reps: 2 }),
    // the oldest review that is due, and not one of the recap's ten: the plain queue starts with it, the recap's round does not
    w("bug triage", "phân loại lỗi", "We do bug triage every Monday.", { dueIn: -5 * DAY, interval: 2, strength: 1, reps: 2 }),
];
const MISTAKES = [
    { kind: "Past tense in stories", week: 4, total: 9 },
    { kind: "is + verb", week: 3, total: 7 },
];

// --- page expressions --------------------------------------------------------------------------------------------------

const SURF = `document.querySelector("[data-study-surface]")`;
const FLAT = `((el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim())`;
// a card made of blocks (a title over a body): textContent runs one block into the next with no space, so read each block
// child through FLAT, drop the empty ones and join them with one space
const FLAT_BLOCKS = `((el) => [...(el?.children ?? [])].map(${FLAT}).filter(Boolean).join(" "))`;

// the surface's header, tabs and range as drawn: null while the surface is not on screen
const HEAD_READ = `(() => {
    const flat = ${FLAT};
    const s = ${SURF};
    if (!s) return null;
    return {
        tab: s.getAttribute("data-study-tab"),
        header: flat(s.querySelector("[data-study-header]")),
        tabs: [...s.querySelectorAll("[data-study-tab-btn]")].map((b) => ({ id: b.getAttribute("data-study-tab-btn"), selected: b.getAttribute("aria-selected") === "true", text: flat(b) })),
        ranges: [...s.querySelectorAll("[data-study-range]")].map((b) => ({ weeks: b.getAttribute("data-study-range"), pressed: b.getAttribute("aria-pressed") === "true", text: flat(b) })),
    };
})()`;

// the Overview as drawn
const OVERVIEW_READ = `(() => {
    const flat = ${FLAT};
    const flatBlocks = ${FLAT_BLOCKS};
    const s = ${SURF};
    if (!s) return null;
    const q = (sel) => s.querySelector(sel);
    const text = (sel) => (q(sel) ? flat(q(sel)) : null);
    const recap = q("[data-study-recap]");
    return {
        loading: !!q("[data-study-loading]"),
        drawn: !!q("[data-study-overview]"),
        empty: q("[data-study-overview-empty]") ? flatBlocks(q("[data-study-overview-empty]")) : null,
        turnOn: text("[data-study-turn-on]"),
        recap: recap
            ? {
                  label: text("[data-study-recap-label]"),
                  move: [...recap.querySelectorAll("[data-study-recap-move] > span")].map(flat),
                  reason: text("[data-study-recap-reason]"),
                  note: text("[data-study-recap-note]"),
                  keep: text("[data-study-keep]"),
                  change: text("[data-study-change]"),
                  top: [...recap.querySelectorAll("[data-study-top]")].map(flat),
                  words: text("[data-study-recap-words]"),
                  review: text("[data-study-review-these]"),
              }
            : null,
        tiles: [...s.querySelectorAll("[data-study-tile]")].map((t) => ({ key: t.getAttribute("data-study-tile"), label: flat(t.children[0]), value: flat(t.querySelector("[data-study-tile-value]")), sub: flat(t.querySelector("[data-study-tile-sub]")) })),
        mistakes: {
            column: text("[data-study-mistakes-column]"),
            none: text("[data-study-mistakes-none]"),
            rows: [...s.querySelectorAll("[data-study-mistake-row]")].map((r) => ({ kind: r.getAttribute("data-study-mistake-row"), week: flat(r.querySelector("[data-study-mistake-week]")), total: flat(r.querySelector("[data-study-mistake-total]")) })),
        },
        past: {
            learned: text("[data-study-learned]"),
            none: text("[data-study-past-none]"),
            rows: [...s.querySelectorAll("[data-study-past-row]")].map((r) => [...r.querySelectorAll("button > span")].map(flat).join(" ")),
        },
    };
})()`;

// one chart as drawn: the vertices of its line, the words on its axes, the rings and the table a screen reader gets
const chartRead = (id) => `(() => {
    const flat = ${FLAT};
    const fig = document.querySelector('[data-study-chart="${id}"]');
    if (!fig) return null;
    const svg = fig.querySelector("svg");
    const line = svg?.querySelector("polyline");
    const box = svg?.getBoundingClientRect();
    return {
        title: flat(fig.querySelector("figcaption span")),
        svg: !!svg,
        label: svg?.getAttribute("aria-label") ?? null,
        vertices: line ? line.getAttribute("points").trim().split(/\\s+/).length : 0,
        texts: [...(svg?.querySelectorAll("text") ?? [])].map(flat),
        rings: svg?.querySelectorAll("circle").length ?? 0,
        tableRows: fig.querySelectorAll("table tbody tr").length,
        empty: fig.querySelector("[data-study-chart-empty]") ? flat(fig.querySelector("[data-study-chart-empty]")) : null,
        size: box ? { w: Math.round(box.width), h: Math.round(box.height) } : null,
        tip: fig.querySelector("[data-study-chart-tip]") ? flat(fig.querySelector("[data-study-chart-tip]")) : null,
    };
})()`;

// the Words tab as drawn
const WORDS_READ = `(() => {
    const flat = ${FLAT};
    const flatBlocks = ${FLAT_BLOCKS};
    const s = ${SURF};
    if (!s) return null;
    const q = (sel) => s.querySelector(sel);
    const text = (sel) => (q(sel) ? flat(q(sel)) : null);
    const card = q("[data-study-card]");
    const done = q("[data-study-done]");
    return {
        loading: !!q("[data-study-loading]"),
        drawn: !!q("[data-study-words]"),
        search: q("[data-study-search]") ? q("[data-study-search]").value : null,
        filters: [...s.querySelectorAll("[data-study-filter]")].map((b) => ({ key: b.getAttribute("data-study-filter"), pressed: b.getAttribute("aria-pressed") === "true", text: flat(b) })),
        empty: text("[data-study-words-empty]"),
        none: text("[data-study-words-none]"),
        rows: [...s.querySelectorAll("[data-study-row]")].map((r) => ({
            word: r.getAttribute("data-study-row"),
            wordCell: flat(r.querySelector("[data-study-row-word]")),
            meaning: flat(r.querySelector("td")?.children[1]),
            lookedUp: !!r.querySelector("[data-study-looked-up]"),
            sentence: flat(r.querySelector("[data-study-row-sentence]")),
            bold: [...r.querySelectorAll("[data-study-row-sentence] span.text-primary")].map(flat),
            youWrote: flat(r.querySelector("[data-study-row-sentence]")).endsWith("· you wrote it"),
            dots: Number(r.querySelector("[data-study-strength]")?.getAttribute("data-study-strength")),
            dotLabel: r.querySelector("[data-study-strength]")?.getAttribute("aria-label") ?? null,
            green: r.querySelectorAll("[data-study-strength] span.bg-success").length,
            blue: r.querySelectorAll("[data-study-strength] span.bg-accent").length,
            next: flat(r.querySelector("[data-study-next]")),
            nextDue: r.querySelector("[data-study-next]")?.className.includes("text-accent") ?? false,
        })),
        left: text("[data-study-left]"),
        card: card
            ? {
                  word: card.getAttribute("data-study-card"),
                  front: text("[data-study-front]"),
                  gap: !!q("[data-study-gap]"),
                  hint: text("[data-study-hint]"),
                  show: !!q("[data-study-show]"),
                  answer: !!q("[data-study-answer]"),
                  answerWord: text("[data-study-answer-word]"),
                  answerMeta: text("[data-study-answer-meta]"),
                  also: text("[data-study-also]"),
                  grades: [...s.querySelectorAll("[data-study-grade]")].map((g) => ({ grade: g.getAttribute("data-study-grade"), text: flat(g), interval: flat(g.querySelector("[data-study-grade-interval]")), disabled: g.disabled })),
              }
            : null,
        done: done ? flatBlocks(done) : null,
        error: text("[data-study-review-error]"),
    };
})()`;

export default function (kit) {
    const { polishWaitFor, polishNap } = kit;

    // --- input ----------------------------------------------------------------------------------------------------------

    // A mouse click at the middle of the element `expr` evaluates to; false when none is drawn. Something still moving into
    // place is clicked where it settles.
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

    // the pointer over the element `expr` evaluates to, `fx` of the way across it
    async function hoverAt(h, expr, fx) {
        const box = await h.ev(`(() => {
            const el = ${expr};
            if (!el) return null;
            const r = el.getBoundingClientRect();
            return { x: Math.round(r.x + r.width * ${fx}), y: Math.round(r.y + r.height / 2) };
        })()`);
        if (box == null) return false;
        await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: box.x, y: box.y });
        await polishNap(200);
        return true;
    }

    // a key as the keyboard sends it. `text` is given for the keys that type (a digit into a focused field, Space): without
    // one CDP would send a key press that types nothing
    async function key(h, k, code, vk, text) {
        await h.cdp("Input.dispatchKeyEvent", { type: "keyDown", key: k, code, windowsVirtualKeyCode: vk, ...(text ? { text } : {}) });
        await h.cdp("Input.dispatchKeyEvent", { type: "keyUp", key: k, code, windowsVirtualKeyCode: vk });
        await polishNap(250);
    }
    const pressSpace = (h) => key(h, " ", "Space", 32, " ");
    const pressDigit = (h, n) => key(h, String(n), `Digit${n}`, 48 + n, String(n));

    async function typeInto(h, expr, text) {
        await h.ev(`${expr}?.focus()`);
        await h.cdp("Input.insertText", { text });
        await polishNap(250);
    }

    async function shot(h, scenario, name) {
        try {
            await h.shot(`cdp-shots/${scenario}-${name}.png`);
        } catch (e) {
            console.error(`${scenario}: the shot ${name} failed: ${e?.message ?? e}`);
        }
    }

    // --- the RPC mock ---------------------------------------------------------------------------------------------------

    // Stands in for wavesrv on the study commands: each is answered from window.<MOCK_KEY>.data (a copy, as the wire would
    // give one) and the writes are recorded in .calls. A review schedules the word by pkg/study/srs.go; StudySet changes the
    // state as wavesrv does. The notebook's due times are offsets, turned into times when the stub is installed. Every other
    // call goes on to whatever client was installed before.
    async function installMock(h) {
        const got = await AC.agentPage(
            h,
            `const api = (await mod("app/store/wshclientapi.ts")).RpcApi;
            if (!api || typeof api.setMockRpcClient !== "function") return "no-api";
            if (window.${MOCK_KEY}) return "already-installed";
            const prev = api.mockClient ?? null;
            const copy = (v) => JSON.parse(JSON.stringify(v));
            const now0 = Date.now();
            const words = ${JSON.stringify(NOTEBOOK)}.map(({ addedAgo, dueIn, ...rest }) => ({ ...rest, added: now0 - addedAgo, due: now0 + dueIn }));
            const m = {
                api, prev, calls: [], failReview: false,
                data: {
                    state: { englishonly: true, level: "Medium", levelsince: ${LEVEL_SINCE}, offdays: 0, nudge: false, todaydone: 0, due: 0, words: 0, notesdir: "" },
                    overview: ${JSON.stringify(OVERVIEW)},
                    words: { words, mistakes: ${JSON.stringify(MISTAKES)} },
                },
            };
            const DAYMS = 86400000;
            const schedule = (e, grade, now) => {
                const out = { ...e };
                let days;
                if (grade === "again") {
                    out.interval = 0;
                    out.strength = Math.max(0, e.strength - 1);
                    if (e.reps > 0) out.lapses = e.lapses + 1;
                    out.reps = e.reps + 1;
                    out.due = now + 600000;
                    return out;
                }
                if (grade === "hard") days = Math.max(1, e.interval * 1.2);
                else if (grade === "good") { days = e.interval > 0 ? e.interval * 2.5 : 4; out.strength = Math.min(3, e.strength + 1); }
                else { days = e.interval > 0 ? e.interval * 4 : 10; out.strength = 3; }
                out.interval = days;
                out.reps = e.reps + 1;
                out.due = now + Math.round(days * DAYMS);
                return out;
            };
            const stateNow = () => {
                const s = m.data.state;
                const ws = m.data.words.words;
                return { ...s, words: ws.length, due: ws.filter((x) => x.due <= Date.now()).length };
            };
            api.setMockRpcClient({
                mockWshRpcCall(client, command, data, opts) {
                    switch (command) {
                        case "studystate":
                            return Promise.resolve(copy(stateNow()));
                        case "studyset": {
                            m.calls.push({ command, data });
                            const s = m.data.state;
                            if (data?.englishonly != null) s.englishonly = data.englishonly;
                            if (data?.level) { s.level = data.level; s.levelsince = Date.now(); }
                            return Promise.resolve(copy(stateNow()));
                        }
                        case "studyoverview": {
                            m.calls.push({ command, data });
                            const ov = copy(m.data.overview);
                            const n = data?.weeks ?? 0;
                            if (n > 0) ov.weeks = ov.weeks.slice(-n);
                            return Promise.resolve(ov);
                        }
                        case "studywords":
                            return Promise.resolve(copy(m.data.words));
                        case "studyreview": {
                            m.calls.push({ command, data });
                            if (m.failReview) return Promise.reject(new Error("the review call failed"));
                            const ws = m.data.words.words;
                            const at = ws.findIndex((x) => x.word === data.word);
                            if (at < 0) return Promise.reject(new Error("no such word"));
                            ws[at] = schedule(ws[at], data.grade, Date.now());
                            return Promise.resolve(copy(ws[at]));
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
    // replaces parts of the stub's data (state, overview, words), then has the stores read it again: what a study:changed
    // event does
    const setData = (h, patch) =>
        AC.agentPage(
            h,
            `Object.assign(window.${MOCK_KEY}.data, ${JSON.stringify(patch)});
            const S = await mod("app/view/study/studystore.ts");
            const SS = await mod("app/view/study/studysurfacestore.ts");
            const R = await mod("app/view/study/studyrailstore.ts");
            await Promise.all([S.loadStudyState(), SS.loadStudyOverview(), R.loadStudyWords()]);
            return true;`
        );
    // every card due in the future, the notebook's words as they are otherwise
    const pushAllDue = (h) =>
        AC.agentPage(
            h,
            `const m = window.${MOCK_KEY};
            for (const x of m.data.words.words) x.due = Date.now() + 3 * 86400000;
            const S = await mod("app/view/study/studystore.ts");
            const R = await mod("app/view/study/studyrailstore.ts");
            await Promise.all([S.loadStudyState(), R.loadStudyWords()]);
            return true;`
        );
    // the surface as a fresh visit finds it: the Overview, the 12-week range, the Words tab's search and filter cleared and
    // no review round going
    const resetSurface = (h, tab) =>
        AC.agentPage(
            h,
            `const SS = await mod("app/view/study/studysurfacestore.ts");
            globalStore.set(SS.studyRangeAtom, 12);
            globalStore.set(SS.studyWordFilterAtom, "all");
            globalStore.set(SS.studyWordQueryAtom, "");
            SS.openStudyTab(${JSON.stringify(tab)});
            return true;`
        );
    const closeMenu = (h) =>
        AC.agentPage(
            h,
            `const C = await mod("app/store/contextmenu.ts");
            C.closeContextMenu();
            return true;`
        );
    const menuLevels = (h) =>
        h.ev(`[...document.querySelectorAll("[data-study-level]")].map((el) => ({ level: el.getAttribute("data-study-level"), text: ${FLAT}(el) }))`);

    // the parts the two scenarios share: arrange installs the stub (before the surface mounts, so its first read is the stub's)
    // and a fresh visit; teardown puts the page back
    function lifecycle(label, tab) {
        return {
            async arrange(h) {
                const ctx = {};
                try {
                    await installMock(h);
                    await resetSurface(h, tab);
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
                await step("close a menu", () => closeMenu(h));
                await step("reset the surface", () => resetSurface(h, "overview"));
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

    // --- study-surface-overview -----------------------------------------------------------------------------------------

    const overview = {
        name: "study-surface-overview",
        surface: "study",
        ...lifecycle("study-surface-overview", "overview"),

        async assert(h, ctx) {
            const steps = [];
            const { rec, run } = makeRun(steps);
            if (ctx.arrangeError != null) {
                rec("0. the RPC mock", false, ctx.arrangeError);
                return steps;
            }
            const until = (expr, ms = SHORT_MS) => polishWaitFor(h, expr, ms);
            const read = () => h.ev(OVERVIEW_READ);
            const head = () => h.ev(HEAD_READ);
            const drawn = await until(`!!document.querySelector("[data-study-overview]")`, WAIT_MS);
            await polishNap(400);

            // 1. the recap: the level it moved to, why, and the two ways to answer it
            await run("1. recap", async (name) => {
                const top = await head();
                const got = await read();
                await shot(h, "study-surface-overview", "1-recap");
                const keepClicked = await (async () => {
                    await clearMockCalls(h);
                    return click(h, `${SURF}?.querySelector("[data-study-keep]")`);
                })();
                const calls = await mockCalls(h, "studyset");
                await polishNap(300);
                const after = await read();
                const headAfter = await head();
                // Change level: the menu lists the four levels, the current one ticked
                await setData(h, { state: { englishonly: true, level: "Medium", levelsince: LEVEL_SINCE, offdays: 0, nudge: false, todaydone: 0, due: 0, words: 0, notesdir: "" } });
                await polishNap(300);
                const changed = await click(h, `${SURF}?.querySelector("[data-study-change]")`);
                const levels = await menuLevels(h);
                await closeMenu(h);
                rec(
                    `${name}: the header says English only is on for all agents at level Medium since 3 Dec; the recap card reads "Monday recap · week of 1 Dec – 7 Dec", Easy → Medium, the Vietnamese reason, the top mistakes with their counts, the ten words and Review these 10, and offers Keep Easy and Change level; Keep Easy sends StudySet{level: Easy}, after which the card says "You set the level to Easy." and drops Keep; Change level opens the four levels`,
                    drawn &&
                        top?.header === "English only is on for all agents · level Medium since 3 Dec" &&
                        top.tabs.map((t) => t.id).join() === "overview,words" &&
                        top.tabs[0].selected === true &&
                        got?.recap != null &&
                        got.recap.label === "Monday recap · week of 1 Dec – 7 Dec" &&
                        JSON.stringify(got.recap.move) === JSON.stringify(["Easy", "Medium"]) &&
                        got.recap.reason === REASON &&
                        got.recap.keep === "Keep Easy" &&
                        got.recap.change === "Change level" &&
                        got.recap.top.length === 3 &&
                        got.recap.top[0] === 'Past tense in stories · "is down" → "went down" · 4×' &&
                        got.recap.words === RECAP_WORDS.join(", ") &&
                        got.recap.review === "Review these 10" &&
                        keepClicked &&
                        calls.length === 1 &&
                        JSON.stringify(calls[0]) === JSON.stringify({ level: "Easy" }) &&
                        after?.recap?.note === "You set the level to Easy." &&
                        after.recap.keep == null &&
                        after.recap.change === "Change level" &&
                        headAfter?.header.startsWith("English only is on for all agents · level Easy since ") &&
                        changed &&
                        JSON.stringify(levels.map((l) => l.level)) === JSON.stringify(["Easy", "Medium", "Hard", "Native"]),
                    { top, got, keepClicked, calls, after, headAfter, changed, levels }
                );
            });

            // 2. the four tiles and the two charts
            await run("2. tiles and charts", async (name) => {
                await resetSurface(h, "overview");
                await setData(h, { state: { englishonly: true, level: "Medium", levelsince: LEVEL_SINCE, offdays: 0, nudge: false, todaydone: 0, due: 0, words: 0, notesdir: "" } });
                await until(`!!document.querySelector('[data-study-chart="level"] svg')`, WAIT_MS);
                await polishNap(300);
                const got = await read();
                const mistakes = await h.ev(chartRead("mistakes"));
                const level = await h.ev(chartRead("level"));
                const hovered = await hoverAt(h, `document.querySelector('[data-study-chart="mistakes"] svg rect:last-of-type')`, 0.5);
                const tip = await h.ev(chartRead("mistakes"));
                await shot(h, "study-surface-overview", "2-tiles-and-charts");
                const tiles = Object.fromEntries((got?.tiles ?? []).map((t) => [t.key, t]));
                rec(
                    `${name}: four tiles show the week (62% of messages in English, 48% last week; 0.6 mistakes per message, 0.7 last week; 3 / 21 Vietnamese summaries opened; 4 of 7 practice days); the mistakes chart draws one line of 12 weeks (W38…W49 on the x axis, 0 to 2.0 on the y), the level chart one step line (Easy, then Medium from W46: four vertices) over the four levels, each with its latest week ringed and a table for a screen reader; hovering the chart names a week and its value`,
                    got?.tiles?.length === 4 &&
                        tiles.english?.value === "62%" &&
                        tiles.english.sub === "this week · 48% last week" &&
                        tiles.mistakes?.value === "0.6" &&
                        tiles.mistakes.sub === "this week · 0.7 last week" &&
                        tiles.vi?.value === "3 / 21" &&
                        tiles.vi.sub === "replies this week" &&
                        tiles.practice?.value === "4 of 7" &&
                        tiles.practice.sub === "days this week" &&
                        mistakes?.svg === true &&
                        mistakes.title === "Mistakes per message, by week" &&
                        mistakes.vertices === 12 &&
                        mistakes.rings === 1 &&
                        mistakes.tableRows === 12 &&
                        mistakes.texts.includes("W38") &&
                        mistakes.texts.includes("W49") &&
                        mistakes.texts.includes("0") &&
                        mistakes.texts.includes("1.0") &&
                        mistakes.texts.includes("2.0") &&
                        mistakes.size.w > 200 &&
                        level?.svg === true &&
                        level.title === "Level, by week" &&
                        level.vertices === 4 &&
                        level.rings === 1 &&
                        level.tableRows === 12 &&
                        ["Native", "Hard", "Medium", "Easy"].every((l) => level.texts.includes(l)) &&
                        hovered &&
                        /^W\d+ · [\d.]+ per message$/.test(tip?.tip ?? ""),
                    { got: got?.tiles, mistakes, level, hovered, tip: tip?.tip }
                );
            });

            // 3. the range: each button asks for that many weeks and the charts redraw
            await run("3. range", async (name) => {
                await clearMockCalls(h);
                const first = await head();
                const c4 = await click(h, `${SURF}?.querySelector('[data-study-range="4"]')`);
                await until(`document.querySelector('[data-study-chart="mistakes"] polyline')?.getAttribute("points").trim().split(/\\s+/).length === 4`, WAIT_MS);
                const r4 = { head: await head(), col: (await read())?.mistakes.column, chart: await h.ev(chartRead("mistakes")), level: await h.ev(chartRead("level")) };
                const c12 = await click(h, `${SURF}?.querySelector('[data-study-range="12"]')`);
                await until(`document.querySelector('[data-study-chart="mistakes"] polyline')?.getAttribute("points").trim().split(/\\s+/).length === 12`, WAIT_MS);
                const r12 = { head: await head(), col: (await read())?.mistakes.column, chart: await h.ev(chartRead("mistakes")) };
                const cAll = await click(h, `${SURF}?.querySelector('[data-study-range="0"]')`);
                await until(`document.querySelector('[data-study-chart="mistakes"] polyline')?.getAttribute("points").trim().split(/\\s+/).length === 20`, WAIT_MS);
                const rAll = { head: await head(), col: (await read())?.mistakes.column, chart: await h.ev(chartRead("mistakes")) };
                const calls = await mockCalls(h, "studyoverview");
                await shot(h, "study-surface-overview", "3-range-all");
                const pressed = (r) => r.head.ranges.filter((b) => b.pressed).map((b) => b.weeks).join();
                rec(
                    `${name}: 12 weeks is pressed at first; 4 weeks asks StudyOverview{weeks: 4} and draws 4 weeks (a level line of two vertices: Medium all through) under a "4 weeks" column; 12 weeks asks {weeks: 12} and draws 12 under "12 weeks"; All asks {weeks: 0} and draws all 20 under "All time"`,
                    first?.ranges.map((b) => b.text).join() === "4 weeks,12 weeks,All" &&
                        pressed({ head: first }) === "12" &&
                        c4 &&
                        pressed(r4) === "4" &&
                        r4.chart.vertices === 4 &&
                        r4.level.vertices === 2 &&
                        r4.col === "4 weeks" &&
                        c12 &&
                        pressed(r12) === "12" &&
                        r12.chart.vertices === 12 &&
                        r12.col === "12 weeks" &&
                        cAll &&
                        pressed(rAll) === "0" &&
                        rAll.chart.vertices === 20 &&
                        rAll.col === "All time" &&
                        JSON.stringify(calls.map((c) => c.weeks)) === JSON.stringify([4, 12, 0]),
                    { first, r4, r12, rAll, calls }
                );
                await click(h, `${SURF}?.querySelector('[data-study-range="12"]')`);
            });

            // 4. the mistakes table, the ten words and the round they open
            await run("4. mistakes and words", async (name) => {
                await resetSurface(h, "overview");
                await until(`!!document.querySelector("[data-study-overview]")`, WAIT_MS);
                await polishNap(300);
                const got = await read();
                const past = got?.past;
                const clicked = await click(h, `${SURF}?.querySelector("[data-study-review-these]")`);
                const opened = await until(`${SURF}?.getAttribute("data-study-tab") === "words" && !!document.querySelector("[data-study-card]")`, WAIT_MS);
                await polishNap(300);
                const words = await h.ev(WORDS_READ);
                await shot(h, "study-surface-overview", "4-review-these-10");
                rec(
                    `${name}: the table lists the mistakes by how often (this week · 12 weeks): Past tense in stories 4 · 9, is + verb 3 · 7, Missing "the" 2 · 6, "discuss about" 0 · 3; Past recaps says 14 words learned · 6 due for review and lists two weeks (Stayed Easy, Medium → Easy); the ten words read as the board's list, and Review these 10 opens Words on the recap's own cards: 10 left, the first is flaky (not bug triage, the oldest due, which the plain queue would start with)`,
                    got?.mistakes.column === "12 weeks" &&
                        JSON.stringify(got.mistakes.rows.map((r) => [r.kind, r.week, r.total])) ===
                            JSON.stringify([["Past tense in stories", "4", "9"], ["is + verb", "3", "7"], ['Missing "the"', "2", "6"], ['"discuss about"', "0", "3"]]) &&
                        past?.learned === "14 words learned · 6 due for review" &&
                        JSON.stringify(past.rows) === JSON.stringify(["Week of 24 Nov – 30 Nov Stayed Easy", "Week of 17 Nov – 23 Nov Medium → Easy"]) &&
                        got.recap?.words === RECAP_WORDS.join(", ") &&
                        clicked &&
                        opened &&
                        words?.left === "10 left" &&
                        words.card?.word === "flaky",
                    { mistakes: got?.mistakes, past, clicked, opened, left: words?.left, card: words?.card?.word }
                );
            });

            // 5. a first day: nothing to draw, and where the numbers come from
            await run("5. empty", async (name) => {
                await resetSurface(h, "overview");
                await setData(h, {
                    overview: EMPTY_OVERVIEW,
                    state: { englishonly: false, level: "Easy", levelsince: 0, offdays: 0, nudge: false, todaydone: 0, due: 0, words: 0, notesdir: "" },
                });
                await until(`!!document.querySelector("[data-study-overview-empty]")`, WAIT_MS);
                await polishNap(300);
                const got = await read();
                const top = await head();
                await shot(h, "study-surface-overview", "5-empty");
                await clearMockCalls(h);
                const clicked = await click(h, `${SURF}?.querySelector("[data-study-turn-on]")`);
                const calls = await mockCalls(h, "studyset");
                await polishNap(300);
                const on = await read();
                rec(
                    `${name}: with no data the Overview draws no recap, tile or chart: it says "Nothing to show yet", that English only is off with where the numbers come from, and offers Turn on English only (the header reads "English only is off · level Easy"); the button sends StudySet{englishonly: true}, after which the same card no longer offers it`,
                    got?.recap == null &&
                        got.tiles.length === 0 &&
                        got.empty != null &&
                        got.empty.startsWith("Nothing to show yet Turn on English only in any chat.") &&
                        got.turnOn === "Turn on English only" &&
                        top?.header === "English only is off · level Easy" &&
                        clicked &&
                        calls.length === 1 &&
                        JSON.stringify(calls[0]) === JSON.stringify({ englishonly: true }) &&
                        on?.turnOn == null &&
                        on.empty != null &&
                        on.empty.includes("English only is on."),
                    { got, top, clicked, calls, on }
                );
            });

            return steps;
        },
    };

    // --- study-surface-words --------------------------------------------------------------------------------------------

    const wordsScenario = {
        name: "study-surface-words",
        surface: "study",
        ...lifecycle("study-surface-words", "words"),

        async assert(h, ctx) {
            const steps = [];
            const { rec, run } = makeRun(steps);
            if (ctx.arrangeError != null) {
                rec("0. the RPC mock", false, ctx.arrangeError);
                return steps;
            }
            const until = (expr, ms = SHORT_MS) => polishWaitFor(h, expr, ms);
            const read = () => h.ev(WORDS_READ);
            const head = () => h.ev(HEAD_READ);
            await until(`!!document.querySelector("[data-study-words]")`, WAIT_MS);
            await polishNap(400);

            // 1. the list: every word with what the board shows of it, then narrowed
            await run("1. list", async (name) => {
                const top = await head();
                const all = await read();
                await shot(h, "study-surface-words", "1-list");
                const byWord = Object.fromEntries((all?.rows ?? []).map((r) => [r.word, r]));
                const dueClicked = await click(h, `${SURF}?.querySelector('[data-study-filter="due"]')`);
                const due = await read();
                const newClicked = await click(h, `${SURF}?.querySelector('[data-study-filter="new"]')`);
                const fresh = await read();
                const knownClicked = await click(h, `${SURF}?.querySelector('[data-study-filter="known"]')`);
                const known = await read();
                await click(h, `${SURF}?.querySelector('[data-study-filter="all"]')`);
                await typeInto(h, `${SURF}?.querySelector("[data-study-search]")`, "bao truoc");
                const searched = await read();
                await resetSurface(h, "words");
                await polishNap(300);
                const none = await (async () => {
                    await typeInto(h, `${SURF}?.querySelector("[data-study-search]")`, "zebra");
                    return read();
                })();
                await resetSurface(h, "words");
                await polishNap(300);
                rec(
                    `${name}: the header counts 11 words, 6 due today, and the Words tab wears "6 due"; the list holds the 11 words, due ones first, each with its meaning, its sentence with the word in bold, four strength dots (flaky 2 blue, heads-up 3, roll back 4 green, edge case none) and when it comes back (Due now in the accent, in 4 days, tomorrow, Known, New); workaround is tagged "looked up" and roll back "you wrote it"; the Due filter narrows to the 6 due, New to the 3 never reviewed, Known to roll back; the search finds heads-up from "bao truoc" and says "No word matches" for "zebra"`,
                    top?.header === "11 words · 6 due today · next review in each row" &&
                        top.tabs[1].selected === true &&
                        top.tabs[1].text === "Words6 due" &&
                        top.ranges.length === 0 &&
                        all?.rows.length === 11 &&
                        all.filters.map((f) => f.text).join() === "All,Due,New,Learning,Known" &&
                        all.filters[0].pressed === true &&
                        byWord.flaky?.meaning === "không ổn định, lúc được lúc không" &&
                        byWord.flaky.sentence === '"The Windows test is flaky: it fails about once in ten runs."' &&
                        JSON.stringify(byWord.flaky.bold) === JSON.stringify(["flaky"]) &&
                        byWord.flaky.dots === 2 &&
                        byWord.flaky.blue === 2 &&
                        byWord.flaky.next === "Due now" &&
                        byWord.flaky.nextDue === true &&
                        byWord["heads-up"]?.dots === 3 &&
                        byWord["heads-up"].next === "in 4 days" &&
                        byWord["heads-up"].nextDue === false &&
                        byWord.workaround?.next === "tomorrow" &&
                        byWord.workaround.lookedUp === true &&
                        byWord["roll back"]?.dots === 4 &&
                        byWord["roll back"].green === 4 &&
                        byWord["roll back"].next === "Known" &&
                        byWord["roll back"].youWrote === true &&
                        byWord["edge case"]?.dots === 0 &&
                        byWord["edge case"].next === "New" &&
                        dueClicked &&
                        due.rows.length === 6 &&
                        due.rows.every((r) => r.next === "Due now" || r.next === "New") &&
                        due.filters.find((f) => f.pressed)?.key === "due" &&
                        newClicked &&
                        fresh.rows.map((r) => r.word).sort().join() === "edge case,out of scope,regression" &&
                        knownClicked &&
                        known.rows.map((r) => r.word).join() === "roll back" &&
                        searched.search === "bao truoc" &&
                        searched.rows.map((r) => r.word).join() === "heads-up" &&
                        none.rows.length === 0 &&
                        none.none === "No word matches. Clear the search or pick All.",
                    { top, rows: all?.rows.length, flaky: byWord.flaky, headsUp: byWord["heads-up"], workaround: byWord.workaround, rollBack: byWord["roll back"], edge: byWord["edge case"], due: due?.rows.map((r) => r.word), fresh: fresh?.rows.map((r) => r.word), known: known?.rows.map((r) => r.word), searched: searched?.rows.map((r) => r.word), none: none?.none }
                );
            });

            // 2. the card: a gap, the answer on Space, a grade on a digit
            await run("2. card", async (name) => {
                await resetSurface(h, "words");
                await clearMockCalls(h);
                await polishNap(300);
                const first = await read();
                await shot(h, "study-surface-words", "2-card-front");
                // a digit with the answer hidden grades nothing
                await pressDigit(h, 3);
                const early = { calls: await mockCalls(h, "studyreview"), card: (await read())?.card?.word };
                // a digit typed in the search box is the box's, not a grade
                await h.ev(`${SURF}?.querySelector("[data-study-search]")?.focus()`);
                await pressSpace(h);
                const inBox = { calls: await mockCalls(h, "studyreview"), shown: (await read())?.card?.answer, search: (await read())?.search };
                await resetSurface(h, "words");
                await h.ev(`document.activeElement?.blur?.()`);
                await polishNap(300);
                await pressSpace(h);
                const revealed = await read();
                await shot(h, "study-surface-words", "2-card-answer");
                await pressDigit(h, 3);
                await until(`${SURF}?.querySelector("[data-study-card]")?.getAttribute("data-study-card") !== "bug triage"`, WAIT_MS);
                const calls = await mockCalls(h, "studyreview");
                const next = await read();
                const words = await h.ev(`window.${MOCK_KEY}.data.words.words.find((x) => x.word === "bug triage")`);
                // a grade that fails says so and leaves the card where it was
                await h.ev(`(() => { window.${MOCK_KEY}.failReview = true; return true; })()`);
                await pressSpace(h);
                await pressDigit(h, 1);
                await until(`!!${SURF}?.querySelector("[data-study-review-error]")`, WAIT_MS);
                const failed = await read();
                await h.ev(`(() => { window.${MOCK_KEY}.failReview = false; return true; })()`);
                const c = first?.card;
                rec(
                    `${name}: the first card is bug triage (the oldest due; 6 left): the sentence "We do bug triage every Monday." with a gap where the word was, the Vietnamese hint "Gợi ý: phân loại lỗi", and Show answer, no grade buttons; a 3 before the answer, and a Space or a digit typed in the search box, grade nothing; Space shows the answer (the word, its sentence's gap filled) with the four grades and when each would bring it back (Again today, Hard 2 days, Good 5 days, Easy 8 days); 3 sends StudyReview{word: bug triage, grade: good} and the next card, flaky, comes face down with 5 left (bug triage is due in 5 days: Good ×2.5 of 2); a failing grade shows "The grade did not save" and keeps the card`,
                    first?.left === "6 left" &&
                        c?.word === "bug triage" &&
                        c.gap === true &&
                        /^"We do\s+every Monday\."$/.test(c.front ?? "") &&
                        c.hint === "Gợi ý: phân loại lỗi" &&
                        c.show === true &&
                        c.answer === false &&
                        c.grades.length === 0 &&
                        early.calls.length === 0 &&
                        early.card === "bug triage" &&
                        inBox.calls.length === 0 &&
                        inBox.shown === false &&
                        revealed?.card?.answer === true &&
                        revealed.card.answerWord === "bug triage" &&
                        revealed.card.show === false &&
                        JSON.stringify(revealed.card.grades.map((g) => [g.grade, g.interval])) ===
                            JSON.stringify([["again", "today"], ["hard", "2 days"], ["good", "5 days"], ["easy", "8 days"]]) &&
                        JSON.stringify(revealed.card.grades.map((g) => g.text.replace(g.interval, ""))) === JSON.stringify(["Again", "Hard", "Good", "Easy"]) &&
                        calls.length === 1 &&
                        JSON.stringify(calls[0]) === JSON.stringify({ word: "bug triage", grade: "good" }) &&
                        next?.card?.word === "flaky" &&
                        next.card.answer === false &&
                        next.left === "5 left" &&
                        words?.strength === 2 &&
                        words.interval === 5 &&
                        failed?.error != null &&
                        failed.error.startsWith("The grade did not save: the review call failed") &&
                        failed.card?.word === "flaky" &&
                        failed.card.answer === true,
                    { first: { left: first?.left, card: c }, early, inBox, revealed: revealed?.card, calls, next: { card: next?.card?.word, left: next?.left, answer: next?.card?.answer }, words, failed: { error: failed?.error, card: failed?.card?.word, answer: failed?.card?.answer } }
                );
            });

            // 3. nothing left: the done card
            await run("3. done", async (name) => {
                await resetSurface(h, "words");
                await pushAllDue(h);
                await until(`!!${SURF}?.querySelector("[data-study-done]")`, WAIT_MS);
                await polishNap(300);
                await clearMockCalls(h);
                const got = await read();
                await pressSpace(h);
                await pressDigit(h, 3);
                const calls = await mockCalls(h, "studyreview");
                const after = await read();
                await shot(h, "study-surface-words", "3-done");
                rec(
                    `${name}: with every card pushed out of today the card column says "No cards left", 0 left, and when the next one comes ("The next one is …"), the list still holds all 11 words with none due, and neither Space nor a digit does anything`,
                    got?.card == null &&
                        got.done != null &&
                        got.done.startsWith("No cards left The next one is ") &&
                        got.left === "0 left" &&
                        got.rows.length === 11 &&
                        got.rows.every((r) => r.next !== "Due now") &&
                        calls.length === 0 &&
                        after?.card == null &&
                        after.done === got.done,
                    { done: got?.done, left: got?.left, rows: got?.rows.length, calls, after: after?.done }
                );
            });

            return steps;
        },
    };

    return [overview, wordsScenario];
}
