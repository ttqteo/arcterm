// English study mode, Listen and the slow read (docs/superpowers/specs/2026-12-13-study-listen-slow-read-design.md, decision 2):
// the Study surface's Read tab (frontend/app/view/study/studyreadview.tsx), one long reply of the person's own agents read one
// part at a time and then checked with a one- or two-sentence summary.
//
//   study-read: 1 nothing to read: a day with no text says "Nothing to read yet. A long English reply from your agents becomes
//   your next read." under the header line "One long reply a day, read to the end". 2 a read of four parts: the title and the
//   meta line ("A reply in arcterm, from yesterday", "340 words · about 4 min"), part 0 alone and current with its accent rule,
//   "3 more parts" in place of the others, Back off, Next and Listen there. 3 keys: Enter then j make two parts done (quieter
//   text, no rule) and the third current; k goes back to the second. 4 listen: l reads the current part as one utterance at rate
//   0.9 (the button reads Stop), l again stops it, and Next, with the voice on, records a cancel. 5 the summary step: the last
//   Next (the fourth part is code, which Listen does not read) shows the box, focused, and no part; Check stays off at two words
//   with no line, comes on at three, and a 61-word summary is refused with "One or two sentences are enough (60 words at
//   most)". 6 check: Check shows "Checking…" and the box disabled, then the result: "You got part of it.", the main point, what
//   was missed and a fix, over a Read it again button; the call carries the read's own date and the summary. 7 a failed
//   check: Ctrl+Enter in the box checks too; a failing call keeps the answer and says "The check failed. Try again." 8 w: with
//   nothing selected the key does nothing; with "flaky" selected in the part it adds the word with its sentence, source read.
//   9 the place: Overview and back keeps the part on show, and the summary being typed. 10 read it again: the whole text at full
//   contrast under the kept result, no Next, a box for a second check, which replaces the result. 11 a failing read: a fresh
//   load that fails says "Could not get today's read: …" with Try again, which loads the read. 12 no English voice: Listen is off
//   with the reason as its title and l says nothing.
//
// The study RPCs are stubbed in the page, as scenarios-study-surface.mjs does with installMock: window.__studyReadMock answers
// studystate, studyoverview, studywords, studyread, studyreadcheck and studywordadd from its own data and records the calls it
// was given; no real agent runs, no model is called and nothing is added to the notebook. Every other call goes on to whatever
// client was installed before. window.speechSynthesis is a recorder with one English voice (and a SpeechSynthesisUtterance
// that takes it), so nothing is read aloud on the machine. Keys and clicks are real CDP input events.

import * as AC from "./agent-page-fixtures.mjs";

const WAIT_MS = 15000;
const SHORT_MS = 5000;
const MOCK_KEY = "__studyReadMock";
const SPEECH_KEY = "__studyReadSpeech";
const DAY = 86_400_000;

// the day the read is of, as wavesrv's clock gives it, and the day its text was written
const DATE = "2026-12-13";
const FROM = "2026-12-12";

const NONE_LINE = "Nothing to read yet. A long English reply from your agents becomes your next read.";
const HEADER_LINE = "One long reply a day, read to the end";
const TOO_LONG = "One or two sentences are enough (60 words at most)";

const STATE = { englishonly: true, level: "Easy", levelsince: new Date(2026, 11, 3, 9, 0, 0).getTime(), offdays: 0, nudge: false, todaydone: 0, due: 0, words: 0, notesdir: "" };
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

// the four parts of the day's text: two paragraphs, one with a word in bold, a short one and a fenced command (which Listen skips)
const BLOCKS = [
    "Slow reading works because the eye cannot skip ahead. Each part waits until the one before it has been read.",
    "A **flaky** test is one that passes and fails on the same code. The fix is rarely to retry it; the fix is to find what it depends on.",
    "The retry hides the cause, so the next person sees a green build and learns nothing.",
    "```bash\nnpm test -- --retry 0\n```",
];
const SENTENCE_OF_FLAKY = "A flaky test is one that passes and fails on the same code.";
const READ = { date: DATE, from: FROM, project: "arcterm", words: 340, blocks: BLOCKS };

const ANSWER = "The text says that slow reading is good because you cannot skip.";
const ANSWER_2 = "It is about reading slowly, one part at a time, so that you do not miss the cause of a flaky test.";
const MAIN = "A slow read keeps the eye from skipping ahead, so you take in the whole text.";
const MISSED = "You did not say that each part waits for the one before it.";
// what the stub's check answers, one verdict per successful check: a partial first, then a full one
const VERDICTS = [
    { got: "partly", main: MAIN, missed: MISSED, fixes: [{ wrong: "The text says that", right: "The text says", why: "That is not needed after says here.", kind: "other" }] },
    { got: "yes", main: MAIN, missed: "", fixes: [] },
];

// what the page shows of the Read tab right now
const READ_READ = `(() => {
    const q = (sel) => document.querySelector(sel);
    const flat = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();
    const color = (el) => (el ? getComputedStyle(el).color : null);
    const btn = (sel) => {
        const el = q(sel);
        return el ? { text: flat(el), disabled: el.getAttribute("aria-disabled") === "true", pressed: el.getAttribute("aria-pressed"), busy: el.getAttribute("aria-busy"), title: el.getAttribute("title") } : null;
    };
    const root = q("[data-study-read]");
    const box = q("[data-study-read-answer]");
    const result = q("[data-study-read-result]");
    return {
        up: !!root,
        stage: root?.getAttribute("data-stage") ?? null,
        again: root?.getAttribute("data-again") ?? null,
        tab: q("[data-study-surface]")?.getAttribute("data-study-tab") ?? null,
        header: flat(q("[data-study-header]")),
        title: flat(q("[data-study-read-title]")),
        meta: flat(q("[data-study-read-meta]")),
        none: q("[data-study-read-none]") ? flat(q("[data-study-read-none]")) : null,
        loading: q("[data-study-read-loading]") ? flat(q("[data-study-read-loading]")) : null,
        failed: q("[data-study-read-failed] span") ? flat(q("[data-study-read-failed] span")) : null,
        retry: q("[data-study-read-retry]") ? flat(q("[data-study-read-retry]")) : null,
        blocks: [...document.querySelectorAll("[data-study-read-block]")].map((el) => ({
            i: Number(el.getAttribute("data-study-read-block")),
            state: el.getAttribute("data-state"),
            text: el.innerText.replace(/\\s+/g, " ").trim(),
            color: color(el),
            rule: getComputedStyle(el).borderLeftColor,
        })),
        ahead: q("[data-study-read-ahead]") ? flat(q("[data-study-read-ahead]")) : null,
        next: btn("[data-study-read-next]"),
        back: btn("[data-study-read-back]"),
        listen: btn("[data-study-read-listen]"),
        summary: !!q("[data-study-read-summary]"),
        answer: box ? { value: box.value, focused: document.activeElement === box, disabled: box.disabled } : null,
        check: btn("[data-study-read-check]"),
        refusal: q("[data-study-read-refusal]") ? flat(q("[data-study-read-refusal]")) : null,
        busy: q("[data-study-read-busy]") ? flat(q("[data-study-read-busy]")) : null,
        error: q("[data-study-read-error]") ? flat(q("[data-study-read-error]")) : null,
        result: result
            ? {
                  got: result.getAttribute("data-got"),
                  text: flat(result),
                  first: flat(result.firstElementChild),
                  firstColor: color(result.firstElementChild),
                  main: flat(q("[data-study-read-main]")),
                  missed: q("[data-study-read-missed]") ? flat(q("[data-study-read-missed]")) : null,
                  fixes: [...result.querySelectorAll("[data-study-fix]")].map(flat),
                  nofix: !!result.querySelector("[data-study-nofix]"),
                  again: q("[data-study-read-again]") ? flat(q("[data-study-read-again]")) : null,
              }
            : null,
        selectionCollapsed: window.getSelection()?.isCollapsed ?? true,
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

    // a key as the keyboard sends it. `text` is given for the keys that type (a letter, Space, Enter): without one CDP would
    // send a key press that types nothing. `modifiers` is CDP's bit set (2 is Ctrl)
    async function key(h, k, code, vk, text, modifiers = 0) {
        await h.cdp("Input.dispatchKeyEvent", { type: "keyDown", key: k, code, windowsVirtualKeyCode: vk, modifiers, ...(text ? { text } : {}) });
        await h.cdp("Input.dispatchKeyEvent", { type: "keyUp", key: k, code, windowsVirtualKeyCode: vk, modifiers });
        await polishNap(250);
    }
    const pressEnter = (h) => key(h, "Enter", "Enter", 13, "\r");
    const pressCtrlEnter = (h) => key(h, "Enter", "Enter", 13, undefined, 2);
    const pressLetter = (h, ch) => key(h, ch, `Key${ch.toUpperCase()}`, ch.toUpperCase().charCodeAt(0), ch);

    // text typed into the box `expr` names: it takes the focus and replaces what it holds
    async function typeInto(h, expr, text) {
        await h.ev(`(() => { const el = ${expr}; el?.focus(); el?.select?.(); return true; })()`);
        await h.cdp("Input.insertText", { text });
        await polishNap(250);
    }

    async function shot(h, name) {
        try {
            await h.shot(`cdp-shots/study-read-${name}.png`);
        } catch (e) {
            console.error(`study-read: the shot ${name} failed: ${e?.message ?? e}`);
        }
    }

    // --- the RPC mock and the voice -------------------------------------------------------------------------------------

    // Stands in for wavesrv on the study commands: each is answered from window.<MOCK_KEY>.data (a copy, as the wire would give
    // one) and the calls are recorded in .calls. A check stores its verdict in the read, as wavesrv does, so a later read of
    // the day comes back checked. Every other call goes on to whatever client was installed before.
    async function installMock(h) {
        const got = await AC.agentPage(
            h,
            `const api = (await mod("app/store/wshclientapi.ts")).RpcApi;
            if (!api || typeof api.setMockRpcClient !== "function") return "no-api";
            if (window.${MOCK_KEY}) return "already-installed";
            const prev = api.mockClient ?? null;
            const copy = (v) => JSON.parse(JSON.stringify(v));
            const m = {
                api, prev, calls: [], failRead: false, failCheck: false, readDelay: 0, checkDelay: 900, nChecks: 0,
                verdicts: ${JSON.stringify(VERDICTS)},
                data: { read: { date: ${JSON.stringify(DATE)} }, state: ${JSON.stringify(STATE)} },
            };
            api.setMockRpcClient({
                async mockWshRpcCall(client, command, data, opts) {
                    switch (command) {
                        case "studystate":
                            return copy(m.data.state);
                        case "studyoverview":
                            return ${JSON.stringify(EMPTY_OVERVIEW)};
                        case "studywords":
                            return { words: [], mistakes: [] };
                        case "studyread":
                            m.calls.push({ command, data });
                            if (m.readDelay > 0) await nap(m.readDelay);
                            if (m.failRead) throw new Error("the read call failed");
                            return copy(m.data.read);
                        case "studyreadcheck": {
                            m.calls.push({ command, data });
                            await nap(m.checkDelay);
                            if (m.failCheck) throw new Error("the check call failed");
                            const verdict = m.verdicts[Math.min(m.nChecks++, m.verdicts.length - 1)];
                            m.data.read = { ...m.data.read, answer: data.answer, ...verdict, done: true };
                            return copy(m.data.read);
                        }
                        case "studywordadd": {
                            m.calls.push({ command, data });
                            const t = Date.now();
                            return { word: { word: data.word, added: t, due: t, interval: 0, strength: 0, reps: 0, lapses: 0 }, existed: false };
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
    const setMockFlags = (h, patch) => h.ev(`(() => { Object.assign(window.${MOCK_KEY}, ${JSON.stringify(patch)}); return true; })()`);
    // replaces the day's read the stub answers, leaving the store as it is
    const setMockRead = (h, read) => h.ev(`(() => { window.${MOCK_KEY}.data.read = ${JSON.stringify(read)}; return true; })()`);
    // the same, then has the store read it again (what a study:changed event does)
    const setRead = (h, read) =>
        AC.agentPage(
            h,
            `window.${MOCK_KEY}.data.read = ${JSON.stringify(read)};
            const R = await mod("app/view/study/studyreadstore.ts");
            await R.loadStudyRead();
            return true;`
        );

    // speechSynthesis becomes a recorder with one English voice: speak notes the text and rate it was given and holds the
    // utterance, cancel notes itself and ends the held utterance a tick later (as Chromium does, onerror and onend both)
    const installSpeech = (h) =>
        h.ev(`(() => {
            const s = window.speechSynthesis;
            if (!s || window.${SPEECH_KEY}) return false;
            const st = { spoken: [], events: [], active: null, utterance: window.SpeechSynthesisUtterance };
            window.${SPEECH_KEY} = st;
            // a real utterance refuses a voice that is no SpeechSynthesisVoice, so the stub's takes any
            window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; this.rate = 1; this.lang = ""; this.voice = null; this.onend = null; this.onerror = null; } };
            s.getVoices = () => [{ lang: "en-US", name: "Stub English", default: true, localService: true, voiceURI: "stub-en" }];
            s.speak = (u) => { st.spoken.push({ text: u.text, rate: u.rate }); st.events.push("speak"); st.active = u; };
            s.cancel = () => {
                st.events.push("cancel");
                const u = st.active;
                st.active = null;
                if (u) setTimeout(() => { u.onerror?.(); u.onend?.(); }, 0);
            };
            return true;
        })()`);
    const removeSpeech = (h) =>
        h.ev(`(() => {
            const s = window.speechSynthesis;
            const st = window.${SPEECH_KEY};
            if (s) { delete s.speak; delete s.cancel; delete s.getVoices; }
            if (st) window.SpeechSynthesisUtterance = st.utterance;
            delete window.${SPEECH_KEY};
            return true;
        })()`);
    const speech = (h) => h.ev(`(() => { const st = window.${SPEECH_KEY}; return st ? { spoken: st.spoken, events: st.events } : null; })()`);
    const clearSpeech = (h) => h.ev(`(() => { const st = window.${SPEECH_KEY}; if (st) { st.spoken.length = 0; st.events.length = 0; } return true; })()`);
    // the voices the page lists, until the tab is mounted again (a voice list is read when the tab mounts)
    const setVoices = (h, list) => h.ev(`(() => { window.speechSynthesis.getVoices = () => ${JSON.stringify(list)}; return true; })()`);

    // --- the page ---------------------------------------------------------------------------------------------------------

    // the Read tab's atoms as a fresh visit finds them, and no voice reading
    const resetRead = (h) =>
        AC.agentPage(
            h,
            `const R = await mod("app/view/study/studyreadstore.ts");
            const L = await mod("app/view/study/studylistenstore.ts");
            L.stopListening();
            globalStore.set(R.studyReadAtom, null);
            globalStore.set(R.studyReadLoadErrorAtom, null);
            globalStore.set(R.studyReadAtAtom, {});
            globalStore.set(R.studyReadAgainAtom, {});
            globalStore.set(R.studyReadDraftAtom, {});
            globalStore.set(R.studyReadBusyAtom, null);
            globalStore.set(R.studyReadCheckErrorAtom, null);
            return true;`
        );
    const openTab = (h, tab) =>
        AC.agentPage(
            h,
            `const SS = await mod("app/view/study/studysurfacestore.ts");
            SS.openStudyTab(${JSON.stringify(tab)});
            return true;`
        );
    // the place in the text and the summary typed, as the store keeps them
    const setPlace = (h, at) =>
        AC.agentPage(
            h,
            `const R = await mod("app/view/study/studyreadstore.ts");
            globalStore.set(R.studyReadAtAtom, { ${JSON.stringify(DATE)}: ${at} });
            return true;`
        );
    const setDraft = (h, text) =>
        AC.agentPage(
            h,
            `const R = await mod("app/view/study/studyreadstore.ts");
            globalStore.set(R.studyReadDraftAtom, { ${JSON.stringify(DATE)}: ${JSON.stringify(text)} });
            return true;`
        );
    const readNow = (h) => h.ev(READ_READ);
    const statesOf = (st) => st.blocks.map((b) => b.state);
    // the surface's tab strip, with the mouse
    const clickTab = (h, tab) => click(h, `document.querySelector('[data-study-tab-btn="${tab}"]')`);

    function lifecycle() {
        return {
            async arrange(h) {
                const ctx = {};
                try {
                    await installMock(h);
                    if (!(await installSpeech(h))) throw new Error("this page has no speechSynthesis");
                    await resetRead(h);
                    await openTab(h, "read");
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
                        console.error(`study-read teardown: ${what} failed: ${e?.message ?? e}`);
                    }
                };
                await step("reset the Read tab", () => resetRead(h));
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

    // --- study-read ---------------------------------------------------------------------------------------------------------

    const readScenario = {
        name: "study-read",
        surface: "study",
        ...lifecycle(),

        async assert(h, ctx) {
            const steps = [];
            const { rec, run } = makeRun(steps);
            if (ctx.arrangeError != null) {
                rec("0. the RPC mock", false, ctx.arrangeError);
                return steps;
            }
            const until = (expr, ms = SHORT_MS) => polishWaitFor(h, expr, ms);
            const drawn = await until(`!!document.querySelector("[data-study-read-none], [data-study-read]")`, WAIT_MS);
            await polishNap(400);

            // 1. a day with nothing to read
            await run("1. nothing to read", async (name) => {
                const st = await readNow(h);
                await shot(h, "1-none");
                rec(
                    `${name}: a day with no text says "${NONE_LINE}" and draws no part, under the header line "${HEADER_LINE}" on the Read tab`,
                    drawn &&
                        st.tab === "read" &&
                        st.header === HEADER_LINE &&
                        st.none === NONE_LINE &&
                        st.up === false &&
                        st.blocks.length === 0,
                    st
                );
            });

            // 2. a read of four parts: the first, alone
            await run("2. a read of four parts", async (name) => {
                await setRead(h, READ);
                await until(`!!document.querySelector("[data-study-read-block]")`);
                await polishNap(400);
                const st = await readNow(h);
                await shot(h, "2-read");
                const [b0] = st.blocks;
                rec(
                    `${name}: the header reads "A reply in arcterm, from yesterday" over "340 words · about 4 min"; only part 0 is drawn, current, text in the primary tone with an accent rule on its left; "3 more parts" stands for the rest; Next is there, Back is off and Listen is on and not pressed`,
                    st.stage === "reading" &&
                        st.title === "A reply in arcterm, from yesterday" &&
                        st.meta === "340 words · about 4 min" &&
                        st.blocks.length === 1 &&
                        b0.i === 0 &&
                        b0.state === "current" &&
                        b0.text === BLOCKS[0] &&
                        b0.rule !== "rgba(0, 0, 0, 0)" &&
                        st.ahead === "3 more parts" &&
                        st.next?.text === "Next" &&
                        st.back?.disabled === true &&
                        st.listen?.text === "Listen" &&
                        st.listen.disabled === false &&
                        st.listen.pressed === "false" &&
                        st.none == null &&
                        st.summary === false,
                    st
                );
            });

            // 3. the keys: Enter and j go on, k goes back
            await run("3. keys", async (name) => {
                await pressEnter(h);
                const afterEnter = await readNow(h);
                await pressLetter(h, "j");
                const afterJ = await readNow(h);
                await shot(h, "3-third");
                await pressLetter(h, "k");
                const afterK = await readNow(h);
                const [done, current] = afterJ.blocks.length === 3 ? [afterJ.blocks[0], afterJ.blocks[2]] : [null, null];
                rec(
                    `${name}: Enter makes part 0 done and part 1 current ("2 more parts"); j makes two parts done and the third current ("1 more part"), the done ones in a quieter tone with no accent rule and the current one in the primary tone with it; k goes back to the second, and the third is no longer drawn`,
                    JSON.stringify(statesOf(afterEnter)) === JSON.stringify(["done", "current"]) &&
                        afterEnter.ahead === "2 more parts" &&
                        afterEnter.back?.disabled === false &&
                        JSON.stringify(statesOf(afterJ)) === JSON.stringify(["done", "done", "current"]) &&
                        afterJ.ahead === "1 more part" &&
                        done != null &&
                        done.color !== current.color &&
                        done.rule === "rgba(0, 0, 0, 0)" &&
                        current.rule !== "rgba(0, 0, 0, 0)" &&
                        JSON.stringify(statesOf(afterK)) === JSON.stringify(["done", "current"]) &&
                        afterK.blocks[1].i === 1 &&
                        afterK.ahead === "2 more parts",
                    { afterEnter: statesOf(afterEnter), afterJ, afterK: statesOf(afterK), ahead: afterK.ahead }
                );
            });

            // 4. Listen reads the part on show, at rate 0.9; Next cuts it off
            await run("4. listen", async (name) => {
                const before = await readNow(h);
                const text = before.blocks[1].text;
                await clearSpeech(h);
                await pressLetter(h, "l");
                const playing = await readNow(h);
                const said = await speech(h);
                await shot(h, "4-listen");
                await pressLetter(h, "l");
                const stopped = await readNow(h);
                const afterStop = await speech(h);
                // Next, with the voice on: the cut is recorded
                await pressLetter(h, "l");
                await clearSpeech(h);
                await pressLetter(h, "j");
                const afterNext = await speech(h);
                const moved = await readNow(h);
                await pressLetter(h, "k");
                rec(
                    `${name}: l speaks the second part, as one utterance of its own text at rate 0.9, and the button reads Stop (pressed); l again cuts it off and the button reads Listen; with the voice on, Next (j) records a cancel and the button reads Listen again on the third part`,
                    said?.spoken.length === 1 &&
                        said.spoken[0].text === text &&
                        said.spoken[0].rate === 0.9 &&
                        playing.listen?.text === "Stop" &&
                        playing.listen.pressed === "true" &&
                        afterStop?.events.includes("cancel") &&
                        stopped.listen?.text === "Listen" &&
                        stopped.listen.pressed === "false" &&
                        afterNext?.events.includes("cancel") &&
                        afterNext.spoken.length === 0 &&
                        moved.blocks.length === 3 &&
                        moved.listen?.text === "Listen" &&
                        moved.listen.pressed === "false",
                    { text, said, afterStop, afterNext, playing: playing.listen, moved: moved.listen }
                );
            });

            // 5. the last Next: the summary step
            await run("5. summary step", async (name) => {
                // the place is the second part: Next with the mouse, twice, reaches the code part
                await click(h, `document.querySelector("[data-study-read-next]")`);
                await click(h, `document.querySelector("[data-study-read-next]")`);
                const code = await readNow(h);
                await clearSpeech(h);
                await pressLetter(h, "l");
                const afterL = await speech(h);
                await click(h, `document.querySelector("[data-study-read-next]")`);
                await until(`!!document.querySelector("[data-study-read-summary]")`);
                await polishNap(300);
                const st = await readNow(h);
                await typeInto(h, `document.querySelector("[data-study-read-answer]")`, "two words");
                const two = await readNow(h);
                await shot(h, "5-summary");
                await typeInto(h, `document.querySelector("[data-study-read-answer]")`, "this has three words");
                const three = await readNow(h);
                await typeInto(h, `document.querySelector("[data-study-read-answer]")`, Array(61).fill("word").join(" "));
                const many = await readNow(h);
                await typeInto(h, `document.querySelector("[data-study-read-answer]")`, Array(60).fill("word").join(" "));
                const sixty = await readNow(h);
                rec(
                    `${name}: the fourth part (a fenced command) is current with Listen off and a title saying why, and l says nothing; the last Next shows the summary step: "In one or two sentences: what was this about?", no part drawn, the box focused; Check stays off at two words with no line, comes on at three, and is off at 61 words with "${TOO_LONG}" (60 words is fine)`,
                    code.blocks.length === 4 &&
                        code.blocks[3].state === "current" &&
                        code.listen?.disabled === true &&
                        (code.listen.title ?? "") !== "" &&
                        afterL?.spoken.length === 0 &&
                        st.stage === "summary" &&
                        st.summary === true &&
                        st.blocks.length === 0 &&
                        st.answer?.focused === true &&
                        st.next == null &&
                        st.check?.text === "Check" &&
                        st.check.disabled === true &&
                        two.check?.disabled === true &&
                        two.refusal == null &&
                        three.check?.disabled === false &&
                        three.refusal == null &&
                        many.check?.disabled === true &&
                        many.refusal === TOO_LONG &&
                        sixty.check?.disabled === false &&
                        sixty.refusal == null,
                    { code: code.listen, afterL, st, two: two.check, three: three.check, many: { check: many.check, refusal: many.refusal }, sixty: sixty.check }
                );
            });

            // 6. Check: the busy line, then the result
            await run("6. check", async (name) => {
                await typeInto(h, `document.querySelector("[data-study-read-answer]")`, ANSWER);
                await clearMockCalls(h);
                const clicked = await click(h, `document.querySelector("[data-study-read-check]")`);
                const busy = await until(`!!document.querySelector("[data-study-read-busy]")`);
                const during = await readNow(h);
                await shot(h, "6-checking");
                await until(`!!document.querySelector("[data-study-read-result]")`, WAIT_MS);
                await polishNap(500);
                const st = await readNow(h);
                const calls = await mockCalls(h, "studyreadcheck");
                await shot(h, "6-result");
                await h.whatsnewShot("study-read", { selector: "[data-study-read]" }).catch((e) => console.log(`whatsnew shot study-read: ${e.message}`));
                rec(
                    `${name}: Check shows "Checking…" with the box off and Check busy; the call carries the read's date and the summary; the result then replaces the text and the box: "You got part of it." (data-got partly), "The main point:" and the main point, the missed line, one fix and a Read it again button`,
                    clicked &&
                        busy &&
                        during.busy === "Checking…" &&
                        during.answer?.disabled === true &&
                        during.check?.busy === "true" &&
                        calls.length === 1 &&
                        calls[0].date === DATE &&
                        calls[0].answer === ANSWER &&
                        st.stage === "result" &&
                        st.summary === false &&
                        st.blocks.length === 0 &&
                        st.result?.got === "partly" &&
                        st.result.first === "You got part of it." &&
                        st.result.text.includes("The main point:") &&
                        st.result.main === MAIN &&
                        st.result.missed === MISSED &&
                        st.result.fixes.length === 1 &&
                        st.result.fixes[0].includes("The text says that") &&
                        st.result.fixes[0].includes("The text says") &&
                        st.result.again === "Read it again" &&
                        st.busy == null,
                    { clicked, busy, during: { busy: during.busy, answer: during.answer, check: during.check }, calls, result: st.result, stage: st.stage }
                );
            });

            // 7. a failed check keeps the answer; Ctrl+Enter checks from the box
            await run("7. failed check", async (name) => {
                await resetRead(h);
                await setRead(h, READ);
                await setPlace(h, 4);
                await setDraft(h, ANSWER_2);
                await setMockFlags(h, { failCheck: true });
                await until(`!!document.querySelector("[data-study-read-answer]")`);
                await h.ev(`document.querySelector("[data-study-read-answer]")?.focus()`);
                await clearMockCalls(h);
                await pressCtrlEnter(h);
                const busy = await until(`!!document.querySelector("[data-study-read-busy]")`);
                await until(`!!document.querySelector("[data-study-read-error]")`, WAIT_MS);
                await polishNap(300);
                const st = await readNow(h);
                const calls = await mockCalls(h, "studyreadcheck");
                await shot(h, "7-failed");
                await setMockFlags(h, { failCheck: false });
                rec(
                    `${name}: Ctrl+Enter in the box sends the check; when the call fails the summary step stays with the answer kept (the box holds what was typed and is on again), the line "The check failed. Try again." shows, the busy line is gone and Check is on`,
                    busy &&
                        calls.length === 1 &&
                        calls[0].answer === ANSWER_2 &&
                        st.stage === "summary" &&
                        st.error === "The check failed. Try again." &&
                        st.answer?.value === ANSWER_2 &&
                        st.answer.disabled === false &&
                        st.busy == null &&
                        st.check?.disabled === false &&
                        st.result == null,
                    { busy, calls, error: st.error, answer: st.answer, check: st.check, stage: st.stage }
                );
            });

            // 8. w adds the selected word with its sentence
            await run("8. add a word", async (name) => {
                await setPlace(h, 1);
                await until(`document.querySelectorAll("[data-study-read-block]").length === 2`);
                await polishNap(300);
                await clearMockCalls(h);
                // with nothing selected the key does nothing
                await pressLetter(h, "w");
                const none = await mockCalls(h, "studywordadd");
                await h.ev(`(() => {
                    const el = document.querySelector('[data-study-read-block][data-state="current"] strong');
                    const r = document.createRange();
                    r.selectNodeContents(el);
                    const s = window.getSelection();
                    s.removeAllRanges();
                    s.addRange(r);
                    return s.toString();
                })()`);
                await pressLetter(h, "w");
                await polishNap(300);
                const calls = await mockCalls(h, "studywordadd");
                const st = await readNow(h);
                await shot(h, "8-word");
                rec(
                    `${name}: w with nothing selected sends nothing; with "flaky" selected in the second part it sends StudyWordAdd{word: "flaky", sentence: "${SENTENCE_OF_FLAKY}", source: "read"} and the selection goes`,
                    none.length === 0 &&
                        calls.length === 1 &&
                        calls[0].word === "flaky" &&
                        calls[0].sentence === SENTENCE_OF_FLAKY &&
                        calls[0].source === "read" &&
                        st.selectionCollapsed === true,
                    { none, calls, collapsed: st.selectionCollapsed }
                );
            });

            // 9. the place and the summary survive a switch of tab
            await run("9. the place", async (name) => {
                await pressLetter(h, "j");
                const at = await readNow(h);
                await clickTab(h, "overview");
                await until(`document.querySelector("[data-study-surface]")?.getAttribute("data-study-tab") === "overview"`);
                await clickTab(h, "read");
                await until(`!!document.querySelector("[data-study-read-block]")`);
                await polishNap(300);
                const back = await readNow(h);
                // on to the summary step, a few words typed, and away and back again
                await pressEnter(h);
                await pressEnter(h);
                await until(`!!document.querySelector("[data-study-read-answer]")`);
                await typeInto(h, `document.querySelector("[data-study-read-answer]")`, "Slow reading keeps the eye honest.");
                await clickTab(h, "overview");
                await until(`document.querySelector("[data-study-surface]")?.getAttribute("data-study-tab") === "overview"`);
                await clickTab(h, "read");
                await until(`!!document.querySelector("[data-study-read-answer]")`);
                await polishNap(300);
                const kept = await readNow(h);
                rec(
                    `${name}: from the third part, Overview and back shows the third part again (two done, one current); at the summary step a typed summary is still in the box after Overview and back`,
                    JSON.stringify(statesOf(at)) === JSON.stringify(["done", "done", "current"]) &&
                        JSON.stringify(statesOf(back)) === JSON.stringify(["done", "done", "current"]) &&
                        back.ahead === "1 more part" &&
                        kept.stage === "summary" &&
                        kept.answer?.value === "Slow reading keeps the eye honest.",
                    { at: statesOf(at), back: statesOf(back), ahead: back.ahead, kept: { stage: kept.stage, answer: kept.answer } }
                );
            });

            // 10. Read it again: the whole text, the result kept; a second check replaces it
            await run("10. read it again", async (name) => {
                await resetRead(h);
                // a read already checked, as wavesrv answers it (the stub's next verdict is the second one: the main point got)
                await setRead(h, { ...READ, answer: ANSWER, ...VERDICTS[0], done: true });
                await until(`!!document.querySelector("[data-study-read-again]")`);
                await polishNap(300);
                const before = await readNow(h);
                const clicked = await click(h, `document.querySelector("[data-study-read-again]")`);
                await until(`document.querySelectorAll("[data-study-read-block]").length === 4`);
                await polishNap(400);
                const again = await readNow(h);
                await shot(h, "10-again");
                // a second check, with Ctrl+Enter from the box
                await typeInto(h, `document.querySelector("[data-study-read-answer]")`, ANSWER_2);
                await clearMockCalls(h);
                await pressCtrlEnter(h);
                await until(`document.querySelector("[data-study-read-result]")?.getAttribute("data-got") === "yes"`, WAIT_MS);
                await polishNap(400);
                const second = await readNow(h);
                const calls = await mockCalls(h, "studyreadcheck");
                await shot(h, "10-second");
                const full = again.result?.firstColor;
                rec(
                    `${name}: a checked read shows its result (stage result); Read it again draws all four parts at full contrast (the colour of the result's first line, no accent rule, state all) with the result kept above them, no Next and no second Read it again, and the summary box under the text; a second check sends the new summary and its result ("You got the main point.", Nothing to fix) replaces the first, with no part drawn`,
                    before.stage === "result" &&
                        before.result?.again === "Read it again" &&
                        clicked &&
                        again.stage === "reading" &&
                        again.again === "true" &&
                        again.blocks.length === 4 &&
                        again.blocks.every((b) => b.state === "all" && b.color === full && b.rule === "rgba(0, 0, 0, 0)") &&
                        again.result?.got === "partly" &&
                        again.result.again == null &&
                        again.next == null &&
                        again.summary === true &&
                        again.ahead == null &&
                        calls.length === 1 &&
                        calls[0].answer === ANSWER_2 &&
                        second.stage === "result" &&
                        second.again == null &&
                        second.result?.got === "yes" &&
                        second.result.first === "You got the main point." &&
                        second.result.missed == null &&
                        second.result.nofix === true &&
                        second.blocks.length === 0,
                    { before: before.stage, clicked, again: { stage: again.stage, again: again.again, states: statesOf(again), result: again.result?.got, summary: again.summary }, calls, second: second.result }
                );
            });

            // 11. a read that fails on a fresh load: the failed line and Try again
            await run("11. a failing read", async (name) => {
                await openTab(h, "overview");
                await resetRead(h);
                await setMockFlags(h, { failRead: true, readDelay: 700 });
                await openTab(h, "read");
                const loading = await until(`!!document.querySelector("[data-study-read-loading]")`);
                const during = await readNow(h);
                await until(`!!document.querySelector("[data-study-read-failed]")`, WAIT_MS);
                await polishNap(300);
                const failed = await readNow(h);
                await shot(h, "11-failed");
                // the read is there for the next ask; the store is left alone, so Try again is what loads it
                await setMockFlags(h, { failRead: false, readDelay: 0 });
                await setMockRead(h, READ);
                const retried = await click(h, `document.querySelector("[data-study-read-retry]")`);
                await until(`!!document.querySelector("[data-study-read]")`, WAIT_MS);
                await polishNap(300);
                const after = await readNow(h);
                rec(
                    `${name}: while the first read is on its way the tab says "Getting today's read…"; when it fails it says "Could not get today's read: the read call failed." with Try again, and Try again loads the read (the first part, current)`,
                    loading &&
                        during.loading === "Getting today's read…" &&
                        failed.failed === "Could not get today's read: the read call failed." &&
                        failed.retry === "Try again" &&
                        failed.up === false &&
                        (retried || after.up) &&
                        after.up === true &&
                        after.failed == null &&
                        after.stage === "reading" &&
                        after.blocks.length >= 1,
                    { loading, during: during.loading, failed: failed.failed, retry: failed.retry, retried, after: { up: after.up, stage: after.stage, blocks: after.blocks.length } }
                );
            });

            // 12. no English voice: Listen is off with the reason
            await run("12. no english voice", async (name) => {
                await setPlace(h, 0);
                await setVoices(h, [{ lang: "vi-VN", name: "Stub Vietnamese", default: true, localService: true, voiceURI: "stub-vi" }]);
                // the voice list is read when the tab mounts
                await clickTab(h, "overview");
                await until(`document.querySelector("[data-study-surface]")?.getAttribute("data-study-tab") === "overview"`);
                await clickTab(h, "read");
                await until(`!!document.querySelector("[data-study-read-listen]")`);
                await polishNap(300);
                await clearSpeech(h);
                const st = await readNow(h);
                await pressLetter(h, "l");
                const afterL = await speech(h);
                const clicked = await click(h, `document.querySelector("[data-study-read-listen]")`);
                const afterClick = await speech(h);
                await shot(h, "12-no-voice");
                rec(
                    `${name}: with only a Vietnamese voice on the system Listen is off and its title says there is no English voice; l and a click on it say nothing`,
                    st.listen?.disabled === true &&
                        /English/.test(st.listen.title ?? "") &&
                        /voice/.test(st.listen.title ?? "") &&
                        afterL?.spoken.length === 0 &&
                        clicked &&
                        afterClick?.spoken.length === 0,
                    { listen: st.listen, afterL, afterClick }
                );
            });

            return steps;
        },
    };

    return [readScenario];
}
