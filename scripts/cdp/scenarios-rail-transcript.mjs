// The Agent panel's Transcript tab (docs/superpowers/specs/2026-10-29-rail-transcript-tab-design.md), on a long compacted
// session: about 50 MB and more than 8,400 lines, with large tool results and base64 images, two compactions (the older
// more than 5,000 lines from the end), so the first reads hold only the last 300 lines (50, then 250 more) and everything before is loaded
// back on demand, 2,000 lines a chunk. The fixture agent's terminal is a real block (focus goes to its xterm); a second fixture agent names a
// transcript that is not there, a third none. kit holds scenarios.mjs's helpers.

import { randomUUID } from "node:crypto";
import { appendFileSync, closeSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync, writeSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { PAGE_LIB } from "./agent-page-fixtures.mjs";
import { SURFACE_LABEL } from "./attach.mjs";
import { waitDrawn } from "./drawn.mjs";
import { openLibraryTab } from "./scenarios-library.mjs";
import { claudeDir } from "./claudedir.mjs";

const AGENT = "fx-rail-transcript";
const AGENT_MISSING = "fx-rail-transcript-missing";
const AGENT_NONE = "fx-rail-transcript-none";
// step 13 adds this agent, whose transcript is the past session's file, so Conversation History shows that session live
const AGENT_LIVE = "fx-rail-transcript-live";
const PROJECT = "verify-rail-transcript";
const KEYS = ["agent.rail.visible", "cockpit.rail.sections", "agent.rail.tab", "agent.rail.wideWidth", "agent.rail.filesWidth", "agent.rail.filesTree", "code.project.last", "agent.launch.recentprojects", "agent.chatmode"];
// the remembered wide width (the one Transcript, Council, Ask, Summary and Changes share) the scenario starts from; the
// window's max at the pinned 1600px viewport is read from the open tab's grip
const WIDE_PX = 600;
// the Files view's default width (RAIL_FILES_DEFAULT_PX, agentrailtabs.ts), mirrored: a file opened from a tool line shows
// there, on a width of its own, not at the shared wide one
const FILES_PX = 780;

// the fixture: 1,050 turns of a user message, three tool calls with their results, and the reply (8 lines each), a
// compaction after turns 375 and 875 (2 lines each). The last 300 lines (the first read) hold about 37 turns; the newer
// compaction is about 1,400 lines from the end, the older one 5,400
const TURNS = 1050;
const TOOLS_PER_TURN = 3;
const COMPACT_AFTER = [375, 875];
const COMPACTIONS = [
    { pre: 142000, post: 9100, summary: "OLDER-COMPACTION-SUMMARY: the early part of the session, summarised." },
    { pre: 181000, post: 14000, summary: "NEWER-COMPACTION-SUMMARY: the middle of the session, summarised." },
];
const RESULT_BYTES = 12_000; // a tool result
const IMAGE_BYTES = 300_000; // a pasted image (400 KB as base64) on every 40th turn

// CompactTranscript's RENDER_CAP (compactwindow.ts): the most items drawn once a reader at the bottom is appended to
const RENDER_CAP = 200;
// transcriptviewcache.ts FIRST_LINES (a switch's first read, from the end) and FILL_LINES (what the tab holds once the fill
// after it has landed): read from the module in the page when the scenario runs (windowSizes), not written in here
const WINDOW_SIZES = `(async () => {
    ${PAGE_LIB}
    const T = await mod("app/view/agents/transcriptviewcache.ts");
    return { first: T.FIRST_LINES, fill: T.FILL_LINES };
})()`;
// every (start, lines) window the Transcript's scroller holds, in order, from the moment this runs: the first read and the
// fill are two draws a poll may or may not both catch, so a MutationObserver keeps each one (window.__rtLoaded)
const WATCH_LOADED = `(() => {
    window.__rtObserver?.disconnect();
    window.__rtLoaded = [];
    const note = () => {
        const s = document.querySelector("[data-rail-transcript]");
        const lines = Number(s?.dataset.loadedLines ?? 0);
        if (lines <= 0) return;
        const start = Number(s.dataset.loadedStart ?? -1);
        const last = window.__rtLoaded.at(-1);
        if (last == null || last.lines !== lines || last.start !== start) window.__rtLoaded.push({ start, lines });
    };
    window.__rtObserver = new MutationObserver(note);
    window.__rtObserver.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-loaded-lines", "data-loaded-start"] });
    note();
    return true;
})()`;
const STOP_WATCHING_LOADED = `(() => { window.__rtObserver?.disconnect(); delete window.__rtObserver; const seen = window.__rtLoaded ?? []; delete window.__rtLoaded; return seen; })()`;
// the Transcript's scroller is given this top padding by step 9, which the pinned prompt's band must cover
const PAD_TOP = "28px";
// a burst of appended turns: a user message and a reply each, so 2 items per turn
const BURST_TURNS = 40;

const ASIDE = `document.querySelector('aside[aria-label="Agent details"]')`;
const SCROLLER = `document.querySelector("[data-rail-transcript]")`;
const ROOT = `${SCROLLER}?.querySelector("[data-compact-transcript]")`;
const ITEMS = `${ROOT}?.querySelectorAll(":scope > [data-compact-item]")`;
// the panel strip's tabs only: the open files' row of the Files view has role=tab buttons of its own
const TAB_LABELS = `[...(${ASIDE}?.querySelectorAll('[role="tablist"][aria-label="Agent panel"] [role="tab"]') ?? [])].map((t) => t.getAttribute("aria-label") + (t.getAttribute("aria-selected") === "true" ? "*" : ""))`;
const ASIDE_WIDTH = `Math.round(${ASIDE}?.getBoundingClientRect().width ?? 0)`;
const LOADED = `(() => { const s = ${SCROLLER}; return s ? { start: Number(s.dataset.loadedStart ?? -1), lines: Number(s.dataset.loadedLines ?? -1) } : null; })()`;
const LOADED_START = `Number(${SCROLLER}?.dataset.loadedStart ?? -1)`;
// each compaction marker's offset below the scroller's top, and where the pinned prompt's band ends (0 with none): a marker
// the Compactions button put at the top is read when it is clear of the band, close under it
const MARKERS = `(() => {
    const s = ${SCROLLER};
    const top = s.getBoundingClientRect().top;
    const bandEl = s.querySelector("[data-pinned-prompt] > div");
    const band = bandEl ? Math.round(bandEl.getBoundingClientRect().bottom - top) : 0;
    return [...(${ROOT}?.querySelectorAll(":scope > [data-compact-compaction]") ?? [])].map((m) => ({ text: m.textContent.trim(), off: Math.round(m.getBoundingClientRect().top - top), band }));
})()`;
const CLEAR_AT_TOP = (m) => m.off >= m.band && m.off <= m.band + 40;
const CLEAR_AT_TOP_JS = `(m) => m.off >= m.band && m.off <= m.band + 40`;

// 12 KB of text a tool printed, the same for every call but led by its own number so no two lines are alike
function resultText(n) {
    const row = "src/session/transcript/reader.ts:118:    const loaded = await readWindow(path, start, count); // keeps the lines in order\n";
    return `call ${n}\n${row.repeat(Math.ceil(RESULT_BYTES / row.length))}`.slice(0, RESULT_BYTES);
}

// one roster agent of the fixture, idle, on the scenario's project
const fixtureAgent = (a) => ({ project: PROJECT, task: "read the conversation back", state: "idle", agent: "claude", model: "opus", idleSince: Date.now() - 60_000, ...a });

// a base64 blob of random bytes: it is not a decodable PNG, which the tab never needs, only the bytes a pasted image carries
function imageData() {
    const bytes = Buffer.alloc(IMAGE_BYTES);
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = (i * 2654435761) >>> 24;
    return bytes.toString("base64");
}

const jsonl = (cwd, at, o) => JSON.stringify({ cwd, timestamp: new Date(at).toISOString(), ...o }) + "\n";
const userRec = (cwd, at, content) => jsonl(cwd, at, { type: "user", message: { role: "user", content } });
const assistantRec = (cwd, at, content) => jsonl(cwd, at, { type: "assistant", message: { role: "assistant", content } });

// one more turn at the end of the file: a prompt and its reply, each carrying `label`
function turnText(cwd, at, label) {
    return (
        userRec(cwd, at, [{ type: "text", text: `APPEND-MARK-${label}` }]) +
        assistantRec(cwd, at + 1000, [{ type: "text", text: `APPEND-REPLY-${label}` }])
    );
}

// two turns at the end of the file that each go prompt, one tool call, reply: a Read of notes.txt that took 2 s, then an
// Edit of it that took 4 s and swapped one line for three, so their stretches' lines read "Worked for 2s" with no counts and
// "Worked for 4s +3 −1". The prompts and replies carry `label`.
function stretchTurns(cwd, at, label) {
    const file = join(cwd, "notes.txt");
    const read = `tr_${label}_read`;
    const edit = `tr_${label}_edit`;
    return (
        userRec(cwd, at, [{ type: "text", text: `APPEND-MARK-${label}-read` }]) +
        assistantRec(cwd, at + 1000, [{ type: "tool_use", id: read, name: "Read", input: { file_path: file } }]) +
        userRec(cwd, at + 3000, [{ type: "tool_result", tool_use_id: read, content: "the notes a tool line links to", is_error: false }]) +
        assistantRec(cwd, at + 4000, [{ type: "text", text: `APPEND-REPLY-${label}-read` }]) +
        userRec(cwd, at + 5000, [{ type: "text", text: `APPEND-MARK-${label}-edit` }]) +
        assistantRec(cwd, at + 6000, [{ type: "tool_use", id: edit, name: "Edit", input: { file_path: file, old_string: "the old line", new_string: "new line a\nnew line b\nnew line c" } }]) +
        userRec(cwd, at + 10000, [{ type: "tool_result", tool_use_id: edit, content: "ok", is_error: false }]) +
        assistantRec(cwd, at + 11000, [{ type: "text", text: `APPEND-REPLY-${label}-edit` }])
    );
}

// writes the fixture transcript; returns its line count
function writeTranscript(file, cwd, title) {
    const fd = openSync(file, "w");
    const image = imageData();
    const result = resultText(0);
    let lines = 0;
    const put = (s) => {
        writeSync(fd, s);
        lines += s.split("\n").length - 1;
    };
    let at = Date.now() - 20 * 86_400_000;
    for (let turn = 0; turn < TURNS; turn += 1) {
        const text = turn === 0 ? title : `turn ${turn}: look at the reader and tell me what it does with a short window`;
        // the first prompt is a plain string, as a session's title is read from it
        const content = turn === 0 ? text : [{ type: "text", text }];
        if (turn > 0 && turn % 40 === 0) content.unshift({ type: "image", source: { type: "base64", media_type: "image/png", data: image } });
        put(userRec(cwd, at, content));
        at += 1000;
        for (let k = 0; k < TOOLS_PER_TURN; k += 1) {
            const id = `t${turn}_${k}`;
            // the last turn reads a file that exists, which a step opens in the File tab from the tool line's link
            const input =
                k === 0
                    ? { command: `ls -la src/${turn}`, description: `list src/${turn}` }
                    : k === 1
                      ? { file_path: turn === TURNS - 1 ? join(cwd, "notes.txt") : join(cwd, `src/file${turn}.ts`) }
                      : { pattern: `window${turn}`, path: cwd };
            put(assistantRec(cwd, at, [{ type: "tool_use", id, name: ["Bash", "Read", "Grep"][k], input }]));
            at += 2000;
            put(userRec(cwd, at, [{ type: "tool_result", tool_use_id: id, content: result.replace("call 0", `call ${turn}.${k}`), is_error: false }]));
            at += 1000;
        }
        put(assistantRec(cwd, at, [{ type: "text", text: `Turn ${turn}: the reader keeps its lines in order and reads only the window it is asked for.` }]));
        at += 1000;
        const c = COMPACT_AFTER.indexOf(turn);
        if (c >= 0) {
            const { pre, post, summary } = COMPACTIONS[c];
            put(jsonl(cwd, at, { type: "system", subtype: "compact_boundary", compactMetadata: { trigger: "auto", preTokens: pre, postTokens: post } }));
            put(userRec(cwd, at + 1, summary).replace('"type":"user"', '"type":"user","isCompactSummary":true'));
            at += 2000;
        }
    }
    closeSync(fd);
    return lines;
}

// the renderer's JS heap in MB after a collection, through CDP
async function heapMb(h) {
    await h.cdp("HeapProfiler.collectGarbage").catch(() => {});
    const u = await h.cdp("Runtime.getHeapUsage");
    return Math.round(u.usedSize / 1048576);
}

export default function (kit) {
    const { waveService, polishWaitFor, polishNap, openRailTerminal, ahReload, waitForProjectInConfig, TREE_RAIL_FIXTURE, UI_ROUTE, MOD_BIT } = kit;

    async function key(h, k, code, keyCode, modifiers = 0) {
        const e = { key: k, code, windowsVirtualKeyCode: keyCode, modifiers };
        await h.cdp("Input.dispatchKeyEvent", { type: "keyDown", ...e });
        await h.cdp("Input.dispatchKeyEvent", { type: "keyUp", ...e });
        await polishNap(500);
    }

    // the agent's pane is the one shown, with its rail
    async function show(h, id) {
        await h.rpc("uireveal", { address: `agent:${id}` }, UI_ROUTE);
        return polishWaitFor(h, `(() => { const p = document.querySelector('[data-agent-terminal="${id}"]'); return p != null && !p.classList.contains("hidden"); })()`, 10000);
    }

    // the Transcript tab selected and its first read landed
    async function openTab(h, ms = 90000) {
        await h.ev(`${ASIDE}?.querySelector('[data-rail-tab="transcript"]')?.click()`);
        return polishWaitFor(h, `Number(${SCROLLER}?.dataset.loadedLines ?? 0) > 0 && !!${ROOT}`, ms);
    }

    // scrolls the tab to the top over and over until `done` (a page expression) holds: each arrival at the top draws more
    // items, or loads an earlier chunk once all are drawn
    async function scrollUntil(h, done, ms = 90000) {
        for (let waited = 0; waited < ms; waited += 400) {
            if (await h.ev(done)) return true;
            await h.ev(`(() => { const s = ${SCROLLER}; if (s) s.scrollTop = 0; })()`);
            await polishNap(400);
        }
        return h.ev(done);
    }

    // `turns` more turns at the end of the file, each carrying `label` (the last ends in -END); true once that last reply is
    // the newest item drawn, which the append read (one in 3 s) and the draw both have to have happened for
    async function appendBurst(h, ctx, label, turns, ms = 20000) {
        const at = Date.now();
        let text = "";
        for (let i = 0; i < turns; i += 1) text += turnText(ctx.cwd, at + i * 2000, i === turns - 1 ? `${label}-END` : `${label}-n${i}`);
        appendFileSync(ctx.transcript, text);
        return polishWaitFor(h, `Array.from(${ITEMS} ?? []).at(-1)?.textContent?.includes("APPEND-REPLY-${label}-END") === true`, ms);
    }

    const scenario = {
        name: "rail-transcript-tab",
        surface: "agent",
        async arrange(h) {
            const ctx = {
                base: mkdtempSync(join(tmpdir(), "verify-rail-transcript-")),
                // under the home directory: the session scan drops a session whose project sits under the temp dir
                cwd: mkdtempSync(join(homedir(), ".verify-rail-transcript-")),
                id: randomUUID().slice(0, 8),
                terminals: [],
                prevFixture: existsSync(TREE_RAIL_FIXTURE) ? readFileSync(TREE_RAIL_FIXTURE, "utf8") : null,
                prevKeys: {},
            };
            try {
                for (const k of KEYS) ctx.prevKeys[k] = await h.ev(`localStorage.getItem(${JSON.stringify(k)})`);
                const git = (...args) => execFileSync("git", ["-C", ctx.cwd, "-c", "user.email=v@v", "-c", "user.name=v", ...args], { stdio: "pipe" });
                git("init", "-q", "--initial-branch=main");
                writeFileSync(join(ctx.cwd, "notes.txt"), "the notes a tool line links to\n");
                git("add", ".");
                git("commit", "-qm", "seed");
                ctx.title = `verify-rail-transcript-${ctx.id}`;
                ctx.transcript = join(ctx.base, "agent.jsonl");
                ctx.lines = writeTranscript(ctx.transcript, ctx.cwd, ctx.title);
                // the same file as a past session, for Conversation History
                ctx.sessionDir = join(claudeDir(), "projects", `verify-rail-transcript-${ctx.id}`);
                mkdirSync(ctx.sessionDir, { recursive: true });
                ctx.sessionFile = join(ctx.sessionDir, `${randomUUID()}.jsonl`);
                copyFileSync(ctx.transcript, ctx.sessionFile);
                ctx.missing = join(ctx.base, "gone.jsonl");

                await h.rpc("createproject", { name: PROJECT, path: ctx.cwd });
                ctx.project = PROJECT;
                await waitForProjectInConfig(h, PROJECT);
                const bootTab = String(await h.ev("window.TabRpcClient.routeId")).replace(/^tab:/, "");
                const wslist = await h.rpc("workspacelist", null);
                const ws = wslist.find((w) => (w.workspacedata?.tabids ?? []).includes(bootTab)) ?? wslist[0];
                ctx.workspaceId = ws.workspacedata.oid;
                await openRailTerminal(h, ctx, PROJECT);

                mkdirSync(new URL(".", TREE_RAIL_FIXTURE), { recursive: true });
                writeFileSync(
                    TREE_RAIL_FIXTURE,
                    JSON.stringify(
                        [
                            fixtureAgent({ id: AGENT, name: "rail transcript agent", blockId: ctx.terminals[0].blockId, transcriptPath: ctx.transcript }),
                            fixtureAgent({ id: AGENT_MISSING, name: "rail transcript missing", blockId: "fx-blk-rail-transcript-missing", transcriptPath: ctx.missing }),
                            fixtureAgent({ id: AGENT_NONE, name: "rail transcript none", blockId: "fx-blk-rail-transcript-none" }),
                        ],
                        null,
                        2
                    )
                );
                ctx.wroteFixture = true;
                // a known rail: open, on Overview, every section at its default, the wide width at a value of its own
                await h.ev(`(() => {
                    localStorage.setItem("agent.rail.visible", "true");
                    for (const k of ["cockpit.rail.sections", "agent.rail.tab", "agent.rail.filesWidth", "agent.rail.filesTree"]) localStorage.removeItem(k);
                    localStorage.setItem("agent.rail.wideWidth", ${JSON.stringify(String(WIDE_PX))});
                    // an agent showing Chat has no Transcript tab on its rail: the three fixture agents are pinned to
                    // Terminal, which the tab belongs to (the chat mode is read at boot; teardown restores the key)
                    localStorage.setItem("agent.chatmode", JSON.stringify({ [${JSON.stringify(AGENT)}]: "terminal", [${JSON.stringify(AGENT_MISSING)}]: "terminal", [${JSON.stringify(AGENT_NONE)}]: "terminal" }));
                })()`);
                if (!(await ahReload(h))) throw new Error("the page did not come back after the reload");
                await h.goto("agent");
                ctx.inRoster = await polishWaitFor(h, `!!document.querySelector('[data-agent-terminal="${AGENT}"]')`, 20000);
                ctx.shown = ctx.inRoster && (await show(h, AGENT));
                ctx.xterm = ctx.shown && (await polishWaitFor(h, `!!document.querySelector('[data-agent-terminal="${AGENT}"] .xterm-helper-textarea')`, 15000));
            } catch (e) {
                ctx.arrangeError = String(e?.message ?? e);
            }
            return ctx;
        },
        async assert(h, ctx) {
            const steps = [];
            const rec = (step, ok, detail) => steps.push({ step, ok, detail });
            if (ctx.arrangeError != null || !ctx.xterm) {
                rec("0. the fixture transcript, its agents and the agent's terminal are in place", false, ctx.arrangeError ?? JSON.stringify({ inRoster: ctx.inRoster, shown: ctx.shown, xterm: ctx.xterm }));
                return steps;
            }
            // a thrown call (the page went away, a CDP timeout) must not discard the steps recorded so far
            try {
                const heap0 = await heapMb(h);
                // the two window sizes of a switch, as the module holds them
                const sizes = await h.ev(WINDOW_SIZES);
                const FIRST_LINES = sizes?.first;
                const FILL_LINES = sizes?.fill;
                if (!(FIRST_LINES > 0 && FILL_LINES > FIRST_LINES)) {
                    throw new Error(`transcriptviewcache.ts gave FIRST_LINES ${FIRST_LINES} and FILL_LINES ${FILL_LINES}`);
                }

                // 1. the strip shows Transcript; clicking it opens the rail at the remembered wide width, and File opens at the same
                const tabs1 = await h.ev(TAB_LABELS);
                const w1a = await h.ev(ASIDE_WIDTH);
                await h.ev(WATCH_LOADED);
                const t0 = Date.now();
                const opened1 = await openTab(h);
                const readMs = Date.now() - t0;
                // the rail's width snaps on a drawn frame (motion)
                await waitDrawn(h, ASIDE, ASIDE_WIDTH);
                const w1 = await h.ev(ASIDE_WIDTH);
                // the first read is the last FIRST_LINES lines; the fill after it brings the window to FILL_LINES
                const filled1 = await polishWaitFor(h, `Number(${SCROLLER}?.dataset.loadedLines ?? 0) >= ${FILL_LINES}`, 90000);
                const first = await h.ev(LOADED);
                const windows1 = await h.ev(STOP_WATCHING_LOADED);
                const items1 = await h.ev(`${ITEMS}?.length ?? 0`);
                const heap1 = await heapMb(h);
                await h.shot("cdp-shots/rail-transcript-tab-opened.png");
                // the widest the window leaves, as the open tab's grip states it (aria-valuemax, wideWidthMax)
                const want = await h.ev(
                    `Math.min(${WIDE_PX}, Number(${ASIDE}?.querySelector('[role="separator"]')?.getAttribute("aria-valuemax") ?? NaN))`
                );
                // the last turn's Read names notes.txt: its fold opened, the tool line's link opens the file on Files
                await h.ev(`${ROOT}?.querySelector(":scope > [data-compact-item]:last-child [data-fold], :scope > [data-compact-item]:nth-last-child(2) [data-fold]")?.click()`);
                const linked = await polishWaitFor(h, `!![...(${ROOT}?.querySelectorAll("[data-path-link]") ?? [])].find((b) => b.dataset.pathLink.endsWith("notes.txt"))`, 8000);
                await h.ev(`[...${ROOT}.querySelectorAll("[data-path-link]")].find((b) => b.dataset.pathLink.endsWith("notes.txt"))?.click()`);
                const fileOpen = await polishWaitFor(h, `!!${ASIDE}?.querySelector("[data-rail-file]")`, 10000);
                await polishNap(700);
                await waitDrawn(h, ASIDE, ASIDE_WIDTH);
                const w1f = await h.ev(ASIDE_WIDTH);
                // Files has a width of its own (780 by default), so the file does not take the Transcript's remembered one; the
                // widest the window leaves is the Files grip's own aria-valuemax
                const wantF = await h.ev(
                    `Math.min(${FILES_PX}, Number(${ASIDE}?.querySelector('[role="separator"]')?.getAttribute("aria-valuemax") ?? NaN))`
                );
                const tabs1f = await h.ev(TAB_LABELS);
                const fileTabs1f = await h.ev(`[...(${ASIDE}?.querySelectorAll("[data-rail-file-tab]") ?? [])].map((t) => t.textContent.trim() + (t.getAttribute("aria-selected") === "true" ? "*" : ""))`);
                const stored = await h.ev(`localStorage.getItem("agent.rail.wideWidth")`);
                rec(
                    `1. the strip shows Transcript and Study English on the agent (Overview 300px); clicking Transcript opens the rail at the remembered wide width and reads the last ${FIRST_LINES} lines first (transcriptviewcache.ts FIRST_LINES), then fills the window to ${FILL_LINES} (FILL_LINES); a file opened from a tool line opens on Files, as a tab of its open-files row, at the Files width and leaves the remembered wide width as it was`,
                    JSON.stringify(tabs1) === JSON.stringify(["Overview*", "Files", "Changes", "Transcript", "Study English"]) &&
                        Math.abs(w1a - 300) <= 2 &&
                        opened1 &&
                        Math.abs(w1 - want) <= 2 &&
                        windows1?.[0]?.lines === FIRST_LINES &&
                        windows1[0].start === ctx.lines - FIRST_LINES &&
                        filled1 &&
                        first?.lines === FILL_LINES &&
                        first.start === ctx.lines - FILL_LINES &&
                        items1 > 0 &&
                        linked &&
                        fileOpen &&
                        Math.abs(w1f - wantF) <= 2 &&
                        JSON.stringify(tabs1f) === JSON.stringify(["Overview", "Files*", "Changes", "Transcript", "Study English"]) &&
                        JSON.stringify(fileTabs1f) === JSON.stringify(["notes.txt*"]) &&
                        stored === String(WIDE_PX),
                    JSON.stringify({ tabs1, w1a, w1, want, w1f, wantF, sizes, windows1, filled1, first, fileLines: ctx.lines, items1, readMs, linked, fileOpen, tabs1f, fileTabs1f, stored, heapMbBefore: heap0, heapMbAfterFirstRead: heap1 })
                );

                // back on Transcript for the steps that follow. The tab mounts again on the window it kept and reads what was
                // written since; the lines before that window, up to FILL_LINES, are read right after (railtranscript.tsx fill),
                // so step 2 waits until the window holds all of them before it measures anything
                await h.ev(`${ASIDE}?.querySelector('[data-rail-tab="transcript"]')?.click()`);
                const settled2 = await polishWaitFor(h, `Number(${SCROLLER}?.dataset.loadedLines ?? 0) >= ${FILL_LINES} && !!${ROOT} && (${ITEMS}?.length ?? 0) > 0`, 90000);
                await polishNap(500);

                // 2. scrolled to the top, more items are drawn, and what was at the top keeps its place. The window's 300 lines
                // draw about 113 items, all of them (under RENDER_CAP), so reaching the top reads the earlier chunk and then draws
                // 200 of what it brought. The window starts on a turn's second tool result, so the item at its top is that turn's
                // third call alone, a work line of one tool. The chunk brings the turn's first two calls, the run becomes one work
                // line of three, and a work item is keyed by its first entry (compactwindow.ts itemSpan), so that line is drawn
                // again under its new key and is the item holding what was at the top. Every other item keeps its key (keyOffset
                // moves by the entries put in front). So: the item holding the old top's key stays within 2px, the next item
                // stays mounted within 2px, and the old top element itself stays mounted whenever its key held
                const before2 = await h.ev(`(() => {
                    const s = ${SCROLLER};
                    s.scrollTop = 0;
                    const top = s.getBoundingClientRect().top;
                    const items = [...${ROOT}.querySelectorAll(":scope > [data-compact-item]")];
                    window.__rtFirst = items[0];
                    window.__rtSecond = items[1];
                    const at = (el) => ({ key: Number(el.dataset.compactKey), off: Math.round(el.getBoundingClientRect().top - top), text: (el.textContent ?? "").trim().slice(0, 40) });
                    return { n: items.length, loadedStart: Number(s.dataset.loadedStart), first: at(items[0]), second: at(items[1]) };
                })()`);
                const grew = await polishWaitFor(h, `(${ITEMS}?.length ?? 0) > ${before2.n}`, 30000);
                await polishNap(300);
                const after2 = await h.ev(`(() => {
                    const s = ${SCROLLER};
                    const top = s.getBoundingClientRect().top;
                    const drawn = [...${ITEMS}];
                    const off = (el) => (el?.isConnected ? Math.round(el.getBoundingClientRect().top - top) : null);
                    // the drawn item holding what was at the top: the last one whose key is at or before the old top item's
                    const holder = drawn.filter((el) => Number(el.dataset.compactKey) <= ${before2.first.key}).at(-1);
                    return {
                        n: drawn.length,
                        loadedStart: Number(s.dataset.loadedStart),
                        firstKept: window.__rtFirst?.isConnected === true,
                        secondKept: window.__rtSecond?.isConnected === true,
                        secondOff: off(window.__rtSecond),
                        holder: holder ? { key: Number(holder.dataset.compactKey), same: holder === window.__rtFirst, off: off(holder), text: (holder.textContent ?? "").trim().slice(0, 40) } : null,
                    };
                })()`);
                await h.shot("cdp-shots/rail-transcript-tab-more-items.png");
                const within2 = (a, b) => a != null && Math.abs(a - b) <= 2;
                const rekeyed2 = after2.holder != null && after2.holder.key !== before2.first.key;
                const topHeld2 = after2.holder != null && (rekeyed2 || after2.holder.same) && within2(after2.holder.off, before2.first.off);
                const nextHeld2 = after2.secondKept && within2(after2.secondOff, before2.second.off);
                rec(
                    "2. scrolled to the top, the tab reads the earlier chunk and draws 200 more items; the item holding what was at the top stays within 2px of where it was (the same element unless its work line took in the turn's earlier calls from the chunk and so got a new key), and the item next to it stays mounted within 2px",
                    settled2 && grew && after2.loadedStart < before2.loadedStart && after2.n > before2.n && topHeld2 && nextHeld2,
                    JSON.stringify({ settled2, grew, before2, after2, rekeyed2, topHeld2, nextHeld2 })
                );

                // 3. a fold opened, then the top reached until an earlier chunk loads: the fold is still open
                const mark = await h.ev(`(() => {
                    const root = ${ROOT};
                    const fold = root.querySelectorAll("[data-fold]")[3];
                    if (!fold) return null;
                    fold.click();
                    fold.closest("[data-compact-item]").dataset.rtMark = "1";
                    return true;
                })()`);
                await polishNap(400);
                const open3 = await h.ev(`${ROOT}?.querySelector('[data-rt-mark="1"] [data-fold]')?.getAttribute("aria-expanded")`);
                const start3 = await h.ev(LOADED_START);
                const lines3 = (await h.ev(LOADED))?.lines ?? -1;
                const loaded3 = await scrollUntil(h, `${LOADED_START} < ${start3}`);
                await polishNap(600);
                const after3 = await h.ev(`(() => ({
                    loaded: ${LOADED},
                    kept: ${ROOT}?.querySelector('[data-rt-mark="1"] [data-fold]')?.getAttribute("aria-expanded") ?? null,
                    items: ${ITEMS}?.length ?? 0,
                }))()`);
                await h.shot("cdp-shots/rail-transcript-tab-earlier-chunk.png");
                rec(
                    "3. after a fold is opened, scrolling to the top until an earlier chunk loads moves the loaded start back 2,000 lines, and the fold is still open",
                    mark === true && open3 === "true" && loaded3 && after3.loaded?.start === start3 - 2000 && after3.loaded.lines === lines3 + 2000 && after3.kept === "true",
                    JSON.stringify({ mark, open3, start3, lines3, loaded3, after3 })
                );

                // 4. Compactions: the newest marker at the top, then an earlier chunk loads and the older one, then none
                const markers0 = await h.ev(MARKERS);
                const press = () => h.ev(`document.querySelector("[data-rail-compactions]")?.click()`);
                const control = await h.ev(`!!document.querySelector("[data-rail-compactions]")`);
                await press();
                // the band draws a frame or more after the scroll: a marker read before it counts as clear of nothing, so the
                // wait is for the band to be drawn and the marker below it
                const newestClear = await polishWaitFor(h, `(${MARKERS}).some((m) => m.text.includes("181") && m.band > 0 && (${CLEAR_AT_TOP_JS})(m))`, 5000);
                await polishNap(900);
                const newest = await h.ev(MARKERS);
                await h.shot("cdp-shots/rail-transcript-tab-compaction-newest.png");
                const atTop = (list, digits) => list.some((m) => m.text.includes(digits) && CLEAR_AT_TOP(m));
                const start4 = await h.ev(LOADED_START);
                await press();
                const older = await polishWaitFor(h, `(${MARKERS}).some((m) => m.text.includes("142") && m.band > 0 && (${CLEAR_AT_TOP_JS})(m))`, 90000);
                await polishNap(500);
                const olderMarkers = await h.ev(MARKERS);
                const start4b = await h.ev(LOADED_START);
                await h.shot("cdp-shots/rail-transcript-tab-compaction-older.png");
                await press();
                const none = await polishWaitFor(h, `!!document.querySelector("[data-rail-compactions-none]")`, 90000);
                await polishNap(500);
                const atStart = await h.ev(`${LOADED}`);
                const noneText = await h.ev(`document.querySelector("[data-rail-compactions-none]")?.textContent ?? null`);
                const heap4 = await heapMb(h);
                await h.shot("cdp-shots/rail-transcript-tab-compaction-none.png");
                rec(
                    "4. Compactions: the first press puts the newest marker at the top, clear of the pinned prompt's band, the second loads an earlier chunk (the loaded start moves back) and puts the older marker there, the third says No earlier compactions at the start of the file",
                    control && newestClear && atTop(newest, "181") && start4b < start4 && older && atTop(olderMarkers, "142") && none && noneText === "No earlier compactions" && atStart?.start === 0 && atStart.lines === ctx.lines,
                    JSON.stringify({ control, markers0: markers0.map((m) => m.text.slice(0, 40)), newestClear, newest: newest.map((m) => ({ off: m.off, band: m.band })), start4, start4b, older, olderOffsets: olderMarkers.map((m) => ({ off: m.off, band: m.band })), none, noneText, atStart, fileLines: ctx.lines, heapMbAfterLoadingBackToTheStart: heap4 })
                );

                // 5. Mod+Shift+F from the agent's terminal no longer opens Transcript, nor goes to Code: it opens the panel's
                // Files tab with the caret in its filter box, on the Agent surface
                await h.ev(`${ASIDE}?.querySelector('[data-rail-tab="overview"]')?.click()`);
                await polishNap(400);
                const focused5 = await h.ev(`(() => { const t = document.querySelector('[data-agent-terminal="${AGENT}"] .xterm-helper-textarea'); t?.focus(); return document.activeElement === t; })()`);
                await key(h, "F", "KeyF", 70, MOD_BIT | 8);
                const inFilter = await polishWaitFor(h, `document.activeElement?.matches?.("[data-rail-filter]") === true`, 5000);
                const surface5 = await h.activeSurfaceLabel();
                const tabs5 = await h.ev(TAB_LABELS);
                await h.shot("cdp-shots/rail-transcript-key-files-filter.png");
                rec(
                    "5. from the agent's terminal, Mod+Shift+F stays on the Agent surface and puts the caret in the Files tab's filter box, the rail on Files, not Transcript",
                    focused5 && inFilter && surface5 === SURFACE_LABEL.agent && tabs5.includes("Files*") && !tabs5.includes("Transcript*"),
                    JSON.stringify({ focused5, inFilter, surface5, tabs5 })
                );

                // 6. the same file as a past session, in Conversation History's session view: scrolled to the top, items past the first 200
                await openLibraryTab(h, "conversations");
                const history = await polishWaitFor(h, `!!document.querySelector("[data-agent-history]")`, 8000);
                const card = await polishWaitFor(h, `[...(document.querySelectorAll('[data-agent-history] button.border[class*="rounded-[10px]"]') ?? [])].some((b) => b.textContent.includes(${JSON.stringify(ctx.title)}))`, 30000);
                await h.ev(`[...document.querySelectorAll('[data-agent-history] button.border[class*="rounded-[10px]"]')].find((b) => b.textContent.includes(${JSON.stringify(ctx.title)}))?.click()`);
                const session = await polishWaitFor(h, `!!document.querySelector("[data-agent-history] [data-compact-transcript]")`, 60000);
                const SESSION_SCROLL = `(() => {
                    let p = document.querySelector("[data-agent-history] [data-compact-transcript]")?.parentElement;
                    while (p && !/auto|scroll/.test(getComputedStyle(p).overflowY)) p = p.parentElement;
                    return p;
                })()`;
                const SESSION_ITEMS = `document.querySelector("[data-agent-history] [data-compact-transcript]")?.querySelectorAll(":scope > [data-compact-item]").length ?? 0`;
                let drawn6 = 0;
                for (let waited = 0; waited < 60000 && drawn6 <= 200; waited += 400) {
                    await h.ev(`(() => { const s = ${SESSION_SCROLL}; if (s) s.scrollTop = 0; })()`);
                    await polishNap(400);
                    drawn6 = await h.ev(SESSION_ITEMS);
                }
                await h.shot("cdp-shots/rail-transcript-tab-history.png");
                rec(
                    "6. the same JSONL as a past session in Conversation History: scrolling its transcript to the top draws items past the first 200",
                    history && card && session && drawn6 > 200,
                    JSON.stringify({ history, card, session, drawn6 })
                );

                // 7. a transcript that is not there says so, with the reason; an agent with none has no Transcript tab
                await show(h, AGENT_MISSING);
                await h.ev(`${ASIDE}?.querySelector('[data-rail-tab="transcript"]')?.click()`);
                const errored = await polishWaitFor(h, `!!${ASIDE}?.querySelector("[data-rail-transcript-error]")`, 15000);
                const errorText = await h.ev(`${ASIDE}?.querySelector("[data-rail-transcript-error]")?.textContent?.trim() ?? null`);
                await h.shot("cdp-shots/rail-transcript-tab-error.png");
                await show(h, AGENT_NONE);
                await polishNap(600);
                const tabs7 = await h.ev(TAB_LABELS);
                await h.shot("cdp-shots/rail-transcript-tab-no-transcript.png");
                rec(
                    "7. an agent whose transcript file is missing shows an error line saying it could not be read, with the reason; an agent with no transcript path has no Transcript tab",
                    errored && errorText?.startsWith("Could not read the transcript: ") && errorText.length > 45 && tabs7.includes("Overview*") && !tabs7.some((t) => t.startsWith("Transcript")),
                    JSON.stringify({ errored, errorText, tabs7 })
                );

                // 8. what the agent writes shows at the bottom within 5 s and the view follows; read higher up, the position holds
                await show(h, AGENT);
                await h.ev(`${ASIDE}?.querySelector('[data-rail-tab="transcript"]')?.click()`);
                const reread = await polishWaitFor(h, `Number(${SCROLLER}?.dataset.loadedLines ?? 0) > 0 && !!${ROOT}`, 90000);
                // the stream is up and the last read is more than the append interval ago
                await polishNap(4000);
                const AT_BOTTOM = `(() => { const s = ${SCROLLER}; return s.scrollHeight - s.scrollTop - s.clientHeight; })()`;
                const bottom0 = await h.ev(AT_BOTTOM);
                appendFileSync(ctx.transcript, turnText(ctx.cwd, Date.now(), "A"));
                const t8 = Date.now();
                const shownA = await (async () => {
                    while (Date.now() - t8 < 5000) {
                        if (await h.ev(`(${SCROLLER}?.textContent ?? "").includes("APPEND-REPLY-A")`)) return true;
                        await polishNap(150);
                    }
                    return false;
                })();
                const msA = Date.now() - t8;
                await polishNap(400);
                const bottomA = await h.ev(AT_BOTTOM);
                await h.shot("cdp-shots/rail-transcript-tab-appended.png");
                const held0 = await h.ev(`(() => { const s = ${SCROLLER}; s.scrollTop = Math.max(0, s.scrollTop - 1500); return s.scrollTop; })()`);
                await polishNap(600);
                // the scroll event that releases the stick comes with a frame: the append below must come after it
                await waitDrawn(h, SCROLLER);
                const held1 = await h.ev(`${SCROLLER}.scrollTop`);
                appendFileSync(ctx.transcript, turnText(ctx.cwd, Date.now(), "B"));
                const shownB = await polishWaitFor(h, `(${SCROLLER}?.textContent ?? "").includes("APPEND-REPLY-B")`, 10000);
                await polishNap(600);
                const held2 = await h.ev(`${SCROLLER}.scrollTop`);
                await h.shot("cdp-shots/rail-transcript-tab-appended-held.png");
                rec(
                    "8. a turn appended to the file shows at the bottom within 5 s and the view follows it; scrolled up, the next append leaves scrollTop where it was (within 2px)",
                    reread && bottom0 <= 4 && shownA && bottomA <= 4 && shownB && held0 > 0 && Math.abs(held1 - held0) <= 2 && Math.abs(held2 - held0) <= 2,
                    JSON.stringify({ reread, bottom0, shownA, msA, bottomA, held0, held1, shownB, held2 })
                );

                // 9. a scroller with a top padding: the pinned prompt's band covers it, so nothing shows above the band
                await h.ev(`${SCROLLER}.style.paddingTop = ${JSON.stringify(PAD_TOP)}`);
                // mid-transcript, just past a prompt's bottom: the band pins a prompt only once it has scrolled off the top
                // (pinnedPromptIndex), and the plain middle landed on a prompt still half in view (run of 2026-11-30)
                await h.ev(`(() => {
                    const s = ${SCROLLER};
                    const mid = (s.scrollHeight - s.clientHeight) / 2;
                    const top = s.getBoundingClientRect().top - s.scrollTop;
                    const bottoms = [...s.querySelectorAll("[data-compact-transcript] [data-user-prompt]")].map((p) => p.getBoundingClientRect().bottom - top);
                    const past = bottoms.find((b) => b >= mid) ?? mid;
                    s.scrollTop = Math.round(past + 40);
                })()`);
                const PROBE = `(() => {
                    const s = ${SCROLLER};
                    const r = s.getBoundingClientRect();
                    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + 1);
                    const band = s.querySelector("[data-pinned-prompt] > div")?.getBoundingClientRect();
                    // what the bar follows: the transcript's own scroll parent and the prompts that have gone above the top
                    const root = s.querySelector("[data-compact-transcript]");
                    let sp = root?.parentElement;
                    while (sp && !["auto", "scroll"].includes(getComputedStyle(sp).overflowY)) sp = sp.parentElement;
                    const prompts = [...(root?.querySelectorAll("[data-user-prompt]") ?? [])];
                    // the prompt the first band stands for: the first number of its counter ("32/68" is 32)
                    const stands = parseInt(s.querySelector("[data-pinned-prompt]")?.querySelector("[data-prompt-counter]")?.textContent ?? "", 10);
                    return {
                        pad: getComputedStyle(s).paddingTop,
                        inBand: !!hit?.closest("[data-pinned-prompt]"),
                        hit: hit ? hit.tagName + "." + String(hit.className).slice(0, 50) : null,
                        bandTop: band ? Math.round(band.top - r.top) : null,
                        rootScrollerIsS: sp === s,
                        rootScroller: sp ? sp.tagName + "." + String(sp.className).slice(0, 60) + (sp.hasAttribute("data-rail-transcript") ? " [data-rail-transcript]" : "") : null,
                        prompts: prompts.length,
                        above: prompts.filter((p) => p.getBoundingClientRect().bottom < r.top).length,
                        pinnedNodes: s.querySelectorAll("[data-pinned-prompt]").length,
                        standsFor: Number.isNaN(stands) ? null : stands,
                    };
                })()`;
                const covered9 = await polishWaitFor(h, `(${PROBE}).inBand`, 6000);
                // a jump draws the old prompt's band beside the new one for about 0.43 s: the old one's springPop exit keeps
                // the props of its last render, so it is invisible after the first part of it, with the padding it had (28px
                // or 0 by the moment of the jump). Wait for the band that stays: one band, standing for the last prompt above
                const stayed9 = await polishWaitFor(h, `(() => { const p = ${PROBE}; return p.pinnedNodes === 1 && p.standsFor === p.above; })()`, 6000);
                await polishNap(300);
                const probe9 = await h.ev(PROBE);
                await h.shot("cdp-shots/rail-transcript-tab-padded-band.png");
                rec(
                    "9. with a 28px top padding on the Transcript's scroller, scrolled mid-transcript, the element 1px below the scroller's top is the pinned prompt's band, which starts at the scroller's top",
                    covered9 && stayed9 && probe9.pad === PAD_TOP && probe9.inBand && probe9.pinnedNodes === 1 && probe9.bandTop != null && Math.abs(probe9.bandTop) <= 1,
                    JSON.stringify({ covered9, stayed9, probe9 })
                );

                // 10. a jump to a compaction marker (the padding still on) leaves it just below the band, not under it
                const control10 = await h.ev(`(() => { const b = document.querySelector("[data-rail-compactions]"); b?.click(); return !!b; })()`);
                const clear10 = await polishWaitFor(h, `(${MARKERS}).some((m) => m.text.includes("181") && m.band > 0 && (${CLEAR_AT_TOP_JS})(m))`, 30000);
                await polishNap(900);
                const markers10 = await h.ev(MARKERS);
                await h.shot("cdp-shots/rail-transcript-tab-marker-below-band.png");
                rec(
                    "10. the Compactions button's jump to the newest marker leaves the marker's top at or below the pinned prompt's band's bottom, and within 40px of it, on a scroller with a top padding",
                    control10 && clear10 && markers10.some((m) => m.text.includes("181") && m.band > 0 && CLEAR_AT_TOP(m)),
                    JSON.stringify({ control10, clear10, markers10: markers10.map((m) => ({ text: m.text.slice(0, 24), off: m.off, band: m.band })) })
                );
                await h.ev(`${SCROLLER}.style.paddingTop = ""`);

                // 11. at the bottom, appends past RENDER_CAP items trim the drawn window back to RENDER_CAP, newest item drawn
                const wide11 = await scrollUntil(h, `(${ITEMS}?.length ?? 0) > ${RENDER_CAP}`, 60000);
                const drawn11a = await h.ev(`${ITEMS}?.length ?? 0`);
                await h.ev(`(() => { const s = ${SCROLLER}; s.scrollTop = s.scrollHeight; })()`);
                await polishNap(600);
                await waitDrawn(h, SCROLLER);
                let shown11 = true;
                for (const label of ["C", "D", "E"]) shown11 = (await appendBurst(h, ctx, label, BURST_TURNS)) && shown11;
                await polishNap(700);
                const state11 = await h.ev(`(() => {
                    const items = Array.from(${ITEMS} ?? []);
                    const s = ${SCROLLER};
                    return { n: items.length, last: (items.at(-1)?.textContent ?? "").slice(-40), atBottom: Math.round(s.scrollHeight - s.scrollTop - s.clientHeight) };
                })()`);
                await h.shot("cdp-shots/rail-transcript-tab-trimmed.png");
                rec(
                    `11. with more than ${RENDER_CAP} items drawn and the reader at the bottom, appending ${3 * BURST_TURNS * 2} more items (3 bursts) leaves at most ${RENDER_CAP} drawn, the newest among them and the view still at the end`,
                    wide11 && drawn11a > RENDER_CAP && shown11 && state11.n <= RENDER_CAP && state11.last.includes("APPEND-REPLY-E-END") && state11.atBottom <= 4,
                    JSON.stringify({ wide11, drawn11a, shown11, state11 })
                );

                // 12. scrolled up, an append trims nothing and the place read holds
                const before12 = await h.ev(`(() => { const s = ${SCROLLER}; s.scrollTop = Math.max(0, s.scrollTop - 3000); return { top: Math.round(s.scrollTop), n: ${ITEMS}.length }; })()`);
                await polishNap(600);
                await waitDrawn(h, SCROLLER);
                const held12a = await h.ev(`Math.round(${SCROLLER}.scrollTop)`);
                const shown12 = await appendBurst(h, ctx, "F", BURST_TURNS);
                await polishNap(700);
                const after12 = await h.ev(`({ top: Math.round(${SCROLLER}.scrollTop), n: ${ITEMS}.length })`);
                await h.shot("cdp-shots/rail-transcript-tab-appended-not-trimmed.png");
                rec(
                    `12. scrolled up 3,000px, appending ${BURST_TURNS * 2} more items draws them all on top of the ${RENDER_CAP} already drawn (nothing is trimmed) and leaves scrollTop where it was (within 2px)`,
                    shown12 && before12.n > 0 && after12.n > RENDER_CAP && after12.n >= before12.n + BURST_TURNS * 2 && Math.abs(after12.top - held12a) <= 2,
                    JSON.stringify({ before12, held12a, shown12, after12 })
                );

                // 13. a live session in Conversation History (the surface useTranscriptRead serves with live on): the lines
                // appended to its file grow the window it read first instead of sliding it, so the first drawn item stays
                const roster13 = JSON.parse(readFileSync(TREE_RAIL_FIXTURE, "utf8")).filter((a) => a.id !== AGENT_LIVE);
                roster13.push(fixtureAgent({ id: AGENT_LIVE, name: "rail transcript live", blockId: "fx-blk-rail-transcript-live", transcriptPath: ctx.sessionFile }));
                writeFileSync(TREE_RAIL_FIXTURE, JSON.stringify(roster13, null, 2));
                await h.ev(`window.__reloadDevMockRoster?.()`);
                await openLibraryTab(h, "conversations");
                const history13 = await polishWaitFor(h, `!!document.querySelector("[data-agent-history]")`, 8000);
                const CARD13 = `[...(document.querySelectorAll('[data-agent-history] button.border[class*="rounded-[10px]"]') ?? [])].find((b) => b.textContent.includes(${JSON.stringify(ctx.title)}))`;
                // the roster agent holds the session's transcript, so its card reads running, not an age
                const live13 = await polishWaitFor(h, `${CARD13}?.textContent.includes("running") === true`, 30000);
                await h.ev(`${CARD13}?.click()`);
                const SESSION_ROOT = `document.querySelector("[data-agent-history] [data-compact-transcript]")`;
                const SESSION_DRAWN = `Array.from(${SESSION_ROOT}?.querySelectorAll(":scope > [data-compact-item]") ?? [])`;
                const session13 = await polishWaitFor(h, `${SESSION_DRAWN}.length > 0`, 60000);
                // scrolled to the middle of what is drawn: a reader at the end has the window trimmed as items arrive
                // (compactwindow.ts), which would move the first drawn item whatever the read does
                await h.ev(`(() => { const s = ${SESSION_SCROLL}; if (s) s.scrollTop = Math.round((s.scrollHeight - s.clientHeight) / 2); })()`);
                await polishNap(700);
                await waitDrawn(h, SESSION_SCROLL);
                const FIRST13 = `(() => { const f = ${SESSION_DRAWN}[0]; return f ? { key: f.dataset.compactKey ?? null, text: (f.textContent ?? "").slice(0, 160) } : null; })()`;
                const first13 = await h.ev(FIRST13);
                const drawn13a = await h.ev(`${SESSION_DRAWN}.length`);
                const heap13a = await heapMb(h);
                // 25 turns of a prompt and a reply: 50 lines
                const lines13 = 50;
                let text13 = "";
                const at13 = Date.now();
                for (let i = 0; i < lines13 / 2; i += 1) text13 += turnText(ctx.cwd, at13 + i * 2000, i === lines13 / 2 - 1 ? "H-END" : `H-n${i}`);
                appendFileSync(ctx.sessionFile, text13);
                const shown13 = await polishWaitFor(h, `${SESSION_DRAWN}.at(-1)?.textContent?.includes("APPEND-REPLY-H-END") === true`, 20000);
                await polishNap(700);
                const first13b = await h.ev(FIRST13);
                const drawn13b = await h.ev(`${SESSION_DRAWN}.length`);
                const heap13b = await heapMb(h);
                await h.shot("cdp-shots/rail-transcript-tab-history-live-appended.png");
                rec(
                    "13. Conversation History's detail of a live session (a roster agent holds its transcript) that has more than 2,000 lines: after 50 lines are appended to its file and the last reply is drawn, the first drawn item is the same item (same key, same text) and the drawn items grew by at least 50",
                    history13 && live13 && session13 && first13 != null && drawn13a > 0 && shown13 && first13b?.key === first13.key && first13b?.text === first13.text && drawn13b >= drawn13a + lines13,
                    JSON.stringify({ history13, live13, session13, first13, first13b, drawn13a, drawn13b, shown13, fileLines: ctx.lines, heapMbBefore: heap13a, heapMbAfter: heap13b })
                );

                // 14. a finished stretch's line in the Transcript tab is the one Chat's folded turn draws (workedline.tsx): the
                // time as "Worked for …", the stretch's +N −N after it where it edited a file, no tool count, and the chevron
                // after the text. Two stretches are appended to the file: a Read (no counts) and an Edit (+3 −1)
                await show(h, AGENT);
                await h.ev(`${ASIDE}?.querySelector('[data-rail-tab="transcript"]')?.click()`);
                const reread14 = await polishWaitFor(h, `Number(${SCROLLER}?.dataset.loadedLines ?? 0) > 0 && !!${ROOT}`, 90000);
                // the stream is up and the last read is more than the append interval ago
                await polishNap(4000);
                await h.ev(`(() => { const s = ${SCROLLER}; s.scrollTop = s.scrollHeight; })()`);
                await polishNap(400);
                appendFileSync(ctx.transcript, stretchTurns(ctx.cwd, Date.now(), "WL"));
                const shown14 = await polishWaitFor(h, `Array.from(${ITEMS} ?? []).at(-1)?.textContent?.includes("APPEND-REPLY-WL-edit") === true`, 20000);
                await polishNap(400);
                // the stretch's line of an item: its button's parts, and whether the chevron comes after the text and the counts
                const LINE14 = (fromEnd) => `(() => {
                    const item = Array.from(${ITEMS} ?? []).at(-${fromEnd});
                    const btn = item?.querySelector("[data-fold]");
                    if (!btn) return null;
                    const text = (btn.textContent ?? "").replace(/\\s+/g, " ").trim();
                    const time = btn.querySelector("[data-worked-time]");
                    const counts = btn.querySelector("[data-worked-counts]");
                    const svg = btn.querySelector("svg");
                    const after = (a, b) => !!a && !!b && (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
                    return {
                        text,
                        time: time?.textContent?.trim() ?? null,
                        counts: counts ? (counts.textContent ?? "").replace(/\\s+/g, "") : null,
                        failed: btn.querySelector("[data-worked-failed]") != null,
                        toolCount: /\\b\\d+ tools?\\b/.test(text),
                        chevronLast: after(time, svg) && btn.lastElementChild?.contains(svg) === true && (counts == null || after(counts, svg)),
                        expanded: btn.getAttribute("aria-expanded"),
                    };
                })()`;
                // the Read's stretch is the fifth item from the end (prompt, stretch, reply, prompt, stretch, reply), the Edit's the second
                const read14 = await h.ev(LINE14(5));
                const edit14 = await h.ev(LINE14(2));
                await h.ev(`Array.from(${ITEMS} ?? []).at(-2)?.scrollIntoView({ block: "center" })`);
                await polishNap(500);
                await h.shot("cdp-shots/rail-transcript-tab-worked-line.png");
                rec(
                    "14. a finished stretch's line in the Transcript tab reads as Chat's folded turn does: 'Worked for 4s' with '+3 −1' after it where the stretch edited a file, no counts on the stretch that only read, no tool count, no failed count, and the chevron after the text, folded",
                    reread14 &&
                        shown14 &&
                        edit14?.time === "Worked for 4s" &&
                        edit14.counts === "+3−1" &&
                        !edit14.toolCount &&
                        !edit14.failed &&
                        edit14.chevronLast &&
                        edit14.expanded === "false" &&
                        read14?.time === "Worked for 2s" &&
                        read14.counts === null &&
                        !read14.toolCount &&
                        !read14.failed &&
                        read14.chevronLast &&
                        read14.expanded === "false",
                    JSON.stringify({ reread14, shown14, read14, edit14 })
                );
            } catch (e) {
                rec("the scenario stopped early: a page call failed", false, String(e?.message ?? e));
            }
            return steps;
        },
        async teardown(h, ctx) {
            const step = async (what, fn) => {
                try {
                    await fn();
                } catch (e) {
                    console.error(`rail-transcript-tab teardown: ${what} failed: ${e?.message ?? e}`);
                }
            };
            for (const t of ctx.terminals ?? []) {
                await step("close the terminal", () => waveService(h, "workspace", "CloseTab", [ctx.workspaceId, t.tabId, false]));
            }
            if (ctx.project) {
                // deleteproject leaves the channel createproject made, so that goes too
                await step("remove the project", async () => {
                    await h.rpc("deleteproject", { name: ctx.project });
                    const norm = (p) => (p || "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
                    const channels = (await h.rpc("getchannels", null))?.channels ?? [];
                    for (const c of channels.filter((c) => norm(c.projectpath) === norm(ctx.cwd))) {
                        await h.rpc("deletechannel", { channelid: c.oid });
                    }
                });
            }
            if (ctx.wroteFixture) {
                await step("restore the fixture roster", () =>
                    ctx.prevFixture != null ? writeFileSync(TREE_RAIL_FIXTURE, ctx.prevFixture) : rmSync(TREE_RAIL_FIXTURE, { force: true })
                );
            }
            await step("restore the keys", async () => {
                for (const [k, v] of Object.entries(ctx.prevKeys ?? {})) {
                    await h.ev(v == null ? `localStorage.removeItem(${JSON.stringify(k)})` : `localStorage.setItem(${JSON.stringify(k)}, ${JSON.stringify(v)})`);
                }
            });
            // the session folder under ~/.claude/projects goes before the reload, which rescans
            if (ctx.sessionDir) await step("remove the session folder", () => rmSync(ctx.sessionDir, { recursive: true, force: true }));
            await step("reload onto the restored roster", () => ahReload(h));
            await step("remove the temp dirs", () => {
                rmSync(ctx.base, { recursive: true, force: true });
                rmSync(ctx.cwd, { recursive: true, force: true });
            });
        },
    };
    return [scenario];
}
