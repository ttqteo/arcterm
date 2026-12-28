// code-deck: a markdown file with `marp: true` previews as its slides on the Code surface (deckframe.tsx, pkg/htmlserve
// deck.go), and a markdown file whose frontmatter holds comment lines keeps its card. kit is scenarios.mjs's CODE_KIT.
//
// The slides are in a frame at wavesrv's origin, which the page's own DOM cannot reach into. The frame reports its page's
// height (arc-html-height) once the slides are in it, and a slide's height follows from the frame's width, so the height
// says how many slides stand there. What they look like is in the screenshots.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// deck.go's deckHead: the page's padding, the gap under a slide and the widest a slide gets
const PAGE_PAD = 16;
const SLIDE_GAP = 16;
const SLIDE_MAX = 1100;
// the frame's own rounding, and a scrollbar taking width from the slides
const TOLERANCE = 0.03;

const FONTS_MS = 3000;

const FIG_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 300" font-family="Segoe UI, sans-serif" font-size="18">
<rect x="40" y="170" width="80" height="90" rx="6" fill="#9db7dc"/><rect x="200" y="110" width="80" height="150" rx="6" fill="#4d7ab8"/><rect x="360" y="40" width="80" height="220" rx="6" fill="#1f3a68"/>
<path d="M20 260H460" stroke="#8896a8" stroke-width="2"/><g fill="#33425a" text-anchor="middle"><text x="80" y="285">base</text><text x="240" y="285">tuned</text><text x="400" y="285">full</text><text x="80" y="160">41</text><text x="240" y="100">68</text><text x="400" y="30">97</text></g>
</svg>`;

const SLIDE_MD = [
    "---",
    "marp: true",
    "# Render: npx @marp-team/marp-cli slide.md --html --pdf",
    "paginate: true",
    "math: katex",
    "style: |",
    "  h2 { position: absolute; top: 0; left: 0; right: 0; margin: 0; background: #1F3A68; color: #fff; padding: 18px 60px; }",
    "  .cols { display: flex; gap: 60px; align-items: center; }",
    "  .cols > * { flex: 1; min-width: 0; }",
    "---",
    "",
    "## Solved cases by setup",
    "",
    '<div class="cols"><div>',
    "",
    "- The **full** setup solves 97 of 120 cases",
    "- Each stratum $h$ is weighted by its share",
    "",
    "$$\\hat p = \\sum_h w_h \\hat p_h$$",
    "",
    '</div><img src="fig.svg"></div>',
    "",
    "---",
    "",
    "# <!-- fit --> A heading fitted to its slide",
    "",
    "---",
    "",
    "![bg right:40%](fig.svg)",
    "",
    "# A background beside the text",
    "",
    "[A link](https://marp.app) and `code`.",
    "",
].join("\n");

const NOTE_MD = ["---", "title: A note", "# not a heading: a comment", "owner: docs", "---", "", "# The note", "", "Body.", ""].join("\n");

const FRAME = `document.querySelector('iframe[data-code-html][data-deck]')`;

// the height the page of n slides has in a frame this wide
function deckHeight(n, width) {
    const slide = Math.min(width - 2 * PAGE_PAD, SLIDE_MAX);
    return 2 * PAGE_PAD + n * ((slide * 9) / 16 + SLIDE_GAP);
}

// brings slide `n` (0 for the first) to the top of the frame
async function scrollDeck(h, n) {
    const width = await h.ev(`${FRAME}?.getBoundingClientRect().width ?? 0`);
    const y = Math.round(deckHeight(n, width) - 2 * PAGE_PAD);
    await h.ev(`${FRAME}?.contentWindow.postMessage({ type: 'arc-html-restore', y: ${y} }, '*')`);
    await new Promise((r) => setTimeout(r, 1200));
}

export default function codeDeckScenarios(kit) {
    const { polishWaitFor } = kit;

    const deck = {
        name: "code-deck",
        surface: "code",
        async arrange() {
            const cwd = mkdtempSync(join(tmpdir(), "verify-code-deck-"));
            kit.git(cwd, "init", "-q");
            writeFileSync(join(cwd, "slide.md"), SLIDE_MD);
            writeFileSync(join(cwd, "fig.svg"), FIG_SVG);
            writeFileSync(join(cwd, "note.md"), NOTE_MD);
            return { cwd };
        },
        async assert(h, ctx) {
            const steps = [];
            const rec = (step, ok, detail) => steps.push({ step, ok, detail });
            await h.goto("code");
            await h.ev(`(() => {
                window.__deckHeight = 0;
                window.__deckListener = (e) => {
                    if (e.source === ${FRAME}?.contentWindow && e.data?.type === 'arc-html-height') window.__deckHeight = e.data.h;
                };
                window.addEventListener('message', window.__deckListener);
            })()`);
            const holds = async (n, ms) => {
                const width = await h.ev(`${FRAME}?.getBoundingClientRect().width ?? 0`);
                const want = deckHeight(n, width);
                const ok = await polishWaitFor(h, `Math.abs(window.__deckHeight - ${want}) <= ${want * TOLERANCE}`, ms);
                return { ok, width, want: Math.round(want), got: await h.ev(`window.__deckHeight`) };
            };

            await h.rpc("eventpublish", { event: "openfile", data: { path: join(ctx.cwd, "slide.md") } });
            const framed = await polishWaitFor(h, `${FRAME} != null`, 15000);
            const three = await holds(3, 10000);
            const asDoc = await h.ev(`document.querySelectorAll('.markdown .heading').length`);
            rec("1. slide.md previews as its 3 slides, not as a document", framed && three.ok && asDoc === 0, JSON.stringify({ framed, asDoc, ...three }));
            // KaTeX's fonts come from a CDN and its formulas stay blank until they are in
            await new Promise((r) => setTimeout(r, FONTS_MS));
            await h.shot("cdp-shots/code-deck.png");
            // the picture of What's new's card (a big CHANGELOG line), of the slides as they stand now
            await (h.whatsnewShot?.("marp-slides", { selector: "[data-code-editor-area]", align: "top" }) ?? Promise.resolve(null)).catch((e) =>
                console.log(`code-deck: no What's new picture: ${e?.message ?? e}`)
            );

            // the page scrolls itself when told to (htmlserve.go scrollScript), as when a kept place comes back
            await scrollDeck(h, 1);
            await h.shot("cdp-shots/code-deck-more.png");

            await h.ev(`document.querySelector('[data-code-view-mode="source"]')?.click()`);
            await polishWaitFor(h, `document.querySelector('[data-code-editor-area] .monaco-editor .view-line') != null`, 8000);
            const at = await h.ev(`(() => {
                const r = document.querySelector('[data-code-editor-area] .monaco-editor .view-lines')?.getBoundingClientRect();
                return r ? { x: Math.round(r.left + 40), y: Math.round(r.top + 30) } : null;
            })()`);
            if (at != null) {
                for (const type of ["mousePressed", "mouseReleased"]) {
                    await h.cdp("Input.dispatchMouseEvent", { type, x: at.x, y: at.y, button: "left", clickCount: 1 });
                }
                // Ctrl+End, the end of the file
                const end = { key: "End", code: "End", windowsVirtualKeyCode: 35, modifiers: process.platform === "darwin" ? 4 : 2 };
                await h.cdp("Input.dispatchKeyEvent", { type: "keyDown", ...end });
                await h.cdp("Input.dispatchKeyEvent", { type: "keyUp", ...end });
                await h.cdp("Input.insertText", { text: "\n---\n\n## Typed, not saved\n" });
            }
            await h.ev(`window.__deckHeight = 0; document.querySelector('[data-code-view-mode="preview"]')?.click()`);
            await polishWaitFor(h, `${FRAME} != null`, 8000);
            const four = await holds(4, 10000);
            await scrollDeck(h, 3);
            rec("2. a slide typed in Source and not saved is in the Preview", at != null && four.ok, JSON.stringify(four));
            await h.shot("cdp-shots/code-deck-draft.png");

            await h.rpc("eventpublish", { event: "openfile", data: { path: join(ctx.cwd, "note.md") } });
            await polishWaitFor(h, `[...document.querySelectorAll('.markdown .heading')].some((e) => e.textContent.includes('The note'))`, 10000);
            const note = await h.ev(`({
                headings: [...document.querySelectorAll('.markdown .heading')].map((e) => e.textContent.trim()),
                framed: ${FRAME} != null,
                text: document.querySelector('.markdown')?.textContent.slice(0, 120) ?? '',
            })`);
            rec(
                "3. a note with a comment in its frontmatter shows the card, and its one heading is the document's",
                note.headings.length === 1 && !note.framed && note.text.includes("owner") && !note.text.includes("not a heading"),
                JSON.stringify(note)
            );
            await h.shot("cdp-shots/code-deck-note.png");
            return steps;
        },
        async teardown(h, ctx) {
            try {
                await h.ev(`window.removeEventListener('message', window.__deckListener); delete window.__deckListener; delete window.__deckHeight`);
                // the typed slide is a draft of slide.md, kept until it is discarded
                await h.rpc("eventpublish", { event: "openfile", data: { path: join(ctx.cwd, "slide.md") } });
                await polishWaitFor(h, `document.querySelector('button[aria-label="Discard unsaved edits"]:not(:disabled)') != null`, 4000);
                await h.ev(`document.querySelector('button[aria-label="Discard unsaved edits"]:not(:disabled)')?.click()`);
                await h.ev(`[...document.querySelectorAll('button')].find((b) => /^(Discard|OK|Yes)$/i.test((b.textContent || '').trim()))?.click()`);
            } catch {
                // best-effort cleanup
            }
            try {
                rmSync(ctx.cwd, { recursive: true, force: true });
            } catch {
                // best-effort cleanup
            }
            await h.goto("cockpit");
        },
    };

    return [deck];
}
