// English study mode, five more features (docs/superpowers/specs/2026-12-10-study-five-features-design.md): the Study surface's
// first-time tour (frontend/app/view/study/studytourview.tsx, its steps in studytour.ts).
//
//   study-tour: 1 first open: with the first-open flag cleared, opening the Study surface shows the tour at once: the first card
//   of nine ("1 / 9", Turn on English only), centered since its place is on the Agent surface, Back disabled, and the flag set
//   as it shows. 2 words: Next four times reaches the Words step, which lights the Words tab (the lit box holds the tab, the card
//   sits below it and clear of it, "Space" written out in the body) and the Read, Overview and Test steps after it each light
//   their own tab; the arrow keys and Enter step too. 3 study agent: the last step lights New study agent, its button reads Done, and
//   its body names /study and where the tour comes back. 4 close: Escape ends the tour, sets the flag and leaves the surface
//   where it was; going home and back to Study shows no tour. 5 again: Tips' Take the tour again starts at step 1 again, and
//   Close ends it. 6 done: the last step's Done ends the tour.
//
// The study RPCs are stubbed in the page, as scenarios-study-surface.mjs does with installMock: window.__studyTourMock answers
// studystate, studyoverview and studywords from its own data (the real StudyWords would start the definition backfill, which
// calls a model); no real agent runs and no model is called. Every other call goes on to whatever client was installed before.
// The harness sets study.tour.offered before every scenario (verify.mjs); this one clears it in its arrange and sets it again in
// its teardown. Keys and clicks are real CDP input events.

import * as AC from "./agent-page-fixtures.mjs";

const WAIT_MS = 15000;
const SHORT_MS = 5000;
const MOCK_KEY = "__studyTourMock";
const FLAG = "study.tour.offered";
const DAY = 86_400_000;

const STATE = { englishonly: true, level: "Easy", levelsince: new Date(2026, 11, 3, 9, 0, 0).getTime(), offdays: 0, nudge: false, todaydone: 0, due: 1, words: 1, notesdir: "" };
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
// one word, due, so the Words tab wears its "1 due" the way it does for a person with a notebook
const WORD = {
    word: "flaky",
    vi: "không ổn định, lúc được lúc không",
    pos: "adj",
    ipa: "ˈfleɪ.ki",
    also: "",
    sentence: "The Windows test is flaky: it fails about once in ten runs.",
    source: "reply",
    addedAgo: 10 * DAY,
    dueIn: -DAY,
    interval: 1,
    strength: 1,
    reps: 1,
    lapses: 0,
};

// the nine steps in order, with what each lights (null: the card shows in the middle)
const STEPS = [
    { id: "study:toggle", lit: null },
    { id: "study:correction", lit: null },
    { id: "study:say", lit: null },
    { id: "study:today", lit: null },
    { id: "study:words", lit: '[data-study-tab-btn="words"]' },
    { id: "study:read", lit: '[data-study-tab-btn="read"]' },
    { id: "study:overview", lit: '[data-study-tab-btn="overview"]' },
    { id: "study:test", lit: '[data-study-tab-btn="test"]' },
    { id: "study:agent", lit: "[data-study-new-agent]" },
];

// what the tour draws right now: the step on its card, the count, the view's kind, the buttons, and for each lit box whether the
// control `lit` sits inside it, and whether the card is clear of the boxes and inside the window
const TOUR_READ = (lit) => `(() => {
    const view = document.querySelector("[data-study-tour-view]");
    if (!view) return null;
    const rect = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; };
    const card = document.querySelector("[data-study-tour-card]");
    const spots = [...document.querySelectorAll("[data-study-tour-spot]")].map(rect);
    const c = card ? rect(card) : null;
    const target = ${lit == null ? "null" : `document.querySelector(${JSON.stringify(lit)})`};
    const t = target ? rect(target) : null;
    const holds = (s, r) => s.left <= r.left + 0.5 && s.top <= r.top + 0.5 && s.right >= r.right - 0.5 && s.bottom >= r.bottom - 0.5;
    const overlap = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
    const text = (sel) => (document.querySelector(sel)?.textContent ?? "").replace(/\\s+/g, " ").trim();
    return {
        kind: view.getAttribute("data-study-tour-view"),
        step: card?.getAttribute("data-study-tour-step") ?? null,
        count: text("[data-study-tour-count]"),
        title: text("[data-study-tour-card] h2"),
        body: text("[data-study-tour-card] p"),
        next: text("[data-study-tour-next]"),
        backDisabled: document.querySelector("[data-study-tour-back]")?.disabled === true,
        hasClose: !!document.querySelector("[data-study-tour-close]"),
        spots: spots.length,
        litInside: t != null && spots.some((s) => holds(s, t)),
        cardClear: c != null && spots.every((s) => !overlap(c, s)),
        cardInWindow: c != null && c.left >= 0 && c.top >= 0 && c.right <= window.innerWidth && c.bottom <= window.innerHeight,
        cardCentered: c != null && Math.abs((c.left + c.right) / 2 - window.innerWidth / 2) < 2 && Math.abs((c.top + c.bottom) / 2 - window.innerHeight / 2) < 2,
        surfaceUp: !!document.querySelector("[data-study-surface]"),
        tab: document.querySelector("[data-study-surface]")?.getAttribute("data-study-tab") ?? null,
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

    // a key as the keyboard sends it
    async function key(h, k, code, vk, text) {
        await h.cdp("Input.dispatchKeyEvent", { type: "keyDown", key: k, code, windowsVirtualKeyCode: vk, ...(text ? { text } : {}) });
        await h.cdp("Input.dispatchKeyEvent", { type: "keyUp", key: k, code, windowsVirtualKeyCode: vk });
        await polishNap(350);
    }
    const pressEscape = (h) => key(h, "Escape", "Escape", 27);
    const pressEnter = (h) => key(h, "Enter", "Enter", 13, "\r");
    const pressRight = (h) => key(h, "ArrowRight", "ArrowRight", 39);
    const pressLeft = (h) => key(h, "ArrowLeft", "ArrowLeft", 37);

    async function shot(h, name) {
        try {
            await h.shot(`cdp-shots/study-tour-${name}.png`);
        } catch (e) {
            console.error(`study-tour: the shot ${name} failed: ${e?.message ?? e}`);
        }
    }

    // --- the page ---------------------------------------------------------------------------------------------------------

    // Stands in for wavesrv on the three reads the Study surface makes. Every other call goes on to the client installed before.
    async function installMock(h) {
        const got = await AC.agentPage(
            h,
            `const api = (await mod("app/store/wshclientapi.ts")).RpcApi;
            if (!api || typeof api.setMockRpcClient !== "function") return "no-api";
            if (window.${MOCK_KEY}) return "already-installed";
            const prev = api.mockClient ?? null;
            const copy = (v) => JSON.parse(JSON.stringify(v));
            const now0 = Date.now();
            const words = [${JSON.stringify(WORD)}].map(({ addedAgo, dueIn, ...rest }) => ({ ...rest, added: now0 - addedAgo, due: now0 + dueIn }));
            const m = { api, prev, data: { state: ${JSON.stringify(STATE)}, overview: ${JSON.stringify(EMPTY_OVERVIEW)}, words: { words, mistakes: [] } } };
            api.setMockRpcClient({
                mockWshRpcCall(client, command, data, opts) {
                    switch (command) {
                        case "studystate":
                            return Promise.resolve(copy(m.data.state));
                        case "studyoverview":
                            return Promise.resolve(copy(m.data.overview));
                        case "studywords":
                            return Promise.resolve(copy(m.data.words));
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
    // the surface as a fresh visit finds it: no tour going, the Overview open
    const resetSurface = (h, tab) =>
        AC.agentPage(
            h,
            `const T = await mod("app/view/study/studytourstore.ts");
            const SS = await mod("app/view/study/studysurfacestore.ts");
            globalStore.set(T.studyTourAtom, null);
            SS.openStudyTab(${JSON.stringify(tab)});
            return true;`
        );
    const flag = (h) => h.ev(`localStorage.getItem(${JSON.stringify(FLAG)})`);
    const tourIndex = (h) =>
        AC.agentPage(
            h,
            `const T = await mod("app/view/study/studytourstore.ts");
            return globalStore.get(T.studyTourAtom);`
        );
    const isTourUp = (h) => h.ev(`!!document.querySelector("[data-study-tour-view]")`);
    // Next, with the mouse, until the card is on `step` (at most the nine there are)
    async function clickNextTo(h, stepId) {
        for (let i = 0; i < STEPS.length; i++) {
            const now = await h.ev(`document.querySelector("[data-study-tour-card]")?.getAttribute("data-study-tour-step") ?? null`);
            if (now === stepId) return true;
            if (!(await click(h, `document.querySelector("[data-study-tour-next]")`))) return false;
        }
        return (await h.ev(`document.querySelector("[data-study-tour-card]")?.getAttribute("data-study-tour-step") ?? null`)) === stepId;
    }
    // the surface mounted again, as a person leaving and coming back finds it
    async function reopenStudy(h) {
        await h.goto("cockpit");
        await h.goto("study");
        await polishWaitFor(h, `!!document.querySelector("[data-study-surface]")`, WAIT_MS);
        // the tour, if it were to show, mounts with the surface: give it time to
        await polishNap(900);
    }

    const tourScenario = {
        name: "study-tour",
        surface: "study",

        // the flag cleared before the surface mounts (the runner goes to it right after this)
        async arrange(h) {
            const ctx = {};
            try {
                await installMock(h);
                await resetSurface(h, "overview");
                await h.ev(`localStorage.removeItem(${JSON.stringify(FLAG)})`);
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
                    console.error(`study-tour teardown: ${what} failed: ${e?.message ?? e}`);
                }
            };
            // every scenario after this one starts with the tour already seen
            await step("set the flag", () => h.ev(`localStorage.setItem(${JSON.stringify(FLAG)}, "true")`));
            await step("end the tour", () => resetSurface(h, "overview"));
            await step("remove the RPC mock", () => removeMock(h));
            await step("go home", () => h.goto("cockpit"));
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
                rec("0. the RPC mock", false, ctx.arrangeError);
                return steps;
            }
            const read = (lit) => h.ev(TOUR_READ(lit));

            // 1. the first open
            await run("1. first open", async (name) => {
                const shown = await polishWaitFor(h, `!!document.querySelector("[data-study-tour-card]")`, WAIT_MS);
                await polishNap(400);
                const got = await read(null);
                const first = STEPS[0];
                await shot(h, "1-first");
                rec(
                    `${name}: with the flag cleared, opening Study shows the tour's first card at once: step "${first.id}", "1 / 9", Turn on English only, in the middle of the window (its place is on the Agent surface), no box lit, Back disabled, Close and Next there, and study.tour.offered set to true as it shows`,
                    shown &&
                        got?.kind === "center" &&
                        got.step === first.id &&
                        got.count === "1 / 9" &&
                        got.title === "Turn on English only" &&
                        got.spots === 0 &&
                        got.cardCentered === true &&
                        got.cardInWindow === true &&
                        got.backDisabled === true &&
                        got.hasClose === true &&
                        got.next === "Next" &&
                        got.surfaceUp === true &&
                        (await flag(h)) === "true" &&
                        (await tourIndex(h)) === 0,
                    { shown, got, flag: await flag(h) }
                );
            });

            // 2. the Words step lights the Words tab; the steps after it light theirs; the keys step too
            await run("2. words", async (name) => {
                const stepped = [];
                // the first four steps are on the Agent surface: each a card in the middle, counted from 1
                for (let i = 1; i < 4; i++) {
                    await click(h, `document.querySelector("[data-study-tour-next]")`);
                    const got = await read(null);
                    stepped.push({ id: STEPS[i].id, ok: got?.step === STEPS[i].id && got.kind === "center" && got.count === `${i + 1} / 9` });
                }
                const reached = await clickNextTo(h, "study:words");
                await polishNap(400);
                const words = await read(STEPS[4].lit);
                await shot(h, "2-words");
                // the keys: → goes on to Read, ← back to Words, Enter on again
                await pressRight(h);
                const afterRight = await read(STEPS[5].lit);
                await pressLeft(h);
                const afterLeft = await read(STEPS[4].lit);
                await pressEnter(h);
                const afterEnter = await read(STEPS[5].lit);
                // Read, then Overview, then Test, each lighting its tab
                const readStep = afterEnter;
                await click(h, `document.querySelector("[data-study-tour-next]")`);
                const overview = await read(STEPS[6].lit);
                await click(h, `document.querySelector("[data-study-tour-next]")`);
                const test = await read(STEPS[7].lit);
                rec(
                    `${name}: Next goes through the three more cards in the middle of the window (2/9 to 4/9); the fifth, Words ("5 / 9"), lights the Words tab: the lit box holds the tab, the card sits below it, clear of it and inside the window, and its body names Space with no {token} left; → goes on to Read ("6 / 9", Read slowly), ← back, Enter on again; Read, Overview and Test each light their own tab; Back is enabled`,
                    stepped.every((s) => s.ok) &&
                        reached &&
                        words?.kind === "spot" &&
                        words.step === "study:words" &&
                        words.count === "5 / 9" &&
                        words.title === "Review your words" &&
                        words.spots === 1 &&
                        words.litInside === true &&
                        words.cardClear === true &&
                        words.cardInWindow === true &&
                        words.backDisabled === false &&
                        /Space/.test(words.body) &&
                        !/[{}]/.test(words.body) &&
                        afterRight?.step === "study:read" &&
                        afterLeft?.step === "study:words" &&
                        afterEnter?.step === "study:read" &&
                        readStep?.kind === "spot" &&
                        readStep.count === "6 / 9" &&
                        readStep.title === "Read slowly" &&
                        readStep.litInside === true &&
                        readStep.cardClear === true &&
                        readStep.cardInWindow === true &&
                        overview?.step === "study:overview" &&
                        overview.kind === "spot" &&
                        overview.litInside === true &&
                        overview.cardClear === true &&
                        test?.step === "study:test" &&
                        test.kind === "spot" &&
                        test.litInside === true &&
                        test.cardClear === true &&
                        test.cardInWindow === true &&
                        // the surface stayed on its tab: the arrows stepped the tour, not the tab strip
                        test.tab === "overview",
                    { stepped, words, afterRight: afterRight?.step, afterLeft: afterLeft?.step, afterEnter: afterEnter?.step, readStep, overview, test }
                );
            });

            // 3. the study agent step lights New study agent, ends on Done
            await run("3. study agent", async (name) => {
                const reached = await clickNextTo(h, "study:agent");
                await polishNap(400);
                const got = await read(STEPS[8].lit);
                await shot(h, "3-agent");
                rec(
                    `${name}: the last card ("9 / 9", Practice with a tutor) lights New study agent: the lit box holds the button, the card is clear of it and inside the window; its body names /study and Tips, and its Next button reads Done`,
                    reached &&
                        got?.kind === "spot" &&
                        got.step === "study:agent" &&
                        got.count === "9 / 9" &&
                        got.spots === 1 &&
                        got.litInside === true &&
                        got.cardClear === true &&
                        got.cardInWindow === true &&
                        /\/study/.test(got.body) &&
                        /Tips/.test(got.body) &&
                        got.next === "Done",
                    got
                );
            });

            // 4. Escape ends it for good
            await run("4. close", async (name) => {
                await pressEscape(h);
                const after = await h.ev(`({ up: !!document.querySelector("[data-study-tour-view]"), surfaceUp: !!document.querySelector("[data-study-surface]") })`);
                const closedFlag = await flag(h);
                const idx = await tourIndex(h);
                await reopenStudy(h);
                const again = await isTourUp(h);
                const drawn = await h.ev(`!!document.querySelector("[data-study-surface]")`);
                await shot(h, "4-closed");
                rec(
                    `${name}: Escape ends the tour and leaves the Study surface where it was; study.tour.offered stays true, and going home and back to Study shows no tour`,
                    after.up === false && after.surfaceUp === true && closedFlag === "true" && idx === null && again === false && drawn === true,
                    { after, closedFlag, idx, again, drawn }
                );
            });

            // 5. Tips' Take the tour again
            await run("5. again", async (name) => {
                const tipsOpen = await click(h, `document.querySelector('[data-study-tab-btn="tips"]')`);
                await polishWaitFor(h, `!!document.querySelector("[data-study-tour-again]")`, SHORT_MS);
                const linkText = await h.ev(`(document.querySelector("[data-study-tour-again]")?.textContent ?? "").trim()`);
                const quiet = await isTourUp(h);
                const clicked = await click(h, `document.querySelector("[data-study-tour-again]")`);
                const shown = await polishWaitFor(h, `!!document.querySelector("[data-study-tour-card]")`, SHORT_MS);
                await polishNap(300);
                const got = await read(null);
                await shot(h, "5-again");
                const closeClicked = await click(h, `document.querySelector("[data-study-tour-close]")`);
                const afterClose = await isTourUp(h);
                const idx = await tourIndex(h);
                rec(
                    `${name}: the Tips tab has a "Take the tour again" link and no tour showing; clicking it shows step 1 again ("1 / 9", Turn on English only) over the Tips tab, and Close ends it`,
                    tipsOpen &&
                        linkText === "Take the tour again" &&
                        quiet === false &&
                        clicked &&
                        shown &&
                        got?.step === "study:toggle" &&
                        got.count === "1 / 9" &&
                        got.kind === "center" &&
                        got.tab === "tips" &&
                        closeClicked &&
                        afterClose === false &&
                        idx === null,
                    { tipsOpen, linkText, quiet, clicked, shown, got, closeClicked, afterClose, idx }
                );
            });

            // 6. Done on the last step
            await run("6. done", async (name) => {
                await click(h, `document.querySelector("[data-study-tour-again]")`);
                await polishWaitFor(h, `!!document.querySelector("[data-study-tour-card]")`, SHORT_MS);
                const reached = await clickNextTo(h, "study:agent");
                const last = await read(STEPS[8].lit);
                const doneClicked = await click(h, `document.querySelector("[data-study-tour-next]")`);
                const afterDone = await isTourUp(h);
                const idx = await tourIndex(h);
                rec(
                    `${name}: Next to the last card, whose button reads Done; clicking Done ends the tour`,
                    reached && last?.next === "Done" && doneClicked && afterDone === false && idx === null,
                    { reached, next: last?.next, doneClicked, afterDone, idx }
                );
            });

            return steps;
        },
    };

    return [tourScenario];
}
