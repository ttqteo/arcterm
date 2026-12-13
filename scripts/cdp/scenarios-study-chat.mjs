// English study mode (docs/superpowers/specs/2026-12-09-english-study-mode-design.md): Chat's correction box under a
// message, the Reading card, the folded In short / Tóm tắt tiếng Việt rows under a reply and the toggle lines. The
// scenario study-chat shows the board Chat.dc.html (items 1-7) and the thin line of Toggle.dc.html, in these steps:
//
//   fix, good, vietnamese  the box under a message of yours: Better / Fix / Also, Good / Also, In EN / Also
//   checking               a pending note draws the muted `Checking your English`; the note landing takes the line away
//   reading                a message holding a long paste: the Reading card with its words and its two folded rows
//   reply folded           the two rows under a reply, closed
//   vi open, short open    pressing a row opens its text, and StudyCount reaches wavesrv with the session and the key
//   mark, off mark         the toggle lines over the first study message and over the first message sent with it off
//   failed                 a note that failed draws nothing under its message, and no muted line
//   remount                the conversation mounted anew draws the notes again, read from StudyNotesCommand
//   fix tips               under a fix, a whole tip line (tip: full), a `tip` chip that unfolds on a click (chip), nothing for
//                          a fix of kind other and for an old note's fixes, which carry no tip
//   say                    a Say row under Better: “gộp 2 hàm lại” → “merge the two functions”
//   reading tip            the Reading card's tip, its sentence with the subject and the verb in bold
//   more                   `More` under a fix lands on the Study surface's Tips tab with the tip asked for
//   listen                 Listen under a reply reads its text blocks aloud, one utterance at a time at rate 0.9, tinting the
//                          block being read (`data-study-speaking`) and skipping the code block between two paragraphs; Stop
//                          cancels the voice and takes the tint away
//
// A fixture Claude agent over a real tab and a written transcript, as scenarios-chat-suggest-card.mjs makes them; no real
// agent is launched and no model is called. The study RPCs (StudyNotes, StudyNoteAsk, StudyCount) are stubbed in the page
// through the RPC mock client, which records what it was given and passes every other call on. A note's key is the app's
// own studyKey of its message, so the step also shows that Chat finds a note by the key it makes itself. Clicks are real
// CDP input events. The listen step stubs window.speechSynthesis (speak and cancel record, getVoices lists none), so
// nothing is read aloud on the machine, and the step fires each utterance's `onend` itself.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";

const WAIT_MS = 15000;
const PROJECT = "verify-study-chat";
const SESSION = "study-chat-session";
const MOCK_KEY = "__studyChatFx";

// --- the conversation: what you typed, what the agent answered, and the note each has -----------------------------------

const U1 = "can you check why the build is fail on windows, i think zig is not found";
const A1 =
    "The Windows build fails because zig is not on PATH in a new shell. I added the zig folder to the Taskfile, and the build passes now.\n\nOne thing to check: the installer is about 3 MB bigger, because the new step also packs the debug symbols. Do you want to keep them, or should I strip them?";
const U2 = "Let's roll back the last commit and try again.";
const A2 = "Done. The last commit is rolled back.";
const U3 = "ok merge vào main đi, nhớ chạy test trước";
const A3 = "Merged into main after the tests passed.";
const U4 = "what happen if we keep the old cache for one more release?";
const A4 = "Nothing breaks. The old entries stay until they expire.";
const PASTE =
    "Cache invalidation is one of the two hard things in computer science. When a write lands, stale entries can linger until their TTL expires, and a reader may keep seeing the old value for minutes. A write-through cache avoids this by updating the cache and the store together, at the cost of slower writes. Most teams start with a short TTL and move to explicit invalidation only when a stale read becomes a real problem for their users, because every extra rule is one more place for a bug to hide.";
const U5 = `đọc bài này rồi cho tôi biết mình có cần đổi cách cache không\n\n<pasted_content from="chat">\n${PASTE}\n</pasted_content>`;
const A5 = "You do not need to change it now. Add a short TTL later if stale reads hurt.";
const U8 = "i fixed bug in parser yesterday and two test fail";
const A8 = "Thanks. The parser fix is in, and I will look at the two failing tests.";
const U9 = "Please clean up this function, ý là gộp 2 hàm lại";
const A9 = "Done. The two functions are merged into one.";
const U6 = "this message will have a failed note";
const A6 = "Understood.";
const U7 = "ok ship it, i stop the english check for now";
const A7 = "Shipped.";
// the reply Listen reads: two paragraphs with a fenced code block between them (read aloud: the two paragraphs, in order,
// and not the code), and the summaries that give it its row. No path or link in the paragraphs, so what is spoken is what is written.
const U10 = "how long does the cache keep an answer, and how do I refresh it?";
const L_P1 = "The cache keeps the last answer for one minute, so a second request returns at once.";
const L_CODE = "curl -X POST localhost:8080/refresh";
const L_P2 = "If the answer changes sooner, send the refresh call and the next request reads fresh data.";
const A10 = `${L_P1}\n\n\`\`\`sh\n${L_CODE}\n\`\`\`\n\n${L_P2}`;
const L_SHORT = "The cache holds an answer for a minute. Refresh it to read new data sooner.";
const L_VI = "Cache giữ câu trả lời một phút; gọi refresh để đọc dữ liệu mới sớm hơn.";
const SPEECH_KEY = "__studyChatSpeech";

const SHORT = "Zig was missing. Now the build works. The installer is 3 MB bigger. Keep the extra files or remove them?";
const VI =
    "Build Windows lỗi vì shell mới không thấy zig; agent đã thêm zig vào Taskfile và build chạy được. Installer nặng thêm khoảng 3 MB vì có debug symbols: agent hỏi bạn giữ hay bỏ.";
const U1_BETTER = "Can you check why the Windows build is failing? I think it can't find zig.";
const U1_WHY = 'Sau "is" dùng V-ing cho việc đang xảy ra';
const OWN = "Read this and tell me if we need to change how we cache.";
const WORDS = ["invalidation", "stale", "linger", "write-through"];
// the long sentence of the paste the Reading tip points at (copied from PASTE), with the subject and verb it names
const LONG_SENTENCE =
    "Most teams start with a short TTL and move to explicit invalidation only when a stale read becomes a real problem for their users, because every extra rule is one more place for a bug to hide.";
const LONG_SUBJECT = "Most teams";
const LONG_VERB = "start";

// the tips the steps look for, as studytips.ts words them: the first words of each summary are enough to tell them apart
const TIP_ARTICLE = "Danh từ đếm được số ít cần a hoặc the";
const TIP_PLURAL = "Nhiều hơn một thì danh từ thêm -s";
const TIP_LONG = "Câu dài thì tìm chủ ngữ và động từ chính";
const SAY_VI = "gộp 2 hàm lại";
const SAY_EN = "merge the two functions";

// each message with the note the stub answers it with (kind, state and so on as wavesrv would store it)
const DEFS = [
    {
        text: U1,
        note: {
            kind: "user",
            state: "done",
            mark: "on:Easy",
            verdict: "fix",
            better: U1_BETTER,
            fixes: [
                { wrong: "is fail", right: "is failing", why: `${U1_WHY}; "fail" là động từ.`, kind: "is + verb" },
                { wrong: "zig is not found", right: "it can't find zig", why: "Câu chủ động nghe tự nhiên hơn.", kind: "passive" },
            ],
            also: "Any idea why the Windows build keeps failing? Looks like zig isn't on PATH.",
        },
    },
    { text: A1, note: { kind: "reply", state: "done", short: SHORT, vi: VI } },
    {
        text: U2,
        note: {
            kind: "user",
            state: "done",
            verdict: "good",
            good: '"Roll back" is exactly the phrasal verb devs use here.',
            also: "Let's revert the last commit and retry.",
        },
    },
    {
        text: U3,
        note: {
            kind: "user",
            state: "done",
            verdict: "vi",
            inen: "OK, go ahead and merge it into main. Run the tests first.",
            also: "Ship it to main, but make sure the tests pass first.",
        },
    },
    {
        text: U5,
        note: {
            kind: "reading",
            state: "done",
            own: OWN,
            words: WORDS.map((word) => ({ word, source: "paste" })),
            short: "Caches go stale. A short TTL is the simple fix.",
            vi: "Cache có thể cũ; TTL ngắn là cách sửa đơn giản.",
            tip: { id: "read-long-sentence", sentence: LONG_SENTENCE, subject: LONG_SUBJECT, verb: LONG_VERB },
        },
    },
    // three fixes: the first kind's tip shows as a whole line, the second's as a chip, and a fix of kind other has none
    {
        text: U8,
        note: {
            kind: "user",
            state: "done",
            verdict: "fix",
            better: "I fixed a bug in the parser yesterday, and two tests fail.",
            fixes: [
                { wrong: "fixed bug in parser", right: "fixed a bug in the parser", why: "Thiếu a và the trước danh từ số ít.", kind: "article", tip: "full" },
                { wrong: "two test fail", right: "two tests fail", why: "Sau two phải thêm s.", kind: "plural", tip: "chip" },
                { wrong: "i fixed", right: "I fixed", why: "Viết hoa chữ I.", kind: "other" },
            ],
        },
    },
    // English with a Vietnamese phrase in it: the Say row goes under Better
    {
        text: U9,
        note: {
            kind: "user",
            state: "done",
            verdict: "fix",
            better: "Please clean up this function, I mean merge the two functions into one.",
            says: [{ vi: SAY_VI, en: SAY_EN }],
        },
    },
    { text: U6, note: { kind: "user", state: "failed" } },
    { text: U7, note: { kind: "mark", state: "done", mark: "off" } },
    // the reply of the listen step: a note of its own, and none for the message before it
    { text: A10, note: { kind: "reply", state: "done", short: L_SHORT, vi: L_VI } },
];

// the note of U4, which the checking step adds pending and then lands
const U4_PENDING = { kind: "user", state: "pending" };
const U4_DONE = {
    kind: "user",
    state: "done",
    verdict: "fix",
    better: "What happens if we keep the old cache for one more release?",
    fixes: [{ wrong: "what happen", right: "what happens", why: "Chủ ngữ số ít cần động từ thêm s.", kind: "subject-verb agreement" }],
    also: "What if we leave the old cache in for one more release?",
};

// --- page expressions -------------------------------------------------------------------------------------------------

const layerOf = (id) => `document.querySelector('[data-agent-chat="${id}"]')`;
const FLAT = `((el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim())`;

// the reply the summary steps read and press under
const REPLY = "The Windows build fails because zig";

// the row of the item whose text holds `needle`, or null when it is not drawn. Rows are direct children of the
// conversation column, so a row's neighbours are its siblings.
const rowOfExpr = (agentId, needle) => `((layer) => {
    const rows = [...(layer?.querySelectorAll("[data-chat-conversation] > [data-chat-item]") ?? [])];
    return rows.find((el) => el.textContent.includes(${JSON.stringify(needle)})) ?? null;
})(${layerOf(agentId)})`;

// the summary row drawn right after the row of `needle`, or null
const summaryOfExpr = (agentId, needle) => `((row) => {
    const next = row?.nextElementSibling;
    return next?.hasAttribute("data-chat-study-summary") ? next : null;
})(${rowOfExpr(agentId, needle)})`;

// the row of the item whose text holds `needle`, and what is drawn right before and after it, as one object (null when the
// item is not drawn).
const readExpr = (agentId, needle) => `(() => {
    const flat = ${FLAT};
    const row = ${rowOfExpr(agentId, needle)};
    if (!row) return null;
    const next = row.nextElementSibling;
    const prev = row.previousElementSibling;
    const you = next?.hasAttribute("data-chat-study-you") ? next : null;
    const summary = next?.hasAttribute("data-chat-study-summary") ? next : null;
    const mark = prev?.hasAttribute("data-chat-study-mark") ? prev : null;
    const folds = (el) => [...(el?.querySelectorAll("[data-chat-study-fold]") ?? [])].map((b) => ({
        id: b.getAttribute("data-chat-study-fold"),
        label: flat(b),
        open: b.getAttribute("aria-expanded"),
    }));
    const reading = you?.querySelector("[data-chat-study-reading]");
    return {
        item: row.getAttribute("data-chat-item"),
        // anything of study's own drawn between this row and the next item's, whatever it is
        studyAfter: next != null && [...next.attributes].some((a) => a.name.startsWith("data-chat-study-")),
        state: you?.getAttribute("data-state") ?? null,
        checking: !!you?.querySelector("[data-chat-study-checking]"),
        boxText: flat(you?.querySelector("[data-chat-study-box]")),
        rows: Object.fromEntries([...(you?.querySelectorAll("[data-chat-study-row]") ?? [])].map((r) => [r.getAttribute("data-chat-study-row"), flat(r)])),
        fixes: [...(you?.querySelectorAll("[data-chat-study-fix]") ?? [])].map((f) => {
            const tip = f.querySelector("[data-chat-study-tip]");
            const chip = tip?.querySelector("[data-chat-study-tip-chip]");
            return {
                text: flat(f),
                wrongStruck: getComputedStyle(f.querySelector("span")).textDecorationLine,
                // the tip line under the fix: its mode, the tip id, what it says (empty while a chip is folded), the chip and
                // whether it is open, and the More link
                tip: tip
                    ? {
                          mode: tip.getAttribute("data-mode"),
                          id: tip.getAttribute("data-tip"),
                          line: flat(tip),
                          text: flat(tip.querySelector("[data-chat-study-tip-text]")),
                          chip: chip ? flat(chip) : null,
                          open: chip?.getAttribute("aria-expanded") ?? null,
                          more: tip.querySelector("[data-chat-study-more]")?.getAttribute("data-tip") ?? null,
                      }
                    : null,
            };
        }),
        says: [...(you?.querySelectorAll("[data-chat-study-say]") ?? [])].map(flat),
        reading: reading ? { text: flat(reading), words: [...reading.querySelectorAll("[data-chat-study-word]")].map(flat), folds: folds(reading) } : null,
        // the Reading card's tip: its text, the sentence it quotes, the words drawn bold and how heavy they are against the rest
        readTip: (() => {
            const t = reading?.querySelector("[data-chat-study-read-tip]");
            if (!t) return null;
            const sentence = t.querySelector("[data-chat-study-read-sentence]");
            return {
                id: t.getAttribute("data-tip"),
                text: flat(t),
                sentence: flat(sentence),
                sentenceWeight: sentence ? Number(getComputedStyle(sentence).fontWeight) : null,
                bold: [...t.querySelectorAll("[data-chat-study-bold]")].map((b) => ({ text: flat(b), weight: Number(getComputedStyle(b).fontWeight) })),
                more: t.querySelector("[data-chat-study-more]")?.getAttribute("data-tip") ?? null,
            };
        })(),
        summary: summary
            ? {
                  folds: folds(summary),
                  texts: Object.fromEntries([...summary.querySelectorAll("[data-chat-study-fold-text]")].map((t) => [t.getAttribute("data-chat-study-fold-text"), flat(t)])),
              }
            : null,
        mark: mark ? flat(mark) : null,
    };
})()`;

// What Listen shows for the reply of the listen step: its Listen button (state, label, aria-pressed, aria-disabled), every
// block that wears data-study-speaking (with its colour against the token's, and its radius), what the speech stub was
// handed and how often it was cancelled
const listenExpr = (agentId) => `(() => {
    const flat = ${FLAT};
    const row = ${rowOfExpr(agentId, L_P1)};
    const next = row?.nextElementSibling;
    const summary = next?.hasAttribute("data-chat-study-summary") ? next : null;
    const btn = summary?.querySelector("[data-chat-study-listen]") ?? null;
    const fx = window.${SPEECH_KEY};
    // the token's own colour as the page resolves it, so a theme that moves --color-accentbg moves both sides
    const probe = document.createElement("div");
    probe.style.backgroundColor = "var(--color-accentbg)";
    document.body.appendChild(probe);
    const tint = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return {
        item: row?.getAttribute("data-chat-item") ?? null,
        button: btn
            ? {
                  state: btn.getAttribute("data-state"),
                  label: flat(btn),
                  pressed: btn.getAttribute("aria-pressed"),
                  disabled: btn.getAttribute("aria-disabled"),
              }
            : null,
        speaking: [...document.querySelectorAll("[data-study-speaking]")].map((el) => ({
            tag: el.tagName,
            text: flat(el),
            inRow: !!row?.contains(el),
            bg: getComputedStyle(el).backgroundColor,
            radius: getComputedStyle(el).borderTopLeftRadius,
        })),
        tint,
        fenced: !!row?.querySelector("[data-md-block]"),
        spoken: fx?.spoken ?? null,
        cancels: fx?.cancels ?? null,
    };
})()`;

export default function (kit) {
    const { waveService, polishWaitFor, polishNap, ahReload, GRID_KEY, GRID_EMPTY } = kit;
    const { makeTab, closeTabs } = AC.tabFixtures({ waveService });

    // --- input and helpers -------------------------------------------------------------------------------------------

    // A mouse click at the middle of the element `expr` evaluates to, scrolled into view first; false when none is drawn
    // or when something else covers its middle (a sticky bar), so a press that would miss fails here and not silently.
    // A row that is still springing into place is clicked where it settles.
    async function click(h, expr) {
        const shown = await h.ev(`(() => {
            const el = ${expr};
            if (!el) return false;
            el.scrollIntoView({ block: "center" });
            return true;
        })()`);
        if (!shown) return false;
        const measure = () =>
            h.ev(`(() => {
                const el = ${expr};
                if (!el) return null;
                const r = el.getBoundingClientRect();
                if (!(r.width > 0 && r.height > 0)) return null;
                const x = Math.round(r.x + r.width / 2);
                const y = Math.round(r.y + r.height / 2);
                const hit = document.elementFromPoint(x, y);
                return { x, y, hit: !!hit && el.contains(hit) };
            })()`);
        let box = await measure();
        for (let i = 0; i < 8 && box != null; i++) {
            await polishNap(120);
            const again = await measure();
            const steady = again != null && again.x === box.x && again.y === box.y;
            box = again;
            if (steady) break;
        }
        if (box == null || !box.hit) return false;
        await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: box.x, y: box.y });
        for (const type of ["mousePressed", "mouseReleased"]) {
            await h.cdp("Input.dispatchMouseEvent", { type, x: box.x, y: box.y, button: "left", clickCount: 1 });
        }
        await polishNap(300);
        return true;
    }

    async function shot(h, name) {
        try {
            await h.shot(`cdp-shots/study-chat-${name}.png`);
        } catch (e) {
            console.error(`study-chat: the shot ${name} failed: ${e?.message ?? e}`);
        }
    }

    // a step that throws is a failed step, not the end of the run: the ones after it read what they need themselves
    function stepRunner(steps) {
        const rec = (step, ok, detail) => steps.push({ step, ok: ok === true, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
        const run = async (name, fn) => {
            try {
                await fn(name);
            } catch (e) {
                rec(name, false, `the step threw: ${String(e?.message ?? e)}`);
            }
        };
        return { rec, run };
    }

    const roster = (rows) =>
        rows.map((r) => ({
            project: PROJECT,
            task: "",
            agent: "claude",
            model: "opus",
            state: "idle",
            idleSince: Date.now() - 60_000,
            usage: { contextpct: 20 },
            ...r,
        }));

    // --- the study stub ---------------------------------------------------------------------------------------------

    // Stands in for wavesrv on the three study calls Chat makes: StudyNotes answers the session's notes (each keyed by the
    // app's own studyKey of its message), StudyNoteAsk lands the pending note of U4 and tells Chat it changed, StudyCount
    // is recorded. Every call is recorded in window.<MOCK_KEY>.calls; every other call goes on to whatever client was
    // installed before. `defs` is edited by the steps (window.<MOCK_KEY>.defs).
    async function installStub(h) {
        const got = await AC.agentPage(
            h,
            `const api = (await mod("app/store/wshclientapi.ts")).RpcApi;
            if (!api || typeof api.setMockRpcClient !== "function") return "no-api";
            if (window.${MOCK_KEY}) return "already-installed";
            const { studyKey } = await mod("app/view/study/studykey.ts");
            const wps = await mod("app/store/wps.ts");
            const prev = api.mockClient ?? null;
            const old = Date.now() - 3600000;
            const fx = { api, prev, studyKey, session: ${JSON.stringify(SESSION)}, calls: [], notesReads: 0,
                defs: ${JSON.stringify(DEFS)}.map((d, i) => ({ ...d, ts: old + i * 1000 })) };
            const changed = () => wps.handleWaveEvent({ event: "study:changed", data: { part: "notes", session: fx.session } });
            fx.changed = changed;
            api.setMockRpcClient({
                async mockWshRpcCall(client, command, data, opts) {
                    if (command === "studynotes") {
                        fx.calls.push({ command, data });
                        fx.notesReads++;
                        const notes = [];
                        for (const d of fx.defs) {
                            notes.push({ session: fx.session, key: await studyKey(d.text), ts: d.ts, ...d.note });
                        }
                        return { notes: data?.session === fx.session ? notes : [] };
                    }
                    if (command === "studynoteask") {
                        fx.calls.push({ command, data });
                        // the call wavesrv would run: the pending note ends as it ends there
                        const d = fx.defs.find((x) => x.text === data?.text);
                        if (d?.note?.state === "pending" && fx.landOnAsk) {
                            d.note = fx.landOnAsk;
                            changed();
                        }
                        return null;
                    }
                    if (command === "studycount") {
                        fx.calls.push({ command, data });
                        return null;
                    }
                    return prev ? prev.mockWshRpcCall(client, command, data, opts) : client.wshRpcCall(command, data, opts);
                },
                mockWshRpcStream(client, command, data, opts) {
                    return prev ? prev.mockWshRpcStream(client, command, data, opts) : client.wshRpcStream(command, data, opts);
                },
            });
            window.${MOCK_KEY} = fx;
            return "installed";`
        );
        if (got !== "installed") throw new Error(`the study stub: ${got}`);
    }
    const removeStub = (h) =>
        AC.agentPage(
            h,
            `const fx = window.${MOCK_KEY};
            if (fx) { fx.api.setMockRpcClient(fx.prev); delete window.${MOCK_KEY}; }
            return true;`
        );
    const stubCalls = (h, command) =>
        h.ev(`(window.${MOCK_KEY}?.calls ?? []).filter((c) => c.command === ${JSON.stringify(command)}).map((c) => c.data)`);
    // changes the notes the stub answers with and tells Chat, as wavesrv's study:changed does
    const setDefs = (h, edit) =>
        h.ev(`(() => {
            const fx = window.${MOCK_KEY};
            (${edit})(fx);
            fx.changed();
            return true;
        })()`);

    // --- the speech stub --------------------------------------------------------------------------------------------

    // speechSynthesis.speak records each utterance's text and rate and holds it (the step fires its onend), cancel counts
    // its calls (translatespeech's speak() cancels before each part, and so does Stop), getVoices lists none (a webview
    // often has none, and Listen then reads in the language alone). The voiceschanged event makes the buttons already on
    // the page read the list again, so a machine with no English voice does not leave Listen disabled. Own properties of
    // the instance, so deleting them gives the real methods back.
    const installSpeech = (h) =>
        h.ev(`(() => {
            const s = window.speechSynthesis;
            if (!s) return false;
            window.${SPEECH_KEY} = { spoken: [], held: [], cancels: 0 };
            s.speak = (u) => {
                window.${SPEECH_KEY}.spoken.push({ text: u.text, rate: u.rate });
                window.${SPEECH_KEY}.held.push(u);
            };
            s.cancel = () => { window.${SPEECH_KEY}.cancels++; };
            s.getVoices = () => [];
            s.dispatchEvent(new Event("voiceschanged"));
            return true;
        })()`);
    const removeSpeech = (h) =>
        h.ev(`(() => {
            const s = window.speechSynthesis;
            if (s) { delete s.speak; delete s.cancel; delete s.getVoices; s.dispatchEvent(new Event("voiceschanged")); }
            delete window.${SPEECH_KEY};
            return true;
        })()`);
    // the held utterance `i` has been read: its onend fires, as the voice's does
    const fireEnd = (h, i) =>
        h.ev(`(() => {
            const u = window.${SPEECH_KEY}?.held[${i}];
            if (!u || typeof u.onend !== "function") return false;
            u.onend(new Event("end"));
            return true;
        })()`);

    // --- the scenario -----------------------------------------------------------------------------------------------

    const chatScenario = {
        name: "study-chat",
        surface: "agent",
        async arrange(h) {
            const ctx = { dir: mkdtempSync(join(tmpdir(), "verify-study-chat-")), dirB: mkdtempSync(join(tmpdir(), "verify-study-chat-b-")), prev: {} };
            let at = "reading the keys";
            try {
                for (const k of [GRID_KEY, "agent.chatmode"]) ctx.prev[k] = await h.ev(`localStorage.getItem(${JSON.stringify(k)})`);

                at = "writing the transcript";
                // the file's name is the session id the notes are kept under; the same file in a second folder is the same
                // session at another path, which the remount step moves the agent to
                const at0 = Date.now() - 3_600_000;
                const lines = (dir) =>
                    [U1, A1, U2, A2, U3, A3, U4, A4, U5, A5, U8, A8, U9, A9, U6, A6, U7, A7, U10, A10].map((text, i) =>
                        (i % 2 === 0 ? AC.userText : AC.assistantText)(text, { cwd: dir, sessionId: SESSION, ts: new Date(at0 + i * 2000).toISOString() })
                    );
                ctx.transcript = AC.writeTranscript(ctx.dir, SESSION, lines(ctx.dir));
                ctx.transcriptB = AC.writeTranscript(ctx.dirB, SESSION, lines(ctx.dirB));

                at = "resetting the stores";
                await h.ev(`localStorage.setItem(${JSON.stringify(GRID_KEY)}, ${JSON.stringify(JSON.stringify(GRID_EMPTY))})`);
                await h.ev(`localStorage.removeItem("agent.chatmode")`);
                if (!(await ahReload(h))) throw new Error("the page did not come back after the reload");
                await h.goto("agent");

                at = "making the tab";
                ctx.tab = await makeTab(h, ctx, { label: "study chat" });

                at = "installing the study stub";
                await installStub(h);

                at = "setting the roster";
                await AC.setRoster(h, roster([{ id: ctx.tab.tabId, name: "study chat", blockId: ctx.tab.blockId, transcriptPath: ctx.transcript }]));
            } catch (e) {
                ctx.arrangeError = `${at}: ${String(e?.message ?? e)}`;
            }
            return ctx;
        },

        async assert(h, ctx) {
            const steps = [];
            const { rec, run } = stepRunner(steps);
            if (ctx.arrangeError != null) {
                rec("0. the fixture agent, its transcript and the study stub", false, ctx.arrangeError);
                return steps;
            }
            const A = ctx.tab.tabId;
            await h.cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
            await AC.focusAgent(h, A);

            const read = (needle) => h.ev(readExpr(A, needle));
            // waits for the Chat of the fixture to draw the first correction, so every step below has its rows to look at
            const drawn = await polishWaitFor(h, `!!${layerOf(A)}?.querySelector("[data-chat-study-box]")`, WAIT_MS);

            // 1. English with mistakes: Better, Fix with the wrong span struck through and the reason in Vietnamese, Also
            await run("1. fix", async (name) => {
                const got = await read(U1);
                await shot(h, "1-fix");
                // What's new's picture of this feature (CHANGELOG's big line)
                await h.whatsnewShot("study-fix", { selector: `[data-agent-chat="${A}"]`, version: "1.18.0" }).catch((e) => console.log(`whatsnew shot study-fix: ${e.message}`));
                rec(
                    `${name}: under the message, [data-chat-study-box] holds Better (${U1_BETTER}), Fix (two mistakes, "is fail" struck through, "is failing" and the reason) and Also, in that order`,
                    drawn &&
                        got != null &&
                        got.state === "box" &&
                        Object.keys(got.rows).join(",") === "Better,Fix,Also" &&
                        got.rows.Better.includes(U1_BETTER) &&
                        got.fixes.length === 2 &&
                        got.fixes[0].text.includes("is fail → is failing") &&
                        got.fixes[0].text.includes(U1_WHY) &&
                        got.fixes[0].wrongStruck === "line-through" &&
                        got.rows.Also.includes("Any idea why the Windows build keeps failing?"),
                    { drawn, got }
                );
            });

            // 2. English that is fine: Good and Also
            await run("2. good", async (name) => {
                const got = await read(U2);
                await shot(h, "2-good");
                rec(
                    `${name}: the box holds Good ("Roll back" …) and Also, and no Better or Fix`,
                    got != null &&
                        got.state === "box" &&
                        Object.keys(got.rows).join(",") === "Good,Also" &&
                        got.rows.Good.includes('"Roll back" is exactly the phrasal verb') &&
                        got.rows.Also.includes("Let's revert the last commit and retry."),
                    got
                );
            });

            // 3. Vietnamese: In EN and Also
            await run("3. vietnamese", async (name) => {
                const got = await read(U3);
                await shot(h, "3-vietnamese");
                rec(
                    `${name}: the box holds In EN (OK, go ahead and merge it into main. …) and Also`,
                    got != null &&
                        got.state === "box" &&
                        Object.keys(got.rows).join(",") === "In EN,Also" &&
                        got.rows["In EN"].includes("OK, go ahead and merge it into main. Run the tests first."),
                    got
                );
            });

            // 4. a note being made: the muted line, and then the note lands and the line is gone
            await run("4. checking", async (name) => {
                const before = await read(U4);
                // U4 has no note yet: nothing under it
                await setDefs(
                    h,
                    `(fx) => { fx.landOnAsk = ${JSON.stringify(U4_DONE)}; fx.defs.push({ text: ${JSON.stringify(U4)}, ts: Date.now(), note: ${JSON.stringify(U4_PENDING)} }); }`
                );
                const shown = await polishWaitFor(h, `${readExpr(A, U4)}?.checking === true`, WAIT_MS);
                await polishNap(400);
                const pending = await read(U4);
                await shot(h, "4-checking");
                // lands as wavesrv's event says: the same note, done
                await setDefs(h, `(fx) => { const d = fx.defs.find((x) => x.text === ${JSON.stringify(U4)}); d.note = ${JSON.stringify(U4_DONE)}; }`);
                const gone = await polishWaitFor(h, `${readExpr(A, U4)}?.state === "box" && ${readExpr(A, U4)}?.checking === false`, WAIT_MS);
                await polishNap(400);
                const landed = await read(U4);
                await shot(h, "4-checking-landed");
                rec(
                    `${name}: with no note nothing is under the message; a pending note draws "Checking your English" (muted) in [data-chat-study-checking]; once the note is done the line is gone and the box holds Better and Fix`,
                    before != null &&
                        !before.studyAfter &&
                        shown &&
                        pending?.state === "checking" &&
                        pending.boxText === "" &&
                        gone &&
                        landed?.state === "box" &&
                        landed.checking === false &&
                        landed.rows.Better?.includes("What happens if we keep the old cache") &&
                        landed.rows.Fix?.includes("what happen → what happens"),
                    { before, shown, pending, gone, landed }
                );
            });

            // 5. a message holding a long paste: the Reading card
            await run("5. reading", async (name) => {
                const got = await read("đọc bài này");
                await shot(h, "5-reading");
                const r = got?.reading;
                rec(
                    `${name}: [data-chat-study-reading] holds "Your message: ${OWN}", the four words as chips with "added to Notebook", and In short and Tóm tắt tiếng Việt, both closed`,
                    got != null &&
                        got.state === "reading" &&
                        r != null &&
                        r.text.includes(`Your message: ${OWN}`) &&
                        JSON.stringify(r.words) === JSON.stringify(WORDS) &&
                        r.text.includes("added to Notebook") &&
                        r.folds.map((f) => `${f.label}:${f.open}`).join("|") === "In short:false|Tóm tắt tiếng Việt:false",
                    got
                );
            });

            // 6. a reply with its summaries: two rows, closed
            await run("6. reply folded", async (name) => {
                const got = await read(REPLY);
                await shot(h, "6-reply-folded");
                rec(
                    `${name}: under the reply, [data-chat-study-summary] has the rows In short and Tóm tắt tiếng Việt, both aria-expanded=false, and no text of either is drawn`,
                    got?.summary != null &&
                        got.summary.folds.map((f) => `${f.label}:${f.open}`).join("|") === "In short:false|Tóm tắt tiếng Việt:false" &&
                        Object.keys(got.summary.texts).length === 0,
                    got
                );
            });

            // 7. Tóm tắt tiếng Việt opened: its text, and the open is counted
            await run("7. vi open", async (name) => {
                const clicked = await click(h, `${summaryOfExpr(A, REPLY)}?.querySelector('[data-chat-study-fold="vi"]')`);
                await polishNap(500);
                const got = await read(REPLY);
                await shot(h, "7-vi-open");
                const key = await AC.agentPage(h, `const fx = window.${MOCK_KEY}; return await fx.studyKey(${JSON.stringify(A1)});`);
                const counts = await stubCalls(h, "studycount");
                rec(
                    `${name}: pressing Tóm tắt tiếng Việt opens its text (${VI.slice(0, 24)}…) and StudyCount {event: vi-opened, session: ${SESSION}, key} reaches wavesrv once`,
                    clicked &&
                        got?.summary?.folds.find((f) => f.id === "vi")?.open === "true" &&
                        got.summary.texts.vi === VI &&
                        counts.length === 1 &&
                        counts[0].event === "vi-opened" &&
                        counts[0].session === SESSION &&
                        counts[0].key === key,
                    { clicked, got, key, counts }
                );
            });

            // 8. the toggle line over the first study message
            await run("8. mark", async (name) => {
                const got = await read(U1);
                rec(
                    `${name}: the line "English only on · Easy" ([data-chat-study-mark]) is the row right over the first study message`,
                    got?.mark === "English only on · Easy",
                    got
                );
            });

            // 9. the toggle line over the first message sent with it off
            await run("9. off mark", async (name) => {
                const got = await read(U7);
                await shot(h, "9-off-mark");
                rec(
                    `${name}: the line "English only off" is the row right over the first message sent after turning it off, and that message has no box under it`,
                    got?.mark === "English only off" && got.studyAfter === false,
                    got
                );
            });

            // 10. In short opened: its English text, and the open is counted
            await run("10. short open", async (name) => {
                const clicked = await click(h, `${summaryOfExpr(A, REPLY)}?.querySelector('[data-chat-study-fold="short"]')`);
                await polishNap(500);
                const got = await read(REPLY);
                await shot(h, "10-short-open");
                const key = await AC.agentPage(h, `const fx = window.${MOCK_KEY}; return await fx.studyKey(${JSON.stringify(A1)});`);
                const counts = (await stubCalls(h, "studycount")).filter((c) => c.event === "short-opened");
                rec(
                    `${name}: pressing In short opens its English text (${SHORT.slice(0, 24)}…) and StudyCount {event: short-opened, session: ${SESSION}, key} reaches wavesrv once`,
                    clicked &&
                        got?.summary?.folds.find((f) => f.id === "short")?.open === "true" &&
                        got.summary.texts.short === SHORT &&
                        counts.length === 1 &&
                        counts[0].session === SESSION &&
                        counts[0].key === key,
                    { clicked, got, key, counts }
                );
            });

            // 11. a note that failed: nothing under its message
            await run("11. failed", async (name) => {
                const got = await read(U6);
                const anyChecking = await h.ev(`!!${layerOf(A)}?.querySelector("[data-chat-study-checking]")`);
                await shot(h, "11-failed");
                rec(
                    `${name}: the message whose note is failed has no study row after it, and no "Checking your English" line is drawn anywhere`,
                    got != null && got.studyAfter === false && got.mark === null && !anyChecking,
                    { got, anyChecking }
                );
            });

            // 12. the conversation mounted anew draws the notes again, read from StudyNotesCommand: away to another surface
            // and back, then the agent moved to the same session at another path, which mounts its Chat anew
            await run("12. remount", async (name) => {
                const reads0 = await h.ev(`window.${MOCK_KEY}.notesReads`);
                await AC.agentPage(h, `globalStore.set(agentsModel().surfaceAtom, "usage"); return true;`);
                await polishNap(600);
                await AC.focusAgent(h, A);
                await polishNap(600);
                const afterSwitch = await read(U1);
                await AC.setRoster(h, roster([{ id: A, name: "study chat", blockId: ctx.tab.blockId, transcriptPath: ctx.transcriptB }]));
                const again = await polishWaitFor(h, `${readExpr(A, U1)}?.state === "box" && ${readExpr(A, U3)}?.state === "box"`, WAIT_MS);
                await polishNap(400);
                const got = await read(U1);
                const reads1 = await h.ev(`window.${MOCK_KEY}.notesReads`);
                await shot(h, "12-remount");
                rec(
                    `${name}: after the surface switch and after the same session is shown from another path, the boxes, the reply rows and the lines are drawn again, and StudyNotesCommand was read again by the mount`,
                    afterSwitch?.state === "box" &&
                        again &&
                        got?.state === "box" &&
                        got.mark === "English only on · Easy" &&
                        reads1 > reads0,
                    { reads0, reads1, afterSwitch, again, got }
                );
            });

            // the next four read the Chat that step 12 left (the same session, shown from the other path)
            const tipChip = `${rowOfExpr(A, U8)}?.nextElementSibling?.querySelector("[data-chat-study-tip-chip]")`;

            // 13. the tip under a fix: a whole line for `full`, a chip that unfolds for `chip`, nothing for `other` or an old note
            await run("13. fix tips", async (name) => {
                const first = await polishWaitFor(h, `${readExpr(A, U8)}?.state === "box"`, WAIT_MS);
                const before = await read(U8);
                const old = await read(U1);
                const opened = await click(h, tipChip);
                const unfolded = await polishWaitFor(h, `${readExpr(A, U8)}?.fixes?.[1]?.tip?.open === "true"`, WAIT_MS);
                await polishNap(500);
                const open = await read(U8);
                await shot(h, "13-fix-tips-open");
                const closed = await click(h, tipChip);
                const folded = await polishWaitFor(h, `${readExpr(A, U8)}?.fixes?.[1]?.tip?.open === "false" && ${readExpr(A, U8)}?.fixes?.[1]?.tip?.text === ""`, WAIT_MS);
                await polishNap(400);
                await shot(h, "13-fix-tips-folded");
                const [full, chip, other] = before?.fixes ?? [];
                const [fullOpen, chipOpen] = open?.fixes ?? [];
                rec(
                    `${name}: the fix whose tip is full has a line under it with the kind (Articles (a/the)), the tip's sentence and More; the chip fix shows a folded \`tip\` chip beside Plurals; pressing it unfolds the sentence in place, and again folds it; a fix of kind other, and the fixes of an old note, have no tip`,
                    first &&
                        before?.state === "box" &&
                        full?.tip?.mode === "full" &&
                        full.tip.id === "mistake-article" &&
                        full.tip.line.includes("Articles (a/the)") &&
                        full.tip.text.includes(TIP_ARTICLE) &&
                        full.tip.more === "mistake-article" &&
                        full.tip.chip === null &&
                        chip?.tip?.mode === "chip" &&
                        chip.tip.id === "mistake-plural" &&
                        chip.tip.line.includes("Plurals") &&
                        chip.tip.chip === "tip" &&
                        chip.tip.open === "false" &&
                        chip.tip.text === "" &&
                        other?.tip === null &&
                        (old?.fixes ?? []).length === 2 &&
                        old.fixes.every((f) => f.tip === null) &&
                        opened &&
                        unfolded &&
                        chipOpen?.tip?.text.includes(TIP_PLURAL) &&
                        chipOpen.tip.more === "mistake-plural" &&
                        fullOpen?.tip?.mode === "full" &&
                        closed &&
                        folded,
                    { first, before, old, opened, unfolded, open, closed, folded }
                );
            });

            // 14. English with a Vietnamese phrase in it: the Say row, under Better
            await run("14. say", async (name) => {
                const got = await read(U9);
                await shot(h, "14-say");
                rec(
                    `${name}: the box holds Better and then Say, and the Say row reads “${SAY_VI}” → “${SAY_EN}”`,
                    got != null &&
                        got.state === "box" &&
                        Object.keys(got.rows).join(",") === "Better,Say" &&
                        got.says.length === 1 &&
                        got.says[0] === `“${SAY_VI}” → “${SAY_EN}”` &&
                        got.rows.Say.includes(`“${SAY_VI}” → “${SAY_EN}”`),
                    got
                );
            });

            // 15. the Reading card's tip: the tip's sentence, and the long sentence of the paste with its subject and verb bold
            await run("15. reading tip", async (name) => {
                const got = await read("đọc bài này");
                await shot(h, "15-reading-tip");
                const t = got?.readTip;
                rec(
                    `${name}: the Reading card has a Tip row with the long-sentence tip's sentence and More, and the sentence of the paste with "${LONG_SUBJECT}" and "${LONG_VERB}" bold and the rest regular`,
                    got?.state === "reading" &&
                        t != null &&
                        t.id === "read-long-sentence" &&
                        t.text.includes(TIP_LONG) &&
                        t.more === "read-long-sentence" &&
                        t.sentence === LONG_SENTENCE &&
                        t.bold.map((b) => b.text).join("|") === `${LONG_SUBJECT}|${LONG_VERB}` &&
                        t.bold.every((b) => b.weight >= 600) &&
                        t.sentenceWeight < 600 &&
                        got.reading.folds.map((f) => `${f.label}:${f.open}`).join("|") === "In short:false|Tóm tắt tiếng Việt:false",
                    got
                );
            });

            // 16. More lands on the Study surface's Tips tab at that tip. The Tips tab clears the tip it was asked for once it
            // has scrolled and ringed it, so the page records what the router wrote; that the row is in view and ringed is
            // study-surface-tips' step.
            await run("16. more opens Tips", async (name) => {
                await AC.agentPage(
                    h,
                    `const S = await mod("app/view/study/studysurfacestore.ts");
                    window.__studyChatFocus = [];
                    window.__studyChatFocusOff = globalStore.sub(S.studyTipFocusAtom, () => window.__studyChatFocus.push(globalStore.get(S.studyTipFocusAtom)));
                    return true;`
                );
                const clicked = await click(h, `${rowOfExpr(A, U8)}?.nextElementSibling?.querySelector('[data-chat-study-more][data-tip="mistake-article"]')`);
                const landed = await AC.agentPage(
                    h,
                    `const S = await mod("app/view/study/studysurfacestore.ts");
                    const ok = await until(() => globalStore.get(agentsModel().surfaceAtom) === "study" && globalStore.get(S.studyTabAtom) === "tips", 8000);
                    return { ok, surface: globalStore.get(agentsModel().surfaceAtom), tab: globalStore.get(S.studyTabAtom), focus: window.__studyChatFocus };`
                );
                await polishNap(400);
                await shot(h, "16-more-tips");
                await AC.agentPage(h, `window.__studyChatFocusOff?.(); delete window.__studyChatFocus; delete window.__studyChatFocusOff; return true;`);
                await AC.focusAgent(h, A);
                rec(
                    `${name}: pressing More under the Articles fix switches to the Study surface on its Tips tab, and the router asked for the tip mistake-article`,
                    clicked && landed?.ok === true && landed.surface === "study" && landed.tab === "tips" && (landed.focus ?? []).includes("mistake-article"),
                    { clicked, landed }
                );
            });

            // 17. Listen under a reply: the reply's text blocks read aloud in order, the block being read tinted, the code
            // block between the two paragraphs passed over without a word, and Stop. Step 16 left the agent's Chat on screen.
            await run("17. listen", async (name) => {
                const BUTTON = `${summaryOfExpr(A, L_P1)}?.querySelector("[data-chat-study-listen]")`;
                const listen = () => h.ev(listenExpr(A));
                const spoke = await installSpeech(h);
                const ready = await polishWaitFor(h, `${listenExpr(A)}.button != null`, WAIT_MS);
                await polishNap(300);
                const idle = await listen();
                // a click on Listen starts the first paragraph
                const started = await click(h, BUTTON);
                const playing = await polishWaitFor(h, `${listenExpr(A)}.button?.state === "playing" && ${listenExpr(A)}.spoken?.length === 1`, WAIT_MS);
                await polishNap(300);
                const first = await listen();
                await shot(h, "17-listen-playing");
                // What's new's picture of this feature (CHANGELOG's big line): the reply, its tinted paragraph and its Listen row
                const area = await h.ev(`(() => {
                    const row = ${rowOfExpr(A, L_P1)};
                    const next = row?.nextElementSibling;
                    if (!row || !next) return null;
                    const a = row.getBoundingClientRect();
                    const b = next.getBoundingClientRect();
                    return { key: row.getAttribute("data-chat-item"), width: Math.round(Math.max(a.width, b.width)), height: Math.round(b.bottom - a.top) };
                })()`);
                if (area != null) {
                    // the shot's area runs from the reply's corner, 24 px up and left of it: size adds the same 24 px at the far sides
                    await h
                        .whatsnewShot("study-listen", {
                            selector: `[data-agent-chat="${A}"] [data-chat-item=${JSON.stringify(area.key)}]`,
                            size: { width: area.width + 48, height: area.height + 48 },
                        })
                        .catch((e) => console.log(`whatsnew shot study-listen: ${e.message}`));
                }
                // the first paragraph has been read: the second starts and the tint moves to it, and the code is not read
                const ended = await fireEnd(h, 0);
                const movedOn = await polishWaitFor(h, `${listenExpr(A)}.spoken?.length === 2 && ${listenExpr(A)}.speaking?.[0]?.text === ${JSON.stringify(L_P2)}`, WAIT_MS);
                await polishNap(300);
                const second = await listen();
                await shot(h, "17-listen-next");
                // Stop cuts the voice off and takes the tint away
                const cancelsBefore = second.cancels;
                const stopped = await click(h, BUTTON);
                const idleAgain = await polishWaitFor(h, `${listenExpr(A)}.button?.state === "idle"`, WAIT_MS);
                await polishNap(300);
                const last = await listen();
                const tinted = (s, text) =>
                    s.speaking.length === 1 &&
                    s.speaking[0].tag === "P" &&
                    s.speaking[0].text === text &&
                    s.speaking[0].inRow &&
                    s.tint !== "rgba(0, 0, 0, 0)" &&
                    s.speaking[0].bg === s.tint &&
                    s.speaking[0].radius === "4px";
                rec(
                    `${name}: the reply's row has [data-chat-study-listen] reading Listen; a click makes it data-state=playing, aria-pressed and reading Stop; the first utterance is the first paragraph at rate 0.9 and that paragraph wears data-study-speaking (tinted, 4px radius); firing its onend moves the tint to the second paragraph and speaks it, with no utterance for the code block; Stop clears every data-study-speaking, records one cancel and reads Listen again`,
                    spoke === true &&
                        ready &&
                        idle.button?.state === "idle" &&
                        idle.button.label === "Listen" &&
                        idle.button.pressed === "false" &&
                        idle.button.disabled === "false" &&
                        idle.speaking.length === 0 &&
                        idle.fenced &&
                        started &&
                        playing &&
                        first.button?.state === "playing" &&
                        first.button.label === "Stop" &&
                        first.button.pressed === "true" &&
                        first.spoken?.length === 1 &&
                        first.spoken[0].text === L_P1 &&
                        Math.abs(first.spoken[0].rate - 0.9) < 0.001 &&
                        tinted(first, L_P1) &&
                        ended &&
                        movedOn &&
                        second.spoken?.map((s) => s.text).join("|") === `${L_P1}|${L_P2}` &&
                        second.spoken.every((s) => !s.text.includes("curl")) &&
                        tinted(second, L_P2) &&
                        stopped &&
                        idleAgain &&
                        last.button?.label === "Listen" &&
                        last.button.pressed === "false" &&
                        last.speaking.length === 0 &&
                        last.cancels === cancelsBefore + 1 &&
                        last.spoken?.length === 2,
                    { spoke, ready, idle, started, playing, first, ended, movedOn, second, stopped, idleAgain, last, cancelsBefore }
                );
            });

            return steps;
        },

        async teardown(h, ctx) {
            const step = async (what, fn) => {
                try {
                    await fn();
                } catch (e) {
                    console.error(`study-chat teardown: ${what} failed: ${e?.message ?? e}`);
                }
            };
            await step("restore speechSynthesis", () => removeSpeech(h));
            await step("remove the study stub", () => removeStub(h));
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
            for (const dir of [ctx.dir, ctx.dirB]) {
                if (dir) await step(`remove ${dir}`, () => rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 }));
            }
            await step("go home", () => h.goto("cockpit"));
        },
    };

    return [chatScenario];
}
