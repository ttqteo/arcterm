// The memory lint card in Chat (docs/superpowers/specs/2026-12-02-memory-lint-card-design.md), one scenario:
//
//   chat-memlint-card: the arc mod writes a notice at a session's start inside arcterm that the model never reads (a system record,
//     `[arc memory lint] <dir>` and a `- <problem>` line each), and Chat draws it as a card (memlintcardview.tsx). The newest
//     notice of a live agent is the one full card: its title, the memory dir, the first five problems and `Show N more`, Fix and
//     the three snoozes; every other notice is a collapsed row that opens to its list and has no buttons. A snooze collapses the
//     card to `Snoozed until …` with Undo; a snooze another session of the project pressed (the file's record, read when a card
//     mounts) draws the same row on a fresh card; Fix types the list into the agent and collapses the card to `Sent to Claude`.
//
// One fixture Claude agent over a real tab, a fixture roster row for it (the page's dev mock roster) and a fixture transcript, as
// scenarios-chat-quote-command.mjs makes them; kit holds scenarios.mjs's helpers. The transcript holds two raw system notices
// (scripts/cdp has no helper for them): an older one with 2 problems and, after a reply, a newer one with 7, which is what a mod
// reload writes. wavesrv is mocked for what the card asks of it, for this dir and this agent's block only: the snooze file's two
// commands (Read answers the records, Write adds or removes one) and the text typed into the block (recorded, never run: the
// fixture tab has no controller). Everything else goes on to whatever client was installed before. A "fresh mount" (steps 6 and
// 7) is a notice appended to the transcript, as a mod reload would: the card it draws mounts new and asks the Read again.

import { appendFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";

const WAIT_MS = 15000;
const SHORT_MS = 5000;
const MODE_KEY = "agent.chatmode";
const MOCK_KEY = "__chatMemlintCardMock";
const TAG = "chat-memlint-card";
const DAY_MS = 24 * 60 * 60 * 1000;

// the memory dir as the mod spells it: spaces and backslashes, which the notice, the snooze file and both commands carry verbatim
const DIR = "C:\\Users\\fixture user\\.claude\\projects\\C--verify-memlint\\memory";
// what lintMemory finds: one single-line string a problem
const OLDER = ["old-note.md is not in MEMORY.md", "MEMORY.md names gone-note.md, which is not in the memory dir"];
const NEWEST = [
    "feedback_commit.md is not in MEMORY.md",
    "feedback_worktree.md is not in MEMORY.md",
    "project_arc.md names src/old/widget.ts, which is not in the repo",
    "project_plan.md names `task build:old`, which Taskfile.yml no longer has",
    "user_role.md is not in MEMORY.md",
    "MEMORY.md names reference_dash.md, which is not in the memory dir",
    "feedback_style.md names docs/gone.md, which is not in the repo",
];
const FRESH = [
    "feedback_tests.md is not in MEMORY.md",
    "MEMORY.md names project_old.md, which is not in the memory dir",
    "project_x.md names `task gone`, which Taskfile.yml no longer has",
];
// memlint-core.ts's DELETE_CAVEAT, which the Fix prompt carries
const CAVEAT = "deleting a memory is the user's call unless it is a clear duplicate";

// memlint-core.ts memlintNotice: the dir on the first line, a `- ` line a problem
const noticeText = (dir, problems) => `[arc memory lint] ${dir}\n${problems.map((p) => `- ${p}`).join("\n")}`;
// the record Claude Code stores a mod's $.session.append({ type: "system" }) notice as (the /btw notice's shape)
const systemRecord = (content, o) =>
    JSON.stringify({
        type: "system",
        subtype: "informational",
        level: "info",
        isMeta: false,
        content,
        timestamp: o.ts,
        cwd: o.cwd,
        sessionId: JSON.parse(AC.userText("x", o)).sessionId,
    });

// --- page expressions -----------------------------------------------------------------------------------------------------

const layerOf = (id) => `document.querySelector('[data-agent-chat="${id}"]')`;
// every memory lint card of this agent's Chat, in the order the conversation draws them (the newest last)
const cardsOf = (id) => `[...(${layerOf(id)}?.querySelectorAll("[data-chat-memlint]") ?? [])]`;
const stateOf = (card) => `${card}?.getAttribute("data-chat-memlint-state")`;
// what a card shows, to read each step's claims from
const READ = `((c) => {
    if (!c) return null;
    const t = (sel) => c.querySelector(sel)?.textContent.trim() ?? null;
    return {
        state: c.getAttribute("data-chat-memlint-state"),
        title: t("[data-chat-memlint-title]"),
        dir: t("[data-chat-memlint-dir]"),
        problems: [...c.querySelectorAll("[data-chat-memlint-problem]")].map((p) => p.textContent.trim()),
        fold: t("[data-chat-memlint-fold]"),
        fix: t("[data-chat-memlint-fix]"),
        snoozes: [...c.querySelectorAll("[data-chat-memlint-snooze]")].map((b) => [b.getAttribute("data-chat-memlint-snooze"), b.textContent.trim()]),
        undo: c.querySelector("[data-chat-memlint-undo]") != null,
        status: t("[data-chat-memlint-status]"),
        opener: c.querySelector("[data-chat-memlint-open]") != null,
        // the buttons that act on the card: Fix, a snooze, Undo, the fold. The read-only row's open toggle is not one
        actions: c.querySelectorAll("[data-chat-memlint-fix], [data-chat-memlint-snooze], [data-chat-memlint-undo], [data-chat-memlint-fold]").length,
    };
})`;

export default function (kit) {
    const { waveService, polishWaitFor, polishNap, ahReload, GRID_KEY, GRID_EMPTY } = kit;
    const { makeTab, closeTabs } = AC.tabFixtures({ waveService });

    async function shot(h, name) {
        try {
            await h.shot(`cdp-shots/${name}.png`);
        } catch (e) {
            console.error(`${name}: the shot failed: ${e?.message ?? e}`);
        }
    }
    // the Agent surface on this agent, its Chat showing
    async function showChat(h, id) {
        await AC.focusAgent(h, id);
        await h.ev(`(() => { if (window.__arcChatMode?.get(${JSON.stringify(id)}) !== "chat") window.__arcChatMode?.set(${JSON.stringify(id)}, "chat"); return true; })()`);
        return polishWaitFor(h, `!!${layerOf(id)}`, WAIT_MS);
    }
    const read = (h, id, n) => h.ev(`(${READ})(${cardsOf(id)}.at(${n}))`);
    const click = (h, id, n, sel) => h.ev(`(() => { const b = ${cardsOf(id)}.at(${n})?.querySelector(${JSON.stringify(sel)}); b?.click(); return b != null; })()`);
    // a card centred in the scroller, for its shot and for a step that reads where it is
    const reveal = (h, id, n) => h.ev(`(${cardsOf(id)}.at(${n}))?.scrollIntoView({ block: "center" })`);

    // --- the RPC mock -----------------------------------------------------------------------------------------------------

    // `records` is the snooze file's live records for DIR, which Write adds to and removes from and Read answers, unless a step set
    // `answer` (what another session of the project wrote, which Read answers in its place). `calls` is every command seen.
    async function installMock(h, blockId) {
        const got = await AC.agentPage(
            h,
            `const api = (await mod("app/store/wshclientapi.ts")).RpcApi;
            if (!api || typeof api.setMockRpcClient !== "function") return "no-api";
            if (window.${MOCK_KEY}) return "already-installed";
            const block = ${JSON.stringify(blockId)};
            const dir = ${JSON.stringify(DIR)};
            const prev = api.mockClient ?? null;
            const m = { api, prev, calls: [], records: [], answer: null, next: 1 };
            const copy = (v) => JSON.parse(JSON.stringify(v));
            api.setMockRpcClient({
                mockWshRpcCall(client, command, data, opts) {
                    if (command === "readmemlintsnooze" && data?.dir === dir) {
                        m.calls.push({ command, dir: data.dir });
                        return Promise.resolve(copy(m.answer ?? m.records));
                    }
                    if (command === "writememlintsnooze" && data?.dir === dir) {
                        m.calls.push({ command, data: copy(data) });
                        if (data.op === "add") {
                            m.records.push({ id: "snz-" + m.next++, problems: data.problems ?? [], until: data.until ?? null, at: Date.now() });
                        } else if (data.op === "remove") {
                            m.records = m.records.filter((r) => r.id !== data.id);
                        }
                        return Promise.resolve(copy(m.records));
                    }
                    if (command === "controllerinput" && data?.blockid === block) {
                        m.calls.push({ command, input: atob(data.inputdata64 ?? "") });
                        return Promise.resolve(null);
                    }
                    return prev ? prev.mockWshRpcCall(client, command, data, opts) : client.wshRpcCall(command, data, opts);
                },
                mockWshRpcStream(client, command, data, opts) {
                    return prev ? prev.mockWshRpcStream(client, command, data, opts) : client.wshRpcStream(command, data, opts);
                },
            });
            window.${MOCK_KEY} = m;
            return "installed";`
        );
        if (got !== "installed") throw new Error(`the RPC mock: ${got}`);
    }
    const removeMock = (h) =>
        AC.agentPage(
            h,
            `const m = window.${MOCK_KEY};
            if (m) { m.api.setMockRpcClient(m.prev); delete window.${MOCK_KEY}; }
            return true;`
        );
    const callsOf = (h, command) => h.ev(`(window.${MOCK_KEY}?.calls ?? []).filter((c) => c.command === ${JSON.stringify(command)})`);
    const recordsNow = (h) => h.ev(`window.${MOCK_KEY}?.records ?? null`);
    const setAnswer = (h, answer) => h.ev(`(() => { window.${MOCK_KEY}.answer = ${JSON.stringify(answer)}; return true; })()`);
    // what was typed into the block, in order, less the terminal's own focus reports
    const typedInto = (h) =>
        h.ev(
            `(window.${MOCK_KEY}?.calls ?? []).filter((c) => c.command === "controllerinput" && c.input !== "" && !/^\\x1b\\[[IO]$/.test(c.input)).map((c) => c.input)`
        );

    // --- the fixture agent ------------------------------------------------------------------------------------------------

    // The transcript is written, the grid reset (a clean Agent surface), the page reloaded, and one Claude agent made over a real
    // tab with a roster row pointing at the transcript.
    async function arrangeFixture(h) {
        const ctx = { dir: mkdtempSync(join(tmpdir(), `verify-${TAG}-`)), prev: {} };
        let at = "reading the keys";
        try {
            ctx.prev[GRID_KEY] = await h.ev(`localStorage.getItem(${JSON.stringify(GRID_KEY)})`);
            ctx.prev[MODE_KEY] = await h.ev(`localStorage.getItem(${JSON.stringify(MODE_KEY)})`);
            at = "writing the transcript";
            const o = (sec) => ({ cwd: ctx.dir, ts: new Date(Date.now() - 600_000 + sec * 1000).toISOString() });
            ctx.o = o;
            ctx.transcript = AC.writeTranscript(ctx.dir, TAG, [
                systemRecord(noticeText(DIR, OLDER), o(0)),
                AC.userText("go on", o(2)),
                AC.assistantText("Done.", o(5)),
                systemRecord(noticeText(DIR, NEWEST), o(8)),
            ]);
            at = "resetting the grid";
            await h.ev(`localStorage.setItem(${JSON.stringify(GRID_KEY)}, ${JSON.stringify(JSON.stringify(GRID_EMPTY))})`);
            await h.ev(`localStorage.removeItem(${JSON.stringify(MODE_KEY)})`);
            if (!(await ahReload(h))) throw new Error("the page did not come back after the reload");
            // no suggested replies over the box: nothing asks a model
            await h.ev(`(() => { window.__chatSuggestFake = () => []; return true; })()`);
            await h.goto("agent");
            at = "making the tab";
            ctx.tab = await makeTab(h, ctx, { label: "chat memlint card" });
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
                    name: "chat memlint card",
                    blockId: ctx.tab.blockId,
                    transcriptPath: ctx.transcript,
                },
            ]);
            at = "installing the RPC mock";
            await installMock(h, ctx.tab.blockId);
        } catch (e) {
            ctx.arrangeError = `${at}: ${String(e?.message ?? e)}`;
        }
        return ctx;
    }

    async function teardownFixture(h, ctx) {
        const step = async (what, fn) => {
            try {
                await fn();
            } catch (e) {
                console.error(`${TAG} teardown: ${what} failed: ${e?.message ?? e}`);
            }
        };
        await step("remove the RPC mock", () => removeMock(h));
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
    }

    // a step that throws is a failed step, not the end of the run: the ones after it read what they need themselves
    function stepRunner(steps) {
        const rec = (step, ok, detail) => steps.push({ step, ok: ok === true, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
        const run = async (name, fn) => {
            try {
                await fn(name);
            } catch (e) {
                rec(name, false, `the step threw: ${String(e?.message ?? e)}`);
            }
        };
        return { rec, run };
    }

    // --- chat-memlint-card ------------------------------------------------------------------------------------------------

    const memlintCard = {
        name: TAG,
        surface: "agent",
        arrange: (h) => arrangeFixture(h),

        async assert(h, ctx) {
            const steps = [];
            if (ctx.arrangeError != null) {
                steps.push({ step: "0. the fixture agent and its transcript", ok: false, detail: ctx.arrangeError });
                return steps;
            }
            const { rec, run } = stepRunner(steps);
            const A = ctx.tab.tabId;
            await h.cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
            const up = await showChat(h, A);
            await polishWaitFor(h, `${cardsOf(A)}.length === 2`, WAIT_MS);
            const sameList = (a, b) => Array.isArray(a) && a.length === b.length && a.every((s, i) => s === b[i]);

            // 1. the newest card is full, the older one a read-only row
            await run("1. the newest notice is the full card, the older one a collapsed row with no buttons", async (name) => {
                const two = await polishWaitFor(h, `${cardsOf(A)}.length === 2 && ${stateOf(`${cardsOf(A)}.at(-1)`)} === "full"`, WAIT_MS);
                await reveal(h, A, -1);
                await polishNap(500);
                const older = await read(h, A, 0);
                const newest = await read(h, A, -1);
                await shot(h, "chat-memlint-card-1-full");
                rec(
                    `${name}: the newest card (state full) is titled "Memory lint · 7 issues" with the dir, 5 problems, "Show 2 more", Fix and the snoozes 1 day, 7 days and Don't remind again; the older one (state readonly) is titled "Memory lint · 2 issues", draws no problem and no button but its open toggle`,
                    up &&
                        two &&
                        newest?.state === "full" &&
                        newest.title === "Memory lint · 7 issues" &&
                        newest.dir === DIR &&
                        sameList(newest.problems, NEWEST.slice(0, 5)) &&
                        newest.fold === "Show 2 more" &&
                        newest.fix === "Fix" &&
                        sameList(newest.snoozes.map((s) => s.join("=")), ["day=1 day", "week=7 days", "forever=Don't remind again"]) &&
                        older?.state === "readonly" &&
                        older.title === "Memory lint · 2 issues" &&
                        older.problems.length === 0 &&
                        older.opener === true &&
                        older.actions === 0 &&
                        older.fix == null &&
                        older.snoozes.length === 0,
                    { up, two, older, newest }
                );
            });

            // 2. Show 2 more opens all seven
            await run("2. Show 2 more opens all 7 problems", async (name) => {
                const clicked = await click(h, A, -1, "[data-chat-memlint-fold]");
                const opened = await polishWaitFor(h, `${cardsOf(A)}.at(-1)?.querySelectorAll("[data-chat-memlint-problem]").length === 7`, SHORT_MS);
                await polishNap(600);
                const got = await read(h, A, -1);
                await shot(h, "chat-memlint-card-2-all-seven");
                rec(
                    `${name}: after the click the newest card lists all 7 problems in order, its toggle reads "Show less", Fix and the three snoozes are still there`,
                    clicked && opened && sameList(got?.problems, NEWEST) && got.fold === "Show less" && got.fix === "Fix" && got.snoozes.length === 3,
                    { clicked, opened, got }
                );
            });

            // 3. the older card opens to its two problems and has no button
            await run("3. the older card opens to its 2 problems and still has no buttons", async (name) => {
                const clicked = await click(h, A, 0, "[data-chat-memlint-open]");
                const opened = await polishWaitFor(h, `${cardsOf(A)}.at(0)?.querySelectorAll("[data-chat-memlint-problem]").length === 2`, SHORT_MS);
                await reveal(h, A, 0);
                await polishNap(600);
                const got = await read(h, A, 0);
                await shot(h, "chat-memlint-card-3-older-open");
                rec(
                    `${name}: the older card lists its 2 problems, is still readonly, and draws no Fix, snooze, Undo or fold`,
                    clicked && opened && got?.state === "readonly" && sameList(got.problems, OLDER) && got.actions === 0 && got.fix == null && got.snoozes.length === 0,
                    { clicked, opened, got }
                );
            });

            // 4. 7 days collapses the newest card to the snoozed row, with Undo; the mock saw one add
            await run("4. 7 days collapses the card to Snoozed until … with Undo, and wavesrv was asked to add the record", async (name) => {
                await reveal(h, A, -1);
                const before = await h.ev(`Date.now()`);
                const clicked = await click(h, A, -1, '[data-chat-memlint-snooze="week"]');
                const snoozed = await polishWaitFor(h, `${stateOf(`${cardsOf(A)}.at(-1)`)} === "snoozed"`, WAIT_MS);
                // the body folds on the spring: it is gone once the exit ends
                const folded = await polishWaitFor(h, `${cardsOf(A)}.at(-1)?.querySelector("[data-chat-memlint-fix]") == null`, SHORT_MS);
                await polishNap(400);
                const after = await h.ev(`Date.now()`);
                const got = await read(h, A, -1);
                const writes = await callsOf(h, "writememlintsnooze");
                const add = writes[0]?.data;
                await shot(h, "chat-memlint-card-4-snoozed");
                const week = 7 * DAY_MS;
                rec(
                    `${name}: the card's state is snoozed, its row says "Snoozed until …" and has Undo, no Fix or snooze button is left; the mock saw one writememlintsnooze, an add for the dir with the 7 problems and an until about 7 days ahead`,
                    clicked &&
                        snoozed &&
                        folded &&
                        got?.state === "snoozed" &&
                        /^Snoozed until /.test(got.status ?? "") &&
                        got.undo === true &&
                        got.fix == null &&
                        got.snoozes.length === 0 &&
                        writes.length === 1 &&
                        add?.op === "add" &&
                        add.dir === DIR &&
                        sameList(add.problems, NEWEST) &&
                        typeof add.until === "number" &&
                        add.until >= before + week - 1000 &&
                        add.until <= after + week + 1000,
                    { clicked, snoozed, folded, got, writes, before, after }
                );
            });

            // 5. Undo brings the full card back; the mock saw a remove with that id
            await run("5. Undo brings the full card back and wavesrv was asked to remove the record", async (name) => {
                const id = (await recordsNow(h))?.[0]?.id ?? null;
                const clicked = await click(h, A, -1, "[data-chat-memlint-undo]");
                const full = await polishWaitFor(h, `${stateOf(`${cardsOf(A)}.at(-1)`)} === "full"`, WAIT_MS);
                await polishNap(600);
                const got = await read(h, A, -1);
                const writes = await callsOf(h, "writememlintsnooze");
                const remove = writes[1]?.data;
                await shot(h, "chat-memlint-card-5-undone");
                rec(
                    `${name}: the card is full again with Fix and the three snoozes, and the mock's second write is a remove of the record the add made (${id})`,
                    id != null &&
                        clicked &&
                        full &&
                        got?.state === "full" &&
                        got.fix === "Fix" &&
                        got.snoozes.length === 3 &&
                        writes.length === 2 &&
                        remove?.op === "remove" &&
                        remove.dir === DIR &&
                        remove.id === id,
                    { id, clicked, full, got, writes }
                );
            });

            // 6. a record another session wrote: a notice appended as a mod reload would, whose fresh card reads it
            await run("6. a snooze another session of the project pressed shows as the snoozed row on a fresh card", async (name) => {
                const other = { id: "other-session", problems: NEWEST, until: Date.now() + 2 * DAY_MS, at: Date.now() };
                await setAnswer(h, [other]);
                appendFileSync(ctx.transcript, systemRecord(noticeText(DIR, NEWEST), ctx.o(20)) + "\n");
                const three = await polishWaitFor(h, `${cardsOf(A)}.length === 3`, WAIT_MS);
                const snoozed = await polishWaitFor(h, `${stateOf(`${cardsOf(A)}.at(-1)`)} === "snoozed"`, WAIT_MS);
                await reveal(h, A, -1);
                await polishNap(500);
                const states = await h.ev(`${cardsOf(A)}.map((c) => (${READ})(c))`);
                await shot(h, "chat-memlint-card-6-other-session");
                const [a, b, c] = states ?? [];
                rec(
                    `${name}: the new newest card (3 cards now) is snoozed with "Snoozed until …" and Undo; the 7-issue card before it, no longer the newest, agrees (snoozed, no Undo); the older 2-issue one is still readonly`,
                    three &&
                        snoozed &&
                        a?.state === "readonly" &&
                        b?.state === "snoozed" &&
                        b.undo === false &&
                        /^Snoozed until /.test(b.status ?? "") &&
                        c?.state === "snoozed" &&
                        c.undo === true &&
                        /^Snoozed until /.test(c.status ?? "") &&
                        c.title === "Memory lint · 7 issues",
                    { three, snoozed, states }
                );
            });

            // 7. Fix types the prompt into the block and the card collapses to Sent to Claude
            await run("7. Fix types the prompt into the agent and collapses the card to Sent to Claude", async (name) => {
                appendFileSync(ctx.transcript, systemRecord(noticeText(DIR, FRESH), ctx.o(30)) + "\n");
                const four = await polishWaitFor(h, `${cardsOf(A)}.length === 4 && ${stateOf(`${cardsOf(A)}.at(-1)`)} === "full"`, WAIT_MS);
                await reveal(h, A, -1);
                await polishNap(500);
                const fresh = await read(h, A, -1);
                const clicked = await click(h, A, -1, "[data-chat-memlint-fix]");
                const sent = await polishWaitFor(h, `${stateOf(`${cardsOf(A)}.at(-1)`)} === "sent"`, WAIT_MS);
                const folded = await polishWaitFor(h, `${cardsOf(A)}.at(-1)?.querySelector("[data-chat-memlint-fix]") == null`, SHORT_MS);
                await polishNap(400);
                const got = await read(h, A, -1);
                const typed = (await typedInto(h)).join("");
                await shot(h, "chat-memlint-card-7-sent");
                rec(
                    `${name}: the fresh 3-issue card is full; after Fix what was typed into the block holds the dir, the deletion caveat and all 3 problems, and the card's row reads "Sent to Claude" with no Undo, Fix or snooze`,
                    four &&
                        fresh?.state === "full" &&
                        fresh.title === "Memory lint · 3 issues" &&
                        clicked &&
                        sent &&
                        folded &&
                        got?.state === "sent" &&
                        got.status === "Sent to Claude" &&
                        got.undo === false &&
                        got.actions === 0 &&
                        typed.includes(DIR) &&
                        typed.includes(CAVEAT) &&
                        FRESH.every((p) => typed.includes(`- ${p}`)),
                    { four, fresh, clicked, sent, folded, got, typed }
                );
            });

            return steps;
        },

        async teardown(h, ctx) {
            await teardownFixture(h, ctx);
        },
    };

    return [memlintCard];
}
