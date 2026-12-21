// chat-peer-messages: an agent's talk with another Claude session (SendMessage; another agent or a chat in Claude Desktop)
// in Chat (frontend/app/view/agents/transcriptprojection.ts agentMessage / sentMessage, narrationtimeline.tsx
// PeerMessageRow). One fixture Claude agent over a real tab, whose transcript (a temp file) holds a message it sent, the
// reply that came in mid-turn (a queued attachment), the idle notice and a second reply that reached it idle (meta user
// records), and a send that was refused. Chat draws each message as a row with its text shown and who it came from or went
// to, without the " [ref]" a listing adds; the idle notice and the old folded "Task" card do not draw. Nothing runs and
// nothing is written into ~/.claude/projects.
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
        AC.assistantText("The lead is gone, so I stop here.", at(4.5 * 60_000)),
    ]);
}

const layerOf = (id) => `document.querySelector('[data-agent-chat="${id}"]')`;

// the message rows Chat drew, in order: direction, head line, text, and whether a "Task" card or the idle notice drew too
const seen = (id) => `(() => {
    const layer = ${layerOf(id)};
    const text = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();
    const rows = [...(layer?.querySelectorAll("[data-peer-message]") ?? [])].map((r) => ({
        dir: r.getAttribute("data-peer-message"),
        // its words are flex items with a gap between them, so no space stands in the text itself
        head: [...(r.querySelector(".leading-5")?.children ?? [])].map(text).join(" "),
        body: text(r.querySelector(".agent-md")),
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
                    const loaded = await polishWaitFor(h, `(${seen(ctx.id)}).rows.length >= 4`, WAIT_MS);
                    await h.ev(`${layerOf(ctx.id)}?.querySelector("[data-peer-message]")?.scrollIntoView({ block: "start" })`);
                    await polishNap(500);
                    const got = (await h.ev(seen(ctx.id))) ?? { rows: [] };
                    await h.shot(`cdp-shots/${NAME}.png`);
                    const [sent, reply, second, refused] = got.rows;

                    const c = checks();
                    c.is("four message rows drew", loaded, got.rows.length);
                    c.eq("their directions", got.rows.map((r) => r.dir), ["out", "in", "in", "out"]);
                    c.eq("the sent one names where it went, without its [ref]", sent?.head, `Sent to ${DESKTOP}`);
                    c.eq("the sent one shows its text", sent?.body, PING);
                    c.eq("the reply names who sent it", reply?.head, `Message from ${DESKTOP}`);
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
