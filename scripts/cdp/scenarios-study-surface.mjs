// English study mode (docs/superpowers/specs/2026-12-09-english-study-mode-design.md): the Study surface, its Overview,
// Words and Tips tabs (and the Test tab the tab strip ends with, which scenarios-study-test.mjs shows). The scenarios study-surface-overview and study-surface-words show the boards Dashboard.dc.html and
// Words.dc.html; study-surface-tips shows the Tips tab of docs/superpowers/specs/2026-12-09-study-tips-design.md:
//
//   study-surface-overview: the Overview with a Monday recap. 1 recap: Easy → Medium with its reason, the top mistakes and
//   the ten words, Keep Easy and Change level; Keep Easy reaches StudySet{level: Easy} and the card says the level is the
//   person's own; Change level opens the four levels. 2 tiles and charts: the four tiles with the week's numbers (the last,
//   Slow reads, `2 of 7 days this week`) and the two
//   single-series charts drawn from the stubbed weeks, the latest week ringed, a hover naming the week. 3 range: 4 weeks, 12
//   weeks and All each ask StudyOverview for that many weeks (12, 4 and 0) and redraw. 4 mistakes and words: the table's rows
//   with the week's and the range's counts, the ten words, and Review these 10 opening Words with exactly those cards. 5 empty:
//   a first day with no data says where the numbers come from, and Turn on English only reaches StudySet.
//
//   study-surface-words: the notebook and its review card. 1 list: every word with its meaning (the English definition and
//   "≈ close word" first with the Vietnamese small under it, or the Vietnamese alone for a word with no definition yet), its
//   sentence with the word in bold, four strength dots and when it comes back; the Due filter narrows it, and the search
//   finds a word typed without its marks. 2 card: the first due card with a gap and its hint, which is the English
//   definition (the Vietnamese is kept back behind the answer: a tap or V shows it, V before the answer does nothing, and the
//   next card starts hidden again), a digit before the answer and a digit in the search box
//   grading nothing, Space showing the answer, the four grades with their intervals, key 3 reaching StudyReview{grade: good};
//   the graded card then stays with the "Use it in a sentence about your work" box, not focused, and Space goes on to the next
//   card, which comes face down. 3 use it: after Easy, W focuses the box without typing, a failing check shows why and keeps the
//   sentence, Enter sends it again and the correction shows (Better, a fix with its tip line, a fix with a `tip` chip that
//   unfolds, one with no tip, `You used it right`), Space goes on; after Good, Esc leaves the box and stays on Words, and Enter
//   goes on once the correction shows. 4 card tip: a card whose answer shows has its Words tip line, and More lands on the Tips
//   tab at that tip. 5 done: no card left, which says when the next one comes, and no key grades. 6 waiting: a New word today's
//   list did not pick is in the list with "waits for a day's list", is not in the queue and not counted as due. 7 keys after a
//   tab click: with a card due face down, a real click on the Overview tab and then on the Words tab leaves the focus on the
//   Words tab, which sits in a strip that owns its keys; Space shows the answer, a second Space leaves it showing (it does
//   not press the tab, which would turn the card face down again) and 3 sends StudyReview{grade: good}.
//
//   study-surface-tips: the study tips and the person's mistake table. 1 tab: ← / → on the tab strip reach Tips as the third
//   tab, the header reads "Five habits that make English stick" and the five sections draw every tip of the catalogue. 2
//   table: the mistake table lists the kinds by how often (the person's own wrong and right for a kind with a slip logged, the
//   catalogue's sample marked `example` for one without; `other` and free text left out) and redraws when the log changes. 3
//   deep link: the address study:tips#mistake-article lands on Tips with that row in view and ringed, the ring fades once and
//   the request is spent; a second tip opened while Tips is up rings that one, and a later visit to Tips rings nothing.
//
// The study RPCs are stubbed in the page, as scenarios-chat-suggest-card.mjs mocks wavesrv: window.__studySurfaceMock answers
// studystate, studyset, studyoverview, studywords, studyreview and studyuseit from its own data (a review is scheduled by the
// rule of pkg/study/srs.go; a use-it sentence is answered with a fixed correction) and records the calls it was given; no real
// agent runs and no model is called. Every other call goes on to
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
    "Bạn tra từ ít hẳn và lỗi mỗi tin giảm, nên agent sẽ viết câu dài hơn và dùng thêm cụm từ văn phòng.";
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
    replies: 21,
    practicedays: 4,
    readdays: 2,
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
// flaky and bug triage carry an English definition and a close word (wavesrv's fill, or the lists' `def`/`syn`): their rows
// and cards say it first and keep the Vietnamese small, or back until a tap. The other words have none yet, as an old
// notebook's words do before the backfill: they show their Vietnamese as they always did.
const NOTEBOOK = [
    w("flaky", "không ổn định, lúc được lúc không", "The Windows test is flaky: it fails about once in ten runs.", {
        def: "a test that sometimes passes and sometimes fails for no clear reason",
        syn: "unreliable",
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
    w("bug triage", "phân loại lỗi", "We do bug triage every Monday.", {
        def: "sorting new bugs by how serious they are and who should fix them",
        syn: "bug sorting",
        dueIn: -5 * DAY,
        interval: 2,
        strength: 1,
        reps: 2,
    }),
];
// the mistake log as wavesrv answers StudyWords: kind ids with the newest real example (wrong, right) of each, which the Tips
// table shows in place of the catalogue's sample. `third-s` has a count and no example yet; `other` and a free-text kind have
// no row in that table.
const MISTAKES = [
    { kind: "tense", week: 2, total: 5, wrong: "Yesterday the build fail", right: "Yesterday the build failed" },
    { kind: "article", week: 3, total: 9, wrong: "Can you check log from the build", right: "Can you check the log from the build" },
    { kind: "plural", week: 0, total: 2, wrong: "three test is red", right: "three tests are red" },
    { kind: "third-s", week: 1, total: 1 },
    { kind: "other", week: 1, total: 4, wrong: "He is very good in it", right: "He is very good at it" },
    { kind: "is + verb", week: 0, total: 3 },
];
// the sentence typed into the use-it box, and what StudyUseIt answers it with: a Better, three fixes (a kind with a tip drawn
// in full, one drawn as a `tip` chip, and `other`, which has no tip) and `used`, so the sentence counts as using the word
const USE_IT_SENTENCE = "I raise an issue about the flaky test in Windows.";
const USE_IT_ANSWER = {
    verdict: "fix",
    better: "I raised an issue about the flaky test on Windows.",
    fixes: [
        { wrong: "in Windows", right: "on Windows", why: "on + the system", kind: "preposition", tip: "full" },
        { wrong: "I raise an issue", right: "I raised an issue", kind: "tense", tip: "chip" },
        { wrong: "very flaky", right: "really flaky", kind: "other", tip: "full" },
    ],
    used: true,
};
// what the Overview's mistake list and the recap's top list show once the log holds ids: an id reads as its label, a kind that
// is not an id as the text it is
const LABELLED_TOP = [
    { kind: "article", example: '"check log" → "check the log"', week: 3, total: 8 },
    { kind: "Past tense in stories", example: '"is down" → "went down"', week: 2, total: 5 },
];
const LABELLED_MISTAKES = [
    { kind: "article", example: '"check log" → "check the log"', week: 3, total: 8 },
    { kind: "third-s", week: 1, total: 4 },
    { kind: "other", week: 0, total: 3 },
    { kind: "Past tense in stories", week: 2, total: 2 },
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
            rows: [...s.querySelectorAll("[data-study-mistake-row]")].map((r) => ({ kind: r.getAttribute("data-study-mistake-row"), label: flat(r.querySelector("[data-study-mistake-label]")), week: flat(r.querySelector("[data-study-mistake-week]")), total: flat(r.querySelector("[data-study-mistake-total]")) })),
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
    const useit = q("[data-study-useit]");
    const input = q("[data-study-useit-input]");
    const cardTipEl = q('[data-study-tip-in="card"]');
    const boxTipEl = q('[data-study-useit] [data-study-tip-in="box"]');
    return {
        caption: text("[data-study-card-caption]"),
        keys: q("[data-study-card-keys]") ? [...q("[data-study-card-keys]").children].map(flat).join(" ") : null,
        cardTip: cardTipEl ? { id: cardTipEl.getAttribute("data-study-tip-line"), text: flat(cardTipEl), more: !!cardTipEl.querySelector("[data-study-tip-more]") } : null,
        useit: useit
            ? {
                  state: useit.getAttribute("data-study-useit-state"),
                  label: flat(useit.querySelector("label")),
                  input: input ? { value: input.value, focused: document.activeElement === input, readOnly: input.readOnly } : null,
                  hint: boxTipEl ? { id: boxTipEl.getAttribute("data-study-tip-line"), text: flat(boxTipEl) } : null,
                  send: q("[data-study-useit-send]") ? { disabled: q("[data-study-useit-send]").disabled } : null,
                  busy: !!q("[data-study-useit-busy]"),
                  error: text("[data-study-useit-error]"),
                  better: q("[data-study-useit-better]") ? flat(q("[data-study-useit-better]").children[1]) : null,
                  fixes: [...s.querySelectorAll("[data-study-useit-fix]")].map((f) => ({
                      wrong: flat(f.querySelector("span.text-error")),
                      right: flat(f.querySelector("span.text-success")),
                      kind: f.querySelector("[data-study-useit-fix-kind]") ? flat(f.querySelector("[data-study-useit-fix-kind]")).replace(/^·\\s*/, "") : null,
                      chip: !!f.querySelector("[data-study-useit-tip-chip]"),
                      tip: f.querySelector('[data-study-tip-in="fix"]') ? f.querySelector('[data-study-tip-in="fix"]').getAttribute("data-study-tip-line") : null,
                  })),
                  used: text("[data-study-useit-used]"),
                  next: { present: !!q("[data-study-useit-next]"), focused: document.activeElement === q("[data-study-useit-next]") },
              }
            : null,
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
            syn: r.querySelector("[data-study-row-syn]") ? flat(r.querySelector("[data-study-row-syn]")) : null,
            viSmall: r.querySelector("[data-study-row-vi]") ? flat(r.querySelector("[data-study-row-vi]")) : null,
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
                  syn: text("[data-study-answer-syn]"),
                  vi: text("[data-study-vi]"),
                  viShow: text("[data-study-vi-show]"),
                  grades: [...s.querySelectorAll("[data-study-grade]")].map((g) => ({ grade: g.getAttribute("data-study-grade"), text: flat(g), interval: flat(g.querySelector("[data-study-grade-interval]")), disabled: g.disabled })),
              }
            : null,
        done: done ? flatBlocks(done) : null,
        error: text("[data-study-review-error]"),
    };
})()`;

// the Tips tab as drawn. A tip is "in view" when it sits inside the scroll box of the tab panel; "ringed" is the accent ring
// the tab puts on a tip opened from elsewhere (the attribute and the class that draws it)
const TIPS_READ = `(() => {
    const flat = ${FLAT};
    const s = ${SURF};
    if (!s) return null;
    const q = (sel) => s.querySelector(sel);
    const panel = q('[role="tabpanel"]');
    const box = panel?.getBoundingClientRect();
    const inView = (el) => {
        const r = el.getBoundingClientRect();
        return !!box && r.height > 0 && r.top >= box.top - 1 && r.bottom <= box.bottom + 1;
    };
    const ringed = (el) => el.getAttribute("data-study-tip-lit") === "true" && el.className.includes("ring-accent");
    const own = (el, sel) => (el.querySelector(sel) ? flat(el.querySelector(sel)) : null);
    return {
        drawn: !!q("[data-study-tips]"),
        panel: panel?.getAttribute("aria-label") ?? null,
        scroll: panel ? { top: Math.round(panel.scrollTop), scrollable: panel.scrollHeight > panel.clientHeight + 1 } : null,
        sections: [...s.querySelectorAll("[data-study-tips-section]")].map((sec) => ({
            id: sec.getAttribute("data-study-tips-section"),
            heading: flat(sec.querySelector("h2")),
            title: flat(sec.querySelector("h2 + span")),
            tips: [...sec.querySelectorAll("[data-study-tip]")].map((t) => t.getAttribute("data-study-tip")),
        })),
        cards: [...s.querySelectorAll("article[data-study-tip]")].map((a) => ({
            id: a.getAttribute("data-study-tip"),
            title: own(a, "h3"),
            body: own(a, "p"),
            example: own(a, "[data-study-tip-example]"),
            ringed: ringed(a),
            inView: inView(a),
        })),
        columns: [...s.querySelectorAll('[role="columnheader"]')].map(flat),
        note: q("[data-study-mistake-table]")?.previousElementSibling ? flat(q("[data-study-mistake-table]").previousElementSibling) : null,
        mistakes: [...s.querySelectorAll("[data-study-mistake-kind]")].map((r) => ({
            kind: r.getAttribute("data-study-mistake-kind"),
            tip: r.getAttribute("data-study-tip"),
            label: own(r, "[data-study-mistake-label]"),
            example: !!r.querySelector("[data-study-example]"),
            exampleText: own(r, "[data-study-example]"),
            wrong: own(r, "[data-study-wrong]"),
            right: own(r, "[data-study-right]"),
            total: own(r, "[data-study-total]"),
            body: own(r, "[data-study-tip-body]"),
            ringed: ringed(r),
            inView: inView(r),
        })),
        ringedTips: [...s.querySelectorAll("[data-study-tip-lit]")].map((el) => el.getAttribute("data-study-tip")),
    };
})()`;

// true once the tip with this id is ringed and inside the tab panel's scroll box
const tipShown = (id) => `(() => {
    const s = ${SURF};
    const panel = s?.querySelector('[role="tabpanel"]');
    const el = [...(s?.querySelectorAll("[data-study-tip]") ?? [])].find((e) => e.getAttribute("data-study-tip") === ${JSON.stringify(id)});
    if (!panel || !el) return false;
    const b = panel.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    return el.getAttribute("data-study-tip-lit") === "true" && r.height > 0 && r.top >= b.top - 1 && r.bottom <= b.bottom + 1;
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
    const pressW = (h) => key(h, "w", "KeyW", 87, "w");
    const pressV = (h) => key(h, "v", "KeyV", 86, "v");
    const pressEnter = (h) => key(h, "Enter", "Enter", 13, "\r");
    const pressEscape = (h) => key(h, "Escape", "Escape", 27);
    // typed where the focus already is: the use-it box takes the cursor from W, not from this
    async function insertText(h, text) {
        await h.cdp("Input.insertText", { text });
        await polishNap(250);
    }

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
                api, prev, calls: [], failReview: false, failUseIt: false, useIt: ${JSON.stringify(USE_IT_ANSWER)},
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
                // a waiting word (New, not in today's list) is not due, whatever its time (pkg/study: Waiting)
                return { ...s, words: ws.length, due: ws.filter((x) => !x.waiting && x.due <= Date.now()).length };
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
                        case "studyuseit": {
                            m.calls.push({ command, data });
                            if (m.failUseIt) return Promise.reject(new Error("the use-it call failed"));
                            return Promise.resolve(copy(m.useIt));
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
    // one card due now, the notebook's others where they are; the stores read again. False when the notebook has no such word
    const makeDue = (h, word) =>
        AC.agentPage(
            h,
            `const x = window.${MOCK_KEY}.data.words.words.find((e) => e.word === ${JSON.stringify(word)});
            if (!x) return false;
            x.due = Date.now() - 3600000;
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
            const U = await mod("app/view/study/studyuseit.ts");
            U.closeUseIt();
            globalStore.set(SS.studyRangeAtom, 12);
            globalStore.set(SS.studyWordFilterAtom, "all");
            globalStore.set(SS.studyWordQueryAtom, "");
            SS.openStudyTab(${JSON.stringify(tab)});
            return true;`
        );
    // a tip of the catalogue (its id and the one sentence a line draws), from the page's own module
    const tipInfo = (h, id) =>
        AC.agentPage(
            h,
            `const T = await mod("app/view/study/studytips.ts");
            const t = T.tipById(${JSON.stringify(id)});
            return t ? { id: t.id, summary: t.summary } : null;`
        );
    // the Words tip the review card shows for a word (studywords.ts cardTip)
    const cardTipOf = (h, word) =>
        AC.agentPage(
            h,
            `const W = await mod("app/view/study/studywords.ts");
            const t = W.cardTip(${JSON.stringify(word)});
            return { id: t.id, summary: t.summary };`
        );
    // a word the notebook holds that today's list did not pick, as wavesrv sends one (New, waiting); the stores read again
    const addWaitingWord = (h, entry) =>
        AC.agentPage(
            h,
            `const t = Date.now() - 2000;
            window.${MOCK_KEY}.data.words.words.push({ ...${JSON.stringify(entry)}, added: t, due: t, waiting: true });
            const S = await mod("app/view/study/studystore.ts");
            const R = await mod("app/view/study/studyrailstore.ts");
            await Promise.all([S.loadStudyState(), R.loadStudyWords()]);
            return true;`
        );
    const setMockFlag = (h, name, value) => h.ev(`(() => { window.${MOCK_KEY}.${name} = ${JSON.stringify(value)}; return true; })()`);
    const closeMenu = (h) =>
        AC.agentPage(
            h,
            `const C = await mod("app/store/contextmenu.ts");
            C.closeContextMenu();
            return true;`
        );
    const menuLevels = (h) =>
        h.ev(`[...document.querySelectorAll("[data-study-level]")].map((el) => ({ level: el.getAttribute("data-study-level"), text: ${FLAT}(el) }))`);

    // replaces the mistake log the stub answers StudyWords with, then has the notebook read again (a study:changed event)
    const setMistakes = (h, mistakes) =>
        AC.agentPage(
            h,
            `window.${MOCK_KEY}.data.words.mistakes = ${JSON.stringify(mistakes)};
            const R = await mod("app/view/study/studyrailstore.ts");
            await R.loadStudyWords();
            return true;`
        );
    // opens an address through the one router, as a link anywhere in the app does
    const openAddress = (h, address) =>
        AC.agentPage(
            h,
            `const R = await mod("app/view/jarvis/openref.ts");
            return await R.openAddress(agentsModel(), ${JSON.stringify(address)});`
        );
    // the tip the Tips tab is still asked to show off (studyTipFocusAtom), null once it has taken the request
    const tipFocus = (h) =>
        AC.agentPage(
            h,
            `const SS = await mod("app/view/study/studysurfacestore.ts");
            return globalStore.get(SS.studyTipFocusAtom);`
        );
    // the catalogue the Tips tab draws from: the page's own module, so no tip's text is written twice
    const readCatalogue = (h) =>
        AC.agentPage(
            h,
            `const T = await mod("app/view/study/studytips.ts");
            return {
                sections: T.TIP_SECTIONS,
                tips: T.TIPS.map((t) => ({ id: t.id, section: t.section, title: t.title, body: t.body, example: t.example ?? null })),
                kinds: T.MISTAKE_KINDS,
            };`
        );
    const pressArrow = (h, name) => key(h, name, name, name === "ArrowRight" ? 39 : 37);

    // the parts the scenarios share: arrange installs the stub (before the surface mounts, so its first read is the stub's)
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
                    `${name}: the header says English only is on for all agents at level Medium since 3 Dec, over a tab strip of five tabs (Overview selected, Words, Read, Tips, Test); the recap card reads "Monday recap · week of 1 Dec – 7 Dec", Easy → Medium, the Vietnamese reason, the top mistakes with their counts, the ten words and Review these 10, and offers Keep Easy and Change level; Keep Easy sends StudySet{level: Easy}, after which the card says "You set the level to Easy." and drops Keep; Change level opens the four levels`,
                    drawn &&
                        top?.header === "English only is on for all agents · level Medium since 3 Dec" &&
                        top.tabs.map((t) => t.id).join() === "overview,words,read,tips,test" &&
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
                    `${name}: four tiles show the week (62% of messages in English, 48% last week; 0.6 mistakes per message, 0.7 last week; 4 of 7 practice days; 2 of 7 days with a slow read, under "Slow reads"); the mistakes chart draws one line of 12 weeks (W38…W49 on the x axis, 0 to 2.0 on the y), the level chart one step line (Easy, then Medium from W46: four vertices) over the four levels, each with its latest week ringed and a table for a screen reader; hovering the chart names a week and its value`,
                    got?.tiles?.length === 4 &&
                        tiles.english?.value === "62%" &&
                        tiles.english.sub === "this week · 48% last week" &&
                        tiles.mistakes?.value === "0.6" &&
                        tiles.mistakes.sub === "this week · 0.7 last week" &&
                        tiles.practice?.value === "4 of 7" &&
                        tiles.practice.sub === "days this week" &&
                        tiles.reads?.label === "Slow reads" &&
                        tiles.reads.value === "2 of 7" &&
                        tiles.reads.sub === "days this week" &&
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

            // 6. the log holds kind ids: the mistake list and the recap's top list name them, and leave any other text as it is
            await run("6. kind labels", async (name) => {
                await resetSurface(h, "overview");
                await setData(h, { overview: { ...OVERVIEW, recap: { ...RECAP, top: LABELLED_TOP }, mistakes: LABELLED_MISTAKES } });
                await until(`!!document.querySelector('[data-study-mistake-row="article"]')`, WAIT_MS);
                await polishNap(300);
                const got = await read();
                await shot(h, "study-surface-overview", "6-kind-labels");
                const rows = got?.mistakes.rows ?? [];
                rec(
                    `${name}: the mistake list names the kind ids by their labels (article → "Articles (a/the)", third-s → "Third-person -s", other → "Other") and keeps the text of a kind that is not an id ("Past tense in stories"), most repeated first (8, 4, 3, 2), each row still keyed by what the log holds; the recap's top mistakes read the same way ('Articles (a/the) · "check log" → "check the log" · 3×', then the free text as written)`,
                    JSON.stringify(rows.map((r) => [r.kind, r.label, r.total])) ===
                        JSON.stringify([["article", "Articles (a/the)", "8"], ["third-s", "Third-person -s", "4"], ["other", "Other", "3"], ["Past tense in stories", "Past tense in stories", "2"]]) &&
                        got?.recap?.top.length === 2 &&
                        got.recap.top[0] === 'Articles (a/the) · "check log" → "check the log" · 3×' &&
                        got.recap.top[1] === 'Past tense in stories · "is down" → "went down" · 2×',
                    { rows, top: got?.recap?.top }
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
                    `${name}: the header counts 11 words, 6 due today, and the Words tab wears "6 due"; the list holds the 11 words, due ones first, each with its meaning (flaky and bug triage: the English definition and "≈ close word" first, the Vietnamese small under it; heads-up, with no definition yet, its Vietnamese as before), its sentence with the word in bold, four strength dots (flaky 2 blue, heads-up 3, roll back 4 green, edge case none) and when it comes back (Due now in the accent, in 4 days, tomorrow, Known, New); workaround is tagged "looked up" and roll back "you wrote it"; the Due filter narrows to the 6 due, New to the 3 never reviewed, Known to roll back; the search finds heads-up from "bao truoc" and says "No word matches" for "zebra"`,
                    top?.header === "11 words · 6 due today · next review in each row" &&
                        top.tabs[1].selected === true &&
                        top.tabs[1].text === "Words6 due" &&
                        top.ranges.length === 0 &&
                        all?.rows.length === 11 &&
                        all.filters.map((f) => f.text).join() === "All,Due,New,Learning,Known" &&
                        all.filters[0].pressed === true &&
                        byWord.flaky?.meaning === "a test that sometimes passes and sometimes fails for no clear reason ≈ unreliable" &&
                        byWord.flaky.syn === "≈ unreliable" &&
                        byWord.flaky.viSmall === "không ổn định, lúc được lúc không" &&
                        byWord["bug triage"]?.meaning === "sorting new bugs by how serious they are and who should fix them ≈ bug sorting" &&
                        byWord["bug triage"].viSmall === "phân loại lỗi" &&
                        byWord["heads-up"]?.meaning === "báo trước" &&
                        byWord["heads-up"].syn === null &&
                        byWord["heads-up"].viSmall === null &&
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
                // V before the answer shows nothing: the Vietnamese sits behind the answer
                await pressV(h);
                const vEarly = await read();
                await pressSpace(h);
                const revealed = await read();
                await shot(h, "study-surface-words", "2-card-answer");
                // the answer keeps the Vietnamese back; V shows it
                await pressV(h);
                const vShown = await read();
                await shot(h, "study-surface-words", "2-card-vi");
                await pressDigit(h, 3);
                // a Good keeps the graded card on top with the use-it box, not focused
                await until(`!!${SURF}?.querySelector("[data-study-useit]")`, WAIT_MS);
                await polishNap(300);
                const graded = await read();
                await shot(h, "study-surface-words", "2-card-graded");
                // Space outside the box goes on to the next card
                await pressSpace(h);
                await until(`${SURF}?.querySelector("[data-study-card]")?.getAttribute("data-study-card") !== "bug triage"`, WAIT_MS);
                const calls = await mockCalls(h, "studyreview");
                const next = await read();
                const words = await h.ev(`window.${MOCK_KEY}.data.words.words.find((x) => x.word === "bug triage")`);
                // a grade that fails says so and leaves the card where it was
                await h.ev(`(() => { window.${MOCK_KEY}.failReview = true; return true; })()`);
                await pressSpace(h);
                // the card after one whose Vietnamese was opened starts hidden again
                const nextShown = await read();
                // a tap on the button shows it as V does
                const tapped = await click(h, `${SURF}?.querySelector("[data-study-vi-show]")`);
                const nextTapped = await read();
                await pressDigit(h, 1);
                await until(`!!${SURF}?.querySelector("[data-study-review-error]")`, WAIT_MS);
                const failed = await read();
                await h.ev(`(() => { window.${MOCK_KEY}.failReview = false; return true; })()`);
                const c = first?.card;
                rec(
                    `${name}: the first card is bug triage (the oldest due; 6 left): the sentence "We do bug triage every Monday." with a gap where the word was, the English hint "Hint: sorting new bugs by how serious they are and who should fix them" (the definition, not the Vietnamese), and Show answer, no grade buttons; a 3 before the answer, a V before the answer, and a Space or a digit typed in the search box, grade or show nothing; Space shows the answer (the word, "≈ bug sorting", its sentence's gap filled) with the Vietnamese kept back behind "Show the Vietnamese" and the keys line naming V, and the four grades and when each would bring it back (Again today, Hard 2 days, Good 5 days, Easy 8 days); V shows "phân loại lỗi" in place of the button; 3 sends StudyReview{word: bug triage, grade: good} and the graded card stays, its Vietnamese still showing: "Saved. This word comes back in 5 days.", the sentence with the word in the gap, no grade buttons, and the box "Use it in a sentence about your work", empty, not focused, with Check disabled and 5 left; Space goes on and the next card, flaky, comes face down with 5 left (bug triage is due in 5 days: Good ×2.5 of 2) and its own definition for the hint; its answer, shown by Space, keeps its Vietnamese back again (a new card starts hidden) until a click on "Show the Vietnamese" shows "không ổn định, lúc được lúc không"; a failing grade shows "The grade did not save" and keeps the card`,
                    first?.left === "6 left" &&
                        c?.word === "bug triage" &&
                        c.gap === true &&
                        /^"We do\s+every Monday\."$/.test(c.front ?? "") &&
                        c.hint === "Hint: sorting new bugs by how serious they are and who should fix them" &&
                        c.vi === null &&
                        vEarly?.card?.word === "bug triage" &&
                        vEarly.card.answer === false &&
                        vEarly.card.vi === null &&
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
                        revealed.card.syn === "≈ bug sorting" &&
                        revealed.card.vi === null &&
                        revealed.card.viShow === "Show the Vietnamese" &&
                        revealed.keys === "1 2 3 4 to grade Space to show V for the Vietnamese" &&
                        vShown?.card?.vi === "phân loại lỗi" &&
                        vShown.card.viShow === null &&
                        vShown.keys === "1 2 3 4 to grade Space to show" &&
                        vShown.card.grades.length === 4 &&
                        JSON.stringify(revealed.card.grades.map((g) => [g.grade, g.interval])) ===
                            JSON.stringify([["again", "today"], ["hard", "2 days"], ["good", "5 days"], ["easy", "8 days"]]) &&
                        JSON.stringify(revealed.card.grades.map((g) => g.text.replace(g.interval, ""))) === JSON.stringify(["Again", "Hard", "Good", "Easy"]) &&
                        calls.length === 1 &&
                        JSON.stringify(calls[0]) === JSON.stringify({ word: "bug triage", grade: "good" }) &&
                        graded?.card?.word === "bug triage" &&
                        graded.caption === "Saved. This word comes back in 5 days." &&
                        /^"We do\s+bug triage\s+every Monday\."$/.test(graded.card.front ?? "") &&
                        graded.card.show === false &&
                        graded.card.grades.length === 0 &&
                        graded.card.vi === "phân loại lỗi" &&
                        graded.useit?.state === "open" &&
                        graded.useit.label === "Use it in a sentence about your work" &&
                        graded.useit.input?.value === "" &&
                        graded.useit.input.focused === false &&
                        graded.useit.input.readOnly === false &&
                        graded.useit.send?.disabled === true &&
                        graded.left === "5 left" &&
                        next?.useit == null &&
                        next?.card?.word === "flaky" &&
                        next.card.answer === false &&
                        next.card.hint === "Hint: a test that sometimes passes and sometimes fails for no clear reason" &&
                        next.left === "5 left" &&
                        nextShown?.card?.word === "flaky" &&
                        nextShown.card.answer === true &&
                        nextShown.card.syn === "≈ unreliable" &&
                        nextShown.card.vi === null &&
                        nextShown.card.viShow === "Show the Vietnamese" &&
                        tapped === true &&
                        nextTapped?.card?.vi === "không ổn định, lúc được lúc không" &&
                        nextTapped.card.viShow === null &&
                        words?.strength === 2 &&
                        words.interval === 5 &&
                        failed?.error != null &&
                        failed.error.startsWith("The grade did not save: the review call failed") &&
                        failed.card?.word === "flaky" &&
                        failed.card.answer === true,
                    { first: { left: first?.left, card: c }, early, inBox, vEarly: vEarly?.card, revealed: revealed?.card, vShown: { card: vShown?.card, keys: vShown?.keys }, nextShown: nextShown?.card, calls, graded: { card: graded?.card?.word, caption: graded?.caption, front: graded?.card?.front, grades: graded?.card?.grades?.length, useit: graded?.useit, left: graded?.left }, next: { card: next?.card?.word, left: next?.left, answer: next?.card?.answer }, words, failed: { error: failed?.error, card: failed?.card?.word, answer: failed?.card?.answer } }
                );
            });

            // 3. use it in a sentence: W, Enter, Esc and Space. The queue now holds flaky, strip, edge case, regression, out of scope
            await run("3. use it", async (name) => {
                await resetSurface(h, "words");
                await clearMockCalls(h);
                await setMockFlag(h, "failUseIt", false);
                await polishNap(300);
                // Step 2 ends on flaky with its answer showing (a grade that failed keeps it), and the reset above turns that
                // card face down. The answer block leaves through an exit spring that runs about 600 ms and stays in the DOM
                // until it ends, so read the top card once it is the face-down flaky: no answer block left.
                await until(
                    `${SURF}?.querySelector("[data-study-card]")?.getAttribute("data-study-card") === "flaky" && !${SURF}?.querySelector("[data-study-answer]")`,
                    WAIT_MS
                );
                const own = await tipInfo(h, "words-own-sentence");
                const top = await read();
                // Easy: the graded card stays with the box, not focused
                await pressSpace(h);
                await pressDigit(h, 4);
                await until(`!!${SURF}?.querySelector("[data-study-useit]")`, WAIT_MS);
                await polishNap(300);
                const easy = await read();
                // W puts the cursor in the box and types nothing into it
                await pressW(h);
                const focused = await read();
                // the check fails: the reason shows and the sentence stays, the cursor too
                await setMockFlag(h, "failUseIt", true);
                await insertText(h, USE_IT_SENTENCE);
                await pressEnter(h);
                await until(`!!${SURF}?.querySelector("[data-study-useit-error]")`, WAIT_MS);
                const errored = await read();
                // sent again, it is corrected
                await setMockFlag(h, "failUseIt", false);
                await pressEnter(h);
                // the failure's line folds away as the correction opens, and stays in the DOM until its exit ends: wait for the
                // correction with no error line left, which is what the read below expects
                await until(
                    `!!${SURF}?.querySelector("[data-study-useit-result]") && !${SURF}?.querySelector("[data-study-useit-error]")`,
                    WAIT_MS
                );
                await polishNap(400);
                const answered = await read();
                await shot(h, "study-surface-words", "3-use-it-answer");
                // the card with its definition, close word and Vietnamese button is tall: bring the chip to the middle of the
                // column first, so the click does not land under the Jarvis orb that floats at the window's bottom right
                await h.ev(`${SURF}?.querySelector("[data-study-useit-tip-chip]")?.scrollIntoView({ block: "center" })`);
                await polishNap(300);
                const chipClicked = await click(h, `${SURF}?.querySelector("[data-study-useit-tip-chip]")`);
                const chipOpen = await read();
                // Space, with no button focused, goes on to the next card
                await h.ev(`document.activeElement?.blur?.()`);
                await pressSpace(h);
                await until(`${SURF}?.querySelector("[data-study-card]")?.getAttribute("data-study-card") !== "flaky"`, WAIT_MS);
                const next = await read();
                const round1 = { use: await mockCalls(h, "studyuseit"), review: await mockCalls(h, "studyreview") };

                // Good: Esc leaves the box and stays on Words; then a sentence, and Enter goes on once the correction shows
                await pressSpace(h);
                await pressDigit(h, 3);
                await until(`!!${SURF}?.querySelector("[data-study-useit]")`, WAIT_MS);
                await polishNap(300);
                await pressW(h);
                const second = await read();
                await pressEscape(h);
                const left = await read();
                const tabAfterEsc = await h.ev(`${SURF}?.getAttribute("data-study-tab") ?? null`);
                await pressW(h);
                await insertText(h, "Please strip the symbols from the log.");
                await pressEnter(h);
                await until(`!!${SURF}?.querySelector("[data-study-useit-result]")`, WAIT_MS);
                await polishNap(300);
                const answered2 = await read();
                await pressEnter(h);
                await until(`${SURF}?.querySelector("[data-study-card]")?.getAttribute("data-study-card") !== "strip"`, WAIT_MS);
                const after = await read();
                const use = await mockCalls(h, "studyuseit");
                const review = await mockCalls(h, "studyreview");
                const fixes = answered?.useit?.fixes ?? [];
                rec(
                    `${name}: after Easy on flaky the card stays ("Saved. This word comes back in 4 days.", 4 left) with the box "Use it in a sentence about your work", empty and not focused, its hint the words-own-sentence tip with More, and the keys line naming W, Enter, Esc and Space; W puts the cursor in the box and types no "w"; a failing StudyUseIt shows "The sentence was not checked: the use-it call failed. It is kept: press Enter to try again." with the sentence still there and the cursor in the box; Enter sends it again (the same StudyUseIt{word: flaky, sentence} twice) and the correction opens: Better, three fixes (in Windows → on Windows, Prepositions, its tip line in full; I raise an issue → I raised an issue, Tense, only a tip chip, which unfolds the Tense tip when clicked; very flaky → really flaky, Other, no tip), "You used it right", the box read-only and the cursor on Next card; Space with nothing focused goes on, and the next card, strip, comes face down; after Good on strip, W then Esc leaves the box (not focused, still on the Words tab, nothing sent), W again, a typed sentence and Enter send StudyUseIt{word: strip}, and Enter goes on to edge case with 3 left`,
                    top?.card?.word === "flaky" &&
                        top.card.answer === false &&
                        own != null &&
                        easy?.card?.word === "flaky" &&
                        easy.caption === "Saved. This word comes back in 4 days." &&
                        easy.left === "4 left" &&
                        easy.useit?.state === "open" &&
                        easy.useit.input?.value === "" &&
                        easy.useit.input.focused === false &&
                        easy.useit.hint?.id === "words-own-sentence" &&
                        easy.useit.hint.text === `${own.summary} More` &&
                        easy.keys === "W to write Enter to send Esc to leave the box Space for the next card" &&
                        focused?.useit?.input?.focused === true &&
                        focused.useit.input.value === "" &&
                        errored?.useit?.state === "open" &&
                        errored.useit.error === "The sentence was not checked: the use-it call failed. It is kept: press Enter to try again." &&
                        errored.useit.input?.value === USE_IT_SENTENCE &&
                        errored.useit.input.readOnly === false &&
                        errored.useit.input.focused === true &&
                        errored.useit.busy === false &&
                        answered?.useit?.state === "answered" &&
                        answered.useit.error == null &&
                        answered.useit.better === USE_IT_ANSWER.better &&
                        answered.useit.used === "You used it right" &&
                        answered.useit.input?.value === USE_IT_SENTENCE &&
                        answered.useit.input.readOnly === true &&
                        answered.useit.next.focused === true &&
                        fixes.length === 3 &&
                        JSON.stringify(fixes.map((f) => [f.wrong, f.right, f.kind, f.chip, f.tip])) ===
                            JSON.stringify([
                                ["in Windows", "on Windows", "Prepositions", false, "mistake-preposition"],
                                ["I raise an issue", "I raised an issue", "Tense", true, null],
                                ["very flaky", "really flaky", "Other", false, null],
                            ]) &&
                        chipClicked &&
                        chipOpen?.useit?.fixes?.[1]?.tip === "mistake-tense" &&
                        next?.useit == null &&
                        next?.card?.word === "strip" &&
                        next.card.answer === false &&
                        round1.use.length === 2 &&
                        round1.use.every((c) => c.word === "flaky" && c.sentence === USE_IT_SENTENCE) &&
                        JSON.stringify(round1.review) === JSON.stringify([{ word: "flaky", grade: "easy" }]) &&
                        second?.card?.word === "strip" &&
                        second.useit?.input?.focused === true &&
                        left?.useit?.input?.focused === false &&
                        left.useit.input.value === "" &&
                        left.useit.state === "open" &&
                        tabAfterEsc === "words" &&
                        answered2?.useit?.state === "answered" &&
                        answered2.useit.used === "You used it right" &&
                        after?.useit == null &&
                        after?.card?.word === "edge case" &&
                        after.left === "3 left" &&
                        use.length === 3 &&
                        use[2].word === "strip" &&
                        use[2].sentence === "Please strip the symbols from the log." &&
                        JSON.stringify(review) === JSON.stringify([{ word: "flaky", grade: "easy" }, { word: "strip", grade: "good" }]),
                    {
                        own,
                        top: { card: top?.card?.word, answer: top?.card?.answer },
                        easy: { card: easy?.card?.word, caption: easy?.caption, left: easy?.left, useit: easy?.useit, keys: easy?.keys },
                        focused: focused?.useit?.input,
                        errored: errored?.useit,
                        answered: answered?.useit,
                        chipClicked,
                        chip: chipOpen?.useit?.fixes,
                        next: { card: next?.card?.word, answer: next?.card?.answer, useit: next?.useit ?? null },
                        round1,
                        second: { card: second?.card?.word, input: second?.useit?.input },
                        left: { state: left?.useit?.state, input: left?.useit?.input },
                        tabAfterEsc,
                        answered2: { state: answered2?.useit?.state, used: answered2?.useit?.used },
                        after: { card: after?.card?.word, left: after?.left, useit: after?.useit ?? null },
                        use,
                        review,
                    }
                );
            });

            // 4. the tip on the card: once the answer shows, one Words tip for the word, and More opens it on the Tips tab
            await run("4. card tip", async (name) => {
                await resetSurface(h, "words");
                await polishNap(300);
                const before = await read();
                const word = before?.card?.word ?? "";
                const expected = await cardTipOf(h, word);
                await pressSpace(h);
                const shown = await read();
                await shot(h, "study-surface-words", "4-card-tip");
                const clicked = await click(h, `${SURF}?.querySelector('[data-study-tip-in="card"] [data-study-tip-more]')`);
                const landed = await until(tipShown(expected.id), WAIT_MS);
                const tab = await h.ev(`${SURF}?.getAttribute("data-study-tab") ?? null`);
                const tips = await h.ev(TIPS_READ);
                await resetSurface(h, "words");
                rec(
                    `${name}: a card face down (edge case) has no tip line; once its answer shows it has one line from the Words tips, the tip words picks for that word, its one-sentence summary and More; More lands on the Tips tab with that tip in view and ringed`,
                    word === "edge case" &&
                        before.cardTip == null &&
                        shown?.card?.answer === true &&
                        shown.cardTip?.id === expected.id &&
                        shown.cardTip.text === `${expected.summary} More` &&
                        shown.cardTip.more === true &&
                        clicked &&
                        landed &&
                        tab === "tips" &&
                        tips?.drawn === true,
                    { word, expected, before: before?.cardTip, shown: shown?.cardTip, clicked, landed, tab }
                );
            });

            // 5. nothing left: the done card
            await run("5. done", async (name) => {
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

            // 6. a waiting word: New, not in today's list. Every card is out of today, so a waiting word that counted as due
            // would be the one card in the queue
            await run("6. waiting", async (name) => {
                await resetSurface(h, "words");
                await addWaitingWord(h, {
                    word: "stakeholder",
                    vi: "bên liên quan",
                    pos: "n",
                    ipa: "",
                    also: "",
                    sentence: "The stakeholder wants a demo on Friday.",
                    source: "list",
                    tags: ["word list"],
                    interval: 0,
                    strength: 0,
                    reps: 0,
                    lapses: 0,
                });
                await until(`!!${SURF}?.querySelector('[data-study-row="stakeholder"]')`, WAIT_MS);
                await polishNap(300);
                const top = await head();
                const got = await read();
                await shot(h, "study-surface-words", "6-waiting");
                const row = (got?.rows ?? []).find((r) => r.word === "stakeholder");
                const dueClicked = await click(h, `${SURF}?.querySelector('[data-study-filter="due"]')`);
                const due = await read();
                const newClicked = await click(h, `${SURF}?.querySelector('[data-study-filter="new"]')`);
                const fresh = await read();
                await click(h, `${SURF}?.querySelector('[data-study-filter="all"]')`);
                rec(
                    `${name}: with every card out of today and a New word that today's list did not pick, the header counts 12 words and none due today; the queue stays empty ("No cards left", 0 left); the list holds the word with "waits for a day's list" where its next review would be (not in the accent, no strength dots); the Due filter leaves it out and the New filter keeps it, after the New words that have a time`,
                    top?.header === "12 words · none due today · next review in each row" &&
                        got?.card == null &&
                        got.done != null &&
                        got.done.startsWith("No cards left The next one is ") &&
                        got.left === "0 left" &&
                        got.rows.length === 12 &&
                        row?.next === "waits for a day's list" &&
                        row.nextDue === false &&
                        row.dots === 0 &&
                        row.dotLabel === "New" &&
                        dueClicked &&
                        due?.rows.length === 0 &&
                        newClicked &&
                        fresh?.rows.map((r) => r.word).sort().join() === "edge case,out of scope,regression,stakeholder" &&
                        fresh.rows.at(-1)?.word === "stakeholder",
                    { header: top?.header, card: got?.card?.word, done: got?.done, left: got?.left, rows: got?.rows.length, row, due: due?.rows.map((r) => r.word), fresh: fresh?.rows.map((r) => r.word) }
                );
            });

            // 7. the keys right after a click on a Study tab. A click leaves the focus on the tab, and the strip owns its keys, so
            // the dispatcher reads the context as editable: the Words keys used to stand down until the person clicked elsewhere,
            // and a Space that did not apply pressed the Words tab, which turns the card face down again. Real mouse clicks, not
            // the store's openStudyTab, since only a click moves the focus. Every card is out of today by now (step 5): heads-up
            // is made due, so it is the one card in the queue
            await run("7. keys after a tab click", async (name) => {
                await resetSurface(h, "words");
                const made = await makeDue(h, "heads-up");
                await clearMockCalls(h);
                await until(`${SURF}?.querySelector("[data-study-card]")?.getAttribute("data-study-card") === "heads-up"`, WAIT_MS);
                await polishNap(300);
                const first = await read();
                const overviewClicked = await click(h, `${SURF}?.querySelector('[data-study-tab-btn="overview"]')`);
                await until(`${SURF}?.getAttribute("data-study-tab") === "overview"`, WAIT_MS);
                const onOverview = await head();
                const wordsClicked = await click(h, `${SURF}?.querySelector('[data-study-tab-btn="words"]')`);
                await until(`${SURF}?.querySelector("[data-study-card]")?.getAttribute("data-study-card") === "heads-up"`, WAIT_MS);
                await polishNap(300);
                const onTab = await h.ev(`(() => {
                    const a = document.activeElement;
                    return {
                        tab: a?.getAttribute?.("data-study-tab-btn") ?? null,
                        role: a?.getAttribute?.("role") ?? null,
                        inSurface: !!a?.closest?.("[data-study-surface]"),
                        ownsKeys: !!a?.closest?.("[data-owns-keys]"),
                    };
                })()`);
                const faceDown = await read();
                await pressSpace(h);
                const shown = await read();
                await shot(h, "study-surface-words", "7-keys-after-click");
                // a Space with the answer already up does not apply: it must not press the Words tab either
                await pressSpace(h);
                const again = await read();
                const afterSpaces = await head();
                await pressDigit(h, 3);
                await until(`!!${SURF}?.querySelector("[data-study-useit]")`, WAIT_MS);
                const calls = await mockCalls(h, "studyreview");
                const graded = await read();
                rec(
                    `${name}: with heads-up the one card due (1 left, face down), a real click on the Overview tab opens the Overview and a real click on the Words tab opens Words with the focus on that tab button (a role="tab" of the strip, inside the Study surface and a data-owns-keys region); Space shows the answer (heads-up, with its four grades); a second Space leaves the answer showing and the Words tab selected (the tab is not pressed, so the card does not turn face down); 3 sends StudyReview{word: heads-up, grade: good} and the graded card stays with its use-it box`,
                    made === true &&
                        first?.left === "1 left" &&
                        first.card?.word === "heads-up" &&
                        overviewClicked &&
                        onOverview?.tab === "overview" &&
                        wordsClicked &&
                        onTab?.tab === "words" &&
                        onTab.role === "tab" &&
                        onTab.inSurface === true &&
                        onTab.ownsKeys === true &&
                        faceDown?.card?.word === "heads-up" &&
                        faceDown.card.answer === false &&
                        faceDown.card.show === true &&
                        shown?.card?.word === "heads-up" &&
                        shown.card.answer === true &&
                        shown.card.grades.length === 4 &&
                        again?.card?.word === "heads-up" &&
                        again.card.answer === true &&
                        again.card.grades.length === 4 &&
                        afterSpaces?.tab === "words" &&
                        afterSpaces.tabs.find((t) => t.id === "words")?.selected === true &&
                        calls.length === 1 &&
                        JSON.stringify(calls[0]) === JSON.stringify({ word: "heads-up", grade: "good" }) &&
                        graded?.card?.word === "heads-up" &&
                        graded.useit?.state === "open",
                    {
                        made,
                        first: { left: first?.left, card: first?.card?.word },
                        overviewClicked,
                        onOverview: onOverview?.tab,
                        wordsClicked,
                        onTab,
                        faceDown: { card: faceDown?.card?.word, answer: faceDown?.card?.answer, show: faceDown?.card?.show },
                        shown: { answer: shown?.card?.answer, grades: shown?.card?.grades?.length },
                        again: { answer: again?.card?.answer, grades: again?.card?.grades?.length },
                        afterSpaces: { tab: afterSpaces?.tab, tabs: afterSpaces?.tabs?.map((t) => [t.id, t.selected]) },
                        calls,
                        graded: { card: graded?.card?.word, useit: graded?.useit?.state },
                    }
                );
            });

            return steps;
        },
    };

    // --- study-surface-tips ---------------------------------------------------------------------------------------------

    const tipsScenario = {
        name: "study-surface-tips",
        surface: "study",
        ...lifecycle("study-surface-tips", "overview"),

        async assert(h, ctx) {
            const steps = [];
            const { rec, run } = makeRun(steps);
            if (ctx.arrangeError != null) {
                rec("0. the RPC mock", false, ctx.arrangeError);
                return steps;
            }
            const until = (expr, ms = SHORT_MS) => polishWaitFor(h, expr, ms);
            const read = () => h.ev(TIPS_READ);
            const head = () => h.ev(HEAD_READ);
            const ORDER = "article,tense,plural,third-s,literal,preposition,word-order";
            const firstKind = (kind) => `document.querySelector("[data-study-mistake-kind]")?.getAttribute("data-study-mistake-kind") === ${JSON.stringify(kind)}`;
            await until(`!!document.querySelector("[data-study-overview]")`, WAIT_MS);
            await polishNap(400);

            // 1. the fourth tab: the arrow keys reach it (through Read, which sits between Words and Tips), and its five sections
            // hold every tip of the catalogue
            await run("1. tab", async (name) => {
                await h.ev(`${SURF}?.querySelector('[data-study-tab-btn="overview"]')?.focus()`);
                await pressArrow(h, "ArrowRight");
                const second = await head();
                await pressArrow(h, "ArrowRight");
                await until(`${SURF}?.getAttribute("data-study-tab") === "read"`, WAIT_MS);
                await pressArrow(h, "ArrowRight");
                await until(`!!document.querySelector("[data-study-tips]")`, WAIT_MS);
                await polishNap(300);
                const third = await head();
                const got = await read();
                const cat = await readCatalogue(h);
                await shot(h, "study-surface-tips", "1-tab");
                // What's new's picture of this feature (CHANGELOG's big line)
                await h.whatsnewShot("study-tips", { selector: "[data-study-surface]", version: "1.18.0", align: "top" }).catch((e) => console.log(`whatsnew shot study-tips: ${e.message}`));
                const secs = got?.sections ?? [];
                const mistakeIds = cat.tips.filter((t) => t.section === "mistakes").map((t) => t.id);
                rec(
                    `${name}: → on the tab strip steps Overview → Words → Read → Tips (Tips is the fourth of the five pills, Overview Words Read Tips Test, and takes the selection); the header reads "Five habits that make English stick" with no range buttons, the panel is labelled Tips; five sections in order (Reading Đọc, Learning words Học từ, Common mistakes Lỗi hay gặp, Writing and speaking Viết và nói, 20 minutes a day), which between them draw every tip of the catalogue with its title, Vietnamese explanation and English example (14 cards, and a row for each of the 7 mistake tips); nothing is ringed`,
                    second?.tab === "words" &&
                        second.tabs[1].selected === true &&
                        third?.tab === "tips" &&
                        third.tabs.map((t) => t.id).join() === "overview,words,read,tips,test" &&
                        third.tabs[3].selected === true &&
                        third.tabs[3].text === "Tips" &&
                        third.header === "Five habits that make English stick" &&
                        third.ranges.length === 0 &&
                        got?.drawn === true &&
                        got.panel === "Tips" &&
                        secs.map((s) => s.id).join() === "reading,words,mistakes,writing,routine" &&
                        JSON.stringify(secs.map((s) => s.heading)) === JSON.stringify(["Reading", "Learning words", "Common mistakes", "Writing and speaking", "20 minutes a day"]) &&
                        JSON.stringify(secs.map((s) => [s.heading, s.title])) === JSON.stringify(cat.sections.map((s) => [s.heading, s.title])) &&
                        secs
                            .filter((s) => s.id !== "mistakes")
                            .every((s) => JSON.stringify(s.tips) === JSON.stringify(cat.tips.filter((t) => t.section === s.id).map((t) => t.id))) &&
                        JSON.stringify([...(secs.find((s) => s.id === "mistakes")?.tips ?? [])].sort()) === JSON.stringify([...mistakeIds].sort()) &&
                        got.cards.length === 14 &&
                        got.cards.every((c) => {
                            const t = cat.tips.find((x) => x.id === c.id);
                            return t != null && c.title === t.title && c.body === t.body && c.example === t.example;
                        }) &&
                        got.mistakes.length === 7 &&
                        got.mistakes.every((m) => m.body === cat.tips.find((x) => x.id === m.tip)?.body) &&
                        got.ringedTips.length === 0,
                    { second: second?.tab, third, panel: got?.panel, sections: secs.map((s) => [s.id, s.heading, s.title, s.tips.length]), cards: got?.cards.length, mistakes: got?.mistakes.length, ringed: got?.ringedTips }
                );
            });

            // 2. the mistake table: by how often, the person's own slip or the sample, and it follows the log
            await run("2. table", async (name) => {
                await until(`document.querySelectorAll("[data-study-mistake-kind]").length === 7`, WAIT_MS);
                await until(firstKind("article"), WAIT_MS);
                await polishNap(300);
                const got = await read();
                const cat = await readCatalogue(h);
                await shot(h, "study-surface-tips", "2-mistake-table");
                const rows = got?.mistakes ?? [];
                const by = Object.fromEntries(rows.map((r) => [r.kind, r]));
                const sample = (kind) => cat.kinds.find((k) => k.kind === kind);
                // the log changes: a kind with no slip of its own yet gets the biggest count and a real one
                await setMistakes(h, [...MISTAKES, { kind: "literal", week: 1, total: 12, wrong: "It has many problem in login", right: "There are many problems in login" }]);
                await until(firstKind("literal"), WAIT_MS);
                await polishNap(300);
                const changed = await read();
                await setMistakes(h, MISTAKES);
                await until(firstKind("article"), WAIT_MS);
                rec(
                    `${name}: under "The ones you make most come first. A row marked example has no slip of yours in the log yet." the table has the columns Mistake, Wrong, Right, Times and one row for each of the 7 kinds with a tip, most repeated first (article 9, tense 5, plural 2, third-s 1, then literal, preposition and word-order at 0 in catalogue order), named by their labels; article, tense and plural show the person's own wrong and right from the log (not the sample), third-s (a count and no example yet), literal, preposition and word-order show the catalogue's sample, each marked "example" (third-s: "The hook run first" → "The hook runs first"); the log's \`other\` and free-text kinds have no row; when the log changes (literal 12 with a real slip) the table redraws with literal first, its own sentences and no example mark`,
                    got?.columns.join() === "Mistake,Wrong,Right,Times" &&
                        got.note != null &&
                        got.note.startsWith("The ones you make most come first.") &&
                        rows.map((r) => r.kind).join() === ORDER &&
                        JSON.stringify(rows.map((r) => r.label)) === JSON.stringify(["Articles (a/the)", "Tense", "Plurals", "Third-person -s", "Word-for-word translation", "Prepositions", "Word order"]) &&
                        JSON.stringify(rows.map((r) => r.total)) === JSON.stringify(["9", "5", "2", "1", "0", "0", "0"]) &&
                        JSON.stringify(rows.map((r) => r.example)) === JSON.stringify([false, false, false, true, true, true, true]) &&
                        by.article.wrong === "Can you check log from the build" &&
                        by.article.right === "Can you check the log from the build" &&
                        by.tense.wrong === "Yesterday the build fail" &&
                        by.tense.right === "Yesterday the build failed" &&
                        by.plural.wrong === "three test is red" &&
                        by.plural.right === "three tests are red" &&
                        by["third-s"].wrong === "The hook run first" &&
                        by["third-s"].right === "The hook runs first" &&
                        rows.filter((r) => r.example).every((r) => r.exampleText === "example" && r.wrong === sample(r.kind).sampleWrong && r.right === sample(r.kind).sampleRight) &&
                        by.other == null &&
                        by["is + verb"] == null &&
                        changed?.mistakes.map((r) => r.kind).join() === "literal,article,tense,plural,third-s,preposition,word-order" &&
                        changed.mistakes[0].total === "12" &&
                        changed.mistakes[0].example === false &&
                        changed.mistakes[0].wrong === "It has many problem in login" &&
                        changed.mistakes[0].right === "There are many problems in login",
                    { columns: got?.columns, note: got?.note, rows: rows.map((r) => [r.kind, r.label, r.total, r.example, r.wrong, r.right]), changed: changed?.mistakes.map((r) => [r.kind, r.total, r.example, r.wrong]) }
                );
            });

            // 3. a tip opened from elsewhere: scrolled into view and ringed once
            await run("3. deep link", async (name) => {
                await resetSurface(h, "overview");
                await until(`!!document.querySelector("[data-study-overview]")`, WAIT_MS);
                await polishNap(300);
                const opened = await openAddress(h, "study:tips#mistake-article");
                const shown = await until(tipShown("mistake-article"), WAIT_MS);
                const got = await read();
                const spent = await tipFocus(h);
                await shot(h, "study-surface-tips", "3-deep-link");
                const faded = await until(`!document.querySelector("[data-study-tip-lit]")`, WAIT_MS);
                // a tip of another section, opened while Tips is up: it takes the ring, and the panel scrolls when it has to
                const opened2 = await openAddress(h, "study:tips#routine-20min");
                const shown2 = await until(tipShown("routine-20min"), WAIT_MS);
                const got2 = await read();
                await shot(h, "study-surface-tips", "3-deep-link-routine");
                await until(`!document.querySelector("[data-study-tip-lit]")`, WAIT_MS);
                // away and back by the tab strip: no request is left over to ring anything
                const toOverview = await click(h, `${SURF}?.querySelector('[data-study-tab-btn="overview"]')`);
                await until(`!!document.querySelector("[data-study-overview]")`, WAIT_MS);
                const toTips = await click(h, `${SURF}?.querySelector('[data-study-tab-btn="tips"]')`);
                await until(`!!document.querySelector("[data-study-tips]")`, WAIT_MS);
                await polishNap(400);
                const back = await read();
                const row = got?.mistakes.find((m) => m.kind === "article");
                const card = got2?.cards.find((c) => c.id === "routine-20min");
                rec(
                    `${name}: from the Overview, the address study:tips#mistake-article switches to Tips with the Articles row in view and ringed (the only ringed tip; no other row is) and the request is spent (nothing is still asked of the tab); the ring is gone a moment later; opening study:tips#routine-20min while Tips is up rings the 20 minutes a day card, with the panel scrolled to it when the page is taller than the window; leaving to the Overview and coming back by the tab strip rings nothing`,
                    opened?.ok === true &&
                        shown &&
                        got?.panel === "Tips" &&
                        row?.ringed === true &&
                        row.inView === true &&
                        JSON.stringify(got.ringedTips) === JSON.stringify(["mistake-article"]) &&
                        spent == null &&
                        faded &&
                        opened2?.ok === true &&
                        shown2 &&
                        card?.ringed === true &&
                        card.inView === true &&
                        JSON.stringify(got2.ringedTips) === JSON.stringify(["routine-20min"]) &&
                        (got2.scroll.scrollable === false || got2.scroll.top > 0) &&
                        toOverview &&
                        toTips &&
                        back?.drawn === true &&
                        back.ringedTips.length === 0,
                    { opened, shown, panel: got?.panel, row, ringed: got?.ringedTips, spent, faded, opened2, shown2, card, ringed2: got2?.ringedTips, scroll: got2?.scroll, back: back?.ringedTips }
                );
            });

            return steps;
        },
    };

    return [overview, wordsScenario, tipsScenario];
}
