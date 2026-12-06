// cockpit-lead-stream: a kept run card keeps its lead's transcript stream
// (docs/superpowers/specs/2026-12-06-kael-sync-cockpit-picks-design.md, "5." a kept card keeps its stream). An idle lead past
// the 5-minute grace still streams while `runCardKept` (cardgridlayout.ts) keeps its run's card, and stops being streamed once
// the run finishes and its land settles (the shell's AgentStreams passes `keptLeadIds` to `streamableTranscriptAgents`).
// kit is scenarios.mjs's RUN_PICKS_KIT: JARVIS_KIT (arrangeFixtureRun, teardownFixtureRun, waitForDispatch, polishWaitFor)
// plus seedDag, fstWriteRun and the attention-cross-channel gate helpers (ATTN_TASKS, attnParkAtGate, ATTN_TICK_SETTLE_MS).
//
// One scenario on one real fixture run (arrangeFixtureRun, deferred, in a temp dir). Its dag is the gate probe's two tasks, parked
// at the gate the way attention-cross-channel parks it (stored `awaiting-review`, t-1 done and unreleased, no task in flight, so
// the watchdog does not tick it): the dag is unfinished, so `runCardKept` keeps the card, and it stays so however long the
// scenario takes. The attention list is never written by hand: the gate is a real wait the server lists.
// arrangeFixtureRun's roster file is read once at boot, so the roster is set after it with setRoster, in full, and nowhere
// else: the run's lead, idle since 20 minutes ago (four times the grace), carrying the run id and a temp transcript that
// holds one known message; a plain idle agent, as long past the grace, with a transcript of its own, as the control; and a third
// idle agent with no transcript, which holds the focus (the always-mounted Agent surface refocuses a default agent whenever the
// focus is cleared, and here that default would be the lead, whose focus-rule stream would stand in for the rule under test; a
// transcript-less agent can never be streamed, so it takes the focus off both). No agent runs: the lead, the plain agent and
// the focus holder are made-up roster rows, and nothing is written into ~/.claude/projects.
//   1. the run's card is kept because its dag is unfinished (the app's own `runCardKept` on its lineage), and the idle lead,
//      past the grace and not the focused agent (the transcript-less one is), is one of the kept leads;
//   2. the card's Lead line shows the file's message from the live stream: `entriesAtomFor(lead)` holds it, the lead has no
//      `previousInfo` to show it from (only an asking agent has any), and the card's text carries it;
//   3. the plain idle agent past the grace streams nothing: its live entries stay empty once the lead's have arrived.
// Before the shell passed `keptIds`, an idle lead past the grace had no stream, so step 2 reads empty entries and a card with no
// message: it fails. The stream's end (the run finishing and its land settling) is the unit tests': `keptLeadIds` drops a
// landed or cancelled run's lead, and `useCardStreams` stops what is no longer wanted.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { agentPage, assistantText, restoreRoster, setRoster, userText, writeTranscript } from "./agent-page-fixtures.mjs";

const NAME = "cockpit-lead-stream";
// ids of its own, not the fixture file's `fx-lead`: an earlier scenario's live entries for that id must not be read here
const LEAD = { id: "fx-lead-stream", name: "lead stream lead", blockId: "fx-blk-lead-stream" };
const PLAIN = { id: "fx-lead-stream-plain", name: "lead stream plain" };
// no transcript path, so nothing streams it, whatever its state or focus
const FOCUS = { id: "fx-lead-stream-focus", name: "lead stream focus" };
const LEAD_MESSAGE = "Lead stream fixture: the plan waits at its gate for the person.";
const PLAIN_MESSAGE = "Lead stream fixture: a plain idle agent past its grace, which nothing streams.";
// four times IDLE_GRACE_MS (300 s): well past it, whatever the clock's tick
const IDLE_FOR_MS = 20 * 60_000;
const VIEW_KEY = "cockpit.view";
const WAIT_MS = 20_000;
// a stream the plain agent had would have opened in the same effect as the lead's and delivered as fast: this long past the
// lead's first message is enough to have seen it
const SETTLE_MS = 1_500;

const q = (s) => JSON.stringify(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// what the dag must hold once parked at the gate (the gate probe's own print: attnGateFingerprint in scenarios.mjs)
const gateFingerprint = (dag) =>
    JSON.stringify([dag?.status, (dag?.tasks ?? []).map((t) => [t.id, t.state, t.runid ?? "", t.released === true])]);

// the lead card's own box on the Cockpit: a run card carries its lead's id
const LEAD_CARD = `document.querySelector('[data-cockpit-surface] [data-agent-id="${LEAD.id}"]')`;

// the app's own view of the run and the two agents, read in one pass through its modules and its model
const readState = (h, ctx) =>
    agentPage(
        h,
        `const L = await mod("app/view/agents/livetranscriptatoms.ts");
        const G = await mod("app/view/agents/cardgridlayout.ts");
        const V = await mod("app/view/agents/agentsviewmodel.ts");
        const model = agentsModel();
        const agents = globalStore.get(model.agentsAtom);
        const lineage = globalStore.get(model.lineageAtom);
        const lead = agents.find((a) => a.id === ${q(LEAD.id)});
        const run = lineage.runs[${q(ctx.runId)}];
        const messages = (id) =>
            globalStore.get(L.entriesAtomFor(id)).flatMap((e) => (e.kind === "message" ? [e.text] : []));
        const card = flat(${LEAD_CARD});
        return {
            role: lineage.roles[${q(LEAD.id)}]?.kind ?? null,
            dag: run?.dag?.status ?? null,
            land: run?.land?.state ?? null,
            kept: run != null && G.runCardKept(run),
            keptLeads: G.keptLeadIds(lineage, agents),
            leadState: lead?.state ?? null,
            recentlyIdle: lead != null && V.isRecentlyIdle(lead, globalStore.get(model.structuralNowAtom)),
            previousInfo: lead?.previousInfo?.length ?? 0,
            focus: globalStore.get(model.focusIdAtom) ?? null,
            leadMessages: messages(${q(LEAD.id)}),
            plainMessages: messages(${q(PLAIN.id)}),
            cardShown: card !== "",
            cardHasMessage: card.includes(${q(LEAD_MESSAGE)}),
        };`
    );

// polls the state until pred holds; the last state read comes back either way, for the step's detail
async function until(h, ctx, pred, ms = WAIT_MS) {
    let state = null;
    for (const end = Date.now() + ms; ; ) {
        state = await readState(h, ctx).catch(() => null);
        if (state != null && pred(state)) return { ok: true, state };
        if (Date.now() >= end) return { ok: false, state };
        await sleep(300);
    }
}

export default function (kit) {
    const { arrangeFixtureRun, teardownFixtureRun, waitForDispatch, seedDag, ATTN_TASKS, attnParkAtGate, ATTN_TICK_SETTLE_MS } =
        kit;
    const GATE_TASK = ATTN_TASKS[0].id;

    const scenario = {
        name: NAME,
        surface: "cockpit",
        async arrange(h) {
            const ctx = {
                cwd: mkdtempSync(join(tmpdir(), "verify-cockpit-lead-stream-")),
                // the transcripts, apart from the run's own dir (teardownFixtureRun removes that one)
                dir: mkdtempSync(join(tmpdir(), "verify-cockpit-lead-stream-tx-")),
            };
            // a throw past this point still returns ctx, so teardown undoes whatever was already made
            try {
                ctx.prevView = await h.ev(`localStorage.getItem(${q(VIEW_KEY)})`);
                await arrangeFixtureRun(h, ctx, NAME, LEAD.name, {});
                await h.rpc("dagsubmit", {
                    channelid: ctx.channelId,
                    runid: ctx.runId,
                    title: `verify ${NAME}`,
                    parallelism: 1,
                    tasks: ATTN_TASKS,
                });
                // the dispatching tick holds the dag for as long as the spawn takes and would land over a seed made under it
                await waitForDispatch(h, ctx, GATE_TASK);
                if (!ctx.dispatched) throw new Error(`${GATE_TASK} did not dispatch in ${ctx.dispatchMs}ms`);
                ctx.dagId = (await h.rpc("dagstatus", { channelid: ctx.channelId, runid: ctx.runId })).group?.oid;
                if (!ctx.dagId) throw new Error("the run has no dag");
                await seedDag(h, ctx, attnParkAtGate, gateFingerprint);
                // a tick the worker's first events started can outlast the seed's own read-back, so it is seeded again
                await sleep(ATTN_TICK_SETTLE_MS);
                await seedDag(h, ctx, attnParkAtGate, gateFingerprint);

                const o = { cwd: ctx.dir };
                ctx.leadPath = writeTranscript(ctx.dir, "lead", [
                    userText("Plan the work and wait at the gate.", o),
                    assistantText(LEAD_MESSAGE, o),
                ]);
                ctx.plainPath = writeTranscript(ctx.dir, "plain", [
                    userText("Tidy the notes.", o),
                    assistantText(PLAIN_MESSAGE, o),
                ]);
                const idleSince = Date.now() - IDLE_FOR_MS;
                // the one roster writer: the page's mock roster, the run's lead, the control and the focus holder (no origin agent
                // here)
                await setRoster(h, [
                    {
                        id: LEAD.id,
                        name: LEAD.name,
                        project: "waveterm",
                        task: "verify cockpit lead stream",
                        state: "idle",
                        agent: "claude",
                        model: "opus",
                        idleSince,
                        runId: ctx.runId,
                        blockId: LEAD.blockId,
                        transcriptPath: ctx.leadPath,
                    },
                    {
                        id: PLAIN.id,
                        name: PLAIN.name,
                        project: "fx-lead-stream",
                        task: "tidy the notes",
                        state: "idle",
                        agent: "claude",
                        model: "sonnet",
                        idleSince,
                        transcriptPath: ctx.plainPath,
                    },
                    {
                        id: FOCUS.id,
                        name: FOCUS.name,
                        project: "fx-lead-stream",
                        task: "hold the focus",
                        state: "idle",
                        agent: "claude",
                        model: "sonnet",
                        idleSince,
                    },
                ]);
                // the focus rule streams the focused agent too, which would stand in for the rule under test, and the focus
                // cannot be left empty: the always-mounted Agent surface refocuses a default agent (the lead here) when it is
                // cleared. So a transcript-less agent holds it, and neither the lead nor the plain agent is streamed by the
                // focus rule. It follows setRoster so the agent is in the roster when it is focused.
                await agentPage(
                    h,
                    `const O = await mod("app/view/agents/officestore.ts");
                    globalStore.set(agentsModel().focusIdAtom, ${q(FOCUS.id)});
                    globalStore.set(O.cockpitViewAtom, "cards");
                    return true;`
                );
                await h.goto("cockpit");
            } catch (e) {
                ctx.arrangeError = String(e?.message ?? e);
            }
            return ctx;
        },

        async assert(h, ctx) {
            const steps = [];
            const rec = (step, ok, detail) => steps.push({ step, ok: !!ok, detail: JSON.stringify(detail) });
            if (ctx.arrangeError != null) {
                rec(`${NAME}: arrange`, false, ctx.arrangeError);
                return steps;
            }
            // a thrown call (the page went away, a CDP timeout) must not discard the steps recorded so far
            try {
                // 1. the run's card is kept, and the idle lead past the grace is one of the kept leads
                const kept = await until(
                    h,
                    ctx,
                    (s) => s.role === "lead" && s.kept && s.keptLeads.includes(LEAD.id) && s.leadState === "idle"
                );
                const k = kept.state ?? {};
                rec(
                    "1. the run's card is kept because its dag is unfinished, and its lead, idle past the grace and not focused (a transcript-less agent holds the focus), is one of the kept leads",
                    kept.ok &&
                        k.dag === "awaiting-review" &&
                        k.land == null &&
                        k.recentlyIdle === false &&
                        k.focus === FOCUS.id &&
                        k.focus !== LEAD.id &&
                        k.focus !== PLAIN.id,
                    k
                );

                // 2. the card's Lead line shows the message from the live stream, not from previousInfo
                const streamed = await until(h, ctx, (s) => s.leadMessages.includes(LEAD_MESSAGE) && s.cardHasMessage);
                await sleep(400);
                await h.shot("cdp-shots/cockpit-lead-stream-1-lead-card.png");
                const s2 = streamed.state ?? {};
                rec(
                    "2. the idle lead's transcript is streamed past the grace: its live entries hold the file's message, it has no previousInfo to show it from, and the card shows it",
                    streamed.ok && s2.previousInfo === 0 && s2.recentlyIdle === false && s2.cardShown === true,
                    s2
                );

                // 3. the control: a plain idle agent past the grace has no stream
                await sleep(SETTLE_MS);
                const after = (await readState(h, ctx)) ?? {};
                rec(
                    "3. a plain idle agent past the grace, in the same roster with a transcript of its own, streams nothing",
                    streamed.ok && (after.plainMessages ?? []).length === 0 && after.leadMessages?.includes(LEAD_MESSAGE),
                    { plainMessages: after.plainMessages, leadMessages: after.leadMessages, focus: after.focus }
                );
            } catch (e) {
                rec("the scenario ran to its end", false, String(e?.message ?? e));
            }
            return steps;
        },

        async teardown(h, ctx) {
            try {
                await teardownFixtureRun(h, ctx, NAME, {
                    what: "restore the roster and the Cockpit view",
                    fn: async () => {
                        await restoreRoster(h);
                        await h.ev(
                            ctx.prevView == null
                                ? `localStorage.removeItem(${q(VIEW_KEY)})`
                                : `localStorage.setItem(${q(VIEW_KEY)}, ${q(ctx.prevView)})`
                        );
                    },
                });
            } finally {
                // the page reloaded in the teardown above, which ends the lead's stream; a watcher can hold the dir a moment
                try {
                    rmSync(ctx.dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 });
                } catch (e) {
                    console.error(`${NAME} teardown: remove the transcripts failed: ${e?.message ?? e}`);
                }
            }
        },
    };

    return [scenario];
}
