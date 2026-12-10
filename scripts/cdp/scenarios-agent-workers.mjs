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
//   1. the Brief's Waiting strip shows the worker-orphan item: the worker's name (once: the item's source, drawn beside the
//      text in a row, is the worker's short tab "Worker <8 characters>"), that its parent ended, the first line of its
//      answer, and Acknowledge as its one button
//   2. Acknowledge clears it on the server (the item is off the attention list, both marks are off the block, and
//      agent:orphanack is stamped for the orphan's hour close) and the item leaves the Brief, saying "Acknowledged"
//   3. the item raised again, its open goes to the worker's tab: the Agent surface, focused on it
//
// DOM contract: the Waiting strip is [data-jarvis-waiting-strip] (waitingstrip.tsx), and it draws the item in one of two
// forms, which the scenario reads alike (FIND_OURS):
//   - the head: with one item waiting the strip is its head line alone, [data-jarvis-waiting-head], holding the kind chip,
//     the item's title as the button [data-jarvis-waiting-title] (the open) and the item's acts. It has no Show all and no
//     rows, so the title alone must name the worker (the item's Text, pkg/jarvis/attention.go);
//   - a row: with more waiting, the item the head does not hold sits in a row [data-jarvis-brief-row="queue"] once Show all
//     [data-jarvis-strip-show-all] is open; the row's open is its title span (span[title]).
// In both, the acts are [data-jarvis-queue-act="<act kind>"]. kit is scenarios.mjs's JARVIS_KIT (waveService, briefNap,
// briefViewport, polishWaitFor, polishReload).

import * as AC from "./agent-page-fixtures.mjs";

const NAME = "agent-workers";
const WORKER_NAME = "verify-agent-workers-notes";
// the first line of the worker's answer: unique to this scenario, so the item is found by it
const LINE = "verify-agent-workers: the release notes are in docs/notes.md";
const ITEM_KIND = "worker-orphan";
const ACK_ACT = "ack-orphan:Acknowledge";
const WAIT_MS = 30_000;

const nap = (ms) => new Promise((r) => setTimeout(r, ms));

// This scenario's worker in the Waiting strip, found by its answer's line, in whichever form the strip draws it: the head
// when the head's title holds the line (with one item waiting it is all the strip draws), else a queue row (with Show all
// open). It evaluates to { form, el, open } with `el` holding the item's text and acts and `open` the element whose click
// opens the item's tab, or null with neither. With the rows open the head's item is also the first row: the head wins.
const FIND_OURS = `(() => {
    const line = ${JSON.stringify(LINE)};
    const head = document.querySelector('[data-jarvis-waiting-strip] [data-jarvis-waiting-head]');
    const title = head?.querySelector('[data-jarvis-waiting-title]');
    if (head && title && (title.textContent ?? '').includes(line)) return { form: 'head', el: head, open: title };
    const row = [...document.querySelectorAll('[data-jarvis-waiting-strip] [data-jarvis-brief-row="queue"]')].find((r) =>
        r.innerText.includes(line)
    );
    return row ? { form: 'row', el: row, open: row.querySelector('span[title]') } : null;
})()`;

// what the item draws, from whichever form matched: the form, its text and its buttons
const READ_OURS = `(() => {
    const ours = ${FIND_OURS};
    if (!ours) return null;
    return {
        form: ours.form,
        text: ours.el.innerText.replace(/\\s+/g, " ").trim(),
        acts: [...ours.el.querySelectorAll('[data-jarvis-queue-act]')].map((b) => b.dataset.jarvisQueueAct + ':' + b.textContent.trim()),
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
    // Wait for the worker's item in the strip. With one item waiting the head holds it and there is no Show all, so look
    // first; with more waiting it may sit in a row, so open the rows with Show all and look again. Rows opened stay open.
    const findOurs = async (h) => {
        if (await polishWaitFor(h, `!!(${FIND_OURS})`, 4000)) return true;
        await h.ev(`document.querySelector('[data-jarvis-strip-show-all="shut"]')?.click()`);
        return polishWaitFor(h, `!!(${FIND_OURS})`, WAIT_MS);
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

                // 1. the item is in the Brief's Waiting strip with the worker, its parent's end, its line and Acknowledge.
                // The name is drawn once: the text holds it, and the source beside it (a row's sub line) is the worker's
                // short tab, not the name again (pkg/jarvis/attention.go workerOrphanItems)
                const listed = ours(await attention(h), tabId)[0] ?? null;
                const found = await findOurs(h);
                await briefNap(400);
                const row = found ? await h.ev(READ_OURS) : null;
                await h.shot(`cdp-shots/${NAME}-1-row.png`);
                const nameCount = row != null ? row.text.split(WORKER_NAME).length - 1 : 0;
                rec(
                    "1. the Brief's Waiting strip shows the worker's orphan item: its name once, that its parent ended, the first line of its answer, and Acknowledge as its one button; its source is the worker's short tab",
                    row != null &&
                        nameCount === 1 &&
                        /parent ended/i.test(row.text) &&
                        row.text.includes(LINE) &&
                        row.acts.join("|") === ACK_ACT &&
                        listed?.source === `Worker ${tabId.slice(0, 8)}`,
                    row != null ? { ...row, nameCount, source: listed?.source ?? null } : { found, source: listed?.source ?? null }
                );

                // 2. Acknowledge: the server drops the item and both marks, and the item leaves the Brief
                await h.ev(`(${FIND_OURS})?.el.querySelector('[data-jarvis-queue-act="ack-orphan"]')?.click()`);
                const toasted = await polishWaitFor(h, `${READ_TOAST}.includes('Acknowledged')`, 8000);
                const toast = await h.ev(READ_TOAST).catch(() => "");
                const gone = await polishWaitFor(h, `!(${FIND_OURS})`, WAIT_MS);
                await h.shot(`cdp-shots/${NAME}-2-acknowledged.png`);
                const items = await attention(h);
                const meta = await blockMeta(h, blockId);
                // the Acknowledge is stamped (agent:orphanack): the orphan's hour close counts from it
                rec(
                    "2. Acknowledge clears the item on the server (off the attention list, both marks off the block, the Acknowledge stamped) and the item leaves the Brief, saying Acknowledged",
                    toasted &&
                        gone &&
                        ours(items, tabId).length === 0 &&
                        !meta["agent:orphants"] &&
                        !meta["agent:orphanline"] &&
                        meta["agent:orphanack"] > 0,
                    {
                        toasted,
                        toast,
                        gone,
                        items: ours(items, tabId),
                        orphants: meta["agent:orphants"] ?? null,
                        orphanline: meta["agent:orphanline"] ?? null,
                        orphanack: meta["agent:orphanack"] ?? null,
                    }
                );

                // 3. raised again, the item's open (its title, not its button) goes to the worker's tab
                await mark(h, blockId);
                await attention(h);
                const back = await findOurs(h);
                await h.ev(`(${FIND_OURS})?.open?.click()`);
                let landed = null;
                for (let waited = 0; waited < 8000; waited += 250) {
                    landed = await agentState(h);
                    if (landed.surface === "agent" && landed.focus === tabId) break;
                    await nap(250);
                }
                await briefNap(300);
                await h.shot(`cdp-shots/${NAME}-3-open.png`);
                rec(
                    "3. the raised-again item's open goes to the worker's tab: the Agent surface, focused on it",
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
