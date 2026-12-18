// chat-switch-back: where Chat puts its view when the reader comes back to an agent they had drawn far up with Show
// earlier (transcriptplace.ts drawnFrom: a mount draws back to it, reading earlier lines after the kept tail window).
// One long fixture Claude agent (many turns heavy with tool calls, so the window kept on leaving, its last CHUNK_LINES
// lines, holds far fewer turns than were drawn) and a short one to switch to. The reader draws the long one back with
// Show earlier, reads to its end and switches away. Back with nothing new, Chat is at its end. Back after a turn ended
// while away (one unread; that turn is the long one, AWAY_TURN_LINES lines against the other turns' REPLY_LINES, so it is
// taller than the pane and the view can stand at its top), Chat opens at that turn under its "1 new turn" rule, at the top
// of the view, and stays there while the earlier lines are read back in front: not on a turn far above it.
// Then, on the same drawn Chat (the first read and its fill draw the last 5 turns, Question 96 on; step 1's 6 presses
// reach Question 36, and step 4's two reach Question 16): step 4 scrolls to the top by code and presses Show earlier
// twice, and the turn that headed the view stays where it was, 10 more turns drawn above it; step 5 ends one more turn
// (Question 102) at the end, and it adds a turn and drops none from the top; step 6 opens a stretch of tools in the first
// turn drawn (its "Worked for" line, then the stretch's own line) and presses Show earlier once more, which loads 10
// whole turns (Questions 6 to 15): the turn that headed the view stays where it was, and the stretch the reader opened
// is still open, in the same nodes and the same turn, with no other stretch reading open; step 7 presses Show earlier
// at the top while the stretch of the first turn drawn (Question 6) is still springing open, and scrolls the view 20 px
// six times, the first in the press's own task and one on each of the next five frames (120 px in all, whether or not
// the lines have landed): the last 5 turns come in (Questions 1 to 5, the start of the file), the turn that headed the
// view is where those scrolls left it, and the two stretches the reader opened read open.
// The unread count is set on the page's atom while the agent is off screen. Nothing runs and nothing is written into
// ~/.claude/projects.
// kit is scenarios.mjs's RT_KIT (waveService, polishWaitFor, polishNap).

import { appendFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";
import { waitDrawn } from "./drawn.mjs";

const NAME = "chat-switch-back";
const LONG = "switch back long";
const SHORT = "switch back short";
const TURNS = 100; // 100 so that step 6's press loads 10 whole turns (from Question 16) and step 7's reaches Question 1
const TOOLS = 28; // tool calls per turn: ~58 lines a turn, so the 2,000 kept lines hold ~34 turns
const REPLY_LINES = 12; // lines in a turn's reply: the fixture's 100 turns and step 5's turn
// Lines in the reply of the turn that ends while the agent is away (step 3, Question TURNS + 1). It has to be taller than the
// pane: a turn shorter than the pane leaves the view at its end, and then the "1 new turn" rule stands as far down as the
// pane has room for (its top is the pane less what is under it), so its place follows the pane's height and not the rule
// being at the top of the view. A turn this long puts the rule at the top at any pane height up to 1,300 px
const AWAY_TURN_LINES = 40;
const PRESSES = 6; // Show earlier presses: 10 turns each, past what the kept lines hold
const SCROLL_STEP_PX = 20; // step 7's scroll while the earlier lines are read: this much, six times (SCROLLS)
const SCROLLS = 6; // the first in the press's own task, the other five on the next five animation frames
const SCROLLED_MIN_PX = 100; // what step 7 must have moved in all (6 x 20 = 120 less what a scroller may not give)
const WAIT_MS = 20_000;

const layerOf = (id) => `document.querySelector('[data-agent-chat="${id}"]')`;

// what waitDrawn holds still on (it must not throw): the rule's and the pinned prompt's band's place, the geometry the
// step then reads against each other
const stillOf = (id) => `(() => {
    const layer = ${layerOf(id)};
    const at = (el) => {
        const b = el?.getBoundingClientRect();
        return b == null ? null : [b.top, b.bottom];
    };
    return {
        rule: at(layer?.querySelector("[data-chat-unread-rule]")),
        band: at(layer?.querySelector("[data-chat-conversation] > [data-pinned-prompt] > *")),
    };
})()`;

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
        clientHeight: scroller?.clientHeight ?? null, // the pane's height: detail only, to read the rule's top against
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
// open, and whether the stretch's line reads open (aria-expanded) and is shown, and the height of its box of rows (the
// box, [data-chat-tools], is drawn only while the stretch is open: null otherwise)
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
        const box = el.querySelector("[data-chat-tools]");
        const r = line?.getBoundingClientRect();
        turns.push({
            turn: Number(m[1]),
            lineInView: r != null && s != null && r.height > 0 && r.top >= s.top && r.bottom <= s.bottom,
            lineOpen: line?.getAttribute("aria-expanded") === "true",
            stretchOpen: stretch?.getAttribute("aria-expanded") === "true",
            stretchShown: stretch != null && stretch.getClientRects().length > 0,
            stretchHeight: box != null ? Math.round(box.getBoundingClientRect().height * 10) / 10 : null,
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

// the drawn item of turn n as an expression (undefined when that turn is not drawn)
const turnItemOf = (id, n) => `(() => {
    const flat = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();
    const layer = ${layerOf(id)};
    const items = layer ? [...layer.querySelectorAll("[data-chat-conversation] > [data-chat-item]")] : [];
    return items.find((it) => Number(/Turn (\\d+), point/.exec(flat(it))?.[1]) === ${n});
})()`;

// Holds turn n's stretch box ([data-chat-tools], drawn while the stretch is open) and the first row in it
// ([data-chat-step]) on the page as they are now, to tell after a load whether they are the same nodes. null when the turn
// has no box or no row drawn
const tagStretch = (id, n) => `(() => {
    const box = ${turnItemOf(id, n)}?.querySelector("[data-chat-tools]");
    const row = box?.querySelector("[data-chat-step]");
    if (box == null || row == null) return null;
    window.__switchBackNodes = { box, row };
    return { rows: box.querySelectorAll("[data-chat-step]").length, height: Math.round(box.getBoundingClientRect().height * 10) / 10 };
})()`;

// whether the stretch box turn n draws now is the node tagStretch held, and the first row in it too. null when the turn
// has no box drawn or nothing was held
const stretchNodes = (id, n) => `(() => {
    const held = window.__switchBackNodes;
    const box = ${turnItemOf(id, n)}?.querySelector("[data-chat-tools]");
    if (held == null || box == null) return null;
    return { box: box === held.box, row: box.querySelector("[data-chat-step]") === held.row };
})()`;

// Step 7's presses in one page expression, so the frames are counted where they happen: turn n's stretch line is pressed
// (its box springs open), two frames later the top of Question q's row and the box's height are read, Show earlier is
// pressed and the scroller is moved down by SCROLL_STEP_PX in that same task, and then by as much again on each of the
// next SCROLLS - 1 animation frames, whether or not the lines have landed. Each move is read around its own write (what
// the scroller gave, which is the sum `scrolled` of them), with the number of items drawn at the press and at each scroll:
// the first scroll is made in the press's own task, so it is always a scroll while the lines are read (the two counts are
// the same), and where the count goes up says where the lines landed. Why every frame: a `scroll` event comes a frame
// after the scroll, so a hold that notes the place on that event is a frame old, and the last scroll before the lines are
// drawn is the one it undoes. Scrolling on every frame makes some scroll the last before the draw, wherever the draw falls.
// `missing` names what is not drawn
const pressOpeningThenScroll = (id, n, q) => `(async () => {
    const flat = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();
    // one frame; a page that draws none for a second goes on anyway, as chat-calm-work's does
    const frame = () =>
        new Promise((resolve) => {
            const stalled = setTimeout(resolve, 1000);
            requestAnimationFrame(() => {
                clearTimeout(stalled);
                resolve();
            });
        });
    const layer = ${layerOf(id)};
    const scroller = layer?.querySelector("[data-chat-scroller]");
    const items = () => (layer ? [...layer.querySelectorAll("[data-chat-conversation] > [data-chat-item]")] : []);
    const turn = ${turnItemOf(id, n)};
    const line = turn?.querySelector("[data-chat-work] [data-fold]");
    const asked = items().find((el) => flat(el).startsWith("Question ${q}:"));
    const missing = [
        [scroller, "the Chat scroller"],
        [turn, "Turn ${n}"],
        [line, "the line of Turn ${n}'s stretch"],
        [asked, "Question ${q}'s row"],
    ].filter(([node]) => node == null).map(([, what]) => what);
    if (missing.length > 0) return { missing: missing.join(", ") + " not drawn" };
    if (line.getAttribute("aria-expanded") === "true") return { missing: "the stretch of Turn ${n} already reads open: there is no opening to press in" };
    const top = () => Math.round((asked.getBoundingClientRect().top - scroller.getBoundingClientRect().top) * 10) / 10;
    const boxHeight = () => {
        const box = turn.querySelector("[data-chat-tools]");
        return box != null ? Math.round(box.getBoundingClientRect().height * 10) / 10 : null;
    };
    line.click();
    await frame();
    await frame();
    const topAtPress = top();
    const stretchAtPress = boxHeight();
    const earlier = layer.querySelector("[data-chat-earlier]");
    if (earlier == null) return { missing: "the Show earlier button, after the stretch's line was pressed" };
    const itemsAtPress = items().length;
    const moves = [];
    const itemsAtScrolls = [];
    // one scroll: how far the scroller moved (read around the write) and how many items were drawn by then
    const scrollOnce = () => {
        const from = scroller.scrollTop;
        scroller.scrollTop = from + ${SCROLL_STEP_PX};
        moves.push(Math.round((scroller.scrollTop - from) * 10) / 10);
        itemsAtScrolls.push(items().length);
    };
    earlier.click();
    scrollOnce();
    for (let k = 1; k < ${SCROLLS}; k++) {
        await frame();
        scrollOnce();
    }
    return {
        topAtPress,
        stretchAtPress,
        scrolled: Math.round(moves.reduce((sum, m) => sum + m, 0) * 10) / 10,
        moves,
        itemsAtPress,
        itemsAtScrolls,
    };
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

function turnLines(dir, t, replyLines = REPLY_LINES) {
    const lines = [AC.userText(`Question ${t}: walk me through part ${t}.`, at(dir, t))];
    for (let k = 0; k < TOOLS; k++) {
        const id = `toolu_${t}_${k}`;
        lines.push(AC.toolUse(id, "Read", { file_path: `C:\\src\\part${t}\\file${k}.ts` }, at(dir, t)));
        lines.push(AC.toolResult(id, `contents of file ${k}`, at(dir, t)));
    }
    const body = Array.from({ length: replyLines }, (_, p) => `Turn ${t}, point ${p + 1}: one line of the reply.`);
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
                // until turn n is drawn and `cond` (an expression over its turnsIn row, `t`) holds
                const turnsUntil = (n, cond) =>
                    polishWaitFor(h, `((ts) => { const t = ts.find((x) => x.turn === ${n}); return t != null && ${cond}; })(${turnsIn(id)})`, WAIT_MS);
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
                    // the place kept as "at the end" is written one frame after the scroll, and step 2 leaves the agent after it
                    await waitDrawn(h, `${layerOf(id)}?.querySelector("[data-chat-scroller]")`);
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
                    appendFileSync(ctx.path, turnLines(ctx.dir, TURNS + 1, AWAY_TURN_LINES).join("\n") + "\n");
                    await setUnread(h, id, 1);
                    await h.ev(RECORD);
                    await AC.focusAgent(h, id);
                    await until(`s.rule === 1`);
                    await until(`s.questions >= ${drawn}`);
                    await polishNap(1_500);
                    await waitDrawn(h, layerOf(id), stillOf(id));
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
                // has in the window, which every load in front renumbers, and what React draws for it is named by that too:
                // after the load its box and its first row are the nodes the reader had open, not new ones springing open
                // elsewhere. After step 4 the window starts on Question 16, so this press loads 10 whole turns (Questions 6 to
                // 15) and each raw key names the entry that many turns up: on the old code the stretch that read open was the
                // one of an earlier turn (behind its shut Worked line), the turn the reader opened read shut, and the view
                // moved up by the stretch's height (the hold measured the page before the box was drawn again at its height).
                // So the turn that heads the view is read with the stretch open and the view at the top, and again after the
                // load, as step 4 does
                let openedTurn = null; // the turn whose stretch step 6 opened: step 7 finds it still open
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
                    // the Worked line first: while its fold is shut it hides the stretch's line
                    await h.ev(openIn(id, n, "[data-chat-turn-fold]"));
                    const lineUp = await turnsUntil(n, "t.lineOpen && t.stretchShown");
                    await polishNap(500);
                    await h.ev(openIn(id, n, "[data-chat-work] [data-fold]"));
                    const opened = lineUp && (await turnsUntil(n, "t.stretchOpen && t.stretchShown"));
                    await polishNap(500);
                    const openBefore = (await h.ev(turnsIn(id))).filter((t) => t.stretchOpen).map((t) => t.turn);
                    if (!opened) {
                        rec(name, false, { why: `the stretch of Turn ${n} did not read open after the presses (the Worked line opened: ${lineUp})`, turn: n, openBefore });
                        return;
                    }
                    openedTurn = n;
                    await toTop();
                    await polishNap(500);
                    // with the stretch open and the view at the top: the turn that heads the view (the first question drawn), where
                    // it stands, and the stretch's box and first row, held as nodes
                    const head = (await h.ev(seen(id))).firstQuestion;
                    const topBefore = head != null ? await h.ev(topOf(id, head)) : null;
                    const tagged = await h.ev(tagStretch(id, n));
                    if (head == null || topBefore == null || tagged == null) {
                        rec(name, false, {
                            why: `before the press, with the stretch open: the first question drawn is ${head}, its top reads ${topBefore}, and the stretch of Turn ${n} has ${tagged == null ? "no box or no row drawn" : "its box and row"}`,
                            turn: n,
                            head,
                            topBefore,
                            tagged,
                        });
                        return;
                    }
                    // the log is reset here, so the detail lists the scroller's own writes of the press (as steps 3 and 4 do)
                    await h.ev(RECORD);
                    await h.ev(`${layerOf(id)}.querySelector("[data-chat-earlier]")?.click() ?? null`);
                    // fewer than 10 turns may be left above: any increase is the load
                    const loaded = await until(`s.questions > ${before.questions}`);
                    await polishNap(800);
                    const after = await h.ev(seen(id));
                    const topAfter = await h.ev(topOf(id, head));
                    const nodes = await h.ev(stretchNodes(id, n));
                    const turns = await h.ev(turnsIn(id));
                    const log = await h.ev("window.__switchBackLog.slice(-40)");
                    const mine = turns.find((t) => t.turn === n) ?? null;
                    const openAfter = turns.filter((t) => t.stretchOpen).map((t) => t.turn);
                    await h.shot("cdp-shots/chat-switch-back-6-opened-stays.png");
                    rec(
                        `${name}: Show earlier draws more turns above, the turn that headed the view (Question ${head}) stays where it was (under 3 px), Turn ${n}'s stretch (opened by the press) still reads open in the same box and the same first row, and it is the only open stretch drawn`,
                        loaded &&
                            after.questions > before.questions &&
                            mine != null &&
                            mine.stretchOpen &&
                            mine.stretchShown &&
                            openAfter.length === 1 &&
                            openAfter[0] === n &&
                            topAfter != null &&
                            Math.abs(topAfter - topBefore) < 3 &&
                            nodes != null &&
                            nodes.box &&
                            nodes.row,
                        {
                            turn: n,
                            questionsBefore: before.questions,
                            questionsAfter: after.questions,
                            loadedTurns: after.questions - before.questions,
                            openBefore,
                            openAfter,
                            mine,
                            head,
                            topBefore,
                            topAfter,
                            tagged,
                            nodes,
                            log,
                        }
                    );
                });

                // Show earlier pressed while a stretch is still springing open, and the view scrolled on every frame while the lines
                // are read: the place the press notes is noted again as the items are drawn, so the reader's own scroll stands,
                // and a stretch that opens meanwhile (above or below what is in view) is not taken for lines drawn in front.
                // The scrolls are SCROLL_STEP_PX each, the first in the press's own task and one on each of the next five
                // frames, with no wait for the lines: a `scroll` event comes a frame after the scroll, so the last scroll
                // before the draw is the one a hold that noted the place on the event would undo, and scrolling on every
                // frame makes some scroll that one wherever the draw falls (a single scroll a frame after the press tests it
                // only when the lines happen to land in the next frame). After step 6 the window starts on Question 6, with
                // 5 turns above it unread: this press reaches the start of the file
                await run("7. Show earlier pressed while a stretch is still opening, and the view scrolled on every frame while the lines are read", async (name) => {
                    if (openedTurn == null) {
                        rec(name, false, "step 6 opened no stretch, so there is no second open stretch to find after this press");
                        return;
                    }
                    const n = openedTurn;
                    await toTop();
                    await polishNap(500);
                    const before = await h.ev(seen(id));
                    const head = before.firstQuestion;
                    if (!before.earlier || head == null) {
                        rec(name, false, {
                            why: `at the top after step 6, Show earlier is ${before.earlier ? "drawn" : "gone"} and the first question drawn is ${head}: there is no load in front to press`,
                            before,
                        });
                        return;
                    }
                    // the first turn drawn is the turn that heads the view: its Worked line first, then it is left to settle
                    await h.ev(openIn(id, head, "[data-chat-turn-fold]"));
                    const lineUp = await turnsUntil(head, "t.lineOpen && t.stretchShown");
                    await polishNap(500);
                    if (!lineUp) {
                        rec(name, false, { why: `the Worked line of Turn ${head} (the first turn drawn) is not drawn or did not read open`, turn: head, before });
                        return;
                    }
                    await h.ev(RECORD);
                    const pressed = await h.ev(pressOpeningThenScroll(id, head, head));
                    if (pressed == null || pressed.missing != null) {
                        rec(name, false, { why: pressed?.missing ?? "the presses returned nothing", turn: head, before });
                        return;
                    }
                    // the press reaches the start of the file: Show earlier goes with the last of the turns above
                    await until(`!s.earlier && s.firstQuestion === 1`);
                    await polishNap(1_200);
                    const after = await h.ev(seen(id));
                    const topAfter = await h.ev(topOf(id, head));
                    const turns = await h.ev(turnsIn(id));
                    const log = await h.ev("window.__switchBackLog.slice(-40)");
                    const mine = turns.find((t) => t.turn === head) ?? null;
                    const kept = turns.find((t) => t.turn === n) ?? null;
                    const openAfter = turns.filter((t) => t.stretchOpen).map((t) => t.turn);
                    const expected = pressed.topAtPress - pressed.scrolled;
                    // a scroll made after the lines were drawn tests nothing the earlier steps do not: the same count of items
                    // at the first scroll (made in the press's own task) as at the press says that one was made while the
                    // lines were still being read. The counts at the other five say where they landed
                    const whileRead = pressed.itemsAtScrolls[0] === pressed.itemsAtPress;
                    await h.shot("cdp-shots/chat-switch-back-7-opening-and-scrolled.png");
                    rec(
                        `${name}: the press reaches the start of the file (Question 1 drawn, no Show earlier), the turn that headed the view (Question ${head}) stands where the ${pressed.scrolled} px of scrolls (${SCROLLS} of ${SCROLL_STEP_PX}, the first in the press's own task and one on each of the next ${SCROLLS - 1} frames) left it (under 3 px), the first made while the lines were still being read, and the stretches of Turn ${head} (opening at the press) and Turn ${n} (opened in step 6) read open and shown, with no other open`,
                        whileRead &&
                            pressed.scrolled >= SCROLLED_MIN_PX &&
                            topAfter != null &&
                            Math.abs(topAfter - expected) < 3 &&
                            mine != null &&
                            mine.stretchOpen &&
                            mine.stretchShown &&
                            kept != null &&
                            kept.stretchOpen &&
                            kept.stretchShown &&
                            openAfter.length === 2 &&
                            openAfter.includes(head) &&
                            openAfter.includes(n) &&
                            !after.earlier &&
                            after.firstQuestion === 1,
                        {
                            turn: head,
                            keptTurn: n,
                            topAtPress: pressed.topAtPress,
                            topAfter,
                            expected,
                            scrolled: pressed.scrolled,
                            moves: pressed.moves,
                            stretchAtPress: pressed.stretchAtPress,
                            stretchAtEnd: mine?.stretchHeight ?? null,
                            whileRead,
                            itemsAtPress: pressed.itemsAtPress,
                            // the items drawn at each of the six scrolls: where the count goes up is where the lines landed
                            itemsAtScrolls: pressed.itemsAtScrolls,
                            itemsAtEnd: after.items,
                            firstQuestion: after.firstQuestion,
                            earlier: after.earlier,
                            openAfter,
                            mine,
                            kept,
                            log,
                        }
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
