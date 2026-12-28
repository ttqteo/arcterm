// kept-places: a file read in Code comes back where it was left. Markdown and TeX in the main and the side column, the
// side column's Source, the main column's Diff (a changed file and a new one) and a PowerPoint deck are each scrolled, left for another file or
// surface, and opened again. The File tab's deck is pptx-view's "kept" step, the file window's Source and Diff are
// file-window's "place" step.
//
// The fixture is a temp git repo with a long file of each kind and a short one to leave for. Each step marks the view's
// element before it leaves and checks the mark is gone after, so a view that merely stayed mounted does not pass.
//
// Steps: main-markdown, main-tex, side-markdown, side-tex, side-source, code-diff, code-diff-new, code-deck.
//
// The scenario changes only its temp repo. Teardown closes the side column, puts back Code's project and the viewport, and
// removes the temp directory.

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";
import { waitFor } from "./attach.mjs";
import { checks } from "./checks.mjs";

const NAME = "kept-places";
const WAIT_MS = 15_000;
// wide enough for the side column
const VIEWPORT = { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false };
const FIXTURE = new URL("./fixtures/pptx/deck.pptx", import.meta.url);
const LINES = 400;
const PLACE = 1800; // px down a rendered document
const SLACK = 2; // px
const NOTCH = 120; // one wheel notch

const numbered = (n, line) => Array.from({ length: n }, (_, i) => line(i + 1)).join("\n") + "\n";

function seed(repo) {
    const git = (...args) =>
        execFileSync("git", ["-C", repo, "-c", "user.email=v@v", "-c", "user.name=v", "-c", "core.autocrlf=false", ...args], { stdio: "pipe" });
    const put = (name, data) => writeFileSync(join(repo, name), data);
    git("init", "-q", "--initial-branch=main");
    put("short.ts", "export const short = true;\n");
    put("long.md", "# Long\n\n" + numbered(200, (i) => `Paragraph ${i} of the long document.\n`));
    put(
        "paper.tex",
        "\\documentclass{article}\n\\begin{document}\n\\section{Long}\n" +
            numbered(200, (i) => `Paragraph ${i} of the paper.\n`) +
            "\\end{document}\n"
    );
    put("long.ts", numbered(LINES, (i) => `export const value${i} = ${i};`));
    put("deck.pptx", readFileSync(FIXTURE));
    git("add", ".");
    git("commit", "-qm", "seed");
    // every fourth line changed, so the removed lines push the text down once the diff is computed
    put("long.ts", numbered(LINES, (i) => (i % 4 === 0 ? `export const value${i} = "changed";` : `export const value${i} = ${i};`)));
    put("new.ts", numbered(LINES, (i) => `export const fresh${i} = ${i};`));
}

const SIDE = `document.querySelector("[data-code-side]")`;
const MAIN = `document.querySelector("[data-code-editor-area]")`;
// what a rendered document scrolls
const docIn = (root) => `${root}?.querySelector("[data-markdown-scroll], [data-tex-preview]")`;
const DECK = `document.querySelector("[data-code-pptx][data-deck]")`;
const DECK_COUNT = `(${DECK}?.querySelector("[data-deck-count]")?.textContent ?? "").replace(/\\s+/g, " ").trim()`;
const DECK_ZOOM = `(${DECK}?.querySelector("[data-deck-zoom]")?.textContent ?? "").trim()`;

// the smallest line number a Monaco editor draws, null with none: Monaco draws only the lines in view
const firstLine = (editor) => `(() => {
    const e = ${editor};
    const top = e?.getBoundingClientRect().top ?? 0;
    const shown = [...(e?.querySelectorAll(".margin .line-numbers") ?? [])]
        .filter((l) => l.getBoundingClientRect().bottom > top + 2)
        .map((l) => Number(l.textContent))
        .filter((n) => n > 0);
    return shown.length > 0 ? Math.min(...shown) : null;
})()`;

export default function () {
    const openMain = async (h, ctx, file) => {
        await h.rpc("eventpublish", { event: "openfile", data: { path: join(ctx.repo, file) } });
        return waitFor(h.ev, `document.querySelector("[data-code-path]")?.getAttribute("data-code-path") === ${JSON.stringify(file)}`, WAIT_MS, 200);
    };
    const openSide = async (h, file, mode) => {
        await AC.agentPage(h, `const side = await mod("app/view/code/codeside.ts"); side.openSide(${JSON.stringify(file)}, ${JSON.stringify(mode)}); return true;`);
        return waitFor(h.ev, `${SIDE}?.getAttribute("data-code-side") === ${JSON.stringify(file)}`, WAIT_MS, 200);
    };
    const mark = (h, el) => h.ev(`(() => { const e = ${el}; if (e) e.setAttribute("data-kept-mark", ""); return !!e; })()`);
    const marked = (h) => h.ev(`!!document.querySelector("[data-kept-mark]")`);
    const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
    // turns the wheel over `el`, as a reader does, until its first line is past 100, and answers that line at rest
    const wheelDown = async (h, el) => {
        const at = await h.ev(`(() => { const r = ${el}?.getBoundingClientRect(); return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; })()`);
        if (at == null) return null;
        for (let i = 0; i < 60 && !((await h.ev(firstLine(el))) > 100); i++) {
            await h.cdp("Input.dispatchMouseEvent", { type: "mouseWheel", x: at.x, y: at.y, deltaX: 0, deltaY: 3 * NOTCH });
            await sleep(50);
        }
        await sleep(400);
        return h.ev(firstLine(el));
    };

    return [
        {
            name: NAME,
            surface: "code",
            async arrange(h) {
                const ctx = { repo: mkdtempSync(join(tmpdir(), "vkp-")) };
                try {
                    seed(ctx.repo);
                    await h.cdp("Emulation.setDeviceMetricsOverride", VIEWPORT);
                    ctx.emulated = true;
                    ctx.prevProject = await AC.agentPage(
                        h,
                        `const code = await mod("app/view/code/codestore.ts"); return globalStore.get(code.codeProjectAtom) ?? null;`
                    );
                } catch (e) {
                    ctx.arrangeError = String(e?.message ?? e);
                }
                return ctx;
            },
            async assert(h, ctx) {
                if (ctx.arrangeError != null) {
                    return [{ step: "0. the temp repo", ok: false, detail: ctx.arrangeError }];
                }
                const steps = [];
                const step = async (name, fn) => {
                    const c = checks();
                    let detail = null;
                    try {
                        detail = await fn(c);
                    } catch (e) {
                        c.is("the step ran to the end", false, String(e?.message ?? e));
                    }
                    await h.shot(`cdp-shots/${NAME}-${name}.png`);
                    steps.push({ step: name, ok: c.ok, detail: JSON.stringify(detail), checks: c.list });
                };
                // to the cockpit and back: Code unmounts whole
                const leaveCode = async () => {
                    await h.goto("cockpit");
                    await h.goto("code");
                };

                await h.goto("code");
                await openMain(h, ctx, "short.ts");

                // a rendered document, in the main or the side column: another file and back, then another surface and back
                const docStep = (root, open, file, last) => async (c) => {
                    const DOC = docIn(root);
                    // by its last line: the column draws the file before it for a moment
                    const drawn = () => waitFor(h.ev, `(${DOC}?.textContent ?? "").includes(${JSON.stringify(last)}) && ${DOC}.scrollHeight - ${DOC}.clientHeight > ${PLACE}`, WAIT_MS, 200);
                    const back = async () => (await drawn()) && waitFor(h.ev, `Math.abs((${DOC}?.scrollTop ?? 0) - ${PLACE}) <= ${SLACK}`, 5000, 200);
                    await open(file);
                    c.is("the document is drawn, longer than the place", await drawn());
                    c.eq("a first open starts at the top", await h.ev(`${DOC}.scrollTop`), 0);
                    await h.ev(`(() => { const d = ${DOC}; d.scrollTop = ${PLACE}; })()`);
                    await sleep(300);
                    await mark(h, DOC);
                    await open("short.ts");
                    await waitFor(h.ev, `!${DOC} && !!${root}?.querySelector(".monaco-editor .view-line")`, WAIT_MS, 200);
                    await open(file);
                    c.is("another file and back: the same place", await back(), await h.ev(`${DOC}?.scrollTop ?? null`));
                    c.is("it is a new view", !(await marked(h)));
                    await mark(h, DOC);
                    await leaveCode();
                    c.is("another surface and back: the same place", await back(), await h.ev(`${DOC}?.scrollTop ?? null`));
                    c.is("it is a new view again", !(await marked(h)));
                    // the pane changing size must not send the document back to its top
                    await h.cdp("Emulation.setDeviceMetricsOverride", { ...VIEWPORT, width: 1500, height: 800 });
                    await sleep(700);
                    c.is("a resize keeps the place", Math.abs((await h.ev(`${DOC}?.scrollTop ?? 0`)) - PLACE) <= SLACK, await h.ev(`${DOC}?.scrollTop ?? null`));
                    await h.cdp("Emulation.setDeviceMetricsOverride", VIEWPORT);
                    await sleep(300);
                    return { top: await h.ev(`${DOC}?.scrollTop ?? null`) };
                };
                const inMain = (file) => openMain(h, ctx, file);
                const inSide = (file) => openSide(h, file, file.endsWith(".ts") ? "source" : "preview");
                const LAST_MD = "Paragraph 200 of the long document.";
                const LAST_TEX = "Paragraph 200 of the paper.";
                await step("main-markdown", docStep(MAIN, inMain, "long.md", LAST_MD));
                await step("main-tex", docStep(MAIN, inMain, "paper.tex", LAST_TEX));
                await openMain(h, ctx, "short.ts");
                await step("side-markdown", docStep(SIDE, inSide, "long.md", LAST_MD));
                await step("side-tex", docStep(SIDE, inSide, "paper.tex", LAST_TEX));

                await step("side-source", async (c) => {
                    const ED = `${SIDE}?.querySelector(".monaco-editor")`;
                    await openSide(h, "long.ts", "source");
                    c.is("the source is drawn", await waitFor(h.ev, `${firstLine(ED)} === 1`, WAIT_MS, 200));
                    const left = await wheelDown(h, ED);
                    c.is("scrolled past line 100", left > 100, left);
                    await mark(h, ED);
                    // a file shorter than the place: its editor must not take the place with it
                    await openSide(h, "short.ts", "source");
                    c.is("the short file is drawn at its top", await waitFor(h.ev, `${firstLine(ED)} === 1`, WAIT_MS, 200));
                    await openSide(h, "long.ts", "source");
                    c.is("another side file and back: the same line", await waitFor(h.ev, `${firstLine(ED)} === ${left}`, WAIT_MS, 200), [left, await h.ev(firstLine(ED))]);
                    c.is("it is a new editor", !(await marked(h)));
                    await mark(h, ED);
                    await leaveCode();
                    c.is("another surface and back: the same line", await waitFor(h.ev, `${firstLine(ED)} === ${left}`, WAIT_MS, 200), [left, await h.ev(firstLine(ED))]);
                    c.is("it is a new editor again", !(await marked(h)));
                    return { left };
                });
                await AC.agentPage(h, `const side = await mod("app/view/code/codeside.ts"); side.closeSide(); return true;`);

                const diffStep = (file, ED) => async (c) => {
                    await openMain(h, ctx, file);
                    const button = `document.querySelector('[data-code-view-mode="diff"]')`;
                    c.is("the file offers Diff", await waitFor(h.ev, `!!${button} && !${button}.disabled`, WAIT_MS, 200));
                    await h.ev(`${button}.click()`);
                    c.is("the diff is drawn", await waitFor(h.ev, `${firstLine(ED)} === 1`, WAIT_MS, 200));
                    const left = await wheelDown(h, ED);
                    c.is("scrolled past line 100", left > 100, left);
                    await mark(h, ED);
                    await leaveCode();
                    // Code may come back at the file's Source: the reader picks Diff again
                    await waitFor(h.ev, `!!${button}`, WAIT_MS, 200);
                    await h.ev(`${button}.getAttribute("aria-pressed") === "true" || ${button}.click()`);
                    const same = await waitFor(h.ev, `${firstLine(ED)} === ${left}`, WAIT_MS, 200);
                    // the diff is computed a moment after it is drawn: the line holds through it
                    await sleep(1000);
                    const now = await h.ev(firstLine(ED));
                    c.is("another surface and back: the same line", same && now === left, [left, now]);
                    c.is("it is a new editor", !(await marked(h)));
                    return { left, now };
                };
                await step("code-diff", diffStep("long.ts", `document.querySelector(".monaco-diff-editor .editor.modified")`));
                await step("code-diff-new", diffStep("new.ts", `document.querySelector("[data-code-diff-target] ~ div .monaco-editor")`));

                await step("code-deck", async (c) => {
                    await openMain(h, ctx, "deck.pptx");
                    c.is("the deck opens at its first slide", await waitFor(h.ev, `${DECK_COUNT} === "1 / 10"`, 30_000, 250), await h.ev(DECK_COUNT));
                    await h.ev(`(() => { const s = ${DECK}.querySelector("[data-deck-scroll]"); const b = ${DECK}.querySelector('[data-deck-slide="6"]'); s.scrollTop += b.getBoundingClientRect().top + b.getBoundingClientRect().height / 2 - s.getBoundingClientRect().top - s.clientHeight / 2; })()`);
                    c.is("slide 6 on screen", await waitFor(h.ev, `${DECK_COUNT} === "6 / 10"`, 5000, 200), await h.ev(DECK_COUNT));
                    // the zoom after the scroll: it adds a scrollbar, and a scroll in the frame that resizes the pane is dropped
                    await h.ev(`${DECK}.querySelector("[data-deck-zoom-in]").click()`);
                    await waitFor(h.ev, `${DECK_ZOOM} === "125%"`, 5000, 200);
                    const kept = `${DECK_COUNT} === "6 / 10" && ${DECK_ZOOM} === "125%" && ${DECK}.querySelector('[data-deck-slide="6"]').hasAttribute("data-deck-drawn")`;
                    await mark(h, DECK);
                    await openMain(h, ctx, "short.ts");
                    await openMain(h, ctx, "deck.pptx");
                    c.is("another file and back: the same slide and zoom", await waitFor(h.ev, kept, 30_000, 250), await h.ev(`[${DECK_COUNT}, ${DECK_ZOOM}]`));
                    c.is("it is a new view", !(await marked(h)));
                    await mark(h, DECK);
                    await leaveCode();
                    c.is("another surface and back: the same slide and zoom", await waitFor(h.ev, kept, 30_000, 250), await h.ev(`[${DECK_COUNT}, ${DECK_ZOOM}]`));
                    c.is("it is a new view again", !(await marked(h)));
                    return h.ev(`[${DECK_COUNT}, ${DECK_ZOOM}]`);
                });
                return steps;
            },
            async teardown(h, ctx) {
                try {
                    await AC.agentPage(
                        h,
                        `const code = await mod("app/view/code/codestore.ts");
                        const side = await mod("app/view/code/codeside.ts");
                        side.closeSide();
                        const prev = ${JSON.stringify(ctx.prevProject ?? null)};
                        if (prev != null) await code.selectProject(prev);
                        return true;`
                    );
                    if (ctx.emulated) await h.cdp("Emulation.clearDeviceMetricsOverride");
                    await h.goto("cockpit");
                } finally {
                    rmSync(ctx.repo, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 });
                }
            },
        },
    ];
}
