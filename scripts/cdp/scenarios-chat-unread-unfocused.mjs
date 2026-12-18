// chat-unread-unfocused: a Chat read at its end keeps its place when turns end while arcterm's window has no focus.
// One fixture Claude agent over a real tab, shown in Chat at the end of a transcript (a temp file) of six long turns.
// With the window's focus off (atoms.documentHasFocus), the agent finishes turns (a turn appended to the transcript, the
// roster's state working -> idle). A: the focus comes back on the same agent. B: the person comes back by way of another
// view (another surface, the focus back, the agent on screen again). Each passes when the view is still at the end
// with no "new turns" rule over an earlier turn. C: turns that end while the agent is off screen (your question, then a
// background task's wake) still bring Chat back at the first of them, the rule below the pinned prompt's band, not
// under it. Chat never opens above your last message, so two questions of yours would leave only the last one under the
// rule. Nothing runs and nothing is written into ~/.claude/projects.
// kit is scenarios.mjs's RT_KIT (waveService, polishWaitFor, polishNap).

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";
import { waitDrawn } from "./drawn.mjs";

const NAME = "chat-unread-unfocused";
const AGENT_NAME = "unread unfocused";
const SESSION = "unfocused";
const TURNS = 6;
const PARAGRAPHS = 40; // per reply: taller than the view
const WAIT_MS = 15_000;

const layerOf = (id) => `document.querySelector('[data-agent-chat="${id}"]')`;

// what waitDrawn holds still on (it must not throw): the geometry seen() then reads, the scroller's scrollTop, the rule's
// and the pinned prompt's band's place
const stillOf = (id) => `(() => {
    const layer = ${layerOf(id)};
    const at = (el) => {
        const b = el?.getBoundingClientRect();
        return b == null ? null : [b.top, b.bottom];
    };
    return {
        top: layer?.querySelector("[data-chat-scroller]")?.scrollTop ?? null,
        rule: at(layer?.querySelector("[data-chat-unread-rule]")),
        band: at(layer?.querySelector("[data-chat-conversation] > [data-pinned-prompt] > *")),
    };
})()`;

const seen = (id) => `(async () => {
    ${AC.PAGE_LIB}
    const U = await mod("app/view/agents/unreadagentsstore.ts");
    const layer = ${layerOf(id)};
    const scroller = layer?.querySelector("[data-chat-scroller]");
    const rule = layer?.querySelector("[data-chat-unread-rule]");
    const band = layer?.querySelector("[data-chat-conversation] > [data-pinned-prompt] > *");
    const s = scroller?.getBoundingClientRect();
    return {
        count: globalStore.get(U.unreadAgentsAtom).get(${JSON.stringify(id)}) ?? 0,
        items: layer?.querySelectorAll("[data-chat-item]").length ?? 0,
        rule: rule != null ? Number(rule.getAttribute("data-chat-unread-rule")) : null,
        bandBottom: band != null && s != null ? Math.round(band.getBoundingClientRect().bottom - s.top) : null,
        ruleTop: rule != null && s != null ? Math.round(rule.getBoundingClientRect().top - s.top) : null,
        below: scroller != null ? Math.round(scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight) : null,
        atEnd: scroller != null && scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 24,
    };
})()`;

// a turn's lines: your question and the reply, or, for a turn in `wakes`, a finished background task's notification and the
// reply it woke (a wake is a turn Chat can count under its rule after your last question; a second question of yours
// would bound the turns since your last, unreadturns.ts sinceYourLast)
function turnLines(dir, t, wakes) {
    const at = { cwd: dir, ts: new Date(Date.now() - (100 - t) * 60_000).toISOString() };
    const body = Array.from({ length: PARAGRAPHS }, (_, p) => `Turn ${t}, point ${p + 1}: one line of the reply.`);
    return [
        wakes.has(t)
            ? AC.taskNotification({ taskId: `task${t}`, toolUseId: `toolu_${t}`, summary: `Part ${t} is built`, ...at })
            : AC.userText(`Question ${t}: walk me through part ${t}.`, at),
        AC.assistantText([...body, `End of turn ${t}.`].join("\n\n"), at),
    ];
}

function writeTurns(dir, upTo, wakes = new Set()) {
    const lines = [];
    for (let t = 1; t <= upTo; t++) {
        lines.push(...turnLines(dir, t, wakes));
    }
    return AC.writeTranscript(dir, SESSION, lines);
}

export default function (kit) {
    const { polishWaitFor, polishNap } = kit;
    const { makeTab, closeTabs } = AC.tabFixtures(kit);

    const roster = (ctx, state) => [
        {
            id: ctx.id,
            name: AGENT_NAME,
            project: "fx-chat-unread-unfocused",
            task: "",
            state,
            agent: "claude",
            model: "opus",
            activeMs: 60_000,
            blockId: ctx.blockId,
            transcriptPath: ctx.path,
        },
    ];
    const setFocus = (h, has) =>
        AC.agentPage(h, `const G = await mod("app/store/global.ts"); globalStore.set(G.atoms.documentHasFocus, ${has}); return true;`);

    return [
        {
            name: NAME,
            surface: "agent",
            async arrange(h) {
                // wakes: the numbers of the turns a background task started (step C), every other turn is a question of yours
                const ctx = { dir: mkdtempSync(join(tmpdir(), "verify-chat-unread-unfocused-")), turns: TURNS, wakes: new Set() };
                try {
                    ctx.path = writeTurns(ctx.dir, TURNS);
                    await h.goto("agent");
                    const { tabId, blockId } = await makeTab(h, ctx, { label: AGENT_NAME });
                    ctx.id = tabId;
                    ctx.blockId = blockId;
                    await AC.setRoster(h, roster(ctx, "working"));
                    await h.cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
                    await h.ev('window.dispatchEvent(new Event("focus"))');
                    await AC.agentPage(
                        h,
                        `const U = await mod("app/view/agents/unreadagentsstore.ts");
                        const M = await mod("app/view/agents/chatmodestore.ts");
                        M.setChatMode(${JSON.stringify(tabId)}, "chat");
                        const next = new Map(globalStore.get(U.unreadAgentsAtom));
                        next.delete(${JSON.stringify(tabId)});
                        globalStore.set(U.unreadAgentsAtom, next);
                        return true;`
                    );
                    await AC.focusAgent(h, tabId);
                } catch (e) {
                    ctx.arrangeError = String(e?.message ?? e);
                }
                return ctx;
            },
            async assert(h, ctx) {
                const steps = [];
                const rec = (step, ok, detail) =>
                    steps.push({ step, ok: ok === true, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
                if (ctx.arrangeError != null) {
                    rec(`${NAME}: arrange`, false, ctx.arrangeError);
                    return steps;
                }
                const id = ctx.id;
                const until = (cond) => polishWaitFor(h, `(async () => ((s) => ${cond})(await ${seen(id)}))()`, WAIT_MS);
                const run = async (name, fn) => {
                    try {
                        await fn(name);
                    } catch (e) {
                        rec(name, false, `the step threw: ${String(e?.message ?? e)}`);
                    }
                };
                // one turn ends with the window unfocused: the transcript grows by a turn, then the agent goes idle
                const finishTurn = async () => {
                    const before = (await h.ev(seen(id))).items;
                    await AC.setRoster(h, roster(ctx, "working"));
                    await polishNap(300);
                    ctx.turns += 1;
                    writeTurns(ctx.dir, ctx.turns, ctx.wakes);
                    await until(`s.items > ${before}`);
                    await polishNap(300);
                    await AC.setRoster(h, roster(ctx, "idle"));
                    await polishNap(400);
                };

                await run("0. at the end, focused", async (name) => {
                    await until(`s.items > 0 && s.atEnd`);
                    const s = await h.ev(seen(id));
                    rec(`${name}: Chat shows the agent at the end of its conversation, nothing unread`, s.atEnd && s.count === 0 && s.rule == null, s);
                });

                await run("A. focus back on the same agent", async (name) => {
                    await setFocus(h, false);
                    await finishTurn();
                    const blurred = await h.ev(seen(id));
                    await setFocus(h, true);
                    await polishNap(800);
                    await waitDrawn(h, layerOf(id), stillOf(id));
                    const s = await h.ev(seen(id));
                    await h.shot("cdp-shots/chat-unread-unfocused-a.png");
                    rec(
                        `${name}: a turn ends unfocused (count ${blurred.count}, at end ${blurred.atEnd}); the focus back, the view is still at the end and the turn read`,
                        blurred.atEnd && s.atEnd && s.rule == null && s.count === 0,
                        { blurred, after: s }
                    );
                });

                await run("B. back by way of another view", async (name) => {
                    await setFocus(h, false);
                    await finishTurn();
                    await finishTurn();
                    const blurred = await h.ev(seen(id));
                    // the person comes back and clicks elsewhere first: the agent leaves the screen, the window gets the focus
                    await h.goto("cockpit");
                    await polishNap(300);
                    await setFocus(h, true);
                    await polishNap(300);
                    await h.goto("agent");
                    await AC.focusAgent(h, id);
                    await polishNap(1200);
                    await waitDrawn(h, layerOf(id), stillOf(id));
                    const s = await h.ev(seen(id));
                    await h.shot("cdp-shots/chat-unread-unfocused-b.png");
                    rec(
                        `${name}: two turns end unfocused (count ${blurred.count}, at end ${blurred.atEnd}); back on the agent, the view is still at the end, no rule over an earlier turn`,
                        blurred.atEnd && s.atEnd && s.rule == null,
                        { blurred, after: s }
                    );
                });
                await run("C. turns that end off screen", async (name) => {
                    await until(`s.count === 0`);
                    // the agent leaves the screen with its Chat at the end, then two turns end while it is away: a question of
                    // yours and then a background wake. Chat never opens above your last message (sinceYourLast), so a
                    // second question would leave only the last turn under the rule; the wake leaves both under it
                    await h.goto("cockpit");
                    await polishNap(300);
                    await AC.setRoster(h, roster(ctx, "working"));
                    await polishNap(300);
                    for (let i = 0; i < 2; i++) {
                        ctx.turns += 1;
                        if (i === 1) {
                            ctx.wakes.add(ctx.turns);
                        }
                        writeTurns(ctx.dir, ctx.turns, ctx.wakes);
                        await polishNap(600);
                        await AC.setRoster(h, roster(ctx, "idle"));
                        await polishNap(400);
                        if (i === 0) {
                            await AC.setRoster(h, roster(ctx, "working"));
                            await polishNap(300);
                        }
                    }
                    const away = await h.ev(seen(id));
                    await h.goto("agent");
                    await AC.focusAgent(h, id);
                    await until(`s.rule != null`);
                    await polishNap(600);
                    await waitDrawn(h, layerOf(id), stillOf(id));
                    const s = { ...(await h.ev(seen(id))), away };
                    await h.shot("cdp-shots/chat-unread-unfocused-c.png");
                    rec(
                        `${name}: back on the agent, Chat opens at the first of the 2 turns that ended while it was away (your question, then the background wake), the rule in view below the pinned prompt's band`,
                        s.rule === 2 && !s.atEnd && s.ruleTop != null && s.ruleTop >= (s.bandBottom ?? 0) && s.ruleTop <= (s.bandBottom ?? 0) + 40,
                        s
                    );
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
                await step("focus back", () => setFocus(h, true));
                await step("end the focus emulation", () => h.cdp("Emulation.setFocusEmulationEnabled", { enabled: false }));
                await step("restore the roster", () => AC.restoreRoster(h));
                await step("drop the focus", () => AC.agentPage(h, `globalStore.set(agentsModel().focusIdAtom, undefined); return true;`));
                await step("close the fixture tab", () => closeTabs(h, ctx));
                await step("remove the fixture transcript", () => rmSync(ctx.dir, { recursive: true, force: true }));
                await step("go home", () => h.goto("cockpit"));
            },
        },
    ];
}
