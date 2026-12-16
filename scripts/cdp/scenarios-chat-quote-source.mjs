// chat-quote-source: a click on a quote in your bubble goes to the passage it came from (chatquotesource.ts finds the turn,
// chatquotejump.ts scrolls and paints). One fixture Claude agent over a real tab, as scenarios-chat-quote-command.mjs makes
// it: its first reply holds the passage, with markdown inside it; more turns than Chat draws at first (CHAT_RENDER_STEP)
// stand between it and the bubbles at the end, so the jump has to draw the window back; then a bubble quoting the
// passage, one quoting a file (its `path:N-M` line), and one quoting what nobody said. Last in the transcript, a finished
// turn that read a file between a reply and its answer: the reply is folded into the turn's "Worked for" line
// (docs/superpowers/specs/2026-12-16-chat-calm-work-design.md decision 15), and a bubble at the end quotes it, so the jump has
// to open the line before it can paint the passage (step 6).

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";

const TAG = "chat-quote-source";
const WAIT_MS = 15000;
const MODE_KEY = "agent.chatmode";
// more turns than CHAT_RENDER_STEP (120 items) draws at first, so the source starts out of the window
const FILLER = 70;
const SOURCE = "Not yet. Every number **rests on it**, so it is the one real gate: a wrong oracle passes a wrong fix.";
// the passage as a selection copies it: no markdown
const PASSAGE = "Every number rests on it, so it is the one real gate";
const FILE_QUOTE = "docs/oracle.md:3-4\n> Pick thirty cases at random.\n\nis that enough?";
const MISSING = "> a sentence no turn above ever said\n\nwhere was this?";
// a mid-turn reply (a reply, a tool call, then the answer): the reply folds under its turn's line; the passage as a selection copies it
const MID_REPLY = "Short answer: a retry is tested **offline** with a fake clock, so no network is needed. Let me read the test to confirm.";
const MID_PASSAGE = "a retry is tested offline with a fake clock";
const MID_QUOTE = `> ${MID_PASSAGE}\n\nhow does it advance the clock?`;
// chatquotejump.ts QUOTE_PAINT_MS + QUOTE_FADE_MS, QUOTE_MISSING_MS
const PAINT_GONE_MS = 1600 + 700;
const MISSING_GONE_MS = 2000;

export default function (kit) {
    const { waveService, polishWaitFor, polishNap, ahReload, GRID_KEY, GRID_EMPTY } = kit;
    const { makeTab, closeTabs } = AC.tabFixtures({ waveService });

    const layer = (id) => `document.querySelector('[data-agent-chat="${id}"]')`;
    // the outermost quote of your bubbles whose text starts with `start`
    const quoteOf = (id, start) =>
        `[...(${layer(id)}?.querySelectorAll("[data-chat-you] blockquote") ?? [])].find((q) => q.parentElement.closest("blockquote") == null && q.innerText.trim().startsWith(${JSON.stringify(start)}))`;
    // what the named highlight paints, and whether it is in the scroller's view
    const painted = (id, name) => `(() => {
        const hl = CSS.highlights.get(${JSON.stringify(name)});
        const range = hl ? [...hl][0] : null;
        if (!range) return null;
        const r = range.getBoundingClientRect();
        let s = ${layer(id)}?.querySelector("[data-chat-conversation]")?.parentElement;
        while (s && !/auto|scroll/.test(getComputedStyle(s).overflowY)) s = s.parentElement;
        const v = s?.getBoundingClientRect();
        return { text: range.toString(), inView: v != null && r.height > 0 && r.top >= v.top && r.bottom <= v.bottom };
    })()`;

    return [
        {
            name: TAG,
            surface: "agent",
            async arrange(h) {
                const ctx = { dir: mkdtempSync(join(tmpdir(), `verify-${TAG}-`)), prev: {} };
                let at = "reading the keys";
                try {
                    ctx.prev[GRID_KEY] = await h.ev(`localStorage.getItem(${JSON.stringify(GRID_KEY)})`);
                    ctx.prev[MODE_KEY] = await h.ev(`localStorage.getItem(${JSON.stringify(MODE_KEY)})`);
                    at = "writing the transcript";
                    const o = (sec) => ({ cwd: ctx.dir, ts: new Date(Date.now() - 3_600_000 + sec * 1000).toISOString() });
                    const lines = [AC.userText("is the oracle checked by hand?", o(0)), AC.assistantText(SOURCE, o(2))];
                    for (let i = 0; i < FILLER; i++) {
                        lines.push(AC.userText(`step ${i + 1}?`, o(10 + i * 4)));
                        lines.push(AC.assistantText(`Step ${i + 1} is done.`, o(11 + i * 4)));
                    }
                    // the finished turn with a mid-turn reply, after the filler so it is always in the window that is drawn at first
                    const fold = 10 + FILLER * 4;
                    lines.push(AC.userText("can the retry be tested offline?", o(fold)));
                    lines.push(AC.assistantText(MID_REPLY, o(fold + 1)));
                    lines.push(AC.toolUse("toolu_qs_read", "Read", { file_path: join(ctx.dir, "retry.test.ts") }, o(fold + 2)));
                    lines.push(AC.toolResult("toolu_qs_read", "const clock = fakeClock();", o(fold + 3)));
                    lines.push(AC.assistantText("Yes: the test advances the fake clock by hand and checks each delay.", o(fold + 4)));
                    const end = fold + 6;
                    lines.push(AC.userText(`> ${PASSAGE}\n\nwhy is it the only gate?`, o(end)));
                    lines.push(AC.assistantText("Because every later test is scored against it.", o(end + 1)));
                    lines.push(AC.userText(FILE_QUOTE, o(end + 2)));
                    lines.push(AC.userText(MISSING, o(end + 3)));
                    lines.push(AC.userText(MID_QUOTE, o(end + 4)));
                    ctx.transcript = AC.writeTranscript(ctx.dir, TAG, lines);
                    at = "resetting the grid";
                    await h.ev(`localStorage.setItem(${JSON.stringify(GRID_KEY)}, ${JSON.stringify(JSON.stringify(GRID_EMPTY))})`);
                    await h.ev(`localStorage.removeItem(${JSON.stringify(MODE_KEY)})`);
                    if (!(await ahReload(h))) throw new Error("the page did not come back after the reload");
                    await h.ev(`(() => { window.__chatSuggestFake = () => []; return true; })()`);
                    await h.goto("agent");
                    at = "making the tab";
                    ctx.tab = await makeTab(h, ctx, { label: "chat quote source" });
                    at = "setting the roster";
                    await AC.setRoster(h, [
                        {
                            project: `verify-${TAG}`,
                            task: "",
                            agent: "claude",
                            model: "opus",
                            state: "idle",
                            idleSince: Date.now() - 60_000,
                            id: ctx.tab.tabId,
                            name: "chat quote source",
                            blockId: ctx.tab.blockId,
                            transcriptPath: ctx.transcript,
                        },
                    ]);
                } catch (e) {
                    ctx.arrangeError = `${at}: ${String(e?.message ?? e)}`;
                }
                return ctx;
            },

            async assert(h, ctx) {
                const steps = [];
                const rec = (step, ok, detail) =>
                    steps.push({ step, ok: ok === true, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
                if (ctx.arrangeError != null) {
                    rec("0. the fixture agent and its transcript", false, ctx.arrangeError);
                    return steps;
                }
                const A = ctx.tab.tabId;
                await AC.focusAgent(h, A);
                await h.ev(`(() => { if (window.__arcChatMode?.get(${JSON.stringify(A)}) !== "chat") window.__arcChatMode?.set(${JSON.stringify(A)}, "chat"); return true; })()`);
                const up = await polishWaitFor(h, `!!(${quoteOf(A, "a sentence")})`, WAIT_MS);
                rec("0. Chat shows the fixture's bubbles", up, { up });
                if (!up) return steps;

                // 1. hovering reads each quote once: the passage's goes somewhere (the hand), the File tab's does not
                const kinds = await h.ev(`(() => {
                    const hover = (q) => { q?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true })); return q; };
                    const src = hover(${quoteOf(A, "Every number")});
                    const file = hover(${quoteOf(A, "Pick thirty")});
                    return {
                        src: src?.dataset.quoteSource ?? null,
                        srcCursor: src ? getComputedStyle(src).cursor : null,
                        file: file?.dataset.quoteSource ?? null,
                        fileCursor: file ? getComputedStyle(file).cursor : null,
                        sourceDrawn: [...(${layer(A)}?.querySelectorAll("[data-chat-prose]") ?? [])].some((p) => p.textContent.includes("a wrong oracle")),
                    };
                })()`);
                rec(
                    "1. a quote of a message reads as a link (data-quote-source=jump, the hand); a File tab quote with its path:N-M line does not (still); the source turn starts out of the window",
                    kinds.src === "jump" && kinds.srcCursor === "pointer" && kinds.file === "still" && kinds.fileCursor !== "pointer" && !kinds.sourceDrawn,
                    kinds
                );

                // 2. a click draws the window back to the source, scrolls the passage into view and paints it, markdown and all
                await h.ev(`(() => {
                    window.getSelection()?.removeAllRanges();
                    const layerEl = ${layer(A)};
                    let s = layerEl?.querySelector("[data-chat-conversation]")?.parentElement;
                    while (s && !/auto|scroll/.test(getComputedStyle(s).overflowY)) s = s.parentElement;
                    const t0 = performance.now();
                    const trace = (window.__quoteTrace = []);
                    const tick = () => {
                        const src = [...(layerEl?.querySelectorAll("[data-chat-prose]") ?? [])].find((p) => p.textContent.includes("a wrong oracle"));
                        const v = s?.getBoundingClientRect();
                        trace.push([Math.round(performance.now() - t0), Math.round(s?.scrollTop ?? -1), src && v ? Math.round(src.getBoundingClientRect().top - v.top) : null, CSS.highlights.has("chat-quote-source") ? 1 : 0]);
                        if (performance.now() - t0 < 3000) setTimeout(tick, 100);
                    };
                    ${quoteOf(A, "Every number")}?.click();
                    tick();
                    return true;
                })()`);
                const paintedUp = await polishWaitFor(h, `${painted(A, "chat-quote-source")}?.inView === true`, WAIT_MS);
                const paint = await h.ev(painted(A, "chat-quote-source"));
                // what the bubble said, and how much of the conversation is drawn, for a failed step
                const after = await h.ev(`({
                    note: (${quoteOf(A, "Every number")})?.dataset.quoteSourceMissing ?? null,
                    drawn: ${layer(A)}?.querySelectorAll("[data-chat-conversation] > [data-chat-item]").length ?? null,
                    sourceDrawn: [...(${layer(A)}?.querySelectorAll("[data-chat-prose]") ?? [])].some((p) => p.textContent.includes("a wrong oracle")),
                })`);
                // the scroll's path, for a failed step: [ms since the click, scrollTop, the source's top in the view, painted]
                if (!paintedUp || paint == null) {
                    await polishNap(3200);
                    after.trace = await h.ev(`JSON.stringify(window.__quoteTrace)`);
                }
                rec(
                    "2. clicking it paints the passage in the first reply (chat-quote-source), drawn back from out of the window and scrolled into view",
                    paintedUp && paint?.text.replace(/\s+/g, " ").trim() === PASSAGE,
                    { paintedUp, paint, ...after }
                );

                // 3. the paint fades to its lighter step and then goes (timed from the paint, which a smooth scroll delays)
                const fading = await polishWaitFor(h, `CSS.highlights.has("chat-quote-source-fading") && !CSS.highlights.has("chat-quote-source")`, PAINT_GONE_MS + 1000);
                const gone = await polishWaitFor(h, `!CSS.highlights.has("chat-quote-source") && !CSS.highlights.has("chat-quote-source-fading")`, PAINT_GONE_MS + 1000);
                rec("3. the paint steps lighter, then goes", fading && gone, { fading, gone });

                // 4. a quote nobody said says so under itself for a moment, and nothing is painted
                await h.ev(`(() => { ${quoteOf(A, "a sentence")}?.click(); return true; })()`);
                const note = await h.ev(`(${quoteOf(A, "a sentence")})?.dataset.quoteSourceMissing ?? null`);
                const noPaint = await h.ev(`!CSS.highlights.has("chat-quote-source")`);
                await polishNap(MISSING_GONE_MS + 300);
                const noteGone = await h.ev(`(${quoteOf(A, "a sentence")})?.dataset.quoteSourceMissing == null`);
                rec('4. a quote with no source shows "Not found above" under it, paints nothing, and the note goes', note === "Not found above" && noPaint && noteGone, {
                    note,
                    noPaint,
                    noteGone,
                });

                // 5. the File tab quote does nothing on a click
                await h.ev(`(() => { ${quoteOf(A, "Pick thirty")}?.click(); return true; })()`);
                const fileClick = await h.ev(`({ paint: CSS.highlights.has("chat-quote-source"), note: (${quoteOf(A, "Pick thirty")})?.dataset.quoteSourceMissing ?? null })`);
                rec("5. clicking a File tab quote paints nothing and says nothing", !fileClick.paint && fileClick.note == null, fileClick);

                // 6. a quote of a mid-turn reply of a finished turn: the reply is folded under the turn's "Worked for" line, where the
                // passage has no rect, so the jump opens that line (it stays open, as a press would leave it), then scrolls the passage
                // to the middle and paints it
                const midProse = `[...(${layer(A)}?.querySelectorAll("[data-chat-prose]") ?? [])].find((p) => p.textContent.includes("Short answer:"))`;
                // the line of the fold that holds the reply
                const midLine = `(() => { const key = (${midProse})?.closest("[data-chat-folded]")?.getAttribute("data-chat-folded") ?? null; return key == null ? null : ${layer(A)}?.querySelector('[data-chat-turn-fold="' + CSS.escape(key) + '"]') ?? null; })()`;
                const readMid = `(() => { const p = ${midProse}; const line = ${midLine}; return { drawn: p != null, folded: p?.closest("[data-chat-folded]") != null, rects: p?.getClientRects().length ?? null, line: line != null, expanded: line?.getAttribute("aria-expanded") ?? null }; })()`;
                await h.ev(`(() => { window.getSelection()?.removeAllRanges(); return true; })()`);
                const before6 = await h.ev(readMid);
                await h.ev(`(() => { ${quoteOf(A, MID_PASSAGE)}?.click(); return true; })()`);
                const paintedUp6 = await polishWaitFor(h, `${painted(A, "chat-quote-source")}?.inView === true`, WAIT_MS);
                const paint6 = await h.ev(painted(A, "chat-quote-source"));
                await h.shot("cdp-shots/chat-quote-source-6-opens-fold.png");
                const after6 = await h.ev(readMid);
                rec(
                    "6. jump opens a closed fold: a quote of a mid-turn reply of a finished turn, whose reply is folded away (no rects) under the turn's closed line, opens that line (aria-expanded true, the reply drawn) and paints the passage in view",
                    before6.drawn && before6.folded && before6.rects === 0 && before6.line && before6.expanded === "false" &&
                        paintedUp6 && paint6?.text.replace(/\s+/g, " ").trim() === MID_PASSAGE &&
                        after6.expanded === "true" && after6.rects > 0,
                    { before6, paintedUp6, paint6, after6 }
                );
                return steps;
            },

            async teardown(h, ctx) {
                const step = async (what, fn) => {
                    try {
                        await fn();
                    } catch (e) {
                        console.error(`${TAG} teardown: ${what} failed: ${e?.message ?? e}`);
                    }
                };
                await step("remove the probe", () => h.ev(`(() => { delete window.__chatSuggestFake; return true; })()`));
                await step("restore the roster", () => AC.restoreRoster(h));
                await step("close the fixture tab", () => closeTabs(h, ctx));
                await step("restore the grid and the chat mode", () =>
                    h.ev(`(() => {
                        for (const [k, v] of Object.entries(${JSON.stringify(ctx.prev ?? {})})) {
                            if (v == null) localStorage.removeItem(k);
                            else localStorage.setItem(k, v);
                        }
                        return true;
                    })()`)
                );
                await step("reload onto the live roster", () => ahReload(h));
                if (ctx.dir) await step(`remove ${ctx.dir}`, () => rmSync(ctx.dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 }));
                await step("go home", () => h.goto("cockpit"));
            },
        },
    ];
}
