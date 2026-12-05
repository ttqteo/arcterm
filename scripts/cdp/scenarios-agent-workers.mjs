// agent-workers: the orphaned worker's item in the cockpit (docs/superpowers/specs/2026-12-05-kael-sync-agent-workers-design.md,
// "Orphans"). A worker whose parent's tab is gone finishes its turn, and its answer becomes a Jarvis attention item
// (pkg/jarvis/attention.go, kind worker-orphan): the worker's title, that its parent ended, the first line of its answer, Open
// to its tab and Acknowledge to clear it. The server derives it from two marks on the worker's terminal block (agent:orphants
// and agent:orphanline), so it survives a restart, and Acknowledge (AgentsAckOrphanCommand) clears them.
//
// No agent runs, and no parent is needed: one real fixture tab whose terminal block has no controller (as later-section makes
// its live agent), carrying the two marks, with the tab's session:label naming it. The roster goes in the page's dev mock
// roster under the real tab's id, so the worker is one the tree can open. The tab names no parent (agent:parenttab), so
// nothing in wavesrv treats it as a worker to sleep, notify or close: the item is derived from the marks alone.
//   1. the Brief's Waiting list shows the worker-orphan row: the worker's name, that its parent ended, the first line of
//      its answer, and Acknowledge as its one button
//   2. Acknowledge clears it on the server (the item is off the attention list and both marks are off the block) and the row
//      leaves the Brief, saying "Acknowledged"
//   3. the item raised again, the row's open goes to the worker's tab: the Agent surface, focused on it
//
// DOM contract: the Waiting strip is [data-jarvis-waiting-strip], a row [data-jarvis-brief-row="queue"], its buttons
// [data-jarvis-queue-act="<act kind>"]. kit is scenarios.mjs's JARVIS_KIT (waveService, briefNap, briefViewport,
// polishWaitFor, polishReload).

import * as AC from "./agent-page-fixtures.mjs";

const NAME = "agent-workers";
const WORKER_NAME = "verify-agent-workers-notes";
// the first line of the worker's answer: unique to this scenario, so the row is found by it
const LINE = "verify-agent-workers: the release notes are in docs/notes.md";
const ITEM_KIND = "worker-orphan";
const ACK_ACT = "ack-orphan:Acknowledge";
const WAIT_MS = 30_000;

const nap = (ms) => new Promise((r) => setTimeout(r, ms));

// the Waiting strip's queue rows, and the one for this scenario's worker (found by its answer's line)
const QUEUE_ROWS = `[...document.querySelectorAll('[data-jarvis-waiting-strip] [data-jarvis-brief-row="queue"]')]`;
const OUR_ROW = `${QUEUE_ROWS}.find((r) => r.innerText.includes(${JSON.stringify(LINE)}))`;

// what the row draws: its text and its buttons
const READ_ROW = `(() => {
    const row = ${OUR_ROW};
    if (!row) return null;
    return {
        text: row.innerText.replace(/\\s+/g, " ").trim(),
        acts: [...row.querySelectorAll('[data-jarvis-queue-act]')].map((b) => b.dataset.jarvisQueueAct + ':' + b.textContent.trim()),
    };
})()`;

// the Brief's toast as drawn, "" with none
const READ_TOAST = `(document.querySelector('[data-jarvis-brief-toast]')?.textContent ?? '').replace(/\\s+/g, ' ').trim()`;

export default function (kit) {
    const { waveService, briefNap, briefViewport, polishWaitFor, polishReload } = kit;
    const { makeTab, closeTabs } = AC.tabFixtures({ waveService });

    // the attention list as the server holds it now, read through the app's own store (its poll is every 10 s)
    const attention = (h) =>
        AC.agentPage(
            h,
            `const S = await mod("app/view/agents/attentionstore.ts");
            await S.loadAttention();
            return globalStore.get(S.attentionAtom).map((a) => ({ key: a.key, kind: a.kind, oref: a.oref ?? null, source: a.source, text: a.text, action: a.action }));`
        );
    const ours = (items, tabId) => (items ?? []).filter((a) => a.kind === ITEM_KIND && a.oref === `tab:${tabId}`);
    const blockMeta = async (h, blockId) => (await waveService(h, "object", "GetObject", [`block:${blockId}`]))?.meta ?? {};
    const mark = (h, blockId) =>
        h.rpc("setmeta", { oref: `block:${blockId}`, meta: { "agent:orphants": Date.now(), "agent:orphanline": LINE } });
    // the strip's rows open under it with Show all; leave them open once they are
    const openRows = async (h) => {
        await h.ev(`document.querySelector('[data-jarvis-strip-show-all="shut"]')?.click()`);
        return polishWaitFor(h, `!!(${OUR_ROW})`, WAIT_MS);
    };
    const agentState = (h) =>
        AC.agentPage(
            h,
            `const model = agentsModel();
            return { surface: globalStore.get(model.surfaceAtom), focus: globalStore.get(model.focusIdAtom) };`
        );

    const scenario = {
        name: NAME,
        surface: "jarvis",
        async arrange(h) {
            const ctx = {};
            let at = "going to the Agent surface";
            try {
                await h.goto("agent");
                at = "making the worker's tab";
                // the marks go on at creation, with the label that names the worker: the server derives the item from them
                ctx.tab = await makeTab(h, ctx, {
                    label: WORKER_NAME,
                    blockMeta: { view: "term", "agent:orphants": Date.now(), "agent:orphanline": LINE },
                    tabMeta: { "session:label": WORKER_NAME },
                });
                at = "setting the roster";
                const now = Date.now();
                await AC.setRoster(h, [
                    {
                        project: "arcterm",
                        state: "idle",
                        idleSince: now - 60_000,
                        task: "Write the release notes",
                        agent: "claude",
                        model: "opus",
                        id: ctx.tab.tabId,
                        name: WORKER_NAME,
                        blockId: ctx.tab.blockId,
                        // an orphan sleeps once its answer is raised
                        sleeping: { since: now - 60_000, freedBytes: 0 },
                    },
                ]);
            } catch (e) {
                ctx.arrangeError = `${at}: ${String(e?.message ?? e)}`;
            }
            return ctx;
        },

        async assert(h, ctx) {
            const steps = [];
            const rec = (step, ok, detail) =>
                steps.push({ step, ok: ok === true, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
            if (ctx.arrangeError != null) {
                rec("0. the worker's fixture tab with its two orphan marks", false, ctx.arrangeError);
                return steps;
            }
            const { tabId, blockId } = ctx.tab;
            try {
                await briefViewport(h, 1600, 1000);
                await h.goto("jarvis");

                // 1. the row is in the Brief's Waiting list with the worker, its parent's end, its line and Acknowledge
                await attention(h);
                const found = await openRows(h);
                await briefNap(400);
                const row = found ? await h.ev(READ_ROW) : null;
                await h.shot(`cdp-shots/${NAME}-1-row.png`);
                rec(
                    "1. the Brief's Waiting list shows the worker's orphan row: its name, that its parent ended, the first line of its answer, and Acknowledge as its one button",
                    row != null &&
                        row.text.includes(WORKER_NAME) &&
                        /parent ended/i.test(row.text) &&
                        row.text.includes(LINE) &&
                        row.acts.join("|") === ACK_ACT,
                    row ?? { found }
                );

                // 2. Acknowledge: the server drops the item and both marks, and the row leaves the Brief
                await h.ev(`${OUR_ROW}?.querySelector('[data-jarvis-queue-act="ack-orphan"]')?.click()`);
                const toasted = await polishWaitFor(h, `${READ_TOAST}.includes('Acknowledged')`, 8000);
                const toast = await h.ev(READ_TOAST).catch(() => "");
                const gone = await polishWaitFor(h, `!(${OUR_ROW})`, WAIT_MS);
                await h.shot(`cdp-shots/${NAME}-2-acknowledged.png`);
                const items = await attention(h);
                const meta = await blockMeta(h, blockId);
                rec(
                    "2. Acknowledge clears the item on the server (off the attention list, both marks off the block) and the row leaves the Brief, saying Acknowledged",
                    toasted &&
                        gone &&
                        ours(items, tabId).length === 0 &&
                        !meta["agent:orphants"] &&
                        !meta["agent:orphanline"],
                    { toasted, toast, gone, items: ours(items, tabId), orphants: meta["agent:orphants"] ?? null, orphanline: meta["agent:orphanline"] ?? null }
                );

                // 3. raised again, the row's open (its title, not its button) goes to the worker's tab
                await mark(h, blockId);
                await attention(h);
                const back = await polishWaitFor(h, `!!(${OUR_ROW})`, WAIT_MS);
                await h.ev(`${OUR_ROW}?.querySelector('span[title]')?.click()`);
                let landed = null;
                for (let waited = 0; waited < 8000; waited += 250) {
                    landed = await agentState(h);
                    if (landed.surface === "agent" && landed.focus === tabId) break;
                    await nap(250);
                }
                await briefNap(300);
                await h.shot(`cdp-shots/${NAME}-3-open.png`);
                rec(
                    "3. the raised-again row's open goes to the worker's tab: the Agent surface, focused on it",
                    back && landed?.surface === "agent" && landed.focus === tabId,
                    { back, ...landed }
                );
            } catch (e) {
                rec("the steps ran to the end", false, String(e?.message ?? e));
            }
            return steps;
        },

        async teardown(h, ctx) {
            const step = async (what, fn) => {
                try {
                    await fn();
                } catch (e) {
                    console.error(`agent-workers teardown: ${what} failed: ${e?.message ?? e}`);
                }
            };
            await step("restore the roster", () => AC.restoreRoster(h));
            await step("close the fixture tab", () => closeTabs(h, ctx));
            await step("clear the viewport", () => h.cdp("Emulation.clearDeviceMetricsOverride"));
            await step("reload onto the live roster", () => polishReload(h));
            await step("go home", () => h.goto("cockpit"));
        },
    };

    return [scenario];
}
