// agent-streams-offsurface: the shell owns the transcript streams and the subagent / background-task tracking, so the
// Agent surface fills the agent's live entries and its details rail's Subagents and Background tasks without the Cockpit
// ever opening, and a Cockpit visit and return ends nothing (ported from the fork's commit 4ae707e98, onto our rail:
// frontend/app/view/agents/agentdetailsrail.tsx. Ours has no shell-task chip or "Tools used" section: the rail's
// Background tasks and Subagents come from backgroundTasksByIdAtom / subagentsByIdAtom. The rail's Tools row is gone
// (59304b291), so the scenario reads the agent's live transcript entries instead: only an open stream fills them, the
// rail's chips were built from them and the Chat's step lines still are). One fixture agent, a real tab with no
// controller, whose transcript is a temp file holding a few tool calls, a running run_in_background Bash call and a
// background subagent spawn with its own file. Nothing runs and nothing is written into ~/.claude/projects.
// kit is scenarios.mjs's RT_KIT (waveService, polishWaitFor).

import { appendFileSync, existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
    agentPage,
    assistantText,
    focusAgent,
    restoreRoster,
    setRoster,
    tabFixtures,
    toolResult,
    toolUse,
    userText,
    writeSubagent,
    writeTranscript,
} from "./agent-page-fixtures.mjs";

const NAME = "agent-streams-offsurface";
const AGENT_NAME = "streams parent";
const SESSION = "parent";
const NARRATION = "Streams fixture: reading the config before the edit.";
const SHELL_TASK_ID = "bstreams01";
const SHELL_TASK_LABEL = "dev server";
const SUB = {
    spawnId: "toolu_streams_explore",
    childId: "stexplore",
    type: "Explore",
    prompt: "survey the config for stale keys",
    read: "config.ts",
};
const WAIT_MS = 15_000;
const STREAM_OPEN_MS = 1_500;

const RAIL = `document.querySelector('aside[aria-label="Agent details"]')`;
const COCKPIT_CARD = (id) => `document.querySelector('[data-cockpit-surface] [data-agent-id="${id}"]')`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// what the page shows and holds, read in one pass: the rail's Background tasks rows and its Subagents section text, whether
// the Cockpit is on screen, and the distinct verbs, in order, of the agent's live `action` entries (what the rail's Tools
// chips were built from; `tools` is empty until a stream is open)
const readSeen = (h, ctx) =>
    agentPage(
        h,
        `const L = await mod("app/view/agents/livetranscriptatoms.ts");
        const rail = ${RAIL};
        const verbs = globalStore.get(L.entriesAtomFor(${JSON.stringify(ctx.id)})).flatMap((e) => (e.kind === "action" ? [e.verb] : []));
        return {
            rail: rail != null,
            cockpit: document.querySelector("[data-cockpit-surface]") != null,
            bg: [...(rail?.querySelectorAll('[data-rail-section="bgtasks"] [data-bg-task]') ?? [])].map(flat),
            subs: flat(rail?.querySelector('[data-rail-section="subagents"]')),
            tools: [...new Set(verbs)],
        };`
    );

// polls readSeen every 300 ms until pred holds or WAIT_MS passes; a failed read counts as not yet, and the last read comes
// back either way
async function until(h, ctx, pred) {
    let state = null;
    for (const end = Date.now() + WAIT_MS; ; ) {
        state = await readSeen(h, ctx).catch(() => null);
        if (state != null && pred(state)) return state;
        if (Date.now() >= end) return state;
        await sleep(300);
    }
}
const hasBg = (s) => s.bg.length === 1 && s.bg[0].includes(SHELL_TASK_LABEL);
const hasSub = (s) => s.subs.includes(SUB.type);
const hasTools = (s, verbs) => verbs.every((v) => s.tools.includes(v));

const toolCall = (id, name, input, result, o) => [toolUse(id, name, input, o), toolResult(id, result, o)];

function writeFixture(dir) {
    const o = { cwd: dir };
    const parentPath = writeTranscript(dir, SESSION, [
        userText("Start the dev server and tidy the config.", o),
        assistantText(NARRATION, o),
        ...toolCall("toolu_read1", "Read", { file_path: join(dir, SUB.read) }, "export const a = 1;", o),
        ...toolCall("toolu_edit1", "Edit", { file_path: join(dir, SUB.read) }, "edited", o),
        toolUse(
            "toolu_bg1",
            "Bash",
            { command: "npm run dev", description: SHELL_TASK_LABEL, run_in_background: true },
            o
        ),
        toolResult("toolu_bg1", `Command running in background with ID: ${SHELL_TASK_ID}.`, {
            toolUseResult: { backgroundTaskId: SHELL_TASK_ID },
            ...o,
        }),
        toolUse(
            SUB.spawnId,
            "Agent",
            {
                subagent_type: SUB.type,
                description: "survey the config",
                prompt: SUB.prompt,
                run_in_background: true,
            },
            o
        ),
        toolResult(SUB.spawnId, "Async agent launched successfully", {
            toolUseResult: { isAsync: true, status: "async_launched", agentId: SUB.childId },
            ...o,
        }),
    ]);
    // its last record is a tool result that is not a handback's, so the child reads as still working
    writeSubagent(dir, SESSION, SUB.childId, [
        userText(SUB.prompt, o),
        toolUse(`toolu_${SUB.childId}_read`, "Read", { file_path: join(dir, SUB.read) }, o),
        toolResult(`toolu_${SUB.childId}_read`, "export const a = 1;", o),
    ]);
    return parentPath;
}

export default function (kit) {
    const { polishWaitFor } = kit;
    const { makeTab, closeTabs } = tabFixtures(kit);

    return [
        {
            name: NAME,
            surface: "agent",
            async arrange(h) {
                const ctx = { dir: mkdtempSync(join(tmpdir(), "verify-agent-streams-")) };
                // a throw past this point still returns ctx, so teardown undoes whatever was already set
                try {
                    ctx.path = writeFixture(ctx.dir);
                    // the page lands on the Cockpit: leave it first, so the agent below exists only while the Cockpit
                    // is unmounted and any stream it gets is the shell's
                    await h.goto("agent");
                    const { tabId, blockId } = await makeTab(h, ctx, { label: AGENT_NAME });
                    ctx.id = tabId;
                    ctx.prevRail = await agentPage(
                        h,
                        `const R = await mod("app/view/agents/railstore.ts");
                        const S = await mod("app/element/railsections.ts");
                        const prev = { visible: globalStore.get(R.railVisibleAtom), sections: globalStore.get(S.railSectionOpenAtom) };
                        globalStore.set(R.railVisibleAtom, true);
                        globalStore.set(S.railSectionOpenAtom, { ...prev.sections, subagents: true, bgtasks: true, status: true });
                        return prev;`
                    );
                    ctx.roster = [
                        {
                            id: tabId,
                            name: AGENT_NAME,
                            project: "fx-streams",
                            task: "",
                            state: "working",
                            agent: "claude",
                            model: "opus",
                            activeMs: 60_000,
                            blockId,
                            transcriptPath: ctx.path,
                        },
                    ];
                    await setRoster(h, ctx.roster);
                    await focusAgent(h, tabId);
                } catch (e) {
                    ctx.arrangeError = String(e?.message ?? e);
                }
                return ctx;
            },
            async assert(h, ctx) {
                const steps = [];
                const rec = (step, ok, detail) => steps.push({ step, ok, detail });
                if (ctx.arrangeError != null) {
                    rec(`${NAME}: arrange`, false, ctx.arrangeError);
                    return steps;
                }
                // a thrown call (the page went away, a CDP timeout) must not discard the steps recorded so far
                try {
                    const append = (...lines) => appendFileSync(ctx.path, lines.join("\n") + "\n");
                    const o = { cwd: ctx.dir };

                    await until(h, ctx, (s) => s.bg.length > 0 && hasSub(s) && hasTools(s, ["read", "edited", "ran"]));
                    const first = await readSeen(h, ctx);
                    await h.shot("cdp-shots/agent-streams-offsurface-1-no-cockpit.png");
                    rec(
                        "1. with no Cockpit visit, the rail's Background tasks lists the dev server, its Subagents the Explore agent, and the agent's live entries (the shell's stream) hold the transcript's calls",
                        first.rail && !first.cockpit && hasBg(first) && hasSub(first) && hasTools(first, ["read", "edited", "ran"]),
                        JSON.stringify(first)
                    );

                    append(...toolCall("toolu_grep1", "Grep", { pattern: SHELL_TASK_LABEL }, "config.ts:1", o));
                    await until(h, ctx, (s) => hasTools(s, ["grep"]));
                    const second = await readSeen(h, ctx);
                    await h.shot("cdp-shots/agent-streams-offsurface-2-appended.png");
                    rec(
                        "2. a line appended to the transcript reaches the agent's live entries on the Agent surface",
                        hasTools(second, ["grep"]) && hasBg(second) && hasSub(second),
                        JSON.stringify(second)
                    );

                    await h.goto("cockpit");
                    const carded = await polishWaitFor(
                        h,
                        `(${COCKPIT_CARD(ctx.id)}?.textContent ?? "").includes(${JSON.stringify(NARRATION)})`,
                        WAIT_MS
                    );
                    await h.shot("cdp-shots/agent-streams-offsurface-3-cockpit-card.png");
                    await h.goto("agent");
                    await focusAgent(h, ctx.id);
                    append(...toolCall("toolu_glob1", "Glob", { pattern: "**/*.ts" }, "config.ts", o));
                    await until(h, ctx, (s) => s.bg.length > 0 && hasSub(s) && hasTools(s, ["glob"]));
                    const back = await readSeen(h, ctx);
                    await h.shot("cdp-shots/agent-streams-offsurface-4-back.png");
                    rec(
                        "3. after a Cockpit visit (its card showed the transcript) and back, the rail's Background tasks and Subagents stay and the stream still delivers",
                        carded && !back.cockpit && hasBg(back) && hasSub(back) && hasTools(back, ["read", "edited", "ran", "grep", "glob"]),
                        JSON.stringify({ carded, ...back })
                    );

                    // a run member reports its transcript path before Claude makes the project folder (two levels
                    // here), so the stream opens on a missing folder and must still deliver once it appears (ported
                    // from the fork's 828356a12 step 4). No blockId: a made-up block fails its controller resync and
                    // reads failed to start; a working agent with a transcript path is streamed by the shell
                    const lateId = `${ctx.id}-late`;
                    const lateDir = join(ctx.dir, "late-project", "nested");
                    const latePath = join(lateDir, "late.jsonl");
                    const lateLines = ["Late folder fixture: first line.", "Late folder fixture: second line."];
                    await setRoster(h, [
                        ...ctx.roster,
                        {
                            id: lateId,
                            name: `${AGENT_NAME} late`,
                            project: "fx-streams",
                            task: "",
                            state: "working",
                            agent: "claude",
                            model: "opus",
                            activeMs: 60_000,
                            transcriptPath: latePath,
                        },
                    ]);
                    await h.goto("cockpit");
                    // no card to wait for here: the Cockpit keeps a card with no transcript entries off its grid until
                    // one arrives (cardHasContent), and the fork's card shows at once. The shell starts the stream once
                    // the roster has the agent, so give its rpc time to reach the backend before the folder exists
                    await new Promise((r) => setTimeout(r, STREAM_OPEN_MS));
                    const missingAtOpen = !existsSync(join(ctx.dir, "late-project"));
                    mkdirSync(lateDir, { recursive: true });
                    appendFileSync(latePath, lateLines.map((t) => assistantText(t, o)).join("\n") + "\n");
                    const lateText = `(${COCKPIT_CARD(lateId)}?.textContent ?? "")`;
                    const rendered = await polishWaitFor(
                        h,
                        `${JSON.stringify(lateLines)}.every((t) => ${lateText}.includes(t))`,
                        WAIT_MS
                    );
                    await h.shot("cdp-shots/agent-streams-offsurface-5-late-folder.png");
                    rec(
                        "4. an agent whose transcript folder did not exist when its stream opened shows both lines written once the folder appears",
                        missingAtOpen && rendered,
                        JSON.stringify({ missingAtOpen, rendered, card: await h.ev(lateText) })
                    );
                } catch (e) {
                    rec("the scenario ran to its end", false, String(e?.message ?? e));
                }
                return steps;
            },
            // best-effort, so one failed step does not strand the rest
            async teardown(h, ctx) {
                const step = async (what, fn) => {
                    try {
                        await fn();
                    } catch (e) {
                        console.error(`${NAME} teardown: ${what} failed: ${e?.message ?? e}`);
                    }
                };
                await step("restore the roster", () => restoreRoster(h));
                await step("drop the focus", () =>
                    agentPage(h, `globalStore.set(agentsModel().focusIdAtom, undefined); return true;`)
                );
                await step("close the fixture tab", () => closeTabs(h, ctx));
                if (ctx.prevRail !== undefined) {
                    await step("restore the rail", () =>
                        agentPage(
                            h,
                            `const R = await mod("app/view/agents/railstore.ts");
                            const S = await mod("app/element/railsections.ts");
                            globalStore.set(R.railVisibleAtom, ${JSON.stringify(ctx.prevRail?.visible)});
                            globalStore.set(S.railSectionOpenAtom, ${JSON.stringify(ctx.prevRail?.sections ?? {})});
                            return true;`
                        )
                    );
                }
                await step("remove the fixture transcripts", () => rmSync(ctx.dir, { recursive: true, force: true }));
                await step("go home", () => h.goto("cockpit"));
            },
        },
    ];
}
