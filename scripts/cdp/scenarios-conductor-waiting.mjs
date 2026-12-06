// conductor-waiting: the items a conductor's brakes put in Needs you (the check-in, the paused conductor, the finished
// report) and the answers they take (docs/superpowers/specs/2026-12-05-kael-sync-conductor-brakes-design.md, "Cards:
// attention items"). kit is scenarios.mjs's JARVIS_KIT.
//
// Four initiatives of its own, made through effortcreate and deleted in teardown, each given a conductor record through
// effortconductorseed (the dev app's fixture door; nothing here starts a conductor or launches an agent, AGENTS.md: a real
// agent costs tokens). One real fixture tab, flagged as the conductor of the "paused" initiative (session:conductor and
// session:effort, as conductor-start's roster fixture is made, with an agent's block), is every record's tab and the origin
// of the refusals in step 6.
//   1. an initiative at its check-in (baseline 2, four chunks, Planned the first two) shows in the Brief's Waiting list
//      with its text, the chunks added since, Keep going and Stop;
//   2. Stop asks first: pressing it shows the confirm with the initiative's name; cancelling leaves checkin true on the
//      server (effortget);
//   2a. the Cockpit's Needs-you strip shows the same check-in with Keep going and Stop;
//   2b. the command palette's Needs-you scope lists it, in its Reviews group, as a check-in;
//   2c. the creature's peek shows it with Keep going, Stop and Open;
//   2d. each initiative is made in the project the fixture tab sits in (PROJECT), and the server's check-in and paused items
//       carry it. With the Cockpit's project filter (agent.projectFilter) set to that project the strip still shows both
//       rows; set to another project it shows neither; set back to all it shows both again (the items name no channel, so
//       the item's own project is the only thing that scopes them: docs/superpowers/specs/2026-12-06-kael-sync-cockpit-
//       picks-design.md, "2."). The filter is put back as it was in teardown;
//   3. Keep going clears it: effortget reads checkin false and baseline 4, and the row leaves the list;
//   4. a paused initiative shows Resume; pressing it clears pausedts on the server and the row leaves;
//   5. a finished one on main shows its report's first line, Report and Acknowledge; pressing Acknowledge sets the status
//      done and the row leaves the Waiting list;
//   6. the refusal: with a paused record whose tab is the fixture conductor tab, createrun (from that tab as its origin) and
//      agentsstart (from its agent block), called over rpc, are each refused with an error naming EC-CONDUCTOR-PAUSED;
//   7. on a handed-off record (baseline 2, two chunks), adding two chunks with effortmutate addChunk ops over rpc raises
//      the check-in on the server with no person involved: checkin stays false at three chunks and is true at four.
// The Sidecar's rows (the Sidecar is a second window this driver does not attach to) are covered by sidecarneeds.test.ts.
// Steps 6 and 7 exercise the server's own brakes (the start check and the chunk count), which land beside this one: the
// Final runs after every task has.

import * as AC from "./agent-page-fixtures.mjs";

const NAME = "conductor-waiting";
const PROJECT = "verify-conductor-waiting";
// another project, for the strip's filter in step 2d: no initiative or tab of this scenario belongs to it
const OTHER_PROJECT = "verify-conductor-waiting-other";
// the Cockpit's stored project scope (atomWithStorage in agents.tsx); teardown puts it back as it was
const FILTER_KEY = "agent.projectFilter";
const T_CHECKIN = "verify-conductor-waiting check-in";
const T_PAUSED = "verify-conductor-waiting paused";
const T_DONE = "verify-conductor-waiting done";
const T_GROW = "verify-conductor-waiting growing";

// the check-in's chunks: the first two are what the conductor planned, the last two were added since
const PLANNED = ["waiting-plan-a", "waiting-plan-b"];
const ADDED = ["waiting-added-c", "waiting-added-d"];
const CHECKIN_TEXT = "4 chunks, twice the 2 planned";
const PAUSED_CHUNKS = ["waiting-paused-a", "waiting-paused-b"];
const DONE_CHUNKS = ["waiting-done-a", "waiting-done-b"];
const GROW_CHUNKS = ["waiting-grow-a", "waiting-grow-b"];
const GROW_ADDED = ["waiting-grow-c", "waiting-grow-d"];
const REPORT_LINE = "verify-conductor-waiting: the nav rail shipped on main";
const REPORT = `${REPORT_LINE}\n\nWhat landed: every chunk, on main.\nWhat did not: nothing.\n`;

const q = (s) => JSON.stringify(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// the Brief's Waiting list: its queue rows (with Show all open) and the strip's head line, which holds the one item that
// waits when no more do
const WAITING_ROWS = `[...document.querySelectorAll('[data-jarvis-waiting-strip] [data-jarvis-brief-row="queue"]')]`;
// the row naming the initiative: a queue row's second line is the item's why and then its source, the initiative's title
const briefRow = (title) => `${WAITING_ROWS}.find((r) => r.innerText.includes(${q(title)}))`;
const SHOW_ALL = `document.querySelector('[data-jarvis-strip-show-all="shut"]')?.click()`;
const CHECKIN_ROW = (key) => `document.querySelector('[data-cockpit-needs-you] [data-needs-you-row=${q(key)}]')`;

export default function (kit) {
    const { makeTab, closeTabs } = AC.tabFixtures({ waveService: kit.waveService });

    // the attention list as the server holds it now, read through the app's own store (its poll is every 10 s)
    const refreshAttention = (h) =>
        AC.agentPage(h, `const m = await mod("app/view/agents/attentionstore.ts"); await m.loadAttention(); return true;`).catch(
            () => false
        );
    // a wait asks for the list itself, so none is longer than its own call
    async function until(h, expr, ms = 15_000) {
        for (const end = Date.now() + ms; ; ) {
            await refreshAttention(h);
            if (await h.ev(expr).catch(() => false)) return true;
            if (Date.now() >= end) return false;
            await sleep(400);
        }
    }
    const itemOf = (h, kind, oid) =>
        AC.agentPage(
            h,
            `const m = await mod("app/view/agents/attentionstore.ts");
            await m.loadAttention();
            return globalStore.get(m.attentionAtom).find((a) => a.kind === ${q(kind)} && a.oref === ${q("effort:" + oid)}) ?? null;`
        );

    const getEffort = async (h, oid) => (await h.rpc("effortget", { effortoid: oid }))?.effort;
    const seed = (h, oid, conductor) => h.rpc("effortconductorseed", { effortoid: oid, ...(conductor ? { conductor } : {}) });
    const record = (ctx, over) => ({
        tab: ctx.tab.tabId,
        harness: "claude",
        landing: "main",
        baseline: 2,
        handoffts: Date.now() - 3_600_000,
        ...over,
    });

    // the Brief's row for an initiative, read in one pass: its text and its buttons
    const readBrief = (h, title) =>
        h.ev(`(() => {
            ${SHOW_ALL};
            const row = ${briefRow(title)};
            if (!row) return null;
            return {
                text: row.innerText.replace(/\\s+/g, " ").trim(),
                acts: [...row.querySelectorAll("[data-jarvis-queue-act]")].map((b) => b.dataset.jarvisQueueAct + ":" + b.textContent.trim()),
            };
        })()`);
    // "clicked", or "no button" when the row has none of that kind
    const pressBrief = (h, title, act) =>
        h.ev(`(() => {
            ${SHOW_ALL};
            const b = ${briefRow(title)}?.querySelector('[data-jarvis-queue-act=${q(act)}]');
            if (!b) return "no button";
            b.click();
            return "clicked";
        })()`);
    const inBrief = (h, title) => until(h, `(() => { ${SHOW_ALL}; return !!${briefRow(title)}; })()`);
    const leftBrief = (h, title) => until(h, `(() => { ${SHOW_ALL}; return !${briefRow(title)}; })()`);

    // the confirm (ConfirmModal, a ConfirmDialog in the modal shell): found by the sentence it asks, which names the
    // initiative, and its Cancel button
    const STOP_ASK = (title) => `Stop ${title}? The conductor starts nothing new`;
    const confirmText = () => `(document.body.innerText ?? "").replace(/\\s+/g, " ")`;
    const cancelButton = `[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Cancel")`;

    async function openBrief(h) {
        await h.goto("jarvis");
        await sleep(300);
    }

    // the creature's peek, opened from the Cockpit's cards (as bug-report-jarvis opens it)
    async function openPeek(h) {
        await h.goto("cockpit");
        await AC.agentPage(h, `const O = await mod("app/view/agents/officestore.ts"); globalStore.set(O.cockpitViewAtom, "cards"); return true;`);
        await sleep(500);
        if (!(await h.ev(`!!document.querySelector("[data-pet-peek]")`))) {
            await h.ev(`document.querySelector('[aria-label="Jarvis condition"]')?.click()`);
        }
        return until(h, `!!document.querySelector("[data-pet-peek]")`, 8_000);
    }

    const scenario = {
        name: NAME,
        surface: "jarvis",

        async arrange(h) {
            const ctx = { oids: {} };
            await h.goto("jarvis");
            try {
                // a run that stopped half way left these behind
                const left = (await h.rpc("effortlist", {}))?.efforts ?? [];
                for (const e of left.filter((x) => [T_CHECKIN, T_PAUSED, T_DONE, T_GROW].includes(x.title))) {
                    await h.rpc("effortdelete", { effortoid: e.oref.replace(/^effort:/, "") }).catch(() => {});
                }
                // each initiative is in the project the fixture tab sits in (makeTab's label is its session:project)
                const make = async (key, title, labels) => {
                    const made = await h.rpc("effortcreate", { title, project: PROJECT, chunks: labels.map((label) => ({ label })) });
                    ctx.oids[key] = made.effortoid;
                };
                await make("checkin", T_CHECKIN, [...PLANNED, ...ADDED]);
                await make("paused", T_PAUSED, PAUSED_CHUNKS);
                await make("done", T_DONE, DONE_CHUNKS);
                await make("grow", T_GROW, GROW_CHUNKS);
                // the fixture conductor tab: a real tab with an agent's block and nothing running in it, flagged as the
                // paused initiative's conductor
                ctx.tab = await makeTab(h, ctx, {
                    label: PROJECT,
                    tabMeta: { "session:conductor": true, "session:effort": `effort:${ctx.oids.paused}` },
                });
                await seed(h, ctx.oids.checkin, record(ctx, { planned: PLANNED, checkin: true }));
                await seed(h, ctx.oids.paused, record(ctx, { planned: PAUSED_CHUNKS, pausedts: Date.now() - 5 * 60_000 }));
                await seed(h, ctx.oids.done, record(ctx, { planned: DONE_CHUNKS, finished: true, report: REPORT }));
                await seed(h, ctx.oids.grow, record(ctx, { planned: GROW_CHUNKS }));
            } catch (e) {
                ctx.arrangeError = String(e?.message ?? e);
            }
            return ctx;
        },

        async assert(h, ctx) {
            if (ctx.arrangeError != null) {
                return [{ step: "0. four initiatives, their conductor records and a conductor tab were made", ok: false, detail: ctx.arrangeError }];
            }
            const steps = [];
            const step = async (name, run) => {
                try {
                    const r = await run();
                    steps.push({ step: name, ok: r.ok === true, detail: typeof r.detail === "string" ? r.detail : JSON.stringify(r.detail) });
                } catch (e) {
                    steps.push({ step: name, ok: false, detail: `the step threw: ${String(e?.message ?? e)}` });
                }
            };
            await kit.briefViewport(h, 1600, 1000);
            const { oids } = ctx;
            let checkinKey = "";

            await step("1. the check-in shows in the Brief's Waiting list with its count, the chunks added since, Keep going and Stop", async () => {
                await openBrief(h);
                const shown = await inBrief(h, T_CHECKIN);
                await kit.briefNap(300);
                const row = shown ? await readBrief(h, T_CHECKIN) : null;
                await h.shot(`cdp-shots/${NAME}-1-checkin.png`);
                const item = await itemOf(h, "initiative-checkin", oids.checkin);
                checkinKey = item?.key ?? "";
                const problems = [];
                if (row == null) problems.push("no Waiting row names the initiative");
                else {
                    if (!row.text.includes(CHECKIN_TEXT)) problems.push(`the row lacks "${CHECKIN_TEXT}"`);
                    for (const label of ADDED) if (!row.text.includes(label)) problems.push(`the row does not name the added chunk ${label}`);
                    for (const label of PLANNED) if (row.text.includes(label)) problems.push(`the row names the planned chunk ${label} as added`);
                    if (row.acts.join("|") !== "conductor-keep-going:Keep going|conductor-stop:Stop") problems.push(`buttons ${row.acts.join("|")}`);
                }
                if (checkinKey === "") problems.push("the server raised no initiative-checkin item for the initiative");
                return { ok: problems.length === 0, detail: problems.join("; ") || JSON.stringify({ key: checkinKey, row }) };
            });

            await step("2. Stop asks first, naming the initiative, and cancelling leaves the check-in on the server", async () => {
                const pressed = await pressBrief(h, T_CHECKIN, "conductor-stop");
                const asked = await until(h, `${confirmText()}.includes(${q(STOP_ASK(T_CHECKIN))})`, 6_000);
                const text = asked ? STOP_ASK(T_CHECKIN) : "no confirm";
                await h.shot(`cdp-shots/${NAME}-2-stop-asks.png`);
                await h.ev(`${cancelButton}?.click()`);
                await until(h, `!${confirmText()}.includes(${q(STOP_ASK(T_CHECKIN))})`, 4_000);
                // a stop that went through anyway would show a moment later
                await sleep(800);
                const e = await getEffort(h, oids.checkin);
                const problems = [];
                if (pressed === "no button") problems.push("the row has no Stop to press");
                if (!asked) problems.push(`no confirm asking "${STOP_ASK(T_CHECKIN)}…"`);
                if (e?.conductor?.checkin !== true) problems.push(`checkin is ${e?.conductor?.checkin} on the server after Cancel, want true`);
                if (e?.conductor?.stopped === true) problems.push("the server holds the conductor stopped after Cancel");
                return { ok: problems.length === 0, detail: problems.join("; ") || `confirm: "${text}"` };
            });

            await step("2a. the Cockpit's Needs-you strip shows the check-in with Keep going and Stop", async () => {
                await h.goto("cockpit");
                const shown = await until(h, `!!${CHECKIN_ROW(checkinKey)}`, 20_000);
                const row = shown
                    ? await h.ev(`(() => {
                          const r = ${CHECKIN_ROW(checkinKey)};
                          return {
                              text: r.innerText.replace(/\\s+/g, " ").trim(),
                              acts: [...r.querySelectorAll("[data-strip-act]")].map((b) => b.dataset.stripAct + ":" + b.textContent.trim()),
                              open: r.querySelector("[data-needs-you-open]")?.dataset.needsYouOpen ?? null,
                          };
                      })()`)
                    : null;
                await h.shot(`cdp-shots/${NAME}-2a-strip.png`);
                const problems = [];
                if (row == null) problems.push("the strip has no row for the check-in");
                else {
                    if (!row.text.includes("Check-in")) problems.push("the row does not read Check-in");
                    if (!row.text.includes(T_CHECKIN)) problems.push("the row does not name the initiative");
                    if (!row.text.includes(CHECKIN_TEXT)) problems.push(`the row lacks "${CHECKIN_TEXT}"`);
                    if (row.acts.join("|") !== "conductor-keep-going:Keep going|conductor-stop:Stop") problems.push(`buttons ${row.acts.join("|")}`);
                    if (row.open !== "effort") problems.push(`its Open lands on "${row.open}", want the initiative (effort)`);
                }
                return { ok: problems.length === 0, detail: problems.join("; ") || JSON.stringify(row) };
            });

            await step("2b. the command palette's Needs-you scope lists the check-in under Reviews", async () => {
                const opened = await kit.openPalette(h);
                if (!opened) return { ok: false, detail: "Ctrl+P opened no palette" };
                await h.ev(`document.querySelector('[data-palette-scope="needs"]')?.click()`);
                const rowSel = `document.querySelector(${q(`[data-palette-key="needs:${checkinKey}"]`)})`;
                const listed = await until(h, `!!${rowSel}`, 10_000);
                const row = listed
                    ? await h.ev(`(() => {
                          const r = ${rowSel};
                          return { text: r.innerText.replace(/\\s+/g, " ").trim(), page: (r.closest('[role="dialog"]')?.innerText ?? "").replace(/\\s+/g, " ") };
                      })()`)
                    : null;
                await h.shot(`cdp-shots/${NAME}-2b-palette.png`);
                await h.ev(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true }))`);
                const problems = [];
                if (row == null) problems.push("the Needs-you scope lists no row for the check-in");
                else {
                    if (!row.text.includes(CHECKIN_TEXT)) problems.push(`the row lacks "${CHECKIN_TEXT}"`);
                    if (!row.text.includes(T_CHECKIN)) problems.push("the row does not name the initiative");
                    if (!/check-in/i.test(row.text)) problems.push("the row's status is not check-in");
                    // the group's heading may be drawn upper-case
                    if (!/reviews\s*·/i.test(row.page)) problems.push("no Reviews group in the scope");
                }
                return { ok: problems.length === 0, detail: problems.join("; ") || JSON.stringify(row?.text) };
            });

            await step("2c. the creature's peek shows the check-in with Keep going, Stop and Open", async () => {
                const peeked = await openPeek(h);
                if (!peeked) return { ok: false, detail: "the peek did not open" };
                const rowSel = `document.querySelector(${q(`[data-pet-row="${checkinKey}"]`)})`;
                const listed = await until(h, `!!${rowSel}`, 20_000);
                const row = listed
                    ? await h.ev(`(() => {
                          const r = ${rowSel};
                          return {
                              text: r.innerText.replace(/\\s+/g, " ").trim(),
                              // the peek draws its button and its links in an order of its own: read them sorted
                              acts: [...r.querySelectorAll("[data-pet-act]")].map((b) => b.textContent.trim()).sort(),
                          };
                      })()`)
                    : null;
                await h.shot(`cdp-shots/${NAME}-2c-peek.png`);
                const problems = [];
                if (row == null) problems.push("the peek has no row for the check-in");
                else {
                    if (!row.text.includes(T_CHECKIN)) problems.push("the row does not name the initiative");
                    if (!row.text.includes(CHECKIN_TEXT)) problems.push(`the row lacks "${CHECKIN_TEXT}"`);
                    if (row.acts.join("|") !== "Keep going|Open|Stop") problems.push(`buttons ${row.acts.join("|")}`);
                }
                await h.ev(`document.querySelector("[data-pet-peek-backdrop]")?.click()`);
                await until(h, `!document.querySelector("[data-pet-peek]")`, 4_000);
                return { ok: problems.length === 0, detail: problems.join("; ") || JSON.stringify(row) };
            });

            await step("2d. under a one-project filter the strip keeps the check-in and paused rows for their project and drops them for another", async () => {
                const checkin = await itemOf(h, "initiative-checkin", oids.checkin);
                const paused = await itemOf(h, "initiative-paused", oids.paused);
                const problems = [];
                // the server's items name the initiative's project: without it the strip has nothing to scope them by
                if (checkin == null) problems.push("the server raised no initiative-checkin item");
                else if (checkin.project !== PROJECT) problems.push(`the check-in item's project is ${JSON.stringify(checkin.project ?? null)}, want ${JSON.stringify(PROJECT)}`);
                if (paused == null) problems.push("the server raised no initiative-paused item");
                else if (paused.project !== PROJECT) problems.push(`the paused item's project is ${JSON.stringify(paused.project ?? null)}, want ${JSON.stringify(PROJECT)}`);
                if (checkin == null || paused == null) return { ok: false, detail: problems.join("; ") };
                const rowsUp = (up) => `(${up ? "!!" : "!"}${CHECKIN_ROW(checkin.key)}) && (${up ? "!!" : "!"}${CHECKIN_ROW(paused.key)})`;
                // the stored scope as the profile held it, read before the first change: teardown puts it back
                ctx.savedFilter = { raw: await h.ev(`localStorage.getItem(${q(FILTER_KEY)})`) };
                const setFilter = (value) =>
                    AC.agentPage(h, `globalStore.set(agentsModel().projectFilterAtom, ${q(value)}); return true;`);
                await h.goto("cockpit");
                // the strip is the Cards view's: the office has a notice board in its place
                await AC.agentPage(h, `const O = await mod("app/view/agents/officestore.ts"); globalStore.set(O.cockpitViewAtom, "cards"); return true;`);

                await setFilter(PROJECT);
                const own = await until(h, rowsUp(true), 15_000);
                await h.shot(`cdp-shots/${NAME}-2d-own-project.png`);
                // an absence read while the strip was never up proves nothing: the rows were seen first
                await setFilter(OTHER_PROJECT);
                const gone = own ? await until(h, rowsUp(false), 8_000) : false;
                await h.shot(`cdp-shots/${NAME}-2d-other-project.png`);
                // back under all the same two rows are drawn again: the filter hid them, the list never lost them
                await setFilter("all");
                const back = await until(h, rowsUp(true), 15_000);
                if (!own) problems.push(`under the filter ${PROJECT} the strip does not show both the check-in and the paused row`);
                else if (!gone) problems.push(`under the filter ${OTHER_PROJECT} the strip still shows the check-in or the paused row`);
                if (!back) problems.push("under all the strip does not show both rows again");
                return { ok: problems.length === 0, detail: problems.join("; ") || `shown under ${PROJECT}, hidden under ${OTHER_PROJECT}, shown again under all` };
            });

            await step("3. Keep going clears the check-in on the server (checkin false, baseline 4) and the row leaves the list", async () => {
                await openBrief(h);
                if (!(await inBrief(h, T_CHECKIN))) return { ok: false, detail: "the check-in is not in the Waiting list" };
                const pressed = await pressBrief(h, T_CHECKIN, "conductor-keep-going");
                const gone = await leftBrief(h, T_CHECKIN);
                const e = await getEffort(h, oids.checkin);
                await h.shot(`cdp-shots/${NAME}-3-kept-going.png`);
                const problems = [];
                if (pressed === "no button") problems.push("the row has no Keep going to press");
                if (e?.conductor?.checkin === true) problems.push("checkin is still true on the server");
                if (e?.conductor?.baseline !== 4) problems.push(`baseline is ${e?.conductor?.baseline}, want 4`);
                if (!gone) problems.push("the row is still in the Waiting list");
                return { ok: problems.length === 0, detail: problems.join("; ") || `checkin ${e?.conductor?.checkin ?? false}, baseline ${e?.conductor?.baseline}` };
            });

            await step("4. a paused initiative shows Resume, and pressing it clears the pause on the server", async () => {
                if (!(await inBrief(h, T_PAUSED))) return { ok: false, detail: "the paused initiative is not in the Waiting list" };
                const row = await readBrief(h, T_PAUSED);
                await h.shot(`cdp-shots/${NAME}-4-paused.png`);
                const pressed = await pressBrief(h, T_PAUSED, "conductor-resume");
                const gone = await leftBrief(h, T_PAUSED);
                const e = await getEffort(h, oids.paused);
                const problems = [];
                if (row?.acts.join("|") !== "conductor-resume:Resume") problems.push(`buttons ${row?.acts.join("|")}`);
                if (pressed === "no button") problems.push("the row has no Resume to press");
                if ((e?.conductor?.pausedts ?? 0) !== 0) problems.push(`pausedts is ${e.conductor.pausedts} on the server, want it cleared`);
                if (!gone) problems.push("the row is still in the Waiting list");
                return { ok: problems.length === 0, detail: problems.join("; ") || `row "${row?.text}"` };
            });

            await step("5. a finished initiative shows its report's first line, Report and Acknowledge, and Acknowledge closes it", async () => {
                if (!(await inBrief(h, T_DONE))) return { ok: false, detail: "the finished initiative is not in the Waiting list" };
                const row = await readBrief(h, T_DONE);
                await h.shot(`cdp-shots/${NAME}-5-done.png`);
                const pressed = await pressBrief(h, T_DONE, "conductor-ack");
                const gone = await leftBrief(h, T_DONE);
                const e = await getEffort(h, oids.done);
                const problems = [];
                if (!row?.text.includes(REPORT_LINE)) problems.push(`the row lacks the report's first line (row "${row?.text}")`);
                if (row?.text.includes("What landed")) problems.push("the row shows more than the report's first line");
                if (row?.acts.join("|") !== "conductor-ack:Acknowledge|open:Report") problems.push(`buttons ${row?.acts.join("|")}`);
                if (pressed === "no button") problems.push("the row has no Acknowledge to press");
                if (e?.status !== "done") problems.push(`the initiative's status is "${e?.status}", want done`);
                if (!gone) problems.push("the row is still in the Waiting list");
                return { ok: problems.length === 0, detail: problems.join("; ") || `row "${row?.text}"` };
            });

            await step("6. a paused conductor's tab is refused a run and a worker, each naming EC-CONDUCTOR-PAUSED", async () => {
                // step 4 resumed it: pause it again, with the fixture tab as its conductor
                await seed(h, oids.paused, record(ctx, { planned: PAUSED_CHUNKS, pausedts: Date.now() }));
                const refusal = async (what, call) => {
                    try {
                        await call();
                        return `${what} was not refused`;
                    } catch (e) {
                        const msg = String(e?.message ?? e);
                        return msg.includes("EC-CONDUCTOR-PAUSED") ? null : `${what} was refused with "${msg.slice(0, 300)}", want EC-CONDUCTOR-PAUSED`;
                    }
                };
                // a conductor's run names its chunk (EC-CONDUCTOR-CHUNK comes first); the channel does not exist, so a start
                // that got past the brake would stop on it and leave no run
                const run = await refusal("createrun", () =>
                    h.rpc("createrun", {
                        channelid: "verify-conductor-waiting-no-channel",
                        workspaceid: ctx.workspaceId,
                        goal: "verify-conductor-waiting: must be refused",
                        runtime: "claude",
                        origintabid: ctx.tab.tabId,
                        effortoid: oids.paused,
                        chunklabel: PAUSED_CHUNKS[0],
                    })
                );
                // an empty prompt: a start that got past the brake would stop on it before any worktree or spawn
                const worker = await refusal("agentsstart", () =>
                    h.rpc("agentsstart", { prompt: "", fromoref: `block:${ctx.tab.blockId}` })
                );
                const problems = [run, worker].filter((p) => p != null);
                return { ok: problems.length === 0, detail: problems.join("; ") || "createrun and agentsstart refused with EC-CONDUCTOR-PAUSED" };
            });

            await step("7. adding chunks to a handed-off initiative raises the check-in on the server at twice the baseline", async () => {
                const add = (label) => h.rpc("effortmutate", { effortoid: oids.grow, author: "you", ops: [{ op: "addChunk", label }] });
                await add(GROW_ADDED[0]);
                const three = await getEffort(h, oids.grow);
                await add(GROW_ADDED[1]);
                const four = await getEffort(h, oids.grow);
                const problems = [];
                if (three?.conductor?.checkin === true) problems.push("checkin is true at three chunks, before twice the baseline");
                if (four?.conductor?.checkin !== true) problems.push(`checkin is ${four?.conductor?.checkin} at four chunks, want true`);
                if (four?.conductor?.baseline !== 2) problems.push(`baseline is ${four?.conductor?.baseline}, want it kept at 2`);
                return { ok: problems.length === 0, detail: problems.join("; ") || "checkin false at 3 chunks, true at 4" };
            });

            return steps;
        },

        async teardown(h, ctx) {
            const step = async (what, fn) => {
                try {
                    await fn();
                } catch (e) {
                    console.error(`${NAME} teardown: ${what} failed: ${e?.message ?? e}`);
                }
            };
            await step("close the palette", () =>
                h.ev(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true }))`)
            );
            await step("close the peek", () => h.ev(`document.querySelector("[data-pet-peek-backdrop]")?.click()`));
            await step("clear the viewport", () => h.cdp("Emulation.clearDeviceMetricsOverride"));
            // the Cockpit's project scope goes back as the profile held it (removed where it held none); step 2d reads it
            // before it changes the scope, so a run that never got there leaves the profile's own value alone
            if (ctx.savedFilter != null) {
                const prev = ctx.savedFilter.raw;
                // the page's own atom first (its write is what the next load reads), then the stored value exactly as it was:
                // two steps, so an atom that cannot be reached does not skip the stored value
                await step("put the Cockpit's project scope back in the page", async () => {
                    let scope = "all";
                    try {
                        if (prev != null) scope = JSON.parse(prev);
                    } catch {
                        // not JSON: the stored value below is still put back as it was
                    }
                    await AC.agentPage(h, `globalStore.set(agentsModel().projectFilterAtom, ${q(scope)}); return true;`);
                });
                await step("put the Cockpit's stored project scope back", () =>
                    h.ev(prev == null ? `localStorage.removeItem(${q(FILTER_KEY)})` : `localStorage.setItem(${q(FILTER_KEY)}, ${q(prev)})`)
                );
            }
            // the records first: a seeded conductor must not outlive its initiative's deletion
            for (const oid of Object.values(ctx.oids ?? {})) {
                await step("clear a conductor record", () => seed(h, oid, null));
            }
            await step("close the tab", () => closeTabs(h, ctx));
            for (const oid of Object.values(ctx.oids ?? {})) {
                await step("delete an initiative", () => h.rpc("effortdelete", { effortoid: oid }));
            }
            await step("reload onto the live app", () => kit.briefReload(h));
        },
    };

    return [scenario];
}
