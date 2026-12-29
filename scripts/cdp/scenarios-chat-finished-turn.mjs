// chat-finished-turn: a finished Chat turn reads as it did while it ran, its tool lines and short replies in their order over
// the answer, with the files it edited in a card under it (frontend/app/view/agents/chatturnends.ts, chatturnfiles.tsx,
// turnfilecard.ts). From 2026-12-16 to 2026-12-29 such a turn folded into one "Worked for …" line, which left a turn that a
// queued message had cut short with no text at all: step 2 reads that case.
//   file card         [data-chat-turn-files="<n>"] with a row [data-chat-turn-file] a file; past five files the first four,
//                     then -toggle ("N more files"), -rest (the folded rows, while open), -all and -total
// One fixture Claude agent over a real tab, whose transcript (a temp file, with timestamps) holds eight turns. Six earlier
// ones give Chat room to scroll: a short reply, a stretch of tools and an answer each. The third has a compaction in the
// middle of it, and the fifth ends on a tool after a compaction, with no answer. Turn 1 wrote an arc-steps list, read two
// files, ran a test that failed, said where it stood, edited six files and answered. Turn 2 read two files, asked a question
// (answered), searched, said where it stood, ran a command and answered. Nothing runs and nothing is written into
// ~/.claude/projects.
// The fixture's records carry no uuid, on purpose: it is an anchor-less transcript, as Pi, Codex, OpenCode, Agy and an older
// Claude session write them. Step 5 comes back to a turn Chat already opened at (turn 2 stays unread: the window is not the
// focused one), which Chat then names by its key (unreadturns.ts returnsToKeptPlace) and goes back to the kept place
// instead of jumping to the "new turn" rule. Do not add uuids to the records to "fix" it: that would test the other path.
// A surface switch keeps Chat mounted, so step 5 never reads the place Chat kept: step 5b takes the agent's cell to Terminal
// (Chat leaves the page) and back, which mounts it again.
// kit is scenarios.mjs's RT_KIT (polishWaitFor, polishNap, waveService).

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";
import { waitDrawn } from "./drawn.mjs";

const NAME = "chat-finished-turn";
const AGENT_NAME = "finished turn";
const SESSION = "chat-finished-turn";
const WAIT_MS = 15_000;

const EARLIER = 6; // turns before turn 1, to scroll over
const COMPACTED = 3; // the earlier turn with a compaction in the middle of it
const ENDS_ON_TOOL = 5; // the earlier turn that ends on a tool after a compaction, with no answer
const TURN_S = 600; // seconds between the starts of two turns

// what each turn's you-row says: unique among all rows, so a row is found by it
const P = {
    earlier: (n) => `Earlier question ${n}: how does part ${n} of the sync client work?`,
    t1: "Tidy the sync client so a failed upload retries.",
    t2: "Check the queue backoff and tell me the cap you would pick.",
};
const PROMPTS = [...Array.from({ length: EARLIER }, (_, i) => P.earlier(i + 1)), P.t1, P.t2];

// the words the page looks for in a reply (no apostrophes or typography: the page matches them as written)
const TEXT = {
    intro1: "Starting with the upload client and its retry timer.",
    update1: "Update: the retry test fails because the timer is never cleared.",
    answer1: "A failed upload now retries after a delay that doubles each time",
    intro2: "Reading the queue backoff code first.",
    update2: "Update: the cap is read in two places so I will check the callers too.",
    answer2: "I would pick 30 seconds as the cap",
};

const STEPS = ["Read the upload client and its retry timer", "Fix the retry test", "Check the queue and the log"];
const block = (...lines) => ["```arc-steps", ...lines, "```"].join("\n");

// the six files turn 1 edited (two more than the card shows folded), and what its edits counted: the new text's lines added, the old text's removed
const lineCount = (s) => (s === "" ? 0 : s.split("\n").length);
const EDITS = [
    { file: "client.ts", old: "export const retries = 0;\nexport const delay = 0;", next: "export const retries = 5;\nexport const delay = 500;\nexport const factor = 2;\nexport const cap = 30_000;\nexport const jitter = 0.2;" },
    { file: "retry.ts", old: "clearTimeout(timer);", next: "if (timer != null) {\n    clearTimeout(timer);\n    timer = null;\n}" },
    { file: "queue.ts", old: "queue.push(job);\nreturn job;\n// done", next: "queue.push({ job, tries: 0 });\nschedule(job);\nlog.info(job);\nreturn job;\n// done\n// end" },
    { file: "log.ts", old: "", next: "export function info(job) {\n    write(job);\n}\nexport function warn(job) {\n    write(job);\n}\nexport function stamp() {\n    return Date.now();\n}" },
    { file: "delay.ts", old: "wait(delay);", next: "wait(delay * factor);" },
    { file: "notes.md", old: "", next: "# Retries\n\nFive tries, then the job fails." },
];
const CARD_ROWS = 4; // turnfilecard.ts CARD_ROWS: what a card of more than five files shows folded
const ADDS = EDITS.reduce((n, e) => n + lineCount(e.next), 0);
const DELS = EDITS.reduce((n, e) => n + lineCount(e.old), 0);
const WALL_S = 192; // turn 1's answer, in seconds after its you-row

// a turn's clock: o(s) is s seconds after the start of turn n
const turnClock = (dir, base) => (n) => (s) => ({ cwd: dir, ts: new Date(base + (n * TURN_S + s) * 1000).toISOString() });
const fileIn = (dir) => (name) => join(dir, "src", "sync", name);

// a tool call and its result, pushed on `lines`: the call at o(start), the result at o(end)
const pairLines = (lines, id, name, input, result, o, start, end, extra = {}) => {
    lines.push(AC.toolUse(id, name, input, o(start)));
    lines.push(AC.toolResult(id, result, { ...o(end), ...extra }));
};

// the two records Claude writes at a compaction: the boundary, and the summary it goes on from
const compaction = (dir, at) => [
    JSON.stringify({
        type: "system",
        subtype: "compact_boundary",
        timestamp: at.ts,
        cwd: dir,
        sessionId: "arc-verify-agent-session",
        compactMetadata: { trigger: "manual", preTokens: 144000, postTokens: 11000 },
    }),
    JSON.stringify({ ...JSON.parse(AC.userText("1. Primary Request\n- Explain how the sync client works.", at)), isCompactSummary: true }),
];

// The transcript's path
function writeFixture(dir) {
    const base = Date.now() - 3 * 3_600_000;
    const turnAt = turnClock(dir, base);
    const file = fileIn(dir);
    const lines = [];
    const pair = (...args) => pairLines(lines, ...args);

    for (let n = 1; n <= EARLIER; n++) {
        const o = turnAt(n);
        lines.push(AC.userText(P.earlier(n), o(0)));
        lines.push(AC.assistantText(`Reading part ${n} first.`, o(3)));
        pair(`toolu_e${n}a`, "Read", { file_path: file(`part${n}.ts`) }, `contents of part ${n}`, o, 5, 6);
        pair(`toolu_e${n}b`, "Grep", { pattern: `part${n}`, path: dir }, `src/sync/part${n}.ts:3:export const part${n} = 1;`, o, 8, 9);
        if (n === ENDS_ON_TOOL) {
            // a compaction, one more tool and nothing else: no answer
            lines.push(...compaction(dir, o(20)));
            pair(`toolu_e${n}c`, "Read", { file_path: file(`more${n}.ts`) }, `contents of more ${n}`, o, 27, 28);
            continue;
        }
        if (n === COMPACTED) {
            lines.push(...compaction(dir, o(20)));
            lines.push(AC.assistantText(`Back after the compaction, on part ${n}.`, o(25)));
            pair(`toolu_e${n}c`, "Read", { file_path: file(`more${n}.ts`) }, `contents of more ${n}`, o, 27, 28);
        }
        lines.push(
            AC.assistantText(
                `Part ${n} keeps its state in one queue. A failed upload goes back on the queue with a delay, and the delay doubles each time.\n\nThe client logs each attempt with the delay it chose, so the log tells you when a file gave up.\n\nNothing outside the sync folder reads the queue, so a change there stays local.`,
                o(40)
            )
        );
    }

    // turn 1: a step list, two reads and a failed test, an update, six edits, the answer with the list ticked
    const t1 = turnAt(EARLIER + 1);
    lines.push(AC.userText(P.t1, t1(0)));
    lines.push(AC.assistantText(`${TEXT.intro1}\n\n${block(`[>] ${STEPS[0]}`, `[ ] ${STEPS[1]}`, `[ ] ${STEPS[2]}`)}`, t1(4)));
    pair("toolu_cw_r1", "Read", { file_path: file("client.ts") }, "export const retries = 0;", t1, 8, 9);
    pair("toolu_cw_r2", "Read", { file_path: file("retry.ts") }, "clearTimeout(timer);", t1, 14, 16);
    // a failed command's result starts "Exit code N", as Claude Code writes it: anything else reads as a command that never ran
    pair("toolu_cw_test", "Bash", { command: "npm test", description: "Run the tests" }, "Exit code 1\nFAIL retry.test.ts\n  the timer was never cleared", t1, 30, 41, { isError: true });
    lines.push(AC.assistantText(TEXT.update1, t1(70)));
    EDITS.forEach((e, i) => {
        const start = 80 + i * 20;
        if (e.old === "") {
            pair(`toolu_cw_e${i}`, "Write", { file_path: file(e.file), content: e.next }, `File created at ${file(e.file)}`, t1, start, start + 1);
        } else {
            pair(`toolu_cw_e${i}`, "Edit", { file_path: file(e.file), old_string: e.old, new_string: e.next }, `The file ${file(e.file)} has been updated.`, t1, start, start + 1);
        }
    });
    lines.push(
        AC.assistantText(
            `${block(`[x] ${STEPS[0]}`, `[x] ${STEPS[1]}`, `[x] ${STEPS[2]}`)}\n\n${TEXT.answer1}, up to 30 seconds, and the log says which attempt it was.`,
            t1(WALL_S)
        )
    );

    // turn 2: two reads, a question you answered, a search and a read, an update, a command, the answer
    const t2 = turnAt(EARLIER + 2);
    const ASK = {
        question: "What is the longest the retry should wait?",
        header: "Cap",
        multiSelect: false,
        options: [
            { label: "30 seconds", description: "A file gives up within a minute or two" },
            { label: "2 minutes", description: "A flaky network gets more time" },
        ],
    };
    lines.push(AC.userText(P.t2, t2(0)));
    lines.push(AC.assistantText(TEXT.intro2, t2(5)));
    pair("toolu_cw2_r1", "Read", { file_path: file("queue.ts") }, "queue.push(job);", t2, 10, 11);
    pair("toolu_cw2_r2", "Read", { file_path: file("retry.ts") }, "clearTimeout(timer);", t2, 14, 15);
    lines.push(AC.toolUse("toolu_cw2_ask", "AskUserQuestion", { questions: [ASK] }, t2(30)));
    lines.push(
        AC.toolResult("toolu_cw2_ask", `User has answered your questions: "${ASK.question}"="30 seconds". You can now continue with the user's answers in mind.`, {
            toolUseResult: { questions: [ASK], answers: { [ASK.question]: "30 seconds" } },
            ...t2(75),
        })
    );
    pair("toolu_cw2_g1", "Grep", { pattern: "backoff", path: dir }, "src/sync/retry.ts:9:const backoff = 2;", t2, 80, 81);
    pair("toolu_cw2_r3", "Read", { file_path: file("client.ts") }, "export const retries = 0;", t2, 84, 85);
    lines.push(AC.assistantText(TEXT.update2, t2(100)));
    pair("toolu_cw2_b1", "Bash", { command: "node scripts/backoff-check.mjs", description: "Check the backoff" }, "cap 30000", t2, 110, 118);
    lines.push(AC.assistantText(`${TEXT.answer2}: a file that has not gone through in 30 seconds is not going through on a flaky link either.`, t2(150)));
    return AC.writeTranscript(dir, SESSION, lines);
}

const layerOf = (id) => `document.querySelector('[data-agent-chat="${id}"]')`;

// the helpers every page expression below starts with: a turn is the rows from its you-row up to the next turn's
const lib = (id) => `
    const layer = ${layerOf(id)};
    const scroller = layer?.querySelector("[data-chat-scroller]");
    const P = ${JSON.stringify({ t1: P.t1, t2: P.t2, e: P.earlier(COMPACTED), cut: P.earlier(ENDS_ON_TOOL) })};
    const PROMPTS = ${JSON.stringify(PROMPTS)};
    const TEXT = ${JSON.stringify(TEXT)};
    const flat = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();
    const shown = (el) => el != null && el.getClientRects().length > 0;
    const rowsNow = () => [...(layer?.querySelectorAll("[data-chat-conversation] > [data-chat-item]") ?? [])];
    const turnOf = (prompt) => {
        const rows = rowsNow();
        const at = rows.findIndex((r) => r.textContent.includes(prompt));
        if (at < 0) return null;
        let end = rows.length;
        for (let i = at + 1; i < rows.length; i++) {
            if (PROMPTS.some((p) => rows[i].textContent.includes(p))) {
                end = i;
                break;
            }
        }
        return { you: rows[at], rows: rows.slice(at + 1, end) };
    };
    const within = (t, sel) => (t?.rows ?? []).flatMap((r) => [...r.querySelectorAll(sel)]);
    const proseOf = (t, text) => within(t, "[data-chat-prose]").find((p) => p.textContent.includes(text)) ?? null;
    const agentRow = (t) => (t?.rows ?? []).find((r) => r.querySelector("[data-chat-agent]")) ?? null;
    const follows = (a, b) => a != null && b != null && (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
`;
// an expression that runs `body` (a function body that returns) with the helpers above
const page = (id, body) => `(() => { ${lib(id)} ${body} })()`;

export default function (kit) {
    const { polishWaitFor, polishNap } = kit;
    const { makeTab, closeTabs } = AC.tabFixtures(kit);

    const roster = (ctx, state) => [
        {
            id: ctx.id,
            name: AGENT_NAME,
            project: "fx-chat-finished-turn",
            task: "",
            state,
            ...(state === "working" ? { activity: "Checking", activeMs: 60_000 } : {}),
            ...(state === "idle" ? { idleSince: Date.now() - 30_000 } : {}),
            agent: "claude",
            model: "opus",
            blockId: ctx.blockId,
            transcriptPath: ctx.path,
        },
    ];

    return [
        {
            name: NAME,
            surface: "agent",
            async arrange(h) {
                const ctx = { dir: mkdtempSync(join(tmpdir(), "verify-chat-finished-turn-")) };
                try {
                    ctx.path = writeFixture(ctx.dir);
                    await h.goto("agent");
                    const { tabId, blockId } = await makeTab(h, ctx, { label: AGENT_NAME });
                    ctx.id = tabId;
                    ctx.blockId = blockId;
                    await AC.setRoster(h, roster(ctx, "idle"));
                    // Chat, not the terminal, in the agent's centre
                    await AC.agentPage(h, `const M = await mod("app/view/agents/chatmodestore.ts"); M.setChatMode(${JSON.stringify(tabId)}, "chat"); return true;`);
                    await AC.focusAgent(h, tabId);
                } catch (e) {
                    ctx.arrangeError = String(e?.message ?? e);
                }
                return ctx;
            },
            async assert(h, ctx) {
                const steps = [];
                const rec = (step, ok, detail) => steps.push({ step, ok: ok === true, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
                if (ctx.arrangeError != null) {
                    rec(`${NAME}: arrange`, false, ctx.arrangeError);
                    return steps;
                }
                const id = ctx.id;
                const ev = (body) => h.ev(page(id, body));
                const until = (body, ms = WAIT_MS) => polishWaitFor(h, page(id, body), ms);
                const run = async (name, fn) => {
                    try {
                        await fn(name);
                    } catch (e) {
                        rec(name, false, `the step threw: ${String(e?.message ?? e)}`);
                    }
                };
                // a turn's row brought to the middle of the view
                const scrollTo = (prompt) =>
                    ev(`const t = turnOf(${JSON.stringify(prompt)}); const row = agentRow(t) ?? t?.rows[0]; row?.scrollIntoView({ block: "center" }); return !!row;`);
                // the surface left and come back to: away to another one, then the agent's own
                const awayAndBack = async () => {
                    await AC.agentPage(h, `globalStore.set(agentsModel().surfaceAtom, "usage"); return true;`);
                    await polishNap(800);
                    await AC.focusAgent(h, id);
                    await until(`return rowsNow().length >= 10;`);
                    await polishNap(2_000);
                    // the place a ResizeObserver puts back when the surface shows again comes with a drawn frame: the steps read the
                    // scroller once the page has drawn and its scrollTop holds still
                    await waitDrawn(h, layerOf(id), page(id, `return scroller?.scrollTop ?? null;`));
                };
                // what a turn draws, in order: its replies (by the first words found in TEXT), its step list, its stretches of tools
                const readTurn = (prompt) =>
                    ev(`
                        const t = turnOf(${JSON.stringify(prompt)});
                        if (t == null) return { found: false };
                        const labelOf = (el) =>
                            el.matches("[data-chat-steps]") ? "steps"
                            : el.matches("[data-chat-work]") ? "work"
                            : el.matches("[data-chat-askcard]") ? "ask"
                            : Object.keys(TEXT).find((k) => el.textContent.includes(TEXT[k])) ?? "prose";
                        const parts = within(t, "[data-chat-prose], [data-chat-steps], [data-chat-work], [data-chat-askcard]");
                        return {
                            found: true,
                            order: parts.filter(shown).map(labelOf),
                            hidden: parts.filter((el) => !shown(el)).length,
                            hiddenRows: t.rows.filter((r) => !shown(r)).length,
                            workLines: within(t, "[data-chat-work] [data-fold]").filter(shown).map(flat),
                            stepStates: within(t, "[data-chat-steps] [data-chat-step]").map((x) => x.getAttribute("data-chat-step")),
                            worked: t.rows.some((r) => /Worked for/.test(r.textContent)),
                            cards: within(t, "[data-chat-turn-files]").length,
                        };`);
                const TURN1 = ["intro1", "steps", "work", "update1", "work", "answer1"];
                const TURN2 = ["intro2", "work", "ask", "work", "update2", "work", "answer2"];
                const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

                await run("1. a finished turn reads in full", async (name) => {
                    await until(`return turnOf(P.t1) != null && turnOf(P.t2) != null;`);
                    await scrollTo(P.t1);
                    await polishNap(700);
                    const s = await readTurn(P.t1);
                    await h.shot("cdp-shots/chat-finished-turn-1-in-full.png");
                    rec(
                        `${name}: with the agent idle, the turn draws its first reply with the step list in it (all ticked), its stretch of tools, the update, the stretch of edits and the answer, in that order, nothing of it hidden and no "Worked for" line`,
                        s.found && same(s.order, TURN1) && s.hidden === 0 && s.hiddenRows === 0 && !s.worked && same(s.stepStates, ["done", "done", "done"]) && s.cards === 1,
                        s
                    );
                });

                await run("2. a turn that ends on a tool keeps its text", async (name) => {
                    await scrollTo(P.earlier(ENDS_ON_TOOL));
                    await polishNap(500);
                    const s = await readTurn(P.earlier(ENDS_ON_TOOL));
                    await h.shot("cdp-shots/chat-finished-turn-2-ends-on-a-tool.png");
                    rec(
                        `${name}: a turn cut short after a tool, with no answer, still draws its reply, its stretch, the compaction divider and the stretch after it, nothing hidden and no "Worked for" line`,
                        s.found && same(s.order, ["prose", "work", "work"]) && s.hidden === 0 && s.hiddenRows === 0 && !s.worked && s.cards === 0,
                        s
                    );
                });

                await run("3. file card", async (name) => {
                    await scrollTo(P.t1);
                    await polishNap(500);
                    // looked for in the whole Chat, not in the turn's rows: it is under the turn's last agent item, and
                    // the one finished turn that edited anything is this one
                    const readCard = () => ev(`
                        const all = [...layer.querySelectorAll("[data-chat-turn-files]")];
                        const card = all[0] ?? null;
                        const cs = card ? getComputedStyle(card) : null;
                        const rows = [...(card?.querySelectorAll("[data-chat-turn-file]") ?? [])];
                        const toggle = card?.querySelector("[data-chat-turn-files-toggle]") ?? null;
                        return {
                            cards: all.length,
                            n: card?.getAttribute("data-chat-turn-files") ?? null,
                            borders: cs ? ["Top", "Right", "Bottom", "Left"].map((side) => parseFloat(cs["border" + side + "Width"])) : null,
                            rows: rows.map((r) => (r.getAttribute("data-chat-turn-file") ?? "").split(/[\\\\/]/).pop()),
                            buttons: rows.every((r) => r.tagName === "BUTTON"),
                            named: rows.filter((r) => r.querySelector("[data-chat-turn-file-name]") != null).length,
                            counts: rows.filter((r) => r.querySelector("[data-chat-turn-files-counts]") != null).length,
                            toggle: flat(toggle),
                            expanded: toggle?.getAttribute("aria-expanded") ?? null,
                            openDiff: card?.querySelector("[data-chat-turn-files-all]")?.tagName === "BUTTON",
                            total: flat(card?.querySelector("[data-chat-turn-files-total]")),
                            below: follows(proseOf(turnOf(P.t1), TEXT.answer1), card) && follows(card, turnOf(P.t2)?.you),
                            shown: shown(card),
                        };`);
                    const names = EDITS.map((e) => e.file);
                    const boxed = (s) => s.borders != null && s.borders.every((b) => b > 0);
                    const s = await readCard();
                    await h.shot("cdp-shots/chat-finished-turn-3-file-card.png");
                    rec(
                        `${name}: one bordered card under the first turn's answer, one only in the whole Chat; it shows the first ${CARD_ROWS} of the ${EDITS.length} files as rows with a name and counts, then a closed "${EDITS.length - CARD_ROWS} more files", Open Diff and the total +${ADDS} −${DELS}`,
                        s.cards === 1 && s.n === String(EDITS.length) && s.shown && s.below && boxed(s) && s.buttons &&
                            JSON.stringify(s.rows) === JSON.stringify(names.slice(0, CARD_ROWS)) && s.named === CARD_ROWS && s.counts === CARD_ROWS &&
                            s.toggle === `${EDITS.length - CARD_ROWS} more files` && s.expanded === "false" && s.openDiff &&
                            new RegExp(`^\\+${ADDS}\\s*[−-]${DELS}$`).test(s.total ?? ""),
                        s
                    );
                    // the toggle opens the rows of the rest
                    await ev(`layer.querySelector("[data-chat-turn-files-toggle]")?.click(); return true;`);
                    await until(`return layer != null && [...layer.querySelectorAll("[data-chat-turn-file]")].filter(shown).length === ${EDITS.length};`);
                    await polishNap(500);
                    await scrollTo(P.t1);
                    await polishNap(500);
                    const open = await readCard();
                    await h.shot("cdp-shots/chat-finished-turn-3-file-card-open.png");
                    rec(
                        `${name}: "more files" opens the rest in the same card: ${EDITS.length} rows in the order edited, each with a name and counts, over Show fewer`,
                        JSON.stringify(open.rows) === JSON.stringify(names) && open.named === EDITS.length && open.counts === EDITS.length &&
                            open.toggle === "Show fewer" && open.expanded === "true" && boxed(open),
                        open
                    );
                    // folded again for the steps that follow
                    await ev(`layer.querySelector("[data-chat-turn-files-toggle]")?.click(); return true;`);
                    await until(`return layer != null && layer.querySelector("[data-chat-turn-files-rest]") == null;`);
                });

                await run("4. the turn reads the same live and over", async (name) => {
                    const tasks = (list) =>
                        AC.agentPage(h, `const S = await mod("app/view/agents/subagentsstore.ts"); globalStore.set(S.backgroundTasksByIdAtom, (m) => ({ ...m, [${JSON.stringify(id)}]: ${JSON.stringify(list)} })); return true;`);
                    let live, background, over;
                    try {
                        await AC.setRoster(h, roster(ctx, "working"));
                        await scrollTo(P.t2);
                        await polishNap(1_200);
                        live = await readTurn(P.t2);
                        await h.shot("cdp-shots/chat-finished-turn-4-live.png");
                        await tasks([{ toolUseId: "toolu_ft_bg", label: "Run the browser tests", command: "npm run e2e", status: "running" }]);
                        await AC.setRoster(h, roster(ctx, "idle"));
                        await polishNap(1_200);
                        background = await readTurn(P.t2);
                    } finally {
                        await tasks([]);
                        await AC.setRoster(h, roster(ctx, "idle"));
                    }
                    await polishNap(1_200);
                    over = await readTurn(P.t2);
                    await h.shot("cdp-shots/chat-finished-turn-4-over.png");
                    const whole = (s) => s.found && same(s.order, TURN2) && s.hidden === 0 && !s.worked;
                    rec(
                        `${name}: turn 2 draws its replies, its three stretches, the answered question and its answer in the same order while the agent works, while only a background command still runs, and once it is idle`,
                        whole(live) && whole(background) && whole(over),
                        { live, background, over }
                    );
                });

                // steps 5 and 5b: the turn with the compaction (P.e) at the top of the view, a few px into its first row (its
                // first agent row 8 px above the view's top), and what is at the top of the view then
                const putCompactedAtTop = () =>
                    ev(`const t = turnOf(P.e); const row = agentRow(t) ?? t.rows[0]; const sr = scroller.getBoundingClientRect(); scroller.scrollTop += row.getBoundingClientRect().top - sr.top + 8; scroller.dispatchEvent(new Event("scroll")); return true;`);
                const readTop = () =>
                    ev(`
                        const sr = scroller.getBoundingClientRect();
                        const rows = rowsNow();
                        const top = rows.find((r) => r.getBoundingClientRect().bottom > sr.top + 2) ?? null;
                        const t = turnOf(P.e);
                        // the "N new turns" rule drawn in the layer: its number, or null with none (a diagnostic only)
                        const ruleAt = layer?.querySelector("[data-chat-unread-rule]");
                        return {
                            rule: ruleAt != null ? Number(ruleAt.getAttribute("data-chat-unread-rule")) : null,
                            key: top?.getAttribute("data-chat-item") ?? null,
                            offset: top != null ? Math.round(top.getBoundingClientRect().top - sr.top) : null,
                            scrollTop: Math.round(scroller.scrollTop),
                            height: scroller.scrollHeight,
                            client: scroller.clientHeight,
                            turnRows: t?.rows.length ?? null,
                        };`);
                // where a row sits under the view's top, by its data-chat-item key (null when it is not drawn)
                const offsetOf = (key) =>
                    ev(`
                        const sr = scroller.getBoundingClientRect();
                        const row = rowsNow().find((r) => r.getAttribute("data-chat-item") === ${JSON.stringify(key)});
                        return row == null ? null : Math.round(row.getBoundingClientRect().top - sr.top);`);

                await run("5. place kept across a surface switch", async (name) => {
                    await putCompactedAtTop();
                    await polishNap(800);
                    const before = await readTop();
                    await h.shot("cdp-shots/chat-finished-turn-5-place-before.png");
                    await awayAndBack();
                    const after = await readTop();
                    const offset = await offsetOf(before.key);
                    await h.shot("cdp-shots/chat-finished-turn-5-place-after.png");
                    rec(
                        `${name}: with a turn that holds a compaction scrolled to the top of the view, going to another surface and back keeps the same row at the top at the same offset (within 2 px)`,
                        before.key != null && before.scrollTop > 0 && after.key === before.key && offset != null && Math.abs(offset - before.offset) <= 2,
                        { before, after, offset }
                    );
                });

                await run("5b. place kept when Chat mounts again", async (name) => {
                    // a surface switch (step 5) keeps Chat mounted, so it never reads the place it kept. Terminal takes Chat out of
                    // the page (its layer fades out and is dropped), and back to Chat it mounts again and restores the place
                    // (transcriptPlace)
                    const setMode = (mode) =>
                        AC.agentPage(h, `const M = await mod("app/view/agents/chatmodestore.ts"); M.setChatMode(${JSON.stringify(id)}, ${JSON.stringify(mode)}); return true;`);
                    let before = null;
                    let gone = false;
                    try {
                        await putCompactedAtTop();
                        await polishNap(800);
                        before = await readTop();
                        await h.shot("cdp-shots/chat-finished-turn-5b-place-before.png");
                        await setMode("terminal");
                        gone = await polishWaitFor(h, `!${layerOf(id)}`, WAIT_MS);
                        await polishNap(500);
                    } finally {
                        // the cell is left in Chat, however the step went
                        await setMode("chat");
                    }
                    const back = await until(`return rowsNow().length >= 10;`);
                    await polishNap(2_000);
                    const after = await readTop();
                    const offset = before?.key != null ? await offsetOf(before.key) : null;
                    await h.shot("cdp-shots/chat-finished-turn-5b-place-after.png");
                    rec(
                        `${name}: with that turn at the top of the view, taking the agent's cell to Terminal (Chat leaves the page) and back to Chat puts the same row at the top at the same offset (within 2 px)`,
                        gone && back && before?.key != null && before.scrollTop > 0 && after.key === before.key && offset != null && Math.abs(offset - before.offset) <= 2,
                        { gone, back, before, after, offset }
                    );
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
                await step("restore the roster", () => AC.restoreRoster(h));
                await step("drop the focus", () => AC.agentPage(h, `globalStore.set(agentsModel().focusIdAtom, undefined); return true;`));
                await step("close the fixture tab", () => closeTabs(h, ctx));
                await step("remove the fixture transcript", () => rmSync(ctx.dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 }));
                await step("go home", () => h.goto("cockpit"));
            },
        },
    ];
}
