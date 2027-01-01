// chat-pair-worker: what the paired working agent's Chat shows of its pair and of its own unread turns (CHANGELOG
// 2026-11-27/28). One fixture Claude agent over a real tab, the working agent `thesis-draft`, with its judge tab named
// "Judge: thesis-draft" in the roster while the pair still holds the name it joined under (the one the relay fixtures' texts
// carry, claude/arc-view-mod/testdata/pair-relay-*.txt: `notes` since 97e0c601e), as a judge that joined before its label
// reached the roster does. The pair (devMockPairsAtom) is stopped on "no new points" with the judge's
// last reply withheld from the working agent. Nothing runs and nothing is written into ~/.claude/projects.
//   1  a relayed judge card and the brief line name the judge by its live roster name, not the name relayed
//   1b the same once the pair has ended: the cards find the judge's tab in the pair's history
//   2  the withheld judge reply shows under the working agent's reply it answers, marked not sent
//   3  the pinned bar's list holds your prompt with the judge's replies one level in under it, as "Judge & you"
//   4  a judge card's Mark unread shows on hover and puts the pair's seen count back to that reply
//   5  a worker reply's Mark unread shows on hover and raises the worker's unread count, which scrolling does not clear
//   6  the / menu lists /btw for `/b`, and a typed-out `/context ` becomes a command badge
// kit is scenarios.mjs's RT_KIT (polishWaitFor, polishNap, waveService).

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";
import { checks } from "./checks.mjs";
import { waitDrawn } from "./drawn.mjs";
import { restorePairRpc, seedPair, stubPairRpc } from "./pair-fixtures.mjs";

const NAME = "chat-pair-worker";
const WORKER_NAME = "thesis-draft";
const JUDGE_LIVE = "Judge: thesis-draft";
const PAIR_ID = "pair-fx-chat-worker";
const WAIT_MS = 15_000;
const WITHHELD = "No new points: the plan holds as it stands.";
const shot = (h, step) => h.shot(`cdp-shots/${NAME}-${step}.png`);

const fixture = (name) => readFileSync(new URL(`../../claude/arc-view-mod/testdata/${name}.txt`, import.meta.url), "utf8");

// The judge's name as the relayed texts carry it (`From the judge "<name>", 14:09:`): a relayed card finds its judge's tab in
// the pair by that name, so the pair holds the same one. Read from the fixture, not written here: a fixture's rename
// (97e0c601e, lab-report -> notes) left every judge card unnamed by its live name, and the cards then showed the relayed one.
const JUDGE_RELAYED = /^From the judge "((?:[^"\\]|\\.)*)", \d{2}:\d{2}:$/m.exec(fixture("pair-relay-batch"))?.[1];
if (JUDGE_RELAYED == null || JUDGE_RELAYED === "") {
    throw new Error("chat-pair-worker: pair-relay-batch.txt names no judge in a `From the judge` line");
}
const fence = (lang, ...lines) => ["```" + lang, ...lines, "```"].join("\n");
const OWN_LIST = fence("arc-pair", "D1 Pilot on 40 transcripts", "O2 Lock the 0.8 threshold");

function writeFixture(dir) {
    const at = (agoMs) => ({ cwd: dir, ts: new Date(Date.now() - agoMs).toISOString() });
    return AC.writeTranscript(dir, "chat-pair-worker", [
        AC.userText("Plan the pilot with the judge.", at(40 * 60_000)),
        AC.assistantText(`Drafted the plan and put the points to the judge.\n\n${OWN_LIST}`, at(39 * 60_000)),
        AC.userText(fixture("pair-relay-first"), at(30 * 60_000)),
        AC.assistantText("Swapped the steps.", at(29 * 60_000)),
        AC.userText(fixture("pair-relay-batch"), at(20 * 60_000)),
        AC.assistantText("Kept the threshold at 0.8 and wrote it down.", at(19 * 60_000)),
    ]);
}

const msg = (id, from, tab, ts, text, extra = {}) => ({
    id,
    from,
    tab,
    ts,
    text,
    quote: "",
    replyto: "",
    to: "",
    held: [],
    ...extra,
});

function pairOf(workerTab, judgeTab, now) {
    const side = (tab, name) => ({ tab, name, harness: "claude" });
    return {
        id: PAIR_ID,
        project: "fx-chat-pair-worker",
        worker: side(workerTab, WORKER_NAME),
        judges: [side(judgeTab, JUDGE_RELAYED)],
        state: "stopped",
        stopreason: "no-new-points",
        owed: false,
        messagecount: 5,
        lastts: now - 18 * 60_000,
        updatedts: now - 18 * 60_000,
        holdheavy: false,
        tokencap: 0,
        tokens: 0,
        note: "",
        createdts: now - 40 * 60_000,
        messages: [
            msg("m1", "worker", workerTab, now - 39 * 60_000, "Drafted the plan and put the points to the judge."),
            msg("m2", "worker", workerTab, now - 29 * 60_000, "Swapped the steps."),
            msg("m3", "worker", workerTab, now - 19 * 60_000, "Kept the threshold at 0.8 and wrote it down."),
            msg("m4", "judge", judgeTab, now - 18 * 60_000, WITHHELD, { withheld: true }),
            msg("m5", "system", "", now - 18 * 60_000, "Paused: the judge has no new points"),
        ],
        decided: { asks: [], agreed: [], open: [] },
    };
}

const layerOf = (id) => `document.querySelector('[data-agent-chat="${id}"]')`;

// what the worker's Chat shows, read in one call
const seen = (id) => `(() => {
    const layer = ${layerOf(id)};
    const flat = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();
    const cards = [...(layer?.querySelectorAll('[data-chat-relay-msg="judge"]') ?? [])].map((el) => ({
        name: flat(el.querySelector("[data-chat-relay-name]")),
        withheld: el.hasAttribute("data-chat-relay-withheld"),
        text: flat(el),
        pinned: el.hasAttribute("data-user-prompt"),
        unread: el.querySelector("[data-chat-relay-unread]") != null,
    }));
    const withheld = layer?.querySelector("[data-chat-relay-withheld]");
    // the agent reply right before the withheld card, in document order
    let before = null;
    if (withheld != null) {
        const prose = [...layer.querySelectorAll("[data-chat-prose]")].filter(
            (p) => p.compareDocumentPosition(withheld) & Node.DOCUMENT_POSITION_FOLLOWING
        );
        before = flat(prose.at(-1));
    }
    return {
        layer: layer != null,
        cards,
        brief: flat(layer?.querySelector("[data-chat-relay-brief-toggle]")),
        before,
        pins: layer?.querySelectorAll("[data-user-prompt]").length ?? 0,
    };
})()`;

// The pinned band once it has stopped changing: the same single band, fully shown, with the same counter drawn
// BAND_STILL_FRAMES frames in a row. Resolves true then, false after WAIT_MS. Counted in frames, since the band follows a
// scroll one frame later (usePinnedPrompt measures in an animation frame) and the band it replaces takes its exit to leave.
// A band on its way out keeps its one counter and its label for the whole exit (springPop, opacity over 0.14 s and a scale
// spring, about 20 frames), so the same label alone reads as still on a band that is about to go. A frame counts only with
// the band's card (the first element child of [data-pinned-prompt], the springPop element) at computed opacity 1: not
// arriving (opacity rising from 0) and not leaving (falling to 0).
const BAND_STILL_FRAMES = 10;
const bandStill = (id) => `new Promise((resolve) => {
    const l = ${layerOf(id)};
    let last = null;
    let still = 0;
    const timer = setTimeout(() => resolve(false), ${WAIT_MS});
    const tick = () => {
        const counters = l?.querySelectorAll("[data-prompt-counter]") ?? [];
        const bands = l?.querySelectorAll("[data-pinned-prompt]") ?? [];
        const card = bands.length === 1 ? bands[0].firstElementChild : null;
        const shown = card != null && getComputedStyle(card).opacity === "1";
        const label = shown && counters.length === 1 ? counters[0].getAttribute("aria-label") : null;
        still = label != null && label === last ? still + 1 : 0;
        last = label;
        if (still >= ${BAND_STILL_FRAMES}) {
            clearTimeout(timer);
            resolve(true);
            return;
        }
        requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
})`;

// Scrolls the Chat to the middle of the gap between your prompt and the first judge reply after it, the list's first two
// entries (chatconversation.tsx YouBubble, chatpairrelay.tsx ReplyCard: the layer's first two [data-user-prompt]). There the
// view's top is past your prompt's top and short of that reply's, so Chat's pin (topTurnPromptIndex) is on your prompt, index
// 0 and "1 of 4", at rest whatever the window's height; scrolling the reply to the middle of the view instead puts the view's
// top above your prompt in a tall window, where nothing pins. The scroller is the one usePinnedPrompt finds for the
// conversation's root (pinnedpromptbar.tsx scrollParent: the nearest ancestor with overflow-y auto or scroll) and each
// anchor is measured in its content, as usePinnedPrompt measures them. Gives back what it measured and set, or null when
// the layer lacks the two prompts or the scroller.
const scrollToGap = (id) => `(() => {
    const layer = ${layerOf(id)};
    const [first, second] = layer?.querySelectorAll("[data-user-prompt]") ?? [];
    if (first == null || second == null) return null;
    let scroller = null;
    for (let p = (first.closest("[data-chat-conversation]") ?? first).parentElement; p != null; p = p.parentElement) {
        const oy = getComputedStyle(p).overflowY;
        if (oy === "auto" || oy === "scroll") {
            scroller = p;
            break;
        }
    }
    if (scroller == null) return null;
    const top = (el) => el.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
    const bottom = (el) => el.getBoundingClientRect().bottom - scroller.getBoundingClientRect().top + scroller.scrollTop;
    const place = { firstTop: top(first), firstBottom: bottom(first), secondTop: top(second) };
    place.target = (place.firstBottom + place.secondTop) / 2;
    scroller.scrollTop = place.target;
    place.scrollTop = scroller.scrollTop;
    place.scrollHeight = scroller.scrollHeight;
    place.clientHeight = scroller.clientHeight;
    return place;
})()`;

// the open Judge & you list (portalled, so read from the document), by its parts: the title and count over it, each row
// drawn (its tag, level and text), and the fold on your prompt's row
const listRead = `(() => {
    const list = document.querySelector("[data-prompt-list]");
    if (list == null) return null;
    const flat = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();
    const head = list.previousElementSibling;
    const fold = list.querySelector("[data-prompt-fold]");
    return {
        title: flat(head?.children[0]),
        count: flat(head?.children[1]),
        rows: [...list.querySelectorAll("[data-prompt-item]")].map((r) => ({
            tag: flat(r.querySelector("[data-prompt-tag]")),
            level: r.getAttribute("data-prompt-level"),
            text: flat(r.querySelector(":scope > span.truncate")),
        })),
        fold: fold?.getAttribute("data-prompt-fold") ?? null,
        foldCount: flat(list.querySelector("[data-prompt-fold-count]")),
    };
})()`;

export default function (kit) {
    const { polishWaitFor, polishNap } = kit;
    const { makeTab, closeTabs } = AC.tabFixtures(kit);

    const roster = (ctx) => [
        {
            id: ctx.workerTab,
            name: WORKER_NAME,
            project: "fx-chat-pair-worker",
            task: "",
            state: "idle",
            idleSince: Date.now() - 30_000,
            agent: "claude",
            model: "opus",
            blockId: ctx.workerBlock,
            transcriptPath: ctx.path,
        },
        {
            id: ctx.judgeTab,
            name: JUDGE_LIVE,
            project: "fx-chat-pair-worker",
            task: "",
            state: "idle",
            idleSince: Date.now() - 40_000,
            agent: "claude",
            model: "opus",
            blockId: ctx.judgeBlock,
        },
    ];

    return [
        {
            name: NAME,
            surface: "agent",
            async arrange(h) {
                const ctx = { dir: mkdtempSync(join(tmpdir(), "verify-chat-pair-worker-")) };
                try {
                    await h.goto("agent");
                    const worker = await makeTab(h, ctx, { label: WORKER_NAME });
                    const judge = await makeTab(h, ctx, { label: JUDGE_LIVE });
                    ctx.workerTab = worker.tabId;
                    ctx.workerBlock = worker.blockId;
                    ctx.judgeTab = judge.tabId;
                    ctx.judgeBlock = judge.blockId;
                    ctx.path = writeFixture(ctx.dir);
                    await AC.setRoster(h, roster(ctx));
                    await stubPairRpc(h);
                    await seedPair(h, [pairOf(ctx.workerTab, ctx.judgeTab, Date.now())]);
                    await AC.agentPage(
                        h,
                        `const M = await mod("app/view/agents/chatmodestore.ts"); M.setChatMode(${JSON.stringify(ctx.workerTab)}, "chat"); return true;`
                    );
                    await AC.focusAgent(h, ctx.workerTab);
                } catch (e) {
                    ctx.arrangeError = String(e?.message ?? e);
                }
                return ctx;
            },
            async assert(h, ctx) {
                const steps = [];
                // ok is a boolean, or a checks() list (checks.mjs): its verdict, and its named conditions for the report
                const rec = (step, ok, detail) => {
                    const c = typeof ok === "object" && ok != null ? ok : null;
                    steps.push({
                        step,
                        ok: c ? c.ok : ok === true,
                        detail: typeof detail === "string" ? detail : JSON.stringify(detail),
                        ...(c ? { checks: c.list } : {}),
                    });
                };
                if (ctx.arrangeError != null) {
                    rec(`${NAME}: arrange`, false, ctx.arrangeError);
                    return steps;
                }
                const w = ctx.workerTab;
                const until = (cond) => polishWaitFor(h, `((s) => ${cond})(${seen(w)})`, WAIT_MS);
                const run = async (name, fn) => {
                    try {
                        await fn(name);
                    } catch (e) {
                        rec(name, false, `the step threw: ${String(e?.message ?? e)}`);
                    }
                };
                const scrollTo = (sel) =>
                    h.ev(`(() => { const el = ${layerOf(w)}?.querySelector(${JSON.stringify(sel)}); el?.scrollIntoView({ block: "center" }); return !!el; })()`);
                // the pointer over an element's middle, so its :hover (and a group's) applies
                const hover = async (expr) => {
                    const r = await h.ev(`(() => { const el = ${expr}; if (!el) return null; const b = el.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + Math.min(b.height / 2, 30) }; })()`);
                    if (r != null) {
                        await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: r.x, y: r.y });
                    }
                    return r != null;
                };
                const opacityOf = (expr) =>
                    h.ev(`(() => { const el = ${expr}; return el ? getComputedStyle(el).opacity : null; })()`);
                const page = (body) => AC.agentPage(h, body);

                await run("1. judge cards: live name", async (name) => {
                    await until(`s.cards.length >= 3`);
                    await scrollTo('[data-chat-relay="relay"] [data-chat-relay-msg="judge"]');
                    await polishNap(600);
                    const s = await h.ev(seen(w));
                    await shot(h, "1-live-name");
                    rec(
                        `${name}: every judge card is named "${JUDGE_LIVE}" (its tab's name now), none "${JUDGE_RELAYED}" (the name relayed), and the brief line says "paired this agent with ${JUDGE_LIVE}"`,
                        s.cards.length >= 3 && s.cards.every((c) => c.name === JUDGE_LIVE) && s.brief.includes(`paired this agent with ${JUDGE_LIVE}`),
                        { names: s.cards.map((c) => c.name), brief: s.brief }
                    );
                });

                await run("1b. ended pair: live name", async (name) => {
                    // the pair ends: it leaves the active list, and the cards name the judge from the pair's history
                    await seedPair(h, [{ ...pairOf(w, ctx.judgeTab, Date.now()), state: "ended" }]);
                    await polishNap(600);
                    await scrollTo('[data-chat-relay="relay"] [data-chat-relay-msg="judge"]');
                    const ok = await until(`s.cards.length >= 3 && s.cards.every((c) => c.name === ${JSON.stringify(JUDGE_LIVE)})`);
                    const s = await h.ev(seen(w));
                    const open = await h.ev(`${layerOf(w)}?.querySelectorAll('[data-chat-relay-msg="judge"] [data-chat-relay-open]').length ?? 0`);
                    await shot(h, "1b-ended");
                    rec(
                        `${name}: with the pair ended, every judge card is still named "${JUDGE_LIVE}" with its ↗, and the brief line says "paired this agent with ${JUDGE_LIVE}"`,
                        ok && open >= 2 && s.brief.includes(`paired this agent with ${JUDGE_LIVE}`),
                        { names: s.cards.map((c) => c.name), open, brief: s.brief }
                    );
                    await seedPair(h, [pairOf(w, ctx.judgeTab, Date.now())]);
                    await polishNap(400);
                });

                await run("2. withheld reply", async (name) => {
                    await scrollTo("[data-chat-relay-withheld]");
                    await polishNap(600);
                    const s = await h.ev(seen(w));
                    await shot(h, "2-withheld");
                    const c = s.cards.find((x) => x.withheld);
                    rec(
                        `${name}: the judge's withheld reply is a judge card reading "not sent to the agent" with its text, right under the worker's reply "Kept the threshold…"`,
                        c != null && c.text.includes("not sent to the agent") && c.text.includes(WITHHELD) &&
                            (s.before ?? "").includes("Kept the threshold at 0.8"),
                        { card: c, before: s.before }
                    );
                });

                await run("3. jump list: Judge & you", async (name) => {
                    // a place between your prompt and the first judge reply, so the pinned band shows on your prompt at rest
                    // (scrollToGap); its counter opens the list
                    const place = await h.ev(scrollToGap(w));
                    const counter = `${layerOf(w)}?.querySelector("[data-prompt-counter]")`;
                    const band = `(() => { const l = ${layerOf(w)}; return { bands: l?.querySelectorAll("[data-pinned-prompt]").length ?? 0, counters: l?.querySelectorAll("[data-prompt-counter]").length ?? 0, label: l?.querySelector("[data-prompt-counter]")?.getAttribute("aria-label") ?? null }; })()`;
                    // The band follows the scroll a frame later (usePinnedPrompt measures in an animation frame), so right after
                    // it the band of step 2's place is still the only one drawn. Then, if the new place pins another prompt, the
                    // new band arrives while that one leaves (`key={index}`, pinnedpromptbar.tsx), both drawn until the old
                    // one's exit ends, and the first counter in the layer is the leaving band's: a list opened on it goes with
                    // the band. And a band that leaves with none to follow keeps its one counter and label through its exit.
                    // So the counter is pressed once the band has stopped changing and is fully shown (bandStill), not at the
                    // first single band seen.
                    const settled = await h.ev(bandStill(w));
                    const banded = await h.ev(band);
                    await h.ev(`(() => { ${counter}?.click(); return true; })()`);
                    const opened = await polishWaitFor(h, `document.querySelector("[data-prompt-list]") != null`, WAIT_MS);
                    await polishNap(500);
                    // The list puts each judge reply one level in under your prompt before it and opens with only the group of
                    // the entry you are reading unfolded (initialOpenGroups, since f51fb4424): with the band on your prompt, as
                    // here, the three replies sit folded under its row ("3 judge"). Its chevron unfolds them, as you would.
                    const opening = await h.ev(listRead);
                    if (opening?.fold === "folded") {
                        await h.ev(`(() => { document.querySelector('[data-prompt-list] [data-prompt-fold="folded"]')?.click(); return true; })()`);
                        await polishWaitFor(h, `((l) => l?.rows.length === 4)(${listRead})`, WAIT_MS);
                        await polishNap(500);
                    }
                    const l = await h.ev(listRead);
                    const s = await h.ev(seen(w));
                    await shot(h, "3-jump-list");
                    const rows = l?.rows ?? [];
                    const c = checks();
                    c.is("band still before the press", settled === true, banded);
                    c.is("list opened", opened === true, opened);
                    c.eq("title", l?.title, "Judge & you");
                    c.eq("entries", l?.count, "4");
                    if (opening?.fold === "folded") {
                        c.eq("folded under your prompt", opening.foldCount, "3 judge");
                    }
                    c.eq("your prompt unfolded", l?.fold, "open");
                    c.eq("rows (tag:level)", rows.map((r) => `${r.tag}:${r.level}`), ["You:0", "Judge:1", "Judge:1", "Judge:1"]);
                    c.eq("your prompt", rows[0]?.text, "Plan the pilot with the judge.");
                    c.is(
                        "two relayed replies",
                        rows.length === 4 && rows.slice(1, 3).every((r) => r.text !== "" && r.text !== WITHHELD),
                        rows.slice(1, 3).map((r) => r.text)
                    );
                    c.eq("the not-sent reply last", rows[3]?.text, WITHHELD);
                    c.eq("judge cards marked to pin", s.cards.map((x) => x.pinned), [true, true, true]);
                    rec(
                        `${name}: the band's counter opens the list as "Judge & you" with 4 entries: your prompt, and one level in under it the three judge replies (two relayed, then the one not sent), each judge card marked to pin`,
                        c,
                        { place, settled, banded, opened, opening, list: l, pins: s.pins }
                    );
                    // closed by its own counter: Escape here would also take the page back to Cockpit
                    await h.ev(`(() => { ${counter}?.click(); return true; })()`);
                    await polishWaitFor(h, `document.querySelector("[data-prompt-list]") == null`, WAIT_MS);
                });

                await run("4. judge card: Mark unread", async (name) => {
                    await AC.focusAgent(h, w);
                    await scrollTo("[data-chat-relay-withheld]");
                    await polishNap(400);
                    const card = `${layerOf(w)}?.querySelector("[data-chat-relay-withheld]")`;
                    const button = `${card}?.querySelector("[data-chat-relay-unread]")`;
                    // the button's opacity moves only as frames are drawn (a :hover and its 140 ms fade): read it once the card has drawn
                    const drawn4 = await waitDrawn(h, card);
                    const before = await opacityOf(button);
                    await hover(card);
                    await polishNap(400);
                    const drawnAfter4 = await waitDrawn(h, card);
                    const after = await opacityOf(button);
                    await shot(h, "4-judge-unread-hover");
                    await page(`const P = await mod("app/view/agents/pairstore.ts"); globalStore.set(P.pairSeenAtom(${JSON.stringify(PAIR_ID)}), 5); return true;`);
                    await h.ev(`(() => { ${button}?.click(); return true; })()`);
                    await polishNap(400);
                    const seenNow = await page(`const P = await mod("app/view/agents/pairstore.ts"); return globalStore.get(P.pairSeenAtom(${JSON.stringify(PAIR_ID)}));`);
                    rec(
                        `${name}: the mail button sits hidden on the not-sent card and shows on hover; pressed, the pair's seen count drops from 5 to 3 (the reply and the pause after it are new again)`,
                        before === "0" && after === "1" && seenNow === 3,
                        { before, after, seenNow, drawn4, drawnAfter4 }
                    );
                });

                await run("5. worker reply: Mark unread", async (name) => {
                    const prose = `[...(${layerOf(w)}?.querySelectorAll("[data-chat-prose]") ?? [])].find((p) => p.textContent.includes("Swapped the steps."))`;
                    await h.ev(`(() => { ${prose}?.scrollIntoView({ block: "center" }); return true; })()`);
                    await polishNap(400);
                    const button = `${prose}?.querySelector("[data-chat-more]")`;
                    const exists = await h.ev(`(() => ${button} != null)()`);
                    await hover(prose);
                    await polishNap(400);
                    await waitDrawn(h, prose);
                    const shown = await opacityOf(`${prose}?.querySelector("[data-chat-copy]")`);
                    await h.ev(`(() => { ${button}?.click(); return true; })()`);
                    const item = `document.querySelector('[data-context-menu] [data-menu-item="Mark unread from here"]')`;
                    const offered = await polishWaitFor(h, `${item} != null`, WAIT_MS);
                    await shot(h, "5-worker-unread-hover");
                    await h.ev(`(() => { ${item}?.click(); return true; })()`);
                    await polishNap(400);
                    const count = () => page(`const U = await mod("app/view/agents/unreadagentsstore.ts"); return globalStore.get(U.unreadAgentsAtom).get(${JSON.stringify(w)}) ?? 0;`);
                    const n = await count();
                    // scroll to the end: the marked turns stay unread while the agent is on screen
                    await h.ev(`(() => { const last = [...(${layerOf(w)}?.querySelectorAll("[data-chat-prose]") ?? [])].at(-1); last?.scrollIntoView({ block: "end" }); return true; })()`);
                    await polishNap(1200);
                    await waitDrawn(h, layerOf(w));
                    const held = await count();
                    rec(
                        `${name}: under "Swapped the steps." the hover row's … offers Mark unread from here; pressed, the worker's unread count is 2 (that turn and the next), and scrolling to the end leaves it at 2`,
                        exists && shown === "1" && offered && n === 2 && held === 2,
                        { exists, shown, offered, n, held }
                    );
                });

                await run("6. / menu and command badge", async (name) => {
                    const input = `document.querySelector('[data-agent-chat="${w}"] [data-chat-input]') ?? document.querySelector("[data-chat-input]")`;
                    // select the box's own text only: with no box, selectAll would select the whole page
                    const focusInput = () => h.ev(`(() => { const el = ${input}; if (!el) return false; el.focus(); document.execCommand("selectAll"); return true; })()`);
                    await focusInput();
                    await h.cdp("Input.insertText", { text: "/b" });
                    const listed = await polishWaitFor(h, `[...document.querySelectorAll("[data-picker-row]")].some((r) => r.textContent.includes("/btw"))`, WAIT_MS);
                    await polishNap(300);
                    await shot(h, "6a-slash-btw");
                    await focusInput();
                    await h.cdp("Input.insertText", { text: "/context " });
                    const badge = await polishWaitFor(h, `(() => { const el = ${input}; return el?.querySelector('[data-chat-command="context"]') != null; })()`, WAIT_MS);
                    await polishNap(300);
                    await shot(h, "6b-command-badge");
                    // the badge draws the name after a slash icon; the box's text (what is sent) is read from the editor
                    const text = await h.ev(`(() => (${input})?.textContent ?? "")()`);
                    const sent = await h.ev(`(() => { const el = ${input}; return el?.querySelector('[data-chat-command="context"]')?.getAttribute("title") ?? ""; })()`);
                    await focusInput();
                    await h.cdp("Input.insertText", { text: "" });
                    await h.cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 });
                    await h.cdp("Input.dispatchKeyEvent", { type: "keyUp", key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 });
                    rec(
                        `${name}: typing /b lists /btw; typing "/context " turns the leading /context into a command badge (it stands for "/context"), the caret after it`,
                        listed && badge && sent === "/context" && text.startsWith("context"),
                        { listed, badge, text, sent }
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
                await step("clear the pair", () => seedPair(h, null));
                await step("restore the pair commands", () => restorePairRpc(h));
                await step("clear the unread counts", () =>
                    AC.agentPage(h, `const U = await mod("app/view/agents/unreadagentsstore.ts"); globalStore.set(U.unreadAgentsAtom, new Map()); globalStore.set(U.unreadHoldAtom, new Set()); return true;`)
                );
                await step("restore the roster", () => AC.restoreRoster(h));
                await step("drop the focus", () => AC.agentPage(h, `globalStore.set(agentsModel().focusIdAtom, undefined); return true;`));
                await step("close the fixture tabs", () => closeTabs(h, ctx));
                await step("remove the fixture transcript", () => rmSync(ctx.dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 }));
                await step("go home", () => h.goto("cockpit"));
            },
        },
    ];
}
