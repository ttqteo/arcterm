// chat-switch-back: where Chat puts its view when the reader comes back to an agent they had drawn far up with Show
// earlier (transcriptplace.ts drawnFrom: a mount draws back to it, reading earlier lines after the kept tail window).
// One long fixture Claude agent (many turns heavy with tool calls, so the window kept on leaving, its last CHUNK_LINES
// lines, holds far fewer turns than were drawn) and a short one to switch to. The reader draws the long one back with
// Show earlier, reads to its end and switches away. Back with nothing new, Chat is at its end. Back after a turn ended
// while away (one unread), Chat opens at that turn under its "1 new turn" rule, at the top of the view, and stays
// there while the earlier lines are read back in front: not on a turn far above it.
// Then, on the same drawn Chat: step 4 scrolls to the top by code and presses Show earlier twice, and the turn that
// headed the view stays where it was, 10 more turns drawn above it; step 5 ends one more turn (Question 92) at the end,
// and it adds a turn and drops none from the top; step 6 opens a stretch of tools in the first turn drawn (its "Worked
// for" line, then the stretch's own line) and presses Show earlier once more: the stretch the reader opened is still
// open, in the same turn, and no other stretch reads open.
// The unread count is set on the page's atom while the agent is off screen. Nothing runs and nothing is written into
// ~/.claude/projects.
// kit is scenarios.mjs's RT_KIT (waveService, polishWaitFor, polishNap).

import { appendFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";

const NAME = "chat-switch-back";
const LONG = "switch back long";
const SHORT = "switch back short";
const TURNS = 90;
const TOOLS = 28; // tool calls per turn: ~58 lines a turn, so the 2,000 kept lines hold ~34 turns
const PRESSES = 6; // Show earlier presses: 10 turns each, past what the kept lines hold
const WAIT_MS = 20_000;

const layerOf = (id) => `document.querySelector('[data-agent-chat="${id}"]')`;

// what the long agent's Chat shows, read in one call
const seen = (id) => `(() => {
    const flat = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();
    const layer = ${layerOf(id)};
    const scroller = layer?.querySelector("[data-chat-scroller]");
    const s = scroller?.getBoundingClientRect();
    const rule = layer?.querySelector("[data-chat-unread-rule]");
    const band = layer?.querySelector("[data-chat-conversation] > [data-pinned-prompt] > *");
    const items = layer ? [...layer.querySelectorAll("[data-chat-conversation] > [data-chat-item]")] : [];
    const top = s == null ? null : items.find((el) => el.getBoundingClientRect().bottom > s.top + 2);
    const asked = items.map((el) => /^Question (\\d+)/.exec(flat(el))).filter((m) => m != null).map((m) => Number(m[1]));
    return {
        items: items.length,
        questions: asked.length,
        firstQuestion: asked.length > 0 ? asked[0] : null,
        lastQuestion: asked.length > 0 ? asked[asked.length - 1] : null,
        earlier: !!layer?.querySelector("[data-chat-earlier]"),
        rule: rule != null ? Number(rule.getAttribute("data-chat-unread-rule")) : null,
        ruleTop: rule != null && s != null ? Math.round(rule.getBoundingClientRect().top - s.top) : null,
        bandBottom: band != null && s != null ? Math.round(band.getBoundingClientRect().bottom - s.top) : null,
        after: flat(rule?.nextElementSibling).slice(0, 40),
        topItem: flat(top).slice(0, 40),
        scrollTop: scroller != null ? Math.round(scroller.scrollTop) : null,
        scrollHeight: scroller?.scrollHeight ?? null,
        atEnd: scroller != null && scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 24,
    };
})()`;

// the top, in px against the scroller's top, of the drawn item whose text starts with `Question n:` (null when it is not
// drawn). The colon keeps Question 1 from matching Question 10
const topOf = (id, n) => `(() => {
    const flat = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();
    const layer = ${layerOf(id)};
    const s = layer?.querySelector("[data-chat-scroller]")?.getBoundingClientRect();
    const row = layer == null ? undefined : [...layer.querySelectorAll("[data-chat-conversation] > [data-chat-item]")].find((el) => flat(el).startsWith("Question ${n}:"));
    return row != null && s != null ? Math.round((row.getBoundingClientRect().top - s.top) * 10) / 10 : null;
})()`;

// The turns drawn, each named by the "Turn N, point" text of its reply. A finished turn folds its tools under one "Worked
// for" line (WorkedLine, [data-chat-turn-fold]), the fold shut until it is pressed; the line of the turn's stretch of
// tools (ChatSteps' [data-fold] in [data-chat-work], the toggle `opened` in chatconversation.tsx holds the press of) is
// there all the same, with no client rects while the fold is shut. So per turn: whether the Worked line is in view and
// open, and whether the stretch's line reads open (aria-expanded) and is shown
const turnsIn = (id) => `(() => {
    const flat = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();
    const layer = ${layerOf(id)};
    const s = layer?.querySelector("[data-chat-scroller]")?.getBoundingClientRect();
    const items = layer ? [...layer.querySelectorAll("[data-chat-conversation] > [data-chat-item]")] : [];
    const turns = [];
    for (const el of items) {
        const m = /Turn (\\d+), point/.exec(flat(el));
        if (m == null) continue;
        const line = el.querySelector("[data-chat-turn-fold]");
        const stretch = el.querySelector("[data-chat-work] [data-fold]");
        const r = line?.getBoundingClientRect();
        turns.push({
            turn: Number(m[1]),
            lineInView: r != null && s != null && r.height > 0 && r.top >= s.top && r.bottom <= s.bottom,
            lineOpen: line?.getAttribute("aria-expanded") === "true",
            stretchOpen: stretch?.getAttribute("aria-expanded") === "true",
            stretchShown: stretch != null && stretch.getClientRects().length > 0,
        });
    }
    return turns;
})()`;

// presses the button `selector` finds in turn n's item, unless it already reads open: the Worked line and the stretch's
// line are both toggles with aria-expanded. null when the turn or the button is not drawn
const openIn = (id, n, selector) => `(() => {
    const flat = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();
    const layer = ${layerOf(id)};
    const items = layer ? [...layer.querySelectorAll("[data-chat-conversation] > [data-chat-item]")] : [];
    const el = items.find((it) => Number(/Turn (\\d+), point/.exec(flat(it))?.[1]) === ${n});
    const button = el?.querySelector(${JSON.stringify(selector)});
    if (button == null) return null;
    if (button.getAttribute("aria-expanded") !== "true") button.click();
    return true;
})()`;

// every scrollTop the Chat scroller is given, and the item at the top of the view after each scroll, from here on
const RECORD = `(() => {
    window.__switchBackLog = [];
    if (window.__switchBackRec) return true;
    window.__switchBackRec = true;
    const desc = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop");
    const isChat = (el) => el instanceof HTMLElement && el.hasAttribute("data-chat-scroller");
    Object.defineProperty(Element.prototype, "scrollTop", {
        configurable: true,
        get() { return desc.get.call(this); },
        set(v) {
            if (!isChat(this)) return desc.set.call(this, v);
            const from = desc.get.call(this);
            desc.set.call(this, v);
            const where = (new Error().stack || "").split("\\n").slice(2, 4).map((l) => l.trim().replace(/^at /, "").replace(/\\(?https?:\\/\\/[^/]+\\//, "(")).join(" < ");
            window.__switchBackLog.push(\`set \${Math.round(from)}→\${Math.round(desc.get.call(this))} of \${this.scrollHeight} by \${where}\`);
        },
    });
    return true;
})()`;

let uuids = 0;
const at = (dir, t) => ({ cwd: dir, ts: new Date(Date.now() - (TURNS - t + 2) * 60_000).toISOString(), uuid: `sb-${++uuids}` });

function turnLines(dir, t) {
    const lines = [AC.userText(`Question ${t}: walk me through part ${t}.`, at(dir, t))];
    for (let k = 0; k < TOOLS; k++) {
        const id = `toolu_${t}_${k}`;
        lines.push(AC.toolUse(id, "Read", { file_path: `C:\\src\\part${t}\\file${k}.ts` }, at(dir, t)));
        lines.push(AC.toolResult(id, `contents of file ${k}`, at(dir, t)));
    }
    const body = Array.from({ length: 12 }, (_, p) => `Turn ${t}, point ${p + 1}: one line of the reply.`);
    lines.push(AC.assistantText([...body, `End of turn ${t}.`].join("\n\n"), at(dir, t)));
    return lines;
}

export default function (kit) {
    const { polishWaitFor, polishNap } = kit;
    const { makeTab, closeTabs } = AC.tabFixtures(kit);

    const setUnread = (h, id, count) =>
        AC.agentPage(
            h,
            `const U = await mod("app/view/agents/unreadagentsstore.ts");
            const next = new Map(globalStore.get(U.unreadAgentsAtom));
            if (${count} > 0) next.set(${JSON.stringify(id)}, ${count}); else next.delete(${JSON.stringify(id)});
            globalStore.set(U.unreadAgentsAtom, next);
            return true;`
        );

    return [
        {
            name: NAME,
            surface: "agent",
            async arrange(h) {
                const ctx = { dir: mkdtempSync(join(tmpdir(), "verify-chat-switch-back-")) };
                try {
                    const lines = [];
                    for (let t = 1; t <= TURNS; t++) {
                        lines.push(...turnLines(ctx.dir, t));
                    }
                    ctx.path = AC.writeTranscript(ctx.dir, "long", lines);
                    ctx.shortPath = AC.writeTranscript(ctx.dir, "short", [
                        AC.userText("Question 1: a short one.", at(ctx.dir, TURNS)),
                        AC.assistantText("A short answer.", at(ctx.dir, TURNS)),
                    ]);
                    await h.goto("agent");
                    const long = await makeTab(h, ctx, { label: LONG });
                    const short = await makeTab(h, ctx, { label: SHORT });
                    ctx.id = long.tabId;
                    ctx.shortId = short.tabId;
                    const row = (tab, name, transcriptPath) => ({
                        id: tab.tabId,
                        name,
                        project: "fx-chat-switch-back",
                        task: "",
                        state: "idle",
                        agent: "claude",
                        model: "opus",
                        activeMs: 60_000,
                        blockId: tab.blockId,
                        transcriptPath,
                    });
                    await AC.setRoster(h, [row(long, LONG, ctx.path), row(short, SHORT, ctx.shortPath)]);
                    await h.cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
                    await h.ev('window.dispatchEvent(new Event("focus"))');
                    await AC.agentPage(
                        h,
                        `const M = await mod("app/view/agents/chatmodestore.ts");
                        M.setChatMode(${JSON.stringify(long.tabId)}, "chat");
                        M.setChatMode(${JSON.stringify(short.tabId)}, "chat");
                        return true;`
                    );
                    await AC.focusAgent(h, long.tabId);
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
                    rec(`${NAME}: arrange`, false, ctx.arrangeError);
                    return steps;
                }
                const id = ctx.id;
                const until = (cond, ms = WAIT_MS) => polishWaitFor(h, `((s) => ${cond})(${seen(id)})`, ms);
                const run = async (name, fn) => {
                    try {
                        await fn(name);
                    } catch (e) {
                        rec(name, false, `the step threw: ${String(e?.message ?? e)}`);
                    }
                };
                const away = async () => {
                    await AC.focusAgent(h, ctx.shortId);
                    await polishWaitFor(h, `!!document.querySelector('[data-agent-chat="${ctx.shortId}"] [data-chat-item]')`, WAIT_MS);
                    await polishNap(500);
                };
                const toEnd = () =>
                    h.ev(`(() => { const s = ${layerOf(id)}.querySelector("[data-chat-scroller]"); s.dispatchEvent(new WheelEvent("wheel", { deltaY: 400, bubbles: true })); s.scrollTop = s.scrollHeight; return true; })()`);

                // by code and with no wheel, so the lazy draw at the top (chatearlier.ts) stays unarmed: only the press draws
                const toTop = () =>
                    h.ev(`(() => { const s = ${layerOf(id)}.querySelector("[data-chat-scroller]"); s.scrollTop = 0; return true; })()`);

                let drawn = 0;
                await run("1. drawn far up, read to the end", async (name) => {
                    await until(`s.items > 0 && s.questions > 0`);
                    await polishNap(1_500); // the fill after the first read
                    for (let p = 0; p < PRESSES; p++) {
                        const before = (await h.ev(seen(id))).questions;
                        await h.ev(`${layerOf(id)}.querySelector("[data-chat-earlier]")?.click() ?? null`);
                        await until(`s.questions > ${before}`);
                        await polishNap(400);
                    }
                    await toEnd();
                    await polishNap(800);
                    const s = await h.ev(seen(id));
                    drawn = s.questions;
                    rec(`${name}: Show earlier ${PRESSES} times draws more turns than the kept lines hold (over 40), and the view is at the end`, s.questions > 40 && s.atEnd, s);
                });

                await run("2. back with nothing new", async (name) => {
                    await away();
                    await h.ev(RECORD);
                    await AC.focusAgent(h, id);
                    await until(`s.questions >= ${drawn}`);
                    await polishNap(1_500);
                    const s = await h.ev(seen(id));
                    const log = await h.ev("window.__switchBackLog.slice(-40)");
                    await h.shot("cdp-shots/chat-switch-back-2-nothing-new.png");
                    rec(`${name}: back on the long agent, the ${drawn} turns are drawn again and the view is still at the end`, s.questions >= drawn && s.atEnd && s.rule == null, { ...s, log });
                });

                await run("3. back after a turn ended while away", async (name) => {
                    await toEnd();
                    await polishNap(500);
                    await away();
                    appendFileSync(ctx.path, turnLines(ctx.dir, TURNS + 1).join("\n") + "\n");
                    await setUnread(h, id, 1);
                    await h.ev(RECORD);
                    await AC.focusAgent(h, id);
                    await until(`s.rule === 1`);
                    await until(`s.questions >= ${drawn}`);
                    await polishNap(1_500);
                    const s = await h.ev(seen(id));
                    const log = await h.ev("window.__switchBackLog.slice(-40)");
                    await h.shot("cdp-shots/chat-switch-back-3-one-new.png");
                    rec(
                        `${name}: Chat opens at the new turn (Question ${TURNS + 1}) under the "1 new turn" rule, the rule at the top of the view just below the pinned prompt's band, with the earlier turns drawn back above it`,
                        s.rule === 1 &&
                            s.after.startsWith(`Question ${TURNS + 1}`) &&
                            s.ruleTop != null &&
                            s.ruleTop >= (s.bandBottom ?? 0) - 4 &&
                            s.ruleTop <= (s.bandBottom ?? 0) + 40 &&
                            s.questions >= drawn,
                        { ...s, log }
                    );
                });

                // Pressed twice: in this fixture the second press loads a window that starts on a prompt and draws from the same
                // raw index as before the press ("you:0"), which the old code took for no change, so it held nothing in place
                // (it named the first drawn item by its raw key, not by its index less keyOffset)
                await run("4. Show earlier at the top keeps the turn that headed the view in place", async (name) => {
                    const presses = [];
                    for (let p = 1; p <= 2; p++) {
                        await toTop();
                        await polishNap(500);
                        const before = await h.ev(seen(id));
                        const question = before.firstQuestion;
                        const topBefore = await h.ev(topOf(id, question));
                        // the log is reset here, so each press's detail lists the scroller's own writes (as step 3 records them)
                        await h.ev(RECORD);
                        await h.ev(`${layerOf(id)}.querySelector("[data-chat-earlier]")?.click() ?? null`);
                        await until(`s.questions > ${before.questions}`);
                        await polishNap(600);
                        const after = await h.ev(seen(id));
                        const topAfter = await h.ev(topOf(id, question));
                        const log = await h.ev("window.__switchBackLog.slice(-40)");
                        presses.push({ press: p, question, before: before.questions, after: after.questions, topBefore, topAfter, log });
                    }
                    await h.shot("cdp-shots/chat-switch-back-4-show-earlier.png");
                    rec(
                        `${name}: on each of two presses 10 more turns are drawn above, and the turn that headed the view stays where it was (under 3 px)`,
                        presses.every(
                            (r) =>
                                r.question != null &&
                                r.after - r.before === 10 &&
                                r.topBefore != null &&
                                r.topAfter != null &&
                                Math.abs(r.topAfter - r.topBefore) < 3
                        ),
                        presses
                    );
                });

                await run("5. a turn that ends while the agent is drawn far up adds a turn and drops none", async (name) => {
                    await toEnd();
                    await polishNap(500);
                    const before = await h.ev(seen(id));
                    appendFileSync(ctx.path, turnLines(ctx.dir, TURNS + 2).join("\n") + "\n");
                    await until(`s.questions > ${before.questions}`);
                    await polishNap(800);
                    const after = await h.ev(seen(id));
                    await h.shot("cdp-shots/chat-switch-back-5-turn-ends.png");
                    rec(
                        `${name}: Question ${TURNS + 2} is drawn at the end, one turn more than before, and the first turn drawn (Question ${before.firstQuestion}) is still the first`,
                        before.questions > 0 &&
                            after.questions - before.questions === 1 &&
                            after.firstQuestion === before.firstQuestion &&
                            after.lastQuestion === TURNS + 2,
                        { before, after }
                    );
                });

                // The stretch the reader opens is held by what it is (chatconversation.tsx `opened`), not by the raw key its item
                // has in the window, which every load in front renumbers. After step 4 the window starts on a prompt with
                // fewer than 10 turns left above it, so this press loads whole turns and each raw key names the entry that many
                // turns up: on the old code the stretch that read open was the one of an earlier turn (behind its shut Worked
                // line), and the turn the reader opened read shut
                await run("6. a stretch the reader opened stays open across Show earlier", async (name) => {
                    await toTop();
                    await polishNap(500);
                    const before = await h.ev(seen(id));
                    if (!before.earlier) {
                        rec(
                            name,
                            false,
                            `Show earlier is gone after step 5: the window already starts the file (first question ${before.firstQuestion}), so there is no load in front to press`
                        );
                        return;
                    }
                    const first = (await h.ev(turnsIn(id))).find((t) => t.lineInView);
                    if (first == null) {
                        rec(name, false, { why: "no drawn turn has its Worked line in view at the top of the window", before });
                        return;
                    }
                    const n = first.turn;
                    const turnsUntil = (cond) =>
                        polishWaitFor(h, `((ts) => { const t = ts.find((x) => x.turn === ${n}); return t != null && ${cond}; })(${turnsIn(id)})`, WAIT_MS);
                    // the Worked line first: while its fold is shut it hides the stretch's line
                    await h.ev(openIn(id, n, "[data-chat-turn-fold]"));
                    const lineUp = await turnsUntil("t.lineOpen && t.stretchShown");
                    await polishNap(500);
                    await h.ev(openIn(id, n, "[data-chat-work] [data-fold]"));
                    const opened = lineUp && (await turnsUntil("t.stretchOpen && t.stretchShown"));
                    await polishNap(500);
                    const openBefore = (await h.ev(turnsIn(id))).filter((t) => t.stretchOpen).map((t) => t.turn);
                    if (!opened) {
                        rec(name, false, { why: `the stretch of Turn ${n} did not read open after the presses (the Worked line opened: ${lineUp})`, turn: n, openBefore });
                        return;
                    }
                    await toTop();
                    await polishNap(500);
                    await h.ev(`${layerOf(id)}.querySelector("[data-chat-earlier]")?.click() ?? null`);
                    // fewer than 10 turns may be left above: any increase is the load
                    const loaded = await until(`s.questions > ${before.questions}`);
                    await polishNap(800);
                    const after = await h.ev(seen(id));
                    const turns = await h.ev(turnsIn(id));
                    const mine = turns.find((t) => t.turn === n) ?? null;
                    const openAfter = turns.filter((t) => t.stretchOpen).map((t) => t.turn);
                    await h.shot("cdp-shots/chat-switch-back-6-opened-stays.png");
                    rec(
                        `${name}: Show earlier draws more turns above, Turn ${n}'s stretch (opened by the press) still reads open, and it is the only open stretch drawn`,
                        loaded &&
                            after.questions > before.questions &&
                            mine != null &&
                            mine.stretchOpen &&
                            mine.stretchShown &&
                            openAfter.length === 1 &&
                            openAfter[0] === n,
                        { turn: n, questionsBefore: before.questions, questionsAfter: after.questions, openBefore, openAfter, mine }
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
                await step("clear the count", () => setUnread(h, ctx.id ?? "", 0));
                await step("end the focus emulation", () => h.cdp("Emulation.setFocusEmulationEnabled", { enabled: false }));
                await step("restore the roster", () => AC.restoreRoster(h));
                await step("drop the focus", () => AC.agentPage(h, `globalStore.set(agentsModel().focusIdAtom, undefined); return true;`));
                await step("close the fixture tabs", () => closeTabs(h, ctx));
                await step("remove the fixture transcripts", () => rmSync(ctx.dir, { recursive: true, force: true }));
                await step("go home", () => h.goto("cockpit"));
            },
        },
    ];
}
