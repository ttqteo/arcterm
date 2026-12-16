// rail-changes-big: the Agent panel's Changes tab on a branch that carries far more files than the tab draws. A branch
// measured from an old base listed 15,434 files and froze the window for over a minute (2026-12-16): the tab now draws
// its first CHANGES_DRAW_MAX (200) files and names the rest on one line whose button opens the Diff surface.
//
// The fixture is a temp repo (`main`, one seed commit) with a linked worktree on `feat/big`, the agent's checkout. Five
// minutes after the seed the branch adds BIG files in three folders in one commit; the pi agent's session starts ten
// minutes in, and after it one uncommitted edit changes README.md. So the Session list is that one file, and the Branch
// list is the BIG added files plus README.md.
//
// `kit` is the rail-changes-review scenario's (RCR_KIT in scenarios.mjs): the roster fixture file, the rail's aside, the
// reload, show and Changes-tab helpers, the waits and the storage keys.
//
// Steps:
//   0. the Session view lists its one file and no "more" line
//   1. Branch: while its list is read the tab draws the skeleton, never "No changes"; then the bar counts every file, the
//      tab draws 200 of them, and the line under the last reads "<rest> more files" with View diff
//   2. Session again: one file, no "more" line
// verify.mjs pins the viewport before a scenario, so none is set here.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const AGENT = "fx-rcb";
const BLOCK = "fx-blk-rcb";
const PROJECT = "verify-rail-big";
// the tab's cap (railchangesmodel.ts CHANGES_DRAW_MAX) and the files the branch adds, well past it
const DRAW_MAX = 200;
const BIG = 260;
const FOLDERS = ["alpha", "beta", "gamma"];

function rcbGit(dir, args, when) {
    const env = when == null ? process.env : { ...process.env, GIT_AUTHOR_DATE: `@${when} +0000`, GIT_COMMITTER_DATE: `@${when} +0000` };
    return execFileSync("git", ["-C", dir, ...args], { stdio: "pipe", env }).toString();
}

function rcbFixture(base) {
    const repo = join(base, "repo");
    const wt = join(base, "big-wt");
    const logs = join(base, "transcripts");
    for (const dir of [repo, logs]) mkdirSync(dir, { recursive: true });
    const t0 = Math.floor(Date.now() / 1000) - 2 * 3600;
    const at = (min) => t0 + min * 60;
    const put = (dir, name, text) => {
        mkdirSync(join(dir, name, ".."), { recursive: true });
        writeFileSync(join(dir, name), text);
    };
    const commit = (dir, min, message) => {
        rcbGit(dir, ["add", "-A"]);
        rcbGit(dir, ["commit", "-q", "-m", message], at(min));
    };
    rcbGit(repo, ["init", "-q", "--initial-branch=main"]);
    for (const [key, value] of [
        ["user.email", "v@v"],
        ["user.name", "v"],
        ["commit.gpgsign", "false"],
        ["core.autocrlf", "false"],
    ]) {
        rcbGit(repo, ["config", key, value]);
    }
    put(repo, "README.md", "# big branch\n");
    commit(repo, 0, "seed");
    rcbGit(repo, ["worktree", "add", "-q", "-b", "feat/big", wt]);
    for (let i = 0; i < BIG; i++) {
        put(wt, `${FOLDERS[i % FOLDERS.length]}/file${String(i).padStart(3, "0")}.txt`, `line ${i}\n`);
    }
    commit(wt, 5, "add many files");
    // after the session start: the one file the Session view lists
    put(wt, "README.md", "# big branch\n\nedited in the session\n");
    const transcript = join(logs, "rcb.jsonl");
    writeFileSync(
        transcript,
        JSON.stringify({
            type: "user",
            cwd: wt,
            timestamp: new Date(at(10) * 1000).toISOString(),
            message: { role: "user", content: [{ type: "text", text: "touch the readme" }] },
        }) + "\n"
    );
    return { repo, wt, transcript };
}

export default function (kit) {
    const {
        TREE_RAIL_FIXTURE,
        RWF_ASIDE,
        ahReload,
        rwfShow,
        rccOpenChanges,
        polishWaitFor,
        polishNap,
        restoreStorageKey,
        RAIL_VISIBLE_KEY,
        RAIL_RANGE_KEY,
        GRID_KEY,
        GRID_EMPTY,
    } = kit;
    const keys = [RAIL_VISIBLE_KEY, RAIL_RANGE_KEY, "agent.rail.tab", GRID_KEY];
    const sel = (s) => `${RWF_ASIDE}?.querySelector(${JSON.stringify(s)})`;

    // What the Changes tab draws right now
    const SNAPSHOT = `(() => {
        const aside = ${RWF_ASIDE};
        const body = aside?.querySelector("[data-rail-changes]");
        const flat = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();
        const more = body?.querySelector("[data-changes-more]");
        return {
            range: aside?.querySelector('[data-changes-range][aria-checked="true"]')?.getAttribute("data-changes-range") ?? null,
            line: flat(body?.querySelector("[data-rail-changes-line]")) || null,
            rows: body?.querySelectorAll("[data-rail-changes-hunks] [data-changes-file]").length ?? 0,
            more: more == null ? null : flat(more.querySelector("span")),
            moreButton: more == null ? null : flat(more.querySelector("button")),
            loading: !!body?.querySelector("[data-rail-branch-loading]"),
            noChanges: /No changes/.test(flat(body)),
        };
    })()`;

    const scenario = {
        name: "rail-changes-big",
        surface: "agent",
        async arrange(h) {
            const base = mkdtempSync(join(tmpdir(), "vrcb-"));
            const ctx = {
                base,
                prevFixture: existsSync(TREE_RAIL_FIXTURE) ? readFileSync(TREE_RAIL_FIXTURE, "utf8") : null,
                prevKeys: {},
            };
            try {
                for (const k of keys) {
                    ctx.prevKeys[k] = await h.ev(`localStorage.getItem(${JSON.stringify(k)})`);
                }
                Object.assign(ctx, rcbFixture(base));
                mkdirSync(new URL(".", TREE_RAIL_FIXTURE), { recursive: true });
                const roster = [
                    {
                        id: AGENT,
                        name: "big branch agent",
                        blockId: BLOCK,
                        transcriptPath: ctx.transcript,
                        project: PROJECT,
                        task: "touch the readme",
                        state: "idle",
                        agent: "pi",
                        model: "sonnet",
                        idleSince: Date.now() - 60_000,
                    },
                ];
                writeFileSync(TREE_RAIL_FIXTURE, JSON.stringify(roster, null, 2));
                ctx.wroteFixture = true;
                await h.ev(`(() => {
                    localStorage.setItem(${JSON.stringify(RAIL_VISIBLE_KEY)}, "true");
                    localStorage.setItem(${JSON.stringify(RAIL_RANGE_KEY)}, ${JSON.stringify('"session"')});
                    localStorage.removeItem("agent.rail.tab");
                    localStorage.setItem(${JSON.stringify(GRID_KEY)}, ${JSON.stringify(JSON.stringify(GRID_EMPTY))});
                })()`);
                if (!(await ahReload(h))) throw new Error("the page did not come back after the reload");
                await h.goto("agent");
                ctx.inRoster = await polishWaitFor(h, `!!document.querySelector('[data-agent-terminal="${AGENT}"]')`, 15000);
                if (!ctx.inRoster) return ctx;
                ctx.shown = await rwfShow(h, AGENT);
                ctx.changes = ctx.shown && (await rccOpenChanges(h, "[data-rail-changes-hunks]"));
            } catch (e) {
                ctx.arrangeError = String(e?.message ?? e);
            }
            return ctx;
        },
        async assert(h, ctx) {
            const steps = [];
            const rec = (step, ok, detail) =>
                steps.push({ step, ok: ok === true, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
            if (ctx.arrangeError != null || ctx.inRoster !== true || ctx.changes !== true) {
                rec("0. the fixture agent's Changes tab draws its Session view", false, ctx.arrangeError ?? { inRoster: ctx.inRoster, shown: ctx.shown, changes: ctx.changes });
                return steps;
            }
            const shot = (name) => h.shot(`cdp-shots/rail-changes-big-${name}.png`);
            const click = (s) => h.ev(`(() => { const el = ${sel(s)}; el?.click(); return el != null; })()`);
            const snap = () => h.ev(SNAPSHOT);
            const waitFor = (cond, ms = 20000) => polishWaitFor(h, `(() => { const s = ${SNAPSHOT}; return ${cond}; })()`, ms);
            const total = BIG + 1;
            try {
                // --- 0. Session -------------------------------------------------------------------------------------
                const session = await waitFor(`s.range === "session" && s.rows === 1`);
                const s0 = await snap();
                await polishNap(300);
                await shot("0-session");
                rec("0. the Session view lists its one file and no \"more\" line", session && s0.rows === 1 && s0.more == null, s0);

                // --- 1. Branch --------------------------------------------------------------------------------------
                // the frames right after the click: the skeleton while the list is read, never "No changes"
                const clicked = await click('[data-changes-range="branch"]');
                const early = await h.ev(`(async () => {
                    const seen = [];
                    for (let i = 0; i < 40; i++) {
                        await new Promise((r) => requestAnimationFrame(r));
                        const s = ${SNAPSHOT};
                        seen.push({ loading: s.loading, noChanges: s.noChanges, rows: s.rows });
                        if (s.rows > 0) break;
                    }
                    return seen;
                })()`);
                const branch = await waitFor(`s.range === "branch" && s.rows === ${DRAW_MAX} && s.more != null`);
                const s1 = await snap();
                await h.ev(`${sel("[data-changes-more]")}?.scrollIntoView({ block: "center" })`);
                await polishNap(300);
                await shot("1-branch-more");
                const neverEmpty = Array.isArray(early) && early.every((f) => !f.noChanges);
                rec(
                    `1. Branch draws the skeleton while its list is read (never "No changes"), then counts ${total} files in the bar, draws ${DRAW_MAX} and reads "${total - DRAW_MAX} more files" with View diff`,
                    clicked &&
                        neverEmpty &&
                        branch &&
                        (s1.line ?? "").startsWith(`${total} files`) &&
                        s1.rows === DRAW_MAX &&
                        s1.more === `${total - DRAW_MAX} more files` &&
                        (s1.moreButton ?? "").startsWith("View diff"),
                    { clicked, neverEmpty, early: early?.slice?.(0, 6), ...s1 }
                );

                // --- 2. Session again -------------------------------------------------------------------------------
                const back = await click('[data-changes-range="session"]');
                const sessionAgain = await waitFor(`s.range === "session" && s.rows === 1`);
                const s2 = await snap();
                rec("2. Session again lists its one file and no \"more\" line", back && sessionAgain && s2.more == null, s2);
            } catch (e) {
                rec("a step threw", false, String(e?.message ?? e));
            }
            return steps;
        },
        async teardown(h, ctx) {
            const step = async (what, fn) => {
                try {
                    await fn();
                } catch (e) {
                    console.error(`rail-changes-big teardown: ${what} failed: ${e?.message ?? e}`);
                }
            };
            await step("restore the keys", async () => {
                for (const [k, v] of Object.entries(ctx.prevKeys ?? {})) {
                    await h.ev(restoreStorageKey(k, v));
                }
            });
            if (ctx.wroteFixture) {
                await step("restore the fixture roster", () =>
                    ctx.prevFixture != null ? writeFileSync(TREE_RAIL_FIXTURE, ctx.prevFixture) : rmSync(TREE_RAIL_FIXTURE, { force: true })
                );
            }
            await step("reload onto the restored roster", () => ahReload(h));
            await step("go to the Agent surface", () => h.goto("agent"));
            await step("remove the temp dir", () => rmSync(ctx.base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
        },
    };

    return [scenario];
}
