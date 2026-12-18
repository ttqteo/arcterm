// A run queued to start at a set time (docs/superpowers/specs/2026-12-18-run-start-at-design.md, "Where it shows").
//
//   run-start-at: an entry whose time is ahead reads `Queued · at <time>` on the Agent tree; an entry arcterm first sees
//                 more than 15 minutes past its time is held, `Blocked · Missed <time>` in the warning tone; Run next on
//                 it clears the time and it waits like any entry, `Queued #N`.
//
// `kit` is scenarios.mjs's RUN_START_KIT (see scenarios-run-start-choice.mjs for what it holds); this module takes only
// rqList from it. The entries are queued over RPC with their time (`at`, unix ms): `wsh runs start --at` refuses a time in
// the past, the queue does not, so the missed one is queued an hour late. Both are quick runs held by deferstart, and the
// cap is held full, so neither ever starts.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const RPC = { timeout: 30000 };
const PROJECT = "verify-run-start-at";
const GOAL_AHEAD = "verify run-start-at: the entry whose time is ahead";
const GOAL_MISSED = "verify run-start-at: the entry whose time was missed";
const FILL_GOAL = "verify run-start-at: the run that fills the cap";
const OURS = [GOAL_AHEAD, GOAL_MISSED];

const nap = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(h, expr, ms) {
    for (let waited = 0; waited < ms; waited += 250) {
        if (await h.ev(expr).catch(() => false)) return true;
        await nap(250);
    }
    return false;
}

// the label rule of pkg/runqueue AtLabel and runqueuemodel.ts atLabel, on this machine's clock, which is the app's
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function atLabel(at, now) {
    const t = new Date(at);
    const n = new Date(now);
    const clock = `${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")}`;
    const days = (Date.UTC(t.getFullYear(), t.getMonth(), t.getDate()) - Date.UTC(n.getFullYear(), n.getMonth(), n.getDate())) / 86_400_000;
    if (days === 0) return clock;
    const day = WEEKDAYS[t.getDay()];
    return Math.abs(days) <= 6 ? `${day} ${clock}` : `${day} ${MONTHS[t.getMonth()]} ${t.getDate()} ${clock}`;
}

// a queued row's second line and whether it is drawn in the warning tone, scrolled into the tree's view first
const rowFacts = (id) => `(() => {
    const row = document.querySelector('[data-run-queue-row="${id}"]');
    if (!row) return null;
    row.scrollIntoView({ block: "nearest" });
    const meta = row.querySelector("[data-run-queue-meta]");
    return { meta: meta?.textContent ?? "", warning: meta?.classList.contains("text-warning") ?? false };
})()`;

const runStartAtScenario = (kit) => ({
    name: "run-start-at",
    surface: "agent",
    async arrange(h) {
        const ctx = { dirs: [], channelIds: [], entryIds: [] };
        // a throw past this point still returns ctx, so teardown removes whatever was already made
        try {
            // entries an earlier, interrupted run of this scenario left in the shared dev store
            for (const e of await kit.rqList(h)) {
                if (OURS.includes(e.data?.goal)) await h.rpc("runqueueremove", { id: e.id });
            }
            const dir = mkdtempSync(join(tmpdir(), `${PROJECT}-`));
            const fillDir = mkdtempSync(join(tmpdir(), `${PROJECT}-fill-`));
            ctx.dirs.push(dir, fillDir);
            ctx.prevMax = (await h.rpc("getfullconfig", null))?.settings?.["runs:maxactive"] ?? null;
            const wslist = await h.rpc("workspacelist", null);
            ctx.workspaceId = wslist[0].workspacedata.oid;

            // The cap is held full by a quick run held by deferstart (it spawns nothing and counts as active), so Run
            // next on the missed entry leaves it waiting for room rather than starting it.
            const fillCh = await h.rpc("createchannel", { name: `${PROJECT}-fill`, projectpath: fillDir });
            ctx.channelIds.push(fillCh.oid);
            await h.rpc(
                "createrun",
                { channelid: fillCh.oid, workspaceid: ctx.workspaceId, goal: FILL_GOAL, runtime: "claude", mode: "quick", deferstart: true },
                RPC
            );
            ctx.active = (await h.rpc("runqueuelist", null))?.active ?? 0;
            if (ctx.active < 1) throw new Error("the run that fills the cap is not counted as active");
            await h.rpc("setconfig", { "runs:maxactive": ctx.active });

            const ch = await h.rpc("createchannel", { name: PROJECT, projectpath: dir });
            ctx.channelIds.push(ch.oid);
            const data = { channelid: ch.oid, workspaceid: ctx.workspaceId, runtime: "claude", mode: "quick", deferstart: true };
            const now = Date.now();
            ctx.now = now;
            // three hours on, to the minute: the row names hours and minutes
            ctx.aheadAt = Math.floor((now + 3 * 3600_000) / 60_000) * 60_000;
            ctx.missedAt = Math.floor((now - 3600_000) / 60_000) * 60_000;
            const ahead = await h.rpc("runqueueadd", { data: { ...data, goal: GOAL_AHEAD }, at: ctx.aheadAt }, RPC);
            ctx.aheadId = ahead.id;
            ctx.entryIds.push(ahead.id);
            const missed = await h.rpc("runqueueadd", { data: { ...data, goal: GOAL_MISSED }, at: ctx.missedAt }, RPC);
            ctx.missedId = missed.id;
            ctx.entryIds.push(missed.id);
        } catch (e) {
            ctx.arrangeError = String(e?.message ?? e);
        }
        return ctx;
    },
    async assert(h, ctx) {
        const steps = [];
        const rec = (step, ok, detail) => steps.push({ step, ok: !!ok, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
        rec(
            "0. the cap is full, and two quick entries are queued: one three hours ahead, one an hour past its time",
            ctx.arrangeError == null,
            ctx.arrangeError ?? { active: ctx.active, ahead: ctx.aheadId, missed: ctx.missedId }
        );
        if (ctx.arrangeError != null) return steps;

        try {
            const aheadLabel = atLabel(ctx.aheadAt, ctx.now);
            const missedReason = `Missed ${atLabel(ctx.missedAt, ctx.now)}`;

            // 1. the queue holds the one waiting with its time, and has held the other as missed (adding it pokes the
            // loop, which sees it more than 15 minutes late)
            let ahead = null;
            let missed = null;
            for (let waited = 0; waited < 20000; waited += 250) {
                const list = await kit.rqList(h);
                ahead = list.find((e) => e.id === ctx.aheadId) ?? null;
                missed = list.find((e) => e.id === ctx.missedId) ?? null;
                if (missed?.state === "blocked") break;
                await nap(250);
            }
            rec(
                `1. the queue keeps the entry ahead waiting with its time, and holds the late one blocked as "${missedReason}" with its time kept`,
                ahead?.state === "waiting" &&
                    ahead.at === ctx.aheadAt &&
                    missed?.state === "blocked" &&
                    missed.reason === missedReason &&
                    !missed.blockedon &&
                    missed.at === ctx.missedAt,
                { ahead, missed, missedReason }
            );

            // 2. on the Agent tree the entry ahead reads `Queued · at <time>` and the missed one `Blocked · Missed <time>`
            // in the warning tone
            await waitFor(
                h,
                `document.querySelector('[data-run-queue-row="${ctx.aheadId}"]') != null && document.querySelector('[data-run-queue-row="${ctx.missedId}"]') != null`,
                15000
            );
            const wantMissed = `Blocked · ${missedReason}`;
            await waitFor(h, `(${rowFacts(ctx.missedId)})?.meta === ${JSON.stringify(wantMissed)}`, 10000);
            const aheadRow = await h.ev(rowFacts(ctx.aheadId));
            const missedRow = await h.ev(rowFacts(ctx.missedId));
            await h.shot("cdp-shots/run-start-at-1-rows.png");
            rec(
                `2. the Agent tree reads "Queued · at ${aheadLabel}" for the entry ahead and "${wantMissed}" in the warning tone for the missed one`,
                aheadRow?.meta === `Queued · at ${aheadLabel}` &&
                    aheadRow.warning === false &&
                    missedRow?.meta === wantMissed &&
                    missedRow.warning === true,
                { aheadRow, missedRow, wantAhead: `Queued · at ${aheadLabel}`, wantMissed }
            );

            // 3. Run next on the missed entry clears its time: it waits again like any entry and its row reads Queued #N
            await h.rpc("runqueuerunnext", { id: ctx.missedId });
            let moved = null;
            for (let waited = 0; waited < 10000; waited += 250) {
                moved = (await kit.rqList(h)).find((e) => e.id === ctx.missedId) ?? null;
                if (moved?.state === "waiting") break;
                await nap(250);
            }
            await waitFor(h, `(${rowFacts(ctx.missedId)})?.meta?.startsWith("Queued #")`, 10000);
            const movedRow = await h.ev(rowFacts(ctx.missedId));
            await h.shot("cdp-shots/run-start-at-2-run-next.png");
            rec(
                "3. Run next on the missed entry clears its time: it waits for room like any entry, and its row reads Queued #N",
                moved?.state === "waiting" && !moved.at && /^Queued #\d+$/.test(movedRow?.meta ?? "") && movedRow.warning === false,
                { moved, movedRow }
            );
        } catch (err) {
            rec("the scenario stopped early: a page call failed", false, String(err?.message ?? err));
        }
        return steps;
    },
    async teardown(h, ctx) {
        const failures = [];
        const attempt = async (what, fn) => {
            try {
                await fn();
            } catch (e) {
                failures.push(`${what}: ${String(e?.message ?? e)}`);
            }
        };
        // the entries go before the cap is restored, so restoring it cannot start one
        await attempt("remove the entries", async () => {
            for (const e of await kit.rqList(h)) {
                if (ctx.entryIds.includes(e.id) || OURS.includes(e.data?.goal)) await h.rpc("runqueueremove", { id: e.id });
            }
        });
        for (const channelId of ctx.channelIds) {
            await attempt("cancel the runs", async () => {
                const runs = (await h.rpc("getchannelruns", { channelid: channelId }))?.runs ?? [];
                for (const run of runs) {
                    if (run.status !== "cancelled") await h.rpc("cancelrun", { channelid: channelId, runid: run.id });
                }
            });
            await attempt("delete the channel", () => h.rpc("deletechannel", { channelid: channelId }));
        }
        if ("prevMax" in ctx) {
            await attempt("restore runs:maxactive", () => h.rpc("setconfig", { "runs:maxactive": ctx.prevMax }));
        }
        for (const dir of ctx.dirs) {
            await attempt("remove the temp dir", () => rmSync(dir, { recursive: true, force: true }));
        }
        await attempt("go home", () => h.goto("cockpit"));
        if (failures.length > 0) throw new Error(failures.join("; "));
    },
});

export default function (kit) {
    return [runStartAtScenario(kit)];
}
