// file-window: a file in a window of its own (docs/superpowers/specs/2026-12-14-file-window-design.md). A host: true
// scenario, like Sidecar's: Code's ⋯ → Open in new window builds a real Tauri window whose page (frontend/tauri/filewindow.html) this attaches to by url (attach.mjs
// attachByUrl) next to the main page. Every window is told apart by its url, which names the temp repo and the file.
//
// The fixture is a temp git repo, registered as a Code project. Its first commit holds guide.md (frontmatter, a heading,
// a task box, a mermaid fence, a long line, links to every other file), app.ts, notes.ts, pic.png, doc.pdf, page.html,
// deck.pptx (scripts/cdp/fixtures/pptx),
// blob.bin (NUL bytes) and bad.txt (invalid UTF-8); the second changes notes.ts, so its Diff, unchanged since, reads
// "Committed in". On disk, uncommitted: guide.md and app.ts edited, bad.txt rewritten as plain text; and untracked,
// empty.txt (0 bytes) and big.txt (over the 2 MB the viewers read).
//
// Steps (the plan's names): code menu, opens, preview, diagram, find, link, media, source, wrap, top, place, diff, committed,
// diff refused, same, refresh, missing, binary (and too large), maximize, minimize, pin and reopen, second window, open in
// code, file tab, ram. The window itself is driven over its own CDP socket; a link is followed in it with a real click, a
// key goes in with Input.dispatchKeyEvent, and the window calls (pin, maximize, minimize, close) are its own buttons.
//
// DOM contract (the plan's header): title bar [data-file-window-titlebar] with pin [data-file-window-pin][aria-pressed] and
// [data-file-window-min|max|close]; the shared header's [data-file-head] (the file name), [data-file-view="preview|source|
// diff"][aria-pressed], [data-file-open-code], [data-file-menu] (rows [data-file-wrap], [data-file-top]), [data-file-back],
// [data-file-forward]; the body [data-file-window-body] with [data-md-doc] (Preview, and the scroller of Source and Diff),
// [data-file-source] rows [data-src-line] / [data-src-hit] and [data-wrap], [data-line-diff] rows [data-diff-row] with
// [data-file-diff-commit|same|none], the frames [data-file-image|pdf|html] and [data-file-state="missing|error|binary|
// toolarge"]; the find bar [data-doc-find] with [data-doc-find-input] and [data-doc-find-count].
//
// The scenario changes only its temp repo, its project and the windows it opens. Teardown closes every file window it
// opened (their own close buttons, unpinned first so the remembered record is not left pinned), puts the roster back,
// deletes the project and removes the repo.

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";
import { attachByUrl, waitFor } from "./attach.mjs";
import { fileMenuJs } from "./file-menu.mjs";

const NAME = "file-window";
const PROJECT = "verify-file-window";
const AGENT = "fx-file-window";
const BLOCK = "fx-blk-file-window";
const PORT = Number(process.env.CDP_PORT) || 9222;
const ANY_WINDOW = /\/filewindow\.html(?:[?#]|$)/i;
// a file window's page is drawn when its title bar is: it has no nav, which the main page's readiness needs
const WINDOW_READY = `!!document.querySelector("[data-file-window-titlebar]")`;
const WAIT_MS = 15_000;
const MB = 1024 * 1024;
const RAM_LIMIT = 100 * MB; // the spec's flag: a window over this is flagged for the person to drop or cap (docs/open-issues.md RAM watch)
const SIZE_SLACK = 2; // px: a frame read back through the screen's scale
const OFFSET_PX = 24; // a second window opens this far down and right of the first (decision 10)
const MAXIMIZED_SLACK = 16; // px: a maximized window against the screen's work area
const POLL_REFRESH_MS = 5_000; // the plan: a write to the open file shows within this
const STATE_WAIT_MS = 9_000; // the window polls the file every 1.5 s; a state change shows within a few polls

// ---- the fixture ------------------------------------------------------------------------------------------------------

const LINKS = ["app.ts", "notes.ts", "pic.png", "doc.pdf", "page.html", "slide.md", "blob.bin", "bad.txt", "empty.txt", "big.txt", "deck.pptx"];
const WORD = "zebra";
// the paragraph and the last line, as committed and as edited on disk. The word shows twice in Preview and Source, once
// in the Diff's removed line and twice in its added one
const PARA_OLD = "A word paragraph: the word zebra appears here.";
const PARA_NEW = "A word paragraph: the word zebra appears here, and zebra again.";
const END_OLD = "End of the guide.";
const END_NEW = "End of the guide, edited on disk.";
const SEED_SUBJECT = "seed the file window fixtures";
const SECOND_SUBJECT = "change the notes list";
const APP_LINES = [
    "// app.ts: the file the guide links to",
    'export const appMarker = "app-marker";',
    "",
    "export function greet(name: string): string {",
    "    const message = `hello, ${name}`;",
    "    return message;",
    "}",
    "",
    "export class App {",
    "    readonly title = appMarker;",
    "}",
];
const APP_HIT_LINE = 6; // `    return message;`
const NOTES_V1 = '// notes.ts\nexport const notes = [\n    "one",\n    "two",\n    "three",\n];\n';
const NOTES_V2 = '// notes.ts\nexport const notes = [\n    "one",\n    "TWO, edited",\n    "three",\n];\n';
const BAD_BYTES = Buffer.from([0x62, 0x61, 0x64, 0x20, 0xff, 0xfe, 0x20, 0x62, 0x79, 0x74, 0x65, 0x73, 0x0a]); // not UTF-8
const BAD_TEXT = "bad.txt reads as plain text now.\n";
const BLOB_BYTES = Buffer.from([0, 1, 2, 0, 255, 0]);
const PAGE_HTML = "<!doctype html><html><body><h1>file window page</h1></body></html>\n";
// a 1x1 PNG
const PNG = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64"
);

// a minimal valid PDF, one blank page, with a real xref table (ASCII only, so a string index is a byte offset)
function minimalPdf() {
    const objs = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>",
    ];
    let out = "%PDF-1.4\n";
    const offsets = [];
    objs.forEach((body, i) => {
        offsets.push(out.length);
        out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    });
    const xref = out.length;
    out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
    for (const at of offsets) out += `${String(at).padStart(10, "0")} 00000 n \n`;
    out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return Buffer.from(out, "latin1");
}

// guide.md as committed (edited: false) and as it sits on disk (edited: true). The two edits are 90+ lines apart, so the
// Diff folds the unchanged lines between them into a gap row
function guideText(edited) {
    const filler = Array.from({ length: 90 }, (_, i) => `Filler paragraph ${i + 1} keeps the guide long enough to scroll.`);
    return [
        "---",
        "title: File window guide",
        "owner: verify",
        "---",
        "",
        "# File window guide",
        "",
        "- [ ] a task box that must not tick",
        "",
        edited ? PARA_NEW : PARA_OLD,
        "",
        "```mermaid",
        "flowchart LR",
        "    A[Open] --> B[Read]",
        "    B --> C[Close]",
        "```",
        "",
        "## Filler",
        "",
        filler.join("\n\n"),
        "",
        "LONGLINE " + "lorem ipsum dolor sit amet ".repeat(32).trim(),
        "",
        "## Links",
        "",
        ...LINKS.map((f) => `- [${f}](${f})`),
        "",
        edited ? END_NEW : END_OLD,
        "",
    ].join("\n");
}

const appText = (edited) => APP_LINES.join("\n") + "\n" + (edited ? "export const editedOnDisk = true;\n" : "");

// long.ts, for the place a reader leaves: every fourth line edited on disk, so its Diff is as long as its Source
const LONG_LINES = 300;
const longText = (edited) =>
    Array.from({ length: LONG_LINES }, (_, i) => `export const value${i + 1} = ${edited && i % 4 === 0 ? '"edited"' : i + 1};`).join("\n") + "\n";

// the repo, the fixture agent's transcript (its cwd is how the Agent panel finds the repo, as code-pins does) and the
// commits the steps name
function seed(base) {
    const repo = join(base, "repo");
    const logs = join(base, "transcripts");
    mkdirSync(repo);
    mkdirSync(logs);
    const git = (...args) =>
        execFileSync(
            "git",
            ["-C", repo, "-c", "user.email=v@v", "-c", "user.name=v", "-c", "core.autocrlf=false", "-c", "core.safecrlf=false", ...args],
            { stdio: "pipe", encoding: "utf8" }
        );
    const put = (name, data) => writeFileSync(join(repo, name), data);
    git("init", "-q", "--initial-branch=main");
    // the repo's own setting, so the app's git reads (it runs without the -c above) see the bytes written here whatever the
    // person's global autocrlf is: bad.txt's invalid UTF-8 and blob.bin's NULs must reach the blob as they are
    git("config", "core.autocrlf", "false");
    put("guide.md", guideText(false));
    put("app.ts", appText(false));
    put("notes.ts", NOTES_V1);
    put("pic.png", PNG);
    put("doc.pdf", minimalPdf());
    put("page.html", PAGE_HTML);
    put("slide.md", "---\nmarp: true\n---\n\n# First slide\n\n---\n\n# Second slide\n");
    put("deck.pptx", readFileSync(new URL("./fixtures/pptx/deck.pptx", import.meta.url)));
    put("long.ts", longText(false));
    put("blob.bin", BLOB_BYTES);
    put("bad.txt", BAD_BYTES);
    git("add", ".");
    git("commit", "-q", "-m", SEED_SUBJECT);
    const first = git("rev-parse", "HEAD").trim();
    put("notes.ts", NOTES_V2);
    git("add", "notes.ts");
    git("commit", "-q", "-m", SECOND_SUBJECT);
    const second = git("rev-parse", "HEAD").trim();
    // on disk only
    put("guide.md", guideText(true));
    put("app.ts", appText(true));
    put("long.ts", longText(true));
    put("bad.txt", BAD_TEXT);
    put("empty.txt", "");
    put("big.txt", ("x".repeat(1023) + "\n").repeat(2560)); // 2.5 MB: over MAX_VIEW_BYTES (codeclassify.ts)
    const transcript = join(logs, "file-window.jsonl");
    const prompt = { type: "user", message: { role: "user", content: [{ type: "text", text: "read the guide" }] } };
    writeFileSync(transcript, JSON.stringify({ cwd: repo, ...prompt }) + "\n");
    return { repo, transcript, first, second };
}

const roster = (ctx) => [
    {
        id: AGENT,
        name: "file window agent",
        blockId: BLOCK,
        transcriptPath: ctx.transcript,
        project: PROJECT,
        task: "read the guide",
        state: "idle",
        agent: "claude",
        model: "opus",
        idleSince: Date.now() - 60_000,
    },
];

// ---- the harness around a window --------------------------------------------------------------------------------------

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// polls a page expression until it is truthy, false past ms
const wait = (win, expr, ms = WAIT_MS) => waitFor(win.ev, expr, ms, 200);
// polls an async check
const until = (check, ms, pollMs = 200) => waitFor(check, "", ms, pollMs);

async function listPages() {
    const res = await fetch(`http://localhost:${PORT}/json/list`, { signal: AbortSignal.timeout(5000) });
    return (await res.json()).filter((t) => t.type === "page");
}
// the file windows of this run: their url names the temp dir's own random name
const windowPages = async (tag) => (await listPages()).filter((t) => ANY_WINDOW.test(t.url ?? "") && (t.url ?? "").includes(tag));
// the url of the window opened on `file`: its abs holds the temp dir's name and ends at the file
const windowMatch = (tag, file) => new RegExp(`/filewindow\\.html\\?[^#]*abs=[^&#]*${esc(tag)}[^&#]*${esc(file)}(?:&|#|$)`, "i");

async function attachWindow(h, ctx, file) {
    const match = windowMatch(ctx.tag, file);
    // shots go into the main handle's list, so the contact sheet and shots.json carry them
    const win = await attachByUrl(match, { pageReady: WINDOW_READY, shots: h.shots, waitMs: 20_000 });
    ctx.open.set(win, match);
    // the page is not the focused one of the OS: its keys need a page that believes it is
    await win.cdp("Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => {});
    if (!(await win.ready(30_000))) throw new Error(`the window on ${file} did not draw its title bar`);
    return win;
}

// the window's own close button, then the wait for its page to leave the target list
async function closeWindow(ctx, win) {
    const match = ctx.open.get(win);
    await win.ev(`document.querySelector("[data-file-window-close]")?.click()`).catch(() => {});
    const gone = await until(async () => match == null || !(await listPages()).some((t) => match.test(t.url ?? "")), 10_000);
    try {
        win.close();
    } catch {
        /* the socket went with the window */
    }
    ctx.open.delete(win);
    return gone;
}

const PIN = `document.querySelector("[data-file-window-pin]")`;
const isPinned = (win) => win.ev(`${PIN}?.getAttribute("aria-pressed") === "true"`);
async function setPin(win, want) {
    if ((await isPinned(win)) !== want) await win.ev(`${PIN}?.click()`);
    return until(async () => (await isPinned(win)) === want, 5000);
}

const frameOf = (win) => win.ev(`({ x: window.screenX, y: window.screenY, w: window.outerWidth, h: window.outerHeight })`);
// the frame once it has stopped moving: a window built hidden is placed, then shown
async function settledFrame(win) {
    let last = await frameOf(win);
    for (let i = 0; i < 10; i++) {
        await sleep(300);
        const now = await frameOf(win);
        if (JSON.stringify(now) === JSON.stringify(last)) return now;
        last = now;
    }
    return last;
}
const sameFrame = (a, b) => ["x", "y", "w", "h"].every((k) => Math.abs(a[k] - b[k]) <= SIZE_SLACK);
const sameSize = (a, b) => ["w", "h"].every((k) => Math.abs(a[k] - b[k]) <= SIZE_SLACK);

async function key(win, k, code, vk, modifiers = 0) {
    const e = { key: k, code, windowsVirtualKeyCode: vk, modifiers };
    await win.cdp("Input.dispatchKeyEvent", { type: "keyDown", ...e });
    await win.cdp("Input.dispatchKeyEvent", { type: "keyUp", ...e });
    await sleep(300);
}
const ESCAPE = (win) => key(win, "Escape", "Escape", 27);

// ---- page expressions -------------------------------------------------------------------------------------------------

// Preview's scroller, and Source's and Diff's: each is a [data-md-doc]
const DOC = `document.querySelector("[data-file-window-body] [data-md-doc]")`;
const FILE_NAME = `(document.querySelector("[data-file-head]")?.textContent ?? "")`;
const viewPressed = (v) => `document.querySelector('[data-file-view="${v}"]')?.getAttribute("aria-pressed") === "true"`;
// the switch offers Diff only once git has answered for the file's folder, a moment after the file's name shows
const clickView = async (win, v) => {
    const button = `document.querySelector('[data-file-view="${v}"]')`;
    await wait(win, `!!${button}`);
    await win.ev(`${button}?.click()`);
};
// element/markdown.tsx draws a Markdown heading as a div.heading.is-N (its Heading component; docoutlineview.tsx's
// OUTLINE_SELECTOR.markdown is the same selector), never an h1
const hasHeading = (text) =>
    `[...(${DOC}?.querySelectorAll(".heading") ?? [])].some((h) => (h.textContent ?? "").includes(${JSON.stringify(text)}))`;
const GUIDE_DRAWN = hasHeading("File window guide");
const namedFile = (name) => `${FILE_NAME}.startsWith(${JSON.stringify(name)})`;
const MONACO_RESOURCES = `performance.getEntriesByType("resource").map((e) => e.name).filter((n) => /monaco/i.test(n))`;

// what Preview must and must not show, read in the page (step 3)
const PREVIEW_PROBE = `(() => {
    const doc = ${DOC};
    const card = [...(doc?.querySelectorAll("dl") ?? [])].find((d) => /owner/.test(d.textContent ?? "") && /verify/.test(d.textContent ?? ""));
    const box = doc?.querySelector('input[type="checkbox"]');
    return {
        card: !!card,
        heading: ${GUIDE_DRAWN},
        box: box ? { disabled: box.disabled, checked: box.checked } : null,
        plus: !!document.querySelector("[data-md-plus]"),
        // the File tab's Preview marks a selection it takes for Comment and Quote; this one takes none
        comment: !!document.querySelector("[data-md-sel]"),
        quote: !!document.querySelector("[data-md-quotable]"),
        outline: !!document.querySelector("[data-outline-rail]"),
        // the page keeps a reading column, however wide the window
        column: Math.round(doc?.querySelector("[data-md-doc-body]")?.getBoundingClientRect().width ?? 0),
        focusRead: !!document.querySelector("[data-chat-focus-read-group], [data-chat-focus-read-toggle]"),
    };
})()`;

// a link of the open Preview, by its text; a real click on it, as a person's
const followLink = (win, text) =>
    win.ev(`(() => {
        const a = [...(${DOC}?.querySelectorAll("a") ?? [])].find((x) => (x.textContent ?? "").trim() === ${JSON.stringify(text)});
        if (!a) return false;
        a.scrollIntoView({ block: "center" });
        a.click();
        return true;
    })()`);
const clickHeader = (win, attr) =>
    win.ev(`(() => { const b = document.querySelector(${JSON.stringify(`[${attr}]`)}); if (!b) return false; b.click(); return true; })()`);

// Back until guide.md is shown (the history may hold several steps), then its Preview
async function toGuide(win) {
    for (let i = 0; i < 8 && !(await win.ev(namedFile("guide.md"))); i++) {
        if (!(await clickHeader(win, "data-file-back"))) break;
        await sleep(500);
    }
    await clickView(win, "preview");
    return wait(win, GUIDE_DRAWN);
}
// guide.md's Preview, a link followed, the file shown at its own name
async function visit(win, link, name = link) {
    if (!(await toGuide(win))) return false;
    if (!(await followLink(win, link))) return false;
    return wait(win, namedFile(name));
}
// Back from a followed file to guide.md's Preview
async function backToGuide(win) {
    await clickHeader(win, "data-file-back");
    return wait(win, `${namedFile("guide.md")} && ${GUIDE_DRAWN}`);
}

// the word's count in the find bar over the open view: Ctrl+F, the word typed over the field, then Esc closes the bar
async function findCount(win, word) {
    await key(win, "f", "KeyF", 70, 2);
    const opened = await wait(win, `!!document.querySelector("[data-doc-find]")`, 4000);
    await win.ev(`(() => { const i = document.querySelector("[data-doc-find-input]"); i?.focus(); i?.select(); return !!i; })()`);
    await win.cdp("Input.insertText", { text: word });
    await sleep(600);
    const count = await win.ev(`document.querySelector("[data-doc-find-count]")?.textContent ?? ""`);
    await ESCAPE(win);
    const closed = await wait(win, `!document.querySelector("[data-doc-find]")`, 3000);
    const total = /^\d+\/(\d+)$/.exec(count ?? "");
    return { opened, count, total: total ? Number(total[1]) : null, closed };
}

// the rows of the open line diff
const DIFF_PROBE = `(() => {
    const root = document.querySelector("[data-line-diff]");
    const rows = [...(root?.querySelectorAll("[data-diff-row]") ?? [])];
    const text = (kind) => rows.filter((r) => r.getAttribute("data-diff-row") === kind).map((r) => (r.textContent ?? "").replace(/\\s+/g, " ").trim());
    return { root: !!root, rows: rows.length, add: text("add"), del: text("del"), gap: text("gap"), ctx: text("ctx").length };
})()`;

// ---- the window's RAM ---------------------------------------------------------------------------------------------------

// the working set of each process, in bytes, as the OS reports it: Windows Get-Process, elsewhere ps (rss is in KB)
export function workingSets(pids) {
    if (pids.length === 0) return [];
    if (process.platform === "win32") {
        const script = `Get-Process -Id ${pids.join(",")} -ErrorAction SilentlyContinue | ForEach-Object { "$($_.Id) $($_.WorkingSet64)" }`;
        const out = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { encoding: "utf8" });
        return out
            .split(/\r?\n/)
            .map((l) => l.trim().split(/\s+/))
            .filter((p) => p.length === 2 && Number.isFinite(Number(p[1])))
            .map(([pid, bytes]) => ({ pid: Number(pid), bytes: Number(bytes) }));
    }
    const out = execFileSync("ps", ["-o", "pid=,rss=", "-p", pids.join(",")], { encoding: "utf8" });
    return out
        .split(/\r?\n/)
        .map((l) => l.trim().split(/\s+/))
        .filter((p) => p.length === 2 && Number.isFinite(Number(p[1])))
        .map(([pid, kb]) => ({ pid: Number(pid), bytes: Number(kb) * 1024 }));
}

// the private working set of each process, in bytes, as { pid -> bytes }: the figure this project's 100 MB budget rows (the
// Sidecar's) read. Windows only (the performance counter's WorkingSetPrivate, by IDProcess); ps gives rss alone, so
// elsewhere, and when the counter cannot be read, the map is empty and a process has no private figure. The script holds no
// double quote: Node escapes one on its way into powershell.exe's command line
export function privateWorkingSets(pids) {
    const sets = new Map();
    if (pids.length === 0 || process.platform !== "win32") return sets;
    const filter = pids.map((pid) => `IDProcess=${Number(pid)}`).join(" OR ");
    const script =
        `Get-CimInstance -ClassName Win32_PerfFormattedData_PerfProc_Process -Filter '${filter}' ` +
        `| ForEach-Object { $_.IDProcess.ToString() + ' ' + $_.WorkingSetPrivate.ToString() }`;
    let out;
    try {
        out = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { encoding: "utf8", timeout: 60_000 });
    } catch {
        return sets;
    }
    for (const line of out.split(/\r?\n/)) {
        const p = line.trim().split(/\s+/);
        if (p.length === 2 && /^\d+$/.test(p[0]) && /^\d+$/.test(p[1])) sets.set(Number(p[0]), Number(p[1]));
    }
    return sets;
}

const mbOf = (bytes) => Math.round((bytes / MB) * 10) / 10;

// what the "ram" step reports for the window's renderers: the working set and the private working set (null where the OS
// gives none) of each pid and in total, the 100 MB limit, and over: the total working set against it. A flag for the person
// (docs/open-issues.md RAM watch), not a bound: `measured` is whether every pid was read with a size above 0
export function memoryReport(pids, sets, privates) {
    const list = Array.isArray(pids) ? pids : [];
    const total = sets.reduce((sum, p) => sum + p.bytes, 0);
    const perProcess = sets.map((p) => ({
        pid: p.pid,
        workingSetMB: mbOf(p.bytes),
        privateMB: privates.has(p.pid) ? mbOf(privates.get(p.pid)) : null,
    }));
    const allPrivate = perProcess.length > 0 && perProcess.every((p) => p.privateMB != null);
    return {
        measured: list.length > 0 && sets.length === list.length && sets.every((p) => p.bytes > 0),
        report: {
            pids: list,
            perProcess,
            totalWorkingSetMB: mbOf(total),
            totalPrivateMB: allPrivate ? mbOf(sets.reduce((sum, p) => sum + privates.get(p.pid), 0)) : null,
            limitMB: RAM_LIMIT / MB,
            over: total > RAM_LIMIT,
        },
    };
}

// ---- the scenario -----------------------------------------------------------------------------------------------------

export default function (kit) {
    const { polishWaitFor, polishNap, chooseProjectNamed, waitForProjectInConfig, UI_ROUTE } = kit;
    const CODE_SCOPE = `document.querySelector("[data-code-menu]")?.parentElement`;
    const ASIDE = `document.querySelector('aside[aria-label="Agent details"]')`;
    const shotOf = (target, step) => target.shot(`cdp-shots/${NAME}-${step}.png`);

    // Code on guide.md, at its Preview: the state its ⋯ menu opens a window from
    async function showGuideInCode(h) {
        await h.goto("code");
        const onProject = `(document.querySelector('[data-code-project-picker]')?.textContent ?? '').includes(${JSON.stringify(PROJECT)})`;
        if ((await h.ev(onProject)) !== true) {
            await h.ev(`document.querySelector('[data-code-project-picker]')?.click()`);
            await polishNap(300);
            await chooseProjectNamed(h, PROJECT);
            await polishWaitFor(h, onProject, 8000);
        }
        const onGuide = `document.querySelector('[data-code-path]')?.getAttribute('data-code-path') === "guide.md"`;
        if ((await h.ev(onGuide)) !== true) {
            const row = `[...document.querySelectorAll('[data-code-tree] [role="treeitem"]')].find((r) => (r.textContent ?? "").includes("guide.md"))`;
            await polishWaitFor(h, `!!${row}`, 10_000);
            await h.ev(`${row}?.click()`);
        }
        const opened = await polishWaitFor(h, onGuide, 10_000);
        await h.ev(`document.querySelector('[data-code-view-mode="preview"]')?.click()`);
        const preview = await polishWaitFor(h, `document.querySelector('[data-code-view-mode="preview"]')?.getAttribute("aria-pressed") === "true"`, 8000);
        return opened && preview && (await polishWaitFor(h, `!!document.querySelector("[data-code-menu]")`, 8000));
    }
    // Code's ⋯ → Open in new window, and the window it builds
    async function openFromCode(h, ctx) {
        if (!(await showGuideInCode(h))) throw new Error("Code did not show guide.md at its Preview");
        if ((await h.ev(fileMenuJs(CODE_SCOPE, "[data-file-new-window]", "click"))) !== true) {
            throw new Error("Code's ⋯ menu has no Open in new window row");
        }
        return attachWindow(h, ctx, "guide.md");
    }
    // the host command the row calls, with a query of our own: a window at a line, or on another file
    async function openByQuery(h, ctx, file, extra = {}) {
        const q = new URLSearchParams({ abs: join(ctx.repo, file), root: ctx.repo, view: "source", ...extra });
        await h.ev(`window.__TAURI_INTERNALS__.invoke("open_file_window", { query: ${JSON.stringify(q.toString())} })`);
        return attachWindow(h, ctx, file);
    }

    return [
        {
            name: NAME,
            surface: "code",
            host: true,
            // every shot of this scenario is a file window's (or the main window's, where a step says so)
            gotoShot: false,
            async arrange(h) {
                const base = mkdtempSync(join(tmpdir(), "vfw-"));
                const ctx = { base, tag: basename(base), open: new Map(), rosterSet: false };
                try {
                    Object.assign(ctx, seed(base));
                    ctx.guide = join(ctx.repo, "guide.md");
                    ctx.guideDisk = guideText(true);
                    await h.rpc("createproject", { name: PROJECT, path: ctx.repo });
                    ctx.project = true;
                    // the reload below must boot a frontend whose project list already has it
                    await waitForProjectInConfig(h, PROJECT);
                    await h.reload();
                    ctx.hostReady = await h.ev(`typeof window.__TAURI_INTERNALS__?.invoke === "function"`);
                } catch (e) {
                    ctx.arrangeError = String(e?.message ?? e);
                }
                return ctx;
            },
            async assert(h, ctx) {
                const steps = [];
                const rec = (step, ok, detail) =>
                    steps.push({ step, ok: ok === true, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
                if (ctx.arrangeError != null) {
                    rec("0. the temp repo and its Code project", false, ctx.arrangeError);
                    return steps;
                }
                if (ctx.hostReady !== true) {
                    rec("0. the main page can call the Tauri host", false, "window.__TAURI_INTERNALS__.invoke is missing: is this the Tauri dev app?");
                    return steps;
                }
                // a step that throws is a failed step, and the next one still runs
                const run = async (label, fn) => {
                    try {
                        await fn();
                    } catch (e) {
                        rec(label, false, `the step threw: ${String(e?.message ?? e)}`);
                    }
                };
                const st = { win: null };
                const S = {
                    codeMenu: "1. code menu: Code's ⋯ menu offers Open in new window, as its first row",
                    opens: "2. opens: the row opens a window of its own: title bar with the file name, Preview pressed, no Monaco loaded or drawn, at the main window's zoom",
                    preview: "3. preview: the frontmatter card and the heading draw, the task box is disabled and does not tick (the file is untouched), the outline rail shows, the text keeps a reading column under 800px, and no comment, quote or Focus read shows",
                    diagram: "4. diagram: the mermaid fence draws, its toolbar's Expand opens the viewer, and Escape closes it",
                    find: `5. find: Ctrl+F opens the find bar, and "${WORD}" counts 2 in Preview, 2 in Source and 3 in Diff`,
                    link: "6. link: the app.ts link opens it in the same page at Source (no new page target), Back returns, Forward again",
                    media: "7. media: the links to pic.png, doc.pdf, page.html and slide.md (a Marp deck) show the image, PDF, HTML and slide frames in turn, Back between them; deck.pptx shows its slides with no Preview / Source / Diff switch",
                    source: "8. source: Source has numbered rows with token colours, and a window opened at a line marks that row",
                    wrap: "9. wrap: the ⋯ menu's Wrap turns the Source's wrap off and on, and the long line's row height follows",
                    top: "10. top: scrolled down, Back to the top brings the scroller to 0",
                    place: "10b. place: long.ts's Source and Diff each come back where they were scrolled after a switch of view, and a line's window opens at the line first",
                    diff: "11. diff: guide.md's Diff against HEAD shows add and del rows and a gap",
                    committed: "12. committed: notes.ts's Diff names the second commit in its Committed in bar",
                    refused: "13. diff refused: bad.txt's Diff is Cannot show the diff, its base not being UTF-8",
                    same: "14. same: empty.txt's Diff says there is no change since the last commit",
                    refresh: `15. refresh: a write to the open file on disk shows in the window within ${POLL_REFRESH_MS / 1000} s`,
                    missing: "16. missing: the file deleted shows the missing state, and put back it reads again",
                    binary: "17. binary: blob.bin shows the binary state and big.txt the too-large one, and Monaco has still not loaded",
                    maximize: "18. maximize: the maximize button fills the screen's work area, and again restores the size",
                    minimize: "19. minimize: the minimize button minimizes the window within 3 s; the window closes with its own button and a fresh one opens",
                    pin: "20. pin and reopen: the pin toggles, and a window closed and opened again comes back at the same frame with the pin pressed",
                    second: `21. second window: with one open, a second opens ${OFFSET_PX} px down and right of it, and the window closed last is where the next one opens`,
                    openCode: "22. open in code: the window's Open in Code puts the main window on Code with that file",
                    fileTab: "23. file tab: the agent panel's File tab offers the row, and a file opened there with a Files changed base opens the window on Diff against that base",
                    ram: `24. ram: the file window's renderer memory is read and reported (working set, and private working set on Windows; a reading over ${RAM_LIMIT / MB} MB is flagged in the detail, not failed), and Monaco never loaded`,
                };

                // ---- 1. code menu
                let codeReady = false;
                await run(S.codeMenu, async () => {
                    codeReady = await showGuideInCode(h);
                    await h.ev(`document.querySelector("[data-code-menu]")?.click()`);
                    await polishWaitFor(h, `document.querySelector("[data-menu-item]") != null`, 3000);
                    const first = await h.ev(`(() => {
                        const row = document.querySelector("[data-file-new-window]");
                        const item = document.querySelector("[data-menu-item]");
                        return {
                            row: !!row,
                            first: !!row && !!item && (item === row || item.contains(row) || row.contains(item)),
                            label: (row?.textContent ?? "").trim(),
                        };
                    })()`);
                    await shotOf(h, "code-menu");
                    await h.ev(`(document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true }))`);
                    await polishWaitFor(h, `document.querySelector("[data-menu-item]") == null`, 2000);
                    const has = await h.ev(fileMenuJs(CODE_SCOPE, "[data-file-new-window]", "has"));
                    rec(S.codeMenu, codeReady && first.row && first.first && has === true && /Open in new window/i.test(first.label), { codeReady, first, has });
                });
                if (!codeReady) return steps;

                // ---- 2. opens
                await run(S.opens, async () => {
                    const win = await openFromCode(h, ctx);
                    st.win = win;
                    const drawn = await wait(win, GUIDE_DRAWN, 30_000);
                    const read = await win.ev(`({
                        url: location.href,
                        title: document.title,
                        titlebar: (document.querySelector("[data-file-window-titlebar]")?.textContent ?? "").trim(),
                        preview: ${viewPressed("preview")},
                        editor: !!document.querySelector(".monaco-editor"),
                        resources: ${MONACO_RESOURCES},
                        // the webview's zoom shows in its pixel ratio: the window keeps the main window's zoom
                        dpr: devicePixelRatio,
                    })`);
                    read.mainDpr = await h.ev(`devicePixelRatio`);
                    await shotOf(win, "opens");
                    rec(
                        S.opens,
                        drawn &&
                            /guide\.md/.test(read.titlebar) &&
                            /guide\.md/.test(read.title) &&
                            read.preview &&
                            !read.editor &&
                            read.resources.length === 0 &&
                            Math.abs(read.dpr - read.mainDpr) < 0.01,
                        read
                    );
                });
                if (st.win == null) return steps;
                const win = st.win;

                // ---- 3. preview
                await run(S.preview, async () => {
                    const probe = () => win.ev(PREVIEW_PROBE);
                    const before = await probe();
                    // a click on the box, and a selection over a paragraph (the File tab's Preview takes one for Comment
                    // and Quote)
                    await win.ev(`(() => {
                        const doc = ${DOC};
                        doc?.querySelector('input[type="checkbox"]')?.click();
                        const p = [...(doc?.querySelectorAll("p") ?? [])].find((x) => (x.textContent ?? "").includes(${JSON.stringify(WORD)}));
                        if (p) {
                            const r = document.createRange();
                            r.selectNodeContents(p);
                            const s = getSelection();
                            s.removeAllRanges();
                            s.addRange(r);
                            p.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
                        }
                        return !!p;
                    })()`);
                    await sleep(700);
                    const after = await probe();
                    await shotOf(win, "preview");
                    await win.ev(`getSelection().removeAllRanges()`);
                    const onDisk = readFileSync(ctx.guide, "utf8");
                    rec(
                        S.preview,
                        before.card &&
                            before.heading &&
                            before.box?.disabled === true &&
                            before.box.checked === false &&
                            after.box?.checked === false &&
                            onDisk === ctx.guideDisk &&
                            !after.plus &&
                            !after.comment &&
                            !after.quote &&
                            after.outline &&
                            after.column > 0 &&
                            after.column < 800 &&
                            !after.focusRead,
                        { before, after, fileUntouched: onDisk === ctx.guideDisk }
                    );
                });

                // ---- 4. diagram
                await run(S.diagram, async () => {
                    const diagram = `document.querySelector("[data-file-window-body] [data-mermaid-drawn]")`;
                    // the lazy mermaid chunk loads on the first diagram
                    const drawn = await wait(win, `!!${diagram}?.querySelector("svg g.node")`, 40_000);
                    await win.ev(`${diagram}?.scrollIntoView({ block: "center" })`);
                    await sleep(300);
                    const at = (el) => `(() => { const r = ${el}?.getBoundingClientRect(); return r ? { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) } : null; })()`;
                    const center = await win.ev(at(diagram));
                    // the toolbar stays at opacity 0 until the pointer is over the diagram
                    await win.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: center.x, y: center.y });
                    const toolbarShown = await wait(win, `(() => { const t = document.querySelector("[data-mermaid-toolbar]"); return !!t && getComputedStyle(t).opacity === "1"; })()`, 4000);
                    const expand = `document.querySelector('[data-mermaid-toolbar] button[aria-label="Expand"]')`;
                    const button = await win.ev(at(expand));
                    await win.cdp("Input.dispatchMouseEvent", { type: "mousePressed", x: button.x, y: button.y, button: "left", buttons: 1, clickCount: 1 });
                    await win.cdp("Input.dispatchMouseEvent", { type: "mouseReleased", x: button.x, y: button.y, button: "left", buttons: 0, clickCount: 1 });
                    // the first Expand fetches the viewer's chunk: wait for it, never assert on the click's own frame
                    const viewer = await wait(win, `!!document.querySelector("[data-mermaid-viewer] svg g.node")`, 20_000);
                    await sleep(400);
                    await shotOf(win, "diagram");
                    await ESCAPE(win);
                    const closed = await wait(win, `!document.querySelector("[data-mermaid-viewer]")`, 4000);
                    await win.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: 4, y: 4 });
                    rec(S.diagram, drawn && toolbarShown && viewer && closed, { drawn, toolbarShown, viewer, closed });
                });

                // ---- 5. find
                await run(S.find, async () => {
                    const preview = await findCount(win, WORD);
                    await shotOf(win, "find-preview");
                    await clickView(win, "source");
                    await wait(win, `!!document.querySelector("[data-file-source] [data-src-line]")`);
                    const source = await findCount(win, WORD);
                    await clickView(win, "diff");
                    await wait(win, `!!document.querySelector("[data-line-diff] [data-diff-row]")`, 20_000);
                    const diff = await findCount(win, WORD);
                    await ESCAPE(win);
                    await shotOf(win, "find-diff");
                    await clickView(win, "preview");
                    await wait(win, GUIDE_DRAWN);
                    rec(
                        S.find,
                        [preview, source, diff].every((f) => f.opened && f.closed) && preview.total === 2 && source.total === 2 && diff.total === 3,
                        { preview, source, diff }
                    );
                });

                // ---- 6. link
                await run(S.link, async () => {
                    await toGuide(win);
                    const pagesBefore = (await windowPages(ctx.tag)).length;
                    const clicked = await followLink(win, "app.ts");
                    const there = await wait(win, `${namedFile("app.ts")} && !!document.querySelector("[data-file-source] [data-src-line]")`);
                    const atSource = await win.ev(viewPressed("source"));
                    const titled = await win.ev(`document.title`);
                    const pagesAfter = (await windowPages(ctx.tag)).length;
                    await shotOf(win, "link");
                    await clickHeader(win, "data-file-back");
                    const back = await wait(win, `${namedFile("guide.md")} && ${GUIDE_DRAWN}`);
                    await clickHeader(win, "data-file-forward");
                    const forward = await wait(win, `${namedFile("app.ts")} && ${viewPressed("source")}`);
                    const back2 = await backToGuide(win);
                    rec(S.link, clicked && there && atSource && pagesBefore === 1 && pagesAfter === 1 && back && forward && back2, {
                        clicked,
                        there,
                        atSource,
                        titled,
                        pagesBefore,
                        pagesAfter,
                        back,
                        forward,
                        back2,
                    });
                });

                // ---- 7. media
                await run(S.media, async () => {
                    const frames = [];
                    for (const [link, sel] of [
                        ["pic.png", "[data-file-image]"],
                        ["doc.pdf", "[data-file-pdf]"],
                        ["page.html", "[data-file-html]"],
                        ["slide.md", "iframe[data-deck]"],
                    ]) {
                        const opened = await visit(win, link);
                        const shown = opened && (await wait(win, `!!document.querySelector(${JSON.stringify(sel)})`));
                        const read = await win.ev(`(() => {
                            const el = document.querySelector(${JSON.stringify(sel)});
                            const img = el?.tagName === "IMG" ? el : el?.querySelector?.("img");
                            return { tag: el?.tagName ?? null, naturalWidth: img?.naturalWidth ?? null };
                        })()`);
                        await shotOf(win, `media-${link.split(".")[1]}`);
                        const back = await backToGuide(win);
                        frames.push({ link, opened, shown, ...read, back });
                    }
                    // a deck in a git repo, where other files get Source and Diff: it gets neither
                    const deckOpened = await visit(win, "deck.pptx");
                    const deckShown = deckOpened && (await wait(win, `!!document.querySelector('[data-file-pptx][data-deck-state="shown"]')`, 30_000));
                    const noSwitch = await win.ev(`!document.querySelector("[data-file-view]")`);
                    await shotOf(win, "media-pptx");
                    const deckBack = await backToGuide(win);
                    rec(S.media, frames.every((f) => f.opened && f.shown && f.back) && deckShown && noSwitch && deckBack, {
                        frames,
                        deck: { opened: deckOpened, shown: deckShown, noSwitch, back: deckBack },
                    });
                });

                // ---- 8. source: a window opened at a line (the host command the menu row calls, with a line)
                await run(S.source, async () => {
                    const at = await openByQuery(h, ctx, "app.ts", { line: String(APP_HIT_LINE) });
                    const rows = await wait(at, `document.querySelectorAll("[data-file-source] [data-src-line]").length >= ${APP_LINES.length}`);
                    await sleep(600); // the opened line is centred once the rows are in
                    const read = await at.ev(`(() => {
                        const scroller = document.querySelector("[data-file-source]");
                        const rows = [...document.querySelectorAll("[data-file-source] [data-src-line]")];
                        // the colours of the code's own spans: a line number is a span too, and its colour alone is not highlighting
                        const colours = new Set();
                        for (const row of rows) {
                            for (const span of row.querySelectorAll("span")) {
                                const text = (span.textContent ?? "").trim();
                                if (text !== "" && !/^\\d+$/.test(text)) colours.add(getComputedStyle(span).color);
                            }
                        }
                        const hit = [...document.querySelectorAll("[data-src-hit]")];
                        const box = hit[0]?.getBoundingClientRect();
                        const view = scroller?.getBoundingClientRect();
                        return {
                            rows: rows.length,
                            colours: colours.size,
                            hits: hit.map((r) => r.getAttribute("data-src-line")),
                            inView: !!box && !!view && box.top >= view.top - 1 && box.bottom <= view.bottom + 1,
                            monaco: !!document.querySelector(".monaco-editor"),
                        };
                    })()`);
                    await shotOf(at, "source");
                    // the mark says where the link points, then goes; the row keeps its attribute
                    const faded = await wait(at, `getComputedStyle(document.querySelector("[data-src-hit]")).borderLeftColor === "rgba(0, 0, 0, 0)"`);
                    const closed = await closeWindow(ctx, at);
                    rec(
                        S.source,
                        rows && read.rows >= APP_LINES.length && read.colours >= 2 && JSON.stringify(read.hits) === JSON.stringify([String(APP_HIT_LINE)]) && read.inView && !read.monaco && faded && closed,
                        { ...read, faded, closed }
                    );
                });

                // ---- 9. wrap
                await run(S.wrap, async () => {
                    await toGuide(win);
                    await clickView(win, "source");
                    await wait(win, `!!document.querySelector("[data-file-source] [data-src-line]")`);
                    const long = `[...document.querySelectorAll("[data-file-source] [data-src-line]")].find((r) => (r.textContent ?? "").includes("LONGLINE"))`;
                    const state = async () => ({
                        wrap: await win.ev(`document.querySelector("[data-wrap]")?.getAttribute("data-wrap") ?? null`),
                        height: await win.ev(`${long}?.getBoundingClientRect().height ?? null`),
                    });
                    const toggle = async () => {
                        const clicked = await win.ev(fileMenuJs("document", "[data-file-wrap]", "click"));
                        await sleep(500);
                        return clicked === true;
                    };
                    const start = await state();
                    const c1 = await toggle();
                    const flipped = await state();
                    await shotOf(win, "wrap");
                    const c2 = await toggle();
                    const restored = await state();
                    const wrapped = start.wrap === "on" ? start : flipped;
                    const plain = start.wrap === "on" ? flipped : start;
                    rec(
                        S.wrap,
                        c1 &&
                            c2 &&
                            start.wrap != null &&
                            flipped.wrap != null &&
                            flipped.wrap !== start.wrap &&
                            restored.wrap === start.wrap &&
                            wrapped.height > plain.height * 1.5 &&
                            Math.abs(restored.height - start.height) <= SIZE_SLACK,
                        { start, flipped, restored }
                    );
                });

                // ---- 10. top
                await run(S.top, async () => {
                    const moved = await win.ev(`(() => { const s = ${DOC}; if (!s) return null; s.scrollTop = 600; return s.scrollTop; })()`);
                    await sleep(300);
                    const clicked = await win.ev(fileMenuJs("document", "[data-file-top]", "click"));
                    const atTop = await wait(win, `(${DOC}?.scrollTop ?? -1) < 1`, 5000);
                    await shotOf(win, "top");
                    rec(S.top, moved > 100 && clicked === true && atTop, { moved, clicked, atTop });
                });

                // ---- 10b. place
                await run(S.place, async () => {
                    const at = await openByQuery(h, ctx, "long.ts", { line: "150" });
                    const ready = (v) => wait(at, v === "source" ? `!!document.querySelector("[data-file-source] [data-src-line]")` : `!!document.querySelector("[data-line-diff] [data-diff-row]")`, 20_000);
                    const top = () => at.ev(`Math.round(${DOC}?.scrollTop ?? -1)`);
                    const scrollTo = async (y) => {
                        await at.ev(`(() => { const s = ${DOC}; s.scrollTop = ${y}; s.setAttribute("data-kept-mark", ""); })()`);
                        await sleep(300);
                        return top();
                    };
                    const marked = () => at.ev(`!!document.querySelector("[data-kept-mark]")`);
                    await ready("source");
                    await sleep(500);
                    const atLine = await top();
                    const source = await scrollTo(700);
                    await clickView(at, "diff");
                    const diffDrawn = await ready("diff");
                    const diffFirst = await top();
                    const diff = await scrollTo(1100);
                    await clickView(at, "source");
                    await ready("source");
                    const sourceBack = await top();
                    const sourceNew = !(await marked());
                    await clickView(at, "diff");
                    await ready("diff");
                    const diffBack = await top();
                    const diffNew = !(await marked());
                    await shotOf(at, "place");
                    const closed = await closeWindow(ctx, at);
                    const near = (a, b) => Math.abs(a - b) <= SIZE_SLACK;
                    rec(
                        S.place,
                        atLine > 1500 && near(source, 700) && diffDrawn && diffFirst === 0 && near(diff, 1100) && near(sourceBack, 700) && sourceNew && near(diffBack, 1100) && diffNew && closed,
                        { atLine, source, diffFirst, diff, sourceBack, sourceNew, diffBack, diffNew, closed }
                    );
                });

                // ---- 11. diff
                await run(S.diff, async () => {
                    await toGuide(win);
                    await clickView(win, "diff");
                    const shown = await wait(win, `!!document.querySelector("[data-line-diff] [data-diff-row]")`, 20_000);
                    const read = await win.ev(DIFF_PROBE);
                    await shotOf(win, "diff");
                    rec(
                        S.diff,
                        shown &&
                            (await win.ev(viewPressed("diff"))) &&
                            read.add.some((t) => t.includes(PARA_NEW)) &&
                            read.del.some((t) => t.includes(PARA_OLD)) &&
                            read.add.some((t) => t.includes(END_NEW)) &&
                            read.del.some((t) => t.includes(END_OLD)) &&
                            read.gap.length >= 1,
                        { shown, add: read.add, del: read.del, gap: read.gap, ctx: read.ctx }
                    );
                });

                // ---- 12. committed
                await run(S.committed, async () => {
                    const opened = await visit(win, "notes.ts");
                    await clickView(win, "diff");
                    const bar = await wait(win, `!!document.querySelector("[data-file-diff-commit]")`, 20_000);
                    const read = await win.ev(`(() => {
                        const b = document.querySelector("[data-file-diff-commit]");
                        return { hash: b?.getAttribute("data-file-diff-commit") ?? null, text: (b?.textContent ?? "").replace(/\\s+/g, " ").trim() };
                    })()`);
                    const rows = await win.ev(DIFF_PROBE);
                    await shotOf(win, "committed");
                    const back = await backToGuide(win);
                    const named = read.hash != null && (ctx.second.startsWith(read.hash) || read.hash.startsWith(ctx.second));
                    rec(S.committed, opened && bar && named && read.text.includes(SECOND_SUBJECT) && rows.add.length >= 1 && rows.del.length >= 1 && back, {
                        opened,
                        bar,
                        second: ctx.second,
                        ...read,
                        add: rows.add,
                        del: rows.del,
                        back,
                    });
                });

                // ---- 13. diff refused
                await run(S.refused, async () => {
                    const opened = await visit(win, "bad.txt");
                    await clickView(win, "diff");
                    const none = await wait(win, `!!document.querySelector("[data-file-diff-none]")`, 20_000);
                    const text = await win.ev(`(document.querySelector("[data-file-diff-none]")?.textContent ?? "").replace(/\\s+/g, " ").trim()`);
                    await shotOf(win, "diff-refused");
                    const back = await backToGuide(win);
                    rec(S.refused, opened && none && /Cannot show the diff/i.test(text) && back, { opened, none, text, back });
                });

                // ---- 14. same
                await run(S.same, async () => {
                    const opened = await visit(win, "empty.txt");
                    await clickView(win, "diff");
                    const same = await wait(win, `!!document.querySelector("[data-file-diff-same]")`, 20_000);
                    const text = await win.ev(`(document.querySelector("[data-file-diff-same]")?.textContent ?? "").replace(/\\s+/g, " ").trim()`);
                    await shotOf(win, "same");
                    const back = await backToGuide(win);
                    rec(S.same, opened && same && /No change since the last commit/i.test(text) && back, { opened, same, text, back });
                });

                // ---- 15. refresh
                await run(S.refresh, async () => {
                    await toGuide(win);
                    const marker = `refresh-marker-${Date.now()}`;
                    const original = readFileSync(ctx.guide, "utf8");
                    let shown = false;
                    let restored = false;
                    const startedAt = Date.now();
                    try {
                        writeFileSync(ctx.guide, original + `\n${marker}\n`);
                        shown = await wait(win, `(${DOC}?.textContent ?? "").includes(${JSON.stringify(marker)})`, POLL_REFRESH_MS);
                        await shotOf(win, "refresh");
                    } finally {
                        writeFileSync(ctx.guide, original);
                    }
                    const tookMs = Date.now() - startedAt;
                    restored = await wait(win, `!(${DOC}?.textContent ?? "").includes(${JSON.stringify(marker)}) && ${GUIDE_DRAWN}`, POLL_REFRESH_MS + 3000);
                    rec(S.refresh, shown && restored, { shown, restored, tookMs });
                });

                // ---- 16. missing
                await run(S.missing, async () => {
                    await toGuide(win);
                    const original = readFileSync(ctx.guide, "utf8");
                    let missing = false;
                    let readAgain = false;
                    try {
                        unlinkSync(ctx.guide);
                        missing = await wait(win, `!!document.querySelector('[data-file-state="missing"]')`, STATE_WAIT_MS);
                        await shotOf(win, "missing");
                    } finally {
                        writeFileSync(ctx.guide, original);
                    }
                    readAgain = await wait(win, `!document.querySelector("[data-file-state]") && ${GUIDE_DRAWN}`, STATE_WAIT_MS);
                    rec(S.missing, missing && readAgain && readFileSync(ctx.guide, "utf8") === original, { missing, readAgain });
                });

                // ---- 17. binary, too large, and Monaco still not loaded after every view
                await run(S.binary, async () => {
                    const states = [];
                    for (const [link, kind] of [
                        ["blob.bin", "binary"],
                        ["big.txt", "toolarge"],
                    ]) {
                        const opened = await visit(win, link);
                        const shown = opened && (await wait(win, `!!document.querySelector('[data-file-state="${kind}"]')`, STATE_WAIT_MS));
                        await shotOf(win, kind);
                        const back = await backToGuide(win);
                        states.push({ link, kind, opened, shown, back });
                    }
                    const monaco = await win.ev(`({ editor: !!document.querySelector(".monaco-editor"), resources: ${MONACO_RESOURCES} })`);
                    rec(S.binary, states.every((s) => s.opened && s.shown && s.back) && !monaco.editor && monaco.resources.length === 0, { states, monaco });
                });

                // ---- 18. maximize
                await run(S.maximize, async () => {
                    await toGuide(win);
                    const before = await settledFrame(win);
                    const avail = await win.ev(`screen.availWidth`);
                    const preState = before.w < avail - MAXIMIZED_SLACK; // otherwise the window could not tell it filled the screen
                    await clickHeader(win, "data-file-window-max");
                    const filled = await until(async () => Math.abs((await win.ev(`window.outerWidth`)) - avail) <= MAXIMIZED_SLACK, 6000);
                    await sleep(500);
                    const maximized = await frameOf(win);
                    await shotOf(win, "maximize");
                    await clickHeader(win, "data-file-window-max");
                    const restoredOk = await until(async () => sameSize(await frameOf(win), before), 6000);
                    const restored = await frameOf(win);
                    rec(S.maximize, preState && filled && restoredOk, { avail, before, maximized, restored, preState });
                });

                // ---- 19. minimize: then this window closes and a fresh one opens for the rest
                await run(S.minimize, async () => {
                    await shotOf(win, "minimize");
                    const label = await win.ev(`window.__TAURI_INTERNALS__.metadata.currentWindow.label`);
                    await clickHeader(win, "data-file-window-min");
                    // the window is asked, through the main page's grant: its own page has none, and document.hidden stays
                    // false in a Final, which keeps every page shown for its shots (ARC_KEEP_PAGE_SHOWN)
                    const minimized = await until(
                        () => h.ev(`window.__TAURI_INTERNALS__.invoke("plugin:window|is_minimized", { label: ${JSON.stringify(label)} })`),
                        3000
                    );
                    const closed = await closeWindow(ctx, win);
                    const fresh = await openFromCode(h, ctx);
                    st.win = fresh;
                    const drawn = await wait(fresh, GUIDE_DRAWN, 30_000);
                    rec(S.minimize, minimized && closed && drawn, { minimized, closed, drawn });
                });
                if (st.win === win || st.win == null) return steps;
                const w2 = st.win;

                // ---- 20. pin and reopen
                let reopened = null;
                await run(S.pin, async () => {
                    const was = await isPinned(w2);
                    const pinned = await setPin(w2, true);
                    const before = await settledFrame(w2);
                    await shotOf(w2, "pin");
                    const closed = await closeWindow(ctx, w2);
                    const w3 = await openFromCode(h, ctx);
                    reopened = w3;
                    st.win = w3;
                    await wait(w3, GUIDE_DRAWN, 30_000);
                    const after = await settledFrame(w3);
                    const stillPinned = await isPinned(w3);
                    const urlPinned = /[?&]pinned=1(?:&|#|$)/.test(w3.url);
                    const unpinned = await setPin(w3, false);
                    rec(S.pin, was === false && pinned && closed && sameFrame(before, after) && stillPinned && unpinned, {
                        was,
                        pinned,
                        closed,
                        before,
                        after,
                        stillPinned,
                        urlPinned,
                        unpinned,
                    });
                });
                if (reopened == null) return steps;
                const w3 = reopened;

                // ---- 21. second window: offset from the first; the one closed last is where the next opens
                let lastWin = null;
                await run(S.second, async () => {
                    const first = await settledFrame(w3);
                    const w4 = await openByQuery(h, ctx, "app.ts");
                    await wait(w4, `!!document.querySelector("[data-file-source] [data-src-line]")`, 20_000);
                    const second = await settledFrame(w4);
                    const dx = second.x - first.x;
                    const dy = second.y - first.y;
                    const offset = Math.abs(dx - OFFSET_PX) <= SIZE_SLACK && Math.abs(dy - OFFSET_PX) <= SIZE_SLACK;
                    await shotOf(w4, "second-window");
                    // the first window closes, then the second, last: the record is where that one was
                    const closedFirst = await closeWindow(ctx, w3);
                    const left = await settledFrame(w4);
                    const closedSecond = await closeWindow(ctx, w4);
                    const w5 = await openByQuery(h, ctx, "app.ts");
                    lastWin = w5;
                    await wait(w5, `!!document.querySelector("[data-file-source] [data-src-line]")`, 20_000);
                    const next = await settledFrame(w5);
                    rec(S.second, offset && closedFirst && closedSecond && sameFrame(left, next), {
                        first,
                        second,
                        dx,
                        dy,
                        closedFirst,
                        closedSecond,
                        leftAt: left,
                        nextOpenedAt: next,
                    });
                });
                if (lastWin == null) return steps;
                const w5 = lastWin;

                // ---- 22. open in code: the main window goes elsewhere first, so Code is the window's doing
                await run(S.openCode, async () => {
                    await h.goto("cockpit");
                    const away = (await h.activeSurfaceLabel()) !== "Code";
                    const clicked = await clickHeader(w5, "data-file-open-code");
                    const onCode = await polishWaitFor(
                        h,
                        `document.querySelector('[data-code-path]')?.getAttribute('data-code-path') === "app.ts"`,
                        15_000
                    );
                    const surface = await h.activeSurfaceLabel();
                    await shotOf(h, "open-in-code");
                    rec(S.openCode, away && clicked && onCode && surface === "Code", { away, clicked, onCode, surface });
                });

                // ---- 23. file tab: the agent panel's File tab, a file opened with a Files changed base
                let tabWin = null;
                await run(S.fileTab, async () => {
                    await AC.setRoster(h, roster(ctx));
                    ctx.rosterSet = true;
                    await h.goto("agent");
                    const shown = await polishWaitFor(h, `!!document.querySelector('[data-agent-terminal="${AGENT}"]')`, WAIT_MS);
                    if (!shown) throw new Error("the fixture agent never showed its terminal");
                    await h.rpc("uireveal", { address: `agent:${AGENT}` }, UI_ROUTE);
                    // what the Files changed list opens: the file, its repo, and the commit the list is measured from. The
                    // first commit makes notes.ts differ (HEAD would show it as committed and unchanged)
                    const ref = { abs: join(ctx.repo, "notes.ts"), root: ctx.repo, diff: { rel: "notes.ts", base: ctx.first } };
                    await AC.agentPage(
                        h,
                        `const store = await mod("app/view/agents/agentrailstore.ts");
                        store.openFileInPanel(agentsModel(), ${JSON.stringify(AGENT)}, ${JSON.stringify(ref)});
                        return true;`
                    );
                    const head = await polishWaitFor(h, `!!${ASIDE}?.querySelector("[data-file-head]")`, WAIT_MS);
                    const offered = (await h.ev(fileMenuJs(ASIDE, "[data-file-new-window]", "has"))) === true;
                    await shotOf(h, "file-tab");
                    const clicked = (await h.ev(fileMenuJs(ASIDE, "[data-file-new-window]", "click"))) === true;
                    const w6 = await attachWindow(h, ctx, "notes.ts");
                    tabWin = w6;
                    const diff = await wait(w6, `!!document.querySelector("[data-line-diff] [data-diff-row]")`, 20_000);
                    const read = await w6.ev(`({
                        url: location.href,
                        diffPressed: ${viewPressed("diff")},
                        commitBar: !!document.querySelector("[data-file-diff-commit]"),
                        same: !!document.querySelector("[data-file-diff-same]"),
                    })`);
                    const rows = await w6.ev(DIFF_PROBE);
                    await shotOf(w6, "file-tab");
                    const query = new URL(read.url).searchParams;
                    rec(
                        S.fileTab,
                        head &&
                            offered &&
                            clicked &&
                            diff &&
                            read.diffPressed &&
                            query.get("view") === "diff" &&
                            query.get("rel") === "notes.ts" &&
                            query.get("base") === ctx.first &&
                            // against the first commit the change is rows, not "Committed in" and not "no change"
                            !read.commitBar &&
                            !read.same &&
                            rows.add.length >= 1 &&
                            rows.del.length >= 1,
                        { head, offered, clicked, diff, query: Object.fromEntries(query), ...read, add: rows.add, del: rows.del }
                    );
                });

                // ---- 24. ram: one window's renderers, the others closed. Reports; fails only when it cannot measure or Monaco loaded
                await run(S.ram, async () => {
                    for (const other of [...ctx.open.keys()]) {
                        if (other !== tabWin) await closeWindow(ctx, other);
                    }
                    if (tabWin == null || !ctx.open.has(tabWin)) throw new Error("the File tab's window is not open to measure");
                    await sleep(3000); // the window's own first work (highlight, diff, polling) is done
                    const pids = await h.ev(`window.__TAURI_INTERNALS__.invoke("file_window_pids")`);
                    const list = Array.isArray(pids) ? pids : [];
                    const sets = workingSets(list);
                    const { measured, report } = memoryReport(pids, sets, privateWorkingSets(list));
                    const monaco = await tabWin.ev(`({ editor: !!document.querySelector(".monaco-editor"), resources: ${MONACO_RESOURCES} })`);
                    // a reading over the limit is flagged in the detail (`over`), never a failure: it is the person's call to drop or cap
                    rec(S.ram, measured && !monaco.editor && monaco.resources.length === 0, { measured, ...report, monaco });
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
                // every window the scenario attached to, unpinned first so the host's remembered record is not left pinned
                for (const win of [...(ctx.open?.keys() ?? [])]) {
                    await step("unpin and close a file window", async () => {
                        // a window whose pin cannot be read is still closed
                        await setPin(win, false).catch((e) => console.error(`${NAME} teardown: unpin failed: ${e?.message ?? e}`));
                        await closeWindow(ctx, win);
                    });
                }
                // a window it opened and never attached to (an attach that failed) is found again by its url
                await step("close the windows left under the temp dir", async () => {
                    for (let i = 0; i < 8 && ctx.tag != null; i++) {
                        const left = await windowPages(ctx.tag);
                        if (left.length === 0) return;
                        const match = new RegExp(`^${esc(left[0].url)}$`);
                        const win = await attachByUrl(match, { pageReady: WINDOW_READY, shots: h.shots, waitMs: 3000 });
                        ctx.open.set(win, match);
                        await setPin(win, false).catch((e) => console.error(`${NAME} teardown: unpin failed: ${e?.message ?? e}`));
                        await closeWindow(ctx, win);
                    }
                });
                if (ctx.rosterSet) await step("put the roster back", () => AC.restoreRoster(h));
                await step("leave the agent and Code", () => h.goto("cockpit"));
                if (ctx.project) await step("delete the project", () => h.rpc("deleteproject", { name: PROJECT }));
                if (ctx.base) {
                    await step("remove the temp dir", () => rmSync(ctx.base, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 }));
                }
            },
        },
    ];
}
