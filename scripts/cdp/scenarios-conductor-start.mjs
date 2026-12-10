// conductor-start: Run autonomously on the initiative head and in the palette
// (docs/superpowers/specs/2026-12-05-kael-sync-conductor-core-design.md, "Starting"). kit is
// scenarios.mjs's JARVIS_KIT.
//
// Three initiatives of its own, made through effortcreate and deleted in teardown: one with a project and no conductor,
// one with no project, and one whose conductor names a live tab. No conductor is started and no agent is launched
// (AGENTS.md: a real agent costs tokens): EffortAutoCommand is replaced in the page (council/fixtures.mjs stubRpc) with an
// answer naming a real, empty tab that a fixture roster row (agent-page-fixtures.mjs) puts on the Agent roster, so the
// landing is the router's own. The fourth initiative's conductor is a stubbed EffortGetCommand answer, since the record
// is written only by a real start.
//   1. an initiative with a project and no conductor shows Run autonomously in its head;
//  1a. at a narrow sheet (a 520px window: the sheet is min(640px, 92vw)) the head's action row keeps Run autonomously and
//      every control whole inside the head, the agent's word gone; at full width the word is back, unclipped;
//   2. pressing it calls EffortAutoCommand once with the initiative's oid and lands on the Agent surface;
//   3. an initiative with no project shows the Project pill and no Run autonomously;
//   4. an initiative whose conductor field names a live tab shows no Run autonomously (Go to agent is what finds it);
//   5. the palette lists Run autonomously for an initiative with a project and not for one without, and running it
//      calls EffortAutoCommand once with that oid.

import * as AC from "./agent-page-fixtures.mjs";
import { waitFor } from "./attach.mjs";
import { rpcCalls, stubRpc, unstubRpc } from "./council/fixtures.mjs";

const PROJECT = "verify-conductor-start";
const TITLE = "verify-conductor-start";
const TITLE_NO_PROJECT = "verify-conductor-start no project";
const TITLE_LIVE = "verify-conductor-start live conductor";
const TAB_NAME = "verify-conductor-start conductor tab";

const q = (s) => JSON.stringify(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = (h, expr, ms = 10_000) => waitFor((e) => h.ev(e), expr, ms);

const SHEET = '[data-jarvis-brief-sheet="effort"]';
const headOf = (oid) => `document.querySelector(${q(`${SHEET} [data-jarvis-initiative-sheet-head$="${oid}"]`)})`;
const PALETTE_INPUT = `document.querySelector('input[data-palette-input]')`;
const verbKey = (oid) => `action:effort:auto:effort:effort:${oid}`;

// a real click at the middle-left of the element `expr` evaluates to; false when none is drawn
async function mouse(h, expr) {
    const at = await h.ev(`(() => {
        const el = ${expr};
        if (!el) return null;
        el.scrollIntoView({ block: "center", behavior: "instant" });
        const b = el.getBoundingClientRect();
        return { x: Math.round(b.x + Math.min(40, b.width / 2)), y: Math.round(b.y + b.height / 2) };
    })()`);
    if (at == null) return false;
    await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: at.x, y: at.y });
    for (const type of ["mousePressed", "mouseReleased"]) {
        await h.cdp("Input.dispatchMouseEvent", { type, x: at.x, y: at.y, button: "left", clickCount: 1 });
    }
    return true;
}

// what the head draws of the move under test, read in one pass
const readHead = (h, oid) =>
    h.ev(`(() => {
        const head = ${headOf(oid)};
        if (!head) return null;
        const t = (el) => (el?.innerText ?? "").replace(/\\s+/g, " ").trim();
        const btn = head.querySelector("[data-jarvis-run-auto]");
        return {
            runAuto: btn != null,
            runAutoText: t(btn),
            projectPill: head.querySelector("[data-jarvis-sheet-set-project]") != null,
            work: head.querySelector("[data-jarvis-work-on]")?.getAttribute("data-jarvis-work-on") ?? null,
        };
    })()`);

// the head's action row (initiativesheet.tsx data-jarvis-sheet-actions): its width, each control's box and whether its
// label is cut, and whether the agent's word is drawn and whole
const readActions = (h, oid) =>
    h.ev(`(() => {
        const head = ${headOf(oid)};
        const row = head?.querySelector("[data-jarvis-sheet-actions]");
        if (!row) return null;
        const hb = head.getBoundingClientRect();
        const controls = [...row.querySelectorAll("button")].map((b) => {
            const r = b.getBoundingClientRect();
            return {
                label: (b.innerText || b.getAttribute("aria-label") || "").replace(/\\s+/g, " ").trim(),
                inside: r.left >= hb.left - 0.5 && r.right <= hb.right + 0.5,
                height: Math.round(r.height),
                clipped: b.scrollWidth > b.clientWidth + 1,
            };
        });
        const agent = row.querySelector("[data-jarvis-sheet-agent]");
        return {
            rowWidth: Math.round(row.getBoundingClientRect().width),
            controls,
            agentShown: agent != null && getComputedStyle(agent).display !== "none",
            agentClipped: agent != null && agent.scrollWidth > agent.clientWidth + 1,
        };
    })()`);

// the surface the cockpit shows and the agent it focuses, from the app's one AgentsViewModel
const readLanding = (h) =>
    AC.agentPage(
        h,
        `const m = agentsModel();
        return { surface: globalStore.get(m.surfaceAtom), focus: globalStore.get(m.focusIdAtom) };`
    );

const conductorStart = (kit) => {
    const { makeTab, closeTabs } = AC.tabFixtures({ waveService: kit.waveService });
    const rosterRow = (ctx) => ({
        project: PROJECT,
        task: "",
        agent: "claude",
        model: "opus",
        state: "idle",
        idleSince: Date.now() - 60_000,
        id: ctx.tab.tabId,
        name: TAB_NAME,
        blockId: ctx.tab.blockId,
        // the conductor of the third initiative, so the head's own Go to agent finds it (initiativework.ts openAgentFor)
        effortId: ctx.oids.live,
    });

    // a reload clears the page's stubs, roster fixture and initiative cache; this puts back what a step needs
    async function prepare(h, ctx) {
        await kit.briefReload(h);
        await AC.setRoster(h, [rosterRow(ctx)]);
        await stubRpc(h, ["EffortAutoCommand"], { EffortAutoCommand: { value: { tabid: ctx.tab.tabId } } });
    }

    // the initiative in the sheet, its plan drawn (so the head holds the initiative it reads, not only the card)
    async function openSheet(h, oid) {
        await h.goto("jarvis");
        await until(h, `typeof window.__openAddress === "function"`, 5_000);
        await h.ev(`window.__openAddress(${q("effort:" + oid)})`);
        const drawn = await until(h, `!!document.querySelector(${q(`${SHEET} [data-jarvis-tracker-chunk]`)}) && !!${headOf(oid)}`);
        return drawn;
    }

    return {
        name: "conductor-start",
        surface: "jarvis",

        async arrange(h) {
            const ctx = { oids: {} };
            await h.goto("jarvis");
            try {
                // a run that stopped half way left these behind
                const left = (await h.rpc("effortlist", {}))?.efforts ?? [];
                for (const e of left.filter((x) => [TITLE, TITLE_NO_PROJECT, TITLE_LIVE].includes(x.title))) {
                    await h.rpc("effortdelete", { effortoid: e.oref.replace(/^effort:/, "") }).catch(() => {});
                }
                const make = async (key, title, project) => {
                    const made = await h.rpc("effortcreate", {
                        title,
                        ...(project ? { project } : {}),
                        chunks: [{ label: "The one chunk" }],
                    });
                    ctx.oids[key] = made.effortoid;
                };
                await make("plain", TITLE, PROJECT);
                await make("noproject", TITLE_NO_PROJECT, "");
                await make("live", TITLE_LIVE, PROJECT);
                // a real tab, with nothing running in it: the stubbed start answers with it
                ctx.tab = await makeTab(h, ctx, { label: PROJECT });
            } catch (e) {
                ctx.arrangeError = String(e?.message ?? e);
            }
            return ctx;
        },

        async assert(h, ctx) {
            if (ctx.arrangeError != null) {
                return [{ step: "0. three initiatives and a tab were made", ok: false, detail: ctx.arrangeError }];
            }
            const steps = [];
            const step = async (name, run) => {
                try {
                    const r = await run();
                    steps.push({ step: name, ok: r.ok === true, detail: r.detail });
                } catch (e) {
                    steps.push({ step: name, ok: false, detail: `the step threw: ${String(e?.message ?? e)}` });
                }
            };
            await prepare(h, ctx);

            await step("1. an initiative with a project and no conductor shows Run autonomously in its head", async () => {
                if (!(await openSheet(h, ctx.oids.plain))) return { ok: false, detail: "the sheet drew no plan" };
                const shown = await until(h, `!!${headOf(ctx.oids.plain)}?.querySelector("[data-jarvis-run-auto]")`, 5_000);
                await sleep(300);
                await h.shot("cdp-shots/conductor-start-head.png");
                // What's new's picture of this feature (CHANGELOG's big line)
                await h.whatsnewShot("conductor", { selector: SHEET, version: "1.16.0", align: "top" }).catch((e) => console.log(`whatsnew shot conductor: ${e.message}`));
                const r = await readHead(h, ctx.oids.plain);
                const problems = [];
                if (!shown) problems.push("no Run autonomously in the head");
                if (r?.runAutoText !== "Run autonomously") problems.push(`button text "${r?.runAutoText}"`);
                if (r?.projectPill) problems.push("the Project pill is drawn for an initiative with a project");
                return { ok: problems.length === 0, detail: problems.join("; ") || `head ${JSON.stringify(r)}` };
            });

            await step("1a. at a narrow sheet the head keeps Run autonomously and every control whole, without the agent's word", async () => {
                const viewport = (width, height) =>
                    h.cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
                const settle = async (ok) => {
                    let r = null;
                    for (let waited = 0; waited < 4_000; waited += 200) {
                        r = await readActions(h, ctx.oids.plain);
                        if (r != null && ok(r)) break;
                        await sleep(200);
                    }
                    return r;
                };
                const problems = [];
                const check = (r, at) => {
                    const runAuto = r.controls.find((c) => c.label === "Run autonomously");
                    if (runAuto == null) problems.push(`${at}: no Run autonomously in the action row`);
                    else if (runAuto.clipped || runAuto.height > 30) problems.push(`${at}: Run autonomously is cut or wraps (${JSON.stringify(runAuto)})`);
                    for (const c of r.controls) {
                        if (!c.inside) problems.push(`${at}: "${c.label}" runs past the head`);
                        if (c.clipped) problems.push(`${at}: "${c.label}" is cut`);
                    }
                };
                try {
                    await viewport(520, 900);
                    const narrow = await settle((r) => r.rowWidth < 480);
                    await sleep(300);
                    await h.shot("cdp-shots/conductor-start-head-narrow.png");
                    if (narrow == null) return { ok: false, detail: "no action row in the head at 520px" };
                    if (narrow.rowWidth >= 480) problems.push(`narrow: the action row is ${narrow.rowWidth}px, want under 480`);
                    check(narrow, "narrow");
                    if (narrow.agentShown) problems.push("narrow: the agent's word is still drawn under 480px");
                    await viewport(1600, 1000);
                    const wide = await settle((r) => r.rowWidth >= 480 && r.agentShown);
                    await sleep(300);
                    await h.shot("cdp-shots/conductor-start-head-wide.png");
                    if (wide == null) return { ok: false, detail: "no action row in the head at 1600px" };
                    check(wide, "wide");
                    if (!wide.agentShown) problems.push(`wide: the agent's word is gone at a ${wide.rowWidth}px row`);
                    else if (wide.agentClipped) problems.push("wide: the agent's word is cut");
                    return {
                        ok: problems.length === 0,
                        detail: problems.join("; ") || `narrow ${JSON.stringify(narrow)} wide ${JSON.stringify(wide)}`,
                    };
                } finally {
                    await h.cdp("Emulation.clearDeviceMetricsOverride").catch(() => {});
                }
            });

            await step("2. pressing it calls EffortAutoCommand once with the initiative's oid and lands on the Agent surface", async () => {
                if (!(await mouse(h, `${headOf(ctx.oids.plain)}?.querySelector("[data-jarvis-run-auto]")`))) {
                    return { ok: false, detail: "no Run autonomously to press" };
                }
                let calls = [];
                for (let waited = 0; waited < 5_000 && calls.length === 0; waited += 250) {
                    await sleep(250);
                    calls = await rpcCalls(h, "EffortAutoCommand");
                }
                // a double start would show as a second call a moment later
                await sleep(800);
                calls = await rpcCalls(h, "EffortAutoCommand");
                let landing = await readLanding(h);
                for (let waited = 0; waited < 5_000 && landing.surface !== "agent"; waited += 250) {
                    await sleep(250);
                    landing = await readLanding(h);
                }
                const problems = [];
                if (calls.length !== 1) problems.push(`${calls.length} EffortAutoCommand calls, want 1`);
                else if (JSON.stringify(calls[0].data) !== JSON.stringify({ effortoid: ctx.oids.plain })) {
                    problems.push(`called with ${JSON.stringify(calls[0].data)}`);
                }
                if (landing.surface !== "agent") problems.push(`the surface is "${landing.surface}", want agent`);
                if (landing.focus !== ctx.tab.tabId) problems.push(`the focused agent is "${landing.focus}", want the conductor's tab ${ctx.tab.tabId}`);
                await h.shot("cdp-shots/conductor-start-landed.png");
                return { ok: problems.length === 0, detail: problems.join("; ") || `1 call, landed on ${landing.surface} / ${landing.focus}` };
            });

            await step("3. an initiative with no project shows the Project pill and no Run autonomously", async () => {
                if (!(await openSheet(h, ctx.oids.noproject))) return { ok: false, detail: "the sheet drew no plan" };
                // the pill draws once the head holds the initiative, so the absence below is read after the head can show it
                await until(h, `!!${headOf(ctx.oids.noproject)}?.querySelector("[data-jarvis-sheet-set-project]")`, 5_000);
                await sleep(300);
                const r = await readHead(h, ctx.oids.noproject);
                const problems = [];
                if (!r?.projectPill) problems.push("no Project pill");
                if (r?.runAuto) problems.push("Run autonomously is drawn with no project");
                return { ok: problems.length === 0, detail: problems.join("; ") || `head ${JSON.stringify(r)}` };
            });

            await step("4. an initiative whose conductor names a live tab shows no Run autonomously in its head", async () => {
                // the record is written only by a real start: the page reads an initiative whose conductor is the live tab
                const real = (await h.rpc("effortget", { effortoid: ctx.oids.live }))?.effort;
                if (real == null) return { ok: false, detail: "effortget returned no initiative to give a conductor" };
                const oref = `effort:${ctx.oids.live}`;
                await stubRpc(h, ["EffortGetCommand"], {
                    EffortGetCommand: { value: { effort: { ...real, conductor: { tab: ctx.tab.tabId } } } },
                });
                await AC.agentPage(
                    h,
                    `const S = await mod("app/view/jarvis/effortstore.ts"); await S.loadEffortDetail(${q(oref)}, Number.MAX_SAFE_INTEGER); return true;`
                );
                const held = await AC.agentPage(
                    h,
                    `const S = await mod("app/view/jarvis/effortstore.ts"); return globalStore.get(S.effortDetailAtom).get(${q(oref)})?.conductor?.tab ?? null;`
                );
                if (held !== ctx.tab.tabId) return { ok: false, detail: `the page's initiative holds conductor tab ${held}, want ${ctx.tab.tabId}` };
                if (!(await openSheet(h, ctx.oids.live))) return { ok: false, detail: "the sheet drew no plan" };
                // Go to agent draws once the roster row for the conductor's tab is read: wait for it, then read the absence
                const goes = await until(h, `${headOf(ctx.oids.live)}?.querySelector("[data-jarvis-work-on]")?.getAttribute("data-jarvis-work-on") === "go"`, 5_000);
                await sleep(300);
                await h.shot("cdp-shots/conductor-start-live.png");
                const r = await readHead(h, ctx.oids.live);
                const problems = [];
                if (r?.runAuto) problems.push("Run autonomously is drawn while the conductor's tab is on the roster");
                if (!goes) problems.push(`the head's Work on button reads "${r?.work}", want go (Go to agent)`);
                return { ok: problems.length === 0, detail: problems.join("; ") || `head ${JSON.stringify(r)}` };
            });

            await step("5. the palette lists Run autonomously for an initiative with a project, and running it calls EffortAutoCommand once", async () => {
                // a fresh page: the stubbed initiative read is gone, and the palette lists what the server holds
                await prepare(h, ctx);
                const opened = await kit.openPalette(h);
                if (!opened) return { ok: false, detail: "Ctrl+P opened no palette" };
                await h.ev(`(() => {
                    const el = ${PALETTE_INPUT};
                    if (!el) return false;
                    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
                    set.call(el, ${q(`Run autonomously ${TITLE}`)});
                    el.dispatchEvent(new Event("input", { bubbles: true }));
                    return true;
                })()`);
                const row = `document.querySelector(${q(`[data-palette-key="${verbKey(ctx.oids.plain)}"]`)})`;
                const listed = await until(h, `!!${row}`, 10_000);
                // the title prefix matches the no-project initiative too ("… no project"): its row must not be there
                const noProjectRow = await h.ev(`!!document.querySelector(${q(`[data-palette-key="${verbKey(ctx.oids.noproject)}"]`)})`);
                await h.shot("cdp-shots/conductor-start-palette.png");
                if (!listed) return { ok: false, detail: "the palette listed no Run autonomously row for the initiative with a project" };
                const text = await h.ev(`(${row}?.innerText ?? "").replace(/\\s+/g, " ").trim()`);
                await h.ev(`${row}.click()`);
                let calls = [];
                for (let waited = 0; waited < 5_000 && calls.length === 0; waited += 250) {
                    await sleep(250);
                    calls = await rpcCalls(h, "EffortAutoCommand");
                }
                await sleep(800);
                calls = await rpcCalls(h, "EffortAutoCommand");
                const problems = [];
                if (noProjectRow) problems.push("the palette lists Run autonomously for the initiative with no project");
                if (calls.length !== 1) problems.push(`${calls.length} EffortAutoCommand calls, want 1`);
                else if (JSON.stringify(calls[0].data) !== JSON.stringify({ effortoid: ctx.oids.plain })) {
                    problems.push(`called with ${JSON.stringify(calls[0].data)}`);
                }
                return { ok: problems.length === 0, detail: problems.join("; ") || `row "${text}", 1 call` };
            });

            return steps;
        },

        async teardown(h, ctx) {
            const step = async (what, fn) => {
                try {
                    await fn();
                } catch (e) {
                    console.error(`conductor-start teardown: ${what} failed: ${e?.message ?? e}`);
                }
            };
            await step("close the palette", () =>
                h.ev(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }))`)
            );
            await step("put the stubbed commands back", () => unstubRpc(h));
            await step("put the roster back", () => AC.restoreRoster(h));
            await step("close the tab", () => closeTabs(h, ctx));
            for (const oid of Object.values(ctx.oids ?? {})) {
                await step("delete an initiative", () => h.rpc("effortdelete", { effortoid: oid }));
            }
            await step("reload onto the live app", () => kit.briefReload(h));
        },
    };
};

export default function (kit) {
    return [conductorStart(kit)];
}
