// cockpit-run-picks: what a run's card in the Cockpit's cards view says and keeps
// (docs/superpowers/specs/2026-12-06-kael-sync-cockpit-picks-design.md, "3." the wait's owner, "4." the card says whose
// turn and stays while its land is under way, "6." a live worker row's diff stat). kit is scenarios.mjs's RUN_PICKS_KIT:
// JARVIS_KIT (arrangeFixtureRun, teardownFixtureRun, waitForDispatch) plus seedDag, fstWriteRun and the attention-cross-channel
// gate helpers (ATTN_TASKS, attnParkAtGate, ATTN_TICK_SETTLE_MS).
//
// The wait is a real one. A fixture run is made with its origin set to a fixture agent (createrun's origintabid), and
// raised to a dag-gate the way attention-cross-channel raises it: dagsubmit, the worker's dispatch, then seedDag parks the
// stored dag at its gate. The server then lists the gate with origintabid, and the 10 s poll keeps it, where a value written
// into attentionAtom by hand would be overwritten. The roster has one writer here: the fixture run's roster file is read
// at boot and this scenario does not reload, so setRoster gives the page the full roster (the run's lead and its origin).
// The order of arrange matters: the run is created (its id is known), and the page goes to the Cockpit, gets the roster
// (lead + origin working) and reads as focused BEFORE dagsubmit and the gate. The page's AttentionPoller reloads every 10 s,
// and a poll that listed the gate while the origin was not in the roster would mark the wait the person's for good (waitOwner:
// origin not in the roster, after the seed), which step 1 would then read as owner "you". With the origin working already, a
// poll that first lists the gate holds it.
//   0. the server lists the run's dag-gate with its origin (the wire field, before any page reading);
//   1. while the origin works, the gate is in attentionAtom, held by the origin (not in the outward list), and no pet event
//      needs:<key> is raised. The window reads as focused, where routeNotify gives an attention event to the pet's bubble
//      and never to a toast;
//   2. once the origin is idle at its prompt with nothing running, the gate is the person's and the pet event needs:<key>
//      arrives, within the structural clock's tick plus the coalesce window.
// Tasks that build the card's chip and the worker row's diff stat add their steps after these, on the same page: the
// origin idle and the gate the person's, the lead's card showing. Do not reload the page (the roster file would replace the
// roster setRoster gave) and do not call setRoster again without the lead row.

import * as AC from "./agent-page-fixtures.mjs";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const NAME = "cockpit-run-picks";
const LEAD_ID = "fx-picks-lead";
const LEAD_NAME = "run-picks lead";
const ORIGIN_ID = "fx-picks-origin";
const ORIGIN_NAME = "run-picks origin";
const GATE_KIND = "dag-gate";

// the origin's own roster row, and the lead's: ids no real tab has, so nothing here runs a terminal
const originRow = (state) => ({
    id: ORIGIN_ID,
    name: ORIGIN_NAME,
    project: "waveterm",
    task: "start a run",
    state,
    agent: "claude",
    model: "opus",
    blockId: "fx-blk-picks-origin",
    ...(state === "working" ? { activeMs: 120_000 } : { idleSince: Date.now() - 60_000 }),
});
const leadRow = (runId) => ({
    id: LEAD_ID,
    name: LEAD_NAME,
    project: "waveterm",
    task: "verify run picks",
    state: "working",
    agent: "claude",
    model: "opus",
    activeMs: 240_000,
    runId,
    blockId: "fx-blk-picks-lead",
});

const q = (s) => JSON.stringify(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// what a seed must hold of the parked dag (attention-cross-channel's own fingerprint; it is not in the kit)
const gateFingerprint = (dag) =>
    JSON.stringify([dag?.status, (dag?.tasks ?? []).map((t) => [t.id, t.state, t.runid ?? "", t.released === true])]);

// the structural clock ticks every 15 s and a notice is held COALESCE_MS (2 s) before it is delivered
const NOTICE_WAIT_MS = 15_000 + 2_000 + 3_000;

// focus emulation makes document.hasFocus() true while the dev window is behind another one; the focus event is what sets
// atoms.documentHasFocus (global-atoms.ts), which routeNotify reads
async function focusPage(h, focused) {
    await h.cdp("Emulation.setFocusEmulationEnabled", { enabled: focused });
    await h.ev(`window.dispatchEvent(new Event(${q(focused ? "focus" : "blur")}))`);
}

export default function (kit) {
    // the app's own stores, read in the page: the item in the attention list, who owns it, the outward list and the pet's
    // events for it. wait (ms) polls the server's list until the item shows, then reads once.
    const readPage = (h, key, wait) =>
        AC.agentPage(
            h,
            `const A = await mod("app/view/agents/attentionstore.ts");
            const L = await mod("app/view/agents/liveagents.ts");
            const R = await mod("app/view/agents/runwaits.ts");
            const P = await mod("app/view/jarvis/petstore.ts");
            const G = await mod("app/store/global.ts");
            const seeded = await until(() => globalStore.get(L.rosterSeededAtom), ${wait});
            const end = Date.now() + ${wait};
            while (Date.now() < end) {
                await A.loadAttention();
                if (globalStore.get(A.attentionAtom).some((i) => i.key === ${q(key)})) break;
                await nap(400);
            }
            const waits = R.runWaitAtomsFor(agentsModel());
            return {
                seeded,
                focused: globalStore.get(G.atoms.documentHasFocus),
                inAttention: globalStore.get(A.attentionAtom).some((i) => i.key === ${q(key)}),
                owner: globalStore.get(waits.owners).get(${q(key)}) ?? null,
                outward: globalStore.get(waits.outward).some((i) => i.key === ${q(key)}),
                pet: globalStore.get(P.petEventsAtom).some((e) => e.id === ${q("needs:" + key)}),
            };`
        );
    // polls for the pet's event, returns how long it took (ms) or null
    const waitForPet = (h, key, wait) =>
        AC.agentPage(
            h,
            `const P = await mod("app/view/jarvis/petstore.ts");
            const start = Date.now();
            const got = await until(() => globalStore.get(P.petEventsAtom).some((e) => e.id === ${q("needs:" + key)}), ${wait});
            return got ? Date.now() - start : null;`
        );

    return [
        {
            name: NAME,
            surface: "cockpit",
            async arrange(h) {
                const cwd = mkdtempSync(join(tmpdir(), "verify-cockpit-run-picks-"));
                const ctx = { cwd };
                // a throw past this point still returns ctx, so teardown removes whatever was already made
                try {
                    // the run is started from the fixture origin, as `wsh runs start` from its session would
                    await kit.arrangeFixtureRun(h, ctx, NAME, LEAD_NAME, undefined, { origintabid: ORIGIN_ID });
                    // the page gets its roster, and its focus, before the gate exists. The page's own AttentionPoller reads the
                    // server's list every 10 s and waitOwner marks a run wait whose origin is not in the roster as the person's
                    // for good (rosterSeededAtom is true on a booted page), so a poll that saw the gate before this roster would
                    // leave step 1 reading owner "you". With the origin already working in the roster, any poll that first sees
                    // the gate holds it.
                    await h.goto("cockpit");
                    await AC.setRoster(h, [leadRow(ctx.runId), originRow("working")]);
                    // marked first: a focusPage that throws after enabling the emulation is still turned off in teardown
                    ctx.focused = true;
                    await focusPage(h, true);
                    await h.rpc("dagsubmit", {
                        channelid: ctx.channelId,
                        runid: ctx.runId,
                        title: `verify ${NAME}`,
                        parallelism: 1,
                        tasks: kit.ATTN_TASKS,
                    });
                    const gateTask = kit.ATTN_TASKS.find((t) => t.gate)?.id;
                    // the dispatching tick holds the dag for as long as the spawn takes and would land over a seed made under it
                    await kit.waitForDispatch(h, ctx, gateTask);
                    if (!ctx.dispatched) throw new Error(`${gateTask} did not dispatch in ${ctx.dispatchMs}ms`);
                    ctx.dagId = (await h.rpc("dagstatus", { channelid: ctx.channelId, runid: ctx.runId })).group?.oid;
                    if (!ctx.dagId) throw new Error("the run has no dag");
                    await kit.seedDag(h, ctx, kit.attnParkAtGate, gateFingerprint);
                    // a tick the worker's first events started can outlast the seed's own read-back, so it is seeded again
                    await sleep(kit.ATTN_TICK_SETTLE_MS);
                    await kit.seedDag(h, ctx, kit.attnParkAtGate, gateFingerprint);
                    await sleep(kit.ATTN_TICK_SETTLE_MS);
                    // the server's list, before the page reads it: the gate with its origin
                    for (const end = Date.now() + 15_000; ; ) {
                        const list = await h.rpc("getattention", null);
                        ctx.item = (list.items ?? []).find((x) => x.runid === ctx.runId && x.kind === GATE_KIND) ?? null;
                        if (ctx.item != null || Date.now() >= end) break;
                        await sleep(500);
                    }
                    // what the dag held when the list was read, for a step 0 that fails
                    ctx.dagNow = gateFingerprint((await h.rpc("dagstatus", { channelid: ctx.channelId, runid: ctx.runId })).group);
                    // a short settle before step 1 reads the page, which then polls the server's list itself
                    await sleep(800);
                } catch (e) {
                    ctx.arrangeError = String(e?.message ?? e);
                }
                return ctx;
            },
            async assert(h, ctx) {
                const steps = [];
                const rec = (step, ok, detail) => steps.push({ step, ok, detail });
                const item = ctx.item;
                rec(
                    "0. the server lists the run's dag-gate with its origin",
                    ctx.arrangeError == null && item?.kind === GATE_KIND && item?.origintabid === ORIGIN_ID,
                    ctx.arrangeError ??
                        JSON.stringify(
                            item ? { kind: item.kind, key: item.key, origintabid: item.origintabid } : { item: null, dag: ctx.dagNow }
                        )
                );
                if (ctx.arrangeError != null || item == null) {
                    return steps;
                }

                // 1. the origin works: the gate is listed, the origin has it, and nothing goes out
                const held = await readPage(h, item.key, 20_000);
                await sleep(1500);
                const heldAfter = await readPage(h, item.key, 1_000);
                await h.shot("cdp-shots/cockpit-run-picks-held.png");
                rec(
                    "1. while the origin works the gate is in attentionAtom, held by the origin, and no pet event is raised",
                    held.seeded === true &&
                        held.focused === true &&
                        held.inAttention === true &&
                        heldAfter.owner?.kind === "origin" &&
                        heldAfter.owner?.tabId === ORIGIN_ID &&
                        heldAfter.outward === false &&
                        heldAfter.pet === false,
                    JSON.stringify({ held, heldAfter })
                );

                // 2. the origin is idle at its prompt: the gate is the person's and the pet says so
                await AC.setRoster(h, [leadRow(ctx.runId), originRow("idle")]);
                const noticeMs = await waitForPet(h, item.key, NOTICE_WAIT_MS);
                const yours = await readPage(h, item.key, 1_000);
                await h.shot("cdp-shots/cockpit-run-picks-yours.png");
                rec(
                    "2. once the origin is idle at its prompt the gate is yours and the pet event needs:<key> arrives",
                    noticeMs != null && yours.owner?.kind === "you" && yours.outward === true && yours.pet === true,
                    JSON.stringify({ noticeMs, within: NOTICE_WAIT_MS, yours })
                );
                return steps;
            },
            async teardown(h, ctx) {
                await kit.teardownFixtureRun(h, ctx, NAME, {
                    what: "restore the page's focus and roster",
                    fn: async () => {
                        if (ctx.focused) await focusPage(h, false);
                        await AC.restoreRoster(h);
                    },
                });
            },
        },
    ];
}
