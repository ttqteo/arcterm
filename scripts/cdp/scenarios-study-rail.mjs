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
//   Study tips (docs/superpowers/specs/2026-12-09-study-tips-design.md, decisions 11, 14, 17 and 20), 11-17, each back on
//   the Agent surface's Today first: the tip of the day above the questions, the catalogue's on a day with no repeated
//   slip and the person's own on an even day with one (11); `Words of the day 3/10` with three checked, and all ten (12);
//   a daily word with an English definition drawing it after the word and the Vietnamese small under it, one without
//   keeping its Vietnamese after the word (12b); the tab's dot staying while the practice is done and words are left, and going when both are done, and a state with
//   only `testdue` true (the month's test waiting) lighting it too (13); the English
//   hours row, Change → Mon–Sat 8:30–17:30 sending `study:hours`, an end before the start refused, Off sending `off`
//   (14); a kind id read as its label in the closing line and in the Notebook's repeated mistakes (15); a click on the tip
//   landing on the Study surface's Tips tab at that tip (16); `Learn them` landing on its Words tab with the review card
//   of a word of the day on top, over a reviewed due word outside the list that the plain queue would put first, with the
//   plain queue's count and nothing sent to wavesrv, and then a real click on the Study surface's Overview tab and its
//   Words tab putting that reviewed word on top again (17).
//
// The study RPCs are stubbed in the page, as scenarios-chat-suggest-card.mjs mocks wavesrv: window.__studyRailMock answers
// studystate, studyset, studytoday, studytodaycheck, studywords, studycount, studywordadd and setconfig (the setting
// study:hours alone) from its own data and records the calls it was given (a studyreview too, which it refuses: nothing
// here grades a card); no real agent runs and no model is called. Quick translate's engine is stubbed the way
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

// the tip of the day (steps 11 and 16). 2026-12-09 is day 20796 since the epoch, which is even: a kind repeated twice or
// more last week gives the day's tip, and with none the catalogue's tip 20796 mod 21 = 6, `words-sentence`. WORDS' kinds
// are free text, which no tip belongs to; MISTAKES_OWN adds `article` (3 last week, 4 in all) and `tense` (once).
const CATALOGUE_TIP = "words-sentence";
const OWN_TIP = "mistake-article";
const MISTAKES_OWN = [
    { kind: "article", example: '"fixed bug" → "fixed a bug"', wrong: "fixed bug", right: "fixed a bug", week: 3, total: 4 },
    { kind: "tense", week: 0, total: 2 },
    { kind: "discuss about", example: '"discuss about" → "discuss"', week: 0, total: 3 },
];

// Words of the day (steps 12, 13 and 17): ten words, the first three graded. Step 17's notebook (WORDS_DAILY, its own: steps
// 12 and 13 read WORDS) holds the three graded ones due tomorrow, the other seven New, and REVIEWED_WORD, a word the person
// reviewed before that is not in the day's list and is due before them: the plain queue puts it first and Learn them puts
// the first of the seven first
const DAILY_WORDS = [
    ["rollback", "quay lại bản trước"],
    ["throttle", "giới hạn tốc độ"],
    ["backlog", "hàng việc tồn đọng"],
    ["flaky", "không ổn định, lúc được lúc không"],
    ["strip", "bỏ bớt"],
    ["heads-up", "báo trước một tiếng"],
    ["workaround", "cách lách tạm"],
    ["stale", "cũ, hết hạn"],
    ["idempotent", "chạy nhiều lần vẫn cho cùng kết quả"],
    ["bottleneck", "nút thắt cổ chai"],
];
const DAILY = (done) => DAILY_WORDS.map(([word, vi], i) => ({ word, vi, done: i < done }));
// step 12b: a day's list whose first two words carry the English definition the notebook entry has (the third has none yet)
const BOTTLENECK_DEF = "the one slow part that slows down the whole system";
const THROTTLE_DEF = "to slow something down on purpose so it does not use too much";
const DAILY_WITH_DEF = [
    { word: "bottleneck", def: BOTTLENECK_DEF, vi: "nút thắt cổ chai", done: false },
    { word: "throttle", def: THROTTLE_DEF, vi: "giới hạn tốc độ", done: true },
    { word: "rollback", vi: "quay lại bản trước", done: false },
];
const REVIEWED_WORD = "outage";
const WORDS_DAILY = {
    words: [
        {
            word: REVIEWED_WORD,
            vi: "sự cố ngừng hoạt động",
            pos: "n",
            sentence: "We had an outage last night.",
            source: "reply",
            added: t0 - 20_000,
            due: t0 - 2 * 86_400_000,
            interval: 2,
            strength: 1,
            reps: 2,
            lapses: 0,
        },
        ...DAILY_WORDS.map(([word, vi], i) => ({
            word,
            vi,
            pos: "n",
            sentence: `We talked about ${word} today.`,
            source: "list",
            tags: ["word list"],
            added: t0 - 10_000 + i * 100,
            due: i < 3 ? t0 + 86_400_000 : t0,
            interval: i < 3 ? 1 : 0,
            strength: i < 3 ? 1 : 0,
            reps: i < 3 ? 1 : 0,
            lapses: 0,
        })),
    ],
    mistakes: [],
};
const FIRST_NEW_WORD = DAILY_WORDS[3][0];

// the slow read (step 19), as wavesrv sends it: a day with nothing to read (no blocks), a text waiting (340 words, kept the
// day before DATE, which is a Tuesday: "yesterday"), and the same text once its summary is checked
const READ_NONE = { date: DATE };
const READ_WAITING = {
    date: DATE,
    from: "2026-12-08",
    project: "arcterm",
    words: 340,
    blocks: [
        "The build fails because the lockfile is stale.",
        "Regenerating it fixes the install, and the tests then pass.",
        "The lockfile should be committed with the change that updates it.",
    ],
};
const READ_DONE = {
    ...READ_WAITING,
    answer: "The build fails because the lockfile is out of date.",
    got: "yes",
    main: "The build fails when the lockfile is stale.",
    fixes: [],
    done: true,
};

// the hours (step 14): the default as wavesrv resolves an empty setting, and what the editor is set to
const DEFAULT_HOURS = "mon-fri 09:00-18:00";
const NEW_HOURS = "mon-sat 08:30-17:30";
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

// the tip line of Today as drawn (null while there is none); aboveQuestion is whether it comes before the question in the
// page, null when no question is on show
const TIP_READ = `(() => {
    const flat = ${FLAT};
    const pane = ${PANE};
    const tip = pane?.querySelector("[data-study-tip]");
    if (!tip) return null;
    const q = pane.querySelector("[data-study-question]");
    return {
        id: tip.getAttribute("data-study-tip"),
        title: flat(tip.querySelector("[data-study-tip-title]")),
        text: flat(tip.querySelector("[data-study-tip-text]")),
        aboveQuestion: q ? !!(tip.compareDocumentPosition(q) & Node.DOCUMENT_POSITION_FOLLOWING) : null,
    };
})()`;

// the Words of the day block as drawn (null while there is none)
const DAILY_READ = `(() => {
    const flat = ${FLAT};
    const block = ${PANE}?.querySelector("[data-study-daily]");
    if (!block) return null;
    const learn = block.querySelector("[data-study-learn]");
    return {
        heading: flat(block.querySelector("[data-study-daily-heading]")),
        words: [...block.querySelectorAll("[data-study-daily-word]")].map((li) => ({
            word: li.getAttribute("data-study-daily-word"),
            done: li.getAttribute("data-study-daily-done") === "true",
            check: !!li.querySelector('[aria-label="Done"]'),
            text: flat(li),
            meaning: li.querySelector("[data-study-daily-meaning]") ? flat(li.querySelector("[data-study-daily-meaning]")) : null,
            vi: li.querySelector("[data-study-daily-vi]") ? flat(li.querySelector("[data-study-daily-vi]")) : null,
            // the Vietnamese sits under the definition and is smaller than it
            viSmall: (() => {
                const vi = li.querySelector("[data-study-daily-vi]");
                const main = li.querySelector("[data-study-daily-meaning]");
                if (!vi || !main) return null;
                const v = vi.getBoundingClientRect();
                const m = main.getBoundingClientRect();
                return { below: v.top >= m.bottom - 2, smaller: parseFloat(getComputedStyle(vi).fontSize) < parseFloat(getComputedStyle(li).fontSize) };
            })(),
        })),
        learn: learn ? flat(learn) : null,
    };
})()`;

// the Slow read card of Today as drawn (null while there is none): its kind, the lines it says, its button, and whether it
// sits after the day's questions and before the Words of the day (null when the pane shows no such block)
const READ_CARD = `(() => {
    const flat = ${FLAT};
    const pane = ${PANE};
    const card = pane?.querySelector("[data-study-read-card]");
    if (!card) return null;
    const text = (s) => (card.querySelector(s) ? flat(card.querySelector(s)) : null);
    const follows = (a, b) => (a && b ? !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) : null);
    return {
        kind: card.getAttribute("data-kind"),
        none: card.getAttribute("data-kind") === "none" ? flat(card) : null,
        head: text("[data-study-read-head]"),
        title: text("[data-study-read-title]"),
        line: text("[data-study-read-line]"),
        open: text("[data-study-read-open]"),
        afterQuestions: follows(pane.querySelector("[data-study-steps], [data-study-done]"), card),
        beforeWords: follows(card, pane.querySelector("[data-study-daily]")),
    };
})()`;

// step 16's recorder of the tip the Tips tab is asked to land on (studyTipFocusAtom), taken down
const TIP_RECORDER_CLEANUP = `(() => {
    window.__studyRailFociStop?.();
    delete window.__studyRailFociStop;
    delete window.__studyRailFoci;
    return true;
})()`;

// the English hours row, and the editor when it is open. The row is a flex line whose spans are spaced by a gap, with
// no space text nodes between them, so its textContent runs them together: `row` joins the children, each flattened,
// with one space (the words a person sees)
const HOURS_READ = `(() => {
    const flat = ${FLAT};
    const pane = ${PANE};
    if (!pane) return null;
    const row = pane.querySelector("[data-study-hours]");
    const ed = pane.querySelector("[data-study-hours-editor]");
    const at = (s) => ed?.querySelector(s) ?? null;
    const save = at("[data-study-hours-save]");
    return {
        row: row ? [...row.children].map((c) => flat(c)).join(" ") : null,
        editor: !!ed,
        days: at("[data-study-hours-days]")?.value ?? null,
        from: at("[data-study-hours-from]")?.value ?? null,
        to: at("[data-study-hours-to]")?.value ?? null,
        fromDisabled: at("[data-study-hours-from]")?.disabled ?? null,
        off: at("[data-study-hours-off]")?.getAttribute("aria-checked") ?? null,
        error: at("[data-study-hours-error]") ? flat(at("[data-study-hours-error]")) : null,
        saveDisabled: save ? save.getAttribute("aria-disabled") === "true" : null,
    };
})()`;

// Quick translate's panel, its box and Add to notebook button as drawn (null while the button is not there)
const TRANSLATE_NAV = `document.querySelector("[data-nav-translate]")`;
const TRANSLATE_PANEL = `document.querySelector("[data-translate-panel]")`;
const TRANSLATE_INPUT = `document.querySelector("[data-translate-input]")`;
const TRANSLATE_OUTPUT = `(document.querySelector("[data-translate-output]")?.textContent ?? "")`;
// The panel's own button, never the Study rail's Translate card's: the card shows the same Add to notebook under the
// same state and comes first in the page, but it is outside the panel, so pressing it is an outside press that closes
// the panel (translatepanel.tsx's pointerdown handler) and leaves the step with no box to type into.
const ADD_SCOPE = `[data-translate-panel]`;
const ADD_BUTTON = `document.querySelector("${ADD_SCOPE} [data-translate-add]")`;
const ADD_ADDED = `document.querySelector("${ADD_SCOPE} [data-translate-add][data-added]")`;
const ADD_ERROR = `document.querySelector("${ADD_SCOPE} [data-translate-add-error]")`;
const ADD_READ = `(() => {
    const flat = ${FLAT};
    const b = ${ADD_BUTTON};
    const err = ${ADD_ERROR};
    return b
        ? {
              text: flat(b),
              added: b.hasAttribute("data-added"),
              ariaDisabled: b.getAttribute("aria-disabled"),
              error: err ? flat(err) : null,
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

    // A mouse click at the middle of the element `expr` evaluates to; false when none is drawn. The element is scrolled
    // into view first, so a row under its pane's fold (the Today pane is short once the Translate card sits above it) is
    // pressed where it is drawn, not at the place its box has below the clip. Something still moving into place is
    // clicked where it settles. Where it settles, the element there has to be the one asked for or inside it: when
    // something else covers the point (Jarvis's corner hologram is a button over the window's bottom-right corner) nothing
    // is pressed, what covers it is logged and false comes back, so a press that would land on something else is a failed
    // step, not a silent miss.
    async function click(h, expr) {
        const measure = (scroll) =>
            h.ev(`(() => {
                const el = ${expr};
                if (!el) return null;
                ${scroll ? `el.scrollIntoView({ block: "center", inline: "nearest" });` : ""}
                const r = el.getBoundingClientRect();
                return r.width > 0 && r.height > 0 ? { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) } : null;
            })()`);
        let box = await measure(true);
        for (let i = 0; i < 8 && box != null; i++) {
            await polishNap(120);
            const again = await measure();
            const steady = again != null && again.x === box.x && again.y === box.y;
            box = again;
            if (steady) break;
        }
        if (box == null) return false;
        const cover = await h.ev(`(() => {
            const el = ${expr};
            const top = document.elementFromPoint(${box.x}, ${box.y});
            if (el && top && (top === el || el.contains(top))) return null;
            return {
                gone: !el,
                tag: top ? top.tagName.toLowerCase() : null,
                data: top ? [...top.attributes].map((a) => a.name).filter((n) => n.startsWith("data-")) : [],
            };
        })()`);
        if (cover != null) {
            const at = `(${box.x}, ${box.y}), where ${expr} was to be pressed`;
            const why = cover.gone
                ? `the element is gone from ${at}`
                : cover.tag == null
                  ? `nothing is drawn at ${at}`
                  : `<${cover.tag}${cover.data.map((n) => ` ${n}`).join("")}> covers ${at}`;
            console.error(`study-rail: not pressed: ${why}`);
            return false;
        }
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

    // a select of the Study pane set to `value` through the setter React does not wrap and then the change event it listens
    // for, as setTranslatePair does; true once it reads as asked
    const setSelect = (h, selector, value) =>
        h.ev(`(() => {
            const el = ${PANE}?.querySelector(${JSON.stringify(selector)});
            if (!el) return false;
            Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(el, ${JSON.stringify(String(value))});
            el.dispatchEvent(new Event("change", { bubbles: true }));
            return el.value === ${JSON.stringify(String(value))};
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
            const m = { api, prev, calls: [], failCheck: false, data: { state: ${JSON.stringify(STATE())}, today: ${JSON.stringify(TODAY())}, words: ${JSON.stringify(WORDS)}, read: ${JSON.stringify(READ_NONE)} } };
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
                        // the day's slow read (step 19); the card on Today draws it, nothing here checks one
                        case "studyread":
                            return Promise.resolve(copy(m.data.read));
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
                        // the English hours (step 14): the setting study:hours alone is kept, and the state reads it back as
                        // wavesrv resolves it (an empty setting is the default hours); any other setting is not ours
                        case "setconfig":
                            if (data && Object.prototype.hasOwnProperty.call(data, "study:hours")) {
                                m.calls.push({ command, data });
                                m.data.state.hours = data["study:hours"] === "" ? ${JSON.stringify(DEFAULT_HOURS)} : data["study:hours"];
                                return Promise.resolve(null);
                            }
                            return prev ? prev.mockWshRpcCall(client, command, data, opts) : client.wshRpcCall(command, data, opts);
                        // Quick translate's two calls (step 9): a lookup is counted, a word is added to the notebook
                        case "studycount":
                            m.calls.push({ command, data });
                            return Promise.resolve(null);
                        // a grade (step 17 checks that none is sent): recorded and refused, so a stray one never reaches wavesrv
                        case "studyreview":
                            m.calls.push({ command, data });
                            return Promise.reject(new Error("studyreview is not stubbed in study-rail"));
                        case "studywordadd":
                            m.calls.push({ command, data });
                            return Promise.resolve({
                                word: {
                                    word: data.word,
                                    vi: data.vi,
                                    source: data.source,
                                    added: Date.now(),
                                    due: Date.now(),
                                    interval: 0,
                                    strength: 0,
                                    reps: 0,
                                    lapses: 0,
                                },
                                existed: false,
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
    // replaces parts of the stub's data (state, today, words, read), then has the stores read it again: what a study:changed
    // event does
    const setData = (h, patch) =>
        AC.agentPage(
            h,
            `Object.assign(window.${MOCK_KEY}.data, ${JSON.stringify(patch)});
            const S = await mod("app/view/study/studystore.ts");
            const R = await mod("app/view/study/studyrailstore.ts");
            const Q = await mod("app/view/study/studyreadstore.ts");
            await Promise.all([S.loadStudyState(), R.loadStudyToday(), R.loadStudyWords(), Q.loadStudyRead()]);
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
            // back on the Agent surface's Study tab at Today, wherever an earlier step left the cockpit (step 10 and the steps
            // that click through to the Study surface leave it there)
            const toToday = async () => {
                await AC.focusAgent(h, A);
                if (!(await h.ev(`!!${PANE}`))) await click(h, TAB);
                const sub = `${PANE}?.querySelector('[data-study-sub="today"]')`;
                if ((await h.ev(`${sub}?.getAttribute("aria-selected")`)) !== "true") await click(h, sub);
                return until(`!!${PANE}?.querySelector("[data-study-today]")`, WAIT_MS);
            };
            const tipOracle = (id) =>
                AC.agentPage(h, `const t = (await mod("app/view/study/studytips.ts")).tipById(${JSON.stringify(id)}); return t ? { title: t.title, summary: t.summary } : null;`);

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
                if (!up) {
                    // a failed step, not a throw out of retype on a box that is not there
                    await h.ev(TRANSLATE_CLEANUP);
                    rec(name, false, "the nav button's click did not bring up the Translate panel");
                    return;
                }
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
                const added = await until(`!!${ADD_ADDED}`, WAIT_MS);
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

            // The study tips (docs/superpowers/specs/2026-12-09-study-tips-design.md). Each step starts by going back to the
            // Agent surface's Today, which step 10 left.

            // 11. the tip of the day (decision 11): one line above the questions
            await run("11. tip of the day", async (name) => {
                await setData(h, { state: STATE(), today: TODAY(), words: WORDS });
                const on = await toToday();
                const up = await until(`!!${PANE}?.querySelector("[data-study-tip]")`, WAIT_MS);
                const catalogue = await h.ev(TIP_READ);
                const catalogueText = await tipOracle(CATALOGUE_TIP);
                await shot(h, "11-tip");
                // a slip repeated last week, on an even day: the tip for that kind
                await setData(h, { words: { words: WORDS.words, mistakes: MISTAKES_OWN } });
                const own = await until(`${PANE}?.querySelector("[data-study-tip]")?.getAttribute("data-study-tip") === ${JSON.stringify(OWN_TIP)}`, WAIT_MS);
                await polishNap(300);
                const ownRead = await h.ev(TIP_READ);
                const ownText = await tipOracle(OWN_TIP);
                await shot(h, "11-tip-own");
                rec(
                    `${name}: on 2026-12-09 (an even day) with no slip repeated last week Today opens with the catalogue's tip ${CATALOGUE_TIP}: "Tip of the day · <its title>" over its one-sentence summary, before the question; once \`article\` is repeated 3 times last week the line is the tip ${OWN_TIP}`,
                    on &&
                        up &&
                        catalogue?.id === CATALOGUE_TIP &&
                        catalogueText != null &&
                        catalogue.title === `Tip of the day · ${catalogueText.title}` &&
                        catalogue.text === catalogueText.summary &&
                        catalogue.aboveQuestion === true &&
                        own &&
                        ownText != null &&
                        ownRead?.id === OWN_TIP &&
                        ownRead.title === `Tip of the day · ${ownText.title}` &&
                        ownRead.text === ownText.summary,
                    { on, up, catalogue, catalogueText, own, ownRead, ownText }
                );
            });

            // 12. Words of the day (decision 20): the ten words, the graded ones checked
            await run("12. words of the day", async (name) => {
                await setData(h, { state: STATE({ todaydone: 3, daily: DAILY(3) }), today: TODAY(), words: WORDS });
                const on = await toToday();
                const up = await until(`!!${PANE}?.querySelector("[data-study-daily]")`, WAIT_MS);
                const part = await h.ev(DAILY_READ);
                await shot(h, "12-words-of-the-day");
                await setData(h, { state: STATE({ todaydone: 3, daily: DAILY(10) }) });
                await until(`${PANE}?.querySelector("[data-study-daily-heading]")?.textContent === "Words of the day 10/10"`, WAIT_MS);
                const all = await h.ev(DAILY_READ);
                // a day whose list does not exist yet shows no block
                await setData(h, { state: STATE({ todaydone: 3 }) });
                const none = await until(`!${PANE}?.querySelector("[data-study-daily]")`, WAIT_MS);
                rec(
                    `${name}: with three of the ten words graded Today shows "Words of the day 3/10", the ten words each with its Vietnamese ("rollback · quay lại bản trước"), a check on the first three only, and "Learn them"; with all ten graded "Words of the day 10/10", every word checked and no Learn them; with no list for the day the block is not drawn`,
                    on &&
                        up &&
                        part?.heading === "Words of the day 3/10" &&
                        part.words.length === 10 &&
                        part.words.every((w, i) => w.done === i < 3 && w.check === i < 3) &&
                        part.words[0].text === "rollback · quay lại bản trước" &&
                        part.words[3].text === "flaky · không ổn định, lúc được lúc không" &&
                        part.learn === "Learn them" &&
                        all?.heading === "Words of the day 10/10" &&
                        all.words.length === 10 &&
                        all.words.every((w) => w.done && w.check) &&
                        all.learn == null &&
                        none,
                    { on, up, part, all, none }
                );
            });

            // 12b. English first (spec 2026-12-10-study-five-features-design.md, decision 1): a daily word whose notebook entry has
            // a definition draws it after the word and the Vietnamese small under it; one with none yet keeps its Vietnamese
            await run("12b. words of the day with a definition", async (name) => {
                await setData(h, { state: STATE({ todaydone: 3, daily: DAILY_WITH_DEF }), today: TODAY(), words: WORDS });
                const on = await toToday();
                const up = await until(`${PANE}?.querySelectorAll("[data-study-daily-word]").length === 3`, WAIT_MS);
                await polishNap(300);
                const part = await h.ev(DAILY_READ);
                await shot(h, "12b-words-with-definition");
                const [bottleneck, throttle, rollback] = part?.words ?? [];
                rec(
                    `${name}: a daily word whose entry has a definition shows it right after the word ("bottleneck · the one slow part that slows down the whole system"), done or not, with the Vietnamese ("nút thắt cổ chai") small on a line under it, below the definition and in a smaller type than the row; a word with no definition yet keeps "rollback · quay lại bản trước" on one line with nothing under it`,
                    on &&
                        up &&
                        part?.words.length === 3 &&
                        bottleneck?.word === "bottleneck" &&
                        bottleneck.meaning === `· ${BOTTLENECK_DEF}` &&
                        bottleneck.vi === "nút thắt cổ chai" &&
                        bottleneck.viSmall?.below === true &&
                        bottleneck.viSmall.smaller === true &&
                        throttle?.meaning === `· ${THROTTLE_DEF}` &&
                        throttle.vi === "giới hạn tốc độ" &&
                        throttle.done === true &&
                        rollback?.word === "rollback" &&
                        rollback.text === "rollback · quay lại bản trước" &&
                        rollback.meaning === "· quay lại bản trước" &&
                        rollback.vi === null &&
                        rollback.viSmall === null,
                    { on, up, words: part?.words }
                );
            });

            // 13. the dot (decision 20): practice or words left keep it
            await run("13. the dot", async (name) => {
                await toToday();
                const read = async (patch) => {
                    await setData(h, { state: STATE(patch) });
                    await polishNap(300);
                    return { tab: await tabDot(), sub: (await today())?.subDot ?? null };
                };
                const noList = await read({ todaydone: 3 });
                const wordsLeft = await read({ todaydone: 3, daily: DAILY(3) });
                await shot(h, "13-dot-words-left");
                const bothDone = await read({ todaydone: 3, daily: DAILY(10) });
                const practiceLeft = await read({ todaydone: 1, daily: DAILY(10) });
                // the monthly test alone (testdue, with the practice and the ten words done) lights it, and it goes once taken
                const testDue = await read({ todaydone: 3, daily: DAILY(10), testdue: true });
                await shot(h, "13-dot-test-due");
                const testTaken = await read({ todaydone: 3, daily: DAILY(10) });
                rec(
                    `${name}: the Study tab and the Today sub-tab wear their dot while a word of the day is left though all three answers are checked, and lose it when the practice and the ten words are both done; one answer left keeps it with every word done; a day with no list and the practice done has none; the month's test waiting (testdue) alone, with the practice and the ten words done, lights both again, and they go out once the test is taken`,
                    noList.tab === false &&
                        noList.sub === false &&
                        wordsLeft.tab === true &&
                        wordsLeft.sub === true &&
                        bothDone.tab === false &&
                        bothDone.sub === false &&
                        practiceLeft.tab === true &&
                        practiceLeft.sub === true &&
                        testDue.tab === true &&
                        testDue.sub === true &&
                        testTaken.tab === false &&
                        testTaken.sub === false,
                    { noList, wordsLeft, bothDone, practiceLeft, testDue, testTaken }
                );
            });

            // 14. English hours (decision 14), beside the notes folder: the row, the editor, the write
            await run("14. english hours", async (name) => {
                await setData(h, { state: STATE({ todaydone: 3, hours: DEFAULT_HOURS }), today: TODAY(), words: WORDS });
                await toToday();
                await until(`!!${PANE}?.querySelector("[data-study-hours]")`, WAIT_MS);
                const before = await h.ev(HOURS_READ);
                await clearMockCalls(h);
                const change = `${PANE}?.querySelector("[data-study-hours-change]")`;
                const save = `${PANE}?.querySelector("[data-study-hours-save]")`;
                const offSwitch = `${PANE}?.querySelector("[data-study-hours-off]")`;
                const opened = await click(h, change);
                const editorUp = await until(`!!${PANE}?.querySelector("[data-study-hours-editor]")`, WAIT_MS);
                const editor = await h.ev(HOURS_READ);
                await shot(h, "14-hours-editor");
                // Mon–Sat, 8:30 to 17:30
                const daysSet = await setSelect(h, "[data-study-hours-days]", "mon-sat");
                const fromSet = await setSelect(h, "[data-study-hours-from]", 510);
                const toSet = await setSelect(h, "[data-study-hours-to]", 1050);
                await polishNap(200);
                const filled = await h.ev(HOURS_READ);
                const saved = await click(h, save);
                const closed = await until(`!${PANE}?.querySelector("[data-study-hours-editor]")`, WAIT_MS);
                await until(`${PANE}?.querySelector("[data-study-hours-value]")?.textContent === "Mon–Sat 8:30–17:30"`, WAIT_MS);
                const after = await h.ev(HOURS_READ);
                const calls = await mockCalls(h, "setconfig");
                await shot(h, "14-hours-saved");
                // an end that is not after the start is refused: it says so, Save does nothing and nothing is written
                await clearMockCalls(h);
                await click(h, change);
                await until(`!!${PANE}?.querySelector("[data-study-hours-editor]")`, WAIT_MS);
                await setSelect(h, "[data-study-hours-to]", 510);
                await polishNap(200);
                const bad = await h.ev(HOURS_READ);
                await shot(h, "14-hours-refused");
                await click(h, save);
                await polishNap(300);
                const stillOpen = await h.ev(HOURS_READ);
                const badCalls = await mockCalls(h, "setconfig");
                // Off: the times stop mattering, Save sends `off`
                const toggled = await click(h, offSwitch);
                const offRead = await h.ev(HOURS_READ);
                await click(h, save);
                await until(`!${PANE}?.querySelector("[data-study-hours-editor]")`, WAIT_MS);
                await until(`${PANE}?.querySelector("[data-study-hours-value]")?.textContent === "Off"`, WAIT_MS);
                const offAfter = await h.ev(HOURS_READ);
                const offCalls = await mockCalls(h, "setconfig");
                rec(
                    `${name}: the row reads "English hours: Mon–Fri 9:00–18:00 · Change"; Change opens the editor on Mon–Fri, 9:00 to 18:00 with Off not set; choosing Mon–Sat, 8:30 and 17:30 and Save sends exactly SetConfig{"study:hours": "${NEW_HOURS}"}, the editor closes and the row reads "English hours: Mon–Sat 8:30–17:30 · Change"; an end equal to the start shows "The hours have to end after they start.", leaves Save disabled and sends nothing; Off disables the times, and Save sends {"study:hours": "off"} and the row reads "English hours: Off · Change"`,
                    before?.row === "English hours: Mon–Fri 9:00–18:00 · Change" &&
                        before.editor === false &&
                        opened &&
                        editorUp &&
                        editor.days === "mon-fri" &&
                        editor.from === "540" &&
                        editor.to === "1080" &&
                        editor.off === "false" &&
                        editor.error == null &&
                        editor.saveDisabled === false &&
                        daysSet &&
                        fromSet &&
                        toSet &&
                        filled.days === "mon-sat" &&
                        filled.from === "510" &&
                        filled.to === "1050" &&
                        saved &&
                        closed &&
                        calls.length === 1 &&
                        JSON.stringify(calls[0].data) === JSON.stringify({ "study:hours": NEW_HOURS }) &&
                        after.editor === false &&
                        after.row === "English hours: Mon–Sat 8:30–17:30 · Change" &&
                        bad.error === "The hours have to end after they start." &&
                        bad.saveDisabled === true &&
                        stillOpen.editor === true &&
                        badCalls.length === 0 &&
                        toggled &&
                        offRead.off === "true" &&
                        offRead.fromDisabled === true &&
                        offRead.error == null &&
                        offRead.saveDisabled === false &&
                        offCalls.length === 1 &&
                        JSON.stringify(offCalls[0].data) === JSON.stringify({ "study:hours": "off" }) &&
                        offAfter.editor === false &&
                        offAfter.row === "English hours: Off · Change",
                    { before, opened, editorUp, editor, daysSet, fromSet, toSet, filled, saved, closed, calls, after, bad, stillOpen, badCalls, toggled, offRead, offAfter, offCalls }
                );
            });

            // 15. a kind id reads as its label (decision 3): the closing line Today builds, and the Notebook's repeated mistakes
            await run("15. kind labels", async (name) => {
                const slip = { wrong: "fixed bug", right: "fixed a bug", why: "thiếu mạo từ", kind: "article" };
                const items = TODAY().items.map((it) => ({ ...it, fixes: [slip], readaloud: "", done: true, answer: "an answer" }));
                // no summary from wavesrv: the line is built from the fixes in hand
                await setData(h, { state: STATE({ todaydone: 3 }), today: TODAY({ items }), words: { words: WORDS.words, mistakes: MISTAKES_OWN } });
                await toToday();
                const up = await until(`!!${PANE}?.querySelector("[data-study-done]")`, WAIT_MS);
                const got = await today();
                await shot(h, "15-done-label");
                const opened = await click(h, `${PANE}?.querySelector('[data-study-sub="notebook"]')`);
                const book = await until(`!!${PANE}?.querySelector("[data-study-mistakes]")`, WAIT_MS);
                await polishNap(300);
                const nb = await notebook();
                await shot(h, "15-notebook-label");
                rec(
                    `${name}: with the three answers checked, each with a fix of kind \`article\` and no summary from wavesrv, the closing line reads "Done for today. Most common slip: Articles (a/the)."; the Notebook sub-tab's repeated mistakes read Articles (a/the) 4×, "discuss about" as written 3× (free text stays as it came) and Tense 2×`,
                    up &&
                        got.done != null &&
                        got.done.startsWith("Done for today. Most common slip: Articles (a/the).") &&
                        opened &&
                        book &&
                        nb.sub === "notebook" &&
                        JSON.stringify(nb.mistakes.map((m) => m.kind)) === JSON.stringify(["article", "discuss about", "tense"]) &&
                        nb.mistakes[0].text.startsWith("Articles (a/the)") &&
                        nb.mistakes[0].text.endsWith("4×") &&
                        nb.mistakes[1].text.startsWith("discuss about") &&
                        nb.mistakes[1].text.endsWith("3×") &&
                        nb.mistakes[2].text.startsWith("Tense") &&
                        nb.mistakes[2].text.endsWith("2×"),
                    { up, got, opened, book, nb }
                );
            });

            // 16. a click on the tip opens it on the Study surface's Tips tab (decision 11). The tip the Tips tab is asked
            // to land on is read as it is written: the Tips tab clears it once it has scrolled there, so a recorder on the
            // atom sees it where a read afterwards would not
            await run("16. the tip opens tips", async (name) => {
                await setData(h, { state: STATE({ todaydone: 3 }), today: TODAY(), words: WORDS });
                await toToday();
                await until(`!!${PANE}?.querySelector("[data-study-tip]")`, WAIT_MS);
                const tip = await h.ev(TIP_READ);
                await AC.agentPage(
                    h,
                    `const S = await mod("app/view/study/studysurfacestore.ts");
                    window.__studyRailFoci = [];
                    window.__studyRailFociStop = globalStore.sub(S.studyTipFocusAtom, () => window.__studyRailFoci.push(globalStore.get(S.studyTipFocusAtom)));
                    return true;`
                );
                const clicked = await click(h, `${PANE}?.querySelector("[data-study-tip]")`);
                const landed = await AC.agentPage(
                    h,
                    `const S = await mod("app/view/study/studysurfacestore.ts");
                    const model = agentsModel();
                    const ok = await until(() => globalStore.get(model.surfaceAtom) === "study", 5000);
                    await until(() => !!document.querySelector("[data-study-surface]"), 5000);
                    return {
                        ok,
                        surface: globalStore.get(model.surfaceAtom),
                        tab: globalStore.get(S.studyTabAtom),
                        dom: document.querySelector("[data-study-surface]")?.getAttribute("data-study-tab") ?? null,
                        foci: window.__studyRailFoci,
                    };`
                );
                await shot(h, "16-tip-opened");
                await h.ev(TIP_RECORDER_CLEANUP);
                rec(
                    `${name}: clicking the tip line (${CATALOGUE_TIP}) opens the Study surface on its Tips tab, with that tip as the one to scroll to and ring`,
                    tip?.id === CATALOGUE_TIP &&
                        clicked &&
                        landed.ok === true &&
                        landed.surface === "study" &&
                        landed.tab === "tips" &&
                        landed.dom === "tips" &&
                        landed.foci.includes(CATALOGUE_TIP),
                    { tip, clicked, landed }
                );
            });

            // 17. Learn them opens the Words review on the day's words first (decisions 20 and 5 to 9 of the way-in spec): the
            // Study surface's Words tab, the first of the day's words not yet graded on top, over a reviewed word outside the
            // list that is due before them and that the plain queue puts first. The count is the plain queue's, nothing is
            // sent to wavesrv, and a real click on the Overview tab and then the Words tab puts that reviewed word on top
            await run("17. learn them", async (name) => {
                await setData(h, { state: STATE({ todaydone: 3, daily: DAILY(3), due: 8 }), today: TODAY(), words: WORDS_DAILY });
                await toToday();
                await until(`!!${PANE}?.querySelector("[data-study-learn]")`, WAIT_MS);
                await clearMockCalls(h);
                const clicked = await click(h, `${PANE}?.querySelector("[data-study-learn]")`);
                // what the Words tab shows, and what the plain queue (the Words tab's order from any other way in) would give
                // for the same notebook, asked of the same pure function the tab uses
                const READ_WORDS = `const S = await mod("app/view/study/studysurfacestore.ts");
                    const R = await mod("app/view/study/studyrailstore.ts");
                    const Q = await mod("app/view/study/studywords.ts");
                    const surf = document.querySelector("[data-study-surface]");
                    const plain = Q.reviewQueue(globalStore.get(R.studyWordsAtom)?.words ?? [], Date.now());
                    return {
                        tab: globalStore.get(S.studyTabAtom),
                        dom: surf?.getAttribute("data-study-tab") ?? null,
                        dailyFirst: globalStore.get(S.studyDailyFirstAtom),
                        word: surf?.querySelector("[data-study-card]")?.getAttribute("data-study-card") ?? null,
                        left: (surf?.querySelector("[data-study-left]")?.textContent ?? "").replace(/\\s+/g, " ").trim() || null,
                        plainFirst: plain[0]?.word ?? null,
                        plainLeft: plain.length + " left",
                    };`;
                const waited = await AC.agentPage(
                    h,
                    `const model = agentsModel();
                    const ok = await until(() => globalStore.get(model.surfaceAtom) === "study", 5000);
                    const card = await until(() => !!document.querySelector("[data-study-card]"), 5000);
                    return { ok, card };`
                );
                const landed = { ...waited, ...(await AC.agentPage(h, READ_WORDS)) };
                await polishNap(300);
                await shot(h, "17-learn-them");
                const reviews = await mockCalls(h, "studyreview");
                const sets = await mockCalls(h, "studyset");
                // a real click on the surface's Overview tab, then its Words tab: any other way in, so the plain order
                const overviewClicked = await click(h, `document.querySelector('[data-study-surface] [data-study-tab-btn="overview"]')`);
                await until(`document.querySelector("[data-study-surface]")?.getAttribute("data-study-tab") === "overview"`, WAIT_MS);
                const wordsClicked = await click(h, `document.querySelector('[data-study-surface] [data-study-tab-btn="words"]')`);
                await until(`document.querySelector("[data-study-surface] [data-study-card]")?.getAttribute("data-study-card") === ${JSON.stringify(REVIEWED_WORD)}`, WAIT_MS);
                await polishNap(300);
                const plained = await AC.agentPage(h, READ_WORDS);
                await shot(h, "17-plain-order");
                const reviewsAfter = await mockCalls(h, "studyreview");
                const setsAfter = await mockCalls(h, "studyset");
                rec(
                    `${name}: Learn them opens the Study surface on its Words tab with the day's words first: the card on top is "${FIRST_NEW_WORD}" (the first of the day's words not yet graded) and not "${REVIEWED_WORD}", the reviewed due word outside the list that the plain queue puts first, and "N left" is the plain queue's count; opening the review sends no studyreview and no studyset; a real click on the Overview tab and then the Words tab opens the plain order, with "${REVIEWED_WORD}" on top and the same count`,
                    clicked &&
                        landed.ok === true &&
                        landed.card === true &&
                        landed.tab === "words" &&
                        landed.dom === "words" &&
                        landed.dailyFirst === true &&
                        landed.plainFirst === REVIEWED_WORD &&
                        landed.word === FIRST_NEW_WORD &&
                        DAILY(3).some((w) => w.word === landed.word && !w.done) &&
                        landed.left != null &&
                        landed.left === landed.plainLeft &&
                        reviews.length === 0 &&
                        sets.length === 0 &&
                        overviewClicked &&
                        wordsClicked &&
                        plained.tab === "words" &&
                        plained.dom === "words" &&
                        plained.dailyFirst === false &&
                        plained.word === REVIEWED_WORD &&
                        plained.left === landed.plainLeft &&
                        reviewsAfter.length === 0 &&
                        setsAfter.length === 0,
                    { clicked, landed, reviews, sets, overviewClicked, wordsClicked, plained, reviewsAfter, setsAfter }
                );
            });

            // 18. more tabs than the 300px rail holds (an agent with a pair, a brainstorm, an initiative and Study shows up
            // to 11, ~370px): the strip scrolls under a fade and never runs under the collapse control (2026-12-11: the
            // Study cap sat under the >). Wide gaps stand in for more tabs (the fixture shows four).
            await run("18. tabs overflow", async (name) => {
                await toToday();
                const read = `(() => {
                    const strip = document.querySelector('[role="tablist"][aria-label="Agent panel"]');
                    const collapse = document.querySelector('[aria-label="Collapse panel"]');
                    if (!strip || !collapse) return null;
                    const study = strip.querySelector('[data-rail-tab="study"]');
                    return {
                        stripRight: Math.round(strip.getBoundingClientRect().right),
                        collapseLeft: Math.round(collapse.getBoundingClientRect().left),
                        overflow: strip.scrollWidth > strip.clientWidth + 1,
                        scrollLeft: Math.round(strip.scrollLeft),
                        mask: strip.style.maskImage || "",
                        studyRight: Math.round(study?.getBoundingClientRect().right ?? 0),
                    };
                })()`;
                const before = await h.ev(read);
                await h.ev(`document.querySelector('[role="tablist"][aria-label="Agent panel"]').style.gap = "120px"`);
                await polishNap(300);
                const wide = await h.ev(read);
                // a wheel notch over the strip moves it sideways
                const at = await h.ev(`(() => { const r = document.querySelector('[role="tablist"][aria-label="Agent panel"]').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`);
                await h.cdp("Input.dispatchMouseEvent", { type: "mouseWheel", x: at.x, y: at.y, deltaX: 0, deltaY: 120 });
                await polishNap(300);
                const wheeled = await h.ev(read);
                await shot(h, "18-tabs-overflow");
                await h.ev(`document.querySelector('[role="tablist"][aria-label="Agent panel"]').style.removeProperty("gap")`);
                rec(
                    `${name}: with more tabs than fit, the strip ends before the collapse control, fades its right edge, and a wheel notch scrolls it (the left edge fades then)`,
                    before != null &&
                        before.stripRight <= before.collapseLeft &&
                        wide.overflow === true &&
                        wide.stripRight <= wide.collapseLeft &&
                        wide.mask.includes("transparent)") &&
                        wheeled.scrollLeft > 0 &&
                        wheeled.mask.startsWith("linear-gradient(to right, transparent"),
                    { before, wide, wheeled }
                );
            });

            // 19. the Slow read card (spec 2026-12-13-study-listen-slow-read-design.md, decision 2), between the day's questions
            // and the Words of the day: with nothing to read one muted line; with a text waiting its head, its title and Read it;
            // once the summary is checked the result's first line and See it. Both buttons land on the Study surface's Read tab.
            // A read alone (state.readdue, with the practice and the ten words done) lights the dot
            await run("19. slow read card", async (name) => {
                const set = async (patch) => {
                    await setData(h, patch);
                    await polishNap(300);
                };
                const kindIs = (kind) => until(`${PANE}?.querySelector("[data-study-read-card]")?.getAttribute("data-kind") === ${JSON.stringify(kind)}`, WAIT_MS);
                // where a press landed: the Study surface, and the tab it is on
                const landed = () =>
                    AC.agentPage(
                        h,
                        `const S = await mod("app/view/study/studysurfacestore.ts");
                        const model = agentsModel();
                        const ok = await until(() => globalStore.get(model.surfaceAtom) === "study", 5000);
                        await until(() => !!document.querySelector("[data-study-surface]"), 5000);
                        return {
                            ok,
                            tab: globalStore.get(S.studyTabAtom),
                            dom: document.querySelector("[data-study-surface]")?.getAttribute("data-study-tab") ?? null,
                        };`
                    );
                // the day's list of ten words is there, so the card has its neighbours on both sides
                await set({ state: STATE({ todaydone: 0, daily: DAILY(3) }), today: TODAY(), words: WORDS, read: READ_NONE });
                await toToday();
                const noneUp = await kindIs("none");
                const none = await h.ev(READ_CARD);
                await shot(h, "19-slow-read-none");

                await set({ read: READ_WAITING });
                const readyUp = await kindIs("ready");
                const ready = await h.ev(READ_CARD);
                await shot(h, "19-slow-read-ready");
                const readIt = await click(h, `${PANE}?.querySelector("[data-study-read-open]")`);
                const readLanded = await landed();
                await shot(h, "19-slow-read-opened");

                await set({ read: READ_DONE });
                await toToday();
                const doneUp = await kindIs("done");
                const done = await h.ev(READ_CARD);
                await shot(h, "19-slow-read-done");
                const seeIt = await click(h, `${PANE}?.querySelector("[data-study-read-open]")`);
                const seeLanded = await landed();

                // a read alone: the practice and the ten words done, no test due, the read waiting
                await toToday();
                const dotAt = async (patch) => {
                    await set({ state: STATE({ todaydone: 3, daily: DAILY(10), ...patch }) });
                    return { tab: await tabDot(), sub: (await today())?.subDot ?? null };
                };
                const dotQuiet = await dotAt({});
                const dotRead = await dotAt({ readdue: true });
                await shot(h, "19-slow-read-dot");
                const dotChecked = await dotAt({ readdue: false });
                rec(
                    `${name}: with nothing to read the card is one muted line, "Slow read: a long English reply from your agents becomes your next read.", after the day's questions and before the Words of the day; a text waiting reads "Slow read · about 4 min" over "A reply in arcterm, from yesterday" with Read it, which opens the Study surface on its Read tab; once checked the card reads "✓ Slow read done · You got the main point." with See it, which opens the same tab; a state with only readdue true (practice and ten words done, no test due) lights the Study tab and the Today sub-tab, and they go out when readdue is off`,
                    noneUp &&
                        none?.kind === "none" &&
                        none.none === "Slow read: a long English reply from your agents becomes your next read." &&
                        none.open == null &&
                        none.afterQuestions === true &&
                        none.beforeWords === true &&
                        readyUp &&
                        ready?.kind === "ready" &&
                        ready.head === "Slow read · about 4 min" &&
                        ready.title === "A reply in arcterm, from yesterday" &&
                        ready.open === "Read it" &&
                        ready.afterQuestions === true &&
                        ready.beforeWords === true &&
                        readIt &&
                        readLanded.ok === true &&
                        readLanded.tab === "read" &&
                        readLanded.dom === "read" &&
                        doneUp &&
                        done?.kind === "done" &&
                        done.line === "✓ Slow read done · You got the main point." &&
                        done.open === "See it" &&
                        done.head == null &&
                        done.afterQuestions === true &&
                        done.beforeWords === true &&
                        seeIt &&
                        seeLanded.ok === true &&
                        seeLanded.tab === "read" &&
                        seeLanded.dom === "read" &&
                        dotQuiet.tab === false &&
                        dotQuiet.sub === false &&
                        dotRead.tab === true &&
                        dotRead.sub === true &&
                        dotChecked.tab === false &&
                        dotChecked.sub === false,
                    { noneUp, none, readyUp, ready, readIt, readLanded, doneUp, done, seeIt, seeLanded, dotQuiet, dotRead, dotChecked }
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
            await step("take down the tip recorder", () => h.ev(TIP_RECORDER_CLEANUP));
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
