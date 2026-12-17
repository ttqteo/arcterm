// rail-changes-review: the Agent panel's Changes tab, reviewed and commented on in place (docs/superpowers/specs/
// 2026-12-15-rail-changes-enhance-design.md). This file holds the fixture and its first two steps, the Reviewed steps
// 1-5, and the comment and one-commit steps 6-14; scenarios.mjs registers it with RCR_KIT. No step ever presses Send:
// with no live agent it would start a new one.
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
//   6.  hovering a line number of src/app.ts shows its +; clicking it opens the draft card under that line
//   7.  a typed note and Add comment leave a pending card there; the header badge reads 1 and the Send bar at the foot
//       reads 1 comment
//   8.  a drag over three line numbers opens a draft titled for that range; Escape closes it
//   9.  selecting two rows' text and pressing `m` opens a draft for them (Escape closes it)
//   10. a note seeded for a line no hunk shows (written to diff.comments.pending before a reload) lists under the header
//       as "1 note outside the shown lines" with its quote; Delete removes it, and the note under its row survives the reload
//   11. a click on the first commit's row selects it (chip); a tick there reads its own count while Show all's range count
//       stays; a comment made there draws in that view only, and the Send bar reads 2 comments (one batch)
//   11b. Show all brings the Session view back: its own note only, its own count, the same two comments in the bar
//   12. opening commit mode hides the Send bar; closing it brings it back
//   13. selecting the empty commit draws "No changes in this commit" under its chip
//   14. the bar between src/app.ts's two changes opens the lines it hides, and one of them takes a comment in place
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
const EN_DASH = "–";
// an open file's card in the tab
const APP_FILE = `[data-changes-file=${JSON.stringify(APP)}]`;
const FAR_ID = "fx-rcr-far-note";
const NOTE_LINE3 = "Why 200? Put the reason in a comment above it.";
const NOTE_FAR = "A far line the hunks do not show: this note waits in the list.";
const NOTE_COMMIT = "In this commit alone, line 4 reads fine.";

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

    // The comment layer as the tab draws it: the open draft (its title, the row it hangs under as side:line, whether its
    // field has the focus), the pending cards under their rows, the notes listed outside the shown lines, src/app.ts's
    // header badge, the rows wearing the covered-range mark, and the Send bar's count ("1 comment")
    const COMMENTS = `(() => {
        const aside = ${RWF_ASIDE};
        const flat = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();
        const under = (el) => {
            const row = el?.closest("[data-rail-comment-slot]")?.previousElementSibling;
            return row?.hasAttribute("data-line-side") ? row.getAttribute("data-line-side") + ":" + row.getAttribute("data-line-no") : null;
        };
        const draft = aside?.querySelector("[data-diff-comment-draft]");
        const cards = [...(aside?.querySelectorAll("[data-rail-comment-slot] [data-diff-comment-card]") ?? [])];
        const outside = aside?.querySelector("[data-rail-comments-outside]");
        const app = aside?.querySelector(${JSON.stringify(APP_FILE)});
        const bar = aside?.querySelector("[data-comment-send-bar]");
        return {
            draft: draft == null ? null : {
                title: flat(draft.querySelector("label")),
                under: under(draft),
                focused: document.activeElement === draft.querySelector("textarea"),
                inOutside: !!draft.closest("[data-rail-comments-outside]"),
            },
            cards: cards.map((c) => ({ label: flat(c.querySelector("[data-diff-comment-label]")), note: flat(c.querySelector("[data-diff-comment-note]")), under: under(c) })),
            outside: outside == null ? null : {
                head: flat(outside.querySelector("[data-rail-comments-outside-head]")),
                entries: [...outside.querySelectorAll("[data-rail-comment-outside]")].map((e) => ({
                    label: flat(e.querySelector("[data-diff-comment-label]")),
                    quote: flat(e.querySelector("[data-rail-comment-quote]")),
                    note: flat(e.querySelector("[data-diff-comment-note]")),
                    lost: !!e.querySelector("[data-comment-lost]"),
                })),
            },
            badge: app?.querySelector("[data-changed-file-comments]")?.getAttribute("data-changed-file-comments") ?? null,
            marked: [...(app?.querySelectorAll("[data-comment-marked]") ?? [])].map((r) => r.getAttribute("data-line-side") + ":" + r.getAttribute("data-line-no")),
            bar: bar == null ? null : flat(bar.querySelector("[data-comment-count]")) || null,
            barDrawn: bar != null,
        };
    })()`;
    // The one-commit view as the tab draws it: the chip over the list and its Show all, the selected row, the files the
    // hunks list, the empty commit's body, and whether commit mode's box and the Send bar are drawn
    const COMMIT_VIEW = `(() => {
        const aside = ${RWF_ASIDE};
        const flat = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();
        const chip = aside?.querySelector("[data-rail-commit-chip]");
        const empty = aside?.querySelector("[data-rail-commit-files-empty]");
        return {
            // the label alone: its button's text ("Show all 2") is read apart
            chip: chip == null ? null : flat(chip.firstElementChild),
            showAll: flat(chip?.querySelector("[data-rail-commit-show-all]")) || null,
            selected: aside?.querySelector("[data-rail-commit-selected]")?.getAttribute("data-rail-commit") ?? null,
            files: [...new Set([...(aside?.querySelectorAll("[data-rail-changes-hunks] [data-changes-file]") ?? [])].map((e) => e.getAttribute("data-changes-file")))].sort(),
            empty: empty == null ? null : flat(empty),
            // right under the chip, or under the commit's message card that sits between them (railcommitmessage.tsx)
            emptyUnderChip: empty != null && chip != null && [chip.nextElementSibling, chip.nextElementSibling?.nextElementSibling].includes(empty),
            box: !!aside?.querySelector("[data-rail-commit-box]"),
            bar: !!aside?.querySelector("[data-comment-send-bar]"),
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

            // the comment steps: what the tab draws, and a pointer and keys of their own (CDP input, as a person's)
            const comments = () => h.ev(COMMENTS);
            const commitView = () => h.ev(COMMIT_VIEW);
            const has = (s) => polishWaitFor(h, `!!${sel(s)}`, 8000);
            const rowSel = (side, n) => `${APP_FILE} [data-line-side="${side}"][data-line-no="${n}"]`;
            const mouse = (type, x, y, extra = {}) => h.cdp("Input.dispatchMouseEvent", { type, x, y, ...extra });
            const key = async (k, code, vk, text) => {
                await h.cdp("Input.dispatchKeyEvent", { type: "keyDown", key: k, code, windowsVirtualKeyCode: vk, modifiers: 0, text });
                await h.cdp("Input.dispatchKeyEvent", { type: "keyUp", key: k, code, windowsVirtualKeyCode: vk, modifiers: 0 });
            };
            // the middle of an element, or of its first match in the aside; `scroll` brings it to the middle of the tab's
            // scroll box first
            const centerOf = async (s, scroll = false) =>
                JSON.parse(
                    await h.ev(`(() => {
                        const el = ${sel(s)};
                        if (!el) return "null";
                        if (${scroll}) el.scrollIntoView({ block: "center" });
                        const r = el.getBoundingClientRect();
                        return JSON.stringify({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
                    })()`)
                );
            // src/app.ts as an open card whose hunks have rows; a closed one is opened with its header's toggle
            const openApp = async () => {
                if (!(await h.ev(`!!${sel(`${APP_FILE}[data-changes-open]`)}`))) await click(`${APP_FILE} [data-changes-toggle]`);
                return polishWaitFor(h, `!!${sel(`${APP_FILE}[data-changes-open] [data-line-side]`)}`, 15000);
            };
            // the pointer over a row's number, which draws the row's +; the first move can reach the row before it has settled,
            // so it moves a few pixels on until the + shows. The number's middle, or null
            const hoverRow = async (side, n) => {
                for (let attempt = 0; attempt < 3; attempt++) {
                    const at = await centerOf(`${rowSel(side, n)} [data-diff-no]`, attempt === 0);
                    if (at == null) return null;
                    await mouse("mouseMoved", at.x + attempt * 3, at.y);
                    if (await polishWaitFor(h, `!!${sel(`${rowSel(side, n)} [data-rail-comment-add]`)}`, 1500)) return at;
                }
                return null;
            };
            const clickAt = async (x, y) => {
                await mouse("mouseMoved", x, y);
                await mouse("mousePressed", x, y, { button: "left", buttons: 1, clickCount: 1 });
                await mouse("mouseReleased", x, y, { button: "left", clickCount: 1 });
            };
            // hover a row and press its +: the draft opens under it
            const plusOn = async (side, n) => {
                if ((await hoverRow(side, n)) == null) return false;
                const at = await centerOf(`${rowSel(side, n)} [data-rail-comment-add]`);
                if (at == null) return false;
                await clickAt(at.x, at.y);
                return true;
            };
            // the note typed into the draft's field (it has the focus on opening) and Add comment pressed
            const addNote = async (note) => {
                await h.cdp("Input.insertText", { text: note });
                const enabled = await polishWaitFor(
                    h,
                    `(() => { const b = ${sel("[data-diff-comment-draft]")} && [...${RWF_ASIDE}.querySelectorAll("[data-diff-comment-draft] button")].find((b) => b.textContent.trim().startsWith("Add comment")); return !!b && !b.disabled; })()`,
                    5000
                );
                if (!enabled) return false;
                await h.ev(`[...${RWF_ASIDE}.querySelectorAll("[data-diff-comment-draft] button")].find((b) => b.textContent.trim().startsWith("Add comment")).click()`);
                return polishWaitFor(h, `!${sel("[data-diff-comment-draft]")}`, 5000);
            };
            const noDraft = () => polishWaitFor(h, `!${sel("[data-diff-comment-draft]")}`, 5000);
            // back on the Agent surface's Changes tab, as after a reload: the agent shown, its tab, the Session view
            const backToTab = async () => {
                await h.goto("agent");
                const there = await polishWaitFor(h, `!!document.querySelector('[data-agent-terminal="${AGENT}"]')`, 15000);
                const shownAgain = there && (await rwfShow(h, AGENT));
                const tab = shownAgain && (await rccOpenChanges(h, "[data-rail-changes-hunks]"));
                return tab && (await waitView("session", ctx.session));
            };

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

                // --- 6. the + on a line number, and the draft under the line ------------------------------------------------
                // src/app.ts's first hunk reads: 1 and 2 context, line 3 removed then added, 4-6 context. Line 3's added row is
                // the modified side's line 3.
                const opened6 = await openApp();
                const hovered6 = await hoverRow("modified", 3);
                const plus6 = hovered6 == null ? null : await centerOf(`${rowSel("modified", 3)} [data-rail-comment-add]`);
                await polishNap(200);
                await shot("6-plus");
                if (plus6 != null) await clickAt(plus6.x, plus6.y);
                const drafted6 = await has(`${APP_FILE} [data-rail-comment-slot] [data-diff-comment-draft]`);
                const c6 = await comments();
                await polishNap(300);
                await shot("6-draft");
                rec(
                    `6. hovering line 3 of ${APP} shows its +; clicking it opens a draft titled "Comment on line 3" under that line, its field focused`,
                    Boolean(
                        opened6 &&
                            hovered6 &&
                            plus6 &&
                            drafted6 &&
                            c6.draft?.title === "Comment on line 3" &&
                            c6.draft.under === "modified:3" &&
                            c6.draft.focused
                    ),
                    { opened6, hovered6, plus6, drafted6, c6 }
                );

                // --- 7. a note in the draft: the pending card, the header badge, the Send bar ------------------------------------
                const added7 = await addNote(NOTE_LINE3);
                const on7 = await polishWaitFor(h, `(${COMMENTS}).cards.length === 1 && (${COMMENTS}).bar === "1 comment"`, 8000);
                const c7 = await comments();
                await polishNap(300);
                await shot("7-pending");
                rec(
                    `7. a typed note and Add comment leave a pending card "Line 3" under that line, the header badge reads 1 and the Send bar at the foot reads 1 comment (Send is never pressed)`,
                    Boolean(
                        added7 &&
                            on7 &&
                            c7.draft == null &&
                            c7.cards.length === 1 &&
                            c7.cards[0]?.label === "Line 3" &&
                            c7.cards[0].note === NOTE_LINE3 &&
                            c7.cards[0].under === "modified:3" &&
                            c7.badge === "1" &&
                            c7.bar === "1 comment"
                    ),
                    { added7, on7, c7 }
                );

                // --- 8. a drag over three line numbers ------------------------------------------------------------------------
                // down on line 4's +, over lines 5 and 6, up on 6: the rows 4-6 wear the mark while the button is down, then
                // the draft opens for the range
                const hovered8 = await hoverRow("modified", 4);
                const plus4 = hovered8 == null ? null : await centerOf(`${rowSel("modified", 4)} [data-rail-comment-add]`);
                const at5 = await centerOf(`${rowSel("modified", 5)} [data-diff-no]`);
                const at6 = await centerOf(`${rowSel("modified", 6)} [data-diff-no]`);
                let midDrag = null;
                if (plus4 != null && at5 != null && at6 != null) {
                    await mouse("mouseMoved", plus4.x, plus4.y);
                    await mouse("mousePressed", plus4.x, plus4.y, { button: "left", buttons: 1, clickCount: 1 });
                    await mouse("mouseMoved", at5.x, at5.y, { buttons: 1 });
                    await mouse("mouseMoved", at6.x, at6.y, { buttons: 1 });
                    midDrag = await comments();
                    await polishNap(200);
                    await shot("8-drag");
                    await mouse("mouseReleased", at6.x, at6.y, { button: "left", clickCount: 1 });
                }
                const drafted8 = await has(`${APP_FILE} [data-rail-comment-slot] [data-diff-comment-draft]`);
                const c8 = await comments();
                await polishNap(300);
                await shot("8-range-draft");
                await key("Escape", "Escape", 27);
                const closed8 = await noDraft();
                const c8b = await comments();
                const rangeMarked = ["modified:4", "modified:5", "modified:6"];
                rec(
                    `8. dragging from line 4's + over lines 5 and 6 marks those rows while the button is down, then opens a draft titled "Comment on lines 4${EN_DASH}6" under line 6; Escape closes it and the marks go`,
                    Boolean(
                        hovered8 &&
                            midDrag &&
                            rangeMarked.every((r) => midDrag.marked.includes(r)) &&
                            drafted8 &&
                            c8.draft?.title === `Comment on lines 4${EN_DASH}6` &&
                            c8.draft.under === "modified:6" &&
                            closed8 &&
                            c8b.draft == null &&
                            !c8b.marked.some((r) => rangeMarked.includes(r)) &&
                            c8b.cards.length === 1
                    ),
                    { hovered8, plus4, at5, at6, midMarked: midDrag?.marked, drafted8, c8, closed8, c8b }
                );

                // --- 9. `m` on selected rows ----------------------------------------------------------------------------------
                // focus off the field and the terminal, then a text selection from line 4's code to line 5's
                await h.ev(`document.activeElement?.blur?.()`);
                const selected9 = await h.ev(`(() => {
                    const aside = ${RWF_ASIDE};
                    const code = (n) => aside?.querySelector(${JSON.stringify(APP_FILE)} + ' [data-line-side="modified"][data-line-no="' + n + '"] [data-diff-code]');
                    const a = code(4), b = code(5);
                    if (!a || !b) return null;
                    const r = document.createRange();
                    r.setStart(a, 0);
                    r.setEnd(b, b.childNodes.length);
                    const s = window.getSelection();
                    s.removeAllRanges();
                    s.addRange(r);
                    return s.toString();
                })()`);
                await key("m", "KeyM", 77, "m");
                const drafted9 = await has(`${APP_FILE} [data-rail-comment-slot] [data-diff-comment-draft]`);
                const c9 = await comments();
                await polishNap(300);
                await shot("9-m");
                await key("Escape", "Escape", 27);
                const closed9 = await noDraft();
                rec(
                    `9. selecting lines 4 and 5's text and pressing m opens a draft titled "Comment on lines 4${EN_DASH}5" under line 5; Escape closes it`,
                    Boolean(
                        selected9 &&
                            drafted9 &&
                            c9.draft?.title === `Comment on lines 4${EN_DASH}5` &&
                            c9.draft.under === "modified:5" &&
                            closed9
                    ),
                    { selected9, drafted9, c9, closed9 }
                );

                // --- 10. a note on a line no hunk shows -------------------------------------------------------------------------
                // The store reads its key once, at module load: the far note joins the batch step 7 made (so the pair is the one
                // the tab itself wrote), the key is written, and the page reloads. src/app.ts's line 30 is in neither hunk.
                const store10 = JSON.parse((await h.ev(`localStorage.getItem(${JSON.stringify(COMMENTS_KEY)})`)) ?? "{}");
                const batchKey = Object.keys(store10).find((k) => k.startsWith("agent:")) ?? `agent:${AGENT}`;
                const batch10 = store10[batchKey] ?? {
                    source: { key: batchKey, kind: "agent", label: "review agent", cwd: ctx.wt, agentId: AGENT, project: PROJECT },
                    at: Date.now(),
                    comments: [],
                };
                const refs10 = batch10.comments[0]?.refs ?? { original: { kind: "ref", ref: ctx.seed }, modified: { kind: "worktree" } };
                batch10.comments.push({
                    id: FAR_ID,
                    path: APP,
                    side: "modified",
                    start: ctx.far.line,
                    end: ctx.far.line,
                    quote: [ctx.far.text],
                    refs: refs10,
                    note: NOTE_FAR,
                    at: Date.now(),
                });
                store10[batchKey] = batch10;
                await h.ev(`localStorage.setItem(${JSON.stringify(COMMENTS_KEY)}, ${JSON.stringify(JSON.stringify(store10))})`);
                const reloaded10 = await ahReload(h);
                const back10 = reloaded10 && (await backToTab());
                const opened10 = back10 && (await openApp());
                const seeded10 = opened10 && (await polishWaitFor(h, `(${COMMENTS}).outside != null && (${COMMENTS}).cards.length === 1`, 15000));
                const c10 = await comments();
                await polishNap(300);
                await shot("10-outside");
                const deleted10Click = await click(`[data-rail-comment-outside=${JSON.stringify(FAR_ID)}] [data-diff-comment-delete]`);
                const gone10 = await polishWaitFor(h, `(${COMMENTS}).outside == null`, 8000);
                const c10b = await comments();
                await polishNap(300);
                await shot("10-deleted");
                rec(
                    `10. a note seeded on ${APP}'s line ${ctx.far.line} (no hunk shows it) lists under the header as "1 note outside the shown lines" with its quote, the note on line 3 still hangs under its row and the badge reads 2; Delete removes the listed one (badge 1, bar 1 comment)`,
                    Boolean(
                        reloaded10 &&
                            back10 &&
                            opened10 &&
                            seeded10 &&
                            c10.outside?.head === "1 note outside the shown lines" &&
                            c10.outside.entries.length === 1 &&
                            c10.outside.entries[0].label === `Line ${ctx.far.line}` &&
                            c10.outside.entries[0].quote === ctx.far.text.trimEnd() &&
                            c10.outside.entries[0].note === NOTE_FAR &&
                            !c10.outside.entries[0].lost &&
                            c10.cards[0]?.label === "Line 3" &&
                            c10.cards[0].under === "modified:3" &&
                            c10.badge === "2" &&
                            c10.bar === "2 comments" &&
                            deleted10Click &&
                            gone10 &&
                            c10b.badge === "1" &&
                            c10b.bar === "1 comment" &&
                            c10b.cards.length === 1
                    ),
                    { reloaded10, back10, opened10, seeded10, c10, deleted10Click, gone10, c10b }
                );

                // --- 11. one commit's view: its own tick, its own notes, one batch ----------------------------------------------
                const sha7 = ctx.commits.first.slice(0, 7);
                const nRange = ctx.session.files.length;
                const clickedCommit = await click(`[data-rail-commit=${JSON.stringify(ctx.commits.first)}]`);
                const inCommit = await polishWaitFor(h, `(${COMMIT_VIEW}).chip === "Only ${sha7} · 1 file"`, 20000);
                const v11 = await commitView();
                const opened11 = await openApp();
                const ticked11 = await click(`[data-rail-review-tick=${JSON.stringify(APP)}]`);
                const reviewed11 = await waitReview(`s.done === 1 && s.total === 1`);
                const r11 = await review();
                const v11b = await commitView();
                const planted11 = await plusOn("modified", 4);
                const drafted11 = planted11 && (await has(`${APP_FILE} [data-rail-comment-slot] [data-diff-comment-draft]`));
                const d11 = await comments();
                const added11 = drafted11 && (await addNote(NOTE_COMMIT));
                const on11 = await polishWaitFor(h, `(${COMMENTS}).bar === "2 comments" && (${COMMENTS}).cards.length === 1`, 8000);
                const c11 = await comments();
                await polishNap(300);
                await shot("11-commit-comment");
                rec(
                    `11. a click on the first commit's row selects it (chip "Only ${sha7} · 1 file", Show all ${nRange}); a tick there reads its own 1/1 while Show all still reads ${nRange}; a comment made there draws in that view only (one card, "Line 4", badge 1) and the Send bar reads 2 comments, one batch`,
                    Boolean(
                        clickedCommit &&
                            inCommit &&
                            v11.selected === ctx.commits.first &&
                            v11.showAll === `Show all ${nRange}` &&
                            v11.files.join() === APP &&
                            opened11 &&
                            ticked11 &&
                            reviewed11 &&
                            r11.done === 1 &&
                            r11.total === 1 &&
                            v11b.showAll === `Show all ${nRange}` &&
                            planted11 &&
                            drafted11 &&
                            d11.draft?.title === "Comment on line 4" &&
                            added11 &&
                            on11 &&
                            c11.cards[0]?.label === "Line 4" &&
                            c11.cards[0].note === NOTE_COMMIT &&
                            c11.cards[0].under === "modified:4" &&
                            c11.badge === "1" &&
                            c11.bar === "2 comments"
                    ),
                    { clickedCommit, inCommit, v11, opened11, ticked11, reviewed11, r11, v11b, planted11, drafted11, d11, added11, on11, c11 }
                );

                // --- 11b. Show all: the Session view's own note, tick count and the same batch -------------------------------------
                const showedAll = await click("[data-rail-commit-show-all]");
                const sessionBack11 = await waitView("session", ctx.session);
                const opened11b = sessionBack11 && (await openApp());
                const settled11b = opened11b && (await polishWaitFor(h, `(${COMMENTS}).cards.length === 1`, 8000));
                const c11b = await comments();
                const r11b = await review();
                const v11c = await commitView();
                await polishNap(300);
                await shot("11b-session-again");
                rec(
                    `11b. Show all brings the Session view back: its own note "Line 3" only (the commit's note is not drawn here), badge 1, its own tick count 0/${nRange}, and the Send bar still reads 2 comments`,
                    Boolean(
                        showedAll &&
                            sessionBack11 &&
                            settled11b &&
                            v11c.chip == null &&
                            c11b.cards[0]?.label === "Line 3" &&
                            c11b.cards[0].under === "modified:3" &&
                            c11b.badge === "1" &&
                            c11b.bar === "2 comments" &&
                            r11b.done === 0 &&
                            r11b.total === nRange
                    ),
                    { showedAll, sessionBack11, opened11b, settled11b, c11b, r11b, v11c }
                );

                // --- 12. commit mode takes the foot ----------------------------------------------------------------------------------
                const before12 = await commitView();
                let inMode = false;
                let during12 = null;
                let cancelled12 = false;
                try {
                    const openedMode = await click("[data-rail-commit-open]");
                    inMode = openedMode && (await has("[data-rail-commit-box]"));
                    during12 = await commitView();
                    await polishNap(300);
                    await shot("12-commit-mode");
                } finally {
                    cancelled12 = inMode ? await click("[data-rail-commit-cancel]") : false;
                }
                const left12 = await polishWaitFor(h, `!${sel("[data-rail-commit-box]")} && !!${sel("[data-comment-send-bar]")}`, 10000);
                const after12 = await commitView();
                const c12 = await comments();
                await polishNap(300);
                await shot("12-back");
                rec(
                    `12. opening commit mode hides the Send bar (the commit box has the foot, the batch waits) and closing it brings it back, still reading 2 comments`,
                    Boolean(
                        before12.bar &&
                            !before12.box &&
                            inMode &&
                            during12?.box &&
                            during12.bar === false &&
                            cancelled12 &&
                            left12 &&
                            after12.bar &&
                            c12.bar === "2 comments"
                    ),
                    { before12, inMode, during12, cancelled12, left12, after12, bar12: c12.bar }
                );

                // --- 13. the empty commit ------------------------------------------------------------------------------------------
                const sha7e = ctx.commits.empty.slice(0, 7);
                const clickedEmpty = await click(`[data-rail-commit=${JSON.stringify(ctx.commits.empty)}]`);
                const emptyShown = await has("[data-rail-commit-files-empty]");
                const v13 = await commitView();
                await polishNap(300);
                await shot("13-empty-commit");
                await click("[data-rail-commit-show-all]");
                rec(
                    `13. selecting the empty commit draws "No changes in this commit" under its chip ("Only ${sha7e} · 0 files")`,
                    Boolean(
                        clickedEmpty &&
                            emptyShown &&
                            v13.selected === ctx.commits.empty &&
                            v13.chip === `Only ${sha7e} · 0 files` &&
                            v13.empty === "No changes in this commit" &&
                            v13.emptyUnderChip
                    ),
                    { clickedEmpty, emptyShown, v13 }
                );

                // --- 14. a comment on a line a fold opened ---------------------------------------------------------------------
                const back14 = (await waitView("session", ctx.session)) && (await openApp());
                const hidden14 = await h.ev(`!${sel(rowSel("modified", FAR_LINE))}`);
                await click(`${APP_FILE} [data-changes-fold]`);
                const opened14 = await has(rowSel("modified", FAR_LINE));
                const plus14 = await plusOn("modified", FAR_LINE);
                const drafted14 = plus14 && (await has("[data-diff-comment-draft]"));
                const draft14 = await comments();
                const added14 = drafted14 && (await addNote(NOTE_FAR));
                const c14 = await comments();
                await polishNap(300);
                await shot("14-opened-line");
                rec(
                    `14. the bar between ${APP}'s two changes opens line ${FAR_LINE}, whose + opens a draft under it; the added note is drawn under that line, not among the notes outside the shown lines`,
                    Boolean(
                        back14 &&
                            hidden14 &&
                            opened14 &&
                            draft14.draft?.title === `Comment on line ${FAR_LINE}` &&
                            draft14.draft.under === `modified:${FAR_LINE}` &&
                            added14 &&
                            c14.outside == null &&
                            c14.cards.some((c) => c.note === NOTE_FAR && c.under === `modified:${FAR_LINE}`)
                    ),
                    { back14, hidden14, opened14, plus14, drafted14, draft14: draft14.draft, added14, cards: c14.cards, outside: c14.outside }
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
