// save-design-handoff: Save for later on the plan Handoff card in Chat
// (docs/superpowers/specs/2026-12-17-save-to-initiative-design.md, plan 2026-12-17-save-to-initiative.md Task 2; board
// Handoff.dc.html). Under the four choices of the handoff card sit a rule, "Not building it yet?" and one row of Arc's own,
// Save for later, with a bookmark in place of a letter. A press keeps the plan as a later chunk of an initiative (the agent's
// own when it is linked, else the picker at the press), arms the agent's sleep, answers the agent's ask in words that say the
// plan is not to be built, and toasts with Undo and Move to…; the answered ask folds into "✓ Saved for later · <initiative>".
// It is written against the plan's DOM contract, not against the components:
//   the row          [data-chat-hcard-save] (a button; the bookmark icon is its svg), [data-chat-hcard-save-detail],
//                    [data-chat-hcard-save-error] on a save that did not happen; the block holds "Not building it yet?"
//   the ✓ row        [data-chat-bscard-done="handoff"]: "Saved for later · <initiative>", or "Handoff · You replied"
//   the picker       [data-initiative-picker][aria-label="Save for later in…" | "Move to…"] with [data-picker-row="effort:<oid>"]
//   the toast        [data-notification-toast], its buttons [data-notification-action] (Undo) and [data-notification-action-alt]
//                    (Move to…)
//
// One fixture Claude agent over a real tab (no controller: nothing runs), a mock roster row for it that switches between
// linked to an initiative and linked to none, a throwaway git project registered with the app holding a plan file, a fixture
// transcript the steps append to the way Claude Code writes it, and four real initiatives with plan chunks (the picker leaves
// ideas out). No agent is launched. The page's own `answeragent` and `agentssleepaftersave` calls are recorded and never
// forwarded, as chat-verdict-handoff does it for the answer: no real agent gets an answer, and none is put to sleep. A failed
// write is made by the page's `effortmutate` refusing once, when a step asks it to. Teardown deletes every initiative of the
// fixture project, closes the toasts and the picker, puts the roster, the grid and the chat modes back and removes the folders.
//
// A save that does not happen is told where the person will see it: on the card's error line while the card is up (H-answered:
// the ask was answered on another surface while the picker was open, the card still drawn; H-fails: the write was refused), else
// in a toast, "Couldn't save it for later" (H-cleared: the ask left the agent's row while the picker was open, which is what an
// answer typed in the terminal does, so the card is gone and the picker, which lives in the cockpit root, is not).
//
// H-card calls h.whatsnewShot("save-for-later", { selector }) on the card: the picture the CHANGELOG line's
// `<!-- shot: … -->` names.

import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";
import { placedAt } from "./scenarios-save-later.mjs";

const NAME = "save design handoff";
const PROJECT = "verify-save-design-handoff";
const SESSION = "save-design-handoff-main";
const PLAN_REL = "docs/superpowers/plans/2026-12-17-save-design-fixture.md";
const PLAN_TITLE = "Save design fixture plan";
const TITLE = {
    linked: "Save design handoff linked",
    other: "Save design handoff other",
    third: "Save design handoff third",
    fourth: "Save design handoff fourth",
};
// each initiative's plan chunks: the picker only lists initiatives with a plan, and a saved plan is never one of them
const plan = (key) => [`${key} plan one`, `${key} plan two`];
const WAIT_MS = 15000;
const SHORT_MS = 5000;

const PLAN_TEXT = [
    `# ${PLAN_TITLE}`,
    "",
    "**Goal:** a plan the handoff card can keep.",
    "",
    "### Task 1: The first part",
    "**Depends on:** none",
    "",
    "Do it.",
    "",
    "### Task 2: The second part",
    "**Depends on:** Task 1",
    "",
    "Do it after.",
    "",
].join("\n");

// the words Save for later answers the ask with (handoffsave.ts handoffSavedAnswer)
const savedAnswer = (initiative) =>
    `Saved for later in “${initiative}”. The plan is kept there and is not to be built now: write nothing, start nothing, and stop.`;
const OTHER_WORDS = "not now, ask me again tomorrow";

const FLAT = `((el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim())`;
const layerOf = (id) => `document.querySelector('[data-agent-chat="${id}"]')`;
const CARD = `document.querySelector('[data-chat-ask] [data-chat-bscard-kind="handoff"]')`;
const toastBody = (text) =>
    `([...document.querySelectorAll("[data-notification-toast]")].find((t) => (t.textContent || "").includes(${JSON.stringify(text)})) ?? null)`;
const toastButton = (text, sel) => `(${toastBody(text)}?.parentElement?.querySelector(${JSON.stringify(sel)}) ?? null)`;
const pickerSel = (title) => `[data-initiative-picker][aria-label=${JSON.stringify(title)}]`;
const rowOf = (ref) => `document.querySelector(${JSON.stringify(`[data-initiative-picker] [data-picker-row="${ref}"]`)})`;
const oref = (oid) => `effort:${oid}`;
const center = (expr) =>
    `(() => { const el = ${expr}; if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`;

export default function (kit) {
    const { waveService, polishWaitFor, polishNap, ahReload, waitForProjectInConfig, GRID_KEY, GRID_EMPTY } = kit;
    const { makeTab, closeTabs } = AC.tabFixtures({ waveService });

    const append = (ctx, ...lines) => appendFileSync(ctx.transcript, lines.join("\n") + "\n");
    // a record's time: real time, strictly after the one before, so the transcript reads in the order it was written
    const stamp = (ctx) => {
        ctx.last = Math.max((ctx.last ?? 0) + 1, Date.now());
        return { cwd: ctx.cwd, ts: new Date(ctx.last).toISOString() };
    };
    const question = (ctx, text) => ({
        question: text,
        header: "Handoff",
        multiSelect: false,
        options: [
            { label: "Arc engine (Recommended)", description: "Run it now with the engine." },
            { label: "Arc engine, queued" },
            { label: "Inline in this session" },
            { label: "Subagent-driven" },
        ],
    });
    // the ask the roster row carries: its own id per step, so the lock one step's answer sets never holds the next
    const askOf = (ctx, n, text) => ({ askId: `shd-ask-${n}`, oref: `block:${ctx.tab.blockId}`, questions: [question(ctx, text)] });
    const planAsk = (ctx) => `The plan is ready at \`${ctx.plan}\`. How should it be built?`;
    const NO_FILE_ASK = "The plan is written. How should it be built?";

    async function until(fn, ms = 8000) {
        const end = Date.now() + ms;
        while (Date.now() < end) {
            try {
                const v = await fn();
                if (v) return v;
            } catch {
                // the next poll tries again
            }
            await polishNap(200);
        }
        return null;
    }
    const key = (h, k) => h.cdp("Input.dispatchKeyEvent", k);
    async function escape(h) {
        for (const type of ["keyDown", "keyUp"]) await key(h, { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    }
    // a real press and release (a click)
    async function pressAt(h, at) {
        if (at == null) return false;
        const x = Math.round(at.x);
        const y = Math.round(at.y);
        await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
        for (const type of ["mousePressed", "mouseReleased"]) {
            await h.cdp("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
        }
        return true;
    }
    // presses the element `expr` names at its centre; the point it pressed, or null when there was no such element
    async function pressElement(h, expr) {
        await h.ev(`(() => { ${expr}?.scrollIntoView?.({ block: "nearest" }); return true; })()`);
        const at = await h.ev(center(expr));
        return (await pressAt(h, at)) ? { x: Math.round(at.x), y: Math.round(at.y) } : null;
    }
    const effortOf = async (h, oid) => (await h.rpc("effortget", { effortoid: oid }))?.effort ?? null;
    const chunkOf = (effort, label) => (effort?.chunks ?? []).find((c) => c.label === label) ?? null;
    async function deleteFixtures(h) {
        const efforts = (await h.rpc("effortlist", {}))?.efforts ?? [];
        for (const e of efforts.filter((x) => x.project === PROJECT)) {
            await h.rpc("effortdelete", { effortoid: e.oref.replace(/^effort:/, "") }).catch(() => {});
        }
    }
    const clearToasts = (h) =>
        AC.agentPage(h, `const S = await mod("app/cockpit/notificationstore.ts"); globalStore.set(S.toastsAtom, []); return true;`);
    // A second save of one plan updates the chunk the first made, wherever that is (plan decision 3), so each step that wants
    // a chunk made, or the picker, starts with the plan's chunk taken out of every initiative; the page then reads the
    // initiatives again, which its card names the target from
    async function clearSaved(h, ctx) {
        for (const oid of Object.values(ctx.oid)) {
            const effort = await effortOf(h, oid);
            if (chunkOf(effort, PLAN_TITLE) != null) {
                await h.rpc("effortmutate", { effortoid: oid, ops: [{ op: "removeChunk", chunk: PLAN_TITLE }], author: "you" });
            }
        }
        await AC.agentPage(h, `const C = await mod("app/view/agents/conductorsummarystore.ts"); await C.loadConductorSummaries(); return true;`);
    }

    // the roster row of the one agent: asking `ctx.ask`, linked to the first initiative or to none
    const rosterRows = (ctx) => [
        {
            project: PROJECT,
            task: "Save the plan",
            agent: "claude",
            model: "opus",
            state: ctx.ask != null ? "asking" : "idle",
            ...(ctx.ask != null ? { blockedMs: 30_000, ask: ctx.ask } : { idleSince: ctx.idleSince }),
            usage: { contextpct: 42 },
            id: ctx.tab.tabId,
            name: NAME,
            blockId: ctx.tab.blockId,
            transcriptPath: ctx.transcript,
            ...(ctx.linked ? { effortId: ctx.oid.linked } : {}),
        },
    ];

    const scenario = {
        name: "save-design-handoff",
        surface: "agent",
        async arrange(h) {
            const ctx = {
                dir: mkdtempSync(join(tmpdir(), "verify-sdh-")),
                cwd: mkdtempSync(join(tmpdir(), "verify-sdh-project-")),
                prevGrid: await h.ev(`localStorage.getItem(${JSON.stringify(GRID_KEY)})`),
                prevModes: await h.ev(`localStorage.getItem("agent.chatmode")`),
                idleSince: Date.now() - 60_000,
                ask: null,
                linked: true,
                oid: {},
            };
            let at = "clearing what an earlier run left";
            try {
                await deleteFixtures(h);
                at = "making the project";
                const git = (...args) => execFileSync("git", ["-C", ctx.cwd, "-c", "user.email=v@v", "-c", "user.name=v", ...args], { stdio: "pipe" });
                git("init", "-q", "--initial-branch=main");
                writeFileSync(join(ctx.cwd, "README.md"), "# save design fixture\n");
                ctx.plan = join(ctx.cwd, ...PLAN_REL.split("/"));
                mkdirSync(dirname(ctx.plan), { recursive: true });
                writeFileSync(ctx.plan, PLAN_TEXT);
                git("add", ".");
                git("commit", "-qm", "seed");
                await h.rpc("createproject", { name: PROJECT, path: ctx.cwd });
                await waitForProjectInConfig(h, PROJECT);

                at = "writing the transcript";
                const base = Date.now() - 3_600_000;
                const o = (sec) => ({ cwd: ctx.cwd, ts: new Date(base + sec * 1000).toISOString() });
                ctx.transcript = AC.writeTranscript(ctx.dir, SESSION, [
                    AC.userText("write the plan for the fixture", o(0)),
                    AC.assistantText("The plan is written. It has two tasks.", o(2)),
                ]);
                ctx.last = Date.now();

                at = "making the initiatives";
                // oldest first, a beat apart: Recent orders by the last write, and the picker leaves out what has no plan
                for (const k of ["fourth", "third", "other", "linked"]) {
                    const made = await h.rpc("effortcreate", { title: TITLE[k], project: PROJECT, chunks: plan(k).map((label) => ({ label })) });
                    ctx.oid[k] = made.effortoid;
                    await polishNap(40);
                }

                at = "resetting the grid";
                await h.ev(`localStorage.setItem(${JSON.stringify(GRID_KEY)}, ${JSON.stringify(JSON.stringify(GRID_EMPTY))})`);
                await h.ev(`localStorage.removeItem("agent.chatmode")`);
                if (!(await ahReload(h))) throw new Error("the page did not come back after the reload");
                // the suggested replies' model call is answered with none: no haiku call runs
                await h.ev(`(() => { window.__chatSuggestFake = () => []; return true; })()`);
                await h.goto("agent");

                at = "making the tab";
                ctx.tab = await makeTab(h, ctx, { label: NAME, blockMeta: { view: "term", "agent:transcriptpath": ctx.transcript } });

                at = "setting the roster";
                await AC.setRoster(h, rosterRows(ctx));

                at = "recording the calls";
                // the page's own answeragent and agentssleepaftersave calls are recorded and resolved here, never forwarded; the
                // write of an initiative is recorded and passed on, and refused once when a step arms window.__sdhFail
                await h.ev(`(() => {
                    const c = window.TabRpcClient;
                    if (!c.__sdhOrig) {
                        c.__sdhOrig = c.wshRpcCall;
                        const call = c.wshRpcCall.bind(c);
                        c.wshRpcCall = (command, data, opts) => {
                            if (command === "answeragent") {
                                window.__sdhLog.push({ command, data });
                                return Promise.resolve(null);
                            }
                            if (command === "agentssleepaftersave") {
                                window.__sdhLog.push({ command, data });
                                return Promise.resolve(null);
                            }
                            if (command === "effortmutate") {
                                if (window.__sdhFail) {
                                    window.__sdhFail = false;
                                    window.__sdhLog.push({ command, data, refused: true });
                                    return Promise.reject(new Error("EC-TEST: the write was refused"));
                                }
                                window.__sdhLog.push({ command, data });
                            }
                            return call(command, data, opts);
                        };
                    }
                    window.__sdhLog = [];
                    window.__sdhFail = false;
                    return true;
                })()`);
            } catch (e) {
                ctx.arrangeError = `${at}: ${String(e?.message ?? e)}`;
            }
            return ctx;
        },

        async assert(h, ctx) {
            const steps = [];
            const rec = (step, ok, detail) => steps.push({ step, ok: ok === true, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
            if (ctx.arrangeError != null) {
                rec("0. the fixture agent, its project, its initiatives and its transcript", false, ctx.arrangeError);
                return steps;
            }
            const A = ctx.tab.tabId;
            const O = ctx.oid;
            const run = async (name, fn) => {
                try {
                    await fn(name);
                } catch (e) {
                    rec(name, false, `the step threw: ${String(e?.message ?? e)}`);
                }
            };
            const shot = async (name) => {
                try {
                    await h.shot(`cdp-shots/save-design-handoff-${name}.png`);
                } catch (e) {
                    console.error(`save-design-handoff: the shot ${name} failed: ${e?.message ?? e}`);
                }
            };
            let ask = 0;
            // the agent's side: the ask it waits on (a fresh one, never one an earlier step answered), linked to the first
            // initiative or to none
            const setAgent = async ({ linked = ctx.linked, text, noAsk = false } = {}) => {
                ctx.linked = linked;
                ctx.ask = noAsk ? null : askOf(ctx, ++ask, text ?? planAsk(ctx));
                if (!noAsk) {
                    append(ctx, AC.toolUse(`toolu_sdh_ask${ask}`, "AskUserQuestion", { questions: ctx.ask.questions }, stamp(ctx)));
                }
                await AC.setRoster(h, rosterRows(ctx));
            };
            const log = () => h.ev(`JSON.parse(JSON.stringify(window.__sdhLog ?? []))`);
            const resetLog = () => h.ev(`(window.__sdhLog = [], true)`);
            // the card in the dock, as the contract names it
            const readCard = () =>
                h.ev(`(() => {
                    const flat = ${FLAT};
                    const card = ${CARD};
                    const block = card?.querySelector("[data-chat-hcard-save-block]") ?? null;
                    const save = card?.querySelector("[data-chat-hcard-save]") ?? null;
                    const err = card?.querySelector("[data-chat-hcard-save-error]") ?? null;
                    return {
                        state: card?.getAttribute("data-chat-bscard-state") ?? null,
                        rows: [...(card?.querySelectorAll("[data-chat-hcard-row]") ?? [])].map((r) => ({ letter: r.getAttribute("data-chat-hcard-row"), disabled: r.disabled === true })),
                        head: flat(block?.querySelector(":scope > span")),
                        ruleTop: block ? getComputedStyle(block).borderTopWidth : null,
                        underRows: !!(block && card.querySelector("[data-chat-hcard-row='D']")?.compareDocumentPosition(block) & Node.DOCUMENT_POSITION_FOLLOWING),
                        save: save ? { label: flat(save.querySelector("span > span:first-child")), disabled: save.disabled === true, icon: !!save.querySelector("svg"), letter: !!save.querySelector(".font-mono") } : null,
                        detail: flat(card?.querySelector("[data-chat-hcard-save-detail]")),
                        error: err ? flat(err) : null,
                    };
                })()`);
            const waitCard = (state = "waiting", ms = WAIT_MS) =>
                polishWaitFor(h, `(${CARD}?.getAttribute("data-chat-bscard-state") ?? null) === ${JSON.stringify(state)}`, ms);
            // the card once the title of the initiative it names has loaded into its detail
            const waitDetail = (needle, ms = WAIT_MS) =>
                polishWaitFor(h, `(${FLAT}(document.querySelector("[data-chat-ask] [data-chat-hcard-save-detail]"))).includes(${JSON.stringify(needle)})`, ms);
            const exitAgent = (status, code) =>
                h.rpc("eventpublish", {
                    event: "controllerstatus",
                    scopes: [`block:${ctx.tab.blockId}`],
                    data: { blockid: ctx.tab.blockId, shellprocstatus: status, shellprocexitcode: code },
                });
            const savePress = () => pressElement(h, `document.querySelector("[data-chat-ask] [data-chat-hcard-save]")`);
            // the card's ask marked answered by another surface (the palette's answer bars do it): the card's own lock
            const markAnswered = () =>
                AC.agentPage(
                    h,
                    `const model = agentsModel();
                    const V = await mod("app/view/agents/agentsviewmodel.ts");
                    const agent = globalStore.get(model.agentsAtom).find((a) => a.id === ${JSON.stringify(A)});
                    const askKey = agent ? V.askSentKey(agent) : undefined;
                    if (askKey == null) return null;
                    globalStore.set(model.sentIdsAtom, new Set(globalStore.get(model.sentIdsAtom)).add(askKey));
                    return askKey;`
                );
            const readToast = (text) =>
                h.ev(`(() => {
                    const t = ${toastBody(text)};
                    if (!t) return null;
                    const box = t.parentElement;
                    return {
                        text: (t.textContent || "").replace(/\\s+/g, " ").trim(),
                        first: box.querySelector("[data-notification-action]")?.textContent.trim() ?? null,
                        second: box.querySelector("[data-notification-action-alt]")?.textContent.trim() ?? null,
                    };
                })()`);
            // the picker, once its rows have loaded and its reveal is over
            const pickerUp = async (title) => {
                const up = await polishWaitFor(h, `!!document.querySelector(${JSON.stringify(pickerSel(title) + " [data-picker-row]")})`, 8000);
                await polishNap(500);
                const picker = up
                    ? await h.ev(`(() => {
                        const p = document.querySelector(${JSON.stringify(pickerSel(title))});
                        const list = p?.querySelector('[role="listbox"]');
                        if (!p || !list) return null;
                        const r = p.getBoundingClientRect();
                        return {
                            rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width },
                            vw: window.innerWidth,
                            rows: [...list.querySelectorAll("[data-picker-row]")].map((el) => el.getAttribute("data-picker-row")),
                            hasNew: !!list.querySelector("[data-picker-new]"),
                            count: document.querySelectorAll("[data-initiative-picker]").length,
                        };
                    })()`)
                    : null;
                return { up, picker };
            };
            // the saved plan chunk of an initiative, once the server has it
            const savedChunk = (oid, label = PLAN_TITLE) => until(async () => chunkOf(await effortOf(h, oid), label));
            const answers = async () => (await log()).filter((e) => e.command === "answeragent");
            const arms = async () => (await log()).filter((e) => e.command === "agentssleepaftersave");
            const wantNote = new RegExp(`^From agent "${NAME}", \\d{4}-\\d{2}-\\d{2}\\n\\n> ${PLAN_TITLE}$`);

            try {
                await h.cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
                await AC.focusAgent(h, A);
                await polishWaitFor(h, `!!${layerOf(A)}`, WAIT_MS);

                // H-card. an agent linked to an initiative: the plan's card under its four choices holds the rule, the line and Save for later
                await run("H-card: under the four choices of the handoff card, a rule, \"Not building it yet?\" and one row, Save for later, with a bookmark icon in place of a letter; its detail names the initiative the agent is linked to", async (name) => {
                    await setAgent({ linked: true });
                    const up = await waitCard();
                    const named = await waitDetail(TITLE.linked);
                    // the plan's file is read once the card shows: a save made before that would name the chunk by its file
                    const titled = await polishWaitFor(h, `(${FLAT}(document.querySelector("[data-chat-ask] [data-chat-hcard-title]"))) === ${JSON.stringify(PLAN_TITLE)}`, WAIT_MS);
                    await polishNap(500);
                    const card = await readCard();
                    await shot("H-card");
                    const picture = await (h.whatsnewShot?.("save-for-later", { selector: '[data-chat-ask] [data-chat-bscard-kind="handoff"]' }) ?? Promise.resolve(null)).catch((e) => ({ error: String(e?.message ?? e) }));
                    rec(
                        name,
                        up &&
                            named &&
                            titled &&
                            card.state === "waiting" &&
                            card.rows.map((r) => r.letter).join("") === "ABCD" &&
                            card.rows.every((r) => !r.disabled) &&
                            card.head === "Not building it yet?" &&
                            // a 1px border computes to a fraction at some screen scalings (0.909091px): the rule is there when it has width
                            parseFloat(card.ruleTop) > 0 &&
                            card.underRows &&
                            card.save?.label === "Save for later" &&
                            card.save.icon &&
                            !card.save.letter &&
                            !card.save.disabled &&
                            card.detail === `Keeps the plan in ${TITLE.linked}. Nothing starts until you open it there.`,
                        { up, named, titled, card, picture }
                    );
                });

                // H-unlinked. an agent linked to none: the detail says the picker will ask
                await run("H-unlinked: an agent linked to none reads \"Keeps the plan in an initiative you pick. Nothing starts until you open it there.\"", async (name) => {
                    await setAgent({ linked: false });
                    const up = await waitCard();
                    const named = await waitDetail("an initiative you pick");
                    await polishNap(300);
                    const card = await readCard();
                    await shot("H-unlinked");
                    rec(
                        name,
                        up && named && card.save != null && !card.save.disabled && card.detail === "Keeps the plan in an initiative you pick. Nothing starts until you open it there.",
                        { up, named, card }
                    );
                });

                // H-off. the row is off for an exited agent, a question that names no plan file, an ask answered, and while a save runs
                await run("H-off: the Save for later row is off for an exited agent, for a question that names no plan file (its reason as the detail), once the ask is answered, and while a save runs (the four choices are off then too)", async (name) => {
                    // an exited agent: the card is static
                    await setAgent({ linked: true });
                    await waitCard();
                    await waitDetail(TITLE.linked);
                    await exitAgent("done", 1);
                    const isStatic = await waitCard("static", SHORT_MS);
                    const exited = await readCard();
                    await shot("H-off-exited");
                    await exitAgent("running", 0);
                    const back = await waitCard("waiting", SHORT_MS);
                    // a question that names no plan file
                    await setAgent({ linked: true, text: NO_FILE_ASK });
                    await polishWaitFor(h, `(${FLAT}(document.querySelector("[data-chat-ask] [data-chat-hcard-save-detail]"))).includes("no plan file")`, SHORT_MS);
                    const noFile = await readCard();
                    await shot("H-off-no-file");
                    // an ask another surface answered
                    await setAgent({ linked: true });
                    await waitDetail(TITLE.linked);
                    const marked = await markAnswered();
                    await polishNap(400);
                    const answered = await readCard();
                    await shot("H-off-answered");
                    // a save running: the picker is open on a card of an agent linked to none
                    await setAgent({ linked: false });
                    await waitDetail("an initiative you pick");
                    const pressed = await savePress();
                    const picker = await pickerUp("Save for later in…");
                    const running = await readCard();
                    await shot("H-off-saving");
                    await escape(h);
                    await polishWaitFor(h, `${CARD}?.querySelector("[data-chat-hcard-save]")?.disabled === false`, SHORT_MS);
                    const after = await readCard();
                    const wrote = (await log()).filter((e) => e.command === "effortmutate").length;
                    rec(
                        name,
                        isStatic &&
                            exited.state === "static" &&
                            exited.save?.disabled === true &&
                            exited.detail === `Keeps the plan in ${TITLE.linked}. Nothing starts until you open it there.` &&
                            back &&
                            /names no plan file/.test(noFile.detail) &&
                            noFile.save?.disabled === true &&
                            marked != null &&
                            answered.save?.disabled === true &&
                            answered.rows.every((r) => r.disabled) &&
                            pressed != null &&
                            picker.up &&
                            running.save?.disabled === true &&
                            running.rows.every((r) => r.disabled) &&
                            after.save?.disabled === false &&
                            after.rows.every((r) => !r.disabled) &&
                            wrote === 0,
                        { isStatic, exited, back, noFile, marked, answered, pressed, picker: picker.up, running, after, wrote }
                    );
                });

                // H-saved. a press with the agent linked: the chunk, the sleep, the answer in that order; Undo and Move to… on the toast
                await run("H-saved: Save for later on a linked agent's card writes one later chunk in its initiative (the plan's title, its path, the agent's project, shape orchestrator, a first note from the agent), arms the sleep, then answers the ask in words that say the plan is kept and not to be built; the toast offers Undo and Move to…", async (name) => {
                    await clearToasts(h);
                    await setAgent({ linked: true });
                    await waitCard();
                    await waitDetail(TITLE.linked);
                    await resetLog();
                    const pressed = await savePress();
                    const toast = await polishWaitFor(h, `!!${toastBody(`Saved for later in ${TITLE.linked}`)}`, 8000);
                    const chunk = await savedChunk(O.linked);
                    const got = await until(async () => (await answers()).length >= 1);
                    const t = await readToast(`Saved for later in ${TITLE.linked}`);
                    const calls = await log();
                    const order = calls.map((e) => e.command);
                    const firstWrite = order.indexOf("effortmutate");
                    const arm = order.indexOf("agentssleepaftersave");
                    const answer = order.indexOf("answeragent");
                    const given = (await answers())[0];
                    const note = chunk?.notes?.[0];
                    await polishNap(400);
                    await shot("H-saved");
                    rec(
                        name,
                        pressed != null &&
                            toast &&
                            chunk?.later === true &&
                            chunk?.status === "pending" &&
                            chunk?.design?.title === PLAN_TITLE &&
                            chunk?.design?.plan?.replace(/\\/g, "/").endsWith(PLAN_REL) &&
                            chunk?.design?.shape === "orchestrator" &&
                            chunk?.design?.project === PROJECT &&
                            chunk?.design?.savedts > 0 &&
                            chunk?.design?.brainstorm == null &&
                            note?.session === `agent:${A}` &&
                            note?.conversation === SESSION &&
                            wantNote.test(note?.text ?? "") &&
                            got &&
                            firstWrite >= 0 &&
                            firstWrite < arm &&
                            arm < answer &&
                            (await arms()).length === 1 &&
                            (await arms())[0].data?.tab === A &&
                            (await answers()).length === 1 &&
                            given?.data?.oref === `block:${ctx.tab.blockId}` &&
                            given?.data?.answers?.[0]?.text === savedAnswer(TITLE.linked) &&
                            t?.first === "Undo" &&
                            t?.second === "Move to…",
                        { pressed, toast, chunk, order, given: given?.data, arms: await arms(), t }
                    );
                });

                // H-done. the answered ask folds into "✓ Saved for later · <initiative>"; other typed words still read "Handoff · You replied"
                await run("H-done: once the agent has the answer, the ask is the ✓ row \"Saved for later · <initiative>\"; any other typed answer still reads \"Handoff · You replied\"", async (name) => {
                    const given = (await answers())[0]?.data?.answers?.[0]?.text ?? savedAnswer(TITLE.linked);
                    const asked = ctx.ask.questions[0];
                    // an earlier handoff the person answered in their own words, then this one with what Arc typed
                    const earlier = { ...asked, question: `The first draft of the plan is at \`${ctx.plan}\`. How should it be built?` };
                    append(
                        ctx,
                        AC.toolUse("toolu_sdh_earlier", "AskUserQuestion", { questions: [earlier] }, stamp(ctx)),
                        AC.toolResult("toolu_sdh_earlier", `User has answered your questions: "${earlier.question}"="${OTHER_WORDS}".`, {
                            toolUseResult: { questions: [earlier], answers: { [earlier.question]: OTHER_WORDS } },
                            ...stamp(ctx),
                        }),
                        AC.toolResult(`toolu_sdh_ask${ask}`, `User has answered your questions: "${asked.question}"="${given}".`, {
                            toolUseResult: { questions: [asked], answers: { [asked.question]: given } },
                            ...stamp(ctx),
                        }),
                        AC.assistantText("Understood: the plan is kept for later, nothing starts.", stamp(ctx))
                    );
                    ctx.idleSince = Date.now();
                    await setAgent({ noAsk: true });
                    await AC.focusAgent(h, A);
                    const readRows = () =>
                        h.ev(`(() => [...(${layerOf(A)}?.querySelectorAll('[data-chat-bscard-done="handoff"]') ?? [])].map((r) => (${FLAT})(r)))()`);
                    const savedRow = await polishWaitFor(h, `[...(${layerOf(A)}?.querySelectorAll('[data-chat-bscard-done="handoff"]') ?? [])].some((r) => (${FLAT})(r).includes(${JSON.stringify(`Saved for later · ${TITLE.linked}`)}))`, WAIT_MS);
                    await polishNap(500);
                    const rows = await readRows();
                    const dockGone = await polishWaitFor(h, `${CARD} == null`, SHORT_MS);
                    await shot("H-done");
                    rec(
                        name,
                        savedRow &&
                            dockGone &&
                            rows.some((r) => r.includes(`Saved for later · ${TITLE.linked}`)) &&
                            rows.some((r) => r.includes("Handoff · You replied")) &&
                            !rows.some((r) => r.includes("Recommended")),
                        { savedRow, dockGone, rows }
                    );
                });

                // H-undo. Undo removes the chunk, cancels the sleep and answers nothing; the ✓ row stays
                await run("H-undo: Undo on the toast removes the chunk from its initiative and cancels the pending sleep, tells the agent nothing, and leaves the ✓ row", async (name) => {
                    await clearToasts(h);
                    ctx.idleSince = Date.now();
                    await clearSaved(h, ctx);
                    await setAgent({ linked: true });
                    await waitCard();
                    await waitDetail(TITLE.linked);
                    const before = await effortOf(h, O.linked);
                    await resetLog();
                    const pressed = await savePress();
                    const toast = await polishWaitFor(h, `!!${toastBody(`Saved for later in ${TITLE.linked}`)}`, 8000);
                    await until(async () => (await answers()).length >= 1);
                    await polishNap(300);
                    const during = chunkOf(await effortOf(h, O.linked), PLAN_TITLE);
                    await resetLog();
                    const undone = toast ? await pressElement(h, toastButton(`Saved for later in ${TITLE.linked}`, "[data-notification-action]")) : null;
                    const toastGone = await polishWaitFor(h, `!${toastBody(`Saved for later in ${TITLE.linked}`)}`, 5000);
                    const after = await until(async () => {
                        const e = await effortOf(h, O.linked);
                        return chunkOf(e, PLAN_TITLE) == null ? e : null;
                    });
                    const calls = await log();
                    const cancels = (await arms()).filter((a) => a.data?.cancel === true);
                    await polishNap(300);
                    await shot("H-undo");
                    // the ✓ row of the first save is still in the conversation
                    const row = await h.ev(`[...(${layerOf(A)}?.querySelectorAll('[data-chat-bscard-done="handoff"]') ?? [])].some((r) => (${FLAT})(r).includes(${JSON.stringify(`Saved for later · ${TITLE.linked}`)}))`);
                    rec(
                        name,
                        pressed != null &&
                            toast &&
                            before != null &&
                            during != null &&
                            undone != null &&
                            toastGone &&
                            after != null &&
                            chunkOf(after, PLAN_TITLE) == null &&
                            cancels.length === 1 &&
                            cancels[0].data?.tab === A &&
                            !calls.some((e) => e.command === "answeragent") &&
                            row === true,
                        { pressed, toast, undone, toastGone, cancels, calls: calls.map((e) => e.command), row }
                    );
                });

                // H-move. Move to… moves the chunk to another initiative, carrying the design with the time it was saved
                await run("H-move: Move to… on the toast opens the picker at the button (leaving out the initiative the chunk is in, no New row); picking another moves the chunk, its design and the time it was saved with it", async (name) => {
                    await clearToasts(h);
                    ctx.idleSince = Date.now();
                    await clearSaved(h, ctx);
                    await setAgent({ linked: true });
                    await waitCard();
                    await waitDetail(TITLE.linked);
                    const pressed = await savePress();
                    const saved = await polishWaitFor(h, `!!${toastBody(`Saved for later in ${TITLE.linked}`)}`, 8000);
                    const chunk = await savedChunk(O.linked);
                    const savedts = chunk?.design?.savedts;
                    const moveAt = saved ? await pressElement(h, toastButton(`Saved for later in ${TITLE.linked}`, "[data-notification-action-alt]")) : null;
                    const { up, picker } = await pickerUp("Move to…");
                    await shot("H-move-picker");
                    const rows = picker?.rows ?? [];
                    const picked = up ? await pressElement(h, rowOf(oref(O.other))) : null;
                    const toast = picked != null && (await polishWaitFor(h, `!!${toastBody(`Moved to ${TITLE.other}`)}`, 8000));
                    const moved = await savedChunk(O.other);
                    const gone = await until(async () => chunkOf(await effortOf(h, O.linked), PLAN_TITLE) == null);
                    await polishNap(300);
                    await shot("H-moved");
                    rec(
                        name,
                        pressed != null &&
                            saved &&
                            savedts > 0 &&
                            moveAt != null &&
                            up &&
                            picker?.count === 1 &&
                            placedAt(picker, moveAt) &&
                            !rows.includes(oref(O.linked)) &&
                            rows.includes(oref(O.other)) &&
                            !picker.hasNew &&
                            picked != null &&
                            toast &&
                            moved?.later === true &&
                            moved?.design?.plan === chunk?.design?.plan &&
                            moved?.design?.title === PLAN_TITLE &&
                            moved?.design?.savedts === savedts &&
                            gone === true,
                        { pressed, saved, savedts, moveAt, up, picker, picked, toast, moved: moved && { label: moved.label, later: moved.later, design: moved.design }, gone }
                    );
                });

                // H-pick. an agent linked to none: the picker at the press, a pick takes the plan and the answer names it
                await run("H-pick: an agent linked to none gets the picker at the press (Save for later in…, with + New initiative); picking an initiative keeps the plan there and the answer names it", async (name) => {
                    await clearToasts(h);
                    ctx.idleSince = Date.now();
                    await clearSaved(h, ctx);
                    await setAgent({ linked: false });
                    await waitCard();
                    await waitDetail("an initiative you pick");
                    await resetLog();
                    const pressed = await savePress();
                    const { up, picker } = await pickerUp("Save for later in…");
                    await shot("H-pick-picker");
                    const picked = up ? await pressElement(h, rowOf(oref(O.third))) : null;
                    const toast = picked != null && (await polishWaitFor(h, `!!${toastBody(`Saved for later in ${TITLE.third}`)}`, 8000));
                    const chunk = await savedChunk(O.third);
                    const got = await until(async () => (await answers()).length >= 1);
                    const given = (await answers())[0];
                    const note = chunk?.notes?.[0];
                    await polishNap(300);
                    await shot("H-pick-saved");
                    rec(
                        name,
                        pressed != null &&
                            up &&
                            picker?.count === 1 &&
                            placedAt(picker, pressed) &&
                            picker.rows.includes(oref(O.third)) &&
                            picker.hasNew &&
                            picked != null &&
                            toast &&
                            chunk?.later === true &&
                            chunk?.design?.plan?.replace(/\\/g, "/").endsWith(PLAN_REL) &&
                            note?.session === `agent:${A}` &&
                            wantNote.test(note?.text ?? "") &&
                            got &&
                            given?.data?.answers?.[0]?.text === savedAnswer(TITLE.third),
                        { pressed, up, picker, picked, toast, chunk, given: given?.data }
                    );
                });

                // H-answered. an ask answered while the picker is open: nothing is saved and the card says so
                await run("H-answered: an ask answered while the picker is open (another surface took it) saves nothing, answers nothing and the card says so on its error line", async (name) => {
                    await clearToasts(h);
                    ctx.idleSince = Date.now();
                    await clearSaved(h, ctx);
                    await setAgent({ linked: false });
                    await waitCard();
                    await waitDetail("an initiative you pick");
                    await resetLog();
                    const before = await effortOf(h, O.fourth);
                    const pressed = await savePress();
                    const { up } = await pickerUp("Save for later in…");
                    const marked = await markAnswered();
                    const picked = up ? await pressElement(h, rowOf(oref(O.fourth))) : null;
                    const errUp = await polishWaitFor(h, `!!${CARD}?.querySelector("[data-chat-hcard-save-error]")`, 8000);
                    await polishNap(400);
                    const card = await readCard();
                    const after = await effortOf(h, O.fourth);
                    const calls = await log();
                    await shot("H-answered");
                    rec(
                        name,
                        pressed != null &&
                            up &&
                            marked != null &&
                            picked != null &&
                            errUp &&
                            /already answered/.test(card.error ?? "") &&
                            card.save?.disabled === true &&
                            (after?.chunks ?? []).length === (before?.chunks ?? []).length &&
                            !calls.some((e) => e.command === "answeragent" || e.command === "agentssleepaftersave"),
                        { pressed, up, marked, picked, errUp, error: card.error, before: before?.chunks?.length, after: after?.chunks?.length, calls: calls.map((e) => e.command) }
                    );
                });

                // H-cleared. the ask leaves while the picker is open: no card is left to carry a line, so the refusal is a toast
                await run("H-cleared: an ask that leaves the agent's row while the picker is open (an answer typed in the terminal) takes the card away and leaves the picker up; the pick saves nothing, writes nothing, answers nothing and arms nothing, and a toast, \"Couldn't save it for later\", says the question was already answered", async (name) => {
                    await clearToasts(h);
                    ctx.idleSince = Date.now();
                    await clearSaved(h, ctx);
                    await setAgent({ linked: false });
                    await waitCard();
                    await waitDetail("an initiative you pick");
                    await resetLog();
                    const before = await effortOf(h, O.fourth);
                    const pressed = await savePress();
                    const { up } = await pickerUp("Save for later in…");
                    // the answer typed in the terminal takes the ask off the roster row: the card goes, the picker stays
                    await setAgent({ linked: false, noAsk: true });
                    const cardGone = await polishWaitFor(h, `${CARD} == null`, SHORT_MS);
                    const stillUp = await h.ev(`!!document.querySelector(${JSON.stringify(pickerSel("Save for later in…") + " [data-picker-row]")})`);
                    const picked = up && stillUp ? await pressElement(h, rowOf(oref(O.fourth))) : null;
                    const toast = picked != null && (await polishWaitFor(h, `!!${toastBody("Couldn't save it for later")}`, 8000));
                    await polishNap(400);
                    const t = await readToast("Couldn't save it for later");
                    // told once, on no card, and the picker has closed on the pick
                    const told = await h.ev(`(() => ({
                        toasts: [...document.querySelectorAll("[data-notification-toast]")].filter((x) => (x.textContent || "").includes("Couldn't save it for later")).length,
                        line: !!document.querySelector("[data-chat-hcard-save-error]"),
                        picker: !!document.querySelector("[data-initiative-picker]"),
                    }))()`);
                    const after = await effortOf(h, O.fourth);
                    const calls = await log();
                    await shot("H-cleared");
                    rec(
                        name,
                        pressed != null &&
                            up &&
                            cardGone &&
                            stillUp === true &&
                            picked != null &&
                            toast &&
                            /already answered/.test(t?.text ?? "") &&
                            told.toasts === 1 &&
                            told.line === false &&
                            told.picker === false &&
                            (after?.chunks ?? []).length === (before?.chunks ?? []).length &&
                            !calls.some((e) => e.command === "effortmutate" || e.command === "answeragent" || e.command === "agentssleepaftersave"),
                        { pressed, up, cardGone, stillUp, picked, toast, text: t?.text, told, before: before?.chunks?.length, after: after?.chunks?.length, calls: calls.map((e) => e.command) }
                    );
                });

                // H-fails. a write that fails: the card stays waiting with the error, and nothing is answered
                await run("H-fails: a save whose write fails leaves the card waiting with its error, answers nothing and arms nothing; the row works again", async (name) => {
                    await clearToasts(h);
                    ctx.idleSince = Date.now();
                    await clearSaved(h, ctx);
                    await setAgent({ linked: true });
                    await waitCard();
                    await waitDetail(TITLE.linked);
                    await resetLog();
                    await h.ev(`(window.__sdhFail = true, true)`);
                    const pressed = await savePress();
                    const errUp = await polishWaitFor(h, `!!${CARD}?.querySelector("[data-chat-hcard-save-error]")`, 8000);
                    await polishNap(400);
                    const card = await readCard();
                    const calls = await log();
                    await shot("H-fails");
                    rec(
                        name,
                        pressed != null &&
                            errUp &&
                            card.state === "waiting" &&
                            /EC-TEST/.test(card.error ?? "") &&
                            card.save?.disabled === false &&
                            card.rows.every((r) => !r.disabled) &&
                            !calls.some((e) => e.command === "answeragent" || e.command === "agentssleepaftersave") &&
                            !(await h.ev(`!!${toastBody("Saved for later in")}`)),
                        { pressed, errUp, card, calls: calls.map((e) => ({ command: e.command, refused: e.refused })) }
                    );
                });
            } catch (e) {
                rec("the scenario threw", false, String(e?.stack ?? e));
            }
            return steps;
        },

        async teardown(h, ctx) {
            const step = async (what, fn) => {
                try {
                    await fn();
                } catch (e) {
                    console.error(`save-design-handoff teardown: ${what} failed: ${e?.message ?? e}`);
                }
            };
            await step("close a picker left open", async () => {
                if (await h.ev(`!!document.querySelector("[data-context-menu], [data-initiative-picker]")`)) await escape(h);
            });
            await step("clear the toasts", () => clearToasts(h));
            await step("put the process status back", async () => {
                if (ctx.tab != null) {
                    await h.rpc("eventpublish", {
                        event: "controllerstatus",
                        scopes: [`block:${ctx.tab.blockId}`],
                        data: { blockid: ctx.tab.blockId, shellprocstatus: "running", shellprocexitcode: 0 },
                    });
                }
            });
            await step("delete the initiatives", () => deleteFixtures(h));
            await step("unwrap the calls", () =>
                h.ev(`(() => {
                    const c = window.TabRpcClient;
                    if (c?.__sdhOrig) {
                        c.wshRpcCall = c.__sdhOrig;
                        delete c.__sdhOrig;
                    }
                    delete window.__sdhLog;
                    delete window.__sdhFail;
                    delete window.__chatSuggestFake;
                    return true;
                })()`)
            );
            await step("restore the roster", () => AC.restoreRoster(h));
            await step("close the fixture tab", () => closeTabs(h, ctx));
            await step("restore the grid and the chat modes", () =>
                h.ev(`(() => {
                    for (const [key, prev] of [[${JSON.stringify(GRID_KEY)}, ${JSON.stringify(ctx.prevGrid)}], ["agent.chatmode", ${JSON.stringify(ctx.prevModes)}]]) {
                        if (prev == null) localStorage.removeItem(key);
                        else localStorage.setItem(key, prev);
                    }
                    return true;
                })()`)
            );
            await step("reload onto the live roster", () => ahReload(h));
            for (const dir of [ctx.dir, ctx.cwd]) {
                if (dir) await step(`remove ${dir}`, () => rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 }));
            }
            await step("go home", () => h.goto("cockpit"));
        },
    };

    return [scenario];
}
