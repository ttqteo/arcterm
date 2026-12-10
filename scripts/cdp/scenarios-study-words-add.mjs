// English study mode, five more features (docs/superpowers/specs/2026-12-10-study-five-features-design.md, decision 3): the
// Words tab's + Add word box. The scenario study-words-add:
//
//   1 the box: "+ Add word" at the top of the Words tab, above the search, with a word field, an optional sentence field and
//   an Add button, no refusal line. 2 add: a word and its sentence typed, Enter in the sentence field sends
//   StudyWordAdd{word, sentence, source: "hand"}; while the call is on its way the box is busy (the fields read-only, the
//   button disabled and saying Adding), and when it answers the toast says `Added “bottleneck” to your words. Its meaning
//   comes in a moment.`, the box is empty and the cursor is back in the word field. 3 already there: a word the notebook
//   holds is answered `existed`, and the toast says it is already in the words (no word is added twice); the call carries no
//   sentence when none was typed. 4 refused: seven words, and an empty box, show "Pick a word or a short phrase (6 words at
//   most)" under the box and send nothing (no call, no toast), what was typed stays, and typing again takes the line away.
//   5 the row: once the fill has come in (a `words` event in the app; here the stub's data changes and the notebook is read
//   again), the word's row in the list draws its definition and "≈ close word" first and the Vietnamese small under them,
//   while a word with no definition yet keeps its Vietnamese.
//
// The study RPCs are stubbed in the page, as scenarios-study-surface.mjs does with installMock: window.__studyWordsAddMock
// answers studystate, studywords and studywordadd from its own data and records the calls it was given; no real agent runs
// and no model is called. Every other call goes on to whatever client was installed before. Keys, typing and clicks are
// real CDP input events.

import * as AC from "./agent-page-fixtures.mjs";

const WAIT_MS = 15000;
const SHORT_MS = 5000;
const MOCK_KEY = "__studyWordsAddMock";
const DAY = 86_400_000;
const HOUR = 3_600_000;
// how long the stubbed StudyWordAdd takes, long enough to read the busy state
const ADD_MS = 900;

const REFUSAL = "Pick a word or a short phrase (6 words at most)";
const SENTENCE = "The database is the bottleneck in our checkout flow.";
const FILL = {
    def: "the one slow part that slows down the whole system",
    syn: "choke point",
    vi: "nút thắt cổ chai",
    pos: "n",
    ipa: "ˈbɒt.l.nek",
};

// the notebook the stub starts with: flaky has its definition, the others none yet (an old notebook before the backfill)
const NOTEBOOK = [
    {
        word: "flaky",
        def: "a test that sometimes passes and sometimes fails for no clear reason",
        syn: "unreliable",
        vi: "không ổn định",
        pos: "adj",
        sentence: "The Windows test is flaky: it fails about once in ten runs.",
        source: "reply",
        addedAgo: 10 * DAY,
        dueIn: -DAY,
        interval: 1,
        strength: 1,
        reps: 1,
    },
    {
        word: "strip",
        vi: "bỏ bớt",
        pos: "v",
        sentence: "Do you want to keep them, or should I strip them?",
        source: "reply",
        addedAgo: 9 * DAY,
        dueIn: -2 * HOUR,
        interval: 0,
        strength: 0,
        reps: 2,
    },
    {
        word: "heads-up",
        vi: "báo trước",
        pos: "n",
        sentence: "Heads-up: the installer is 3 MB bigger.",
        source: "paste",
        addedAgo: 8 * DAY,
        dueIn: 4 * DAY,
        interval: 4,
        strength: 2,
        reps: 3,
    },
].map((w) => ({ tags: [], also: "", ipa: "", lapses: 0, ...w }));

const SURF = `document.querySelector("[data-study-surface]")`;
const FLAT = `((el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim())`;

// the Add word box as drawn: null while it is not on screen
const ADD_READ = `(() => {
    const flat = ${FLAT};
    const s = ${SURF};
    const box = s?.querySelector("[data-study-add]");
    if (!box) return null;
    const field = (sel) => {
        const el = box.querySelector(sel);
        return el ? { value: el.value, placeholder: el.placeholder, readOnly: el.readOnly, focused: document.activeElement === el } : null;
    };
    const submit = box.querySelector("[data-study-add-submit]");
    const list = s.querySelector("[data-study-list]");
    return {
        state: box.getAttribute("data-study-add-state"),
        title: flat(box.querySelector("[data-study-add-title]")),
        word: field("[data-study-add-word]"),
        sentence: field("[data-study-add-sentence]"),
        submit: submit ? { text: flat(submit), disabled: submit.disabled } : null,
        line: box.querySelector("[data-study-add-line]") ? flat(box.querySelector("[data-study-add-line]")) : null,
        first: list?.firstElementChild === box,
        aboveSearch: !!list?.querySelector("[data-study-search]") && box.compareDocumentPosition(list.querySelector("[data-study-search]")) === Node.DOCUMENT_POSITION_FOLLOWING,
    };
})()`;

// the toasts on screen, and the rows of the list
const TOASTS_READ = `[...document.querySelectorAll("[data-notification-toast]")].map(${FLAT})`;
const ROWS_READ = `(() => {
    const flat = ${FLAT};
    return [...(${SURF}?.querySelectorAll("[data-study-row]") ?? [])].map((r) => ({
        word: r.getAttribute("data-study-row"),
        meaning: r.querySelector("[data-study-row-meaning]") ? flat(r.querySelector("[data-study-row-meaning]")) : null,
        syn: r.querySelector("[data-study-row-syn]") ? flat(r.querySelector("[data-study-row-syn]")) : null,
        vi: r.querySelector("[data-study-row-vi]") ? flat(r.querySelector("[data-study-row-vi]")) : null,
    }));
})()`;

const sameCall = (got, want) => JSON.stringify(Object.entries(got ?? {}).sort()) === JSON.stringify(Object.entries(want).sort());

export default function (kit) {
    const { polishWaitFor, polishNap } = kit;

    // --- input ----------------------------------------------------------------------------------------------------------

    // a key as the keyboard sends it; `text` is given for the keys that type
    async function key(h, k, code, vk, text) {
        await h.cdp("Input.dispatchKeyEvent", { type: "keyDown", key: k, code, windowsVirtualKeyCode: vk, ...(text ? { text } : {}) });
        await h.cdp("Input.dispatchKeyEvent", { type: "keyUp", key: k, code, windowsVirtualKeyCode: vk });
        await polishNap(250);
    }
    const pressEnter = (h) => key(h, "Enter", "Enter", 13, "\r");

    // typed into the field `expr` evaluates to: it takes the cursor, then the text goes in as typing does
    async function typeInto(h, expr, text) {
        await h.ev(`${expr}?.focus()`);
        await h.cdp("Input.insertText", { text });
        await polishNap(250);
    }
    // a field emptied as a person selecting it all and deleting would: the value set through the native setter and an input
    // event, so the controlled field hears it
    const clearField = (h, expr) =>
        h.ev(`(() => {
            const el = ${expr};
            if (!el) return false;
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, "");
            el.dispatchEvent(new Event("input", { bubbles: true }));
            return true;
        })()`);

    async function shot(h, name) {
        try {
            await h.shot(`cdp-shots/study-words-add-${name}.png`);
        } catch (e) {
            console.error(`study-words-add: the shot ${name} failed: ${e?.message ?? e}`);
        }
    }

    const wordField = `${SURF}?.querySelector("[data-study-add-word]")`;
    const sentenceField = `${SURF}?.querySelector("[data-study-add-sentence]")`;

    // --- the RPC mock ---------------------------------------------------------------------------------------------------

    // Stands in for wavesrv on the three study commands the Words tab reads and writes. StudyWordAdd answers after ADD_MS:
    // a word the notebook holds (whatever its case) comes back `existed` and changes nothing; any other is saved as wavesrv
    // saves one, with the tag "you added", due tomorrow and no definition yet (the fill comes later). The calls are recorded
    // in .calls. Every other call goes on to whatever client was installed before.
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
                api, prev, calls: [],
                data: {
                    state: { englishonly: true, level: "Medium", levelsince: now0 - 7 * ${DAY}, offdays: 0, nudge: false, todaydone: 3, due: 0, words: 0, notesdir: "" },
                    words: { words, mistakes: [] },
                },
            };
            const stateNow = () => {
                const ws = m.data.words.words;
                return { ...m.data.state, words: ws.length, due: ws.filter((x) => !x.waiting && x.due <= Date.now()).length };
            };
            api.setMockRpcClient({
                mockWshRpcCall(client, command, data, opts) {
                    switch (command) {
                        case "studystate":
                            return Promise.resolve(copy(stateNow()));
                        case "studywords":
                            return Promise.resolve(copy(m.data.words));
                        case "studywordadd": {
                            m.calls.push({ command, data });
                            return new Promise((resolve) => {
                                setTimeout(() => {
                                    const ws = m.data.words.words;
                                    const key = String(data?.word ?? "").trim().toLowerCase();
                                    const hit = ws.find((x) => x.word.toLowerCase() === key);
                                    if (hit) {
                                        resolve({ word: copy(hit), existed: true });
                                        return;
                                    }
                                    const t = Date.now();
                                    const entry = { word: String(data.word).trim(), sentence: data.sentence ?? "", source: data.source, tags: ["you added"], added: t, due: t + ${DAY}, interval: 0, strength: 0, reps: 0, lapses: 0 };
                                    ws.push(entry);
                                    resolve({ word: copy(entry) });
                                }, ${ADD_MS});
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
    // the stores read the stub's data again: what a `study:changed` event does
    const reread = (h) =>
        AC.agentPage(
            h,
            `const S = await mod("app/view/study/studystore.ts");
            const R = await mod("app/view/study/studyrailstore.ts");
            await Promise.all([S.loadStudyState(), R.loadStudyWords()]);
            return true;`
        );
    // what wavesrv's background fill does once the model answers: the word gets its meaning
    const fillWord = (h, word, fill) =>
        AC.agentPage(
            h,
            `const w = window.${MOCK_KEY}.data.words.words.find((x) => x.word === ${JSON.stringify(word)});
            if (!w) return false;
            Object.assign(w, ${JSON.stringify(fill)});
            const R = await mod("app/view/study/studyrailstore.ts");
            await R.loadStudyWords();
            return true;`
        );
    // no toast left from an earlier step
    const clearToasts = (h) =>
        AC.agentPage(
            h,
            `const N = await mod("app/cockpit/notificationstore.ts");
            globalStore.set(N.toastsAtom, []);
            return true;`
        );
    // the surface as a fresh visit finds it: Words, the search and filter cleared
    const resetSurface = (h, tab) =>
        AC.agentPage(
            h,
            `const SS = await mod("app/view/study/studysurfacestore.ts");
            const U = await mod("app/view/study/studyuseit.ts");
            U.closeUseIt();
            globalStore.set(SS.studyWordFilterAtom, "all");
            globalStore.set(SS.studyWordQueryAtom, "");
            SS.openStudyTab(${JSON.stringify(tab)});
            return true;`
        );

    // --- study-words-add ------------------------------------------------------------------------------------------------

    const wordsAdd = {
        name: "study-words-add",
        surface: "study",

        async arrange(h) {
            const ctx = {};
            try {
                await installMock(h);
                await resetSurface(h, "words");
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
                    console.error(`study-words-add teardown: ${what} failed: ${e?.message ?? e}`);
                }
            };
            await step("clear the toasts", () => clearToasts(h));
            await step("reset the surface", () => resetSurface(h, "overview"));
            await step("remove the RPC mock", () => removeMock(h));
            await step("go home", () => h.goto("cockpit"));
        },

        async assert(h, ctx) {
            const steps = [];
            const rec = (step, ok, detail) => steps.push({ step, ok: ok === true, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
            // a step that throws is a failed step, not the end of the run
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
            const until = (expr, ms = SHORT_MS) => polishWaitFor(h, expr, ms);
            const read = () => h.ev(ADD_READ);
            await until(`!!document.querySelector("[data-study-add]")`, WAIT_MS);
            await polishNap(400);

            // 1. the box, at the top of the Words tab
            await run("1. the box", async (name) => {
                const box = await read();
                const rows = await h.ev(ROWS_READ);
                await shot(h, "1-box");
                rec(
                    `${name}: "+ Add word" is the first thing in the Words list, above the search: a word field ("A word or a short phrase"), a sentence field ("The sentence you read it in (optional)"), both empty, and an Add button that can be pressed; no refusal line; the list below holds the 3 words`,
                    box?.state === "idle" &&
                        box.title === "+ Add word" &&
                        box.first === true &&
                        box.aboveSearch === true &&
                        box.word?.placeholder === "A word or a short phrase" &&
                        box.word.value === "" &&
                        box.word.readOnly === false &&
                        box.sentence?.placeholder === "The sentence you read it in (optional)" &&
                        box.sentence.value === "" &&
                        box.submit?.text === "Add" &&
                        box.submit.disabled === false &&
                        box.line === null &&
                        rows.length === 3,
                    { box, rows: rows.map((r) => r.word) }
                );
            });

            // 2. a word and its sentence, Enter: sent as `hand`, busy meanwhile, the added toast
            await run("2. add", async (name) => {
                await clearMockCalls(h);
                await clearToasts(h);
                await typeInto(h, wordField, "bottleneck");
                await typeInto(h, sentenceField, SENTENCE);
                const typed = await read();
                await pressEnter(h);
                const busy = await read();
                await until(`${SURF}?.querySelector("[data-study-add]")?.getAttribute("data-study-add-state") === "idle"`, WAIT_MS);
                await polishNap(300);
                const after = await read();
                const calls = await mockCalls(h, "studywordadd");
                const toasts = await h.ev(TOASTS_READ);
                await reread(h);
                await until(`[...(${SURF}?.querySelectorAll("[data-study-row]") ?? [])].length === 4`, WAIT_MS);
                const rows = await h.ev(ROWS_READ);
                rec(
                    `${name}: "bottleneck" and its sentence typed, Enter in the sentence field sends one StudyWordAdd{word: bottleneck, sentence: "${SENTENCE}", source: hand}; while it is on its way the box is busy (both fields read-only, the button disabled and reading Adding); the toast reads "Added “bottleneck” to your words. Its meaning comes in a moment.", the box is empty again with the cursor back in the word field, and the notebook holds 4 words`,
                    typed?.word?.value === "bottleneck" &&
                        typed.sentence?.value === SENTENCE &&
                        busy?.state === "busy" &&
                        busy.word?.readOnly === true &&
                        busy.sentence?.readOnly === true &&
                        busy.submit?.disabled === true &&
                        busy.submit.text === "Adding" &&
                        calls.length === 1 &&
                        sameCall(calls[0], { word: "bottleneck", sentence: SENTENCE, source: "hand" }) &&
                        toasts.some((t) => t.includes("Added “bottleneck” to your words. Its meaning comes in a moment.")) &&
                        after?.state === "idle" &&
                        after.word?.value === "" &&
                        after.sentence?.value === "" &&
                        after.word.focused === true &&
                        after.line === null &&
                        rows.length === 4 &&
                        rows.some((r) => r.word === "bottleneck"),
                    { typed, busy, after, calls, toasts, rows: rows.map((r) => r.word) }
                );
            });

            // 3. a word the notebook holds: told it is there, nothing added
            await run("3. already there", async (name) => {
                await clearMockCalls(h);
                await clearToasts(h);
                await typeInto(h, wordField, "flaky");
                await pressEnter(h);
                await until(`${SURF}?.querySelector("[data-study-add]")?.getAttribute("data-study-add-state") === "idle"`, WAIT_MS);
                await polishNap(300);
                const after = await read();
                const calls = await mockCalls(h, "studywordadd");
                const toasts = await h.ev(TOASTS_READ);
                await reread(h);
                const rows = await h.ev(ROWS_READ);
                rec(
                    `${name}: Enter on "flaky", a word the notebook holds, sends StudyWordAdd{word: flaky, source: hand} with no sentence (none was typed) and the toast reads "“flaky” is already in your words."; there is no "Added" toast, the box is empty again and the notebook still holds 4 words`,
                    calls.length === 1 &&
                        sameCall(calls[0], { word: "flaky", source: "hand" }) &&
                        toasts.some((t) => t.includes("“flaky” is already in your words.")) &&
                        !toasts.some((t) => t.includes("Added")) &&
                        after?.word?.value === "" &&
                        after.state === "idle" &&
                        rows.length === 4,
                    { calls, toasts, after, rows: rows.map((r) => r.word) }
                );
            });

            // 4. too long, or empty: the line under the box and no call
            await run("4. refused", async (name) => {
                await clearMockCalls(h);
                await clearToasts(h);
                const seven = "one two three four five six seven";
                await typeInto(h, wordField, seven);
                await pressEnter(h);
                const refused = await read();
                await shot(h, "4-refused");
                const callsSeven = await mockCalls(h, "studywordadd");
                const toastsSeven = await h.ev(TOASTS_READ);
                // typing again takes the line away
                await typeInto(h, wordField, " x");
                const typedAgain = await read();
                await clearField(h, wordField);
                await polishNap(250);
                await pressEnter(h);
                const empty = await read();
                const callsEmpty = await mockCalls(h, "studywordadd");
                rec(
                    `${name}: seven words in the word field and Enter show "${REFUSAL}" under the box, send nothing and show no toast, and what was typed stays; typing one more character takes the line away; an empty box and Enter show the same line and send nothing`,
                    refused?.line === REFUSAL &&
                        refused.word?.value === seven &&
                        refused.state === "idle" &&
                        callsSeven.length === 0 &&
                        toastsSeven.length === 0 &&
                        typedAgain?.line === null &&
                        typedAgain.word?.value === `${seven} x` &&
                        empty?.line === REFUSAL &&
                        empty.word?.value === "" &&
                        callsEmpty.length === 0,
                    { refused, callsSeven, toastsSeven, typedAgain, empty, callsEmpty }
                );
            });

            // 5. the word's row once its meaning has been filled in
            await run("5. the row", async (name) => {
                // the refusal line step 4 left under the box goes with a keystroke, so the shot shows the row alone
                await typeInto(h, wordField, "x");
                await clearField(h, wordField);
                await h.ev(`document.activeElement?.blur?.()`);
                await fillWord(h, "bottleneck", FILL);
                await until(`[...(${SURF}?.querySelectorAll("[data-study-row]") ?? [])].some((r) => r.getAttribute("data-study-row") === "bottleneck" && r.querySelector("[data-study-row-vi]"))`, WAIT_MS);
                await polishNap(300);
                await shot(h, "5-row-with-definition");
                // What's new's picture of this feature (CHANGELOG's big line)
                await h.whatsnewShot("study-add-word", { selector: "[data-study-surface]", version: "1.18.0", align: "top" }).catch((e) => console.log(`whatsnew shot study-add-word: ${e.message}`));
                const rows = await h.ev(ROWS_READ);
                const byWord = Object.fromEntries(rows.map((r) => [r.word, r]));
                rec(
                    `${name}: once the meaning is filled in, the bottleneck row draws "${FILL.def}" and "≈ ${FILL.syn}" first and "${FILL.vi}" small under them; flaky, which had its definition already, does the same; strip, with none yet, keeps its Vietnamese "bỏ bớt" alone`,
                    byWord.bottleneck?.meaning === `${FILL.def} ≈ ${FILL.syn}` &&
                        byWord.bottleneck.syn === `≈ ${FILL.syn}` &&
                        byWord.bottleneck.vi === FILL.vi &&
                        byWord.flaky?.syn === "≈ unreliable" &&
                        byWord.flaky.vi === "không ổn định" &&
                        byWord.strip?.meaning === "bỏ bớt" &&
                        byWord.strip.syn === null &&
                        byWord.strip.vi === null,
                    { bottleneck: byWord.bottleneck, flaky: byWord.flaky, strip: byWord.strip }
                );
            });

            return steps;
        },
    };

    return [wordsAdd];
}
