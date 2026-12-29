// chat-calm-work: a finished Chat turn folds into one "Worked for …" line and its final answer, the files it edited in a
// card under it (docs/superpowers/specs/2026-12-16-chat-calm-work-design.md, plan 2026-12-16-chat-calm-work.md). It is
// written against the plan's DOM contract, not against the components:
//   the line          button[data-chat-turn-fold="<fold key>"][aria-expanded] holding [data-worked-time],
//                     [data-worked-counts] and [data-worked-failed]; never inside [data-chat-work]
//   folded members    [data-chat-folded="<fold key>"]: every folded part wrapper and row; no client rects while its fold is
//                     closed, drawn when it is open. A member in motion has an inline `height`; one that waits to be drawn
//                     (a long fold opening, steps 10 and 11) has no client rects; at rest, open, it has no inline `height`,
//                     `margin-top`, `opacity`, `overflow` or `display` (2026-12-16-chat-fold-follow-ups-design.md, DOM contract)
//   last row          a turn's last agent row with nothing drawn under it (no board, canvas peek or file card) is a folded row
//                     itself: the [data-chat-item] row carries `data-chat-folded` (same spec, decision 1)
//   lifted steps      [data-chat-fold-steps="<fold key>"] holding the usual [data-chat-steps] list, just above the line
//   file card         [data-chat-turn-files="<n>"] with a row [data-chat-turn-file] a file; past five files the first four,
//                     then -toggle ("N more files"), -rest (the folded rows, while open), -all and -total
// One fixture Claude agent over a real tab, whose transcript (a temp file, with timestamps) holds nine turns. Six earlier
// ones give Chat room to scroll, a short reply, a stretch of tools and an answer each, except three. The third has a
// compaction in the middle of it, so a whole row (its divider) folds. The fourth is long: 24 rounds of a reply (two short
// paragraphs) and one Read, then its answer, with no edit, so its fold has 48 members (step 10). The fifth ends on a tool
// after a compaction: no text after the divider, no answer, no edit, so its last agent row holds nothing but folded work
// (step 9). Turn 1 wrote an arc-steps list, read two files, ran a test that failed, said where it stood, edited six files
// and answered: its wall clock is 3m 12s. Turn 2 read two files, asked a question (answered), searched, said where it stood,
// ran a command and answered: the ask card splits it into two folds. The agent is idle for the first four steps (every turn
// finished), working for the next (turn 2 is under way) and idle again after it (the turn ends). Step 5b ends turn 2 while a
// background command still runs: it stays open, and folds once the only task left is one that watches. Step 11 then appends a ninth
// turn as long as the fourth. The transcript stays under FILL_LINES (300, transcriptviewcache.ts), that turn included: a
// longer one would not be drawn whole. Nothing runs and nothing is written into ~/.claude/projects.
// The fixture's records carry no uuid, on purpose: it is an anchor-less transcript, as Pi, Codex, OpenCode, Agy and an older
// Claude session write them. Step 8 comes back to a turn Chat already opened at (turn 2 stays unread: the window is not the
// focused one), which Chat then names by its key (unreadturns.ts returnsToKeptPlace) and goes back to the kept place
// instead of jumping to the "new turn" rule. Do not add uuids to the records to "fix" it: that would test the other path.
// A surface switch keeps Chat mounted, so step 8 never reads the place Chat kept: step 8b takes the agent's cell to Terminal
// (Chat leaves the page) and back, which mounts it again over the same folded turn (place-over-folds spec, decisions 3 and 4).
// Steps 9 to 11 are the fold follow-ups (2026-12-16-chat-fold-follow-ups-design.md). Step 9 reads turn 5, whose last agent row
// folds whole with its gap: the next turn's row stands 16 px under the row holding the line, and a press opens and shuts it.
// Steps 10 and 11 press the line of a long turn (48 members) and read every frame of it opening: the members near the view
// spring (each with an inline height) while the rest wait undrawn, and are drawn at once, out of sight, when the last spring
// is over. Step 10 puts the line near the top of the view, with Chat above its end, and the line must not move; step 11 presses
// the line of a turn appended at the end, with Chat following its end, and the answer must not move.
// kit is scenarios.mjs's RT_KIT (polishWaitFor, polishNap, waveService).

import { appendFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";
import { waitDrawn } from "./drawn.mjs";

const NAME = "chat-calm-work";
const AGENT_NAME = "calm work";
const SESSION = "chat-calm-work";
const WAIT_MS = 15_000;

const EARLIER = 6; // turns before turn 1, to scroll over
const COMPACTED = 3; // the earlier turn with a compaction in the middle of it
const LONG = 4; // the earlier turn that is long (step 10)
const ENDS_ON_TOOL = 5; // the earlier turn that ends on a tool after a compaction, with no answer (step 9)
const OPENS_LONG = 2; // the earlier turn whose first reply is a long answer, before any tool (step 12)
const ROUNDS = 24; // rounds in a long turn: a reply and a Read each, so its fold has two members a round
const LONG_LINES = 2 + 3 * ROUNDS; // a long turn's records: your message, a reply and a Read pair a round, the answer
const LONG_S = 10 + ROUNDS * 20; // a long turn's answer, in seconds after its start: inside its TURN_S slot
const TURN_S = 600; // seconds between the starts of two turns
const FILL_LINES = 300; // transcriptviewcache.ts FILL_LINES: what Chat draws once it has filled its window

// what each turn's you-row says: unique among all rows, so a row is found by it
const P = {
    earlier: (n) => `Earlier question ${n}: how does part ${n} of the sync client work?`,
    t1: "Tidy the sync client so a failed upload retries.",
    t2: "Check the queue backoff and tell me the cap you would pick.",
    // step 11's turn, appended while the agent is idle
    long: "List every retry the sync client makes, one round at a time.",
};
const PROMPTS = [...Array.from({ length: EARLIER }, (_, i) => P.earlier(i + 1)), P.t1, P.t2, P.long];

// the words the page looks for in a reply (no apostrophes or typography: the page matches them as written)
const TEXT = {
    openingLong: "The short answer first: a failed upload is never lost",
    intro1: "Starting with the upload client and its retry timer.",
    update1: "Update: the retry test fails because the timer is never cleared.",
    answer1: "A failed upload now retries after a delay that doubles each time",
    intro2: "Reading the queue backoff code first.",
    update2: "Update: the cap is read in two places so I will check the callers too.",
    answer2: "I would pick 30 seconds as the cap",
    // the answers of the two long turns (the fourth earlier one, and step 11's)
    answerLong4: "Turn four is done: the delay doubles up to its cap and every attempt is logged",
    answerLong9: "The long turn is done: the queue keeps its order and each file is retried in turn",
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
const WALL_S = 192; // turn 1's wall clock: its you-row to its answer, "Worked for 3m 12s"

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

// A finished long turn (LONG_LINES records): ROUNDS rounds of a reply of two short paragraphs and one Read, then the answer. It
// edits nothing and ends LONG_S seconds after its start, inside its TURN_S slot, so its fold holds two members a round. `id`
// keeps the tool ids of two long turns apart.
function longTurnLines(dir, o, prompt, id, answer) {
    const file = fileIn(dir);
    const lines = [AC.userText(prompt, o(0))];
    for (let r = 1; r <= ROUNDS; r++) {
        const at = 10 + (r - 1) * 20;
        lines.push(
            AC.assistantText(
                `Round ${r}: reading the retry path for batch ${r} before I change anything, so I know where its delay is chosen.\n\nThe next file in the sync folder should show where the cap is applied.`,
                o(at)
            )
        );
        pairLines(lines, `toolu_${id}_${r}`, "Read", { file_path: file(`${id}-${r}.ts`) }, `contents of ${id} ${r}`, o, at + 4, at + 5);
    }
    lines.push(AC.assistantText(answer, o(LONG_S)));
    return lines;
}

// The transcript's path and the base its turn clocks run from (step 11 appends a turn on the same clock)
function writeFixture(dir) {
    const base = Date.now() - 3 * 3_600_000;
    const turnAt = turnClock(dir, base);
    const file = fileIn(dir);
    const lines = [];
    const pair = (...args) => pairLines(lines, ...args);

    for (let n = 1; n <= EARLIER; n++) {
        const o = turnAt(n);
        if (n === LONG) {
            lines.push(...longTurnLines(dir, o, P.earlier(n), `l${n}`, TEXT.answerLong4));
            continue;
        }
        lines.push(AC.userText(P.earlier(n), o(0)));
        const opening = `${TEXT.openingLong}. ${"It goes back on the queue and is tried again after a delay. ".repeat(8)}`;
        lines.push(AC.assistantText(n === OPENS_LONG ? opening : `Reading part ${n} first.`, o(3)));
        pair(`toolu_e${n}a`, "Read", { file_path: file(`part${n}.ts`) }, `contents of part ${n}`, o, 5, 6);
        pair(`toolu_e${n}b`, "Grep", { pattern: `part${n}`, path: dir }, `src/sync/part${n}.ts:3:export const part${n} = 1;`, o, 8, 9);
        if (n === ENDS_ON_TOOL) {
            // a compaction, one more tool and nothing else: no text after the divider and no answer, so the turn's last agent row
            // holds only work, and nothing is drawn under it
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
    // step 11 appends a turn: the whole transcript, that turn included, must stay inside the window Chat fills
    if (lines.length + LONG_LINES >= FILL_LINES) {
        throw new Error(`the fixture holds ${lines.length} records and step 11 adds ${LONG_LINES}: over FILL_LINES (${FILL_LINES}), so the earliest turns would not be drawn`);
    }
    return { path: AC.writeTranscript(dir, SESSION, lines), base };
}

const layerOf = (id) => `document.querySelector('[data-agent-chat="${id}"]')`;

// the helpers every page expression below starts with: a turn is the rows from its you-row up to the next turn's
const lib = (id) => `
    const layer = ${layerOf(id)};
    const scroller = layer?.querySelector("[data-chat-scroller]");
    const P = ${JSON.stringify({ t1: P.t1, t2: P.t2, e: P.earlier(COMPACTED) })};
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
    const agentRows = (t) => (t?.rows ?? []).filter((r) => r.querySelector("[data-chat-agent]"));
    const follows = (a, b) => a != null && b != null && (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
`;
// an expression that runs `body` (a function body that returns) with the helpers above
const page = (id, body) => `(() => { ${lib(id)} ${body} })()`;
// the same for a body that awaits: its promise is what the expression evaluates to
const pageAsync = (id, body) => `(async () => { ${lib(id)} ${body} })()`;

// The page side of steps 10 and 11: presses the first fold line of the turn that opens with `prompt` and reads its members
// (the [data-chat-folded] of the turn) in every frame until all are drawn and at rest, each frame read after its paint (an
// animation frame, then a macrotask). `answerText` finds the turn's answer. Returns what the checks read: the first sample
// (how many members move, with an inline height, and how many other ones are drawn), how far the line's top and the answer's
// bottom drifted from where they stood at the press, where each member that waited was in the view in the first frame that drew
// it, the end state and a short trace. `found: false` says what was missing.
const OPEN_LIMIT_MS = 8_000;
const openingBody = (prompt, answerText) => `
    const t = turnOf(${JSON.stringify(prompt)});
    const line = within(t, "[data-chat-turn-fold]")[0] ?? null;
    const members = within(t, "[data-chat-folded]");
    const answer = proseOf(t, ${JSON.stringify(answerText)});
    if (t == null || line == null || answer == null || members.length < 2) {
        return { found: false, turn: t != null, line: line != null, answer: answer != null, members: members.length };
    }
    const AT_REST = ["height", "margin-top", "opacity", "overflow", "display"];
    const atRest = (m) => AT_REST.every((p) => m.style.getPropertyValue(p) === "");
    // one frame, read after its paint; a page that draws no frame for a second is read anyway
    const frame = () =>
        new Promise((resolve) => {
            const stalled = setTimeout(resolve, 1000);
            requestAnimationFrame(() =>
                setTimeout(() => {
                    clearTimeout(stalled);
                    resolve();
                }, 0)
            );
        });
    const lineTop = () => line.getBoundingClientRect().top;
    const answerBottom = () => answer.getBoundingClientRect().bottom;
    const before = { line: lineTop(), answer: answerBottom() };
    const samples = [];
    const drift = { line: 0, answer: 0 };
    // the members with no client rects in the first sample, and each one's box against the view in the first sample that drew it
    let waiting = [];
    const released = new Map();
    let done = false;
    let late = 0;
    const t0 = performance.now();
    line.click();
    while (performance.now() - t0 < ${OPEN_LIMIT_MS}) {
        await frame();
        // the press has not reached a frame yet: its samples start with the first frame of the open fold
        if (line.getAttribute("aria-expanded") !== "true") {
            if (samples.length === 0 && ++late < 30) continue;
            break;
        }
        const at = Math.round(performance.now() - t0);
        const sr = scroller.getBoundingClientRect();
        const drawn = members.map(shown);
        const moving = members.map((m) => m.style.height !== "");
        drift.line = Math.max(drift.line, Math.abs(lineTop() - before.line));
        drift.answer = Math.max(drift.answer, Math.abs(answerBottom() - before.answer));
        if (samples.length === 0) {
            waiting = members.map((_, i) => i).filter((i) => !drawn[i]);
        }
        for (const i of waiting) {
            if (drawn[i] && !released.has(i)) {
                const b = members[i].getBoundingClientRect();
                released.set(i, { at, belowBottom: b.top - sr.bottom, aboveTop: b.bottom - sr.top });
            }
        }
        samples.push({
            at,
            drawn: drawn.filter(Boolean).length,
            moving: moving.filter(Boolean).length,
            otherShown: members.filter((_, i) => drawn[i] && !moving[i]).length,
            lastMoving: moving[members.length - 1],
            firstDrawn: drawn[0],
        });
        if (members.every((m, i) => drawn[i] && atRest(m))) {
            done = true;
            break;
        }
    }
    const sr = scroller.getBoundingClientRect();
    const freed = [...released.values()];
    const round = (n) => Math.round(n * 10) / 10;
    return {
        found: true,
        members: members.length,
        expanded: line.getAttribute("aria-expanded"),
        first: samples[0] ?? null,
        waiting: waiting.length,
        released: freed.length === 0 ? null : {
            drawn: freed.length,
            of: waiting.length,
            firstAt: Math.min(...freed.map((f) => f.at)),
            lastAt: Math.max(...freed.map((f) => f.at)),
            belowBottom: round(Math.min(...freed.map((f) => f.belowBottom))),
            aboveTop: round(Math.max(...freed.map((f) => f.aboveTop))),
        },
        drift: { line: round(drift.line), answer: round(drift.answer) },
        samples: samples.length,
        ms: samples.length === 0 ? null : samples[samples.length - 1].at,
        done,
        end: {
            drawn: members.filter(shown).length,
            atRest: members.filter(atRest).length,
            inline: members.filter((m) => !atRest(m)).slice(0, 3).map((m) => m.getAttribute("style")),
            distance: Math.round(scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight),
        },
        view: { top: Math.round(sr.top), bottom: Math.round(sr.bottom) },
        trace: samples.slice(0, 40).map((s) => [s.at, s.drawn, s.moving]),
    };`;

export default function (kit) {
    const { polishWaitFor, polishNap } = kit;
    const { makeTab, closeTabs } = AC.tabFixtures(kit);

    const roster = (ctx, state) => [
        {
            id: ctx.id,
            name: AGENT_NAME,
            project: "fx-chat-calm-work",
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
                const ctx = { dir: mkdtempSync(join(tmpdir(), "verify-chat-calm-work-")) };
                try {
                    const fixture = writeFixture(ctx.dir);
                    ctx.path = fixture.path;
                    ctx.base = fixture.base;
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
                const evAsync = (body) => h.ev(pageAsync(id, body));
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
                // every fold pressed shut: a fold an earlier run (or an earlier step) left open is closed first
                const closeFolds = async () => {
                    await ev(`layer?.querySelectorAll('[data-chat-turn-fold][aria-expanded="true"]').forEach((b) => b.click()); return true;`);
                    await until(`return layer != null && !layer.querySelector('[data-chat-turn-fold][aria-expanded="true"]') && [...layer.querySelectorAll("[data-chat-folded]")].every((el) => !shown(el));`);
                };
                // the nth fold line of a turn, pressed
                const pressLine = (prompt, n = 0) => ev(`within(turnOf(${JSON.stringify(prompt)}), "[data-chat-turn-fold]")[${n}]?.click(); return true;`);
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
                const wallClock = new RegExp(`^Worked for 3m 12s\\s*\\+${ADDS}\\s*[−-]${DELS}\\s*·\\s*1 failed$`);

                await run("1. folded turn", async (name) => {
                    await until(`const t = turnOf(P.t1); return !!t && within(t, "[data-chat-turn-fold]").length === 1;`);
                    await closeFolds();
                    await scrollTo(P.t1);
                    await polishNap(700);
                    const s = await ev(`
                        const t = turnOf(P.t1);
                        if (t == null) return { found: false };
                        const lines = within(t, "[data-chat-turn-fold]");
                        const box = within(t, "[data-chat-fold-steps]");
                        const l = lines[0] ?? null;
                        const answer = proseOf(t, TEXT.answer1);
                        const update = proseOf(t, TEXT.update1);
                        const works = within(t, "[data-chat-work]");
                        const folded = within(t, "[data-chat-folded]");
                        const r = answer?.getBoundingClientRect();
                        const sr = scroller.getBoundingClientRect();
                        return {
                            found: true,
                            lines: lines.length,
                            boxes: box.length,
                            expanded: l?.getAttribute("aria-expanded") ?? null,
                            text: flat(l),
                            time: flat(l?.querySelector("[data-worked-time]")),
                            counts: flat(l?.querySelector("[data-worked-counts]")),
                            failed: flat(l?.querySelector("[data-worked-failed]")),
                            inWork: l?.closest("[data-chat-work]") != null,
                            boxShown: shown(box[0]),
                            boxAbove: follows(box[0], l),
                            stepStates: [...(box[0]?.querySelectorAll("[data-chat-step]") ?? [])].map((x) => x.getAttribute("data-chat-step")),
                            stepTexts: [...(box[0]?.querySelectorAll("[data-chat-step]") ?? [])].map((x) => flat(x)),
                            lists: within(t, "[data-chat-steps]").length,
                            listsOutside: within(t, "[data-chat-steps]").filter((x) => !x.closest("[data-chat-fold-steps]")).length,
                            stepCode: within(t, "[data-code-head]").filter((c) => c.textContent.includes("arc-steps")).length,
                            answerShown: shown(answer),
                            answerInView: !!r && r.height > 0 && r.top >= sr.top - 2 && r.bottom <= sr.bottom + 2,
                            updateRects: update == null ? null : update.getClientRects().length,
                            works: works.length,
                            worksRects: works.map((w) => w.getClientRects().length),
                            folded: folded.length,
                            foldedShown: folded.filter(shown).length,
                        };`);
                    await h.shot("cdp-shots/chat-calm-work-1-folded-turn.png");
                    rec(
                        `${name}: the finished first turn is its step list above one line, which reads the fixture's wall clock "Worked for 3m 12s" with the +${ADDS} −${DELS} of its edits and "· 1 failed", then its answer in view; the update reply and both of its tool stretches have no client rects, the list's three steps are ticked and the list is drawn once, outside the prose`,
                        s.found === true &&
                            s.lines === 1 && s.boxes === 1 && s.boxShown && s.boxAbove && !s.inWork && s.expanded === "false" &&
                            s.time === "Worked for 3m 12s" && s.counts.startsWith(`+${ADDS}`) && s.failed.includes("1 failed") && wallClock.test(s.text) &&
                            JSON.stringify(s.stepStates) === JSON.stringify(["done", "done", "done"]) && JSON.stringify(s.stepTexts) === JSON.stringify(STEPS) &&
                            s.lists === 1 && s.listsOutside === 0 && s.stepCode === 0 &&
                            s.answerShown && s.answerInView &&
                            s.updateRects === 0 && s.works === 2 && s.worksRects.every((n) => n === 0) && s.folded >= 4 && s.foldedShown === 0,
                        s
                    );
                });

                await run("2. turn opened", async (name) => {
                    // tagged first: a node that is redrawn instead of kept loses its property
                    const tagged = await ev(`
                        const t = turnOf(P.t1);
                        const member = proseOf(t, TEXT.update1);
                        const row = agentRow(t);
                        const work = within(t, "[data-chat-work]")[0];
                        if (member == null || row == null || work == null) return false;
                        member.__calm = "member";
                        row.__calm = "row";
                        work.__calm = "work";
                        return true;`);
                    await pressLine(P.t1);
                    const opened = await until(
                        `const t = turnOf(P.t1); const l = within(t, "[data-chat-turn-fold]")[0];
                        return l?.getAttribute("aria-expanded") === "true" && within(t, "[data-chat-folded]").length >= 4 && within(t, "[data-chat-folded]").every(shown);`
                    );
                    await polishNap(500);
                    // a step line opens to its calls: the first stretch's line (two reads and the failed test)
                    await ev(`within(turnOf(P.t1), "[data-chat-work] [data-fold]")[0]?.click(); return true;`);
                    const calls = await until(`const w = within(turnOf(P.t1), "[data-chat-work]")[0]; return [...(w?.querySelectorAll("[data-chat-step]") ?? [])].filter(shown).length >= 3;`);
                    await polishNap(500);
                    await scrollTo(P.t1);
                    await polishNap(500);
                    const s = await ev(`
                        const t = turnOf(P.t1);
                        const l = within(t, "[data-chat-turn-fold]")[0];
                        const labelOf = (el) =>
                            el.matches("[data-chat-fold-steps]") ? "steps"
                            : el.matches("[data-chat-turn-fold]") ? "line"
                            : el.matches("[data-chat-work]") ? "work"
                            : ["intro", "update", "answer"].find((k) => el.textContent.includes(TEXT[k + "1"])) ?? "prose";
                        const order = within(t, "[data-chat-fold-steps], [data-chat-turn-fold], [data-chat-prose], [data-chat-work]").filter(shown).map(labelOf);
                        const w = within(t, "[data-chat-work]")[0];
                        const update = proseOf(t, TEXT.update1);
                        const answer = proseOf(t, TEXT.answer1);
                        return {
                            expanded: l?.getAttribute("aria-expanded") ?? null,
                            order,
                            stepRows: [...(w?.querySelectorAll("[data-chat-step]") ?? [])].filter(shown).length,
                            stepLine: w?.querySelector("[data-fold]")?.getAttribute("aria-expanded") ?? null,
                            lists: within(t, "[data-chat-steps]").length,
                            member: proseOf(t, TEXT.update1)?.__calm ?? null,
                            row: agentRow(t)?.__calm ?? null,
                            work: w?.__calm ?? null,
                            updateColor: update ? getComputedStyle(update).color : null,
                            answerColor: answer ? getComputedStyle(answer).color : null,
                        };`);
                    await h.shot("cdp-shots/chat-calm-work-2-turn-opened.png");
                    rec(
                        `${name}: pressing the line sets aria-expanded and shows, in order, the step list, the line, the intro, the first step line, the update reply, the second step line and the answer; the first step line opens to its calls (two reads and the failed test); the list is still drawn once; the tagged reply, tool stretch and row are the same nodes`,
                        tagged && opened && calls && s.expanded === "true" &&
                            JSON.stringify(s.order) === JSON.stringify(["steps", "line", "intro", "work", "update", "work", "answer"]) &&
                            s.stepRows >= 3 && s.stepLine === "true" && s.lists === 1 &&
                            s.member === "member" && s.row === "row" && s.work === "work",
                        { tagged, opened, calls, ...s }
                    );
                    // a second press folds it again
                    await pressLine(P.t1);
                    const shut = await until(
                        `const t = turnOf(P.t1); const l = within(t, "[data-chat-turn-fold]")[0];
                        return l?.getAttribute("aria-expanded") === "false" && within(t, "[data-chat-folded]").every((el) => !shown(el));`
                    );
                    await polishNap(400);
                    const again = await ev(`const t = turnOf(P.t1); return { lines: within(t, "[data-chat-turn-fold]").length, answer: shown(proseOf(t, TEXT.answer1)), update: proseOf(t, TEXT.update1)?.getClientRects().length ?? null, member: proseOf(t, TEXT.update1)?.__calm ?? null };`);
                    rec(
                        `${name}: a second press folds it again: the line stays, the answer stays, the update reply has no client rects, and it is still the node that was tagged`,
                        shut && again.lines === 1 && again.answer && again.update === 0 && again.member === "member",
                        { shut, ...again }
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
                    await h.shot("cdp-shots/chat-calm-work-3-file-card.png");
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
                    await h.shot("cdp-shots/chat-calm-work-3-file-card-open.png");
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

                await run("4. card splits the fold", async (name) => {
                    await scrollTo(P.t2);
                    await polishNap(700);
                    const s = await ev(`
                        const t = turnOf(P.t2);
                        if (t == null) return { found: false };
                        const lines = within(t, "[data-chat-turn-fold]");
                        const card = within(t, "[data-chat-askcard]")[0] ?? null;
                        const answer = proseOf(t, TEXT.answer2);
                        const folded = within(t, "[data-chat-folded]");
                        const works = within(t, "[data-chat-work]");
                        return {
                            found: true,
                            lines: lines.length,
                            expanded: lines.map((l) => l.getAttribute("aria-expanded")),
                            times: lines.map((l) => flat(l.querySelector("[data-worked-time]"))),
                            card: card?.getAttribute("data-chat-askcard") ?? null,
                            cardShown: shown(card),
                            beforeCard: lines[0] != null && follows(lines[0], card),
                            afterCard: lines[1] != null && follows(card, lines[1]),
                            answerShown: shown(answer),
                            answerAfter: lines[1] != null && follows(lines[1], answer),
                            intro: proseOf(t, TEXT.intro2)?.getClientRects().length ?? null,
                            update: proseOf(t, TEXT.update2)?.getClientRects().length ?? null,
                            works: works.length,
                            worksRects: works.map((w) => w.getClientRects().length),
                            folded: folded.length,
                            foldedShown: folded.filter(shown).length,
                            files: layer.querySelectorAll("[data-chat-turn-files]").length,
                        };`);
                    await h.shot("cdp-shots/chat-calm-work-4-card-splits-the-fold.png");
                    rec(
                        `${name}: the second turn shows one folded line before the answered ask card and one after it, the card and the answer drawn between and after them, and everything else (the intro, the update reply, its three tool stretches) has no client rects; it edited nothing, so the first turn's is the only file line in Chat`,
                        s.found === true && s.lines === 2 && s.expanded.every((x) => x === "false") && s.times.every((x) => x.startsWith("Worked")) &&
                            s.card === "answered" && s.cardShown && s.beforeCard && s.afterCard && s.answerShown && s.answerAfter &&
                            s.intro === 0 && s.update === 0 && s.works === 3 && s.worksRects.every((n) => n === 0) && s.folded >= 5 && s.foldedShown === 0 && s.files === 1,
                        s
                    );
                });

                await run("5. live turn stays", async (name) => {
                    await AC.setRoster(h, roster(ctx, "working"));
                    const live = await until(`const t = turnOf(P.t2); return !!t && within(t, "[data-chat-turn-fold]").length === 0 && within(t, "[data-chat-work]").length === 3 && within(t, "[data-chat-work]").every(shown);`);
                    await polishNap(700);
                    await scrollTo(P.t2);
                    await polishNap(500);
                    const s = await ev(`
                        const t = turnOf(P.t2);
                        const t1 = turnOf(P.t1);
                        const works = within(t, "[data-chat-work]");
                        const card = within(t, "[data-chat-askcard]")[0] ?? null;
                        return {
                            lines: within(t, "[data-chat-turn-fold]").length,
                            works: works.length,
                            worksShown: works.filter(shown).length,
                            stepLines: within(t, "[data-chat-work] [data-fold]").filter(shown).length,
                            intro: shown(proseOf(t, TEXT.intro2)),
                            update: shown(proseOf(t, TEXT.update2)),
                            answer: shown(proseOf(t, TEXT.answer2)),
                            cardShown: shown(card),
                            files: layer.querySelectorAll("[data-chat-turn-files]").length,
                            turn1Lines: within(t1, "[data-chat-turn-fold]").length,
                            turn1Hidden: within(t1, "[data-chat-folded]").every((el) => !shown(el)),
                        };`);
                    await h.shot("cdp-shots/chat-calm-work-5-live-turn-stays.png");
                    rec(
                        `${name}: with the agent working, the last turn has no fold line and draws its three tool stretches (their step lines), the intro, the update reply, the answered card and the answer as it did before, and no file line; the finished turn above it keeps its line`,
                        live && s.lines === 0 && s.works === 3 && s.worksShown === 3 && s.stepLines >= 2 && s.intro && s.update && s.answer && s.cardShown &&
                            s.files === 1 && s.turn1Lines === 1 && s.turn1Hidden,
                        s
                    );
                });

                await run("5b. open while background work runs", async (name) => {
                    const tasks = (list) =>
                        AC.agentPage(h, `const S = await mod("app/view/agents/subagentsstore.ts"); globalStore.set(S.backgroundTasksByIdAtom, (m) => ({ ...m, [${JSON.stringify(id)}]: ${JSON.stringify(list)} })); return true;`);
                    const read = () => ev(`
                        const t = turnOf(P.t2);
                        const works = within(t, "[data-chat-work]");
                        return {
                            lines: within(t, "[data-chat-turn-fold]").length,
                            works: works.length,
                            worksShown: works.filter(shown).length,
                            update: shown(proseOf(t, TEXT.update2)),
                            answer: shown(proseOf(t, TEXT.answer2)),
                            files: layer.querySelectorAll("[data-chat-turn-files]").length,
                            turn1Lines: within(turnOf(P.t1), "[data-chat-turn-fold]").length,
                        };`);
                    try {
                        await tasks([{ toolUseId: "toolu_calm_bg", label: "Run the browser tests", command: "npm run e2e", status: "running" }]);
                        await AC.setRoster(h, roster(ctx, "idle"));
                        await polishNap(1_500);
                        await scrollTo(P.t2);
                        await polishNap(500);
                        const open = await read();
                        await h.shot("cdp-shots/chat-calm-work-5b-open-while-background-work-runs.png");
                        // only the task changes here, so the turn folding now also says the agent was idle above
                        await tasks([{ toolUseId: "toolu_calm_bg", label: "Watch the log", command: "tail -f e2e.log", status: "running", monitor: true }]);
                        const folded = await until(`const t = turnOf(P.t2); return within(t, "[data-chat-turn-fold]").length === 2 && within(t, "[data-chat-folded]").every((el) => !shown(el));`);
                        const watching = await read();
                        rec(
                            `${name}: idle while a command it started still runs, the last turn has no fold line and draws its three tool stretches, the update reply and the answer; the finished turn above keeps its line and its file card; once the only task left just watches, the turn folds into its two lines`,
                            open.lines === 0 && open.works === 3 && open.worksShown === 3 && open.update && open.answer && open.files === 1 && open.turn1Lines === 1 &&
                                folded && watching.lines === 2 && !watching.update && watching.answer,
                            { open, folded, watching }
                        );
                    } finally {
                        // under way again, as step 6 finds it
                        await tasks([]);
                        await AC.setRoster(h, roster(ctx, "working"));
                        await until(`const t = turnOf(P.t2); return !!t && within(t, "[data-chat-turn-fold]").length === 0 && within(t, "[data-chat-work]").every(shown);`);
                        await polishNap(700);
                    }
                });

                await run("6. folds at turn end", async (name) => {
                    // tagged while the turn is live: the reply, a tool stretch and the item's row must be the same nodes after
                    const tagged = await ev(`
                        const t = turnOf(P.t2);
                        const reply = proseOf(t, TEXT.update2);
                        const row = agentRow(t);
                        const work = within(t, "[data-chat-work]")[1];
                        if (reply == null || row == null || work == null) return false;
                        reply.__calm = "reply";
                        row.__calm = "row";
                        work.__calm = "work";
                        return true;`);
                    await AC.setRoster(h, roster(ctx, "idle"));
                    const folded = await until(
                        `const t = turnOf(P.t2); const r = proseOf(t, TEXT.update2);
                        return within(t, "[data-chat-turn-fold]").length === 2 && !!r && !shown(r) && within(t, "[data-chat-folded]").every((el) => !shown(el));`
                    );
                    await polishNap(700);
                    await scrollTo(P.t2);
                    await polishNap(500);
                    const s = await ev(`
                        const t = turnOf(P.t2);
                        const lines = within(t, "[data-chat-turn-fold]");
                        const card = within(t, "[data-chat-askcard]")[0] ?? null;
                        const reply = proseOf(t, TEXT.update2);
                        return {
                            lines: lines.length,
                            expanded: lines.map((l) => l.getAttribute("aria-expanded")),
                            beforeCard: lines[0] != null && follows(lines[0], card),
                            afterCard: lines[1] != null && follows(card, lines[1]),
                            replyRects: reply?.getClientRects().length ?? null,
                            reply: reply?.__calm ?? null,
                            row: agentRow(t)?.__calm ?? null,
                            work: within(t, "[data-chat-work]")[1]?.__calm ?? null,
                            answer: shown(proseOf(t, TEXT.answer2)),
                        };`);
                    await h.shot("cdp-shots/chat-calm-work-6-folds-at-turn-end.png");
                    rec(
                        `${name}: when the agent goes idle the turn's two lines appear (before and after the card), the update reply loses its client rects, the answer stays, and the tagged reply, tool stretch and item row are the same nodes: nothing was redrawn`,
                        tagged && folded && s.lines === 2 && s.expanded.every((x) => x === "false") && s.beforeCard && s.afterCard && s.replyRects === 0 && s.answer &&
                            s.reply === "reply" && s.row === "row" && s.work === "work",
                        { tagged, folded, ...s }
                    );
                });

                await run("7. open survives a surface switch", async (name) => {
                    await scrollTo(P.t1);
                    await polishNap(500);
                    await pressLine(P.t1);
                    const opened = await until(`const t = turnOf(P.t1); return within(t, "[data-chat-turn-fold]")[0]?.getAttribute("aria-expanded") === "true" && within(t, "[data-chat-folded]").every(shown);`);
                    await awayAndBack();
                    const back = await until(`const t = turnOf(P.t1); return !!t && within(t, "[data-chat-turn-fold]").length === 1;`);
                    await polishNap(800);
                    const s = await ev(`
                        const t = turnOf(P.t1);
                        const l = within(t, "[data-chat-turn-fold]")[0];
                        const folded = within(t, "[data-chat-folded]");
                        return {
                            lines: within(t, "[data-chat-turn-fold]").length,
                            expanded: l?.getAttribute("aria-expanded") ?? null,
                            folded: folded.length,
                            foldedShown: folded.filter(shown).length,
                            update: shown(proseOf(t, TEXT.update1)),
                            turn2Lines: within(turnOf(P.t2), "[data-chat-turn-fold]").length,
                        };`);
                    await scrollTo(P.t1);
                    await polishNap(500);
                    await h.shot("cdp-shots/chat-calm-work-7-open-survives.png");
                    rec(
                        `${name}: the first turn's line, opened, is still open (aria-expanded true, its replies and step lines drawn) after the view went to another surface and came back; the second turn's two lines stayed closed`,
                        opened && back && s.lines === 1 && s.expanded === "true" && s.folded >= 4 && s.foldedShown === s.folded && s.update && s.turn2Lines === 2,
                        { opened, back, ...s }
                    );
                    // shut again, for the place step: a folded turn at the top
                    await closeFolds();
                    await polishNap(400);
                });

                // steps 8 and 8b: the turn with the compaction (P.e) at the top of the view, a few px into its first row (its
                // first agent row 8 px above the view's top), and what is at the top of the view then
                const putCompactedAtTop = () =>
                    ev(`const t = turnOf(P.e); const row = agentRow(t) ?? t.rows[0]; const sr = scroller.getBoundingClientRect(); scroller.scrollTop += row.getBoundingClientRect().top - sr.top + 8; scroller.dispatchEvent(new Event("scroll")); return true;`);
                const readTop = () =>
                    ev(`
                        const sr = scroller.getBoundingClientRect();
                        const rows = rowsNow();
                        const top = rows.find((r) => r.getBoundingClientRect().bottom > sr.top + 2) ?? null;
                        const t = turnOf(P.e);
                        const hidden = (t?.rows ?? []).filter((r) => r.getClientRects().length === 0);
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
                            hiddenRows: hidden.length,
                            lines: within(t, "[data-chat-turn-fold]").length,
                            foldedShown: within(t, "[data-chat-folded]").filter(shown).length,
                        };`);
                // where a row sits under the view's top, by its data-chat-item key (null when it is not drawn)
                const offsetOf = (key) =>
                    ev(`
                        const sr = scroller.getBoundingClientRect();
                        const row = rowsNow().find((r) => r.getAttribute("data-chat-item") === ${JSON.stringify(key)});
                        return row == null ? null : Math.round(row.getBoundingClientRect().top - sr.top);`);

                await run("8. place kept over folded rows", async (name) => {
                    await putCompactedAtTop();
                    await polishNap(800);
                    const before = await readTop();
                    await h.shot("cdp-shots/chat-calm-work-8-place-before.png");
                    await awayAndBack();
                    const after = await readTop();
                    const same = await offsetOf(before.key);
                    await h.shot("cdp-shots/chat-calm-work-8-place-after.png");
                    rec(
                        `${name}: with a folded turn (a compaction divider folded into it) scrolled to the top of the view, going to another surface and back keeps the same row at the top at the same offset (within 2 px), with the turn's rows still folded`,
                        before.key != null && before.scrollTop > 0 && before.foldedShown === 0 && before.lines === 1 &&
                            after.key === before.key && same != null && Math.abs(same - before.offset) <= 2 && after.foldedShown === 0,
                        { before, after, sameOffset: same }
                    );
                });

                await run("8b. place kept over folded rows when Chat mounts again", async (name) => {
                    // a surface switch (step 8) keeps Chat mounted, so it never reads the place it kept. Terminal takes Chat out of
                    // the page (its layer fades out and is dropped), and back to Chat it mounts again and restores the place
                    // (transcriptPlace) over the rows a closed fold hides: the row holding the fold's line is measured for them
                    const setMode = (mode) =>
                        AC.agentPage(h, `const M = await mod("app/view/agents/chatmodestore.ts"); M.setChatMode(${JSON.stringify(id)}, ${JSON.stringify(mode)}); return true;`);
                    let before = null;
                    let gone = false;
                    try {
                        await putCompactedAtTop();
                        await polishNap(800);
                        before = await readTop();
                        await h.shot("cdp-shots/chat-calm-work-8b-place-before.png");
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
                    const same = before?.key != null ? await offsetOf(before.key) : null;
                    await h.shot("cdp-shots/chat-calm-work-8b-place-after.png");
                    rec(
                        `${name}: with the folded turn at the top of the view, taking the agent's cell to Terminal (Chat leaves the page) and back to Chat puts the same row at the top at the same offset (within 2 px), the turn's folded members still not shown and as many of its rows hidden as before`,
                        gone && back && before?.key != null && before.scrollTop > 0 && before.foldedShown === 0 && before.lines === 1 && before.hiddenRows >= 1 &&
                            after.key === before.key && same != null && Math.abs(same - before.offset) <= 2 && after.foldedShown === 0 && after.hiddenRows === before.hiddenRows,
                        { gone, back, before, after, sameOffset: same }
                    );
                });

                // step 12: the second earlier turn opens with a long reply (LONG_REPLY_CHARS, chatfold.ts) and then works: the reply
                // stays in view with the line under it, and only the work folds
                await run("12. long opening reply stays", async (name) => {
                    const prompt = P.earlier(OPENS_LONG);
                    await closeFolds();
                    await scrollTo(prompt);
                    await polishNap(700);
                    const seen = await ev(`
                        const t = turnOf(${JSON.stringify(prompt)});
                        const reply = proseOf(t, TEXT.openingLong);
                        const lines = within(t, "[data-chat-turn-fold]");
                        const work = within(t, "[data-chat-work]");
                        return {
                            reply: shown(reply),
                            folded: reply?.closest("[data-chat-folded]") != null,
                            lines: lines.length,
                            under: follows(reply, lines[0]),
                            work: work.length,
                            workShown: work.filter(shown).length,
                        };`);
                    await h.shot("cdp-shots/chat-calm-work-12-long-opening-reply.png");
                    rec(
                        `${name}: the second earlier turn shows its long first reply, which belongs to no fold, with its one line under it and its tools hidden`,
                        seen.reply && !seen.folded && seen.lines === 1 && seen.under && seen.work > 0 && seen.workShown === 0,
                        seen
                    );
                });

                // step 9: the fifth earlier turn ends on a tool after a compaction, with no answer and no edit, so nothing is drawn
                // under its last agent row, which then folds whole with its gap (a turn's last row used to stay in the column, 0 px
                // tall, with the column's 16 px on both sides)
                await run("9. no empty row", async (name) => {
                    const prompt = P.earlier(ENDS_ON_TOOL);
                    const nextPrompt = P.earlier(ENDS_ON_TOOL + 1);
                    // the turn as it stands: its first fold line, the row holding it, its last agent row with the tool stretch in
                    // it, and the gap from the row holding the line to the next turn's row
                    const read = () =>
                        ev(`
                            const t = turnOf(${JSON.stringify(prompt)});
                            const next = turnOf(${JSON.stringify(nextPrompt)})?.you ?? null;
                            const line = within(t, "[data-chat-turn-fold]")[0] ?? null;
                            const agents = agentRows(t);
                            const holder = line?.closest("[data-chat-item]") ?? null;
                            const last = agents[agents.length - 1] ?? null;
                            const work = last?.querySelector("[data-chat-work]") ?? null;
                            return {
                                found: t != null && next != null && line != null && last != null && work != null,
                                turn: t != null,
                                next: next != null,
                                line: line != null,
                                last: last != null,
                                work: work != null,
                                lines: within(t, "[data-chat-turn-fold]").length,
                                agentRows: agents.length,
                                holdsLine: holder != null && holder === agents[0],
                                expanded: line?.getAttribute("aria-expanded") ?? null,
                                key: line?.getAttribute("data-chat-turn-fold") ?? null,
                                lastFold: last?.getAttribute("data-chat-folded") ?? null,
                                lastRects: last?.getClientRects().length ?? null,
                                workRects: work?.getClientRects().length ?? null,
                                lastTag: last?.__calm ?? null,
                                workTag: work?.__calm ?? null,
                                lastStyle: last?.getAttribute("style") ?? null,
                                gap: holder != null && next != null ? Math.round((next.getBoundingClientRect().top - holder.getBoundingClientRect().bottom) * 10) / 10 : null,
                            };`);
                    await closeFolds();
                    await scrollTo(prompt);
                    await polishNap(700);
                    const folded = await read();
                    await h.shot("cdp-shots/chat-calm-work-9-no-empty-row.png");
                    if (folded.found !== true) {
                        rec(`${name}: the fifth earlier turn, its fold line, its last agent row (with a tool stretch) or the next turn's row was not found`, false, folded);
                        return;
                    }
                    // tagged first: a node that is redrawn instead of kept loses its property
                    const tagged = await ev(`
                        const a = agentRows(turnOf(${JSON.stringify(prompt)}));
                        const last = a[a.length - 1];
                        const work = last?.querySelector("[data-chat-work]");
                        if (last == null || work == null) return false;
                        last.__calm = "last";
                        work.__calm = "work";
                        return true;`);
                    await pressLine(prompt);
                    const opened = await until(
                        `const t = turnOf(${JSON.stringify(prompt)}); const a = agentRows(t); const last = a[a.length - 1];
                        return within(t, "[data-chat-turn-fold]")[0]?.getAttribute("aria-expanded") === "true" && shown(last) && shown(last?.querySelector("[data-chat-work]"));`
                    );
                    await polishNap(700);
                    const open = await read();
                    await pressLine(prompt);
                    const shut = await until(
                        `const t = turnOf(${JSON.stringify(prompt)}); const a = agentRows(t); const last = a[a.length - 1];
                        return within(t, "[data-chat-turn-fold]")[0]?.getAttribute("aria-expanded") === "false" && !!last && !shown(last);`
                    );
                    await polishNap(500);
                    const closed = await read();
                    const gap16 = (g) => g != null && Math.abs(g - 16) <= 1;
                    rec(
                        `${name}: the fifth earlier turn (a compaction, then a tool, no answer, no edit) folds to one line whose row holds the line; its last agent row has no client rects and carries the fold's key in data-chat-folded, so the next turn's row stands 16 px (not 32) under the row holding the line; pressed, that row and its tool stretch are drawn and are the nodes tagged before the press; pressed again, the row is hidden and the 16 px are back`,
                        folded.found === true && folded.lines === 1 && folded.agentRows === 2 && folded.holdsLine && folded.expanded === "false" &&
                            folded.lastRects === 0 && folded.key != null && folded.lastFold === folded.key && gap16(folded.gap) &&
                            tagged && opened && open.found === true && open.expanded === "true" && open.lastRects > 0 && open.workRects > 0 &&
                            open.lastTag === "last" && open.workTag === "work" &&
                            shut && closed.found === true && closed.expanded === "false" && closed.lastRects === 0 && closed.lastFold === folded.key &&
                            closed.lastTag === "last" && gap16(closed.gap),
                        { folded, tagged, opened, open, shut, closed }
                    );
                });

                // the rest of steps 10 and 11: a long fold opened, read in every frame (openingBody)
                const LINE_AT_PX = 60; // step 10: how far under the top of the view the line stands
                // the members of a turn, and whether the turn's first fold line reads open
                const foldedTurn = (prompt) =>
                    ev(`
                        const t = turnOf(${JSON.stringify(prompt)});
                        const m = within(t, "[data-chat-folded]");
                        return {
                            expanded: within(t, "[data-chat-turn-fold]")[0]?.getAttribute("aria-expanded") ?? null,
                            members: m.length,
                            shown: m.filter(shown).length,
                        };`);

                // step 10: turn 4 is long (48 members); its line is 60 px under the top of the view and Chat is far above its end.
                // Only the members near the view move (each with an inline height) while the rest wait undrawn, then are drawn at
                // once below the view; nothing above the members moves
                await run("10. a long fold opens calmly", async (name) => {
                    const prompt = P.earlier(LONG);
                    await closeFolds();
                    await scrollTo(prompt);
                    await polishNap(500);
                    const put = await ev(
                        `const line = within(turnOf(${JSON.stringify(prompt)}), "[data-chat-turn-fold]")[0];
                        if (line == null) return false;
                        scroller.scrollTop += line.getBoundingClientRect().top - scroller.getBoundingClientRect().top - ${LINE_AT_PX};
                        scroller.dispatchEvent(new Event("scroll"));
                        return true;`
                    );
                    await polishNap(800);
                    const placed = await ev(`
                        const line = within(turnOf(${JSON.stringify(prompt)}), "[data-chat-turn-fold]")[0] ?? null;
                        const sr = scroller.getBoundingClientRect();
                        return {
                            line: line != null,
                            offset: line == null ? null : Math.round(line.getBoundingClientRect().top - sr.top),
                            distance: Math.round(scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight),
                            height: Math.round(sr.height),
                        };`);
                    if (!put || !placed.line || placed.offset == null || Math.abs(placed.offset - LINE_AT_PX) > 6 || placed.distance <= 24) {
                        rec(`${name}: the long turn's line could not be put ${LINE_AT_PX} px under the top of the view with Chat above its end (the turn, its line or the place was not found)`, false, { put, ...placed });
                        return;
                    }
                    // the press and its frames are one page expression; the shot is asked a moment into it, so it lands mid-motion
                    // when the spring is still running and just after when it is not
                    const watching = evAsync(openingBody(prompt, TEXT.answerLong4));
                    let s;
                    try {
                        await polishNap(60);
                        await h.shot("cdp-shots/chat-calm-work-10-long-fold-opening.png");
                    } finally {
                        s = await watching;
                    }
                    await polishNap(500);
                    await h.shot("cdp-shots/chat-calm-work-10-long-fold.png");
                    const f = s.first;
                    rec(
                        `${name}: with the long turn's line ${LINE_AT_PX} px under the top of the view and Chat above its end, the first frame of the press has at least one member with an inline height and at most half of them, and every other member has no client rects; the line's top stays within 2 px in every frame; the members that waited are first drawn starting at or below the bottom of the view; and at the end every member is drawn with no inline height, margin-top, opacity, overflow or display`,
                        s.found === true && f != null && f.moving >= 1 && f.moving <= s.members / 2 && f.otherShown === 0 && s.drift.line <= 2 &&
                            s.released != null && s.released.belowBottom >= -1 && s.done === true && s.end.drawn === s.members && s.end.atRest === s.members,
                        { placed, ...s }
                    );
                    if (s.found !== true) {
                        return;
                    }
                    // a second press folds the turn again
                    await pressLine(prompt);
                    const again = await until(
                        `const t = turnOf(${JSON.stringify(prompt)}); const m = within(t, "[data-chat-folded]");
                        return within(t, "[data-chat-turn-fold]")[0]?.getAttribute("aria-expanded") === "false" && m.length > 0 && m.every((el) => !shown(el));`
                    );
                    await polishNap(400);
                    const after = await foldedTurn(prompt);
                    rec(
                        `${name}: a second press folds the turn again: the line reads closed and none of its members has client rects`,
                        again && after.expanded === "false" && after.members === s.members && after.shown === 0,
                        { again, ...after }
                    );
                });

                // step 11: a turn as long as turn 4 is appended while the agent is idle, and Chat goes to its end and follows it. The
                // members near the answer move, the first ones wait undrawn and are drawn at once above the view, and the answer
                // does not move
                await run("11. a long fold at the end of Chat", async (name) => {
                    const prompt = P.long;
                    await AC.setRoster(h, roster(ctx, "idle"));
                    appendFileSync(ctx.path, longTurnLines(ctx.dir, turnClock(ctx.dir, ctx.base)(EARLIER + 3), P.long, "l9", TEXT.answerLong9).join("\n") + "\n");
                    const drawn = await until(
                        `const t = turnOf(${JSON.stringify(prompt)}); const m = within(t, "[data-chat-folded]"); const answer = proseOf(t, TEXT.answerLong9);
                        return within(t, "[data-chat-turn-fold]").length === 1 && m.length >= ${ROUNDS} && m.every((el) => !shown(el)) && shown(answer) && agentRow(t)?.style.height === "";`
                    );
                    await polishNap(1_500);
                    // to the end of Chat, which then follows it: the pill that brings you back there is gone
                    await ev(`layer.querySelector("[data-chat-jump]")?.click(); scroller.scrollTop = scroller.scrollHeight; return true;`);
                    const atEnd = await until(`return scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight <= 2 && layer.querySelector("[data-chat-jump]") == null;`);
                    await polishNap(800);
                    if (!drawn || !atEnd) {
                        const state = await foldedTurn(prompt);
                        rec(`${name}: the appended long turn was not drawn folded, or Chat did not reach its end and follow it`, false, { drawn, atEnd, ...state });
                        return;
                    }
                    const s = await evAsync(openingBody(prompt, TEXT.answerLong9));
                    await polishNap(500);
                    await h.shot("cdp-shots/chat-calm-work-11-long-fold-at-the-end.png");
                    const f = s.first;
                    rec(
                        `${name}: with a long turn appended at the end and Chat following its end, the first frame of the press has at least one member with an inline height and at most half of them, the last member among them, and the first member has no client rects; the answer's bottom stays within 2 px in every frame; the members that waited are first drawn ending at or above the top of the view; and at the end every member is drawn with no inline height, margin-top, opacity, overflow or display, and Chat is still at its end`,
                        s.found === true && f != null && f.moving >= 1 && f.moving <= s.members / 2 && f.lastMoving === true && f.firstDrawn === false &&
                            s.drift.answer <= 2 && s.released != null && s.released.aboveTop <= 1 &&
                            s.done === true && s.end.drawn === s.members && s.end.atRest === s.members && s.end.distance <= 2,
                        { drawn, atEnd, ...s }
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
                await step("close the folds left open", () =>
                    AC.agentPage(h, `document.querySelectorAll('[data-agent-chat="${ctx.id}"] [data-chat-turn-fold][aria-expanded="true"]').forEach((b) => b.click()); return true;`)
                );
                await step("restore the roster", () => AC.restoreRoster(h));
                await step("drop the focus", () => AC.agentPage(h, `globalStore.set(agentsModel().focusIdAtom, undefined); return true;`));
                await step("close the fixture tab", () => closeTabs(h, ctx));
                await step("remove the fixture transcript", () => rmSync(ctx.dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 }));
                await step("go home", () => h.goto("cockpit"));
            },
        },
    ];
}
