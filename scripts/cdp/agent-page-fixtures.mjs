// Shared fixtures for the Agent-surface review scenarios, so a scenario writes nothing into ~/.claude/projects.
// Ported from the fork's scripts/cdp/agent-page-fixtures.mjs. The record builders and the three writers are pure Node
// (tested beside this file); agentPage, setRoster, restoreRoster, focusAgent and makeQuiet / quietUntil run against the
// dev app through h.ev, and the tab helpers (makeTab, closeTabs) through h.ev and h.rpc plus wavesrv's service route.
//
// The fork imported waveService from its scenarios-shared.mjs. Ours lives in scenarios.mjs, which imports the scenario
// files, so this module never imports it back (the cycle): tabFixtures(kit) takes the kit's waveService (scenarios.mjs's
// RT_KIT carries it) and returns the two helpers that need it.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const FIXTURE_DIR = "C:\\arc-verify-agent-fixture";
const DEFAULT_SESSION_ID = "arc-verify-agent-session";
// the backend's own timeout, as waveService words it (scenarios.mjs: `${service}.${method}: ${body.error}`)
const DEADLINE_RE = /context deadline exceeded/;

// the app's own module instances, and the app's one AgentsViewModel
const LIB = `
    const mod = async (path) => {
        // the url as loaded, ?t= stamp kept: a module Vite hot-updated before the page loaded is served stamped, and
        // importing it bare loads a second instance whose atoms the app never reads
        const names = performance.getEntriesByType("resource").map((e) => e.name);
        const bare = (n) => n.split("?")[0];
        const hit = names.filter((n) => bare(n).endsWith("/" + path)).pop();
        const base = names.map(bare).find((n) => n.endsWith("/app/store/jotaiStore.ts"));
        if (hit == null && base == null) throw new Error("no app module url for " + path);
        return import(hit ?? base.replace("app/store/jotaiStore.ts", path));
    };
    const { globalStore } = await mod("app/store/jotaiStore.ts");
    const WOS = await mod("app/store/wos.ts");
    const nap = (ms) => new Promise((r) => setTimeout(r, ms));
    const until = async (fn, ms = 5000) => {
        const end = Date.now() + ms;
        while (Date.now() < end) {
            if (await fn()) return true;
            await nap(50);
        }
        return false;
    };
    const flat = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();
    // the nav rail, not the Agent tree: with no agent yet the Agent surface renders the launch hero and no tree
    const agentsModel = () => {
        const nav = document.querySelector("nav");
        const key = nav && Object.keys(nav).find((k) => k.startsWith("__reactFiber$"));
        for (let f = key ? nav[key] : null; f; f = f.return) {
            if (f.memoizedProps?.model?.pendingLaunchesAtom) return f.memoizedProps.model;
        }
        throw new Error("no AgentsViewModel above the nav rail");
    };
`;

export const agentPage = (h, body) => h.ev(`(async () => { ${LIB} ${body} })()`);

// the same library, for an expression of a scenario's own that reads the app's modules (it must be an async function's
// body: LIB awaits)
export const PAGE_LIB = LIB;

// What Chat's message box holds, read from an expression that finds it: its innerText, null when the box is not there. A
// contenteditable has no .value, and an empty one reads "\n" (its <br>), so one trailing newline is dropped. A pill reads its
// short name here, so a step that holds a pill asserts on [data-chat-pill] and on what the mock recorded. A bash command's `!`
// is drawn beside the editor ([data-chat-bang]), not in it, so it is put back in front. A known command at the box's start is a
// badge (chateditorcmdpill.tsx, 35324c3d3) that draws its name without the `/` and breaks the line after it in innerText;
// its text, and what the agent gets, is still `/name`, so it reads back as that. The one reader: scenarios.mjs and
// scenarios-btw-side-chat.mjs both use this.
export const acVal = (boxExpr) =>
    `((e) => {
        if (!e) return null;
        let text = e.innerText.replace(/\\n$/, "");
        const cmd = e.querySelector("[data-chat-command]");
        if (cmd && text.startsWith(cmd.innerText)) {
            text = "/" + cmd.getAttribute("data-chat-command") + text.slice(cmd.innerText.length).replace(/^\\n/, "");
        }
        return (e.closest("[data-agent-chat-composer]")?.querySelector("[data-chat-bang]")?.textContent ?? "") + text;
    })(${boxExpr})`;

// the roster the page held before the first setRoster stays in the page, so a second scenario cannot overwrite it
export const setRoster = (h, roster) =>
    agentPage(
        h,
        `const D = await mod("app/view/agents/devmock.ts");
        if (!("__agentFixturePrev" in window)) window.__agentFixturePrev = globalStore.get(D.devMockAgentsAtom);
        globalStore.set(D.devMockAgentsAtom, ${JSON.stringify(roster)});
        return true;`
    );

export const restoreRoster = (h) =>
    agentPage(
        h,
        `const D = await mod("app/view/agents/devmock.ts");
        if ("__agentFixturePrev" in window) {
            globalStore.set(D.devMockAgentsAtom, window.__agentFixturePrev);
            delete window.__agentFixturePrev;
        }
        return true;`
    );

export const focusAgent = (h, id) =>
    agentPage(
        h,
        `const model = agentsModel();
        globalStore.set(model.focusIdAtom, ${JSON.stringify(id)});
        globalStore.set(model.surfaceAtom, "agent");
        return true;`
    );

const SETTLE_MS = 1_500;
const SETTLE_CAP_MS = 10_000;
const MS_PER_MINUTE = 60_000;

// A focused fixture tab starts a plain shell whose startup output moves the block's last-output stamp to now, so the
// stamp is set back only once that output has settled: stamped and unchanged for SETTLE_MS. A shell that never
// prints, or never stops, ends at the cap and is stamped anyway. The header and rail clock is structuralNowAtom, so
// the clock is set with the stamp.
export const makeQuiet = (h, blockId, minutes) =>
    agentPage(
        h,
        `const { getLastOutputAtom } = await mod("app/view/agents/agentcontrollerstore.ts");
        const stamp = getLastOutputAtom(${JSON.stringify(blockId)});
        const start = Date.now();
        let last = globalStore.get(stamp);
        let since = start;
        while (Date.now() - start < ${SETTLE_CAP_MS}) {
            await nap(50);
            const cur = globalStore.get(stamp);
            if (cur !== last) {
                last = cur;
                since = Date.now();
            } else if (cur != null && Date.now() - since >= ${SETTLE_MS}) {
                break;
            }
        }
        const now = Date.now();
        globalStore.set(stamp, now - ${minutes} * ${MS_PER_MINUTE});
        globalStore.set(agentsModel().structuralNowAtom, now);
        return true;`
    );

const QUIET_ATTEMPTS = 3;

// a shell print after the stamp is set moves it back to now, so the stamp is set again until seen() holds. Returns
// the attempt count for the step's detail.
export async function quietUntil(h, blockId, minutes, seen) {
    for (let attempt = 1; ; attempt++) {
        await makeQuiet(h, blockId, minutes);
        if ((await seen()) || attempt >= QUIET_ATTEMPTS) return attempt;
    }
}

// The two helpers that call wavesrv's service route, bound to kit.waveService (scenarios.mjs's RT_KIT carries it).
// CreateTab and CloseTab are wavesrv service calls, which the page cannot reach cross-origin, so Node makes them.
export function tabFixtures({ waveService }) {
    if (typeof waveService !== "function") throw new Error("tabFixtures needs the kit's waveService");

    // wavesrv answers "object.GetObject: error getting object: context deadline exceeded" when it is loaded, right after
    // CreateTab: a timeout inside the backend, not a missing tab. One more ask, and only for that error; if the second
    // fails too, the throw carries both, so nothing is swallowed.
    async function getTab(h, tabId) {
        const args = [`tab:${tabId}`];
        try {
            return await waveService(h, "object", "GetObject", args);
        } catch (first) {
            if (!DEADLINE_RE.test(String(first?.message ?? first))) throw first;
            try {
                return await waveService(h, "object", "GetObject", args);
            } catch (second) {
                throw new Error(
                    `${first?.message ?? first}; asked again, and again: ${second?.message ?? second}`,
                    { cause: second }
                );
            }
        }
    }

    // A real tab made as launchAgent makes it (cockpit-actions.ts): CreateTab, the block's meta, the tab's session
    // meta. No controller unless the caller's blockMeta names one, so nothing runs. pending: true also adds a pending
    // launch (PendingLaunch: tabId, blockId, name, project, ts), which keeps the row booting.
    async function makeTab(h, ctx, { label, blockMeta = { view: "term" }, tabMeta = {}, pending = false }) {
        if (ctx.workspaceId == null) {
            const bootTab = String(await h.ev("window.TabRpcClient.routeId")).replace(/^tab:/, "");
            const wslist = await h.rpc("workspacelist", null);
            const ws = wslist.find((w) => (w.workspacedata?.tabids ?? []).includes(bootTab)) ?? wslist[0];
            ctx.workspaceId = ws.workspacedata.oid;
        }
        ctx.tabIds ??= [];
        const tabId = await waveService(h, "workspace", "CreateTab", [ctx.workspaceId, label, false]);
        ctx.tabIds.push(tabId);
        const tab = await getTab(h, tabId);
        const blockId = tab?.blockids?.[0];
        if (!blockId) throw new Error(`the new tab ${label} has no block`);
        await h.rpc("setmeta", { oref: `block:${blockId}`, meta: blockMeta });
        await h.rpc("setmeta", {
            oref: `tab:${tabId}`,
            meta: { "session:agent": "claude", "session:project": label, ...tabMeta },
        });
        await agentPage(
            h,
            `await WOS.reloadWaveObject(WOS.makeORef("block", ${JSON.stringify(blockId)}));
            if (${pending}) {
                const model = agentsModel();
                const launch = { tabId: ${JSON.stringify(tabId)}, blockId: ${JSON.stringify(blockId)}, name: ${JSON.stringify(label)},
                    project: ${JSON.stringify(label)}, ts: Date.now() };
                globalStore.set(model.pendingLaunchesAtom, [...globalStore.get(model.pendingLaunchesAtom), launch]);
            }
            return true;`
        );
        return { tabId, blockId };
    }

    // best-effort, so one failed close does not strand the rest
    async function closeTabs(h, ctx) {
        const ids = ctx.tabIds ?? [];
        try {
            await agentPage(
                h,
                `const model = agentsModel();
                const ids = ${JSON.stringify(ids)};
                globalStore.set(model.pendingLaunchesAtom, globalStore.get(model.pendingLaunchesAtom).filter((p) => !ids.includes(p.tabId)));
                return true;`
            );
        } catch (e) {
            console.error(`closeTabs: drop the pending launches failed: ${e?.message ?? e}`);
        }
        for (const tabId of ids) {
            try {
                await waveService(h, "workspace", "CloseTab", [ctx.workspaceId, tabId, false]);
            } catch (e) {
                console.error(`closeTabs: close tab ${tabId} failed: ${e?.message ?? e}`);
            }
        }
        ctx.tabIds = [];
    }

    return { makeTab, closeTabs };
}

// Claude transcript records, one JSON line each. opts: cwd, sessionId, ts (an ISO string), uuid (the record's own id,
// which Chat's Fork from here cuts at; left off a record that is given none, as an old transcript has none).
const record = (type, message, opts = {}, extra = {}) =>
    JSON.stringify({
        type,
        timestamp: opts.ts ?? new Date().toISOString(),
        cwd: opts.cwd ?? FIXTURE_DIR,
        sessionId: opts.sessionId ?? DEFAULT_SESSION_ID,
        ...(opts.uuid ? { uuid: opts.uuid } : {}),
        message,
        ...extra,
    });

export const userText = (text, opts) => record("user", { role: "user", content: text }, opts);

export const assistantText = (text, opts) =>
    record("assistant", { role: "assistant", content: [{ type: "text", text }] }, opts);

export const toolUse = (id, name, input, opts) =>
    record("assistant", { role: "assistant", content: [{ type: "tool_use", id, name, input }] }, opts);

export const toolResult = (id, text, { toolUseResult, isError, ...opts } = {}) =>
    record(
        "user",
        {
            role: "user",
            content: [
                { type: "tool_result", tool_use_id: id, content: text, ...(isError ? { is_error: true } : {}) },
            ],
        },
        opts,
        toolUseResult === undefined ? {} : { toolUseResult }
    );

// the user record Claude writes when a background task or subagent finishes
export const taskNotification = ({ taskId, toolUseId, status = "completed", summary = "", ...opts }) =>
    userText(
        [
            "<task-notification>",
            `<task-id>${taskId}</task-id>`,
            `<tool-use-id>${toolUseId}</tool-use-id>`,
            `<status>${status}</status>`,
            `<summary>${summary}</summary>`,
            "</task-notification>",
        ].join("\n"),
        opts
    );

export const interrupted = (opts) =>
    record("user", { role: "user", content: [{ type: "text", text: "[Request interrupted by user]" }] }, opts);

export const usage = ({ input = 0, output = 0, cacheRead = 0, cacheWrite = 0, model = "claude-opus-4-1", ...opts } = {}) =>
    record(
        "assistant",
        {
            role: "assistant",
            model,
            content: [],
            usage: {
                input_tokens: input,
                output_tokens: output,
                cache_read_input_tokens: cacheRead,
                cache_creation_input_tokens: cacheWrite,
            },
        },
        opts
    );

export function writeTranscript(dir, name, lines) {
    mkdirSync(dir, { recursive: true });
    const path = join(dir, `${name}.jsonl`);
    writeFileSync(path, lines.join("\n") + "\n");
    return path;
}

// GetSubagentsCommand looks for a session's children under <session>/subagents/agent-<id>.jsonl
export function writeSubagent(dir, name, agentId, lines) {
    return writeTranscript(join(dir, name, "subagents"), `agent-${agentId}`, lines);
}

// The meta file Claude Code writes beside a child's transcript, <session>/subagents/agent-<id>.meta.json: agentType,
// description, toolUseId (the spawning Agent call), requestShape ("background" or "foreground"), finished and
// stoppedByUser. The reader joins a child to its spawn by toolUseId, so a child whose prompt was reworded still joins.
export function writeSubagentMeta(dir, name, agentId, meta) {
    const subDir = join(dir, name, "subagents");
    mkdirSync(subDir, { recursive: true });
    const path = join(subDir, `agent-${agentId}.meta.json`);
    writeFileSync(path, JSON.stringify(meta));
    return path;
}
