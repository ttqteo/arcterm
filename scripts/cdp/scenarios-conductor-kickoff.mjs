// conductor-kickoff: the kickoff in the brainstorm pane, where Approve hands the initiative to its conductor
// (docs/superpowers/specs/2026-12-05-kael-sync-conductor-core-design.md, "The kickoff"). kit is
// scenarios.mjs's BS_KIT.
//
// A fixture Claude agent (bsArrangeAgent: a real tab with a shell controller, held by a nested shell so a line sent to it is
// typed) whose brainstorm.json carries a top-level `kickoff` record. EffortHandoffCommand is replaced in the page
// (council/fixtures.mjs stubRpc), so no initiative exists or changes: the scenario reads what the page sent it.
//   pane   [data-brainstorm-kickoff-bar] with [data-brainstorm-kickoff-row="<label>"], -title, -line, -reason, -error and
//          [data-brainstorm-handoff]
//   Chat   [data-agent-chat="<tab>"] [data-chat-bscard-kind="check"] with [data-chat-bscard-kickoff-row="<label>"] and
//          [data-chat-bscard-approve], which reads Hand off on a kickoff
//
// Steps 1 to 4 leave the agent on its Brainstorm view. Brainstorm, Canvas, Review and Terminal/Chat share the one slot
// (agentview.ts), and while another view holds it the surface draws no cell, so no Chat layer exists: step 5 puts the agent
// back on Chat the way the header's Chat segment does (chatmodestore.ts selectCellView). Chat draws the card inside the
// conversation, and a conversation with no message yet draws its empty state instead, so step 5 also gives the agent's
// status a transcript (`transcriptpath`, as a real agent's hook reports it). Step 6 is a pane step again: it shows the Brainstorm
// pane (bsShowPane) once the agent has taken step 5's line.
//
// The kickoff bar is the design's, so it stays in the center's pane at every step (docs/superpowers/specs/2026-12-14-brainstorm-
// in-right-rail-design.md P2). What moved is the "Working · …" note a pending line draws: a line Arc sent reads as the agent
// writing, which is the brainstorm's talk phase (P1), so the note is the rail's Brainstorm tab's now (WORKING reads it there
// as well) and the center never swaps the bar for it. The talk phase also sends the header's Brainstorm to the rail's tab, not
// the center: that is why step 6 settles step 5's pending line before it shows the pane.
//
// A Hand off that went through is spent for good (setKickoffHandedOff, brainstormsend.ts; shownBrainstormFile forces it into
// the file every view draws), and a spent kickoff draws no bar and no Chat card. Steps 3 and 5 spend it, so steps 4 to 6 each
// start by clearing the flag through the store (`unspend`), as a kickoff no one has handed off reads.
import { join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";
import { rpcCalls, stubRpc, unstubRpc } from "./council/fixtures.mjs";

const TOPIC = "conductor-kickoff-lag-alerts";
const HANDOFF = "EffortHandoffCommand";
const APPROVED = "brainstorm: approved";
const REFUSAL = "EC-CONDUCTOR-KICKOFF: the done line is empty; write what done looks like, then hand off again";
const LANDING_MAIN = "Main, each chunk as it lands.";
const LANDING_BRANCH = "The initiative branch, merged once at the end.";
const NO_LANDING_TITLE = "Answer the landing question";
// what step 4's file adds to the done line: step 5 waits for the pane to drop it before it leaves the pane
const STEP4_EDIT = "Checked on staging.";

const KICKOFF = {
    effort: "e1c0ffee-0000-4000-8000-00000000d0d0",
    done: "A consumer that falls behind pages the team that owns it within five minutes.",
    notdoing: "No new alerting service: Alertmanager stays the only way a page goes out.",
    failedif: "A rebalance that recovers by itself pages anyone at 3am.",
    landing: "main",
};

const BAR = `document.querySelector("[data-brainstorm-pane] [data-brainstorm-kickoff-bar]")`;
const HANDOFF_BTN = `${BAR}?.querySelector("[data-brainstorm-handoff]")`;
// the "Working · <line>" view a line Arc sent draws until the agent has taken it (brainstormui.tsx WorkingMain): the rail's
// Brainstorm tab's talk view while the brainstorm talks, and the pane's where the center still draws one
const WORKING = `document.querySelector("[data-brainstorm-pane] [data-brainstorm-working], [data-brainstorm-talk] [data-brainstorm-working]")`;
const chatCard = (tab) => `document.querySelector('[data-agent-chat="${tab}"] [data-chat-bscard-kind="check"]')`;

// everything a pane step judges on the bar, in one read
const READ_BAR = `(() => {
    const flat = (el) => (el?.innerText ?? "").replace(/\\s+/g, " ").trim();
    const bar = ${BAR};
    const btn = bar?.querySelector("[data-brainstorm-handoff]");
    return {
        bar: bar != null,
        rows: [...(bar?.querySelectorAll("[data-brainstorm-kickoff-row]") ?? [])].map((r) => ({
            label: r.getAttribute("data-brainstorm-kickoff-row"),
            text: flat(r.lastElementChild),
        })),
        title: flat(bar?.querySelector("[data-brainstorm-kickoff-title]")),
        line: flat(bar?.querySelector("[data-brainstorm-kickoff-line]")),
        reason: flat(bar?.querySelector("[data-brainstorm-kickoff-reason]")),
        error: flat(bar?.querySelector("[data-brainstorm-kickoff-error]")),
        handoff: btn != null ? { text: flat(btn), disabled: btn.disabled, title: btn.title } : null,
        approveBar: document.querySelector("[data-brainstorm-pane] [data-brainstorm-approve-bar]") != null,
        working: ${WORKING} != null,
    };
})()`;

// everything the Chat step judges on the card
const readCard = (tab) => `(() => {
    const flat = (el) => (el?.innerText ?? "").replace(/\\s+/g, " ").trim();
    const card = ${chatCard(tab)};
    const btn = card?.querySelector("[data-chat-bscard-approve]");
    return {
        card: card != null,
        state: card?.getAttribute("data-chat-bscard-state") ?? null,
        stage: card?.getAttribute("data-chat-bscard-stage") ?? null,
        head: flat(card?.querySelector("[data-chat-bscard-head]")),
        rows: [...(card?.querySelectorAll("[data-chat-bscard-kickoff-row]") ?? [])].map((r) => ({
            label: r.getAttribute("data-chat-bscard-kickoff-row"),
            text: flat(r.lastElementChild),
        })),
        approve: btn != null ? { text: flat(btn), disabled: btn.disabled, title: btn.title } : null,
        error: flat(card?.querySelector('[role="alert"]')),
    };
})()`;

export default function (kit) {
    const {
        bsArrangeAgent,
        bsShowFile,
        bsShowPane,
        bsTeardownAgent,
        bsWrite,
        bsClick,
        bsMark,
        bsTyped,
        bsNothingTyped,
        bsHoldAgent,
        bsFile,
        BS_HANDOFF_PARTS,
        BS_HISTORY_Q4,
        BS_TYPED_INSTALL,
        BS_TYPED_REMOVE,
        BS_POLL_WAIT_MS,
        polishWaitFor,
        polishNap,
        skipStep,
    } = kit;

    // a settled design (every decision yours, the agent done) whose kickoff is `kickoff`; no builder check, as a kickoff has none
    const kickoffFile = (kickoff) =>
        bsFile({ title: "Initiative kickoff", canvas: TOPIC, done: true, parts: BS_HANDOFF_PARTS, history: BS_HISTORY_Q4, kickoff });

    const kickoff = {
        name: "conductor-kickoff",
        surface: "agent",
        arrange: (h) => bsArrangeAgent(h, TOPIC, kickoffFile(KICKOFF)),
        async assert(h, ctx) {
            const missing = await bsShowFile(h, ctx);
            if (missing != null) return [skipStep("conductor-kickoff", `could not verify: ${missing}`)];
            const steps = [];
            const rec = (step, ok, detail) => steps.push({ step, ok: !!ok, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
            // The lines the steps send are typed only into a shell that holds a process (wavesrv refuses a block whose shell
            // holds nothing, as a killed agent's): bsHoldAgent starts a nested shell in the terminal. It runs here, with the pane
            // shown, where the terminal's scrollback has always read
            const hold = await bsHoldAgent(h, ctx);
            rec("0. the agent's shell holds a process, so a line sent to it is typed and can be read", hold.ok === true, hold);
            if (hold.ok !== true) return steps;
            // a step that throws is a failed step: the ones after it start from the file they write
            const run = async (name, fn) => {
                try {
                    await fn();
                } catch (e) {
                    rec(name, false, `threw: ${String(e?.message ?? e)}`);
                }
            };
            const wait = (expr, ms = BS_POLL_WAIT_MS) => polishWaitFor(h, expr, ms);
            const read = () => h.ev(READ_BAR);
            const calls = () => rpcCalls(h, HANDOFF);
            // A Hand off that went through is spent for good: setKickoffHandedOff keeps `handedOff` on the brainstorm's state, and
            // shownBrainstormFile forces it into the file every view draws, so kickoffReady is false and the bar and the Chat
            // card are gone, whatever file the agent writes after it. The stubbed command creates no initiative for a record to
            // say otherwise, so a step that needs a kickoff Hand off can press starts by clearing the flag through the store,
            // as a kickoff no one has handed off would read. It is cleared before the step writes its file
            const unspend = () =>
                AC.agentPage(
                    h,
                    `const S = await mod("app/view/agents/brainstormstore.ts"); S.updateBrainstorm(${JSON.stringify(ctx.tabId)}, (s) => ({ ...s, handedOff: false })); return true;`
                );
            await h.ev(BS_TYPED_INSTALL);
            await stubRpc(h, [HANDOFF]);

            await run("1. a settled kickoff with its landing chosen shows the bar", async () => {
                const shown = await wait(`${HANDOFF_BTN}?.disabled === false`);
                const bar = await read();
                await h.shot("cdp-shots/conductor-kickoff-1.png");
                const want = [
                    { label: "Done when", text: KICKOFF.done },
                    { label: "Not doing", text: KICKOFF.notdoing },
                    { label: "Failed if", text: KICKOFF.failedif },
                    { label: "Lands on", text: LANDING_MAIN },
                ];
                rec(
                    "1. a settled kickoff with landing main shows the bar: four rows with their text, the line, Hand off enabled",
                    shown &&
                        JSON.stringify(bar.rows) === JSON.stringify(want) &&
                        bar.title === "Approve and hand off to the conductor" &&
                        bar.line.endsWith(" · conductor · lands on main") &&
                        bar.handoff?.text === "Hand off" &&
                        bar.handoff.disabled === false &&
                        bar.reason === "" &&
                        bar.approveBar === false,
                    { shown, ...bar, want }
                );
            });

            await run("2. no landing holds Hand off off", async () => {
                bsWrite(ctx, kickoffFile({ ...KICKOFF, landing: null }));
                const held = await wait(`${HANDOFF_BTN}?.disabled === true`);
                const bar = await read();
                await h.shot("cdp-shots/conductor-kickoff-2.png");
                rec(
                    "2. the same file with landing null: Hand off disabled, its title Answer the landing question",
                    held &&
                        bar.handoff?.title === NO_LANDING_TITLE &&
                        bar.reason === NO_LANDING_TITLE &&
                        bar.rows.find((r) => r.label === "Lands on")?.text === "Not chosen yet" &&
                        bar.line.endsWith(" · conductor · landing not chosen yet"),
                    { held, ...bar }
                );
            });

            await run("3. Hand off hands the four answers over, then tells the agent", async () => {
                bsWrite(ctx, kickoffFile(KICKOFF));
                const ready = await wait(`${HANDOFF_BTN}?.disabled === false`);
                const before = (await calls()).length;
                const mark = await bsMark(h, ctx, APPROVED);
                const clicked = await bsClick(h, BAR, "Hand off");
                const typed = await bsTyped(h, ctx, mark, APPROVED);
                const made = (await calls()).slice(before);
                const want = {
                    effortoid: KICKOFF.effort,
                    done: KICKOFF.done,
                    notdoing: KICKOFF.notdoing,
                    failedif: KICKOFF.failedif,
                    landing: "main",
                };
                await h.shot("cdp-shots/conductor-kickoff-3.png");
                rec(
                    "3. Hand off calls EffortHandoffCommand once with the four answers and landing main, then the terminal gets brainstorm: approved",
                    ready &&
                        clicked === "clicked" &&
                        made.length === 1 &&
                        JSON.stringify(made[0].data) === JSON.stringify(want) &&
                        typed.ok,
                    { ready, clicked, made, want, ...typed.detail }
                );
            });

            await run("4. a refused hand off shows its text and sends nothing", async () => {
                // The agent writes the file again: the line Arc sent in step 3 is taken and the bar is back. While that line
                // is pending the pane shows "Working · Taking in your change." in place of the bar, and a press on a bar
                // about to be swapped for it reads nothing (this step failed once that way in spec 1's Final). So the bar
                // counts as back only once it draws this file's edit with no working line, and is read twice, a beat
                // apart, so a swap that follows the edit is seen before the press, not after it. Step 3's Hand off spent the
                // kickoff, so this step starts from one that is not handed off
                await unspend();
                bsWrite(ctx, kickoffFile({ ...KICKOFF, done: `${KICKOFF.done} ${STEP4_EDIT}` }));
                const backNow = `${HANDOFF_BTN}?.disabled === false && (${BAR}?.innerText ?? "").includes(${JSON.stringify(STEP4_EDIT)}) && ${WORKING} == null`;
                const drawn = await wait(backNow);
                await polishNap(500);
                const back = drawn && (await h.ev(backNow));
                await stubRpc(h, [HANDOFF], { [HANDOFF]: { reject: REFUSAL } });
                const before = (await calls()).length;
                const mark = await bsMark(h, ctx, null);
                const clicked = await bsClick(h, BAR, "Hand off");
                // polled, and read the moment it shows: the refusal's text is on the bar before anything else can change it
                const shown = await wait(`(${BAR}?.querySelector("[data-brainstorm-kickoff-error]")?.textContent ?? "").includes(${JSON.stringify(REFUSAL)})`);
                const bar = await read();
                // a refusal sends nothing, so the pane has no reason to turn to "Working": read again after the quiet wait.
                // A working line here, after a refusal that sent no line, is a race in the poller (brainstormpoller.ts
                // pollAndMerge), not in this step: it fails the step with `working` in its detail rather than being waited out
                const quiet = await bsNothingTyped(h, mark);
                const made = (await calls()).slice(before);
                const late = await read();
                await h.shot("cdp-shots/conductor-kickoff-4.png");
                rec(
                    "4. a stubbed refusal shows its text on the bar and sends no line",
                    back &&
                        clicked === "clicked" &&
                        made.length === 1 &&
                        shown &&
                        bar.error === REFUSAL &&
                        quiet.ok &&
                        !late.working &&
                        late.error === REFUSAL &&
                        late.handoff?.disabled === false,
                    {
                        drawn,
                        back,
                        clicked,
                        made: made.length,
                        shown,
                        error: bar.error,
                        sent: quiet.sent,
                        handoff: late.handoff,
                        working: late.working,
                        lateError: late.error,
                    }
                );
            });

            await run("5. the Chat card reads Hand off and hands off", async () => {
                // the same file, answered by the stub again. The pane reads it before the agent leaves the pane: step 4 left
                // the bar enabled on its own edit, so an enabled button proves nothing, and the edit going does. The kickoff
                // is not handed off here: step 4 refused it, and step 3's spend was cleared before that step
                await unspend();
                bsWrite(ctx, kickoffFile(KICKOFF));
                await stubRpc(h, [HANDOFF]);
                const read = await wait(
                    `${HANDOFF_BTN}?.disabled === false && !(${BAR}?.innerText ?? "").includes(${JSON.stringify(STEP4_EDIT)})`
                );
                // Chat draws the card inside a conversation that holds a message: the agent's status names a transcript, as
                // a real agent's hook reports it
                const at = Date.now();
                const transcript = AC.writeTranscript(join(ctx.cwd, "transcript"), TOPIC, [
                    AC.userText("write up the kickoff for the lag alerts initiative", {
                        cwd: ctx.cwd,
                        ts: new Date(at - 60_000).toISOString(),
                    }),
                    AC.assistantText("The kickoff is written: what done looks like, what is out, what fails it, where it lands.", {
                        cwd: ctx.cwd,
                        ts: new Date(at - 50_000).toISOString(),
                    }),
                ]);
                // kept for step 6, which has the agent end its turn again with the same transcript
                ctx.transcript = transcript;
                await h.rpc("eventpublish", {
                    event: "agent:status",
                    scopes: [`block:${ctx.blockId}`],
                    persist: 1,
                    data: { oref: `block:${ctx.blockId}`, state: "idle", agent: "claude", cwd: ctx.cwd, transcriptpath: transcript, ts: Date.now() },
                });
                // the header's Chat segment: Chat as the chat mode, and the terminal slot back from the Brainstorm view
                await AC.agentPage(
                    h,
                    `const M = await mod("app/view/agents/chatmodestore.ts"); M.selectCellView(${JSON.stringify(ctx.tabId)}, "chat", Date.now()); return true;`
                );
                const layer = await wait(`document.querySelector('[data-agent-chat="${ctx.tabId}"]') != null`);
                const shown = await wait(`${chatCard(ctx.tabId)}?.getAttribute("data-chat-bscard-state") === "waiting"`);
                // the card's entrance spring is over before the frame is taken
                await polishNap(600);
                const card = await h.ev(readCard(ctx.tabId));
                await h.shot("cdp-shots/conductor-kickoff-5.png");
                const before = (await calls()).length;
                const mark = await bsMark(h, ctx, APPROVED);
                const clicked = await h.ev(`(() => {
                    const b = ${chatCard(ctx.tabId)}?.querySelector("[data-chat-bscard-approve]");
                    if (!b) return "missing";
                    if (b.disabled) return "disabled";
                    b.click();
                    return "clicked";
                })()`);
                // the line is read from the terminal's scrollback, which reads with the terminal on screen
                await h.ev(`window.__arcChatMode.set(${JSON.stringify(ctx.tabId)}, "terminal")`);
                const typed = await bsTyped(h, ctx, mark, APPROVED);
                const made = (await calls()).slice(before);
                rec(
                    "5. the Chat card of a settled kickoff reads Hand off; pressing it calls EffortHandoffCommand once, then the terminal gets brainstorm: approved",
                    shown &&
                        card.stage === "review" &&
                        card.approve?.text === "Hand off" &&
                        card.approve.disabled === false &&
                        card.rows.length === 4 &&
                        card.rows.find((r) => r.label === "Done when")?.text === KICKOFF.done &&
                        clicked === "clicked" &&
                        made.length === 1 &&
                        made[0].data?.effortoid === KICKOFF.effort &&
                        made[0].data?.landing === "main" &&
                        typed.ok,
                    { read, layer, shown, card, clicked, made, ...typed.detail }
                );
            });

            await run("6. a kickoff that lands on the initiative branch says so and can hand off", async () => {
                // Step 5 left the agent on its terminal, and the line its Hand off sent ("brainstorm: approved") not yet taken. A
                // pending line reads as the agent writing, so the brainstorm is in its talk phase, and in that phase the header's
                // Brainstorm opens the rail's tab and draws no pane in the center. So the agent takes the line first: it writes
                // a kickoff whose landing is the branch (the second answer to the kickoff's last question) and ends its turn,
                // as bsAgentTook does for the others (that one reads the pane, which a terminal in the center has none of); then
                // the Brainstorm pane is shown again. The header's press is repeated while the page settles the line. Step 5's
                // Hand off spent the kickoff, so this step starts from one that is not handed off
                await unspend();
                bsWrite(ctx, kickoffFile({ ...KICKOFF, landing: "branch" }));
                await h.rpc("eventpublish", {
                    event: "agent:status",
                    scopes: [`block:${ctx.blockId}`],
                    persist: 1,
                    data: { oref: `block:${ctx.blockId}`, state: "idle", agent: "claude", cwd: ctx.cwd, transcriptpath: ctx.transcript, ts: Date.now() },
                });
                let pane = false;
                for (let i = 0; i < 6 && !pane; i++) {
                    pane = await bsShowPane(h);
                    if (!pane) await polishNap(500);
                }
                if (!pane) pane = (await bsShowFile(h, ctx)) == null;
                const landsOn = `(${BAR}?.querySelector('[data-brainstorm-kickoff-row="Lands on"]')?.lastElementChild?.innerText ?? "").replace(/\\s+/g, " ").trim()`;
                const shown = await wait(`${landsOn} === ${JSON.stringify(LANDING_BRANCH)} && ${HANDOFF_BTN}?.disabled === false && ${WORKING} == null`);
                const bar = await read();
                await h.shot("cdp-shots/conductor-kickoff-6.png");
                const want = [
                    { label: "Done when", text: KICKOFF.done },
                    { label: "Not doing", text: KICKOFF.notdoing },
                    { label: "Failed if", text: KICKOFF.failedif },
                    { label: "Lands on", text: LANDING_BRANCH },
                ];
                rec(
                    "6. the same file with landing branch: the Lands on row reads the initiative branch, the line says lands on the initiative branch, Hand off enabled",
                    pane &&
                        shown &&
                        JSON.stringify(bar.rows) === JSON.stringify(want) &&
                        bar.line.endsWith(" · conductor · lands on the initiative branch") &&
                        bar.handoff?.text === "Hand off" &&
                        bar.handoff.disabled === false &&
                        bar.reason === "" &&
                        bar.approveBar === false,
                    { pane, shown, ...bar, want }
                );
            });
            return steps;
        },
        async teardown(h, ctx) {
            const step = async (what, fn) => {
                try {
                    await fn();
                } catch (e) {
                    console.error(`conductor-kickoff teardown: ${what} failed: ${e?.message ?? e}`);
                }
            };
            await step("put the commands back", () => unstubRpc(h));
            await step("stop recording sent lines", () => h.ev(BS_TYPED_REMOVE));
            await bsTeardownAgent(h, ctx, "conductor-kickoff");
        },
    };
    return [kickoff];
}
