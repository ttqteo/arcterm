// chat-peer-messages: an agent's talk with other agents in Chat, by SendMessage (another agent, or a chat in Claude
// Desktop; frontend/app/view/agents/transcriptprojection.ts agentMessage / sentMessage, agentmessagecard.tsx
// PeerMessageRow) and by `wsh agents send --wait` (chatagentsendcard.tsx): one look, with a tag for where the other is.
// One fixture Claude agent over a real tab, whose transcript (a temp file) holds a message it sent, the reply that came
// in mid-turn (a queued attachment), the idle notice and a second reply that reached it idle (meta user records), a send
// that was refused, an answer sent to the reply's own address, a message to an agent open in arcterm, and the same agent
// asked over `wsh agents`. Chat draws each message with its text shown and who it came from or went to, without the
// " [ref]" a listing adds; the idle notice and the old folded "Task" card do not draw. Nothing runs and nothing is
// written into ~/.claude/projects.
// kit is scenarios.mjs's RT_KIT (polishWaitFor, polishNap, waveService).

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";
import { checks } from "./checks.mjs";

const NAME = "chat-peer-messages";
const AGENT_NAME = "peer talk";
const SESSION = "chat-peer-messages";
const WAIT_MS = 15_000;
const DESKTOP = "Mục 12.23 PREREG_EVOPOV";
const PING = 'Test ping from arcterm: please reply "pong".';
const SECOND = "pong (second time, sent with SendMessage)";
const PIPE = "uds:\\\\.\\pipe\\LOCAL\\cc-msg-fx";
// an agent open in arcterm: a row of the fixture roster, with no terminal behind it
const OPEN_ID = "feedc0de-1111-4a4a-8b8b-000000000001";
const OPEN_NAME = "rule H review";

// what Claude Code writes for a message from another session: queued mid-turn as an attachment, or, when it reaches the
// session idle, as a meta user record; both carry the same origin
const origin = (body) => ({ kind: "peer", from: "uds:\\\\.\\pipe\\LOCAL\\cc-msg-fx", name: DESKTOP, body, fromMode: "prompting" });
const wrapped = (body) =>
    `<cross-session-message from="uds:\\\\.\\pipe\\LOCAL\\cc-msg-fx" from-name="${DESKTOP}">\n${body}\n</cross-session-message>`;

function writeFixture(dir) {
    const at = (agoMs) => ({ cwd: dir, ts: new Date(Date.now() - agoMs).toISOString() });
    const raw = (agoMs, rec) => JSON.stringify({ cwd: dir, sessionId: SESSION, timestamp: at(agoMs).ts, ...rec });
    return AC.writeTranscript(dir, SESSION, [
        AC.userText("Ping the Desktop chat and ask it to reply.", at(10 * 60_000)),
        AC.toolUse("toolu_send1", "SendMessage", { to: `${DESKTOP} [60266c]`, message: PING, summary: "ping" }, at(9.9 * 60_000)),
        AC.toolResult("toolu_send1", '{"success":true}', at(9.8 * 60_000)),
        AC.assistantText("Sent. Waiting for its reply.", at(9.7 * 60_000)),
        raw(9.5 * 60_000, {
            type: "attachment",
            attachment: { type: "queued_command", commandMode: "prompt", prompt: wrapped("pong"), origin: origin("pong") },
        }),
        AC.assistantText("It answered pong.", at(9.4 * 60_000)),
        raw(5 * 60_000, {
            type: "user",
            isMeta: true,
            message: { role: "user", content: `[Cross-session idle notice] "${DESKTOP}" is idle now.` },
        }),
        raw(4.9 * 60_000, {
            type: "user",
            isMeta: true,
            origin: origin(SECOND),
            message: { role: "user", content: `Another Claude session sent a message:\n${wrapped(SECOND)}\n\nThis came from another Claude session.` },
        }),
        AC.assistantText("Got the second pong. Telling the lead.", at(4.8 * 60_000)),
        AC.toolUse("toolu_send2", "SendMessage", { to: "lead", message: "Desktop answered twice." }, at(4.7 * 60_000)),
        AC.toolResult("toolu_send2", "No agent named lead is listed.", { ...at(4.6 * 60_000), isError: true }),
        AC.assistantText("The lead is gone. Thanking Desktop.", at(4.5 * 60_000)),
        AC.toolUse("toolu_send3", "SendMessage", { to: PIPE, message: "Thanks, all done." }, at(4.4 * 60_000)),
        AC.toolResult("toolu_send3", '{"success":true}', at(4.3 * 60_000)),
        AC.assistantText("Now the reviewer.", at(4.2 * 60_000)),
        AC.toolUse("toolu_send4", "SendMessage", { to: `${OPEN_NAME} [40fdea]`, message: "Please leave the draft alone." }, at(4.1 * 60_000)),
        AC.toolResult("toolu_send4", '{"success":true}', at(4 * 60_000)),
        AC.assistantText("And one question it must answer.", at(3.9 * 60_000)),
        AC.toolUse("toolu_ask", "Bash", { command: 'wsh agents send feedc0de "Are the numbers ready?" --wait' }, at(3.8 * 60_000)),
        AC.toolResult(
            "toolu_ask",
            "sent to feedc0de: it started a turn\nread the answer with: wsh agents read feedc0de\nThe numbers are ready.\nNothing else is open.",
            at(3.7 * 60_000)
        ),
        AC.assistantText("All answered, so I stop here.", at(3.6 * 60_000)),
    ]);
}

const layerOf = (id) => `document.querySelector('[data-agent-chat="${id}"]')`;

// the message rows Chat drew, in order: direction, head line, text, and whether a "Task" card or the idle notice drew too
const seen = (id) => `(() => {
    const layer = ${layerOf(id)};
    const text = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();
    const rows = [...(layer?.querySelectorAll("[data-agent-message]") ?? [])].map((r) => ({
        kind: r.getAttribute("data-agent-message"),
        place: r.getAttribute("data-agent-place"),
        // its words are flex items with a gap between them, so no space stands in the text itself
        head: [...(r.querySelector("[data-agent-message-head]")?.children ?? [])].map(text).join(" "),
        body: text(r.querySelector(".agent-md")),
        badge: r.querySelector("[data-ref-state]")?.getAttribute("data-ref-state") ?? null,
        rail: getComputedStyle(r.querySelector(".agent-md")?.parentElement ?? r).borderLeftColor,
    }));
    return {
        rows,
        taskCards: layer?.querySelectorAll("[data-task-notification]").length ?? -1,
        idleNotice: text(layer).includes("Cross-session idle notice"),
    };
})()`;

export default function (kit) {
    const { polishWaitFor, polishNap } = kit;
    const { makeTab, closeTabs } = AC.tabFixtures(kit);

    const roster = (ctx) => [
        {
            id: ctx.id,
            name: AGENT_NAME,
            project: "fx-chat-peer-messages",
            task: "",
            state: "idle",
            idleSince: Date.now() - 30_000,
            agent: "claude",
            model: "opus",
            blockId: ctx.blockId,
            transcriptPath: ctx.path,
        },
        {
            id: OPEN_ID,
            name: OPEN_NAME,
            project: "fx-chat-peer-messages",
            task: "",
            state: "working",
            agent: "claude",
            model: "opus",
        },
    ];

    return [
        {
            name: NAME,
            surface: "agent",
            async arrange(h) {
                const ctx = { dir: mkdtempSync(join(tmpdir(), "verify-chat-peer-messages-")) };
                try {
                    ctx.path = writeFixture(ctx.dir);
                    await h.goto("agent");
                    const { tabId, blockId } = await makeTab(h, ctx, { label: AGENT_NAME });
                    ctx.id = tabId;
                    ctx.blockId = blockId;
                    await AC.setRoster(h, roster(ctx));
                    await AC.agentPage(h, `const M = await mod("app/view/agents/chatmodestore.ts"); M.setChatMode(${JSON.stringify(tabId)}, "chat"); return true;`);
                    await AC.focusAgent(h, tabId);
                } catch (e) {
                    ctx.arrangeError = String(e?.message ?? e);
                }
                return ctx;
            },
            async assert(h, ctx) {
                const steps = [];
                // ok is a boolean, or a checks() list (checks.mjs): its verdict, and its named conditions for the report
                const rec = (step, ok, detail) => {
                    const c = typeof ok === "object" && ok != null ? ok : null;
                    steps.push({
                        step,
                        ok: c ? c.ok : ok === true,
                        detail: typeof detail === "string" ? detail : JSON.stringify(detail),
                        ...(c ? { checks: c.list } : {}),
                    });
                };
                if (ctx.arrangeError != null) {
                    rec(`${NAME}: arrange`, false, ctx.arrangeError);
                    return steps;
                }
                try {
                    const loaded = await polishWaitFor(h, `(${seen(ctx.id)}).rows.length >= 8`, WAIT_MS);
                    await h.ev(`${layerOf(ctx.id)}?.querySelector("[data-agent-message]")?.scrollIntoView({ block: "start" })`);
                    await polishNap(500);
                    const got = (await h.ev(seen(ctx.id))) ?? { rows: [] };
                    await h.shot(`cdp-shots/${NAME}.png`);
                    await h.ev(`[...(${layerOf(ctx.id)}?.querySelectorAll("[data-agent-message]") ?? [])].at(-1)?.scrollIntoView({ block: "end" })`);
                    await polishNap(500);
                    await h.shot(`cdp-shots/${NAME}-open.png`);
                    const [sent, reply, second, refused, thanks, open, ask, answer] = got.rows;

                    const c = checks();
                    c.is("eight messages drew", loaded, got.rows.length);
                    c.eq("their kinds", got.rows.map((r) => r.kind), ["sent", "received", "received", "sent", "sent", "sent", "sent", "answer"]);
                    c.eq("the sent one names where it went, without its [ref]", sent?.head, `Sent to ${DESKTOP} not found in arcterm`);
                    c.eq("the sent one shows its text", sent?.body, PING);
                    c.eq("the reply names who sent it", reply?.head, `Message from ${DESKTOP} not found in arcterm`);
                    c.eq("the reply shows its text", reply?.body, "pong");
                    rec(`${NAME}: 1. a message the agent sent and the reply that came in mid-turn draw as rows with their text`, c, got.rows);

                    const c2 = checks();
                    c2.eq("the reply that reached it idle shows its text", second?.body, SECOND);
                    c2.is("the idle notice does not draw", got.idleNotice === false, got.idleNotice);
                    c2.eq("no folded Task card", got.taskCards, 0);
                    rec(`${NAME}: 2. a message that reached the agent idle draws, the idle notice beside it does not, and no Task card stands in for a message`, c2, got);

                    const c3 = checks();
                    c3.eq("a refused send says Not sent", refused?.head, "Sent to lead Not sent");
                    c3.eq("and keeps its text", refused?.body, "Desktop answered twice.");
                    rec(`${NAME}: 3. a send that was refused says Not sent`, c3, refused);

                    const c4 = checks();
                    c4.eq("one sent to an address shows the name of who wrote from it", thanks?.head, `Sent to ${DESKTOP} not found in arcterm`);
                    c4.eq("one to an open agent says so", open?.head, `Sent to ${OPEN_NAME} in arcterm`);
                    c4.eq("and names it by its badge", open?.badge, "resolved");
                    rec(`${NAME}: 4. a message says whether the other agent is in arcterm`, c4, [thanks, open]);

                    const c5 = checks();
                    c5.eq("the wsh message", [ask?.head, ask?.body, ask?.place], [`Sent to ${OPEN_NAME} in arcterm started a turn`, "Are the numbers ready?", "arcterm"]);
                    c5.eq("its answer", [answer?.head, answer?.body, answer?.place], [`Answer from ${OPEN_NAME} in arcterm`, "The numbers are ready. Nothing else is open.", "arcterm"]);
                    c5.eq("one colour for every message", [...new Set(got.rows.map((r) => r.rail))].length, 1);
                    rec(`${NAME}: 5. a message by wsh agents and its answer have the same look as one by SendMessage`, c5, [ask, answer]);
                } catch (e) {
                    rec(`${NAME}: the scenario threw`, false, String(e?.stack ?? e));
                }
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
                await step("restore the roster", () => AC.restoreRoster(h));
                await step("drop the focus", () => AC.agentPage(h, `globalStore.set(agentsModel().focusIdAtom, undefined); return true;`));
                await step("close the fixture tab", () => closeTabs(h, ctx));
                await step("remove the fixture transcript", () => rmSync(ctx.dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 }));
                await step("go home", () => h.goto("cockpit"));
            },
        },
    ];
}
