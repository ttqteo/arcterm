// agent-subagents-transcript: a parent's Chat shows its subagents live (docs/superpowers/specs/2026-12-06-kael-subagents-
// transcript-design.md, "CDP scenario"). One working claude agent, "fix-plan-parse", over a real tab, whose transcript and six
// child files are the fixture's (transcript-subagents-fixture.mjs; every file lives in a temp dir teardown removes, nothing
// is written into ~/.claude/projects). The steps, in the order they run:
//
//   1   the rail's Subagents list holds all six children with their states; the audit child (its prompt reworded, so only
//       its meta joins it) reads general-purpose, not a prompt label
//   2   the running Explore's step in Chat: headed Explore, spinning, a ↳ line naming its Grep and 9 tools, Open; the
//       finished Explore reads "done · … · 14 tools" with no spinner
//   3   the audit and research steps are headed general-purpose, research's line names its WebFetch, and the guide's finish
//       notice has Open
//   4   the chat box's background line names the newest running background child with its call and "and 1 more"; the open
//       list gives each row its call and elapsed time
//   5   Open on the running Explore step shows the interior: its header names Explore, its description and "running · … ·
//       9 tools", and there is no composer
//   2b  back in Chat, the fixture moves the Explore on to a Read: the ↳ line cross-fades from the Grep to it (two copies at
//       once, the leaving one's opacity strictly between 0 and 1, sampled every frame) and reads 10 tools
//   6   the fixture finishes it: within 6 s (the 2 s poll) the interior's header reads done, and back in Chat the step's
//       spinner is gone with its line reading done
//   7   with Chat scrolled up, a child opened from a step, Esc returns to Chat with scrollTop within 2 px
//   8   the stopped child reads stopped (muted) in the rail and in its step line, and has no tree row
//
// 2b runs after 5 and before 6, so the Read it adds is in the 10 tools steps 6 and later expect. Nothing here reads a
// Kael-only element: only the DOM hooks of the plan's call 9 and the ones Chat already had. A run agent runs no CDP: the
// plan's Final runs this. kit is scenarios.mjs's RT_KIT (waveService, polishWaitFor, polishNap).

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";
import {
    PARENT_NAME,
    SUBAGENTS,
    advanceFind,
    finishFind,
    writeSubagentsFixture,
} from "./transcript-subagents-fixture.mjs";

const NAME = "agent-subagents-transcript";
const SHOT = (n, what) => `cdp-shots/${NAME}-${n}-${what}.png`;
// the first listing reads every child file, and the parent's own list follows its transcript stream
const LIST_WAIT_MS = 20_000;
const VIEW_WAIT_MS = 10_000;
// a change in a child lands on the 2 s listing poll of the focused parent
const POLL_WAIT_MS = 6_000;
// how long the ↳ line's cross-fade is watched for
const FADE_WAIT_MS = 6_000;
const SCROLL_SETTLE_MS = 400;
const SCROLL_SLACK_PX = 2;
// short enough that the parent's Chat scrolls
const SHORT_VIEW = { width: 1600, height: 520, deviceScaleFactor: 1, mobile: false };
// the runner's pinned viewport (verify.mjs VERIFY_VIEWPORT): a step that changes the size puts this back, since a clear
// would leave the real window's size, where the right rail is collapsed to its icon strip and has no Subagents rows
const PINNED_VIEW = { width: 1600, height: 950, deviceScaleFactor: 1, mobile: false };

const S = SUBAGENTS;
// the state each child correlates to while the parent works: the spawn's result or its notification says success
const WANT_STATES = {
    [S.guide.agentId]: "success",
    [S.tests.agentId]: "success",
    [S.research.agentId]: "working",
    [S.audit.agentId]: "working",
    [S.find.agentId]: "working",
    [S.stopped.agentId]: "stopped",
};

const RAIL = `document.querySelector('aside[aria-label="Agent details"]')`;
const HEADER = `document.querySelector("[data-subagent-header]")`;
const BACK = `document.querySelector('button[title="Back to parent (Esc)"]')`;
const chatOf = (id) => `document.querySelector('[data-agent-chat="${id}"]')`;
const scrollerOf = (id) => `${chatOf(id)}?.querySelector("[data-chat-scroller]")`;
const SHOWN_FN = `const shown = (el) => el?.checkVisibility({ visibilityProperty: true }) === true;`;
const FLAT_FN = `const flat = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();`;

// a linked step's row and the box it shares with its ↳ line and its Open: the row itself when the row is the step's own
// element (it carries data-chat-step), else the row's parent
const STEP = (chatId, sub) => `(() => {
    const row = ${chatOf(chatId)}?.querySelector('[data-chat-step-subagent="${sub.agentId}"]');
    return row == null ? null : { row, box: row.hasAttribute("data-chat-step") ? row.parentElement : row };
})()`;

// what a step row draws for its subagent: its head, whether it spins, its ↳ line and whether it has Open
const stepFacts = (chatId, sub) => `(() => {
    ${FLAT_FN}
    const s = ${STEP(chatId, sub)};
    if (s == null) return null;
    return {
        head: flat(s.row.querySelector('[data-chat-step-chip="text"]')),
        running: s.row.hasAttribute("data-chat-step-running"),
        line: flat(s.box.querySelector("[data-subagent-line]")),
        open: s.box.querySelector('[data-subagent-open="${sub.agentId}"]') != null,
    };
})()`;

// press Open on a linked step
const pressOpen = (chatId, sub) => `(() => {
    const s = ${STEP(chatId, sub)};
    const button = s?.box.querySelector('[data-subagent-open="${sub.agentId}"]');
    button?.click();
    return button != null;
})()`;

// the rail's Subagents rows by child id: state, the words of the row, and the colors of its dot and its state word
const railRows = `(() => {
    ${FLAT_FN}
    const rail = ${RAIL};
    return Object.fromEntries(
        [...(rail?.querySelectorAll("[data-rail-subagent]") ?? [])].map((row) => [
            row.getAttribute("data-rail-subagent"),
            {
                state: row.getAttribute("data-subagent-state"),
                text: flat(row),
                dot: getComputedStyle(row.querySelector("span.rounded-full") ?? row).backgroundColor,
                word: getComputedStyle(row.lastElementChild ?? row).color,
            },
        ])
    );
})()`;

// what the muted token computes to, as a background and as a text color
const MUTED = `(() => {
    const probe = document.createElement("span");
    probe.style.cssText = "background-color: var(--color-muted); color: var(--color-muted)";
    document.body.appendChild(probe);
    const out = { bg: getComputedStyle(probe).backgroundColor, color: getComputedStyle(probe).color };
    probe.remove();
    return out;
})()`;

// a subagent's row in the Agent tree: drawn or not
const treeRow = (agentId) => `(document.querySelector('[data-agent-tree] [data-subagent-row="${agentId}"]') != null)`;

// the chat box's background line: the collapsed line or the open list, each second line (data-chat-bg-sub) apart
const bgFacts = (chatId) => `(() => {
    ${FLAT_FN}
    const box = ${chatOf(chatId)}?.querySelector("[data-chat-box]");
    const bg = box?.querySelector("[data-chat-bg]");
    return {
        state: bg?.getAttribute("data-chat-bg") ?? null,
        count: Number(bg?.getAttribute("data-chat-bg-count") ?? 0),
        name: flat(bg?.querySelector("[data-chat-bg-name]")),
        sub: flat(bg?.querySelector("[data-chat-bg-sub]")),
        more: flat(bg?.querySelector("[data-chat-bg-more]")),
        rows: [...(box?.querySelectorAll("[data-chat-bg-row]") ?? [])].map((r) => ({
            kind: r.getAttribute("data-chat-bg-row"),
            sub: flat(r.querySelector("[data-chat-bg-sub]")),
        })),
    };
})()`;

// the interior's header bar, and whether any composer is on screen
const headerFacts = `(() => {
    ${FLAT_FN}
    ${SHOWN_FN}
    const bar = ${HEADER};
    if (bar == null) return null;
    return {
        shown: shown(bar),
        text: flat(bar),
        state: bar.querySelector("[data-subagent-header-state]")?.getAttribute("data-subagent-header-state") ?? null,
        desc: flat(bar.querySelector("[data-subagent-desc]")),
        facts: flat(bar.querySelector("[data-subagent-facts]")),
        composers: [...document.querySelectorAll("[data-agent-chat-composer], [data-chat-input]")].filter(shown).length,
    };
})()`;

// Starts the cross-fade watch on a step's ↳ line and returns at once; the result is window.__subLineProbe, a promise. It
// samples the line's [data-crossfade] copies every animation frame (a frame that never comes is waited out in 250 ms), and
// ends when one copy under a new key has held for three frames, or at the deadline.
const startFadeProbe = (chatId, sub) => `(() => {
    const copies = () => {
        const s = ${STEP(chatId, sub)};
        return [...(s?.box.querySelectorAll("[data-subagent-line] [data-crossfade]") ?? [])];
    };
    const read = (el) => ({
        key: el.getAttribute("data-crossfade"),
        text: (el.textContent ?? "").replace(/\\s+/g, " ").trim(),
        opacity: Math.round(Number(getComputedStyle(el).opacity) * 1000) / 1000,
    });
    const frame = () =>
        new Promise((resolve) => {
            const timer = setTimeout(resolve, 250);
            requestAnimationFrame(() => {
                clearTimeout(timer);
                resolve();
            });
        });
    const before = copies().map(read);
    window.__subLineProbe = (async () => {
        const out = { before, frames: 0, both: null, fade: null, settled: null, timedOut: false };
        const leavingKey = before[0]?.key;
        const start = performance.now();
        let calm = 0;
        while (performance.now() - start < ${FADE_WAIT_MS}) {
            await frame();
            out.frames++;
            const now = copies().map(read);
            if (now.length >= 2) {
                calm = 0;
                out.both ??= now;
                const leaving = now.find((c) => c.key === leavingKey);
                if (leaving != null && leaving.opacity > 0 && leaving.opacity < 1) {
                    out.fade ??= { leaving, entering: now.find((c) => c.key !== leavingKey) ?? null };
                }
            } else if (now.length === 1 && now[0].key !== leavingKey) {
                calm++;
                out.settled = now[0];
                if (calm >= 3) return out;
            } else {
                calm = 0;
            }
        }
        out.timedOut = true;
        return out;
    })();
    return true;
})()`;

export default function (kit) {
    const { polishWaitFor, polishNap } = kit;
    const { makeTab, closeTabs } = AC.tabFixtures(kit);

    return [
        {
            name: NAME,
            surface: "agent",
            async arrange(h) {
                const ctx = { dir: mkdtempSync(join(tmpdir(), "verify-agent-subagents-transcript-")) };
                // a throw past this point still returns ctx, so teardown undoes whatever was already set
                try {
                    Object.assign(ctx, writeSubagentsFixture(ctx.dir));
                    await h.goto("agent");
                    const { tabId, blockId } = await makeTab(h, ctx, { label: PARENT_NAME });
                    ctx.parentId = tabId;
                    ctx.prevRail = await AC.agentPage(
                        h,
                        `const R = await mod("app/view/agents/railstore.ts");
                        const S = await mod("app/element/railsections.ts");
                        const prev = { visible: globalStore.get(R.railVisibleAtom), sections: globalStore.get(S.railSectionOpenAtom) };
                        globalStore.set(R.railVisibleAtom, true);
                        globalStore.set(S.railSectionOpenAtom, { ...prev.sections, subagents: true });
                        return prev;`
                    );
                    await AC.setRoster(h, [
                        {
                            id: tabId,
                            name: PARENT_NAME,
                            project: "waveterm",
                            task: "fix the plan parse bug",
                            state: "working",
                            activity: "Fixing",
                            agent: "claude",
                            model: "opus",
                            activeMs: 60_000,
                            blockId,
                            transcriptPath: ctx.parentPath,
                        },
                    ]);
                    // Chat, not the terminal, in the agent's centre
                    await AC.agentPage(
                        h,
                        `const M = await mod("app/view/agents/chatmodestore.ts"); M.setChatMode(${JSON.stringify(tabId)}, "chat"); return true;`
                    );
                    await AC.focusAgent(h, tabId);
                    if (!(await polishWaitFor(h, `${chatOf(tabId)} != null`, VIEW_WAIT_MS))) {
                        throw new Error(`Chat never showed for ${PARENT_NAME}`);
                    }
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
                    rec(`${NAME}: arrange the fixture agent`, false, ctx.arrangeError);
                    return steps;
                }
                const id = ctx.parentId;
                // a step that throws (the page went away, a CDP timeout) must not discard the steps recorded so far
                const run = async (name, fn) => {
                    try {
                        await fn(name);
                    } catch (e) {
                        rec(name, false, `the step threw: ${String(e?.message ?? e)}`);
                    }
                };
                const facts = (sub) => h.ev(stepFacts(id, sub));
                const chatShown = `((el) => el?.checkVisibility({ visibilityProperty: true }) === true)(${chatOf(id)})`;
                // the interior's header is up, or the parent's Chat is
                const toChat = async () => {
                    if (await h.ev(`${HEADER} != null`)) {
                        await h.ev(`${BACK}?.click()`);
                    }
                    return polishWaitFor(h, `${HEADER} == null && ${chatShown}`, VIEW_WAIT_MS);
                };
                const openInterior = async (sub) => {
                    const pressed = await h.ev(pressOpen(id, sub));
                    return (
                        pressed &&
                        (await polishWaitFor(h, `((f) => f != null && f.shown)(${headerFacts})`, VIEW_WAIT_MS))
                    );
                };
                const escape = async () => {
                    await h.cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
                    await h.cdp("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
                };

                await run("1. rail", async (name) => {
                    const matches = (rows) =>
                        Object.entries(WANT_STATES).every(([agent, state]) => rows[agent]?.state === state);
                    await polishWaitFor(
                        h,
                        `((rows) => Object.entries(${JSON.stringify(WANT_STATES)}).every(([agent, state]) => rows[agent]?.state === state))(${railRows})`,
                        LIST_WAIT_MS
                    );
                    const rows = await h.ev(railRows);
                    await h.shot(SHOT(1, "rail"));
                    rec(
                        `${name}: the rail's Subagents list holds all six children with their states (the guide and the tests child success, three working, the stopped one stopped), and the audit child reads ${S.audit.type}, not a prompt label`,
                        matches(rows) && rows[S.audit.agentId].text.includes(S.audit.type),
                        Object.fromEntries(Object.entries(rows).map(([agent, r]) => [agent, `${r.state}: ${r.text}`]))
                    );
                });

                await run("2. steps", async (name) => {
                    await polishWaitFor(
                        h,
                        `((f) => f != null && f.line.includes("${S.find.tools} tools"))(${stepFacts(id, S.find)})`,
                        LIST_WAIT_MS
                    );
                    const find = await facts(S.find);
                    const tests = await facts(S.tests);
                    await h.shot(SHOT(2, "steps"));
                    rec(
                        `${name}: the running Explore step is headed Explore and spins, its ↳ line names its Grep and reads ${S.find.tools} tools, and it has Open; the finished Explore reads "done · … · ${S.tests.tools} tools" with no spinner`,
                        find != null &&
                            find.head === S.find.type &&
                            find.running &&
                            find.line.startsWith("↳") &&
                            find.line.includes("Searching") &&
                            find.line.includes(S.find.current.input.pattern) &&
                            find.line.includes(`${S.find.tools} tools`) &&
                            find.open &&
                            tests != null &&
                            tests.head === S.tests.type &&
                            !tests.running &&
                            new RegExp(`^↳ done\\b.*\\b${S.tests.tools} tools$`).test(tests.line),
                        { find, tests }
                    );
                });

                await run("3. background steps and the finish notice", async (name) => {
                    const audit = await facts(S.audit);
                    const research = await facts(S.research);
                    const notice = await h.ev(
                        `${chatOf(id)}?.querySelector('[data-task-notification] [data-subagent-open="${S.guide.agentId}"]') != null`
                    );
                    await h.shot(SHOT(3, "background"));
                    rec(
                        `${name}: the audit and research steps are headed ${S.audit.type}, research's line names its WebFetch, and the guide's finish notice has Open`,
                        audit != null &&
                            audit.head === S.audit.type &&
                            research != null &&
                            research.head === S.research.type &&
                            research.line.includes("Fetching") &&
                            research.line.includes("apple.com") &&
                            notice,
                        { audit, research, notice }
                    );
                });

                await run("4. background line", async (name) => {
                    const lead = S.audit.current.input.file_path.split("\\").pop();
                    await polishWaitFor(h, `((b) => b.state === "closed" && b.count === 2)(${bgFacts(id)})`, LIST_WAIT_MS);
                    const closed = await h.ev(bgFacts(id));
                    await h.shot(SHOT(4, "bg-closed"));
                    await h.ev(`${chatOf(id)}?.querySelector('[data-chat-bg="closed"]')?.click()`);
                    await polishWaitFor(h, `((b) => b.state === "open" && b.rows.length === 2)(${bgFacts(id)})`, VIEW_WAIT_MS);
                    const open = await h.ev(bgFacts(id));
                    await h.shot(SHOT(4, "bg-open"));
                    await h.ev(`${chatOf(id)}?.querySelector("[data-chat-bg-fold]")?.click()`);
                    const elapsed = /\b\d+\s?[smh]\b/;
                    rec(
                        `${name}: the collapsed line names the newest running background child (the audit) with its call and "and 1 more"; the open list gives each row its call and its elapsed time`,
                        closed.state === "closed" &&
                            closed.count === 2 &&
                            closed.name === S.audit.type &&
                            closed.sub.includes("Reading") &&
                            closed.sub.includes(lead) &&
                            closed.more.endsWith("and 1 more") &&
                            open.state === "open" &&
                            open.rows.length === 2 &&
                            open.rows.every((r) => r.kind === "subagent" && elapsed.test(r.sub)) &&
                            open.rows[0].sub.includes("Reading") &&
                            open.rows[1].sub.includes("Fetching"),
                        { closed, open }
                    );
                });

                await run("5. interior", async (name) => {
                    const opened = await openInterior(S.find);
                    await polishWaitFor(
                        h,
                        `((f) => f != null && f.facts.includes("${S.find.tools} tools"))(${headerFacts})`,
                        LIST_WAIT_MS
                    );
                    const header = await h.ev(headerFacts);
                    await h.shot(SHOT(5, "interior"));
                    rec(
                        `${name}: Open on the running Explore step shows the interior, its header naming Explore, the parent, its description and "running · … · ${S.find.tools} tools", with no composer`,
                        opened &&
                            header != null &&
                            header.shown &&
                            header.text.includes(S.find.type) &&
                            header.text.includes(PARENT_NAME) &&
                            header.state === "working" &&
                            header.desc.includes(S.find.description) &&
                            new RegExp(`^running\\b.*\\b${S.find.tools} tools$`).test(header.facts) &&
                            header.composers === 0,
                        { opened, header }
                    );
                });

                await run("2b. cross-fade", async (name) => {
                    const inChat = await toChat();
                    await h.ev(startFadeProbe(id, S.find));
                    advanceFind(ctx.childPaths.find);
                    const probe = await h.ev("window.__subLineProbe");
                    await h.ev("delete window.__subLineProbe");
                    const find = await facts(S.find);
                    await h.shot(SHOT("2b", "crossfade"));
                    const before = probe?.before ?? [];
                    rec(
                        `${name}: with the Explore moved on to a Read, its ↳ line cross-fades from the Grep to it (two copies at once, the leaving one's opacity strictly between 0 and 1) and reads ${S.find.tools + 1} tools, still spinning`,
                        inChat &&
                            probe != null &&
                            before.length === 1 &&
                            before[0].text.includes("Searching") &&
                            probe.fade != null &&
                            probe.settled != null &&
                            probe.settled.key !== before[0].key &&
                            probe.settled.text.includes("Reading") &&
                            probe.settled.text.includes(S.find.next.input.file_path.split("\\").pop()) &&
                            find != null &&
                            find.running &&
                            find.line.includes(`${S.find.tools + 1} tools`),
                        { inChat, probe, find }
                    );
                });

                await run("6. finished", async (name) => {
                    // the interior again, now on the Read: the header's count follows the call that moved on
                    const opened = (await h.ev(`${HEADER} != null`)) || (await toChat() && (await openInterior(S.find)));
                    const before = await h.ev(headerFacts);
                    finishFind(ctx.childPaths.find);
                    const landed = await polishWaitFor(h, `${headerFacts}?.state === "done"`, POLL_WAIT_MS);
                    const header = await h.ev(headerFacts);
                    await h.shot(SHOT(6, "interior-done"));
                    const back = await toChat();
                    const find = await facts(S.find);
                    await h.shot(SHOT(6, "step-done"));
                    rec(
                        `${name}: within ${POLL_WAIT_MS / 1000} s of the child finishing the header reads done with ${S.find.tools + 1} tools, and back in Chat the step's spinner is gone with its line reading done`,
                        opened &&
                            before?.state === "working" &&
                            before.facts.includes(`${S.find.tools + 1} tools`) &&
                            landed &&
                            new RegExp(`^done\\b.*\\b${S.find.tools + 1} tools$`).test(header?.facts ?? "") &&
                            back &&
                            find != null &&
                            !find.running &&
                            new RegExp(`^↳ done\\b.*\\b${S.find.tools + 1} tools$`).test(find.line),
                        { opened, before, landed, header, back, find }
                    );
                });

                await run("7. scroll", async (name) => {
                    await toChat();
                    await h.cdp("Emulation.setDeviceMetricsOverride", SHORT_VIEW);
                    try {
                        await polishNap(SCROLL_SETTLE_MS);
                        const size = await h.ev(`(() => {
                            const el = ${scrollerOf(id)};
                            if (el == null) return null;
                            el.scrollTop = Math.round((el.scrollHeight - el.clientHeight) / 2);
                            return { scrollHeight: el.scrollHeight, clientHeight: el.clientHeight };
                        })()`);
                        await polishNap(SCROLL_SETTLE_MS);
                        const top = await h.ev(`${scrollerOf(id)}?.scrollTop ?? null`);
                        const opened = await openInterior(S.tests);
                        const hidden = await h.ev(`!((el) => el?.checkVisibility({ visibilityProperty: true }) === true)(${scrollerOf(id)})`);
                        await h.shot(SHOT(7, "over-scrolled-chat"));
                        await escape();
                        const back = await polishWaitFor(
                            h,
                            `${HEADER} == null && ((el) => el?.checkVisibility({ visibilityProperty: true }) === true)(${scrollerOf(id)})`,
                            VIEW_WAIT_MS
                        );
                        await polishNap(SCROLL_SETTLE_MS);
                        const after = await h.ev(`${scrollerOf(id)}?.scrollTop ?? null`);
                        await h.shot(SHOT(7, "back"));
                        rec(
                            `${name}: with Chat scrolled up and a child opened from a step, Esc returns to Chat with scrollTop within ${SCROLL_SLACK_PX} px of where it was`,
                            top > 0 && opened && hidden && back && after != null && Math.abs(after - top) <= SCROLL_SLACK_PX,
                            { size, top, opened, hidden, back, after }
                        );
                    } finally {
                        await h.cdp("Emulation.setDeviceMetricsOverride", PINNED_VIEW).catch(() => {});
                    }
                });

                await run("8. stopped", async (name) => {
                    await toChat();
                    // the pinned size is back from step 7, and the rail opens out again before its rows can be read
                    await polishWaitFor(
                        h,
                        `((rows) => rows[${JSON.stringify(S.stopped.agentId)}]?.state === "stopped")(${railRows})`,
                        VIEW_WAIT_MS
                    );
                    const muted = await h.ev(MUTED);
                    const rows = await h.ev(railRows);
                    const rail = rows[S.stopped.agentId];
                    const step = await facts(S.stopped);
                    const stoppedInTree = await h.ev(treeRow(S.stopped.agentId));
                    // a working child's row is the control: the tree is drawn, and only the stopped child is missing from it
                    const auditInTree = await h.ev(treeRow(S.audit.agentId));
                    await h.shot(SHOT(8, "stopped"));
                    rec(
                        `${name}: the stopped child reads stopped (muted) in the rail and in its step line, which does not spin, and has no tree row`,
                        rail != null &&
                            rail.state === "stopped" &&
                            rail.text.endsWith("stopped") &&
                            rail.dot === muted.bg &&
                            rail.word === muted.color &&
                            step != null &&
                            !step.running &&
                            /^↳ stopped\b/.test(step.line) &&
                            auditInTree &&
                            !stoppedInTree,
                        { muted, rail, step, stoppedInTree, auditInTree }
                    );
                });

                return steps;
            },
            // best-effort, so one failed step does not strand the rest
            async teardown(h, ctx) {
                const step = async (what, fn) => {
                    try {
                        await fn();
                    } catch (e) {
                        console.error(`${NAME} teardown: ${what} failed: ${e?.message ?? e}`);
                    }
                };
                await step("close the subagent interior", () =>
                    AC.agentPage(
                        h,
                        `const S = await mod("app/view/agents/subagentsstore.ts");
                        globalStore.set(S.focusSubagentAtom, null);
                        return true;`
                    )
                );
                await step("clear the window size", () => h.cdp("Emulation.clearDeviceMetricsOverride"));
                await step("restore the roster", () => AC.restoreRoster(h));
                await step("close the fixture tab", () => closeTabs(h, ctx));
                if (ctx.prevRail !== undefined) {
                    await step("restore the rail", () =>
                        AC.agentPage(
                            h,
                            `const R = await mod("app/view/agents/railstore.ts");
                            const S = await mod("app/element/railsections.ts");
                            globalStore.set(R.railVisibleAtom, ${JSON.stringify(ctx.prevRail?.visible)});
                            globalStore.set(S.railSectionOpenAtom, ${JSON.stringify(ctx.prevRail?.sections ?? {})});
                            return true;`
                        )
                    );
                }
                await step("remove the fixture transcripts", () => rmSync(ctx.dir, { recursive: true, force: true }));
                await step("go home", () => h.goto("cockpit"));
            },
        },
    ];
}
