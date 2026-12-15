// ended-row-changes: a finished row's Changes read the commit its work landed as (docs/superpowers/specs/
// 2026-12-06-kael-sync-run-tab-picks-design.md, pick 5; Kael 37888e759 folded into the rail). kits is scenarios.mjs's
// KAEL_KITS plus `run`: RUN_KIT, the dag seeding helpers; the fixture-run helpers are kits.jarvis's, the temp-repo `git`
// kits.files's.
//
// On a fixture run in a temp git repo: one squash commit M lands the two-task lane t-2 -> t-3 (t-2's counters.go, t-3's
// stats.go), a later commit F adds docs. The tasks and their child runs are seeded (done and merged, each child run with
// the files its worker sealed), and the page's digest is patched to record M on the lane's tip, t-3 (the engine records
// a lane's squash there; a patched digest proves how the rail reads it, not what the engine records). t-4 has no commit
// recorded. The rows are focused as the page's own model does (focusIdAtom), and the rail's Changes tab is read:
//   1. a lane's first task (t-2): the commit line names M and the lane's tasks, its own file is listed first and opens to
//      its diff, the other task's file is under 'Also in this commit'
//   2. Open on Diff opens the Diff surface on that range, M's parent to M
//   3. a task whose lane has no recorded commit (t-4) lists the files its run sealed, with the line saying why
//   4. the ended verifier's row lists the run's base to the commit Final verified, with its round
//   5. that row draws no Reviewed tick or count, no comment layer and no Send bar: a finished row's Changes is read-only
// The temp repo, the roster fixture, the run and its channel are removed in teardown.

import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { agentPage, focusAgent } from "./agent-page-fixtures.mjs";

const WIDE = { width: 1600, height: 950, deviceScaleFactor: 1, mobile: false };

const RAIL_VISIBLE_KEY = "agent.rail.visible";
const RAIL_SECTIONS_KEY = "cockpit.rail.sections";
const TREE_COLLAPSED_KEY = "agent.tree.collapsed";
const LEAD = "ended rows lead";
const VERIFIER_RUN = "v-ended-fixture";
const FINAL_ROUND = 2;
const SHORT = 7;

// t-1 is the engine's (a real worker that does nothing); t-2 and t-3 are one lane, t-4 lands apart with no commit
// recorded, and t-5 fails Verify so the run stays open while the others are seeded done
const TASKS = [
    { id: "t-1", label: "noop", description: "do nothing, stop immediately", deps: [], gate: false, state: "" },
    { id: "t-2", label: "stats counters", description: "do nothing, stop immediately", deps: [], gate: false, state: "" },
    { id: "t-3", label: "stats command", description: "do nothing, stop immediately", deps: ["t-2"], gate: false, state: "" },
    { id: "t-4", label: "docs", description: "do nothing, stop immediately", deps: [], gate: false, state: "" },
    { id: "t-5", label: "held", description: "do nothing, stop immediately", deps: [], gate: false, state: "" },
];

// what each done task's worker sealed: its own files, with the counts the rail draws
const SEALED = {
    "t-2": [{ path: "internal/stats/counters.go", stat: "A", add: 5, del: 0 }],
    "t-3": [{ path: "cmd/stats.go", stat: "A", add: 5, del: 0 }],
    "t-4": [{ path: "docs/cli.md", stat: "A", add: 2, del: 0 }],
};
const COUNTERS = "package stats\n\nfunc Count() int {\n\treturn 1\n}\n";
const STATS = "package cmd\n\nfunc Stats() string {\n\treturn \"stats\"\n}\n";
const CLI_DOC = "# cli\n\nstats prints the counters.\n";

const ASIDE = `document.querySelector('aside[aria-label="Agent details"]')`;
const BODY = `${ASIDE}?.querySelector("[data-rail-changes]")`;
const NOTE = `${BODY}?.querySelector("[data-rail-finished-note]")?.textContent`;

// what only a live agent's Changes tab draws (Reviewed ticks, their count and Clear, the comment layer and its Send bar)
const NO_REVIEW_OR_COMMENTS = [
    "[data-rail-review-tick]",
    "[data-rail-changes-reviewed]",
    "[data-rail-review-clear]",
    "[data-rail-comment-add]",
    "[data-changed-file-comments]",
    "[data-comment-send-bar]",
];

const restoreKey = (key, prev) =>
    prev == null ? `localStorage.removeItem(${JSON.stringify(key)})` : `localStorage.setItem(${JSON.stringify(key)}, ${JSON.stringify(prev)})`;

// Hands the page `run:event`s as the engine's would be, so it reads the digest again
async function publish(h, ctx, tag, events) {
    const now = Date.now();
    for (const [i, [kind, detail]] of events.entries()) {
        const event = { id: `erc-${tag}-${i}`, runid: ctx.runId, channelid: ctx.channelId, ts: now, kind, detail: JSON.stringify(detail) };
        await h.rpc("eventpublish", {
            event: "run:event",
            scopes: [`run:${ctx.runId}`],
            data: { channelid: ctx.channelId, runid: ctx.runId, event },
        });
    }
}

// Puts the page's own RpcApi.DagStatusCommand's answer through `patch` (a function source: (digest) => digest), so the
// digest records M on the lane's tip. The module url is the one the app loaded, so the import is its instance.
async function patchDigest(h, patchSrc) {
    return h.ev(`(async () => {
        const hits = performance.getEntriesByType("resource").map((e) => e.name).filter((n) => /\\/wshclientapi\\.ts(\\?|$)/.test(n));
        const url = hits[hits.length - 1];
        if (!url) return { ok: false, why: "no wshclientapi module in the page's resources" };
        const { RpcApi } = await import(url);
        if (!RpcApi || typeof RpcApi.DagStatusCommand !== "function") return { ok: false, why: "no RpcApi.DagStatusCommand at " + url };
        if (window.__ercStub) window.__ercStub.restore();
        const orig = RpcApi.DagStatusCommand;
        const patch = (${patchSrc});
        RpcApi.DagStatusCommand = async function (...args) {
            const rtn = await orig.apply(RpcApi, args);
            return rtn?.digest ? { ...rtn, digest: patch(rtn.digest) } : rtn;
        };
        window.__ercStub = {
            restore() {
                RpcApi.DagStatusCommand = orig;
                delete window.__ercStub;
            },
        };
        return { ok: true };
    })()`);
}
const RESTORE_STUB = `(() => {
    const s = window.__ercStub;
    if (!s) return "absent";
    s.restore();
    return "restored";
})()`;

export default function (kits) {
    const { arrangeFixtureRun, waitForDispatch, teardownFixtureRun, polishWaitFor, polishNap, waveService } = kits.jarvis;
    const { seedDag } = kits.run;
    const { git } = kits.files;

    // what a seed must hold: every task's state but t-1's, which the engine owns
    const fingerprint = (dag) => JSON.stringify((dag?.tasks ?? []).map((t) => [t.id, t.id === "t-1" ? "" : t.state]));

    // Seeds the stored dag: `edit` maps one task, `top` the dag's own fields. The engine's tick holds the dag lock for
    // seconds while it spawns t-1's worker and then writes the dag it read first, over a seed that landed meanwhile, so
    // the seed is read back after a pause and written again until it has stayed.
    async function seed(h, ctx, top, edit) {
        const stored0 = (await h.rpc("dagstatus", { channelid: ctx.channelId, runid: ctx.runId })).group;
        const want = fingerprint({
            tasks: (stored0?.tasks ?? []).map((t) => ({ id: t.id, state: edit[t.id]?.state ?? t.state })),
        });
        for (let round = 0; round < 4; round++) {
            await seedDag(
                h,
                ctx,
                (dag) => ({ ...dag, ...top, tasks: dag.tasks.map((t) => ({ ...t, ...(edit[t.id] ?? {}) })) }),
                fingerprint
            );
            await polishNap(2500);
            const stored = (await h.rpc("dagstatus", { channelid: ctx.channelId, runid: ctx.runId })).group;
            if (fingerprint(stored) === want) return;
        }
        throw new Error(`the dag did not keep its seed: want ${want}`);
    }

    // a child run no worker starts (deferstart), with the files its worker sealed: a done task's row reads them
    async function childRun(h, ctx, taskId) {
        const wslist = await h.rpc("workspacelist", null);
        const created = await h.rpc(
            "createrun",
            {
                channelid: ctx.channelId,
                workspaceid: wslist[0].workspacedata.oid,
                goal: `verify ended-row-changes: ${taskId}`,
                runtime: "claude",
                mode: "quick",
                deferstart: true,
            },
            { timeout: 30000 }
        );
        const oref = `run:${created.run.id}`;
        const stored = await waveService(h, "object", "GetObject", [oref]);
        const files = SEALED[taskId];
        const evidence = {
            ...(stored.evidence ?? {}),
            capturedts: Date.now(),
            hash: `erc-${taskId}`,
            files,
            addtotal: files.reduce((n, f) => n + f.add, 0),
            deltotal: 0,
        };
        await waveService(h, "object", "UpdateObject", [{ ...stored, otype: "run", evidence }, false], { windowid: "", activetabid: "" });
        return created.run.id;
    }

    // the lead's row once its run has nested it; clicked, so the Agent surface and its rail show the run
    async function focusLead(h, ctx) {
        await h.ev(`localStorage.setItem(${JSON.stringify(RAIL_VISIBLE_KEY)}, "true")`);
        await h.ev(`localStorage.removeItem(${JSON.stringify(RAIL_SECTIONS_KEY)})`);
        await h.ev(`localStorage.removeItem(${JSON.stringify(TREE_COLLAPSED_KEY)})`);
        await h.ev("location.reload()");
        await polishWaitFor(h, `!!window.TabRpcClient && !!document.querySelector("nav button")`, 30000);
        await h.goto("agent");
        ctx.leadFocused = await h.ev(`(async () => {
            const leadRow = () => {
                const tree = document.querySelector("[data-agent-tree]");
                const name = tree && [...tree.querySelectorAll("*")].find((d) => d.textContent.trim() === ${JSON.stringify(LEAD)} && d.children.length === 0);
                return name ? name.closest("[data-agent-row]") : null;
            };
            for (let i = 0; i < 40; i++) {
                const row = leadRow();
                if (row && row.firstElementChild?.firstElementChild?.tagName.toLowerCase() === "svg") {
                    row.click();
                    return true;
                }
                await new Promise((r) => setTimeout(r, 250));
            }
            return false;
        })()`);
        await polishNap(1200);
    }

    // focuses a row by its id, as the page's own model does, and opens the rail's Changes tab on it
    async function showChanges(h, id, until) {
        await focusAgent(h, id);
        for (let i = 0; i < 20; i++) {
            await h.ev(`${ASIDE}?.querySelector('[data-rail-tab="changes"]')?.click()`);
            if (await polishWaitFor(h, `!!${BODY} && ${until}`, 1500)) return true;
        }
        return false;
    }

    // the Changes tab as it is drawn: the commit line, the files with their sealed or diffed rows, Also in this commit
    const READ_CHANGES = `(() => {
        const body = ${BODY};
        if (!body) return null;
        const flatText = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();
        return {
            note: flatText(body.querySelector("[data-rail-finished-note]")),
            hunkFiles: [...body.querySelectorAll("[data-rail-changes-hunks] [data-changes-file]")].map((f) => f.getAttribute("data-changes-file")),
            also: flatText(body.querySelector("[data-rail-also]")),
            alsoFiles: [...body.querySelectorAll("[data-rail-also] [data-rail-file-row]")].map((f) => f.getAttribute("data-rail-file-row")),
            sealed: [...body.querySelectorAll("span.truncate")].map((s) => flatText(s)).filter((t) => /\\.(go|md)$/.test(t)),
            button: flatText(body.querySelector("[data-rail-changes-view-diff]")),
            text: flatText(body),
        };
    })()`;

    const scenario = {
        name: "ended-row-changes",
        surface: "agent",
        async arrange(h) {
            await h.cdp("Emulation.setDeviceMetricsOverride", WIDE);
            const ctx = {
                cwd: mkdtempSync(join(tmpdir(), "verify-ended-row-changes-")),
                prevRail: await h.ev(`localStorage.getItem(${JSON.stringify(RAIL_VISIBLE_KEY)})`),
                prevSections: await h.ev(`localStorage.getItem(${JSON.stringify(RAIL_SECTIONS_KEY)})`),
                prevCollapsed: await h.ev(`localStorage.getItem(${JSON.stringify(TREE_COLLAPSED_KEY)})`),
            };
            // a throw past this point still returns ctx, so teardown removes whatever was already made
            try {
                const put = (name, text) => {
                    mkdirSync(dirname(join(ctx.cwd, name)), { recursive: true });
                    writeFileSync(join(ctx.cwd, name), text);
                };
                const commit = (message) => {
                    git(ctx.cwd, "add", "-A");
                    git(ctx.cwd, "commit", "-q", "-m", message);
                    return git(ctx.cwd, "rev-parse", "HEAD").toString().trim();
                };
                git(ctx.cwd, "init", "-q", "-b", "main");
                put("README.md", "demo\n");
                ctx.base = commit("base");
                // the run is created at the base commit, which its basecommit records
                await arrangeFixtureRun(h, ctx, "ended-row-changes", LEAD);
                // one squash commit lands the lane t-2 -> t-3; a later one adds docs, which Final's commit holds too
                put("internal/stats/counters.go", COUNTERS);
                put("cmd/stats.go", STATS);
                ctx.merge = commit("land t-2 -> t-3");
                put("docs/cli.md", CLI_DOC);
                ctx.final = commit("docs");
                ctx.children = {};
                for (const id of ["t-2", "t-3", "t-4"]) ctx.children[id] = await childRun(h, ctx, id);
                await h.rpc("dagsubmit", {
                    channelid: ctx.channelId,
                    runid: ctx.runId,
                    title: "verify ended-row-changes",
                    parallelism: 1,
                    tasks: TASKS,
                });
                await waitForDispatch(h, ctx, "t-1");
                ctx.dagId = (await h.rpc("dagstatus", { channelid: ctx.channelId, runid: ctx.runId })).group.id;
                const done = (id) => ({ state: "done", merged: true, runid: ctx.children[id] });
                await seed(
                    h,
                    ctx,
                    { final: { state: "passed", round: FINAL_ROUND, commit: ctx.final, verifierrunid: VERIFIER_RUN } },
                    { "t-2": done("t-2"), "t-3": done("t-3"), "t-4": done("t-4"), "t-5": { state: "verify-failed", attempts: 1 } }
                );
                ctx.runBase = (await waveService(h, "object", "GetObject", [`run:${ctx.runId}`]))?.basecommit ?? "";
                await focusLead(h, ctx);
                // the digest records M on the lane's tip, t-3, and none on t-4; it is read again once patched
                ctx.patched = await patchDigest(
                    h,
                    `(d) => ({
                        ...d,
                        lanes: [["t-1"], ["t-2", "t-3"], ["t-4"], ["t-5"]],
                        report: { ...(d.report ?? {}), commits: [{ taskid: "t-3", commit: ${JSON.stringify(ctx.merge)} }] },
                    })`
                );
                await publish(h, ctx, "digest", [["child-ask-cleared", { taskid: "t-2" }]]);
                await polishNap(1500);
            } catch (e) {
                ctx.arrangeError = String(e?.message ?? e);
            }
            return ctx;
        },
        async assert(h, ctx) {
            const steps = [];
            const rec = (step, ok, detail) => steps.push({ step, ok: !!ok, detail: JSON.stringify(detail) });
            rec(
                "0. the repo's squash commit, the run's seeded tasks with their sealed files and the digest recording the lane's commit are in place",
                ctx.arrangeError == null && ctx.leadFocused === true && ctx.patched?.ok === true && ctx.runBase === ctx.base,
                ctx.arrangeError ?? { leadFocused: ctx.leadFocused, patched: ctx.patched, runBase: ctx.runBase, base: ctx.base }
            );
            if (ctx.arrangeError != null || ctx.leadFocused !== true) return steps;
            const short = (sha) => sha.slice(0, SHORT);
            const endedId = (task) => `ended:${ctx.runId}:${task}`;

            // 1. the lane's first task reads its lane tip's commit: its own file first with its diff, the other task's
            // file under Also in this commit, and the line naming the commit
            const shown1 = await showChanges(h, endedId("t-2"), `(${NOTE} ?? "").includes(${JSON.stringify(short(ctx.merge))})`);
            let own = null;
            if (shown1) {
                await h.ev(`${BODY}?.querySelector('[data-changes-file="internal/stats/counters.go"] [data-changes-toggle]')?.click()`);
                own = await polishWaitFor(h, `!!${BODY}?.querySelector('[data-changes-file="internal/stats/counters.go"] [data-changes-hunk]')`, 15000);
            }
            const read1 = await h.ev(READ_CHANGES);
            await h.shot("cdp-shots/ended-row-changes-1-commit.png");
            rec(
                "1. t-2's ended row, a lane's first task, lists its lane tip's commit: the line names it and t-2 → t-3, its own file is first and opens to its diff, t-3's file is under Also in this commit",
                shown1 &&
                    own === true &&
                    read1?.note.includes(short(ctx.merge)) &&
                    read1.note.includes("t-2 → t-3") &&
                    read1.hunkFiles[0] === "internal/stats/counters.go" &&
                    !read1.hunkFiles.includes("cmd/stats.go") &&
                    read1.also.includes("Also in this commit") &&
                    read1.alsoFiles.join() === "cmd/stats.go",
                { shown1, own, read1 }
            );

            // 2. Open on Diff opens the Diff surface on the commit's range: its parent to it, at the checkout root
            const button = read1?.button ?? null;
            await h.ev(`${BODY}?.querySelector("[data-rail-changes-view-diff]")?.click()`);
            const scope = await agentPage(
                h,
                `const D = await mod("app/view/agents/diffscopeatom.ts");
                const model = agentsModel();
                const until2 = await until(() => globalStore.get(model.surfaceAtom) === "files", 10000);
                return { surface: globalStore.get(model.surfaceAtom), until2, origin: globalStore.get(D.diffScopeAtom)?.repo?.origin ?? null };`
            );
            await polishNap(800);
            await h.shot("cdp-shots/ended-row-changes-2-open-on-diff.png");
            rec(
                "2. Open on Diff opens the Diff surface on that range: the run's origin, its checkout and the commit's parent to the commit",
                button === "Open on Diff" &&
                    scope?.until2 === true &&
                    scope.surface === "files" &&
                    scope.origin?.kind === "run" &&
                    scope.origin.runId === ctx.runId &&
                    scope.origin.baseCommit === ctx.base &&
                    scope.origin.headCommit === ctx.merge,
                { button, scope, base: ctx.base, merge: ctx.merge }
            );
            await h.goto("agent");

            // 3. a task whose lane has no recorded commit lists the files its run sealed, with the line saying why
            const shown3 = await showChanges(h, endedId("t-4"), `(${NOTE} ?? "").includes("No commit was recorded")`);
            // the line comes from the digest, before t-4's own run object (where the sealed files are) has loaded: the
            // body draws its skeleton until then, so the list is waited for as step 1 waits for its diff
            const listed3 = shown3
                ? await polishWaitFor(
                      h,
                      `[...(${BODY}?.querySelectorAll("span.truncate") ?? [])].some((s) => s.textContent.trim() === "docs/cli.md")`,
                      15000
                  )
                : false;
            const read3 = await h.ev(READ_CHANGES);
            await h.shot("cdp-shots/ended-row-changes-3-sealed.png");
            rec(
                "3. t-4's ended row, its lane with no commit recorded, lists the files its run sealed with no diffs, and the line says no commit was recorded",
                shown3 &&
                    read3?.note.includes("No commit was recorded for t-4's lane") &&
                    read3.sealed.includes("docs/cli.md") &&
                    read3.hunkFiles.length === 0 &&
                    read3.button === "",
                { shown3, listed3, read3 }
            );

            // 4. the ended verifier's row: the run's base to the commit Final verified, with its round
            const verifierId = `ended:${ctx.runId}:verifier:${VERIFIER_RUN}`;
            const shown4 = await showChanges(h, verifierId, `(${NOTE} ?? "").includes(${JSON.stringify(short(ctx.final))})`);
            const read4 = await h.ev(READ_CHANGES);
            await h.shot("cdp-shots/ended-row-changes-4-verifier.png");
            const files4 = [...(read4?.hunkFiles ?? [])].sort();
            rec(
                "4. the ended verifier's row lists the run's base to the commit Final verified: the line names it and its round, and the three files of both commits are listed",
                shown4 &&
                    read4?.note.includes(short(ctx.final)) &&
                    read4.note.includes(`round ${FINAL_ROUND}`) &&
                    files4.join() === ["cmd/stats.go", "docs/cli.md", "internal/stats/counters.go"].join() &&
                    read4.button === "Open on Diff",
                { shown4, read4 }
            );

            // 5. a finished row's Changes is read-only: no Reviewed tick or count, no comment layer, no Send bar. Its list
            // is a commit's, read at no live agent's checkout, so a tick or a note on it would belong to nothing. One file is
            // opened, so the closed row's header and the open card's are both drawn when this reads.
            const shown5 = await showChanges(h, verifierId, `(${NOTE} ?? "").includes(${JSON.stringify(short(ctx.final))})`);
            await h.ev(`(() => {
                const f = ${BODY}?.querySelector('[data-changes-file="internal/stats/counters.go"]');
                if (f && !f.hasAttribute("data-changes-open")) f.querySelector("[data-changes-toggle]")?.click();
            })()`);
            const opened5 = await polishWaitFor(
                h,
                `!!${BODY}?.querySelector('[data-changes-file="internal/stats/counters.go"][data-changes-open]')`,
                15000
            );
            const read5 = await h.ev(`(() => {
                const aside = ${ASIDE};
                const body = ${BODY};
                return {
                    headers: body?.querySelectorAll("[data-changes-file] [data-changes-toggle]").length ?? 0,
                    cards: body?.querySelectorAll("[data-changes-file][data-changes-open]").length ?? 0,
                    drawn: ${JSON.stringify(NO_REVIEW_OR_COMMENTS)}.filter((s) => aside?.querySelector(s) != null),
                };
            })()`);
            await h.shot("cdp-shots/ended-row-changes-5-read-only.png");
            rec(
                "5. the ended verifier's row, with its files' headers drawn (one open as a card), draws no Reviewed tick or count, no comment + or count badge and no Send bar",
                shown5 && opened5 === true && read5?.headers === 3 && read5.cards === 1 && read5.drawn.length === 0,
                { shown5, opened5, read5 }
            );
            return steps;
        },
        async teardown(h, ctx) {
            await teardownFixtureRun(h, ctx, "ended-row-changes", {
                what: "restore RpcApi.DagStatusCommand, the rail's and the tree's keys and the viewport",
                fn: async () => {
                    await h.ev(RESTORE_STUB);
                    await h.ev(restoreKey(RAIL_VISIBLE_KEY, ctx.prevRail));
                    await h.ev(restoreKey(RAIL_SECTIONS_KEY, ctx.prevSections));
                    await h.ev(restoreKey(TREE_COLLAPSED_KEY, ctx.prevCollapsed));
                    await h.cdp("Emulation.clearDeviceMetricsOverride", {});
                },
            });
        },
    };

    return [scenario];
}
