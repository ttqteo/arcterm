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
// The run's card says whose turn (spec "4."), read off the same page. The held chip has to be read while the origin still works
// (the owner is sticky: once the gate is the person's it never goes back to held), so it is a step of its own between 1 and 2:
//   1b. the lead's card carries the muted chip "<word> · <origin> has it", whose title says it comes to you when the origin ends
//       its turn, and the card has no warning border (needsYou unchanged);
//   3.  once the origin is idle the chip reads "<word> · your turn" in the warning tone and the card has the warning border;
//   4.  a second fixture run, finished with its land held (fstWriteRun: status done, land held), with its lead idle well past the
//       grace and no dag, has no card until its land is held, and then has one: runCardKept keeps it on the grid.
//   5. a live worker row of the first run's card: t-2 is seeded running, its child run a deferred quick run (as lead-card-merge-gate
//      stands one in), and the worker is a roster row whose runId is that run, so the lineage places it on the row. Nothing polls a
//      fixture agent's git, so its entry in diffStatsByIdAtom is set through the store. The row then ends in "+a −d" (spec "6."),
//      and pressing it focuses that worker and opens the Diff scoped to it (agentDiffScope), as the lead's chip does.
// Steps added after these run on the same page: the origin idle, the gate seeded (t-2 now running), the lead's card showing. Do not
// reload the page (the roster file would replace the roster setRoster gave) and do not call setRoster again without the lead row.
// Step 5's setRoster gives the full roster: the lead, the origin, the held run's lead and the worker. It leaves the page on the
// Cockpit, with the worker's diff stat removed from the store.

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

// the finished run whose land is held (step 4): its lead has been idle for half an hour, far past the 5-minute grace, so
// nothing but runCardKept keeps its card on the grid
const HELD_LEAD_ID = "fx-picks-held-lead";
const HELD_LEAD_NAME = "run-picks held lead";
const HELD_REASON = "the landing checkout has a staged file";
const heldLeadRow = (runId) => ({
    id: HELD_LEAD_ID,
    name: HELD_LEAD_NAME,
    project: "waveterm",
    task: "land a finished run",
    state: "idle",
    agent: "claude",
    model: "opus",
    idleSince: Date.now() - 30 * 60_000,
    runId,
    blockId: "fx-blk-picks-held-lead",
});

// the first run's task t-2 in flight (step 5): its worker's own roster row, whose runId is the child run the dag names, and the
// diff stat the page would have read from its git
const WORKER_ID = "fx-picks-worker";
const WORKER_NAME = "run-picks worker";
const WORKER_TASK = "t-2";
const WORKER_STAT = { files: 2, adds: 14, dels: 3 };
const workerRow = (runId) => ({
    id: WORKER_ID,
    name: WORKER_NAME,
    project: "waveterm",
    task: "edit the store",
    state: "working",
    agent: "claude",
    model: "sonnet",
    activeMs: 90_000,
    runId,
    blockId: "fx-blk-picks-worker",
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
    // the run card on the Cockpit grid by its lead's id, and its turn chip. Waits (ms) for the chip's text to match `want`
    // (a RegExp source, no backslashes: it goes through a template) before it reads once; 0 reads at once.
    const readCard = (h, cardId, want, wait) =>
        AC.agentPage(
            h,
            `const card = () => document.querySelector("[data-cockpit-surface]")?.querySelector(${q(`[data-agent-id="${cardId}"]`)}) ?? null;
            const chip = () => card()?.querySelector("[data-run-turn]") ?? null;
            const src = ${q(want ?? "")};
            const want = new RegExp(src);
            await until(() => (src ? want.test(flat(chip())) : card() != null), ${wait});
            const c = card();
            const el = chip();
            return {
                card: c != null,
                chip: el ? { text: flat(el), who: el.dataset.runTurn, title: el.getAttribute("title") } : null,
                warningBorder: c ? c.className.includes("border-warning/40") : null,
            };`
        );
    // the worker's row on the first run's card (the row carries its worker's id) and the diff chip at its end. Waits (ms) for the
    // chip, then reads once; chips counts every row chip on the card, so a chip on a done or waiting row would show.
    const readWorkerRow = (h, wait) =>
        AC.agentPage(
            h,
            `const card = () => document.querySelector("[data-cockpit-surface]")?.querySelector(${q(`[data-agent-id="${LEAD_ID}"]`)}) ?? null;
            const row = () => card()?.querySelector(${q(`[data-row-key][data-agent-id="${WORKER_ID}"]`)}) ?? null;
            await until(() => row()?.querySelector("[data-row-diff]") != null, ${wait});
            const c = card();
            const r = row();
            const chip = r?.querySelector("[data-row-diff]") ?? null;
            return {
                card: c != null,
                rowKey: r?.getAttribute("data-row-key") ?? null,
                chip: chip ? { text: flat(chip), title: chip.getAttribute("title") } : null,
                chips: c ? c.querySelectorAll("[data-row-diff]").length : 0,
            };`
        );
    // presses that chip, then reads where it went: the focus, the surface, and the Diff's scope against the one agentDiffScope
    // builds for the worker (the lead's chip opens the same one, through the same openDiff)
    const pressWorkerChip = (h) =>
        AC.agentPage(
            h,
            `const model = agentsModel();
            const N = await mod("app/view/agents/agentdiffnav.ts");
            const S = await mod("app/view/agents/diffscope.ts");
            const card = document.querySelector("[data-cockpit-surface]")?.querySelector(${q(`[data-agent-id="${LEAD_ID}"]`)});
            const chip = card?.querySelector(${q(`[data-row-key][data-agent-id="${WORKER_ID}"] [data-row-diff]`)});
            if (!chip) return { pressed: false };
            const focusBefore = globalStore.get(model.focusIdAtom) ?? null;
            chip.click();
            const onDiff = await until(
                () => globalStore.get(model.surfaceAtom) === "files" && globalStore.get(model.diffScopeAtom)?.repo?.origin?.id === ${q(WORKER_ID)},
                5000
            );
            const scope = globalStore.get(model.diffScopeAtom);
            const want = N.agentDiffScope(${q(WORKER_ID)}, ${q(WORKER_NAME)}, "claude");
            return {
                pressed: true,
                focusBefore,
                focus: globalStore.get(model.focusIdAtom) ?? null,
                surface: globalStore.get(model.surfaceAtom),
                onDiff,
                origin: scope?.repo?.origin ?? null,
                label: scope?.repo?.label ?? null,
                sameScope: scope != null && S.scopeKey(scope) === S.scopeKey(want),
            };`
        );
    // nothing polls a fixture agent's git, so the worker's stat is put in diffStatsByIdAtom by hand, and taken out again
    const setWorkerStat = (h, on) =>
        AC.agentPage(
            h,
            `const D = await mod("app/view/agents/cardgitstore.ts");
            const { [${q(WORKER_ID)}]: _, ...rest } = globalStore.get(D.diffStatsByIdAtom);
            globalStore.set(D.diffStatsByIdAtom, ${on} ? { ...rest, [${q(WORKER_ID)}]: ${JSON.stringify(WORKER_STAT)} } : rest);
            return true;`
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

                // 1b. still held: the run's card says who has it, in the muted tone, and does not light up
                const heldChip = await readCard(h, LEAD_ID, " has it", 15_000);
                await h.shot("cdp-shots/cockpit-run-picks-chip-held.png");
                rec(
                    "1b. while the origin works the lead's card chip reads '… has it' (muted, comes to you when it ends its turn) and the card has no warning border",
                    heldChip.card === true &&
                        heldChip.chip?.who === "origin" &&
                        new RegExp(`^Review task · ${ORIGIN_NAME} has it( \\+\\d+)?$`).test(heldChip.chip?.text ?? "") &&
                        heldChip.chip?.title === `Comes to you when ${ORIGIN_NAME} ends its turn` &&
                        heldChip.warningBorder === false,
                    JSON.stringify(heldChip)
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

                // 3. the same card now says it is the person's turn, and lights up
                const yourChip = await readCard(h, LEAD_ID, " · your turn", 15_000);
                await h.shot("cdp-shots/cockpit-run-picks-chip-yours.png");
                rec(
                    "3. once the origin is idle the lead's card chip reads '… · your turn' (warning) and the card has the warning border",
                    yourChip.card === true &&
                        yourChip.chip?.who === "you" &&
                        /^Review task · your turn( \+\d+)?$/.test(yourChip.chip?.text ?? "") &&
                        yourChip.warningBorder === true,
                    JSON.stringify(yourChip)
                );

                // 4. a second run, finished, with its land held and its lead idle far past the grace: no card until the land
                // is held (nothing else keeps it), and a card on the grid once it is
                let heldRunId = null;
                let absentBefore = null;
                let presentAfter = null;
                let heldError = null;
                try {
                    const wslist = await h.rpc("workspacelist", null);
                    const created = await h.rpc(
                        "createrun",
                        {
                            channelid: ctx.channelId,
                            workspaceid: wslist[0].workspacedata.oid,
                            goal: `verify ${NAME}: a finished run whose land is held`,
                            runtime: "claude",
                            mode: "orchestrator",
                            deferstart: true,
                        },
                        { timeout: 30000 }
                    );
                    heldRunId = created.run.id;
                    // the full roster in one call: the first run's lead and its origin, and the held run's lead
                    await AC.setRoster(h, [leadRow(ctx.runId), originRow("idle"), heldLeadRow(heldRunId)]);
                    // long enough for the page to load the run and place its lead
                    await sleep(2000);
                    absentBefore = !(await readCard(h, HELD_LEAD_ID, "", 0)).card;
                    await kit.fstWriteRun(h, heldRunId, (r) => ({
                        ...r,
                        status: "done",
                        completedts: Date.now(),
                        land: { state: "held", reason: HELD_REASON, fixture: true },
                    }));
                    presentAfter = (await readCard(h, HELD_LEAD_ID, "", 15_000)).card;
                } catch (e) {
                    heldError = String(e?.message ?? e);
                }
                await h.shot("cdp-shots/cockpit-run-picks-held-land.png");
                rec(
                    "4. a finished run whose land is held has no card until the land is held, then keeps its card on the grid",
                    heldError == null && absentBefore === true && presentAfter === true,
                    heldError ?? JSON.stringify({ heldRunId, absentBefore, presentAfter })
                );

                // 5. a live worker row shows its worker's diff stat, and a press opens that worker's diff. t-2 is put in flight
                // over the parked dag, its child run a deferred quick run that never starts a session (so the engine keeps the
                // task running, as in lead-card-merge-gate), and the worker is a roster row with that run's id: the lineage places
                // it on t-2's row from the dag's task alone. The roster keeps the lead, the origin and the held run's lead.
                let standIn = null;
                let workerRead = null;
                let pressed = null;
                let workerError = null;
                try {
                    const wslist = await h.rpc("workspacelist", null);
                    const created = await h.rpc(
                        "createrun",
                        {
                            channelid: ctx.channelId,
                            workspaceid: wslist[0].workspacedata.oid,
                            goal: `verify ${NAME}: the child run of ${WORKER_TASK}`,
                            runtime: "claude",
                            mode: "quick",
                            deferstart: true,
                        },
                        { timeout: 30000 }
                    );
                    standIn = created.run.id;
                    await kit.seedDag(
                        h,
                        ctx,
                        (dag) => ({
                            ...dag,
                            tasks: (dag.tasks ?? []).map((t) => (t.id === WORKER_TASK ? { ...t, state: "running", runid: standIn } : t)),
                        }),
                        (dag) =>
                            JSON.stringify((dag?.tasks ?? []).filter((t) => t.id === WORKER_TASK).map((t) => [t.state, t.runid ?? ""]))
                    );
                    await AC.setRoster(h, [
                        leadRow(ctx.runId),
                        originRow("idle"),
                        ...(heldRunId != null ? [heldLeadRow(heldRunId)] : []),
                        workerRow(standIn),
                    ]);
                    await setWorkerStat(h, true);
                    workerRead = await readWorkerRow(h, 20_000);
                    // the card's own motion (a row arriving resizes the grid on its spring) settles before the shot
                    await sleep(800);
                    await h.shot("cdp-shots/cockpit-run-picks-worker-diff.png");
                    pressed = await pressWorkerChip(h);
                    await sleep(1000);
                    await h.shot("cdp-shots/cockpit-run-picks-worker-diff-opened.png");
                } catch (e) {
                    workerError = String(e?.message ?? e);
                } finally {
                    // the page goes back to the Cockpit with the worker's stat out of the store; both are best-effort
                    await setWorkerStat(h, false).catch(() => {});
                    await h.goto("cockpit").catch(() => {});
                }
                rec(
                    "5. a live worker row with a diff stat ends in '+a −d' (and no other row has one), and pressing it focuses that worker with the Diff scoped to it",
                    workerError == null &&
                        workerRead?.card === true &&
                        workerRead?.rowKey === `row:${LEAD_ID}:${WORKER_TASK}` &&
                        workerRead?.chip?.text === `+${WORKER_STAT.adds}−${WORKER_STAT.dels}` &&
                        workerRead?.chips === 1 &&
                        pressed?.pressed === true &&
                        pressed?.focus === WORKER_ID &&
                        pressed?.surface === "files" &&
                        pressed?.onDiff === true &&
                        pressed?.origin?.kind === "agent" &&
                        pressed?.origin?.id === WORKER_ID &&
                        pressed?.label === WORKER_NAME &&
                        pressed?.sameScope === true,
                    workerError ?? JSON.stringify({ standIn, workerRead, pressed })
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
