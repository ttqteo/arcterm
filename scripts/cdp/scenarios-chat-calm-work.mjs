// chat-calm-work: a finished Chat turn folds into one "Worked for …" line and its final answer, the files it edited a light
// line under it (docs/superpowers/specs/2026-12-16-chat-calm-work-design.md, plan 2026-12-16-chat-calm-work.md). It is
// written against the plan's DOM contract, not against the components:
//   the line          button[data-chat-turn-fold="<fold key>"][aria-expanded] holding [data-worked-time],
//                     [data-worked-counts] and [data-worked-failed]; never inside [data-chat-work]
//   folded members    [data-chat-folded="<fold key>"]: every folded part wrapper and row; no client rects while its fold is
//                     closed, drawn when it is open
//   lifted steps      [data-chat-fold-steps="<fold key>"] holding the usual [data-chat-steps] list, just above the line
//   light file line   [data-chat-turn-files="<n>"] with [data-chat-turn-files-name], -more, -total, -toggle, -list and the
//                     rows [data-chat-turn-file]
// One fixture Claude agent over a real tab, whose transcript (a temp file, with timestamps) holds eight turns. Six earlier
// ones, each a short reply, a stretch of tools and an answer, give Chat room to scroll; the third has a compaction in the
// middle of it, so a whole row (its divider) folds. Turn 1 wrote an arc-steps list, read two files, ran a test that failed,
// said where it stood, edited four files and answered: its wall clock is 3m 12s. Turn 2 read two files, asked a question
// (answered), searched, said where it stood, ran a command and answered: the ask card splits it into two folds. The agent
// is idle for the first four steps (every turn finished), working for the next (turn 2 is under way) and idle again after
// it (the turn ends). Nothing runs and nothing is written into ~/.claude/projects.
// The fixture's records carry no uuid, on purpose: it is an anchor-less transcript, as Pi, Codex, OpenCode, Agy and an older
// Claude session write them. Step 8 comes back to a turn Chat already opened at (turn 2 stays unread: the window is not the
// focused one), which Chat then names by its key (unreadturns.ts returnsToKeptPlace) and goes back to the kept place
// instead of jumping to the "new turn" rule. Do not add uuids to the records to "fix" it: that would test the other path.
// A surface switch keeps Chat mounted, so step 8 never reads the place Chat kept: step 8b takes the agent's cell to Terminal
// (Chat leaves the page) and back, which mounts it again over the same folded turn (place-over-folds spec, decisions 3 and 4).
// kit is scenarios.mjs's RT_KIT (polishWaitFor, polishNap, waveService).

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";

const NAME = "chat-calm-work";
const AGENT_NAME = "calm work";
const SESSION = "chat-calm-work";
const WAIT_MS = 15_000;

const EARLIER = 6; // turns before turn 1, to scroll over
const COMPACTED = 3; // the earlier turn with a compaction in the middle of it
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

// the four files turn 1 edited, and what its edits counted: the new text's lines added, the old text's removed
const lineCount = (s) => (s === "" ? 0 : s.split("\n").length);
const EDITS = [
    { file: "client.ts", old: "export const retries = 0;\nexport const delay = 0;", next: "export const retries = 5;\nexport const delay = 500;\nexport const factor = 2;\nexport const cap = 30_000;\nexport const jitter = 0.2;" },
    { file: "retry.ts", old: "clearTimeout(timer);", next: "if (timer != null) {\n    clearTimeout(timer);\n    timer = null;\n}" },
    { file: "queue.ts", old: "queue.push(job);\nreturn job;\n// done", next: "queue.push({ job, tries: 0 });\nschedule(job);\nlog.info(job);\nreturn job;\n// done\n// end" },
    { file: "log.ts", old: "", next: "export function info(job) {\n    write(job);\n}\nexport function warn(job) {\n    write(job);\n}\nexport function stamp() {\n    return Date.now();\n}" },
];
const ADDS = EDITS.reduce((n, e) => n + lineCount(e.next), 0);
const DELS = EDITS.reduce((n, e) => n + lineCount(e.old), 0);
const WALL_S = 192; // turn 1's wall clock: its you-row to its answer, "Worked for 3m 12s"

function writeFixture(dir) {
    const base = Date.now() - 3 * 3_600_000;
    // a turn's clock: o(s) is s seconds after the turn's start
    const turnAt = (n) => (s) => ({ cwd: dir, ts: new Date(base + (n * TURN_S + s) * 1000).toISOString() });
    const file = (name) => join(dir, "src", "sync", name);
    const lines = [];
    const pair = (id, name, input, result, o, start, end, extra = {}) => {
        lines.push(AC.toolUse(id, name, input, o(start)));
        lines.push(AC.toolResult(id, result, { ...o(end), ...extra }));
    };

    for (let n = 1; n <= EARLIER; n++) {
        const o = turnAt(n);
        lines.push(AC.userText(P.earlier(n), o(0)));
        lines.push(AC.assistantText(`Reading part ${n} first.`, o(3)));
        pair(`toolu_e${n}a`, "Read", { file_path: file(`part${n}.ts`) }, `contents of part ${n}`, o, 5, 6);
        pair(`toolu_e${n}b`, "Grep", { pattern: `part${n}`, path: dir }, `src/sync/part${n}.ts:3:export const part${n} = 1;`, o, 8, 9);
        if (n === COMPACTED) {
            const at = o(20);
            lines.push(
                JSON.stringify({
                    type: "system",
                    subtype: "compact_boundary",
                    timestamp: at.ts,
                    cwd: dir,
                    sessionId: "arc-verify-agent-session",
                    compactMetadata: { trigger: "manual", preTokens: 144000, postTokens: 11000 },
                }),
                JSON.stringify({ ...JSON.parse(AC.userText("1. Primary Request\n- Explain how the sync client works.", at)), isCompactSummary: true })
            );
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

    // turn 1: a step list, two reads and a failed test, an update, four edits, the answer with the list ticked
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

                await run("3. light file line", async (name) => {
                    await scrollTo(P.t1);
                    await polishNap(500);
                    // looked for in the whole Chat, not in the turn's rows: it is under the turn's last agent item, and
                    // the one finished turn that edited anything is this one
                    const s = await ev(`
                        const t = turnOf(P.t1);
                        const all = [...layer.querySelectorAll("[data-chat-turn-files]")];
                        const files = all[0] ?? null;
                        const cs = files ? getComputedStyle(files) : null;
                        const names = files ? [...files.querySelectorAll("[data-chat-turn-files-name]")] : [];
                        const more = files?.querySelector("[data-chat-turn-files-more]") ?? null;
                        const answer = proseOf(t, TEXT.answer1);
                        return {
                            lines: all.length,
                            n: files?.getAttribute("data-chat-turn-files") ?? null,
                            borders: cs ? ["Top", "Right", "Bottom", "Left"].map((side) => parseFloat(cs["border" + side + "Width"])) : null,
                            background: cs?.backgroundColor ?? null,
                            names: names.map((el) => (el.getAttribute("data-chat-turn-files-name") ?? "").split(/[\\\\/]/).pop()),
                            more: flat(more),
                            moreIsButton: more?.tagName === "BUTTON",
                            total: flat(files?.querySelector("[data-chat-turn-files-total]")),
                            toggle: files?.querySelector("[data-chat-turn-files-toggle]")?.getAttribute("aria-expanded") ?? null,
                            list: files?.querySelector("[data-chat-turn-files-list]") != null,
                            below: follows(answer, files) && follows(files, turnOf(P.t2)?.you),
                            shown: shown(files),
                        };`);
                    const namesOk = s.names.length >= 1 && s.names.length <= 3 && s.names.every((n) => EDITS.some((e) => e.file === n));
                    const more = /^(\d+) more$/.exec(s.more ?? "");
                    rec(
                        `${name}: one light line under the first turn's answer, one only in the whole Chat, with a zero border on every side; it names up to three of the four files, then "N more" (a button) for the rest, and its total reads +${ADDS} −${DELS}`,
                        s.lines === 1 && s.n === "4" && s.shown && s.below && s.borders != null && s.borders.every((b) => b === 0) &&
                            namesOk && more != null && Number(more[1]) + s.names.length === EDITS.length && s.moreIsButton &&
                            new RegExp(`^\\+${ADDS}\\s*[−-]${DELS}$`).test(s.total ?? "") && s.toggle === "false" && !s.list,
                        s
                    );
                    // the › opens the rows of every file
                    await ev(`layer.querySelector("[data-chat-turn-files-toggle]")?.click(); return true;`);
                    const listed = await until(`const l = layer?.querySelector("[data-chat-turn-files-list]"); return !!l && [...l.querySelectorAll("[data-chat-turn-file]")].filter(shown).length === ${EDITS.length};`);
                    await polishNap(500);
                    await scrollTo(P.t1);
                    await polishNap(500);
                    const open = await ev(`
                        const files = layer.querySelector("[data-chat-turn-files]");
                        const list = files?.querySelector("[data-chat-turn-files-list]");
                        const rows = [...(list?.querySelectorAll("[data-chat-turn-file]") ?? [])];
                        return {
                            toggle: files?.querySelector("[data-chat-turn-files-toggle]")?.getAttribute("aria-expanded") ?? null,
                            rows: rows.map((r) => (r.getAttribute("data-chat-turn-file") ?? "").split(/[\\\\/]/).pop()),
                            named: rows.filter((r) => r.querySelector("[data-chat-turn-file-name]") != null).length,
                            counts: rows.filter((r) => r.querySelector("[data-chat-turn-files-counts]") != null).length,
                            seeAll: files?.querySelector("[data-chat-turn-files-all]") != null,
                            borders: files ? ["Top", "Right", "Bottom", "Left"].map((side) => parseFloat(getComputedStyle(files)["border" + side + "Width"])) : null,
                        };`);
                    await h.shot("cdp-shots/chat-calm-work-3-light-file-line.png");
                    rec(
                        `${name}: the › opens the list with four rows, each with a file name and its counts, and the line keeps its zero border`,
                        listed && open.toggle === "true" && open.rows.length === EDITS.length && EDITS.every((e) => open.rows.includes(e.file)) &&
                            open.named === EDITS.length && open.counts === EDITS.length && open.borders != null && open.borders.every((b) => b === 0),
                        open
                    );
                    // folded again for the steps that follow
                    await ev(`layer.querySelector("[data-chat-turn-files-toggle]")?.click(); return true;`);
                    await until(`return layer != null && [...layer.querySelectorAll("[data-chat-turn-files-list]")].every((l) => !shown(l));`);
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
