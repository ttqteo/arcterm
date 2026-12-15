// rail-changes-review: the Agent panel's Changes tab, reviewed and commented on in place (docs/superpowers/specs/
// 2026-12-15-rail-changes-enhance-design.md, plan docs/superpowers/plans/2026-12-15-rail-changes-enhance.md). This file
// holds the fixture and its first two steps (Task 2), then the Reviewed steps 1-5 (Task 4); the comment and one-commit
// steps 6-13 land with Task 6, which also registers the module in scenarios.mjs. No step ever presses Send: with no live
// agent it would start a new one.
//
// The fixture is a temp repo (`main`, one seed commit) with a linked worktree on `feat/review`, the agent's checkout. One
// pi agent works there (a Claude agent with no edits of its own lists no session files; a pi agent's list is its checkout
// since the session's start), whose one-line transcript gives the cwd and the session's start, ten minutes after the seed.
// After the session start the branch holds three dated commits:
//   1. edits src/app.ts near its top (a 60-line file, so the hunk leaves lines 7-47 unshown)
//   2. is empty (git commit --allow-empty): the rail lists it, and it has no file changes
//   3. adds lib/util.ts
// and one uncommitted edit changes src/app.ts again far below the first (lines 48-55 are its hunk). The Session list is
// the seed to the working tree: src/app.ts (both edits, two hunks) and lib/util.ts. The session starts on the commit the
// branch was cut from, so the Branch list holds the same two files: the views are told apart by the range switch and the
// commits' root row ("session started here" / "branched off here"), not by their lists.
//
// `kit` is one flat object, built where scenarios.mjs registers this module; every member is a helper scenarios.mjs
// already has for rail-changes-hunks and rail-changes-commits:
//   TREE_RAIL_FIXTURE  the roster fixture file (a URL): the agents the dev app lists
//   RWF_ASIDE          the JS expression of the rail's <aside aria-label="Agent details">, which a read scopes to
//   ahReload           reloads the page and resolves true once the shell is back up
//   rwfShow            shows an agent by its id (uireveal agent:<id>) and resolves true once its terminal is on screen
//   rccOpenChanges     opens the shown agent's Changes tab, repeating the click until `until` (a selector) is drawn
//   polishWaitFor      polishWaitFor(h, expr, ms): polls a page expression until it is truthy
//   polishNap          polishNap(ms): a pause
//   restoreStorageKey  restoreStorageKey(key, prev): the page expression that puts a localStorage key back
//   RAIL_VISIBLE_KEY, RAIL_RANGE_KEY, GRID_KEY, GRID_EMPTY: the rail's open flag, its Session / Branch choice, and the
//                      saved agent grids with the empty one that shows each agent alone
// The scenario also touches "agent.rail.tab" (the default tab) and the two stores read once at module load, the comments
// (diff.comments.pending) and the Reviewed marks (diff.review.marks): cleared before the reload that gives it fresh
// module state, and put back in teardown (a step of a later task that writes another key adds it to `keys`).
//
// Steps:
//   0.  the fixture agent's Changes tab draws its hunks in the Session view: the bar's line counts its two files
//   0b. switched to Branch, the list holds the branch's files; then back to Session
//   1.  ticking src/app.ts in the Session view turns its tick on, and the count reads 1/<files> reviewed
//   2.  View diff opens the Diff surface, whose changed-file list shows src/app.ts reviewed (the shared subject); back
//   3.  in Branch the count is its own (0/<branch files>); back in Session it is 1 again
//   4.  the file edited on disk and the rail reading again: its tick draws stale and the count drops (the edit is undone
//       after, so the later steps see the layout above)
//   5.  Clear empties the count and takes every mark, a stale one too
// verify.mjs pins the viewport before a scenario, so none is set here.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const AGENT = "fx-rcr";
const BLOCK = "fx-blk-rcr";
const PROJECT = "verify-rail-review";
const COMMENTS_KEY = "diff.comments.pending";
const REVIEW_KEY = "diff.review.marks";
const APP = "src/app.ts";
const UTIL = "lib/util.ts";
// the line a note can be seeded on that no hunk shows (the first edit's hunk ends at line 6, the uncommitted one starts at 48)
const FAR_LINE = 30;
const APP_LINES = 60;
const MINUS = "−";

const appLine = (i) => `const a${i} = ${i};`;
const appText = (edit) => {
    const lines = Array.from({ length: APP_LINES }, (_, i) => appLine(i));
    for (const [i, text] of Object.entries(edit ?? {})) lines[Number(i)] = text;
    return lines.join("\n") + "\n";
};

// The repo's own identity and no signing or line-ending conversion, so a commit (the fixture's, or the app's Commit…) works
// on any machine and the files read the same everywhere
function rcrGit(dir, args, when) {
    const env = when == null ? process.env : { ...process.env, GIT_AUTHOR_DATE: `@${when} +0000`, GIT_COMMITTER_DATE: `@${when} +0000` };
    return execFileSync("git", ["-C", dir, ...args], { stdio: "pipe", env }).toString();
}

// the files `git diff <ref>` (that commit to the working tree) lists, with the added and removed lines the rail's bar sums
function numstat(dir, ref) {
    const rows = rcrGit(dir, ["diff", "--numstat", ref])
        .split(/\r?\n/)
        .filter(Boolean)
        .map((l) => l.split("\t"));
    return {
        files: rows.map((r) => r[2]).sort(),
        adds: rows.reduce((n, r) => n + Number(r[0]), 0),
        dels: rows.reduce((n, r) => n + Number(r[1]), 0),
    };
}

function rcrFixture(base) {
    const repo = join(base, "repo");
    const wt = join(base, "review-wt");
    // outside every repo, so the transcript is not among the files a worktree lists as uncommitted
    const logs = join(base, "transcripts");
    for (const dir of [repo, logs]) mkdirSync(dir, { recursive: true });
    const t0 = Math.floor(Date.now() / 1000) - 2 * 3600;
    const at = (min) => t0 + min * 60;
    const put = (dir, name, text) => {
        mkdirSync(join(dir, name, ".."), { recursive: true });
        writeFileSync(join(dir, name), text);
    };
    const commit = (dir, min, message, ...extra) => {
        rcrGit(dir, ["add", "-A"]);
        rcrGit(dir, ["commit", "-q", ...extra, "-m", message], at(min));
        return rcrGit(dir, ["rev-parse", "HEAD"]).trim();
    };

    rcrGit(repo, ["init", "-q", "--initial-branch=main"]);
    for (const [key, value] of [
        ["user.email", "v@v"],
        ["user.name", "v"],
        ["commit.gpgsign", "false"],
        ["core.autocrlf", "false"],
    ]) {
        rcrGit(repo, ["config", key, value]);
    }
    put(repo, "README.md", "# review demo\n");
    put(repo, APP, appText());
    const seed = commit(repo, 0, "seed");
    rcrGit(repo, ["worktree", "add", "-q", "-b", "feat/review", wt]);

    // after the session start (ten minutes in): an edit near the top of app.ts, an empty commit, a new file
    put(wt, APP, appText({ 2: "const a2 = 200; // changed in the first commit" }));
    const first = commit(wt, 20, "tighten the first constant");
    const empty = commit(wt, 30, "empty: nothing to review", "--allow-empty");
    put(wt, UTIL, "export function clamp(n: number, lo: number, hi: number) {\n    return Math.min(Math.max(n, lo), hi);\n}\n");
    const util = commit(wt, 40, "add clamp");
    // the one uncommitted edit: another hunk of app.ts, far below the first (a changed line and an added one)
    const text = appText({ 2: "const a2 = 200; // changed in the first commit" }).split("\n");
    text[50] = "const a50 = 5000; // uncommitted";
    text.splice(51, 0, "const extra = true;");
    put(wt, APP, text.join("\n"));

    const mergeBase = rcrGit(wt, ["merge-base", "main", "HEAD"]).trim();
    const transcript = join(logs, "rcr.jsonl");
    writeFileSync(
        transcript,
        JSON.stringify({
            type: "user",
            cwd: wt,
            timestamp: new Date(at(10) * 1000).toISOString(),
            message: { role: "user", content: [{ type: "text", text: "review the app" }] },
        }) + "\n"
    );
    return {
        repo,
        wt,
        transcript,
        seed,
        mergeBase,
        commits: { first, empty, util },
        far: { line: FAR_LINE, text: appLine(FAR_LINE - 1) },
        // what the two views list: the session's start is the seed, and so is the branch's merge base
        session: numstat(wt, seed),
        branch: numstat(wt, mergeBase),
    };
}

// the bar's line as the tab draws it: the file count, then the added and removed lines
const barLine = ({ files, adds, dels }) => `${files.length} ${files.length === 1 ? "file" : "files"} +${adds} ${MINUS}${dels}`;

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
    // every key arrange reads and teardown puts back
    const keys = [RAIL_VISIBLE_KEY, RAIL_RANGE_KEY, "agent.rail.tab", GRID_KEY, COMMENTS_KEY, REVIEW_KEY];
    const sel = (s) => `${RWF_ASIDE}?.querySelector(${JSON.stringify(s)})`;

    // What the Changes tab says right now, read in the page
    const SNAPSHOT = `(() => {
        const aside = ${RWF_ASIDE};
        const body = aside?.querySelector("[data-rail-changes]");
        const flat = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();
        return {
            hunks: !!body?.querySelector("[data-rail-changes-hunks]"),
            line: flat(body?.querySelector("[data-rail-changes-line]")) || null,
            files: [...new Set([...(body?.querySelectorAll("[data-rail-changes-hunks] [data-changes-file]") ?? [])].map((e) => e.getAttribute("data-changes-file")))].sort(),
            range: aside?.querySelector('[data-changes-range][aria-checked="true"]')?.getAttribute("data-changes-range") ?? null,
            root: flat(aside?.querySelector("[data-rail-commit-root]")) || null,
            commits: aside?.querySelectorAll("[data-rail-commit]").length ?? 0,
            failed: flat(body?.querySelector("[data-rail-changes-patch-failed]")) || null,
        };
    })()`;

    // The Reviewed marks as the tab draws them: the count (its numbers are attributes, so a reader never parses the text),
    // Clear, and each file's tick with its state (none / ok / stale)
    const REVIEW = `(() => {
        const aside = ${RWF_ASIDE};
        const flat = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();
        const count = aside?.querySelector("[data-rail-changes-reviewed]");
        const ticks = [...(aside?.querySelectorAll("[data-rail-review-tick]") ?? [])];
        return {
            done: count == null ? null : Number(count.getAttribute("data-done")),
            total: count == null ? null : Number(count.getAttribute("data-total")),
            text: count == null ? null : flat(count),
            clear: !!aside?.querySelector("[data-rail-review-clear]"),
            ticks: Object.fromEntries(ticks.map((e) => [e.getAttribute("data-rail-review-tick"), e.getAttribute("data-state")])),
            tickTitles: Object.fromEntries(ticks.map((e) => [e.getAttribute("data-rail-review-tick"), e.getAttribute("title")])),
        };
    })()`;
    // the Diff surface's changed-file list, once it is on screen: its rows' review states and its own count
    const DIFF_LIST = `(() => {
        const rows = [...document.querySelectorAll("[data-changed-file-row]")];
        const progress = document.querySelector("[data-files-reviewed]");
        return {
            list: !!document.querySelector("[data-file-list]"),
            states: Object.fromEntries(rows.map((r) => [r.getAttribute("data-changed-file-row"), r.getAttribute("data-review-state")])),
            done: progress == null ? null : Number(progress.getAttribute("data-done")),
            total: progress == null ? null : Number(progress.getAttribute("data-total")),
        };
    })()`;

    const scenario = {
        name: "rail-changes-review",
        surface: "agent",
        async arrange(h) {
            const base = mkdtempSync(join(tmpdir(), "vrcr-"));
            const ctx = {
                base,
                prevFixture: existsSync(TREE_RAIL_FIXTURE) ? readFileSync(TREE_RAIL_FIXTURE, "utf8") : null,
                prevKeys: {},
            };
            // a throw past this point still returns ctx, so teardown removes whatever was already made
            try {
                for (const k of keys) {
                    ctx.prevKeys[k] = await h.ev(`localStorage.getItem(${JSON.stringify(k)})`);
                }
                Object.assign(ctx, rcrFixture(base));
                mkdirSync(new URL(".", TREE_RAIL_FIXTURE), { recursive: true });
                const roster = [
                    {
                        id: AGENT,
                        name: "review agent",
                        blockId: BLOCK,
                        transcriptPath: ctx.transcript,
                        project: PROJECT,
                        task: "review the app",
                        state: "idle",
                        agent: "pi",
                        model: "sonnet",
                        idleSince: Date.now() - 60_000,
                    },
                ];
                writeFileSync(TREE_RAIL_FIXTURE, JSON.stringify(roster, null, 2));
                ctx.wroteFixture = true;
                // a known rail: open, on the Session range, the default tab, an empty grid so the agent is shown alone; the
                // comment and Reviewed stores read their keys once at module load, so they are cleared before the reload
                // that gives this scenario fresh module state
                await h.ev(`(() => {
                    localStorage.setItem(${JSON.stringify(RAIL_VISIBLE_KEY)}, "true");
                    localStorage.setItem(${JSON.stringify(RAIL_RANGE_KEY)}, ${JSON.stringify('"session"')});
                    localStorage.removeItem("agent.rail.tab");
                    localStorage.setItem(${JSON.stringify(GRID_KEY)}, ${JSON.stringify(JSON.stringify(GRID_EMPTY))});
                    localStorage.removeItem(${JSON.stringify(COMMENTS_KEY)});
                    localStorage.removeItem(${JSON.stringify(REVIEW_KEY)});
                })()`);
                // the roster is read once per page load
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
            const ready = ctx.arrangeError == null && ctx.inRoster === true && ctx.changes === true;
            if (!ready) {
                rec(
                    "0. the fixture agent's Changes tab draws its hunks in the Session view",
                    false,
                    ctx.arrangeError ?? { inRoster: ctx.inRoster, shown: ctx.shown, changes: ctx.changes }
                );
                return steps;
            }
            const shot = (name) => h.shot(`cdp-shots/rail-changes-review-${name}.png`);
            const click = (s) => h.ev(`(() => { const el = ${sel(s)}; el?.click(); return el != null; })()`);
            const snap = () => h.ev(SNAPSHOT);
            // the view `range` once the bar's line counts `want`'s files
            const waitView = (range, want, ms = 20000) =>
                polishWaitFor(
                    h,
                    `(() => { const s = ${SNAPSHOT}; return s.range === ${JSON.stringify(range)} && s.line === ${JSON.stringify(barLine(want))}; })()`,
                    ms
                );
            const listed = (s, want) => s.files.join() === want.files.join();
            const review = () => h.ev(REVIEW);
            // once the Reviewed marks hold `cond`, an expression of `s` (REVIEW's value)
            const waitReview = (cond, ms = 15000) =>
                polishWaitFor(h, `(() => { const s = ${REVIEW}; return ${cond}; })()`, ms);

            // a thrown call (the page went away, a CDP timeout) must not discard the steps recorded so far
            try {
                // --- 0. the Session view ----------------------------------------------------------------------------
                const loaded = await waitView("session", ctx.session);
                const s0 = await snap();
                await polishNap(300);
                await shot("0-session");
                rec(
                    `0. the fixture agent's Changes tab draws its hunks in the Session view: the bar's line counts its ${ctx.session.files.length} files (${barLine(ctx.session)}) and the list names them`,
                    loaded && s0.hunks && s0.range === "session" && listed(s0, ctx.session) && s0.failed == null,
                    { loaded, want: { line: barLine(ctx.session), files: ctx.session.files }, ...s0 }
                );

                // --- 0b. the Branch view, then back -----------------------------------------------------------------
                const clickedBranch = await click('[data-changes-range="branch"]');
                const branchShown = await waitView("branch", ctx.branch);
                // the commits' root row names the range the list was read for
                const rooted = await polishWaitFor(
                    h,
                    `(${SNAPSHOT}).root?.includes("branched off here") === true && (${SNAPSHOT}).commits === 3`,
                    15000
                );
                const s0b = await snap();
                await polishNap(300);
                await shot("0b-branch");
                const clickedSession = await click('[data-changes-range="session"]');
                const sessionBack = await waitView("session", ctx.session);
                rec(
                    `0b. switched to Branch, the list holds the branch's files (${ctx.branch.files.join(", ")}) under ${barLine(ctx.branch)}, its three commits end in "branched off here"; Session brings the tab back`,
                    clickedBranch &&
                        branchShown &&
                        rooted &&
                        s0b.hunks &&
                        s0b.range === "branch" &&
                        listed(s0b, ctx.branch) &&
                        s0b.failed == null &&
                        (s0b.root ?? "").includes("main") &&
                        clickedSession &&
                        sessionBack,
                    { clickedBranch, branchShown, rooted, want: { line: barLine(ctx.branch), files: ctx.branch.files }, ...s0b, clickedSession, sessionBack }
                );

                // --- 1. a tick in the Session view ------------------------------------------------------------------
                const tickApp = `[data-rail-review-tick=${JSON.stringify(APP)}]`;
                const nSession = ctx.session.files.length;
                const nBranch = ctx.branch.files.length;
                const before1 = await review();
                const ticked = await click(tickApp);
                const on1 = await waitReview(`s.ticks[${JSON.stringify(APP)}] === "ok" && s.done === 1`);
                const s1 = await review();
                await polishNap(300);
                await shot("1-ticked");
                rec(
                    `1. ticking ${APP} in the Session view turns its tick on and the count reads 1/${nSession} reviewed`,
                    before1.done === 0 &&
                        before1.total === nSession &&
                        ticked &&
                        on1 &&
                        s1.ticks[APP] === "ok" &&
                        s1.ticks[UTIL] === "none" &&
                        s1.done === 1 &&
                        s1.total === nSession &&
                        s1.text === `1/${nSession} reviewed` &&
                        s1.clear,
                    { before1, ticked, on1, s1 }
                );

                // --- 2. the Diff surface shares the Session subject ---------------------------------------------------
                const clickedDiff = await click("[data-rail-changes-view-diff]");
                const onDiff = await polishWaitFor(
                    h,
                    `(() => { const d = ${DIFF_LIST}; return d.list && d.states[${JSON.stringify(APP)}] === "ok"; })()`,
                    25000
                );
                const d2 = await h.ev(DIFF_LIST);
                await polishNap(300);
                await shot("2-diff-surface");
                // the surface unmounts the Diff list on the way back, so the list is read before it
                await h.goto("agent");
                const shownBack = await rwfShow(h, AGENT);
                const changesBack = shownBack && (await rccOpenChanges(h, "[data-rail-changes-hunks]"));
                const back2 = changesBack && (await waitView("session", ctx.session));
                rec(
                    `2. View diff opens the Diff surface, whose changed-file list shows ${APP} reviewed (the one file of its count) and ${UTIL} not; the Agent surface comes back on the same Changes tab`,
                    clickedDiff &&
                        onDiff &&
                        d2.states[APP] === "ok" &&
                        d2.states[UTIL] !== "ok" &&
                        d2.done === 1 &&
                        back2,
                    { clickedDiff, onDiff, d2, shownBack, changesBack, back2 }
                );

                // --- 3. Branch keeps its own marks ----------------------------------------------------------------------
                const toBranch = await click('[data-changes-range="branch"]');
                const inBranch = await waitView("branch", ctx.branch);
                const s3b = await review();
                await polishNap(300);
                await shot("3-branch-own");
                const toSession = await click('[data-changes-range="session"]');
                const inSession = await waitView("session", ctx.session);
                const s3 = await review();
                rec(
                    `3. in Branch the count is its own (0/${nBranch} reviewed, no tick on); back in Session it reads 1/${nSession} with ${APP} on`,
                    toBranch &&
                        inBranch &&
                        s3b.done === 0 &&
                        s3b.total === nBranch &&
                        s3b.text === `0/${nBranch} reviewed` &&
                        Object.values(s3b.ticks).length === nBranch &&
                        Object.values(s3b.ticks).every((v) => v === "none") &&
                        !s3b.clear &&
                        toSession &&
                        inSession &&
                        s3.done === 1 &&
                        s3.total === nSession &&
                        s3.ticks[APP] === "ok",
                    { toBranch, inBranch, s3b, toSession, inSession, s3 }
                );

                // --- 4. a file the agent changed after the tick draws stale ------------------------------------------------
                // An added line, so the fingerprint (status:adds:dels) differs; undone below. The rail reads again when the
                // window comes back, which a focus event stands for.
                const appFile = join(ctx.wt, APP);
                const original = readFileSync(appFile, "utf8");
                let stale4 = false;
                let s4 = null;
                let restored4 = false;
                try {
                    writeFileSync(appFile, original + "const tail = true;\n");
                    await h.ev(`window.dispatchEvent(new Event("focus"))`);
                    stale4 = await waitReview(`s.ticks[${JSON.stringify(APP)}] === "stale" && s.done === 0`, 25000);
                    s4 = await review();
                    await polishNap(300);
                    await shot("4-stale");
                } finally {
                    writeFileSync(appFile, original);
                    await h.ev(`window.dispatchEvent(new Event("focus"))`);
                    restored4 = await waitReview(`s.ticks[${JSON.stringify(APP)}] === "ok" && s.done === 1`, 25000);
                }
                rec(
                    `4. ${APP} edited on disk after its tick and the rail reading again: the tick draws stale (dashed, "Changed since you reviewed it"), and the count drops to 0/${nSession} reviewed; undone, the tick is back`,
                    stale4 &&
                        s4 != null &&
                        s4.ticks[APP] === "stale" &&
                        (s4.tickTitles[APP] ?? "").startsWith("Changed since you reviewed it") &&
                        s4.done === 0 &&
                        s4.total === nSession &&
                        s4.text === `0/${nSession} reviewed` &&
                        restored4,
                    { stale4, s4, restored4 }
                );

                // --- 5. Clear ----------------------------------------------------------------------------------------------
                // step 4 undid its edit, so the tick is on; one is put back if it is not, so Clear has something to clear
                let s5pre = await review();
                if (!s5pre.clear) {
                    await click(tickApp);
                    await waitReview("s.clear");
                    s5pre = await review();
                }
                const clicked5 = await click("[data-rail-review-clear]");
                const cleared = await waitReview(`s.done === 0 && !s.clear`);
                const s5 = await review();
                const stored5 = await h.ev(`localStorage.getItem(${JSON.stringify(REVIEW_KEY)})`);
                await polishNap(300);
                await shot("5-cleared");
                rec(
                    `5. Clear empties the count: 0/${nSession} reviewed, no tick on, no Clear left, and the Reviewed store holds no Session subject`,
                    s5pre.clear &&
                        clicked5 &&
                        cleared &&
                        s5.done === 0 &&
                        s5.total === nSession &&
                        s5.text === `0/${nSession} reviewed` &&
                        Object.values(s5.ticks).length === nSession &&
                        Object.values(s5.ticks).every((v) => v === "none") &&
                        !(stored5 ?? "").includes("|session:"),
                    { s5pre, clicked5, cleared, s5, stored5 }
                );
            } catch (e) {
                rec("a call threw before the scenario finished", false, String(e?.message ?? e));
            }
            return steps;
        },
        async teardown(h, ctx) {
            const step = async (what, fn) => {
                try {
                    await fn();
                } catch (e) {
                    console.error(`rail-changes-review teardown: ${what} failed: ${e?.message ?? e}`);
                }
            };
            // the keys go back before the reload: the stores read theirs at module load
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
