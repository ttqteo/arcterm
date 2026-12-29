// docx-view: a .docx drawn inside arcterm (frontend/app/view/agents/docxframe.tsx, docxfile.ts, docxtree.ts), in the Agent
// panel's File tab, in Code, in Code's side column and in a file window. A host: true scenario: it opens a file window.
//
// The fixture is a temp git repo and one fixture agent with no shell (a made-up block id) working in it, as pptx-view does.
// doc.docx is the committed fixture (scripts/cdp/fixtures/docx/make-doc.py: three pages; a list that goes on under a
// second id, a caption numbered by a simple field, a web link and one inside the document, and a chart that is left
// out). Every other document is made from it.
//
// DOM contract: root [data-doc] with [data-doc-state="loading|shown|failed"], beside it the caller's hook
// [data-file-docx] (File tab, file window), [data-code-docx] or [data-code-side-docx]; bar [data-doc-bar] with
// [data-doc-zoom-out], [data-doc-zoom] (the percent), [data-doc-zoom-in], [data-doc-note], [data-doc-stale],
// [data-file-os-open]; scroller [data-doc-scroll]; the pages in the shadow root of [data-doc-pages], one section.docx
// each; the failure block [data-file-state="doc"] with [data-doc-reason], Open and Show in Explorer.
//
// The scenario changes only its temp repo. Teardown closes the file window it opened, puts back the host calls it spied
// on, the viewport, the panel's file tree, the roster and Code's project, and removes the temp directory.

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";
import { attachByUrl, waitFor } from "./attach.mjs";
import { checks } from "./checks.mjs";

const NAME = "docx-view";
const AGENT = "fx-docx-view";
const BLOCK = "fx-blk-docx-view";
const WAIT_MS = 15_000;
// the file is read again once a second for ten tries before the note comes (pptxmodel.ts DECK_TRIES)
const STALE_MS = 25_000;
const FIXTURE = new URL("./fixtures/docx/doc.docx", import.meta.url);
const OLD_TEXT = "Trang hai: họp đầu tuần lúc 9 giờ.";
const NEW_TEXT = "Trang hai: đã đổi trên đĩa.";
const NOTE = "Something in this document is missing here.";
const STALE = "The file on disk cannot be read. This is the version before it.";
const VIEWPORT = { width: 1600, height: 760, deviceScaleFactor: 1, mobile: false };
const ON_MAC = process.platform === "darwin";

async function changedDoc() {
    const JSZip = createRequire(new URL("../../frontend/_.js", import.meta.url))("jszip");
    const zip = await JSZip.loadAsync(readFileSync(FIXTURE));
    const xml = await zip.file("word/document.xml").async("string");
    if (!xml.includes(OLD_TEXT)) throw new Error("the fixture has lost the line to change");
    zip.file("word/document.xml", xml.replace(OLD_TEXT, NEW_TEXT));
    return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

// a password-protected file is no ZIP but an OLE file naming an EncryptedPackage stream in UTF-16LE
const passwordDoc = () =>
    Buffer.concat([
        Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
        Buffer.alloc(504),
        Buffer.from("EncryptedPackage", "utf16le"),
        Buffer.alloc(512),
    ]);

function seed(base) {
    const repo = join(base, "repo");
    const logs = join(base, "transcripts");
    mkdirSync(repo);
    mkdirSync(logs);
    const git = (...args) =>
        execFileSync("git", ["-C", repo, "-c", "user.email=v@v", "-c", "user.name=v", "-c", "core.autocrlf=false", ...args], { stdio: "pipe" });
    const put = (name, data) => writeFileSync(join(repo, name), data);
    const fixture = readFileSync(FIXTURE);
    git("init", "-q", "--initial-branch=main");
    put("README.md", "# documents\n");
    for (const name of ["doc.docx", "other.docx", "live.docx", "side.docx"]) put(name, fixture);
    git("add", ".");
    git("commit", "-qm", "seed");
    put("late.docx", fixture.subarray(0, fixture.length >> 1));
    put("password.docx", passwordDoc());
    const transcript = join(logs, "docx-view.jsonl");
    const prompt = { type: "user", message: { role: "user", content: [{ type: "text", text: "read the document" }] } };
    writeFileSync(transcript, JSON.stringify({ cwd: repo, ...prompt }) + "\n");
    return { repo, transcript };
}

const roster = (ctx) => [
    {
        id: AGENT,
        name: "document agent",
        blockId: BLOCK,
        transcriptPath: ctx.transcript,
        project: "verify-docx-view",
        task: "read the document",
        state: "idle",
        agent: "claude",
        model: "opus",
        idleSince: Date.now() - 60_000,
    },
];

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const ASIDE = `document.querySelector('aside[aria-label="Agent details"]')`;

// the document of `hook` under `scope` that shows `file` (its data-doc is the absolute path, in either separator)
const rootOf = (scope, hook, file) =>
    `[...(${scope}?.querySelectorAll("[${hook}][data-doc]") ?? [])].find((r) => (r.getAttribute("data-doc") ?? "").replace(/\\\\/g, "/").endsWith(${JSON.stringify(`/${file}`)}))`;
const tabDoc = (file) => rootOf(ASIDE, "data-file-docx", file);
const codeDoc = (file) => rootOf("document", "data-code-docx", file);
const sideDoc = (file) => rootOf("document", "data-code-side-docx", file);
const shadowOf = (root) => `${root}?.querySelector("[data-doc-pages]")?.shadowRoot`;

// everything a step reads of one document, null while it is not on the page
const probeJs = (root) => `(() => {
    const root = ${root};
    if (!root) return null;
    const scroller = root.querySelector("[data-doc-scroll]");
    const pages = [...(root.querySelector("[data-doc-pages]")?.shadowRoot?.querySelectorAll("section.docx") ?? [])];
    const block = root.querySelector('[data-file-state="doc"]');
    return {
        state: root.getAttribute("data-doc-state"),
        zoom: (root.querySelector("[data-doc-zoom]")?.textContent ?? "").trim(),
        note: root.querySelector("[data-doc-note]")?.textContent?.trim() ?? null,
        stale: root.querySelector("[data-doc-stale]")?.textContent?.trim() ?? null,
        pages: pages.map((p) => p.textContent.replace(/\\s+/g, " ").trim()),
        pageWidth: pages[0]?.getBoundingClientRect().width ?? 0,
        paneWidth: scroller?.clientWidth ?? 0,
        scrollTop: scroller?.scrollTop ?? 0,
        scrollWidth: scroller?.scrollWidth ?? 0,
        reason: root.querySelector("[data-doc-reason]")?.getAttribute("data-doc-reason") ?? null,
        buttons: [...(block?.querySelectorAll("button") ?? [])].map((b) => (b.textContent ?? "").trim()),
    };
})()`;

const probe = (page, root) => page.ev(probeJs(root));
async function until(page, root, condition, ms = WAIT_MS) {
    const ok = await waitFor(page.ev, `(() => { const s = ${probeJs(root)}; return !!s && (${condition}); })()`, ms, 250);
    return { ok, s: await probe(page, root) };
}
const shown = (page, root, ms = 30_000) => until(page, root, `s.state === "shown" && s.pages.length > 0 && s.pageWidth > 0`, ms);
const clickIn = (page, root, selector) =>
    page.ev(`(() => { const b = ${root}?.querySelector(${JSON.stringify(selector)}); b?.click(); return !!b; })()`);

// the smallest element of the pages whose text is exactly `text`: its box, and how far it is below the pane's top
const textRect = (root, text) => `(() => {
    const all = [...(${shadowOf(root)}?.querySelectorAll("p, a, h1, h2, span") ?? [])].filter((el) => (el.textContent ?? "").trim() === ${JSON.stringify(text)});
    const el = all[all.length - 1];
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const pane = ${root}.querySelector("[data-doc-scroll]").getBoundingClientRect();
    return { left: r.left, right: r.right, x: r.left + r.width / 2, y: r.top + r.height / 2, below: r.top - pane.top, paneHeight: pane.height };
})()`;
// scrolls the text to the middle of the pane
const toText = (page, root, text) =>
    page.ev(`(() => { const at = ${textRect(root, text)}; if (!at) return false; ${root}.querySelector("[data-doc-scroll]").scrollTop += at.below - at.paneHeight / 2; return true; })()`);

const mouse = (page, type, x, y, extra = {}) => page.cdp("Input.dispatchMouseEvent", { type, x, y, ...extra });
async function realClick(page, at) {
    await mouse(page, "mousePressed", at.x, at.y, { button: "left", buttons: 1, clickCount: 1 });
    await mouse(page, "mouseReleased", at.x, at.y, { button: "left", buttons: 0, clickCount: 1 });
}

// openPath, revealPath and openExternal record their argument and do nothing: the person's machine opens nothing
const SPY = `(() => {
    window.__docxReal = { openPath: window.api.openPath, revealPath: window.api.revealPath, openExternal: window.api.openExternal };
    window.__docxCalls = { openPath: [], revealPath: [], openExternal: [] };
    for (const name of Object.keys(window.__docxReal)) window.api[name] = (arg) => window.__docxCalls[name].push(String(arg));
    return true;
})()`;
const UNSPY = `(() => { if (window.__docxReal) Object.assign(window.api, window.__docxReal); delete window.__docxReal; delete window.__docxCalls; return true; })()`;
const calls = (h, name) => h.ev(`window.__docxCalls?.${name} ?? []`);

export default function (kit) {
    const { UI_ROUTE } = kit;

    const openInTab = (h, ctx, file) =>
        AC.agentPage(
            h,
            `const store = await mod("app/view/agents/agentrailstore.ts");
            store.openFileInPanel(agentsModel(), ${JSON.stringify(AGENT)}, ${JSON.stringify({ abs: join(ctx.repo, file), root: ctx.repo })});
            return true;`
        );
    const openInCode = (h, ctx, file) => h.rpc("eventpublish", { event: "openfile", data: { path: join(ctx.repo, file) } });

    return [
        {
            name: NAME,
            surface: "agent",
            host: true,
            async arrange(h) {
                const base = mkdtempSync(join(tmpdir(), "vdx-"));
                const ctx = { base, tag: basename(base), win: null };
                try {
                    Object.assign(ctx, seed(base));
                    await h.cdp("Emulation.setDeviceMetricsOverride", VIEWPORT);
                    ctx.emulated = true;
                    await AC.setRoster(h, roster(ctx));
                    ctx.rosterSet = true;
                    await h.goto("agent");
                    if (!(await waitFor(h.ev, `!!document.querySelector('[data-agent-terminal="${AGENT}"]')`, WAIT_MS, 200))) {
                        throw new Error("the fixture agent never showed its terminal");
                    }
                    await h.rpc("uireveal", { address: `agent:${AGENT}` }, UI_ROUTE);
                    // the File tab takes the whole panel: the tree's strip would leave the pages a sliver
                    Object.assign(
                        ctx,
                        await AC.agentPage(
                            h,
                            `const rail = await mod("app/view/agents/agentrailstore.ts");
                            const { railVisibleAtom } = await mod("app/view/agents/railstore.ts");
                            const code = await mod("app/view/code/codestore.ts");
                            const prevTree = globalStore.get(rail.railFilesTreeAtom);
                            globalStore.set(rail.railFilesTreeAtom, false);
                            globalStore.set(railVisibleAtom, true);
                            return { prevTree, prevProject: globalStore.get(code.codeProjectAtom) ?? null };`
                        )
                    );
                    await h.ev(SPY);
                } catch (e) {
                    ctx.arrangeError = String(e?.message ?? e);
                }
                return ctx;
            },
            async assert(h, ctx) {
                const steps = [];
                if (ctx.arrangeError != null) {
                    return [{ step: "0. the temp repo, its documents and the fixture agent", ok: false, detail: ctx.arrangeError }];
                }
                // one step: its checks, its shot (of `page`), and a throw as a failed check
                const step = async (name, fn, page = () => h) => {
                    const c = checks();
                    let detail = null;
                    try {
                        detail = await fn(c);
                    } catch (e) {
                        c.is("the step ran to the end", false, String(e?.message ?? e));
                    }
                    try {
                        await page()?.shot(`cdp-shots/${NAME}-${name}.png`);
                    } catch (e) {
                        c.is("the step's shot was taken", false, String(e?.message ?? e));
                    }
                    steps.push({ step: name, ok: c.ok, detail: JSON.stringify(detail), checks: c.list });
                };
                const put = (name, data) => writeFileSync(join(ctx.repo, name), data);
                const fixture = readFileSync(FIXTURE);
                const half = fixture.subarray(0, fixture.length >> 1);
                const DOC = tabDoc("doc.docx");
                const LIVE = tabDoc("live.docx");

                await step("file-tab", async (c) => {
                    await openInTab(h, ctx, "doc.docx");
                    const { ok, s } = await shown(h, DOC);
                    c.is("the document shows its pages", ok, s?.state);
                    c.eq("three pages, none of them empty", s?.pages.map((p) => p.length > 40), [true, true, true]);
                    c.is("the pages fit the pane", s.pageWidth > 100 && s.scrollWidth <= s.paneWidth + 1, [s.pageWidth, s.paneWidth, s.scrollWidth]);
                    c.eq("the zoom", s.zoom, "100%");
                    c.is("the bar says something is missing (the chart)", s.note?.startsWith(NOTE), s.note);
                    c.eq("no Preview / Source / Diff switch", await h.ev(`${ASIDE}.querySelectorAll("[data-file-view]").length`), 0);
                    await clickIn(h, DOC, "[data-doc-bar] [data-file-os-open]");
                    const opened = await calls(h, "openPath");
                    c.is("Open hands the document to openPath", opened.length === 1 && opened[0].endsWith("doc.docx"), opened);
                    return s;
                });

                await step("words", async (c) => {
                    const { s } = await until(h, DOC, `s.pages.length === 3`);
                    c.has("the caption keeps its number", s.pages[0], "Hình 1: Khu vườn sau nhà máy");
                    c.has("the header's page number is left out", s.pages[1], "Báo cáo quý I, trang .");
                    const third = await h.ev(`(() => {
                        const p = [...${shadowOf(DOC)}.querySelectorAll("p")].find((el) => el.textContent.includes("Báo cáo cho tổ trưởng"));
                        return { increment: getComputedStyle(p, "::before").counterIncrement, content: getComputedStyle(p, "::before").content };
                    })()`);
                    c.is("the third item counts on the first list", third.increment.startsWith("docx-num-90-0"), third);
                    const outside = await h.ev(`[...document.querySelectorAll("style")].filter((el) => el.textContent.includes(".docx-wrapper")).length`);
                    c.eq("none of the document's CSS is in the app's page", outside, 0);
                    return third;
                });

                await step("zoom", async (c) => {
                    await toText(h, DOC, OLD_TEXT);
                    await sleep(300);
                    const before = await probe(h, DOC);
                    const at = await h.ev(textRect(DOC, OLD_TEXT));
                    await clickIn(h, DOC, "[data-doc-zoom-in]");
                    await clickIn(h, DOC, "[data-doc-zoom-in]");
                    const wider = await until(h, DOC, `s.zoom === "150%" && Math.abs(s.pageWidth - ${before.pageWidth * 1.5}) <= 3`);
                    c.is("two zoom-ins reach 150% and the page grows with it", wider.ok, [before.pageWidth, wider.s?.zoom, wider.s?.pageWidth]);
                    const kept = await h.ev(textRect(DOC, OLD_TEXT));
                    c.is("the line in the middle of the pane stays there", Math.abs(kept.below - at.below) < 30, [at.below, kept.below]);
                    await clickIn(h, DOC, "[data-doc-zoom]");
                    const reset = await until(h, DOC, `s.zoom === "100%"`);
                    c.is("the percent goes back to 100%", reset.ok && Math.abs(reset.s.pageWidth - before.pageWidth) <= 2, [reset.s?.zoom, reset.s?.pageWidth]);
                    const pane = await h.ev(`(() => { const r = ${DOC}.querySelector("[data-doc-scroll]").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
                    await mouse(h, "mouseWheel", pane.x, pane.y, { deltaX: 0, deltaY: -100, modifiers: ON_MAC ? 4 : 2 });
                    const wheel = await until(h, DOC, `parseInt(s.zoom) > 100`, 5000);
                    c.is("Ctrl + wheel zooms", wheel.ok, wheel.s?.zoom);
                    await clickIn(h, DOC, "[data-doc-zoom]");
                    await until(h, DOC, `s.zoom === "100%"`);
                    return { fit: before.pageWidth, wheel: wheel.s?.zoom };
                });

                await step("links", async (c) => {
                    const url = await h.ev(`location.href`);
                    await toText(h, DOC, "trang hướng dẫn");
                    await sleep(300);
                    await realClick(h, await h.ev(textRect(DOC, "trang hướng dẫn")));
                    await sleep(400);
                    const opened = await calls(h, "openExternal");
                    c.is("the web link goes to openExternal", opened.length === 1 && opened[0].includes("example.com/huong-dan"), opened);
                    await realClick(h, await h.ev(textRect(DOC, "đi tới phần cuối")));
                    const jumped = await waitFor(h.ev, `(() => { const at = ${textRect(DOC, "Phần cuối")}; return !!at && at.below >= 0 && at.below < at.paneHeight; })()`, 5000, 200);
                    c.is("the link inside the document scrolls to its place", jumped, await h.ev(textRect(DOC, "Phần cuối")));
                    c.eq("the page's URL holds", await h.ev(`location.href`), url);
                    return opened;
                });

                await step("select", async (c) => {
                    await toText(h, DOC, OLD_TEXT);
                    await sleep(300);
                    const at = await h.ev(textRect(DOC, OLD_TEXT));
                    await h.ev(`getSelection().removeAllRanges()`);
                    await mouse(h, "mousePressed", at.left + 1, at.y, { button: "left", buttons: 1, clickCount: 1 });
                    await mouse(h, "mouseMoved", at.x, at.y, { button: "left", buttons: 1 });
                    await mouse(h, "mouseMoved", at.right - 1, at.y, { button: "left", buttons: 1 });
                    await mouse(h, "mouseReleased", at.right - 1, at.y, { button: "left", buttons: 0, clickCount: 1 });
                    const text = await h.ev(`(${shadowOf(DOC)}.getSelection?.() ?? getSelection()).toString()`);
                    c.has("a drag selects the page's text", text, "họp đầu tuần");
                    return text;
                });
                await h.ev(`getSelection().removeAllRanges()`);

                await step("kept", async (c) => {
                    await toText(h, DOC, "Phần cuối");
                    await clickIn(h, DOC, "[data-doc-zoom-in]");
                    const left = await until(h, DOC, `s.zoom === "125%" && s.scrollTop > 0`);
                    await sleep(300);
                    const at = (await probe(h, DOC)).scrollTop;
                    await openInTab(h, ctx, "other.docx");
                    const other = await shown(h, tabDoc("other.docx"));
                    c.eq("another document starts at its own top", [other.s?.scrollTop, other.s?.zoom], [0, "100%"]);
                    await openInTab(h, ctx, "doc.docx");
                    const back = await until(h, DOC, `s.state === "shown" && s.zoom === "125%" && Math.abs(s.scrollTop - ${at}) < 5`, 30_000);
                    c.is("opened again, it is where it was left", left.ok && back.ok, [at, back.s?.scrollTop, back.s?.zoom]);
                    await clickIn(h, DOC, "[data-doc-zoom]");
                    return { left: at, back: back.s?.scrollTop };
                });

                await step("changed", async (c) => {
                    await openInTab(h, ctx, "live.docx");
                    await shown(h, LIVE);
                    await toText(h, LIVE, OLD_TEXT);
                    await sleep(300);
                    const before = await probe(h, LIVE);
                    put("live.docx", await changedDoc());
                    const after = await until(h, LIVE, `s.pages[1]?.includes(${JSON.stringify(NEW_TEXT)})`);
                    c.is("the new text shows", after.ok, after.s?.pages[1]);
                    c.is("at the same place", Math.abs(after.s.scrollTop - before.scrollTop) < 5, [before.scrollTop, after.s.scrollTop]);
                    return after.s?.scrollTop;
                });

                await step("broken-on-screen", async (c) => {
                    put("live.docx", half);
                    const late = await until(h, LIVE, `s.stale != null`, STALE_MS);
                    c.is("the note comes after the retries", late.ok && late.s.stale === STALE, late.s?.stale);
                    c.is("and the pages are still there", late.s?.state === "shown" && late.s.pages.length === 3, late.s?.state);
                    put("live.docx", fixture);
                    const good = await until(h, LIVE, `s.stale == null && s.pages[1]?.includes(${JSON.stringify(OLD_TEXT)})`);
                    c.is("a good file clears the note", good.ok, good.s?.stale);
                    return late.s?.stale;
                });

                await step("broken-at-open", async (c) => {
                    const PASSWORD = tabDoc("password.docx");
                    await openInTab(h, ctx, "password.docx");
                    const locked = await until(h, PASSWORD, `s.state === "failed"`, WAIT_MS);
                    c.eq("a password-protected document says so", locked.s?.reason, "password");
                    const LATE = tabDoc("late.docx");
                    await openInTab(h, ctx, "late.docx");
                    const failed = await until(h, LATE, `s.state === "failed"`, WAIT_MS);
                    c.eq("half a file is damaged", failed.s?.reason, "damaged");
                    c.is("with Open and Show in Explorer", failed.s?.buttons.includes("Open") && failed.s.buttons.some((b) => /^Show in /.test(b)), failed.s?.buttons);
                    await h.shot(`cdp-shots/${NAME}-broken-at-open-block.png`);
                    put("late.docx", fixture);
                    const good = await shown(h, LATE);
                    c.is("a good file brings the pages", good.ok && good.s.pages.length === 3, good.s?.state);
                    return [locked.s?.reason, failed.s?.reason];
                });

                await step("code", async (c) => {
                    await h.goto("code");
                    await openInCode(h, ctx, "other.docx");
                    const { ok, s } = await shown(h, codeDoc("other.docx"));
                    c.is("Code draws the document", ok && s.pages.length === 3, s?.state);
                    c.is("a wide pane leaves the page at its own size", Math.abs(s.pageWidth - 794) <= 2, s.pageWidth);
                    return s?.pageWidth;
                });

                await step("code-side", async (c) => {
                    await openInCode(h, ctx, "README.md");
                    await waitFor(h.ev, `document.querySelector("[data-code-path]")?.getAttribute("data-code-path") === "README.md"`, WAIT_MS, 200);
                    await AC.agentPage(h, `const side = await mod("app/view/code/codeside.ts"); side.openSide("side.docx"); return true;`);
                    const root = sideDoc("side.docx");
                    const first = await shown(h, root);
                    c.is("the side column draws the document", first.ok, first.s?.state);
                    put("side.docx", await changedDoc());
                    const after = await until(h, root, `s.pages[1]?.includes(${JSON.stringify(NEW_TEXT)})`);
                    c.is("a file changed on disk redraws by itself", after.ok, after.s?.pages[1]);
                    return first.s?.pageWidth;
                });
                await AC.agentPage(h, `const side = await mod("app/view/code/codeside.ts"); side.closeSide(); return true;`);

                await step(
                    "file-window",
                    async (c) => {
                        const q = new URLSearchParams({ abs: join(ctx.repo, "doc.docx"), root: ctx.repo, view: "source" });
                        await h.ev(`window.__TAURI_INTERNALS__.invoke("open_file_window", { query: ${JSON.stringify(q.toString())} })`);
                        ctx.win = await attachByUrl(new RegExp(`/filewindow\\.html\\?[^#]*${ctx.tag}[^#]*doc\\.docx`, "i"), {
                            pageReady: `!!document.querySelector("[data-file-window-titlebar]")`,
                            shots: h.shots,
                            waitMs: 20_000,
                        });
                        const { ok, s } = await shown(ctx.win, rootOf("document", "data-file-docx", "doc.docx"));
                        c.is("a file window draws the document", ok && s.pages.length === 3, s?.state);
                        return s?.pageWidth;
                    },
                    () => ctx.win
                );

                // the What's new picture: the first page in the File tab
                try {
                    await h.goto("agent");
                    await openInTab(h, ctx, "doc.docx");
                    await shown(h, DOC);
                    await h.ev(`${DOC}.querySelector("[data-doc-scroll]").scrollTop = 0`);
                    await sleep(1000);
                    await h.whatsnewShot(NAME, { selector: "[data-doc]" });
                } catch (e) {
                    console.log(`whatsnew shot ${NAME}: ${e.message}`);
                }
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
                if (ctx.win != null) {
                    await step("close the file window", async () => {
                        await ctx.win.ev(`document.querySelector("[data-file-window-close]")?.click()`).catch(() => {});
                        ctx.win.close();
                    });
                }
                await step("put the page back", () => h.ev(UNSPY));
                if (ctx.prevTree != null) {
                    await step("restore the file tree and Code", () =>
                        AC.agentPage(
                            h,
                            `const rail = await mod("app/view/agents/agentrailstore.ts");
                            const code = await mod("app/view/code/codestore.ts");
                            const side = await mod("app/view/code/codeside.ts");
                            side.closeSide();
                            globalStore.set(rail.railFilesTreeAtom, ${JSON.stringify(ctx.prevTree)});
                            const prev = ${JSON.stringify(ctx.prevProject)};
                            if (prev != null) await code.selectProject(prev);
                            return true;`
                        )
                    );
                }
                if (ctx.rosterSet) await step("put the roster back", () => AC.restoreRoster(h));
                if (ctx.emulated) await step("clear the viewport", () => h.cdp("Emulation.clearDeviceMetricsOverride"));
                await step("leave the agent and Code", () => h.goto("cockpit"));
                await step("remove the temp dir", () => rmSync(ctx.base, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 }));
            },
        },
    ];
}
