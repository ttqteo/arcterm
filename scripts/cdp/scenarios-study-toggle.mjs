// English study mode (docs/superpowers/specs/2026-12-09-english-study-mode-design.md): the English only label under the
// composer, its placeholder and the nudge. The scenario study-toggle shows the board Toggle.dc.html.
//
//   study-toggle: in an agent's Chat, [data-chat-study] sits in the footer row left of the model chip. It draws one word,
//   the badge "ENG" (inactive off, the accent pill on); the words below are its screen-reader text. Off, it reads
//   "English: off" (data-chat-study="off", aria-pressed false) and the empty box says "Reply to <agent>, …"; a click sends
//   StudySet{englishonly: true}, and it becomes the pill "English" with the level "Easy" beside it
//   (data-chat-study="on"), the box saying "Write to <agent> in English. Stuck? Vietnamese is fine."; the second fixture
//   agent shows the same pill (one flag for every agent); a click there turns it off for both. Then the English hours
//   (docs/superpowers/specs/2026-12-09-study-tips-design.md, decision 17), the stub's clock now inside them: a click on
//   turns it on as "English · until 18:00" (the state's until), a click on that turns it off as
//   "English: off for today" (offtoday), for both agents, and a click on that turns it on again (englishonly true).
//
// The study RPCs are stubbed in the page, as scenarios-chat-suggest-card.mjs mocks wavesrv: no real agent, no model call, and
// the person's real study state is never read or written. The stub answers studystate with its own state and applies studyset
// to it; every other call goes on to whatever client was installed before. Two fixture Claude agents over real tabs and the
// page's dev mock roster, as scenarios-chat-suggest-card.mjs makes them. Keys and clicks are real CDP input events.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";

const WAIT_MS = 15000;
const SHORT_MS = 5000;
const PROJECT = "verify-study-toggle";
const MOCK_KEY = "__studyToggleMock";

const OFF_TEXT = "English: off";
const ON_TEXT = "English";
const ON_UNTIL_TEXT = "English · until 18:00";
const OFF_TODAY_TEXT = "English: off for today";
const OFF_PLACEHOLDER = /^Reply to .+, @ to mention, \/ for commands$/;
const ON_PLACEHOLDER = /^Write to .+ in English\. Stuck\? Vietnamese is fine\.$/;

// --- page expressions -------------------------------------------------------------------------------------------------

const layerOf = (id) => `document.querySelector('[data-agent-chat="${id}"]')`;
const chipOf = (id) => `${layerOf(id)}?.querySelector("[data-chat-study]")`;
const FLAT = `((el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim())`;

export default function (kit) {
    const { waveService, polishWaitFor, polishNap, ahReload, GRID_KEY, GRID_EMPTY } = kit;
    const { makeTab, closeTabs } = AC.tabFixtures({ waveService });

    // A mouse click at the middle of the element `expr` evaluates to; false when none is drawn. The chip folds in on the
    // first read of the state, so it is clicked where it settles.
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

    async function shot(h, name) {
        try {
            await h.shot(`cdp-shots/study-toggle-${name}.png`);
        } catch (e) {
            console.error(`study-toggle: the shot ${name} failed: ${e?.message ?? e}`);
        }
    }

    // polls a Node-side check until it holds
    async function until(check, ms = SHORT_MS) {
        for (let waited = 0; waited < ms; waited += 250) {
            if (await check()) return true;
            await polishNap(250);
        }
        return false;
    }

    // --- the study stub ---------------------------------------------------------------------------------------------

    // Answers the two study calls the toggle makes from a state of its own, off at Easy, and records every studyset in
    // window.<MOCK_KEY>.calls. Any other command goes on to the client installed before (or wavesrv).
    //
    // It also plays the schedule's part of the state (decision 17) the way pkg/study/schedule.go does: `hours` is the
    // resolved setting; `inHours` says whether now is inside them (off at first, so steps 1-4 see the plain labels). A
    // turn-on carries `until` (the end of the hours) while inside them; a turn-off inside them writes the off-until day,
    // which shows as `offtoday` while it is off; a turn-on clears it.
    async function installStub(h) {
        const got = await AC.agentPage(
            h,
            `const api = (await mod("app/store/wshclientapi.ts")).RpcApi;
            if (!api || typeof api.setMockRpcClient !== "function") return "no-api";
            if (window.${MOCK_KEY}) return "already-installed";
            const prev = api.mockClient ?? null;
            const m = {
                api,
                prev,
                calls: [],
                hours: "mon-fri 09:00-18:00",
                inHours: false,
                offUntil: false,
                state: { englishonly: false, level: "Easy", levelsince: 0, offdays: 0, nudge: false, todaydone: 0, due: 0, words: 0, notesdir: "" },
                view() {
                    const v = { ...m.state, hours: m.hours };
                    if (v.englishonly && m.inHours) v.until = "18:00";
                    if (!v.englishonly && m.offUntil) v.offtoday = true;
                    return v;
                },
            };
            api.setMockRpcClient({
                mockWshRpcCall(client, command, data, opts) {
                    if (command === "studystate") {
                        return Promise.resolve(m.view());
                    }
                    if (command === "studyset") {
                        m.calls.push({ command, data });
                        if (data?.englishonly != null) {
                            m.state.englishonly = data.englishonly;
                            if (data.englishonly) m.offUntil = false;
                            else if (m.inHours) m.offUntil = true;
                        }
                        if (data?.level) m.state.level = data.level;
                        return Promise.resolve(m.view());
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
        if (got !== "installed") throw new Error(`the study stub: ${got}`);
    }
    const removeStub = (h) =>
        AC.agentPage(
            h,
            `const m = window.${MOCK_KEY};
            if (m) { m.api.setMockRpcClient(m.prev); delete window.${MOCK_KEY}; }
            return true;`
        );
    // the page may have read the real state before the stub went in: read it again through the stub
    const readStateAgain = (h) =>
        AC.agentPage(
            h,
            `const S = await mod("app/view/study/studystore.ts");
            await S.loadStudyState();
            return globalStore.get(S.studyStateAtom)?.englishonly ?? null;`
        );
    const setCalls = (h) => h.ev(`(window.${MOCK_KEY}?.calls ?? []).filter((c) => c.command === "studyset")`);
    const clearCalls = (h) => h.ev(`(() => { if (window.${MOCK_KEY}) window.${MOCK_KEY}.calls.length = 0; return true; })()`);
    // moves the stub's clock inside or outside the English hours; the next studyset answers with it
    const setInHours = (h, inside) => h.ev(`(() => { if (window.${MOCK_KEY}) window.${MOCK_KEY}.inHours = ${inside ? "true" : "false"}; return true; })()`);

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

    // --- study-toggle -----------------------------------------------------------------------------------------------

    const toggleScenario = {
        name: "study-toggle",
        surface: "agent",
        async arrange(h) {
            const ctx = { dir: mkdtempSync(join(tmpdir(), "verify-study-toggle-")), prev: {} };
            let at = "reading the keys";
            try {
                for (const k of [GRID_KEY, "agent.chatmode"]) ctx.prev[k] = await h.ev(`localStorage.getItem(${JSON.stringify(k)})`);

                at = "writing the transcripts";
                // a finished turn that is no question, so no suggested-reply chip takes the box's line from its placeholder
                const turn = (file, text) =>
                    AC.writeTranscript(ctx.dir, file, [
                        AC.userText("add a retry to the sync client", { cwd: ctx.dir, ts: new Date(Date.now() - 600_000).toISOString() }),
                        AC.assistantText(text, { cwd: ctx.dir, ts: new Date(Date.now() - 598_000).toISOString() }),
                    ]);
                ctx.transcriptA = turn("study-toggle-a", "Done: the sync client now retries 3 times, 2 seconds apart.");
                ctx.transcriptB = turn("study-toggle-b", "Done: the export job now skips files it has already sent.");

                at = "resetting the stores";
                await h.ev(`localStorage.setItem(${JSON.stringify(GRID_KEY)}, ${JSON.stringify(JSON.stringify(GRID_EMPTY))})`);
                await h.ev(`localStorage.removeItem("agent.chatmode")`);
                if (!(await ahReload(h))) throw new Error("the page did not come back after the reload");
                await h.goto("agent");

                at = "making the tabs";
                ctx.tabA = await makeTab(h, ctx, { label: "english one" });
                ctx.tabB = await makeTab(h, ctx, { label: "english two" });

                at = "installing the fake and the study stub";
                // no chip and no model call for the finished turns
                await h.ev(`(() => { window.__chatSuggestFake = () => []; return true; })()`);
                await installStub(h);

                at = "setting the roster";
                await AC.setRoster(
                    h,
                    roster([
                        { id: ctx.tabA.tabId, name: "english one", blockId: ctx.tabA.blockId, transcriptPath: ctx.transcriptA },
                        { id: ctx.tabB.tabId, name: "english two", blockId: ctx.tabB.blockId, transcriptPath: ctx.transcriptB },
                    ])
                );

                at = "reading the state through the stub";
                await readStateAgain(h);
            } catch (e) {
                ctx.arrangeError = `${at}: ${String(e?.message ?? e)}`;
            }
            return ctx;
        },

        async assert(h, ctx) {
            const steps = [];
            const { rec, run } = stepRunner(steps);
            if (ctx.arrangeError != null) {
                rec("0. the fixture agents, their transcripts, the fake and the study stub", false, ctx.arrangeError);
                return steps;
            }
            const A = ctx.tabA.tabId;
            const B = ctx.tabB.tabId;
            await h.cdp("Emulation.setFocusEmulationEnabled", { enabled: true });

            // the toggle as drawn in an agent's Chat, with where it sits against the model chip and what the empty box says.
            // The tip is read from `title` or, while the pointer is on the chip, from `data-arc-title`: TitleTipHost
            // (titletiphost.tsx) lifts a hovered element's `title` into that attribute while its tip shows, so `title` alone reads
            // empty under the pointer the step's own click leaves there, though the words are the app's
            const read = (id) =>
                h.ev(`(() => {
                    const flat = ${FLAT};
                    const layer = ${layerOf(id)};
                    const chip = layer?.querySelector("[data-chat-study]");
                    const input = layer?.querySelector("[data-chat-input]");
                    const near = [...(input?.parentElement?.querySelectorAll(":scope > [aria-hidden]") ?? [])].map(flat);
                    const inBox = [...(layer?.querySelector("[data-chat-box]")?.querySelectorAll("[aria-hidden]") ?? [])].map(flat);
                    const placeholder = [...near, ...inBox].find((t) => /^(Reply|Write) to /.test(t)) ?? null;
                    if (!chip) return { drawn: false, placeholder };
                    const level = chip.querySelector("[data-chat-study-level]");
                    const model = layer.querySelector("[data-chat-footer-group] [data-chat-model], [data-chat-footer-group] [data-chat-model-label]");
                    const c = chip.getBoundingClientRect();
                    const m = model ? model.getBoundingClientRect() : null;
                    return {
                        drawn: true,
                        state: chip.getAttribute("data-chat-study"),
                        pressed: chip.getAttribute("aria-pressed"),
                        // the badge draws one word; the state's words are its screen-reader text (studytogglechip.tsx)
                        badge: flat(chip.querySelector("[data-chat-study-badge]")),
                        textShown: (() => { const t = chip.querySelector("[data-chat-study-text]"); return t != null && t.getBoundingClientRect().width > 1; })(),
                        text: flat(chip.querySelector("[data-chat-study-text]")),
                        title: chip.getAttribute("title") ?? chip.getAttribute("data-arc-title") ?? "",
                        level: level ? flat(level) : null,
                        inFooter: !!layer.querySelector("[data-chat-footer-group]")?.contains(chip),
                        leftOfModel: m != null && c.right <= m.left + 1,
                        placeholder,
                    };
                })()`);
            const drawn = (id, state) => polishWaitFor(h, `${chipOf(id)}?.getAttribute("data-chat-study") === ${JSON.stringify(state)}`, WAIT_MS);

            // 1. off: the plain words, in the footer left of the model chip, and the box's usual line
            await run("1. off", async (name) => {
                await AC.focusAgent(h, A);
                const up = await drawn(A, "off");
                await polishNap(400);
                const got = await read(A);
                await shot(h, "1-off");
                rec(
                    `${name}: [data-chat-study="off"] draws the badge "ENG" (its words "${OFF_TEXT}" for a screen reader only) with aria-pressed false and no level, sits in [data-chat-footer-group] left of the model chip, and the empty box says "Reply to <agent>, @ to mention, / for commands"`,
                    up &&
                        got.drawn &&
                        got.badge === "ENG" &&
                        got.textShown === false &&
                        got.text === OFF_TEXT &&
                        got.pressed === "false" &&
                        got.level === null &&
                        got.inFooter &&
                        got.leftOfModel &&
                        OFF_PLACEHOLDER.test(got.placeholder ?? ""),
                    got
                );
            });

            // 2. a click turns it on: StudySet reaches the stub, the pill reads "English" and the level, the box asks for English
            await run("2. click on", async (name) => {
                await clearCalls(h);
                const clicked = await click(h, chipOf(A));
                const sent = await until(async () => (await setCalls(h)).length > 0, WAIT_MS);
                const up = await drawn(A, "on");
                await polishNap(400);
                const calls = await setCalls(h);
                const got = await read(A);
                await shot(h, "2-click-on");
                rec(
                    `${name}: a click sends one studyset with englishonly true, then [data-chat-study="on"] draws the badge "ENG" (its words "${ON_TEXT}") with aria-pressed true and the level "Easy" in [data-chat-study-level], and the empty box says "Write to <agent> in English. Stuck? Vietnamese is fine."`,
                    clicked &&
                        sent &&
                        up &&
                        calls.length === 1 &&
                        calls[0].data?.englishonly === true &&
                        got.badge === "ENG" &&
                        got.text === ON_TEXT &&
                        got.pressed === "true" &&
                        got.level === "Easy" &&
                        got.title.includes("level Easy") &&
                        ON_PLACEHOLDER.test(got.placeholder ?? ""),
                    { clicked, sent, up, calls, got }
                );
            });

            // 3. the other agent: one flag for every agent, so the same pill and the English line, and no new write
            await run("3. other agent", async (name) => {
                await clearCalls(h);
                await AC.focusAgent(h, B);
                const up = await drawn(B, "on");
                await polishNap(400);
                const calls = await setCalls(h);
                const got = await read(B);
                await shot(h, "3-other-agent");
                rec(
                    `${name}: the second agent's [data-chat-study] is on too: "${ON_TEXT}" with the level "Easy", its box saying "Write to <agent> in English. Stuck? Vietnamese is fine.", and nothing was written to get there`,
                    up &&
                        got.drawn &&
                        got.text === ON_TEXT &&
                        got.level === "Easy" &&
                        got.inFooter &&
                        got.leftOfModel &&
                        ON_PLACEHOLDER.test(got.placeholder ?? "") &&
                        calls.length === 0,
                    { up, calls, got }
                );
            });

            // 4. a click there turns it off for both agents
            await run("4. click off", async (name) => {
                await clearCalls(h);
                const clicked = await click(h, chipOf(B));
                const sent = await until(async () => (await setCalls(h)).length > 0, WAIT_MS);
                const up = await drawn(B, "off");
                await polishNap(400);
                const calls = await setCalls(h);
                const gotB = await read(B);
                await shot(h, "4-click-off");
                await AC.focusAgent(h, A);
                const upA = await drawn(A, "off");
                const gotA = await read(A);
                rec(
                    `${name}: a click on the second agent's pill sends one studyset with englishonly false, it reads "${OFF_TEXT}" with the usual "Reply to <agent>, …" line, and the first agent's chip reads off too`,
                    clicked &&
                        sent &&
                        up &&
                        calls.length === 1 &&
                        calls[0].data?.englishonly === false &&
                        gotB.text === OFF_TEXT &&
                        gotB.pressed === "false" &&
                        OFF_PLACEHOLDER.test(gotB.placeholder ?? "") &&
                        upA &&
                        gotA.text === OFF_TEXT &&
                        OFF_PLACEHOLDER.test(gotA.placeholder ?? ""),
                    { clicked, sent, up, calls, gotB, upA, gotA }
                );
            });

            // 5. inside the English hours the stub answers with until: "18:00": the pill names when they end
            await run("5. on inside the hours", async (name) => {
                await setInHours(h, true);
                await clearCalls(h);
                const clicked = await click(h, chipOf(A));
                const sent = await until(async () => (await setCalls(h)).length > 0, WAIT_MS);
                const up = await drawn(A, "on");
                await polishNap(400);
                const calls = await setCalls(h);
                const got = await read(A);
                await shot(h, "5-on-inside-hours");
                rec(
                    `${name}: a click sends one studyset with englishonly true, then the pill reads "${ON_UNTIL_TEXT}" (the state's until "18:00") with the level "Easy" beside it, and its tip names 18:00`,
                    clicked &&
                        sent &&
                        up &&
                        calls.length === 1 &&
                        calls[0].data?.englishonly === true &&
                        got.text === ON_UNTIL_TEXT &&
                        got.pressed === "true" &&
                        got.level === "Easy" &&
                        got.title.includes("18:00") &&
                        ON_PLACEHOLDER.test(got.placeholder ?? ""),
                    { clicked, sent, up, calls, got }
                );
            });

            // 6. a turn-off inside the hours is off for today, for every agent: the stub answers with offtoday: true
            await run("6. off for today", async (name) => {
                await clearCalls(h);
                const clicked = await click(h, chipOf(A));
                const sent = await until(async () => (await setCalls(h)).length > 0, WAIT_MS);
                const up = await drawn(A, "off");
                await polishNap(400);
                const calls = await setCalls(h);
                const gotA = await read(A);
                await shot(h, "6-off-for-today");
                await AC.focusAgent(h, B);
                const upB = await drawn(B, "off");
                await polishNap(400);
                const gotB = await read(B);
                rec(
                    `${name}: a click on the pill sends one studyset with englishonly false, then it reads "${OFF_TODAY_TEXT}" (the state's offtoday true) with aria-pressed false, no level, a tip that says when it turns back on (09:00), the usual "Reply to <agent>, …" line, and the second agent's chip reads the same`,
                    clicked &&
                        sent &&
                        up &&
                        calls.length === 1 &&
                        calls[0].data?.englishonly === false &&
                        gotA.text === OFF_TODAY_TEXT &&
                        gotA.pressed === "false" &&
                        gotA.level === null &&
                        /turns back on/i.test(gotA.title) &&
                        gotA.title.includes("09:00") &&
                        OFF_PLACEHOLDER.test(gotA.placeholder ?? "") &&
                        upB &&
                        gotB.text === OFF_TODAY_TEXT &&
                        OFF_PLACEHOLDER.test(gotB.placeholder ?? ""),
                    { clicked, sent, up, calls, gotA, upB, gotB }
                );
            });

            // 7. a click while it is off for today turns it on again, now: studyset englishonly true, and the pill is back
            await run("7. click while off for today", async (name) => {
                const before = await read(B);
                await clearCalls(h);
                const clicked = await click(h, chipOf(B));
                const sent = await until(async () => (await setCalls(h)).length > 0, WAIT_MS);
                const up = await drawn(B, "on");
                await polishNap(400);
                const calls = await setCalls(h);
                const got = await read(B);
                await shot(h, "7-click-off-for-today");
                rec(
                    `${name}: the pill reads "${OFF_TODAY_TEXT}" before the click, which sends one studyset with englishonly true, and then it reads "${ON_UNTIL_TEXT}" again with the English line in the box`,
                    before.text === OFF_TODAY_TEXT &&
                        clicked &&
                        sent &&
                        up &&
                        calls.length === 1 &&
                        calls[0].data?.englishonly === true &&
                        got.text === ON_UNTIL_TEXT &&
                        got.pressed === "true" &&
                        ON_PLACEHOLDER.test(got.placeholder ?? ""),
                    { before, clicked, sent, up, calls, got }
                );
            });

            return steps;
        },

        async teardown(h, ctx) {
            const step = async (what, fn) => {
                try {
                    await fn();
                } catch (e) {
                    console.error(`study-toggle teardown: ${what} failed: ${e?.message ?? e}`);
                }
            };
            await step("remove the fake", () => h.ev(`(() => { delete window.__chatSuggestFake; return true; })()`));
            await step("remove the study stub", () => removeStub(h));
            await step("restore the roster", () => AC.restoreRoster(h));
            await step("close the fixture tabs", () => closeTabs(h, ctx));
            await step("restore the keys", () =>
                h.ev(`(() => {
                    for (const [k, v] of Object.entries(${JSON.stringify(ctx.prev ?? {})})) {
                        if (v == null) localStorage.removeItem(k);
                        else localStorage.setItem(k, v);
                    }
                    return true;
                })()`)
            );
            // the page held the stub's state in its study atom: a reload puts the real one back
            await step("reload onto the live roster", () => ahReload(h));
            if (ctx.dir) await step(`remove ${ctx.dir}`, () => rmSync(ctx.dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 }));
            await step("go home", () => h.goto("cockpit"));
        },
    };

    return [toggleScenario];
}
