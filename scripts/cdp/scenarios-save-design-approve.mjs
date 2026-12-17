// save-design-approve: Save for later on the brainstorm's Approve card, in Chat and in the Brainstorm pane
// (docs/superpowers/specs/2026-12-17-save-to-initiative-design.md, plan 2026-12-17-save-to-initiative.md Task 3; board
// Around.dc.html). Between Keep talking and Approve sits a secondary button, Save for later, off where Approve is and with its
// reason, absent on a kickoff. A press keeps the design as a later chunk of an initiative (the agent's own when it is linked,
// else the picker at the press), arms the agent's sleep, tells the agent `brainstorm: saved <initiative>` (one line, hidden in
// Chat), and toasts with Undo and Move to…. The card folds into one row, "Saved for later · <initiative>" with Open, in Chat's
// card slot and in place of the pane's bar, for as long as the chunk is an open later chunk and the file has not been written
// since; a second save updates the same chunk, and Approve (and Change) hands that chunk to New run. It is written against the
// plan's DOM contract, not against the components:
//   Chat's card    [data-chat-bscard-kind="check"] with [data-chat-bscard-keep-talking], [data-chat-bscard-save],
//                  [data-chat-bscard-approve] in that order, [data-chat-bscard-approve-reason]; its error is a [role="alert"]
//   the pane's bar [data-brainstorm-approve-bar] with Keep talking, [data-brainstorm-save], [data-brainstorm-approve] in that
//                  order, [data-brainstorm-approve-reason]; a kickoff has [data-brainstorm-kickoff-bar] and no save
//   the row        [data-design-saved="<effort oref>"] holding [data-design-saved-open]: in Chat [data-chat-bscard-done="saved"],
//                  in the pane [data-brainstorm-saved-bar] (it takes the place of [data-brainstorm-approve-bar])
//   the picker     [data-initiative-picker][aria-label="Save for later in…" | "Move to…"] with [data-picker-row="effort:<oid>"]
//                  and [data-picker-new]
//   the toast      [data-notification-toast], its buttons [data-notification-action] (Undo) and [data-notification-action-alt]
//                  (Move to…)
//
// One fixture Claude agent over a real tab (no controller: nothing runs), a mock roster row for it that switches between linked
// to an initiative and linked to none, a throwaway git project registered with the app holding a spec file and a canvas with one
// board, a brainstorm.json the steps write the way the agent does (a settled design, one with a guess, a kickoff), a fixture
// transcript the steps append to, and three real initiatives with plan chunks (the picker leaves ideas out). No agent is
// launched. The page's own `agentprompt` and `agentssleepaftersave` calls are recorded and never forwarded, as save-design-handoff
// does it for the answer: no real agent hears a line, and none is put to sleep. A failed write is made by the page's
// `effortmutate` refusing once, when a step asks it to. Teardown deletes every initiative of the fixture project, closes the
// toasts, the picker, the launcher and the sheet, puts the roster, the grid and the chat modes back and removes the folders.
//
// A save that does not happen is told where the person will see it: on the card's error line while the card is up (A-fails: the
// write was refused), else in a toast, "Couldn't save it for later" (A-run-taken: a run took the design while the picker was
// open, so the file gained its run and Chat's Approve card folded away; the pick is refused with the reason, and the agent
// hears nothing). The picker lives in the cockpit root and outlives the card.

import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";
import { placedAt } from "./scenarios-save-later.mjs";

const NAME = "save design approve";
const PROJECT = "verify-save-design-approve";
const TOPIC = "save-design-approve-fixture";
const SESSION = "save-design-approve-main";
const SPEC_REL = "docs/superpowers/specs/2026-12-17-save-approve-fixture-design.md";
const BOARD = "Around.dc.html";
const DESIGN_TITLE = "Save design approve fixture";
// the run a step has the file name: no run of this id exists, and the page reads one it cannot find as nothing
const TAKEN_RUN = "5dacafe0-0000-4000-8000-00000000a0a0";
const SENT_KEY = "chat.brainstorm.sent";
const HINTS_KEY = "brainstorm.hintsSeen";
const TITLE = {
    linked: "Save design approve linked",
    other: "Save design approve other",
    third: "Save design approve third",
};
// each initiative's plan chunks: the picker only lists initiatives with a plan, and a saved design is never one of them
const plan = (key) => [`${key} plan one`, `${key} plan two`];
const WAIT_MS = 15000;
const SHORT_MS = 5000;

const norm = (p) => (p ?? "").replace(/\\/g, "/");
// the words Save for later tells the agent (brainstormmodel.ts brainstormLine)
const savedLine = (initiative) => `brainstorm: saved ${initiative}`;

// --- the design: what the agent writes ------------------------------------------------------------------------------------

const part = (id, title, state = "yours", extra = {}) => ({ id, title, state, body: `${title}, in full.`, gist: `${title}.`, ...extra });
// a settled design: every decision is yours, the builder check is answered and reviewed, so Approve is on
const settledFile = (over = {}) => ({
    v: 1,
    title: DESIGN_TITLE,
    spec: SPEC_REL,
    canvas: TOPIC,
    question: null,
    working: null,
    parts: [part("intent", "Intent and why", "yours", { boards: [BOARD] }), part("scope", "What it covers")],
    history: [],
    done: true,
    check: { yours: [], calls: [], answered: [] },
    run: null,
    runShape: "orchestrator",
    ...over,
});
// one decision still the agent's guess: Approve is off, with its reason
const blockedFile = () =>
    settledFile({ parts: [part("intent", "Intent and why", "yours", { boards: [BOARD] }), part("scope", "What it covers"), part("how", "How it ships", "guess")] });
// the same design after the person talked on and the agent rewrote a decision
const changedFile = (n) =>
    settledFile({ parts: [part("intent", "Intent and why", "yours", { boards: [BOARD] }), part("scope", `What it covers, widened ${n} times`)] });

// --- page expressions -----------------------------------------------------------------------------------------------------

const FLAT = `((el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim())`;
const layerOf = (id) => `document.querySelector('[data-agent-chat="${id}"]')`;
const CHAT_CARD = (id) => `${layerOf(id)}?.querySelector('[data-chat-bscard-kind="check"]')`;
const CHAT_SAVED = (id) => `${layerOf(id)}?.querySelector('[data-chat-bscard-done="saved"]')`;
const PANE = `document.querySelector("[data-brainstorm-pane]")`;
const toastBody = (text) =>
    `([...document.querySelectorAll("[data-notification-toast]")].find((t) => (t.textContent || "").includes(${JSON.stringify(text)})) ?? null)`;
const pickerSel = (title) => `[data-initiative-picker][aria-label=${JSON.stringify(title)}]`;
const rowOf = (ref) => `document.querySelector(${JSON.stringify(`[data-initiative-picker] [data-picker-row="${ref}"]`)})`;
const oref = (oid) => `effort:${oid}`;
const center = (expr) =>
    `(() => { const el = ${expr}; if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`;

export default function (kit) {
    const { waveService, polishWaitFor, polishNap, ahReload, waitForProjectInConfig, UI_ROUTE, GRID_KEY, GRID_EMPTY, bsSeeHints } = kit;
    const { makeTab, closeTabs } = AC.tabFixtures({ waveService });
    // the rail's visibility is a key too: the steps may close it, and the teardown puts it back
    const LS_KEYS = [GRID_KEY, "agent.chatmode", SENT_KEY, HINTS_KEY, "agent.rail.visible"];

    const append = (ctx, ...lines) => appendFileSync(ctx.transcript, lines.join("\n") + "\n");
    // a record's time: real time, strictly after the one before, so the transcript reads in the order it was written
    const stamp = (ctx) => {
        ctx.last = Math.max((ctx.last ?? 0) + 1, Date.now());
        return { cwd: ctx.cwd, ts: new Date(ctx.last).toISOString() };
    };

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
    async function fixtureEfforts(h) {
        return ((await h.rpc("effortlist", {}))?.efforts ?? []).filter((x) => x.project === PROJECT);
    }
    async function deleteFixtures(h) {
        for (const e of await fixtureEfforts(h)) {
            await h.rpc("effortdelete", { effortoid: e.oref.replace(/^effort:/, "") }).catch(() => {});
        }
    }
    const clearToasts = (h) =>
        AC.agentPage(h, `const S = await mod("app/cockpit/notificationstore.ts"); globalStore.set(S.toastsAtom, []); return true;`);
    // A second save of one brainstorm updates the chunk the first made, wherever that is (plan decision 3), so each step that
    // wants a chunk made, or the picker, starts with the design's chunk taken out of every initiative (an initiative the picker
    // made for a save goes with it); the page then reads the initiatives again, which the card names its target from
    async function clearSaved(h, ctx) {
        const fixed = new Set(Object.values(ctx.oid));
        for (const e of await fixtureEfforts(h)) {
            const oid = e.oref.replace(/^effort:/, "");
            if (!fixed.has(oid)) {
                await h.rpc("effortdelete", { effortoid: oid }).catch(() => {});
                continue;
            }
            const effort = await effortOf(h, oid);
            for (const c of effort?.chunks ?? []) {
                if (c.design?.brainstorm != null) {
                    await h.rpc("effortmutate", { effortoid: oid, ops: [{ op: "removeChunk", chunk: c.label }], author: "you" });
                }
            }
        }
        await AC.agentPage(h, `const C = await mod("app/view/agents/conductorsummarystore.ts"); await C.loadConductorSummaries(); return true;`);
    }
    // every chunk of the fixture initiatives that keeps a design of the brainstorm, with where it is
    async function holders(h) {
        const out = [];
        for (const e of await fixtureEfforts(h)) {
            const oid = e.oref.replace(/^effort:/, "");
            for (const c of (await effortOf(h, oid))?.chunks ?? []) {
                if (c.design?.brainstorm != null) out.push({ oid, label: c.label, later: c.later === true, status: c.status, design: c.design });
            }
        }
        return out;
    }

    // the roster row of the one agent: idle since `ctx.idleSince`, linked to the first initiative or to none
    const rosterRows = (ctx) => [
        {
            project: PROJECT,
            task: "Save the design",
            agent: "claude",
            model: "opus",
            state: "idle",
            idleSince: ctx.idleSince,
            usage: { contextpct: 42 },
            id: ctx.tab.tabId,
            name: NAME,
            blockId: ctx.tab.blockId,
            transcriptPath: ctx.transcript,
            ...(ctx.linked ? { effortId: ctx.oid.linked } : {}),
        },
    ];

    // writes the brainstorm file and has the page read it now: the agent's hook reveals after each write, which attaches the
    // brainstorm (the first time) and polls it
    async function writeBrainstorm(h, ctx, file) {
        mkdirSync(dirname(ctx.bsFile), { recursive: true });
        writeFileSync(ctx.bsFile, JSON.stringify(file, null, 2));
        await h.rpc("uireveal", { address: `brainstorm:${TOPIC}`, callerblockid: ctx.tab.blockId, callercwd: ctx.cwd }, UI_ROUTE);
    }

    const scenario = {
        name: "save-design-approve",
        surface: "agent",
        async arrange(h) {
            const ctx = {
                dir: mkdtempSync(join(tmpdir(), "verify-sda-")),
                cwd: mkdtempSync(join(tmpdir(), "verify-sda-project-")),
                prev: {},
                idleSince: Date.now() - 60_000,
                linked: true,
                turns: 0,
                oid: {},
            };
            let at = "reading the keys";
            try {
                for (const k of LS_KEYS) ctx.prev[k] = await h.ev(`localStorage.getItem(${JSON.stringify(k)})`);
                at = "clearing what an earlier run left";
                await deleteFixtures(h);
                at = "making the project";
                const git = (...args) => execFileSync("git", ["-C", ctx.cwd, "-c", "user.email=v@v", "-c", "user.name=v", ...args], { stdio: "pipe" });
                git("init", "-q", "--initial-branch=main");
                writeFileSync(join(ctx.cwd, "README.md"), "# save design approve fixture\n");
                const spec = join(ctx.cwd, ...SPEC_REL.split("/"));
                mkdirSync(dirname(spec), { recursive: true });
                writeFileSync(spec, "# Save design approve fixture\n\nA design the Approve card can keep.\n");
                ctx.bsFile = join(ctx.cwd, ".superpowers", "brainstorm", TOPIC, "brainstorm.json");
                // the canvas the file names: the first board a part lists is what Approve would attach to the run
                const project = join(ctx.cwd, ".superpowers", "design", TOPIC, "project");
                mkdirSync(project, { recursive: true });
                writeFileSync(join(project, BOARD), `<!doctype html><title>${BOARD}</title><p>${BOARD}</p>`);
                writeFileSync(join(project, "canvas.json"), JSON.stringify({ boards: { [BOARD]: { w: 1440 } }, order: [BOARD] }));
                git("add", ".");
                git("commit", "-qm", "seed");
                await h.rpc("createproject", { name: PROJECT, path: ctx.cwd });
                await waitForProjectInConfig(h, PROJECT);

                at = "writing the transcript";
                const base = Date.now() - 3_600_000;
                const o = (sec) => ({ cwd: ctx.cwd, ts: new Date(base + sec * 1000).toISOString() });
                ctx.transcript = AC.writeTranscript(ctx.dir, SESSION, [
                    AC.userText("talk the design through with me", o(0)),
                    AC.assistantText("The design is settled and the builder check is reviewed.", o(2)),
                ]);
                ctx.last = Date.now();

                at = "making the initiatives";
                // oldest first, a beat apart: Recent orders by the last write, and the picker leaves out what has no plan
                for (const k of ["third", "other", "linked"]) {
                    const made = await h.rpc("effortcreate", { title: TITLE[k], project: PROJECT, chunks: plan(k).map((label) => ({ label })) });
                    ctx.oid[k] = made.effortoid;
                    await polishNap(40);
                }

                at = "resetting the grid";
                await h.ev(`localStorage.setItem(${JSON.stringify(GRID_KEY)}, ${JSON.stringify(JSON.stringify(GRID_EMPTY))})`);
                await h.ev(`localStorage.removeItem("agent.chatmode")`);
                await h.ev(`localStorage.removeItem(${JSON.stringify(SENT_KEY)})`);
                // the Brainstorm pane's first-open hint card is not what this scenario reads
                if (typeof bsSeeHints === "function") await bsSeeHints(h);
                if (!(await ahReload(h))) throw new Error("the page did not come back after the reload");
                // the suggested replies' model call is answered with none: no haiku call runs
                await h.ev(`(() => { window.__chatSuggestFake = () => []; return true; })()`);
                await h.goto("agent");

                at = "making the tab";
                ctx.tab = await makeTab(h, ctx, { label: NAME, blockMeta: { view: "term", "agent:transcriptpath": ctx.transcript } });

                at = "setting the roster";
                await AC.setRoster(h, rosterRows(ctx));

                at = "recording the calls";
                // the page's own agentprompt and agentssleepaftersave calls are recorded and resolved here, never forwarded; the
                // write of an initiative is recorded and passed on, and refused once when a step arms window.__sdaFail
                await h.ev(`(() => {
                    const c = window.TabRpcClient;
                    if (!c.__sdaOrig) {
                        c.__sdaOrig = c.wshRpcCall;
                        const call = c.wshRpcCall.bind(c);
                        c.wshRpcCall = (command, data, opts) => {
                            if (command === "agentprompt" || command === "agentssleepaftersave") {
                                window.__sdaLog.push({ command, data });
                                return Promise.resolve(null);
                            }
                            if (command === "effortmutate") {
                                if (window.__sdaFail) {
                                    window.__sdaFail = false;
                                    window.__sdaLog.push({ command, data, refused: true });
                                    return Promise.reject(new Error("EC-TEST: the write was refused"));
                                }
                                window.__sdaLog.push({ command, data });
                            }
                            return call(command, data, opts);
                        };
                    }
                    window.__sdaLog = [];
                    window.__sdaFail = false;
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
                rec("0. the fixture agent, its project, its initiatives and its brainstorm", false, ctx.arrangeError);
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
                    await h.shot(`cdp-shots/save-design-approve-${name}.png`);
                } catch (e) {
                    console.error(`save-design-approve: the shot ${name} failed: ${e?.message ?? e}`);
                }
            };
            const log = () => h.ev(`JSON.parse(JSON.stringify(window.__sdaLog ?? []))`);
            const resetLog = () => h.ev(`(window.__sdaLog = [], true)`);
            const prompts = async () => (await log()).filter((e) => e.command === "agentprompt");
            const arms = async () => (await log()).filter((e) => e.command === "agentssleepaftersave");
            const setAgent = async () => AC.setRoster(h, rosterRows(ctx));

            // the page's read of the brainstorm: its file's time, and what the views derive from the file as they draw it
            const brainstormNow = () =>
                AC.agentPage(
                    h,
                    `const S = await mod("app/view/agents/brainstormstore.ts");
                    const B = await mod("app/view/agents/brainstormmodel.ts");
                    const s = S.getBrainstorm(${JSON.stringify(A)});
                    const f = S.shownBrainstormFile(s);
                    return { modifiedMs: s?.modifiedMs ?? null, saved: s?.saved ?? null, shownSaved: f?.saved === true, waits: f ? B.waitsOnUser(f) : null, line: f ? B.treeLine(f, false).text : null, sent: s?.sent?.kind ?? null };`
                );
            // the file written as the agent writes it, and read by the page: its time moved on
            const writeFile = async (file) => {
                const before = (await brainstormNow()).modifiedMs;
                await polishNap(60);
                await writeBrainstorm(h, ctx, file);
                return until(async () => {
                    const m = (await brainstormNow()).modifiedMs;
                    return m != null && m !== before;
                }, WAIT_MS);
            };
            // the line the agent took: it lands in the transcript with a reply after it, as a real agent's turn does
            const agentTakes = async (line) => {
                ctx.turns += 1;
                const marker = `Noted ${ctx.turns}: the line was taken in.`;
                append(ctx, AC.userText(line, stamp(ctx)), AC.assistantText(marker, stamp(ctx)));
                ctx.idleSince = Date.now();
                await setAgent();
                return marker;
            };

            // --- Chat ---
            const readCard = () =>
                h.ev(`(() => {
                    const flat = ${FLAT};
                    const layer = ${layerOf(A)};
                    const card = layer?.querySelector('[data-chat-bscard-kind="check"]') ?? null;
                    const btn = (sel) => {
                        const e = card?.querySelector(sel);
                        return e ? { text: flat(e), disabled: e.disabled === true, title: e.getAttribute("title"), cls: e.className } : null;
                    };
                    const group = card?.querySelector("[data-chat-bscard-approve]")?.parentElement ?? null;
                    const saved = layer?.querySelector('[data-chat-bscard-done="saved"]') ?? null;
                    return {
                        card: !!card,
                        state: card?.getAttribute("data-chat-bscard-state") ?? null,
                        stage: card?.querySelector("[data-chat-bscard-stage]")?.getAttribute("data-chat-bscard-stage") ?? card?.getAttribute("data-chat-bscard-stage") ?? null,
                        keep: btn("[data-chat-bscard-keep-talking]"),
                        save: btn("[data-chat-bscard-save]"),
                        approve: btn("[data-chat-bscard-approve]"),
                        order: [...(group?.querySelectorAll(":scope > button") ?? [])].map(flat),
                        reason: flat(card?.querySelector("[data-chat-bscard-approve-reason]")),
                        kickoff: !!card?.querySelector("[data-chat-bscard-kickoff]"),
                        errors: [...(card?.querySelectorAll('[role="alert"]') ?? [])].map(flat),
                        saved: saved ? { oref: saved.getAttribute("data-design-saved"), text: flat(saved.querySelector("[data-chat-bscard-head]") ?? saved), open: !!saved.querySelector("[data-design-saved-open]") } : null,
                        text: flat(layer),
                    };
                })()`);
            const waitCard = (state = "waiting", ms = WAIT_MS) =>
                polishWaitFor(h, `(${CHAT_CARD(A)}?.getAttribute("data-chat-bscard-state") ?? null) === ${JSON.stringify(state)}`, ms);
            // the Save button's title once the initiative it names has loaded into it
            const waitSaveTitle = (needle, ms = WAIT_MS) =>
                polishWaitFor(h, `(${CHAT_CARD(A)}?.querySelector("[data-chat-bscard-save]")?.getAttribute("title") ?? "").includes(${JSON.stringify(needle)})`, ms);
            const waitChatSaved = (title, ms = 10000) =>
                polishWaitFor(h, `(${FLAT}(${CHAT_SAVED(A)})).includes(${JSON.stringify(`Saved for later · ${title}`)})`, ms);
            const chatSavePress = () => pressElement(h, `${CHAT_CARD(A)}?.querySelector("[data-chat-bscard-save]")`);

            // --- the pane ---
            const readPane = () =>
                h.ev(`(() => {
                    const flat = ${FLAT};
                    const pane = ${PANE};
                    const btn = (e) => (e ? { text: flat(e), disabled: e.disabled === true, title: e.getAttribute("title"), cls: e.className } : null);
                    const approve = pane?.querySelector("[data-brainstorm-approve]") ?? null;
                    const group = approve?.parentElement ?? null;
                    const saved = pane?.querySelector("[data-brainstorm-saved-bar]") ?? null;
                    return {
                        pane: !!pane,
                        bar: !!pane?.querySelector("[data-brainstorm-approve-bar]"),
                        kickoffBar: !!pane?.querySelector("[data-brainstorm-kickoff-bar]"),
                        save: btn(pane?.querySelector("[data-brainstorm-save]")),
                        approve: btn(approve),
                        buttons: [...(group?.querySelectorAll(":scope > button") ?? [])].map(btn),
                        reason: flat(pane?.querySelector("[data-brainstorm-approve-reason]")),
                        saved: saved ? { oref: saved.getAttribute("data-design-saved"), text: flat(saved.querySelector("[data-design-saved-line]") ?? saved), open: !!saved.querySelector("[data-design-saved-open]") } : null,
                    };
                })()`);
            const paneRoute = (call) =>
                AC.agentPage(
                    h,
                    `const R = await mod("app/view/agents/brainstormroute.ts"); ${call}; return true;`
                );
            // the design in the center, over Chat: the pane draws once the file is read and its phase is the review's
            const showPane = async () => {
                await paneRoute(`R.showBrainstorm({ id: ${JSON.stringify(A)}, blockId: ${JSON.stringify(ctx.tab.blockId)} })`);
                return polishWaitFor(h, `!!${PANE}?.querySelector("[data-brainstorm-approve-bar], [data-brainstorm-saved-bar], [data-brainstorm-kickoff-bar]")`, WAIT_MS);
            };
            const leavePane = () => paneRoute(`R.leaveDesign(${JSON.stringify(A)})`);
            const paneSavePress = () => pressElement(h, `document.querySelector("[data-brainstorm-save]")`);

            // --- the toast and the picker ---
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
            const toastButton = (text, sel) => pressElement(h, `(${toastBody(text)}?.parentElement?.querySelector(${JSON.stringify(sel)}) ?? null)`);

            // --- a fresh start: the design's chunk out of every initiative, the toasts gone, the agent and the file as asked ---
            const reset = async (file, { linked = true, pane = false } = {}) => {
                await clearToasts(h);
                if (await h.ev(`!!document.querySelector("[data-initiative-picker]")`)) await escape(h);
                await clearSaved(h, ctx);
                ctx.linked = linked;
                ctx.idleSince = Date.now();
                await setAgent();
                await AC.focusAgent(h, A);
                await writeFile(file);
                await resetLog();
                if (pane) {
                    await showPane();
                } else {
                    await leavePane();
                    await AC.focusAgent(h, A);
                    await waitCard("waiting");
                }
            };
            // what a press of Save for later leaves, once the row stands: the chunk in `oid`, the order of the calls, the line
            const savedChunk = (oid, label = DESIGN_TITLE) => until(async () => chunkOf(await effortOf(h, oid), label));
            const orderOf = (calls) => calls.map((e) => e.command);
            const normDesign = (c) => ({
                title: c?.design?.title,
                project: c?.design?.project,
                spec: norm(c?.design?.spec),
                board: norm(c?.design?.board),
                shape: c?.design?.shape,
                brainstormTab: c?.design?.brainstorm?.tab,
                brainstormPath: norm(c?.design?.brainstorm?.path),
                savedts: c?.design?.savedts,
            });
            const designOk = (c) => {
                const d = normDesign(c);
                return (
                    c?.later === true &&
                    c?.status === "pending" &&
                    d.title === DESIGN_TITLE &&
                    d.project === PROJECT &&
                    d.spec.endsWith(SPEC_REL) &&
                    d.board.endsWith(`/.superpowers/design/${TOPIC}/project/${BOARD}`) &&
                    d.shape === "orchestrator" &&
                    d.brainstormTab === A &&
                    d.brainstormPath.endsWith(`/.superpowers/brainstorm/${TOPIC}/brainstorm.json`) &&
                    d.savedts > 0
                );
            };
            // a save from Chat's card on the agent as it stands, up to the row
            const saveFromChat = async (title) => {
                const pressed = await chatSavePress();
                const row = await waitChatSaved(title);
                const sent = await until(async () => (await prompts()).length >= 1);
                return { pressed, row, sent };
            };

            try {
                await h.cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
                await AC.focusAgent(h, A);
                await polishWaitFor(h, `!!${layerOf(A)}`, WAIT_MS);

                // A-card. a settled design, an agent linked to an initiative: Keep talking, Save for later, Approve
                await run("A-card: on Chat's Approve card Save for later stands between Keep talking and Approve in the secondary button's look, on, and its title names the initiative the agent is linked to", async (name) => {
                    await reset(settledFile(), { linked: true });
                    const up = await waitCard("waiting");
                    const named = await waitSaveTitle(TITLE.linked);
                    await polishNap(500);
                    const card = await readCard();
                    await shot("A-card");
                    const cls = (b) => (b?.cls ?? "").split(/\s+/);
                    rec(
                        name,
                        up &&
                            named &&
                            card.stage === "review" &&
                            card.order.join("|") === "Keep talking|Save for later|Approve" &&
                            card.save?.disabled === false &&
                            card.save.cls === card.keep?.cls &&
                            !cls(card.save).includes("bg-accent") &&
                            cls(card.approve).includes("bg-accent") &&
                            card.save.title.includes(TITLE.linked) &&
                            card.saved == null,
                        { up, named, card }
                    );
                });

                // A-blocked. a decision still the agent's guess: Save for later is off with Approve's reason
                await run("A-blocked: while Approve is off (a decision is still the agent's guess) Save for later is off with the same reason, as its title and beside the buttons", async (name) => {
                    await reset(blockedFile(), { linked: true });
                    const up = await waitCard("waiting");
                    await polishWaitFor(h, `(${FLAT}(${CHAT_CARD(A)}?.querySelector("[data-chat-bscard-approve-reason]"))) !== ""`, WAIT_MS);
                    await polishNap(400);
                    const card = await readCard();
                    await shot("A-blocked");
                    rec(
                        name,
                        up &&
                            card.reason !== "" &&
                            card.save?.disabled === true &&
                            card.approve?.disabled === true &&
                            card.save.title === card.reason &&
                            card.approve.title === card.reason &&
                            card.order.join("|") === "Keep talking|Save for later|Approve",
                        { up, card }
                    );
                });

                // A-pane. the same button in the Brainstorm pane's bar, on and off
                await run("A-pane: the pane's bar has Keep talking, Save for later and Approve and start run in that order, Save on for a settled design; with a guess left it is off with Approve's reason", async (name) => {
                    await reset(settledFile(), { linked: true, pane: true });
                    await polishNap(500);
                    const on = await readPane();
                    await shot("A-pane");
                    await writeFile(blockedFile());
                    await polishWaitFor(h, `(${FLAT}(${PANE}?.querySelector("[data-brainstorm-approve-reason]"))) !== ""`, WAIT_MS);
                    const off = await readPane();
                    await shot("A-pane-blocked");
                    await leavePane();
                    const texts = (p) => p.buttons.map((b) => b.text).join("|");
                    rec(
                        name,
                        on.pane &&
                            on.bar &&
                            texts(on) === "Keep talking|Save for later|Approve and start run" &&
                            on.save?.disabled === false &&
                            on.save.cls === on.buttons[0]?.cls &&
                            off.save?.disabled === true &&
                            off.approve?.disabled === true &&
                            off.reason !== "" &&
                            off.save.title === off.reason,
                        { on, off }
                    );
                });

                // A-kickoff. a kickoff is handed off, not saved: no button in Chat or in the pane
                await run("A-kickoff: a kickoff's card and bar have no Save for later; Hand off stands where Approve was", async (name) => {
                    const kickoff = { effort: O.linked, done: "The fixture hands off.", notdoing: "Nothing else.", failedif: "It does not hand off.", landing: "main" };
                    await reset(settledFile({ check: null, kickoff }), { linked: true });
                    const up = await waitCard("waiting");
                    await polishNap(500);
                    const card = await readCard();
                    await shot("A-kickoff");
                    await showPane();
                    const pane = await readPane();
                    await shot("A-kickoff-pane");
                    await leavePane();
                    rec(
                        name,
                        up &&
                            card.kickoff &&
                            card.save == null &&
                            card.approve?.text === "Hand off" &&
                            !card.order.includes("Save for later") &&
                            pane.kickoffBar &&
                            pane.save == null &&
                            !pane.bar,
                        { up, card, pane }
                    );
                });

                // A-saved. a press on a linked agent: the chunk, the sleep and the line in that order, the card folds into its row
                await run("A-saved: Save for later on a linked agent's card writes one later chunk in its initiative (the design's title, spec, board, shape, project, the brainstorm), arms the sleep, then tells the agent `brainstorm: saved <initiative>`; the toast offers Undo and Move to…; the card folds into \"Saved for later · <initiative>\" with Open, the agent waits on nobody, the sidebar line reads \"saved for later\" and the line draws no bubble", async (name) => {
                    await reset(settledFile(), { linked: true });
                    await waitSaveTitle(TITLE.linked);
                    const { pressed, row, sent } = await saveFromChat(TITLE.linked);
                    const chunk = await savedChunk(O.linked);
                    const marker = await agentTakes(savedLine(TITLE.linked));
                    await polishWaitFor(h, `(${layerOf(A)}?.textContent ?? "").includes(${JSON.stringify(marker)})`, WAIT_MS);
                    await polishNap(400);
                    const t = await readToast(`Saved for later in ${TITLE.linked}`);
                    const calls = await log();
                    const order = orderOf(calls);
                    const write = order.indexOf("effortmutate");
                    const arm = order.indexOf("agentssleepaftersave");
                    const told = order.indexOf("agentprompt");
                    const line = (await prompts())[0];
                    const card = await readCard();
                    const now = await brainstormNow();
                    await shot("A-saved");
                    rec(
                        name,
                        pressed != null &&
                            row &&
                            sent &&
                            designOk(chunk) &&
                            write >= 0 &&
                            write < arm &&
                            arm < told &&
                            (await arms()).length === 1 &&
                            (await arms())[0].data?.tab === A &&
                            (await prompts()).length === 1 &&
                            line?.data?.blockid === ctx.tab.blockId &&
                            line?.data?.text === savedLine(TITLE.linked) &&
                            t?.first === "Undo" &&
                            t?.second === "Move to…" &&
                            !card.card &&
                            card.saved?.oref === oref(O.linked) &&
                            card.saved.text === `Saved for later · ${TITLE.linked}` &&
                            card.saved.open &&
                            now.shownSaved &&
                            now.waits === false &&
                            now.line === "saved for later" &&
                            !card.text.includes("brainstorm: saved"),
                        { pressed, row, sent, chunk: normDesign(chunk), order, line: line?.data, t, card, now }
                    );
                });

                // A-pick. an agent linked to none: the picker at the press
                await run("A-pick: an agent linked to none gets the picker at the press (Save for later in…, with + New initiative); picking an initiative keeps the design there and the line names it", async (name) => {
                    await reset(settledFile(), { linked: false });
                    await polishWaitFor(h, `(${CHAT_CARD(A)}?.querySelector("[data-chat-bscard-save]")?.getAttribute("title") ?? "").includes("an initiative you pick")`, WAIT_MS);
                    const pressed = await chatSavePress();
                    const { up, picker } = await pickerUp("Save for later in…");
                    await shot("A-pick-picker");
                    const picked = up ? await pressElement(h, rowOf(oref(O.third))) : null;
                    const row = picked != null && (await waitChatSaved(TITLE.third));
                    const chunk = await savedChunk(O.third);
                    const sent = await until(async () => (await prompts()).length >= 1);
                    await agentTakes(savedLine(TITLE.third));
                    await polishNap(300);
                    await shot("A-pick");
                    rec(
                        name,
                        pressed != null &&
                            up &&
                            picker?.count === 1 &&
                            placedAt(picker, pressed) &&
                            picker.rows.includes(oref(O.third)) &&
                            picker.hasNew &&
                            picked != null &&
                            row &&
                            designOk(chunk) &&
                            sent &&
                            (await prompts())[0]?.data?.text === savedLine(TITLE.third),
                        { pressed, up, picker, picked, row, chunk: normDesign(chunk), prompts: (await prompts()).map((p) => p.data?.text) }
                    );
                });

                // A-new. the picker's New row: an initiative made for the design
                await run("A-new: the picker's + New initiative makes an initiative titled by the design and keeps it there", async (name) => {
                    await reset(settledFile(), { linked: false });
                    await polishWaitFor(h, `(${CHAT_CARD(A)}?.querySelector("[data-chat-bscard-save]")?.getAttribute("title") ?? "").includes("an initiative you pick")`, WAIT_MS);
                    const pressed = await chatSavePress();
                    const { up, picker } = await pickerUp("Save for later in…");
                    const picked = up ? await pressElement(h, `document.querySelector("[data-initiative-picker] [data-picker-new]")`) : null;
                    const row = picked != null && (await waitChatSaved(DESIGN_TITLE));
                    const made = await until(async () => (await fixtureEfforts(h)).find((e) => e.title === DESIGN_TITLE));
                    const full = made != null ? await effortOf(h, made.oref.replace(/^effort:/, "")) : null;
                    // the initiative is titled by the design, so the chunk's label may be numbered: found by its design
                    const chunk = (full?.chunks ?? []).find((c) => c.design?.brainstorm != null) ?? null;
                    await agentTakes(savedLine(DESIGN_TITLE));
                    await polishNap(300);
                    await shot("A-new");
                    rec(
                        name,
                        pressed != null &&
                            up &&
                            picker?.hasNew === true &&
                            picked != null &&
                            row &&
                            made != null &&
                            designOk(chunk),
                        { pressed, up, picker, picked, row, made: made?.oref, chunk: normDesign(chunk) }
                    );
                });

                // A-fails. a write that fails: the card stays with its error, nothing is sent or armed
                await run("A-fails: a save whose write fails leaves the card as it was with the error, tells the agent nothing and arms nothing; the button works again", async (name) => {
                    await reset(settledFile(), { linked: true });
                    await waitSaveTitle(TITLE.linked);
                    await h.ev(`(window.__sdaFail = true, true)`);
                    const pressed = await chatSavePress();
                    const errUp = await polishWaitFor(h, `!!${CHAT_CARD(A)}?.querySelector('[role="alert"]')`, 8000);
                    await polishNap(400);
                    const card = await readCard();
                    const calls = await log();
                    const kept = await holders(h);
                    await shot("A-fails");
                    const again = await polishWaitFor(h, `${CHAT_CARD(A)}?.querySelector("[data-chat-bscard-save]")?.disabled === false`, SHORT_MS);
                    rec(
                        name,
                        pressed != null &&
                            errUp &&
                            card.card &&
                            card.state === "waiting" &&
                            card.saved == null &&
                            card.errors.some((e) => /write was refused/.test(e)) &&
                            !calls.some((e) => e.command === "agentprompt" || e.command === "agentssleepaftersave") &&
                            kept.length === 0 &&
                            again,
                        { pressed, errUp, card, calls: orderOf(calls), kept: kept.length, again }
                    );
                });

                // A-run-taken. a run takes the design while the picker is open: no card is left to carry a line, so the refusal is a toast
                await run("A-run-taken: a design a run takes while the picker is open (the file gains its run, and Chat's Approve card folds away) is not saved: the pick writes no chunk, tells the agent nothing and arms nothing, and a toast, \"Couldn't save it for later\", says a run was started for it", async (name) => {
                    await reset(settledFile(), { linked: false });
                    await polishWaitFor(h, `(${CHAT_CARD(A)}?.querySelector("[data-chat-bscard-save]")?.getAttribute("title") ?? "").includes("an initiative you pick")`, WAIT_MS);
                    const pressed = await chatSavePress();
                    const { up } = await pickerUp("Save for later in…");
                    // the run starts while the picker is open: the file gains its run, the card goes, the picker stays
                    const wrote = await writeFile(settledFile({ run: TAKEN_RUN }));
                    const folded = await polishWaitFor(h, `${CHAT_CARD(A)} == null`, WAIT_MS);
                    const stillUp = await h.ev(`!!document.querySelector(${JSON.stringify(pickerSel("Save for later in…") + " [data-picker-row]")})`);
                    const picked = up && stillUp ? await pressElement(h, rowOf(oref(O.third))) : null;
                    const toast = picked != null && (await polishWaitFor(h, `!!${toastBody("Couldn't save it for later")}`, 8000));
                    await polishNap(400);
                    const t = await readToast("Couldn't save it for later");
                    // told once, with no chunk anywhere and the picker closed on the pick
                    const told = await h.ev(`(() => ({
                        toasts: [...document.querySelectorAll("[data-notification-toast]")].filter((x) => (x.textContent || "").includes("Couldn't save it for later")).length,
                        picker: !!document.querySelector("[data-initiative-picker]"),
                    }))()`);
                    const kept = await holders(h);
                    const calls = await log();
                    await shot("A-run-taken");
                    // the steps after this one start from a file with no run
                    await writeFile(settledFile());
                    rec(
                        name,
                        pressed != null &&
                            up &&
                            wrote &&
                            folded &&
                            stillUp === true &&
                            picked != null &&
                            toast &&
                            /A run was started for this design/.test(t?.text ?? "") &&
                            told.toasts === 1 &&
                            told.picker === false &&
                            kept.length === 0 &&
                            !calls.some((e) => e.command === "agentprompt" || e.command === "agentssleepaftersave"),
                        { pressed, up, wrote, folded, stillUp, picked, toast, text: t?.text, told, kept: kept.length, calls: orderOf(calls) }
                    );
                });

                // A-pane-saved. the pane's own press: the bar folds into the row
                await run("A-pane-saved: Save for later in the pane's bar does what Chat's does and the bar folds into \"Saved for later · <initiative>\" with Open", async (name) => {
                    await reset(settledFile(), { linked: true, pane: true });
                    await polishNap(500);
                    const pressed = await paneSavePress();
                    const row = await polishWaitFor(h, `(${FLAT}(${PANE}?.querySelector("[data-brainstorm-saved-bar]"))).includes(${JSON.stringify(`Saved for later · ${TITLE.linked}`)})`, 10000);
                    const chunk = await savedChunk(O.linked);
                    const sent = await until(async () => (await prompts()).length >= 1);
                    await polishNap(400);
                    const pane = await readPane();
                    const now = await brainstormNow();
                    await shot("A-pane-saved");
                    rec(
                        name,
                        pressed != null &&
                            row &&
                            designOk(chunk) &&
                            sent &&
                            (await prompts())[0]?.data?.text === savedLine(TITLE.linked) &&
                            pane.saved?.oref === oref(O.linked) &&
                            pane.saved.open &&
                            !pane.bar &&
                            pane.save == null &&
                            now.line === "saved for later" &&
                            now.waits === false,
                        { pressed, row, chunk: normDesign(chunk), pane, now }
                    );
                });

                // A-open. Open on the row shows the chunk on its initiative
                await run("A-open: Open on the saved row shows the chunk on its initiative (the initiative's sheet, on that chunk)", async (name) => {
                    const pane = await readPane();
                    const pressed = pane.saved != null ? await pressElement(h, `${PANE}?.querySelector("[data-design-saved-open]")`) : null;
                    const read = () =>
                        AC.agentPage(
                            h,
                            `const S = await mod("app/view/jarvis/initiativesheetstore.ts");
                            const J = await mod("app/view/jarvis/jarvisstore.ts");
                            return { sheet: globalStore.get(S.initiativeSheetAtom), open: globalStore.get(J.briefSheetOpenAtom) };`
                        );
                    const got = await until(async () => {
                        const s = await read();
                        return s.open === true && s.sheet?.chunk === DESIGN_TITLE ? s : null;
                    }, 10000);
                    await polishNap(500);
                    await shot("A-open");
                    // back to the agent for the steps after: the sheet closed, the pane left
                    await AC.agentPage(h, `const J = await mod("app/view/jarvis/jarvisstore.ts"); globalStore.set(J.briefSheetOpenAtom, false); return true;`);
                    await h.goto("agent");
                    await leavePane();
                    rec(name, pane.saved != null && pressed != null && got != null, { pane: pane.saved, pressed, got });
                });

                // A-move. Move to… on the toast: the row names the new initiative, the agent hears nothing more
                await run("A-move: Move to… on the toast moves the chunk (keeping the time it was saved) and the row names the new initiative; the agent is sent no second line", async (name) => {
                    await reset(settledFile(), { linked: true });
                    await waitSaveTitle(TITLE.linked);
                    const first = await saveFromChat(TITLE.linked);
                    const before = await savedChunk(O.linked);
                    await agentTakes(savedLine(TITLE.linked));
                    const linesBefore = (await prompts()).length;
                    const move = await toastButton(`Saved for later in ${TITLE.linked}`, "[data-notification-action-alt]");
                    const { up, picker } = move != null ? await pickerUp("Move to…") : { up: false, picker: null };
                    await shot("A-move-picker");
                    const picked = up ? await pressElement(h, rowOf(oref(O.other))) : null;
                    const row = picked != null && (await waitChatSaved(TITLE.other));
                    const after = await savedChunk(O.other);
                    const left = chunkOf(await effortOf(h, O.linked), DESIGN_TITLE);
                    await polishNap(400);
                    const card = await readCard();
                    await shot("A-move");
                    rec(
                        name,
                        first.row &&
                            before != null &&
                            move != null &&
                            up &&
                            !picker.rows.includes(oref(O.linked)) &&
                            picker.rows.includes(oref(O.other)) &&
                            picked != null &&
                            row &&
                            after?.later === true &&
                            after.design?.savedts === before.design?.savedts &&
                            left == null &&
                            card.saved?.oref === oref(O.other) &&
                            card.saved.text === `Saved for later · ${TITLE.other}` &&
                            !card.card &&
                            (await prompts()).length === linesBefore,
                        { first, before: normDesign(before), move, up, rows: picker?.rows, picked, row, after: normDesign(after), left, saved: card.saved, lines: [linesBefore, (await prompts()).length] }
                    );
                });

                // A-undo. Undo on the toast: the card is open again, the agent hears nothing, the pending sleep is cancelled
                await run("A-undo: Undo on the toast removes the chunk, the Approve card is open again (Save for later on), the agent is told nothing and the pending sleep is cancelled", async (name) => {
                    await reset(settledFile(), { linked: true });
                    await waitSaveTitle(TITLE.linked);
                    const first = await saveFromChat(TITLE.linked);
                    await agentTakes(savedLine(TITLE.linked));
                    const linesBefore = (await prompts()).length;
                    const undo = await toastButton(`Saved for later in ${TITLE.linked}`, "[data-notification-action]");
                    const back = undo != null && (await waitCard("waiting", 10000));
                    const gone = await until(async () => chunkOf(await effortOf(h, O.linked), DESIGN_TITLE) == null);
                    await polishWaitFor(h, `${CHAT_CARD(A)}?.querySelector("[data-chat-bscard-save]")?.disabled === false`, SHORT_MS);
                    await polishNap(400);
                    const card = await readCard();
                    const calls = await arms();
                    await shot("A-undo");
                    rec(
                        name,
                        first.row &&
                            undo != null &&
                            back &&
                            gone &&
                            card.card &&
                            card.saved == null &&
                            card.save?.disabled === false &&
                            (await prompts()).length === linesBefore &&
                            calls.length === 2 &&
                            calls[0].data?.cancel !== true &&
                            calls[1].data?.cancel === true &&
                            calls[1].data?.tab === A,
                        { first, undo, back, gone, card, arms: calls.map((c) => c.data), lines: [linesBefore, (await prompts()).length] }
                    );
                });

                // A-again. the file written again brings the card back; a second save updates the same chunk
                await run("A-again: once the agent writes the file again the Approve card is back (Save for later on), and a second save updates the same chunk (no second one, a newer saved time) and folds into the row again", async (name) => {
                    await reset(settledFile(), { linked: true });
                    await waitSaveTitle(TITLE.linked);
                    const first = await saveFromChat(TITLE.linked);
                    const one = await holders(h);
                    await agentTakes(savedLine(TITLE.linked));
                    // the person talks on, the agent rewrites a decision: the saved design is not the one in the file any more
                    await polishNap(1200);
                    await writeFile(changedFile(1));
                    const back = await waitCard("waiting", 15000);
                    await polishWaitFor(h, `${CHAT_CARD(A)}?.querySelector("[data-chat-bscard-save]")?.disabled === false`, SHORT_MS);
                    const card = await readCard();
                    const now = await brainstormNow();
                    await shot("A-again-card");
                    const linesBefore = (await prompts()).length;
                    await polishNap(300);
                    const pressed = await chatSavePress();
                    const picker = await h.ev(`!!document.querySelector("[data-initiative-picker]")`);
                    const row = pressed != null && (await waitChatSaved(TITLE.linked, 12000));
                    const two = await holders(h);
                    await polishNap(400);
                    await shot("A-again");
                    rec(
                        name,
                        first.row &&
                            one.length === 1 &&
                            back &&
                            card.card &&
                            card.saved == null &&
                            card.save?.disabled === false &&
                            now.shownSaved === false &&
                            pressed != null &&
                            !picker &&
                            row &&
                            two.length === 1 &&
                            two[0].oid === one[0].oid &&
                            two[0].label === one[0].label &&
                            two[0].later === true &&
                            two[0].design.savedts > one[0].design.savedts &&
                            (await prompts()).length === linesBefore + 1,
                        { first, one: one.map((c) => [c.oid, c.label, c.design.savedts]), back, card: { card: card.card, saved: card.saved, save: card.save }, now, pressed, picker, row, two: two.map((c) => [c.oid, c.label, c.later, c.design.savedts]), lines: [linesBefore, (await prompts()).length] }
                    );
                });

                // A-approve-again. Approve (and Change) hand the saved chunk to New run
                await run("A-approve-again: with the card back after a save, Approve opens New run with that chunk in the prefill's chunks (so a design that is built does not stay in Later), and so does Change in the pane", async (name) => {
                    await reset(settledFile(), { linked: true });
                    await waitSaveTitle(TITLE.linked);
                    const first = await saveFromChat(TITLE.linked);
                    const kept = (await holders(h))[0];
                    await agentTakes(savedLine(TITLE.linked));
                    await polishNap(1200);
                    await writeFile(changedFile(2));
                    const back = await waitCard("waiting", 15000);
                    await polishWaitFor(h, `${CHAT_CARD(A)}?.querySelector("[data-chat-bscard-approve]")?.disabled === false`, SHORT_MS);
                    const approve = await pressElement(h, `${CHAT_CARD(A)}?.querySelector("[data-chat-bscard-approve]")`);
                    // What the open launcher holds, read as save-design-run's READ_LAUNCHER reads it. The prefill atom is emptied as
                    // soon as the dialog takes it, so it cannot be waited on: the chunks are the atom the dialog fills from it,
                    // read with the dialog in the page. null until it holds one chunk.
                    const launcherChunks = () =>
                        AC.agentPage(
                            h,
                            `const L = await mod("app/view/agents/launcherstore.ts");
                            const chunks = globalStore.get(L.launcherChunksAtom);
                            return document.querySelector('[data-launcher]') != null && chunks.length === 1 ? chunks : null;`
                        );
                    const closeLauncher = () =>
                        AC.agentPage(
                            h,
                            `const L = await mod("app/view/agents/launcherstore.ts"); L.closeLauncher(agentsModel()); globalStore.set(L.launcherPrefillAtom, null); return true;`
                        );
                    const fromApprove = await until(launcherChunks, 10000);
                    const line = (await prompts()).find((p) => p.data?.text === "brainstorm: approved");
                    await polishNap(500);
                    await shot("A-approve-again");
                    await closeLauncher();
                    // the chunks atom outlives a close: wait for the dialog to go and empty it, or Change could pass on Approve's chunk
                    await polishWaitFor(h, `document.querySelector('[data-launcher]') == null`, SHORT_MS);
                    await AC.agentPage(
                        h,
                        `const L = await mod("app/view/agents/launcherstore.ts"); globalStore.set(L.launcherChunksAtom, []); return true;`
                    );
                    await showPane();
                    const change = await pressElement(
                        h,
                        `([...(${PANE}?.querySelectorAll("[data-brainstorm-approve-bar] button") ?? [])].find((b) => (b.textContent || "").trim() === "Change") ?? null)`
                    );
                    const fromChange = change != null ? await until(launcherChunks, 10000) : null;
                    await shot("A-approve-again-change");
                    await closeLauncher();
                    await leavePane();
                    const want = [{ effortoid: O.linked, chunklabel: kept?.label }];
                    rec(
                        name,
                        first.row &&
                            kept != null &&
                            back &&
                            approve != null &&
                            JSON.stringify(fromApprove) === JSON.stringify(want) &&
                            line != null &&
                            change != null &&
                            JSON.stringify(fromChange) === JSON.stringify(want),
                        { first, kept: kept && [kept.oid, kept.label], back, approve, fromApprove: fromApprove ?? null, line: line?.data, change, fromChange: fromChange ?? null, want }
                    );
                });
            } catch (e) {
                rec("the scenario's steps", false, `an unexpected error: ${String(e?.message ?? e)}`);
            }
            return steps;
        },

        async teardown(h, ctx) {
            const step = async (what, fn) => {
                try {
                    await fn();
                } catch (e) {
                    console.error(`save-design-approve teardown: ${what} failed: ${e?.message ?? e}`);
                }
            };
            await step("close a picker left open", async () => {
                if (await h.ev(`!!document.querySelector("[data-context-menu], [data-initiative-picker]")`)) await escape(h);
            });
            await step("clear the toasts", () => clearToasts(h));
            await step("close the launcher and the sheet", () =>
                AC.agentPage(
                    h,
                    `const L = await mod("app/view/agents/launcherstore.ts");
                    L.closeLauncher(agentsModel());
                    globalStore.set(L.launcherPrefillAtom, null);
                    globalStore.set(L.launcherChunksAtom, []);
                    const J = await mod("app/view/jarvis/jarvisstore.ts");
                    globalStore.set(J.briefSheetOpenAtom, false);
                    return true;`
                )
            );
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
                    if (c?.__sdaOrig) {
                        c.wshRpcCall = c.__sdaOrig;
                        delete c.__sdaOrig;
                    }
                    delete window.__sdaLog;
                    delete window.__sdaFail;
                    delete window.__chatSuggestFake;
                    return true;
                })()`)
            );
            await step("restore the roster", () => AC.restoreRoster(h));
            await step("close the fixture tab", () => closeTabs(h, ctx));
            await step("restore the keys", () =>
                h.ev(`(() => {
                    for (const [key, prev] of Object.entries(${JSON.stringify(ctx.prev ?? {})})) {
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
