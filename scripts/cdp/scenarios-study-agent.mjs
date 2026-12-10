// English study mode, five more features (docs/superpowers/specs/2026-12-10-study-five-features-design.md, decision 5): the New
// study agent button, the palette row and the English tutor pill. The scenario study-agent:
//
//   1. button: the Study header has a New study agent button (data-study-new-agent), a button in the header, drawn and
//      enabled, and the DEV launch hook (__waveStudyAgentLaunch) is on with nothing recorded yet.
//   2. click: one click records one launch and opens no agent: in No folder (the folder wavesrv made, filed under Home), with
//      ARC_STUDY_AGENT=1 in its environment, labelled English tutor, on sonnet, and with the tutor prompt of the page's own
//      module as its first message, which names /study. No pending launch was added: launchAgent never ran.
//   3. palette: the palette (Ctrl/Cmd+P) lists the row New study agent (cmd:new-study-agent); running it closes the palette
//      and records a second launch, the same as the first.
//   4. pill: a Chat whose block meta carries cmd:env ARC_STUDY_AGENT=1 shows the pill "English · tutor" while the English only
//      toggle is off: a span (no button, no aria-pressed) with the level beside it and a tip saying it is always on, a click on
//      it sends no StudySet, and the empty box asks for English; another agent in the same run still reads "English: off".
//
// The study RPCs are stubbed in the page, as scenarios-study-surface.mjs does with installMock: window.__studyAgentMock answers
// studystate (English only off, Medium), studyset, studyoverview and studywords from its own data and records every studyset;
// no real agent opens (the launch hook records instead) and no model is called. Every other call goes on to whatever client
// was installed before. Two fixture Claude agents over real tabs and the page's dev mock roster, as scenarios-study-toggle.mjs
// makes them. Clicks are real CDP input events.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";

const NAME = "study-agent";
const WAIT_MS = 15000;
const SHORT_MS = 5000;
const PROJECT = "verify-study-agent";
const MOCK_KEY = "__studyAgentMock";
const TOUR_KEY = "study.tour.offered";

const TUTOR_TEXT = "English · tutor";
const OFF_TEXT = "English: off";
const LEVEL = "Medium";
const ENGLISH_PLACEHOLDER = /^Write to .+ in English\. Stuck\? Vietnamese is fine\.$/;
const PLAIN_PLACEHOLDER = /^Reply to .+, @ to mention, \/ for commands$/;

// Mod is Command on a Mac and Control elsewhere, as the palette's own toggle reads it
const MOD_JS = process.platform === "darwin" ? "metaKey: true" : "ctrlKey: true";
const PALETTE_INPUT = `document.querySelector('input[data-palette-input]')`;
const PALETTE_TOGGLE = `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', code: 'KeyP', ${MOD_JS}, bubbles: true }))`;
const PALETTE_ROW = `document.querySelector('button[data-palette-key="cmd:new-study-agent"]')`;

const FLAT = `((el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim())`;
const SURF = `document.querySelector("[data-study-surface]")`;
const NEW_AGENT = `document.querySelector("[data-study-surface] [data-study-new-agent]")`;
const layerOf = (id) => `document.querySelector('[data-agent-chat="${id}"]')`;
const chipOf = (id) => `${layerOf(id)}?.querySelector("[data-chat-study]")`;
const HOOK = `globalThis.__waveStudyAgentLaunch`;

export default function (kit) {
    const { waveService, polishWaitFor, polishNap, ahReload, GRID_KEY, GRID_EMPTY } = kit;
    const { makeTab, closeTabs } = AC.tabFixtures({ waveService });

    // A mouse click at the middle of the element `expr` evaluates to; false when none is drawn. Something still moving into
    // place (a chip folding in) is clicked where it settles.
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
            await h.shot(`cdp-shots/study-agent-${name}.png`);
        } catch (e) {
            console.error(`study-agent: the shot ${name} failed: ${e?.message ?? e}`);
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

    // --- the study stub ---------------------------------------------------------------------------------------------

    // Answers the study calls the Study surface and the toggle make from data of its own (English only off at Medium, nothing
    // practised yet), and records every studyset in window.<MOCK_KEY>.calls. Any other command goes on to the client installed
    // before (or wavesrv): the person's real study data is never read or written.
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
                state: { englishonly: false, level: ${JSON.stringify(LEVEL)}, levelsince: 0, offdays: 0, nudge: false, todaydone: 0, due: 0, words: 0, notesdir: "" },
            };
            const emptyOverview = { englishpct: 0, englishpctlast: 0, mistakespermsg: 0, mistakespermsglast: 0, viopened: 0, replies: 0, practicedays: 0, weeks: [], mistakes: [], recaps: [], learned: 0, due: 0 };
            api.setMockRpcClient({
                mockWshRpcCall(client, command, data, opts) {
                    switch (command) {
                        case "studystate":
                            return Promise.resolve({ ...m.state });
                        case "studyset":
                            m.calls.push({ command, data });
                            if (data?.englishonly != null) m.state.englishonly = data.englishonly;
                            if (data?.level) m.state.level = data.level;
                            return Promise.resolve({ ...m.state });
                        case "studyoverview":
                            return Promise.resolve(JSON.parse(JSON.stringify(emptyOverview)));
                        case "studywords":
                            return Promise.resolve({ words: [], mistakes: [] });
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
    const toggleState = (h) => h.ev(`window.${MOCK_KEY}?.state?.englishonly ?? null`);

    // the launch hook: on, nothing recorded; the page's own tutor prompt and how many launches are still booting
    const hookOn = (h) => h.ev(`(() => { ${HOOK}?.setHook(true); ${HOOK}?.clear(); return typeof ${HOOK}?.launches === "function"; })()`);
    const hookOff = (h) => h.ev(`(() => { ${HOOK}?.setHook(false); ${HOOK}?.clear(); return true; })()`);
    const launches = (h) => h.ev(`${HOOK}?.launches() ?? null`);
    const tutorPrompt = (h) =>
        AC.agentPage(
            h,
            `const A = await mod("app/view/study/studyagent.ts");
            return A.tutorPrompt();`
        );
    const pendingLaunches = (h) =>
        AC.agentPage(
            h,
            `const model = agentsModel();
            return globalStore.get(model.pendingLaunchesAtom).length;`
        );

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

    // a launch as the hook records it, against what step 2 wants of it
    const launchOk = (l, folderTail, task) =>
        l != null &&
        typeof l.projectPath === "string" &&
        l.projectPath.replace(/\\/g, "/").endsWith(folderTail) &&
        l.projectName === "Home" &&
        l.label === "English tutor" &&
        l.env?.ARC_STUDY_AGENT === "1" &&
        Object.keys(l.env).length === 1 &&
        JSON.stringify(l.extraArgs) === JSON.stringify(["--model", "sonnet"]) &&
        l.task === task;

    const scenario = {
        name: NAME,
        surface: "study",
        async arrange(h) {
            const ctx = { dir: mkdtempSync(join(tmpdir(), "verify-study-agent-")), prev: {} };
            let at = "reading the keys";
            try {
                for (const k of [GRID_KEY, "agent.chatmode", TOUR_KEY]) ctx.prev[k] = await h.ev(`localStorage.getItem(${JSON.stringify(k)})`);

                at = "writing the transcripts";
                // a finished turn that is no question, so no suggested-reply chip takes the box's line from its placeholder
                const turn = (file, text) =>
                    AC.writeTranscript(ctx.dir, file, [
                        AC.userText("add a retry to the sync client", { cwd: ctx.dir, ts: new Date(Date.now() - 600_000).toISOString() }),
                        AC.assistantText(text, { cwd: ctx.dir, ts: new Date(Date.now() - 598_000).toISOString() }),
                    ]);
                // no question mark: a reply that asks something gets suggested-reply chips, whose "Tab for suggestions" line takes the
                // box's place from the English one under test
                ctx.transcriptTutor = turn("study-agent-tutor", "Hi! I am your English tutor. We can practice in this chat.");
                ctx.transcriptPlain = turn("study-agent-plain", "Done: the sync client now retries 3 times, 2 seconds apart.");

                at = "resetting the stores";
                await h.ev(`localStorage.setItem(${JSON.stringify(GRID_KEY)}, ${JSON.stringify(JSON.stringify(GRID_EMPTY))})`);
                await h.ev(`localStorage.removeItem("agent.chatmode")`);
                // the first-time tour must not cover the header under test
                await h.ev(`localStorage.setItem(${JSON.stringify(TOUR_KEY)}, "true")`);
                if (!(await ahReload(h))) throw new Error("the page did not come back after the reload");
                await h.goto("study");

                at = "making the tabs";
                // the tutor's block carries the mark as launchAgent writes it: block meta cmd:env
                ctx.tabTutor = await makeTab(h, ctx, {
                    label: "english tutor",
                    blockMeta: { view: "term", "cmd:env": { ARC_STUDY_AGENT: "1" } },
                });
                ctx.tabPlain = await makeTab(h, ctx, { label: "plain agent" });

                at = "installing the fake, the study stub and the launch hook";
                // no chip and no model call for the finished turns
                await h.ev(`(() => { window.__chatSuggestFake = () => []; return true; })()`);
                await installStub(h);
                if (!(await hookOn(h))) throw new Error("the page has no __waveStudyAgentLaunch hook (a production build?)");

                at = "setting the roster";
                await AC.setRoster(
                    h,
                    roster([
                        { id: ctx.tabTutor.tabId, name: "english tutor", blockId: ctx.tabTutor.blockId, transcriptPath: ctx.transcriptTutor },
                        { id: ctx.tabPlain.tabId, name: "plain agent", blockId: ctx.tabPlain.blockId, transcriptPath: ctx.transcriptPlain },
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
                rec("0. the fixture agents, their transcripts, the study stub and the launch hook", false, ctx.arrangeError);
                return steps;
            }
            await h.cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
            await h.goto("study");
            const task = await tutorPrompt(h);

            // 1. the Study header's button
            await run("1. button", async (name) => {
                const up = await polishWaitFor(h, `!!${NEW_AGENT}`, WAIT_MS);
                await polishNap(400);
                const got = await h.ev(`(() => {
                    const flat = ${FLAT};
                    const b = ${NEW_AGENT};
                    if (!b) return null;
                    const r = b.getBoundingClientRect();
                    return { tag: b.tagName, text: flat(b), inHeader: !!b.closest("header"), visible: r.width > 0 && r.height > 0, disabled: b.disabled === true };
                })()`);
                const recorded = await launches(h);
                await shot(h, "1-button");
                rec(
                    `${name}: the Study header draws a New study agent button ([data-study-new-agent]) that is a button in the header, visible and enabled, and the launch hook is on with nothing recorded`,
                    up &&
                        got != null &&
                        got.tag === "BUTTON" &&
                        got.text === "New study agent" &&
                        got.inHeader &&
                        got.visible &&
                        !got.disabled &&
                        Array.isArray(recorded) &&
                        recorded.length === 0 &&
                        task.includes("/study"),
                    { up, got, recorded, tutorPromptNamesStudy: task.includes("/study") }
                );
            });

            // 2. a click starts the agent as the hook records it, and opens none
            await run("2. click", async (name) => {
                const pendingBefore = await pendingLaunches(h);
                const clicked = await click(h, NEW_AGENT);
                const got = await until(async () => ((await launches(h)) ?? []).length >= 1, WAIT_MS);
                await polishNap(400);
                const recorded = (await launches(h)) ?? [];
                const pendingAfter = await pendingLaunches(h);
                rec(
                    `${name}: one click records exactly one launch, in No folder (filed under Home), labelled English tutor, on sonnet, with ARC_STUDY_AGENT=1 as its whole environment and the page's own tutor prompt (which names /study) as its first message, and opens no agent (no pending launch added)`,
                    clicked &&
                        got &&
                        recorded.length === 1 &&
                        launchOk(recorded[0], "/no-folder", task) &&
                        recorded[0].task.includes("/study") &&
                        pendingAfter === pendingBefore,
                    { clicked, recorded: recorded.map((l) => ({ ...l, task: `${l.task.slice(0, 60)}… (${l.task.length} chars)` })), pendingBefore, pendingAfter }
                );
            });

            // 3. the palette row records a second launch
            await run("3. palette", async (name) => {
                // Ctrl+P toggles, so a palette an earlier step left open is closed first
                if (await h.ev(`!!${PALETTE_INPUT}`)) {
                    await h.ev(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }))`);
                    await polishWaitFor(h, `!${PALETTE_INPUT}`, 2000);
                }
                await h.ev(PALETTE_TOGGLE);
                const opened = await polishWaitFor(h, `!!${PALETTE_INPUT}`, 3000);
                await h.ev(`${PALETTE_INPUT}?.focus()`);
                await h.cdp("Input.insertText", { text: "new study agent" });
                const listed = await polishWaitFor(h, `!!${PALETTE_ROW}`, WAIT_MS);
                await polishNap(300);
                const row = await h.ev(`(() => {
                    const flat = ${FLAT};
                    const b = ${PALETTE_ROW};
                    return b ? { text: flat(b) } : null;
                })()`);
                await shot(h, "3-palette");
                const before = ((await launches(h)) ?? []).length;
                const clicked = await click(h, PALETTE_ROW);
                const got = await until(async () => ((await launches(h)) ?? []).length > before, WAIT_MS);
                const closed = await polishWaitFor(h, `!${PALETTE_INPUT}`, 4000);
                const recorded = (await launches(h)) ?? [];
                rec(
                    `${name}: the palette lists a New study agent row (cmd:new-study-agent), running it closes the palette and records a second launch, the same as the first (No folder, ARC_STUDY_AGENT=1, the tutor prompt)`,
                    opened &&
                        listed &&
                        row != null &&
                        row.text.includes("New study agent") &&
                        clicked &&
                        got &&
                        closed &&
                        recorded.length === 2 &&
                        launchOk(recorded[1], "/no-folder", task) &&
                        JSON.stringify(recorded[1]) === JSON.stringify(recorded[0]),
                    { opened, listed, row, clicked, got, closed, count: recorded.length, second: recorded[1] == null ? null : { ...recorded[1], task: `(${recorded[1].task.length} chars)` } }
                );
            });

            // 4. the study agent's Chat: the fixed pill while the toggle is off
            await run("4. pill", async (name) => {
                const T = ctx.tabTutor.tabId;
                const P = ctx.tabPlain.tabId;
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
                            tag: chip.tagName,
                            state: chip.getAttribute("data-chat-study"),
                            fixed: chip.hasAttribute("data-chat-study-fixed"),
                            pressed: chip.getAttribute("aria-pressed"),
                            text: flat(chip.querySelector("[data-chat-study-text]")),
                            title: chip.getAttribute("title") ?? chip.getAttribute("data-arc-title") ?? "",
                            level: level ? flat(level) : null,
                            inFooter: !!layer.querySelector("[data-chat-footer-group]")?.contains(chip),
                            leftOfModel: m != null && c.right <= m.left + 1,
                            placeholder,
                        };
                    })()`);
                const drawn = (id) => polishWaitFor(h, `!!${chipOf(id)}`, WAIT_MS);

                await AC.focusAgent(h, T);
                const upTutor = await drawn(T);
                // the pill folds in on the first read of the state: it is read and clicked where it settles
                await polishNap(600);
                const tutor = await read(T);
                const toggleBefore = await toggleState(h);
                await shot(h, "4-pill");
                // What's new's picture of this feature (CHANGELOG's big line)
                await h.whatsnewShot("study-agent", { selector: `[data-agent-chat="${T}"]`, version: "1.18.0" }).catch((e) => console.log(`whatsnew shot study-agent: ${e.message}`));
                // a click on a pill that is no switch sends nothing and changes nothing
                const clicked = await click(h, chipOf(T));
                await polishNap(300);
                const afterClick = await read(T);
                const calls = await setCalls(h);
                const toggleAfter = await toggleState(h);

                // the other agent in the same run still follows the switch
                await AC.focusAgent(h, P);
                const upPlain = await drawn(P);
                await polishNap(600);
                const plain = await read(P);
                rec(
                    `${name}: while English only is off, the study agent's [data-chat-study] is the fixed pill "${TUTOR_TEXT}" (a span, [data-chat-study-fixed], state on, no aria-pressed) with the level "${LEVEL}" beside it, in the footer left of the model chip, its tip says it is always on for this agent, a click on it sends no studyset and changes nothing, and its empty box says "Write to <agent> in English. Stuck? Vietnamese is fine."; the other agent reads "${OFF_TEXT}" with the usual "Reply to <agent>, …" line`,
                    upTutor &&
                        tutor.drawn &&
                        tutor.tag === "SPAN" &&
                        tutor.fixed === true &&
                        tutor.state === "on" &&
                        tutor.pressed === null &&
                        tutor.text === TUTOR_TEXT &&
                        tutor.level === LEVEL &&
                        tutor.inFooter &&
                        tutor.leftOfModel &&
                        /always on/i.test(tutor.title) &&
                        ENGLISH_PLACEHOLDER.test(tutor.placeholder ?? "") &&
                        toggleBefore === false &&
                        clicked &&
                        calls.length === 0 &&
                        toggleAfter === false &&
                        afterClick.text === TUTOR_TEXT &&
                        afterClick.state === "on" &&
                        upPlain &&
                        plain.drawn &&
                        plain.tag === "BUTTON" &&
                        plain.state === "off" &&
                        plain.pressed === "false" &&
                        plain.text === OFF_TEXT &&
                        PLAIN_PLACEHOLDER.test(plain.placeholder ?? ""),
                    { upTutor, tutor, toggleBefore, clicked, afterClick, calls, toggleAfter, upPlain, plain }
                );
            });

            return steps;
        },

        async teardown(h, ctx) {
            const step = async (what, fn) => {
                try {
                    await fn();
                } catch (e) {
                    console.error(`study-agent teardown: ${what} failed: ${e?.message ?? e}`);
                }
            };
            await step("close the palette", async () => {
                if (await h.ev(`!!${PALETTE_INPUT}`)) {
                    await h.ev(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }))`);
                }
            });
            await step("turn the launch hook off", () => hookOff(h));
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

    return [scenario];
}
