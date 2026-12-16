// chat-cache-miss: the line under a Claude turn's reply that says what the turn re-billed for a missed prompt cache
// ("Cache miss: 51k re-billed, 133m idle"), the one arc's mod draws above the prompt in the terminal (cache-core.ts).
// One idle fixture agent over a temp transcript of two turns, the second 133 minutes after the first with nothing read
// from cache. The line shows while the agent is idle, gives its place to the working line and comes back on the spring,
// and goes once a turn that missed nothing ends. Nothing runs.
// kit is scenarios.mjs's RT_KIT (polishWaitFor, polishNap, waveService).

import { appendFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";

const NAME = "chat-cache-miss";
const AGENT_NAME = "cache miss";
const WAIT_MS = 15_000;
const NOTICE = "Cache miss: 51k re-billed, 133m idle";
const REPLY = "I stopped the dev server and nothing is listening on port 3000 now.";
const BASE = Date.now() - 150 * 60_000;

// a reply of one request, with the id and usage Claude Code writes on it (one hour of cache)
function reply(id, text, minute, read, written) {
    const rec = JSON.parse(AC.assistantText(text, { ts: new Date(BASE + minute * 60_000).toISOString() }));
    rec.message.id = id;
    rec.message.model = "claude-opus-5-5";
    rec.message.usage = {
        input_tokens: 0,
        output_tokens: 40,
        cache_read_input_tokens: read,
        cache_creation_input_tokens: written,
        cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: written },
    };
    return JSON.stringify(rec);
}
const prompt = (text, minute) => AC.userText(text, { ts: new Date(BASE + minute * 60_000).toISOString() });

export default function (kit) {
    const { polishWaitFor, polishNap } = kit;
    const { makeTab, closeTabs } = AC.tabFixtures(kit);
    const setState = (h, ctx, state) =>
        AC.setRoster(h, [
            {
                id: ctx.id,
                name: AGENT_NAME,
                project: "fx-chat-cache-miss",
                task: "",
                state,
                ...(state === "working" ? { activity: "Checking", activeMs: 1_000 } : { idleSince: Date.now() - 30_000 }),
                agent: "claude",
                model: "opus",
                blockId: ctx.blockId,
                transcriptPath: ctx.path,
            },
        ]);

    return [
        {
            name: NAME,
            surface: "agent",
            async arrange(h) {
                const ctx = { dir: mkdtempSync(join(tmpdir(), "verify-chat-cache-miss-")) };
                try {
                    ctx.path = AC.writeTranscript(ctx.dir, NAME, [
                        prompt("start the dev server", 0),
                        reply("m1", "It runs on port 3000.", 1, 0, 51_000),
                        prompt("stop dev", 134),
                        reply("m2", REPLY, 134, 0, 51_400),
                    ]);
                    await h.goto("agent");
                    const { tabId, blockId } = await makeTab(h, ctx, { label: AGENT_NAME });
                    ctx.id = tabId;
                    ctx.blockId = blockId;
                    await setState(h, ctx, "idle");
                    await AC.agentPage(h, `const M = await mod("app/view/agents/chatmodestore.ts"); M.setChatMode(${JSON.stringify(tabId)}, "chat"); return true;`);
                    await AC.focusAgent(h, tabId);
                } catch (e) {
                    ctx.arrangeError = String(e?.message ?? e);
                }
                return ctx;
            },
            async assert(h, ctx) {
                const steps = [];
                const rec = (step, ok, detail) => steps.push({ step, ok: ok === true, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
                if (ctx.arrangeError != null) {
                    rec("arrange", false, ctx.arrangeError);
                    return steps;
                }
                const layer = `document.querySelector('[data-agent-chat="${ctx.id}"]')`;
                const miss = `${layer}?.querySelector("[data-chat-cache-miss]")`;
                const read = () =>
                    h.ev(`(() => {
                        const el = ${miss};
                        const prose = [...(${layer}?.querySelectorAll("[data-chat-prose]") ?? [])].pop();
                        const box = ${layer}?.querySelector("[data-chat-dock]");
                        const r = el?.getBoundingClientRect();
                        return {
                            text: el?.textContent ?? null,
                            lines: ${layer}?.querySelectorAll("[data-chat-cache-miss]").length ?? null,
                            style: el?.getAttribute("style") ?? "",
                            height: r ? Math.round(r.height) : null,
                            underReply: r && prose ? Math.round(r.top - prose.getBoundingClientRect().bottom) : null,
                            overBox: r && box ? Math.round(box.getBoundingClientRect().top - r.bottom) : null,
                            working: ${layer}?.querySelector("[data-chat-working]") != null,
                        };
                    })()`);
                // the line's height in each frame until it has rested for 20 of them
                const watch = `new Promise((done) => {
                    const seen = [];
                    let still = 0;
                    const t0 = performance.now();
                    const tick = () => {
                        const el = ${miss};
                        const h = el ? Math.round(el.getBoundingClientRect().height * 10) / 10 : null;
                        still = el && seen[seen.length - 1] === h ? still + 1 : 0;
                        seen.push(h);
                        if (still > 20 || performance.now() - t0 > 5000) done([...new Set(seen.filter((v) => v != null))]);
                        else requestAnimationFrame(tick);
                    };
                    tick();
                })`;

                await polishWaitFor(h, `${miss} != null`, WAIT_MS);
                await polishNap(800);
                const first = await read();
                await h.shot("cdp-shots/chat-cache-miss-1-idle.png");
                rec(
                    "1. the idle agent's last reply has the miss on one line under it, over the box",
                    first.text === NOTICE && first.lines === 1 && first.style === "" && first.underReply >= 0 && first.overBox >= 0 && !first.working,
                    first
                );

                await setState(h, ctx, "working");
                await polishWaitFor(h, `${miss} == null && ${layer}?.querySelector("[data-chat-working]") != null`, WAIT_MS);
                await polishNap(600);
                const working = await read();
                rec("2. the next turn's working line takes its place", working.text === null && working.working, working);

                const watching = h.ev(watch);
                await setState(h, ctx, "idle");
                const heights = await watching;
                const back = await read();
                rec(
                    "3. it opens on the spring when the turn ends, not in one frame, and rests with no inline style",
                    heights.length >= 4 && back.text === NOTICE && back.style === "" && back.height === first.height,
                    { heights, back }
                );

                // two state changes cut short: the end state is the slow one's
                await setState(h, ctx, "working");
                await polishNap(60);
                await setState(h, ctx, "idle");
                await polishNap(60);
                await setState(h, ctx, "working");
                await polishNap(60);
                await setState(h, ctx, "idle");
                await polishWaitFor(h, `${miss} != null && ${layer}?.querySelector("[data-chat-working]") == null`, WAIT_MS);
                await polishNap(1_000);
                const cut = await read();
                rec(
                    "4. changes cut short leave one line at its full height",
                    cut.text === NOTICE && cut.lines === 1 && cut.style === "" && cut.height === first.height && !cut.working,
                    cut
                );

                // the same for the working line, which shares the motion
                await setState(h, ctx, "working");
                await polishWaitFor(h, `${miss} == null`, WAIT_MS);
                await polishNap(600);
                await setState(h, ctx, "idle");
                await polishNap(60);
                await setState(h, ctx, "working");
                await polishWaitFor(h, `${miss} == null && ${layer}?.querySelector("[data-chat-working]") != null`, WAIT_MS);
                await polishNap(1_000);
                const line = await h.ev(`(() => { const all = ${layer}.querySelectorAll("[data-chat-working]"); return { lines: all.length, style: all[0]?.getAttribute("style") ?? "", height: Math.round(all[0]?.getBoundingClientRect().height ?? 0) }; })()`);
                rec("4b. a working line wanted again while it folds comes back whole", line.lines === 1 && line.style === "" && line.height >= 16, line);
                await setState(h, ctx, "idle");
                await polishWaitFor(h, `${miss} != null`, WAIT_MS);

                appendFileSync(ctx.path, `${prompt("thanks", 135)}\n${reply("m3", "Anything else?", 135, 51_400, 200)}\n`);
                await polishWaitFor(h, `${layer}?.textContent.includes("Anything else?") && ${miss} == null`, WAIT_MS);
                const gone = await read();
                await h.shot("cdp-shots/chat-cache-miss-5-gone.png");
                rec("5. a turn that missed nothing has no line", gone.text === null, gone);
                return steps;
            },
            async teardown(h, ctx) {
                for (const fn of [
                    () => AC.restoreRoster(h),
                    () => AC.agentPage(h, `globalStore.set(agentsModel().focusIdAtom, undefined); return true;`),
                    () => closeTabs(h, ctx),
                    () => rmSync(ctx.dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 }),
                    () => h.goto("cockpit"),
                ]) {
                    try {
                        await fn();
                    } catch (e) {
                        console.error(`${NAME} teardown: ${e?.message ?? e}`);
                    }
                }
            },
        },
    ];
}
