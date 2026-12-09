// The memory lint card is gone from Chat (docs/superpowers/specs/2026-12-09-memory-lint-one-place-design.md), one scenario:
//
//   chat-memlint-gone: an older arc mod wrote a notice at a session's start inside arcterm that the model never read (a system
//     record, `[arc memory lint] <dir>` and a `- <problem>` line each), and Chat drew it as a card. The notice is still in old
//     transcripts and a resumed session keeps it, so the transcript projection skips it: Chat draws the replies around it and no
//     memory lint card or row, and none of the notice's words. The lint now lives in Setup's Memory tab (setup-memory-lint).
//
// One fixture Claude agent over a real tab, a fixture roster row for it (the page's dev mock roster) and a fixture transcript, as
// scenarios-chat-quote-command.mjs makes them; kit holds scenarios.mjs's helpers. The transcript holds one raw system notice
// (scripts/cdp has no helper for them) between two replies. Nothing is mocked: the notice is the only thing the step reads
// against, and the replies on both sides of it prove Chat drew the transcript it sits in.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";

const WAIT_MS = 15000;
const MODE_KEY = "agent.chatmode";
const TAG = "chat-memlint-gone";

// the memory dir as the mod spelled it: spaces and backslashes
const DIR = "C:\\Users\\fixture user\\.claude\\projects\\C--verify-memlint\\memory";
// what lintMemory found: one single-line string a problem
const PROBLEMS = [
    "old-note.md is not in MEMORY.md",
    "MEMORY.md names gone-note.md, which is not in the memory dir",
    "project_plan.md names `task build:old`, which Taskfile.yml no longer has",
];
const FIRST = "First reply, before the lint notice.";
const SECOND = "Second reply, after the lint notice.";

// the notice an older memlint-core.ts wrote: the dir on the first line, a `- ` line a problem
const noticeText = (dir, problems) => `[arc memory lint] ${dir}\n${problems.map((p) => `- ${p}`).join("\n")}`;
// the record Claude Code stored a mod's $.session.append({ type: "system" }) notice as (the /btw notice's shape)
const systemRecord = (content, o) =>
    JSON.stringify({
        type: "system",
        subtype: "informational",
        level: "info",
        isMeta: false,
        content,
        timestamp: o.ts,
        cwd: o.cwd,
        sessionId: JSON.parse(AC.userText("x", o)).sessionId,
    });

// --- page expressions -----------------------------------------------------------------------------------------------------

const layerOf = (id) => `document.querySelector('[data-agent-chat="${id}"]')`;
const textOf = (id) => `(${layerOf(id)}?.textContent ?? "")`;

export default function (kit) {
    const { waveService, polishWaitFor, polishNap, ahReload, GRID_KEY, GRID_EMPTY } = kit;
    const { makeTab, closeTabs } = AC.tabFixtures({ waveService });

    async function shot(h, name) {
        try {
            await h.shot(`cdp-shots/${name}.png`);
        } catch (e) {
            console.error(`${name}: the shot failed: ${e?.message ?? e}`);
        }
    }
    // the Agent surface on this agent, its Chat showing
    async function showChat(h, id) {
        await AC.focusAgent(h, id);
        await h.ev(`(() => { if (window.__arcChatMode?.get(${JSON.stringify(id)}) !== "chat") window.__arcChatMode?.set(${JSON.stringify(id)}, "chat"); return true; })()`);
        return polishWaitFor(h, `!!${layerOf(id)}`, WAIT_MS);
    }

    // --- the fixture agent ------------------------------------------------------------------------------------------------

    // The transcript is written, the grid reset (a clean Agent surface), the page reloaded, and one Claude agent made over a real
    // tab with a roster row pointing at the transcript.
    async function arrangeFixture(h) {
        const ctx = { dir: mkdtempSync(join(tmpdir(), `verify-${TAG}-`)), prev: {} };
        let at = "reading the keys";
        try {
            ctx.prev[GRID_KEY] = await h.ev(`localStorage.getItem(${JSON.stringify(GRID_KEY)})`);
            ctx.prev[MODE_KEY] = await h.ev(`localStorage.getItem(${JSON.stringify(MODE_KEY)})`);
            at = "writing the transcript";
            const o = (sec) => ({ cwd: ctx.dir, ts: new Date(Date.now() - 600_000 + sec * 1000).toISOString() });
            ctx.transcript = AC.writeTranscript(ctx.dir, TAG, [
                AC.userText("go on", o(0)),
                AC.assistantText(FIRST, o(3)),
                systemRecord(noticeText(DIR, PROBLEMS), o(6)),
                AC.assistantText(SECOND, o(9)),
            ]);
            at = "resetting the grid";
            await h.ev(`localStorage.setItem(${JSON.stringify(GRID_KEY)}, ${JSON.stringify(JSON.stringify(GRID_EMPTY))})`);
            await h.ev(`localStorage.removeItem(${JSON.stringify(MODE_KEY)})`);
            if (!(await ahReload(h))) throw new Error("the page did not come back after the reload");
            // no suggested replies over the box: nothing asks a model
            await h.ev(`(() => { window.__chatSuggestFake = () => []; return true; })()`);
            await h.goto("agent");
            at = "making the tab";
            ctx.tab = await makeTab(h, ctx, { label: "chat memlint gone" });
            at = "setting the roster";
            await AC.setRoster(h, [
                {
                    project: `verify-${TAG}`,
                    task: "",
                    agent: "claude",
                    model: "opus",
                    state: "idle",
                    idleSince: Date.now() - 60_000,
                    id: ctx.tab.tabId,
                    name: "chat memlint gone",
                    blockId: ctx.tab.blockId,
                    transcriptPath: ctx.transcript,
                },
            ]);
        } catch (e) {
            ctx.arrangeError = `${at}: ${String(e?.message ?? e)}`;
        }
        return ctx;
    }

    async function teardownFixture(h, ctx) {
        const step = async (what, fn) => {
            try {
                await fn();
            } catch (e) {
                console.error(`${TAG} teardown: ${what} failed: ${e?.message ?? e}`);
            }
        };
        await step("remove the probe", () => h.ev(`(() => { delete window.__chatSuggestFake; return true; })()`));
        await step("restore the roster", () => AC.restoreRoster(h));
        await step("close the fixture tab", () => closeTabs(h, ctx));
        await step("restore the grid and the chat mode", () =>
            h.ev(`(() => {
                for (const [k, v] of Object.entries(${JSON.stringify(ctx.prev ?? {})})) {
                    if (v == null) localStorage.removeItem(k);
                    else localStorage.setItem(k, v);
                }
                return true;
            })()`)
        );
        await step("reload onto the live roster", () => ahReload(h));
        if (ctx.dir) await step(`remove ${ctx.dir}`, () => rmSync(ctx.dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 }));
        await step("go home", () => h.goto("cockpit"));
    }

    // a step that throws is a failed step, not the end of the run
    function stepRunner(steps) {
        const rec = (step, ok, detail) => steps.push({ step, ok: ok === true, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
        const run = async (name, fn) => {
            try {
                await fn(name);
            } catch (e) {
                rec(name, false, `the step threw: ${String(e?.message ?? e)}`);
            }
        };
        return { rec, run };
    }

    // --- chat-memlint-gone ------------------------------------------------------------------------------------------------

    const memlintGone = {
        name: TAG,
        surface: "agent",
        arrange: (h) => arrangeFixture(h),

        async assert(h, ctx) {
            const steps = [];
            if (ctx.arrangeError != null) {
                steps.push({ step: "0. the fixture agent and its transcript", ok: false, detail: ctx.arrangeError });
                return steps;
            }
            const { rec, run } = stepRunner(steps);
            const A = ctx.tab.tabId;
            await h.cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
            const up = await showChat(h, A);

            // 1. both replies are drawn; the notice between them is not
            await run("1. Chat draws both replies around an old memory lint notice and no memory lint card or row", async (name) => {
                const drawn = await polishWaitFor(h, `${textOf(A)}.includes(${JSON.stringify(FIRST)}) && ${textOf(A)}.includes(${JSON.stringify(SECOND)})`, WAIT_MS);
                await polishNap(500);
                const got = await h.ev(`(() => {
                    const layer = ${layerOf(A)};
                    const text = layer?.textContent ?? "";
                    return {
                        cards: layer?.querySelectorAll("[data-chat-memlint]").length ?? -1,
                        first: text.indexOf(${JSON.stringify(FIRST)}),
                        second: text.indexOf(${JSON.stringify(SECOND)}),
                        head: text.includes("[arc memory lint]"),
                        title: /memory lint/i.test(text),
                        dir: text.includes(${JSON.stringify(DIR)}),
                        problems: ${JSON.stringify(PROBLEMS)}.filter((p) => text.includes(p)),
                    };
                })()`);
                await shot(h, "chat-memlint-gone-1");
                rec(
                    `${name}: both replies are in the conversation, in order; no [data-chat-memlint] element, and none of the notice's words (its header, "memory lint", the memory dir, a problem line) is in the text`,
                    up &&
                        drawn &&
                        got?.cards === 0 &&
                        got.first >= 0 &&
                        got.second > got.first &&
                        got.head === false &&
                        got.title === false &&
                        got.dir === false &&
                        got.problems.length === 0,
                    { up, drawn, got }
                );
            });

            return steps;
        },

        async teardown(h, ctx) {
            await teardownFixture(h, ctx);
        },
    };

    return [memlintGone];
}
