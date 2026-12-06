// conductor-card: where a conductor shows on the agent card (docs/superpowers/specs/2026-12-05-kael-sync-conductor-brakes-
// design.md, "Where it shows", Cockpit: no tile, no footer, one line on the card). kit is scenarios.mjs's JARVIS_KIT.
//
// One initiative of its own, made through effortcreate and deleted in teardown, with a conductor record seeded onto it
// through the dev app's fixture door (effortconductorseed): the record's tab is a real tab, flagged session:conductor and
// session:effort as a started conductor's is, with nothing running in it. The Agent roster is a fixture
// (agent-page-fixtures.mjs) holding that tab's row and a worker's row on the same initiative, as conductor-start does,
// so no agent is launched. The line reads the initiative's title and phase off the briefing's summary, which the page
// loads from the server, so the seeded record is what the card shows.
//   1. the conductor's card reads `Conductor: <title>`, and the worker's card, on the same initiative, draws no line;
//   2. with the record paused, the conductor's card reads `Conductor: <title> · paused`.

import * as AC from "./agent-page-fixtures.mjs";
import { waitFor } from "./attach.mjs";

const PROJECT = "verify-conductor-card";
const TITLE = "verify-conductor-card initiative";
const CONDUCTOR_NAME = "verify-conductor-card conductor";
const WORKER = { id: "fx-conductor-card-worker", name: "verify-conductor-card worker", blockId: "fx-blk-conductor-card-worker" };
// the Cockpit draws cards or the office: the line is the card's, and the view is stored, so a profile that last left it on
// the office would put the agent in a room with no card (kael-ask-keys sets it the same way)
const VIEW_KEY = "cockpit.view";
// the page's first briefing is the Brief's own read of every ledger, which takes well past a few seconds on a warm corpus
const BRIEFING_WAIT_MS = 90_000;

const q = (s) => JSON.stringify(s);
const until = (h, expr, ms = 10_000) => waitFor((e) => h.ev(e), expr, ms);

const CARD = (id) => `document.querySelector('[data-cockpit-surface] [data-agent-id="${id}"]')`;
const LINE = (id) => `${CARD(id)}?.querySelector("[data-agent-conductor-line]")`;

// the card's conductor line as drawn: null when the card is not on the Cockpit, text null when it has no line
const readLine = (h, id) =>
    h.ev(`(() => {
        const card = ${CARD(id)};
        if (!card) return null;
        const el = card.querySelector("[data-agent-conductor-line]");
        if (!el) return { text: null };
        return {
            text: (el.innerText ?? "").replace(/\\s+/g, " ").trim(),
            ellipsis: getComputedStyle(el).textOverflow === "ellipsis",
        };
    })()`);

// the initiative's summary as the page's briefing holds it: the title and the conductor's phase the card reads
const readSummary = (h, oid) =>
    AC.agentPage(
        h,
        `const B = await mod("app/view/jarvis/briefingstore.ts");
        const e = globalStore.get(B.briefingStateAtom).snapshot?.state.efforts?.find((x) => x.oref === ${q("effort:" + oid)});
        return e == null ? null : { title: e.title, phase: e.conductor?.phase ?? null };`
    );

// waits for the briefing to hold the initiative's summary at `phase`
async function waitForPhase(h, oid, phase) {
    let seen = null;
    for (let waited = 0; waited < BRIEFING_WAIT_MS; waited += 1_000) {
        seen = await readSummary(h, oid).catch(() => null);
        if (seen?.phase === phase) return { ok: true, seen };
        await new Promise((r) => setTimeout(r, 1_000));
    }
    return { ok: false, seen };
}

const conductorCard = (kit) => {
    const { makeTab, closeTabs } = AC.tabFixtures({ waveService: kit.waveService });

    const rows = (ctx) => [
        {
            id: ctx.tab.tabId,
            name: CONDUCTOR_NAME,
            project: PROJECT,
            task: "",
            state: "working",
            agent: "claude",
            model: "opus",
            activeMs: 60_000,
            blockId: ctx.tab.blockId,
            effortId: ctx.oid,
            conductor: true,
        },
        // a worker of the same initiative: it works on it too (effortId), and is no conductor
        {
            id: WORKER.id,
            name: WORKER.name,
            project: PROJECT,
            task: "",
            state: "working",
            agent: "claude",
            model: "opus",
            activeMs: 60_000,
            blockId: WORKER.blockId,
            effortId: ctx.oid,
        },
    ];

    // the record a started conductor holds once its hand-off is accepted, with the brake the step names
    const record = (ctx, extra = {}) => ({
        tab: ctx.tab.tabId,
        goal: "verify the conductor's card",
        landing: "main",
        handoffts: Date.now() - 60_000,
        ...extra,
    });

    // a reload clears the page's roster fixture, so each step starts from a page that has it and the Cockpit open
    async function prepare(h, ctx) {
        await h.ev(`localStorage.setItem(${q(VIEW_KEY)}, ${q(JSON.stringify("cards"))})`);
        await kit.briefReload(h);
        await kit.briefViewport(h, 1600, 1000);
        await AC.setRoster(h, rows(ctx));
        await h.goto("cockpit");
    }

    return {
        name: "conductor-card",
        surface: "cockpit",

        async arrange(h) {
            const ctx = {};
            try {
                await h.goto("jarvis");
                ctx.prevView = await h.ev(`localStorage.getItem(${q(VIEW_KEY)})`);
                // a run that stopped half way left an initiative behind
                const left = (await h.rpc("effortlist", {}))?.efforts ?? [];
                for (const e of left.filter((x) => x.title === TITLE)) {
                    await h.rpc("effortdelete", { effortoid: e.oref.replace(/^effort:/, "") }).catch(() => {});
                }
                const made = await h.rpc("effortcreate", { title: TITLE, project: PROJECT, chunks: [{ label: "The one chunk" }] });
                ctx.oid = made.effortoid;
                // a real tab, flagged as a started conductor's is, with nothing running in it
                ctx.tab = await makeTab(h, ctx, {
                    label: PROJECT,
                    tabMeta: { "session:conductor": true, "session:effort": `effort:${ctx.oid}` },
                });
                await h.rpc("effortconductorseed", { effortoid: ctx.oid, conductor: record(ctx) });
            } catch (e) {
                ctx.arrangeError = String(e?.message ?? e);
            }
            return ctx;
        },

        async assert(h, ctx) {
            if (ctx.arrangeError != null) {
                return [{ step: "0. an initiative with a conductor record and a conductor's tab were made", ok: false, detail: ctx.arrangeError }];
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

            await step("1. the conductor's card reads Conductor: <title>, and a worker's card on the same initiative draws no line", async () => {
                await prepare(h, ctx);
                const phase = await waitForPhase(h, ctx.oid, "driving");
                if (!phase.ok) {
                    return { ok: false, detail: `the briefing's summary never held the conductor driving: ${JSON.stringify(phase.seen)}` };
                }
                const want = `Conductor: ${TITLE}`;
                const drawn = await until(h, `${LINE(ctx.tab.tabId)}?.innerText?.trim() === ${q(want)}`, 10_000);
                // the worker's card is drawn before its missing line is read: an absence on a card not there means nothing
                const workerUp = await until(h, `!!${CARD(WORKER.id)}`, 10_000);
                await h.shot("cdp-shots/conductor-card-driving.png");
                const line = await readLine(h, ctx.tab.tabId);
                const worker = await readLine(h, WORKER.id);
                const problems = [];
                if (!drawn) problems.push(`the conductor's card reads ${JSON.stringify(line?.text ?? null)}, want ${JSON.stringify(want)}`);
                else if (line.ellipsis !== true) problems.push("the line is not truncated with an ellipsis");
                if (!workerUp) problems.push("the worker's card is not on the Cockpit");
                else if (worker?.text != null) problems.push(`the worker's card draws a line: ${JSON.stringify(worker.text)}`);
                return { ok: problems.length === 0, detail: problems.join("; ") || `conductor ${JSON.stringify(line)}, worker ${JSON.stringify(worker)}` };
            });

            await step("2. with the record paused, the conductor's card reads Conductor: <title> · paused", async () => {
                await h.rpc("effortconductorseed", { effortoid: ctx.oid, conductor: record(ctx, { pausedts: Date.now() }) });
                // the line reads the briefing's summary: the page loads it again, as any act that changes a record does
                await AC.agentPage(h, `const B = await mod("app/view/jarvis/briefingstore.ts"); B.loadBriefing(); return true;`);
                const phase = await waitForPhase(h, ctx.oid, "paused");
                if (!phase.ok) {
                    return { ok: false, detail: `the briefing's summary never held the conductor paused: ${JSON.stringify(phase.seen)}` };
                }
                const want = `Conductor: ${TITLE} · paused`;
                const drawn = await until(h, `${LINE(ctx.tab.tabId)}?.innerText?.trim() === ${q(want)}`, 10_000);
                await h.shot("cdp-shots/conductor-card-paused.png");
                const line = await readLine(h, ctx.tab.tabId);
                return {
                    ok: drawn,
                    detail: drawn ? `conductor ${JSON.stringify(line)}` : `the conductor's card reads ${JSON.stringify(line?.text ?? null)}, want ${JSON.stringify(want)}`,
                };
            });

            return steps;
        },

        async teardown(h, ctx) {
            const step = async (what, fn) => {
                try {
                    await fn();
                } catch (e) {
                    console.error(`conductor-card teardown: ${what} failed: ${e?.message ?? e}`);
                }
            };
            await step("put the roster back", () => AC.restoreRoster(h));
            await step("put the Cockpit's view back", () =>
                h.ev(
                    ctx.prevView == null
                        ? `localStorage.removeItem(${q(VIEW_KEY)})`
                        : `localStorage.setItem(${q(VIEW_KEY)}, ${q(ctx.prevView)})`
                )
            );
            await step("close the tab", () => closeTabs(h, ctx));
            if (ctx.oid != null) {
                await step("delete the initiative", () => h.rpc("effortdelete", { effortoid: ctx.oid }));
            }
            await step("reload onto the live app", () => kit.briefReload(h));
        },
    };
};

export default function (kit) {
    return [conductorCard(kit)];
}
