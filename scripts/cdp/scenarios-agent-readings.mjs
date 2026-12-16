// Scenario `agent-readings`: what the cockpit reads off a Claude agent (docs/superpowers/specs/2026-12-15-agent-readings-design.md,
// D1 and D2; the plan is docs/superpowers/plans/2026-12-15-agent-readings.md, Task 3).
//
// D1: while Claude Code's safeguards retry a stopped reply on their own, the transcript ends on the retry notice, the
// refusalRetry nudge or a model_refusal_fallback record, and a Notification wait that lands then is the turn going on:
// wavesrv publishes it as working (wshserver_safeguards.go), so the agent's header reads working and its tree row shows no
// waiting mark (steps 1 and 2). A transcript that ends on an assistant reply is a real wait and still reads asking, with the
// row's mark (step 3, the control).
//
// D2: a compaction's size rides the agent:status event (`compacttokens`, set by agent-hook on the SessionStart of a
// compaction, carried by wavesrv until a tool call or a turn's end), and liveAgentBaseAtom reads it over the usage atom's
// stale measure, so the header's context chip and the details rail's context line read what the compaction left right away
// (usageAfterCompaction): 14k, not the 450k from before it (steps 4 to 6). The first tool call after it is measured again.
//
// The agent is a real terminal tab made a Claude agent by an `eventpublish` of agent:status (as agent-uploads does), so every
// report goes through wavesrv's publishEvent (the gates and the carry) and the roster's liveAgentBaseAtom, which a mock roster
// would skip. wavesrv reads the transcript the reports name from its own disk, so it is a real temp file, rewritten by each
// step with the records the step is about. A report that carries `agent: "claude"` and the same `transcriptpath` as the one
// before it is what the carry needs, and each `ts` is newer than the last (staleAgentStatus drops an older one).
//
// What is read: the header's state word (data-agent-state-pill) and its context chip (data-header-model's title "context:…"),
// the tree row's waiting mark (data-agent-waits, the asking-tint class and the row's "asking" note), and the details rail's
// context line (data-rail-status: "· 450k in context"). The rail's breakdown Context part draws the same tokens from the
// same usage, but only once the transcript's own usage has loaded and its toggle is open, which this agent's file has not.
//
// kit is scenarios.mjs's CR_KIT.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";
import { checks } from "./checks.mjs";

const NAME = "agent-readings";
const WAIT_MS = 15_000;
// a report reaches the page a moment after the publish: this is how long a step lets the page draw what it holds before it
// reads a state that must not change (a wait wavesrv read as working), where polling for the change would pass at once
const SETTLE_MS = 600;
const WINDOW = 1_000_000;
const RAIL_VISIBLE_KEY = "agent.rail.visible";
const RAIL_TAB_KEY = "agent.rail.tab";

const q = JSON.stringify;
const json = (o) => JSON.stringify(o);

// the records of a transcript Claude Code writes, as much of each as the gate and Chat read
const SESSION = "arc-verify-agent-readings";
const records = {
    prompt: json({ type: "user", uuid: "u1", sessionId: SESSION, message: { role: "user", content: "run the long task" } }),
    notice: json({
        type: "system",
        subtype: "informational",
        level: "notice",
        isMeta: false,
        content: "Opus 5.5's safeguards stopped the response above · continuing once with that noted",
    }),
    nudge: json({
        type: "user",
        isMeta: true,
        refusalRetry: true,
        message: { role: "user", content: "Your response above was stopped by a safety classifier" },
    }),
    request: json({ type: "api-request", sessionId: SESSION, id: "r1", params: { x: "y".repeat(64) } }),
    plugin: json({ type: "system", subtype: "informational", level: "info", isMeta: false, content: "plugin arc: mod loaded" }),
    fallback: json({
        type: "system",
        subtype: "model_refusal_fallback",
        level: "warning",
        scope: "session",
        content: "Opus 5.5's safeguards flagged this session.",
    }),
    reply: json({
        type: "assistant",
        message: {
            role: "assistant",
            model: "claude-opus-4-5",
            content: [{ type: "text", text: "I read both logs. Tell me when to go on." }],
        },
    }),
};

// the Notification wait agent-hook reports for a notification of no type (planEmission maps it to waiting)
const WAIT = { state: "waiting", hook: "Notification" };

export default function (kit) {
    const { waveService, polishWaitFor, polishNap, ahReload, GRID_KEY, GRID_EMPTY } = kit;
    const skipStep = (step, detail) => ({ step, skip: true, detail });

    // every report is newer than the last, so none is dropped as overtaken
    let lastTs = 0;
    const stamp = () => (lastTs = Math.max(Date.now(), lastTs + 1));

    const writeTranscript = (ctx, lines) => writeFileSync(ctx.transcript, lines.join("\n") + "\n");

    // a state report, through wavesrv's publishEvent. Resolves to its ts
    async function publish(h, ctx, fields) {
        const ts = stamp();
        await h.rpc("eventpublish", {
            event: "agent:status",
            scopes: [`block:${ctx.blockId}`],
            persist: 1,
            data: {
                oref: `block:${ctx.blockId}`,
                agent: "claude",
                title: NAME,
                transcriptpath: ctx.transcript,
                ts,
                ...fields,
            },
        });
        return ts;
    }

    // the usage event the mod's statusLine reporter sends (`wsh agentstatus --usage`): no state, not retained
    const publishUsage = (h, ctx, contextpct) =>
        h.rpc("eventpublish", {
            event: "agent:status",
            scopes: [`block:${ctx.blockId}`],
            persist: 0,
            data: { oref: `block:${ctx.blockId}`, state: "", ts: stamp(), usage: { contextpct, contextmax: WINDOW } },
        });

    // in the page: the status and the usage atoms of the agent's block, as the roster reads them
    const STORE = (ctx) => `
        const S = await mod("app/view/agents/session-models/agentstatusstore.ts");
        const oref = ${q(`block:${ctx.blockId}`)};
        const status = () => {
            const s = globalStore.get(S.getAgentStatusAtom(oref));
            return s == null ? null : { state: s.state, hook: s.hook ?? null, compacttokens: s.compacttokens ?? null, ts: s.ts };
        };
        const usage = () => {
            const u = globalStore.get(S.getAgentUsageAtom(oref));
            return u == null ? null : { contextpct: u.contextpct ?? null, contextmax: u.contextmax ?? null };
        };
    `;

    // the report with this ts has reached the page: the one the step reads is the one it published, not the one before it
    const arrived = (h, ctx, ts) => AC.agentPage(h, `${STORE(ctx)} return await until(() => status()?.ts === ${ts}, ${WAIT_MS});`);

    // what the page holds and what it draws
    const snapshot = (h, ctx) =>
        AC.agentPage(
            h,
            `${STORE(ctx)}
            const header = document.querySelector("[data-agent-header]");
            const row = document.querySelector('[data-agent-row="${ctx.tabId}"]');
            const rail = document.querySelector('aside[aria-label="Agent details"] [data-rail-status]');
            const railText = flat(rail) || null;
            // the header leaves its context to the rail while its Overview is open (agentheader.tsx), so it is read with
            // the rail folded for a moment
            const { railVisibleAtom } = await mod("app/view/agents/railstore.ts");
            globalStore.set(railVisibleAtom, false);
            await until(() => document.querySelector("[data-agent-header] [data-header-model]") != null, 600);
            const headerContext = flat(document.querySelector('[data-agent-header] [data-header-model] [title^="context:"]')) || null;
            globalStore.set(railVisibleAtom, true);
            return {
                status: status(),
                usage: usage(),
                header: flat(header?.querySelector("[data-agent-state-pill]")) || null,
                headerContext,
                rowFound: row != null,
                rowWaits: row?.hasAttribute("data-agent-waits") ?? null,
                rowTint: row?.classList.contains("asking-tint") ?? null,
                rowNote: flat(row?.querySelector("[data-agent-ask-note]")) || null,
                rail: railText,
            };`
        ).then((s) => ({ ...s, railTokens: /(\S+) in context/.exec(s.rail ?? "")?.[1] ?? null }));

    // polls the snapshot until `ok` holds of it, then returns the last one read
    async function snapshotUntil(h, ctx, ok, ms = 8000) {
        let s = await snapshot(h, ctx);
        for (let waited = 0; !ok(s) && waited < ms; waited += 250) {
            await polishNap(250);
            s = await snapshot(h, ctx);
        }
        return s;
    }

    // The agent's pane shown (a lone cell: the grid is empty), its header and its details rail up. Its tree row is clicked
    // until then, so a click that lands before the roster has settled is not lost
    const showAgent = async (h, ctx) => {
        await h.goto("agent");
        return polishWaitFor(
            h,
            `(() => {
                const pane = document.querySelector('[data-agent-terminal="${ctx.tabId}"]');
                if (
                    pane != null &&
                    !pane.classList.contains("hidden") &&
                    document.querySelector("[data-agent-header] [data-agent-state-pill]") != null &&
                    document.querySelector('aside[aria-label="Agent details"]') != null
                ) return true;
                document.querySelector('[data-agent-row="${ctx.tabId}"]')?.click();
                return false;
            })()`,
            WAIT_MS
        );
    };

    const scenario = {
        name: NAME,
        surface: "agent",

        async arrange(h) {
            const ctx = { prev: {} };
            let at = "making the temp transcript";
            try {
                ctx.dir = mkdtempSync(join(tmpdir(), "vpk-readings-"));
                ctx.transcript = join(ctx.dir, `${SESSION}.jsonl`);
                writeTranscript(ctx, [records.prompt]);
                at = "reading the keys";
                for (const k of [RAIL_VISIBLE_KEY, RAIL_TAB_KEY, GRID_KEY]) {
                    ctx.prev[k] = await h.ev(`localStorage.getItem(${q(k)})`);
                }
                at = "setting the rail on its Overview tab and an empty grid";
                // the rail on, on the tab that holds the context line, and an empty grid, so the agent made below is shown
                // alone and the grid the app had is not rearranged around it. All are read once per page load
                await h.ev(`localStorage.setItem(${q(RAIL_VISIBLE_KEY)}, "true")`);
                await h.ev(`localStorage.setItem(${q(RAIL_TAB_KEY)}, ${q(q("overview"))})`);
                await h.ev(`localStorage.setItem(${q(GRID_KEY)}, ${q(q(GRID_EMPTY))})`);
                if (!(await ahReload(h))) throw new Error("the page did not come back after the reload");
                at = "making the agent's tab";
                const bootTab = String(await h.ev("window.TabRpcClient.routeId")).replace(/^tab:/, "");
                const wslist = await h.rpc("workspacelist", null);
                const ws = wslist.find((w) => (w.workspacedata?.tabids ?? []).includes(bootTab)) ?? wslist[0];
                ctx.workspaceId = ws.workspacedata.oid;
                // tracked as soon as it exists, so a failure below still lets teardown close the tab
                ctx.tabId = await waveService(h, "workspace", "CreateTab", [ctx.workspaceId, NAME, false]);
                const tab = await waveService(h, "object", "GetObject", [`tab:${ctx.tabId}`]);
                ctx.blockId = tab?.blockids?.[0];
                if (!ctx.blockId) throw new Error("the new tab has no block");
                // the shell starts in ~, so nothing in the app holds the temp dir as its cwd and teardown can remove it
                await h.rpc("setmeta", { oref: `block:${ctx.blockId}`, meta: { view: "term", controller: "shell", "cmd:cwd": "~" } });
                await h.rpc("setmeta", { oref: `tab:${ctx.tabId}`, meta: { "session:project": NAME } });
                at = "making it a Claude agent";
                // no transcript yet: it is a working agent that has said nothing
                const ts = stamp();
                await h.rpc("eventpublish", {
                    event: "agent:status",
                    scopes: [`block:${ctx.blockId}`],
                    persist: 1,
                    data: { oref: `block:${ctx.blockId}`, state: "working", agent: "claude", title: NAME, ts },
                });
            } catch (e) {
                ctx.arrangeError = `${at}: ${String(e?.message ?? e)}`;
            }
            return ctx;
        },

        async assert(h, ctx) {
            const first = "1. the transcript ends on a safeguards retry: a Notification wait reads working, not asking";
            if (ctx.arrangeError != null) return [{ step: "0. the agent and its transcript were made", ok: false, detail: ctx.arrangeError }];
            if (!(await showAgent(h, ctx))) {
                return [skipStep(first, "could not verify: the tab never joined the roster as an agent with its header and details rail")];
            }
            const steps = [];
            const rec = (step, c, detail) =>
                steps.push({ step, ok: c.ok, detail: typeof detail === "string" ? detail : JSON.stringify(detail), checks: c.list });
            const run = async (name, fn) => {
                try {
                    await fn(name);
                } catch (e) {
                    steps.push({ step: name, ok: false, detail: `the step threw: ${String(e?.message ?? e)}` });
                }
            };
            const shot = async (name) => {
                try {
                    await h.shot(`cdp-shots/${NAME}-${name}.png`);
                } catch (e) {
                    console.error(`${NAME}: the shot ${name} failed: ${e?.message ?? e}`);
                }
            };

            // the header's state and the row's waiting mark: one reading of what a Notification wait came to
            const stateChecks = (c, s, { reads, waits }) => {
                c.is("the agent's tree row is drawn", s.rowFound === true, s.rowFound);
                c.eq("the header's state", s.header, reads);
                c.eq("the row's waiting mark (data-agent-waits)", s.rowWaits, waits);
                c.eq("the row's amber wash (asking-tint)", s.rowTint, waits);
                c.eq("the row's asking note", s.rowNote, waits ? "asking" : null);
            };

            await run(first, async (name) => {
                // the retry notice and the nudge, then a request record and a plugin's notice: Claude Code is retrying
                writeTranscript(ctx, [records.prompt, records.notice, records.nudge, records.request, records.plugin]);
                await publish(h, ctx, { state: "working", hook: "UserPromptSubmit" });
                const ts = await publish(h, ctx, WAIT);
                const arrivedOk = await arrived(h, ctx, ts);
                await polishNap(SETTLE_MS);
                const s = await snapshot(h, ctx);
                await shot("1-safeguards-retry");
                const c = checks();
                c.is("the Notification reached the page", arrivedOk === true, arrivedOk);
                c.eq("the state wavesrv published", s.status?.state, "working");
                stateChecks(c, s, { reads: "working", waits: false });
                rec(name, c, s);
            });

            await run("2. the transcript ends on model_refusal_fallback: the same wait still reads working", async (name) => {
                writeTranscript(ctx, [records.prompt, records.notice, records.nudge, records.request, records.plugin, records.fallback]);
                const ts = await publish(h, ctx, WAIT);
                const arrivedOk = await arrived(h, ctx, ts);
                await polishNap(SETTLE_MS);
                const s = await snapshot(h, ctx);
                await shot("2-model-fallback");
                const c = checks();
                c.is("the Notification reached the page", arrivedOk === true, arrivedOk);
                c.eq("the state wavesrv published", s.status?.state, "working");
                stateChecks(c, s, { reads: "working", waits: false });
                rec(name, c, s);
            });

            await run("3. control: the transcript ends on a reply, the same wait reads asking and the row shows its mark", async (name) => {
                writeTranscript(ctx, [
                    records.prompt, records.notice, records.nudge, records.request, records.plugin, records.fallback, records.reply,
                ]);
                const ts = await publish(h, ctx, WAIT);
                const arrivedOk = await arrived(h, ctx, ts);
                const s = await snapshotUntil(h, ctx, (v) => v.header === "asking" && v.rowWaits === true);
                await shot("3-real-wait");
                const c = checks();
                c.is("the Notification reached the page", arrivedOk === true, arrivedOk);
                c.eq("the state wavesrv published", s.status?.state, "waiting");
                stateChecks(c, s, { reads: "asking", waits: true });
                rec(name, c, s);
            });

            await run("4. a usage event of 45% of 1M, then a working status: the header and the rail read 450k", async (name) => {
                await publishUsage(h, ctx, 45);
                const ts = await publish(h, ctx, { state: "working", hook: "UserPromptSubmit" });
                const arrivedOk = await arrived(h, ctx, ts);
                const s = await snapshotUntil(h, ctx, (v) => v.headerContext === "450k" && v.railTokens === "450k");
                await shot("4-usage");
                const c = checks();
                c.is("the working status reached the page", arrivedOk === true, arrivedOk);
                c.eq("the usage the page holds", s.usage, { contextpct: 45, contextmax: WINDOW });
                c.eq("the header's context", s.headerContext, "450k");
                c.eq("the rail's context line", s.railTokens, "450k");
                rec(name, c, s);
            });

            await run("5. a compaction (SessionStart idle, 14000 tokens): both read 14k, and still do after a stale usage event and an idle", async (name) => {
                const ts = await publish(h, ctx, { state: "idle", hook: "SessionStart", compacttokens: 14000 });
                const arrivedOk = await arrived(h, ctx, ts);
                const after = await snapshotUntil(h, ctx, (v) => v.headerContext === "14k" && v.railTokens === "14k");
                await shot("5a-compacted");
                const c = checks();
                c.is("the SessionStart reached the page", arrivedOk === true, arrivedOk);
                c.eq("the compaction's size on the status", after.status?.compacttokens, 14000);
                c.eq("the header's context after the compaction", after.headerContext, "14k");
                c.eq("the rail's context line after the compaction", after.railTokens, "14k");
                // the mod's measure still holds the size from before the compaction, and can arrive after it: the same
                // 45% again, then an idle_prompt Notification, which wavesrv carries the 14000 onto
                await publishUsage(h, ctx, 45);
                const ts2 = await publish(h, ctx, { state: "idle", hook: "Notification", notificationtype: "idle_prompt" });
                const arrived2 = await arrived(h, ctx, ts2);
                await polishNap(SETTLE_MS);
                const later = await snapshot(h, ctx);
                await shot("5b-stale-usage");
                c.is("the idle Notification reached the page", arrived2 === true, arrived2);
                c.eq("the usage the page holds is the stale measure", later.usage, { contextpct: 45, contextmax: WINDOW });
                c.eq("the 14000 carried onto the idle Notification", later.status?.compacttokens, 14000);
                c.eq("the header's context still", later.headerContext, "14k");
                c.eq("the rail's context line still", later.railTokens, "14k");
                rec(name, c, { after, later });
            });

            await run("6. a tool call measures the context again: both read 450k", async (name) => {
                // a PreToolUse after the idle Notification would be dropped as reported after its turn ended: the next
                // prompt opens the turn first, as it does in a real session, and it still carries the 14000
                const prompt = await publish(h, ctx, { state: "working", hook: "UserPromptSubmit" });
                const promptArrived = await arrived(h, ctx, prompt);
                await polishNap(SETTLE_MS);
                const open = await snapshot(h, ctx);
                const ts = await publish(h, ctx, { state: "working", hook: "PreToolUse", detail: "Read notes.md" });
                const arrivedOk = await arrived(h, ctx, ts);
                const s = await snapshotUntil(h, ctx, (v) => v.headerContext === "450k" && v.railTokens === "450k");
                await shot("6-tool-call");
                const c = checks();
                c.is("the prompt reached the page", promptArrived === true, promptArrived);
                c.eq("the header's context after the prompt", open.headerContext, "14k");
                c.eq("the rail's context line after the prompt", open.railTokens, "14k");
                c.is("the PreToolUse reached the page (not dropped)", arrivedOk === true, arrivedOk);
                c.eq("the compaction's size is gone from the status", s.status?.compacttokens, null);
                c.eq("the header's context", s.headerContext, "450k");
                c.eq("the rail's context line", s.railTokens, "450k");
                rec(name, c, { open, after: s });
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
            await step("close the tab", async () => {
                if (ctx.tabId) await waveService(h, "workspace", "CloseTab", [ctx.workspaceId, ctx.tabId, false]);
            });
            await step("restore the keys", () =>
                h.ev(`(() => {
                    for (const [k, v] of Object.entries(${q(ctx.prev ?? {})})) {
                        if (v == null) localStorage.removeItem(k);
                        else localStorage.setItem(k, v);
                    }
                    return true;
                })()`)
            );
            await step("reload onto the restored keys", () => ahReload(h));
            await step("go home", () => h.goto("cockpit"));
            await step("remove the temp dir", () => {
                if (ctx.dir) rmSync(ctx.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
            });
        },
    };

    return [scenario];
}
