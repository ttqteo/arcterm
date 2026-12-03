// chat-judge-card: one judge card under the last reply holds both judges (chatjudgeline.tsx `pair`, chatpairmark.tsx
// `embedded`, chatconversation.tsx). The working agent of a pair (pair-fixtures.mjs's roster) has a last reply that asks a
// choice, so Chat holds a light judge record for it and draws the record as the card under that reply; then a judge round
// starts from that same reply, and its line goes in the card's foot under a rule of its own instead of a row beside it.
//   1 card alone     the light pick's card under the last reply, no round line anywhere
//   2 round starts   seeding a reading round from that reply: one line, in the card's frame, marked data-embedded, saying
//                    the judge is reading; the card's row carries the round's bar and band; the card grows on the spring
//                    over several frames, never two lines at once
//   3 judged, narrow the round's judge answers: the line in the foot says the round starts here; with Chat held to 300px the
//                    line's action stays inside the card
//   4 ended          an ended round: still in the foot, its bar grey
//   5 round gone     the pair list empties: the foot closes on the spring and the card is the light card again
//   6 reduced motion under prefers-reduced-motion the foot opens at once
//   7 next turn      a round reading, then the person answers and the agent replies: the old reply's card becomes a line
//                    and the round's line leaves the card for a row of its own; the frames say how long two copies show
// The model's chips and record come from the DEV-only window.__chatSuggestFake / __chatJudgeFake (no haiku runs); the pair
// is the page's dev mock (seedPair) and its commands are stubbed. kit is scenarios.mjs's RT_KIT (polishWaitFor, polishNap).

import { appendFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { agentPage, assistantText, focusAgent, restoreRoster, setRoster, userText, writeTranscript } from "./agent-page-fixtures.mjs";
import { PAIR, ROUND_PROJECT, pairRoster, restorePairRpc, roundView, seedPair, stubPairRpc } from "./pair-fixtures.mjs";

const NAME = "chat-judge-card";
const WAIT_MS = 10_000;
const WINDOW_W = 1600;
const ROUND = "round-card";
const q = JSON.stringify;
const shot = (h, step) => h.shot(`cdp-shots/${NAME}-${step}.png`);

const REQUEST = "chạy lại runner sau vụ river.ai sập";
const REPLY =
    "Có hai hướng trước khi chạy lại. Gỡ retry rồi rerun luôn thì nhanh, nhưng một outage dài vẫn giết lại; làm checkpoint/resume cho bước reselect trước thì chậm hơn chút nhưng crash bước cuối không mất giờ chấm. Bạn muốn gỡ retry rồi rerun luôn, hay làm checkpoint/resume trước?";
const NEXT_REPLY = "Đã thêm checkpoint cho bước reselect, đang chạy lại.";
const CHIPS = [
    { text: "gỡ retry rồi rerun luôn", desc: "Gỡ retry và chạy lại ngay." },
    { text: "làm checkpoint/resume trước", desc: "Thêm checkpoint/resume cho bước reselect rồi mới chạy lại." },
];
const PICK = "làm checkpoint/resume trước";
const REASON = "Outage dài vẫn có thể giết lần chạy, và checkpoint tránh mất hàng giờ chấm.";

const LAYER = `document.querySelector('[data-agent-chat="${PAIR.worker}"]:not([data-chat-leaving])')`;

// What the judge line and the round's lines are, read in one call. `eff` is a mark's opacity as drawn (its own and its
// ancestors' up to the layer), so a copy fading out in a cross-fade counts as shown only while it can be seen.
const READ = `(() => {
    const l = ${LAYER};
    if (!l) return null;
    const flat = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();
    const box = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { l: Math.round(b.left), r: Math.round(b.right), t: Math.round(b.top), b: Math.round(b.bottom), h: Math.round(b.height * 10) / 10 }; };
    const eff = (el) => { let o = 1; for (let e = el; e && e !== l; e = e.parentElement) o *= Number(getComputedStyle(e).opacity); return Math.round(o * 100) / 100; };
    const lines = [...l.querySelectorAll("[data-chat-judge-line]")];
    const line = lines.at(-1) ?? null;
    const frame = line?.querySelector("[data-chat-judge-frame]") ?? null;
    const shell = line?.parentElement ?? null;
    const marks = [...l.querySelectorAll('[data-chat-pair-mark="${ROUND}"]')].map((m) => {
        const action = m.querySelector("[data-chat-pair-mark-open]");
        const row = m.querySelector("[data-chat-pair-mark-text]")?.parentElement ?? m;
        return {
            state: m.getAttribute("data-state"),
            embedded: m.hasAttribute("data-embedded"),
            inFrame: frame?.contains(m) ?? false,
            text: flat(m.querySelectorAll("[data-chat-pair-mark-text]").length ? [...m.querySelectorAll("[data-chat-pair-mark-text]")].at(-1) : m),
            action: action?.getAttribute("data-chat-pair-mark-open") ?? null,
            actionBox: box(action),
            overflow: row.scrollWidth > row.clientWidth + 1,
            box: box(m),
            eff: eff(m),
            rowBar: m.parentElement?.getAttribute("data-chat-pair-bar") ?? null,
        };
    });
    const after = shell ? getComputedStyle(shell, "::after") : null;
    return {
        lines: lines.length,
        look: line?.getAttribute("data-look") ?? null,
        state: line?.getAttribute("data-state") ?? null,
        frame: box(frame),
        // the slot's outer box, which springs between the card and the line (CardSlot)
        slot: box(line?.querySelector("[data-chat-bscard-slot]")),
        shell: box(shell),
        shellBar: shell?.getAttribute("data-chat-pair-bar") ?? null,
        shellBarState: shell?.getAttribute("data-chat-pair-bar-state") ?? null,
        shellBand: after == null ? null : after.backgroundColor,
        marks,
        shown: marks.filter((m) => m.eff > 0.05 && m.box.h > 0).length,
    };
})()`;

// Samples READ's sizes every frame for `ms`: the card frame's height, how many lines of the round there are and how many
// can be seen. window.__jcS.done turns true at the end.
const SAMPLE = (ms) => `(() => {
    const S = (window.__jcS = { frames: [], done: false });
    const t0 = performance.now();
    const tick = () => {
        const r = ${READ};
        S.frames.push({ t: Math.round(performance.now() - t0), h: r?.frame?.h ?? null, slot: r?.slot?.h ?? null, marks: r?.marks.length ?? 0, shown: r?.shown ?? 0, look: r?.look ?? null });
        if (performance.now() - t0 < ${ms}) requestAnimationFrame(tick); else S.done = true;
    };
    requestAnimationFrame(tick);
    return true;
})()`;

// the frames in which the card's height changed, and whether it got there over more than one frame
function growth(frames, key = "h") {
    const hs = frames.map((f) => f[key]).filter((h) => h != null);
    const changes = hs.filter((h, i) => i > 0 && h !== hs[i - 1]).length;
    return { from: hs[0] ?? null, to: hs.at(-1) ?? null, changes, distinct: [...new Set(hs)].length };
}

export default function (kit) {
    const { polishWaitFor, polishNap } = kit;

    const roster = (ctx, patch = {}) =>
        pairRoster(ctx.now, { workerTranscript: ctx.transcript }).map((a) =>
            a.id === PAIR.worker ? { ...a, project: ROUND_PROJECT, cwd: ctx.dir, ...patch } : { ...a, project: ROUND_PROJECT }
        );
    // the round from the last choice reply: roundView's PairView with its first worker message set to that reply's text
    const round = (opts) => {
        const v = roundView(Date.now(), { id: ROUND, from: 0, startedAgo: 9_000, ...opts });
        v.messages[0] = { ...v.messages[0], text: REPLY };
        return v;
    };
    const markFixture = (h, on) =>
        agentPage(
            h,
            `const { setFixtureRoster } = await mod("app/view/agents/agentcontrollerstore.ts");
            const { devMockAgentsAtom } = await mod("app/view/agents/devmock.ts");
            setFixtureRoster(${on ? "true" : "globalStore.get(devMockAgentsAtom) != null"});
            return true;`
        );
    const FAKES = `(() => {
        const CHIPS = ${q(CHIPS)};
        const F = (window.__jcFake = { asked: [], records: {} });
        window.__chatSuggestFake = (d) => {
            F.asked.push({ key: d.key, choice: d.choice });
            if (!d.choice) return { replies: ["ok"] };
            const judge = { key: d.key, ts: Date.now(), question: "gỡ retry hay checkpoint?", recent: [${q(REQUEST)}], options: CHIPS, pick: ${q(PICK)}, reason: ${q(REASON)} };
            F.records[d.key] = judge;
            return { replies: CHIPS.map((c) => c.text), judge };
        };
        window.__chatJudgeFake = (cmd, data) => {
            if (cmd === "list") return { records: Object.values(F.records).filter((r) => r.key.startsWith(data.agentid + ":")) };
            return null;
        };
        return true;
    })()`;

    return [
        {
            name: NAME,
            surface: "agent",
            async arrange(h) {
                const ctx = { dir: mkdtempSync(join(tmpdir(), "verify-chat-judge-card-")) };
                try {
                    await h.goto("agent");
                    await h.cdp("Emulation.setDeviceMetricsOverride", { width: WINDOW_W, height: 950, deviceScaleFactor: 1, mobile: false });
                    ctx.sized = true;
                    ctx.now = Date.now();
                    await markFixture(h, true);
                    ctx.transcript = writeTranscript(ctx.dir, "chat-judge-card-worker", [
                        userText(REQUEST, { cwd: ctx.dir, ts: new Date(ctx.now - 120_000).toISOString() }),
                        assistantText(REPLY, { cwd: ctx.dir, ts: new Date(ctx.now - 100_000).toISOString() }),
                    ]);
                    await h.ev(FAKES);
                    await stubPairRpc(h);
                    await seedPair(h, []);
                    await setRoster(h, roster(ctx));
                    await agentPage(h, `const M = await mod("app/view/agents/chatmodestore.ts"); M.setChatMode(${q(PAIR.worker)}, "chat"); return true;`);
                    await focusAgent(h, PAIR.worker);
                } catch (e) {
                    ctx.arrangeError = String(e?.message ?? e);
                }
                return ctx;
            },
            async assert(h, ctx) {
                const steps = [];
                const rec = (step, ok, detail) => steps.push({ step, ok: ok === true, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
                const run = async (name, fn) => {
                    try {
                        await fn(name);
                    } catch (e) {
                        rec(name, false, `the step threw: ${String(e?.message ?? e)}`);
                    }
                };
                if (ctx.arrangeError != null) {
                    rec("0. arrange", false, ctx.arrangeError);
                    return steps;
                }
                const read = () => h.ev(READ);
                const until = (cond) => polishWaitFor(h, `((s) => !!s && (${cond}))(${READ})`, WAIT_MS);
                const sample = async (ms, act) => {
                    await h.ev(SAMPLE(ms));
                    await act();
                    await polishWaitFor(h, `window.__jcS?.done === true`, ms + 5_000);
                    return h.ev(`window.__jcS.frames`);
                };
                const center = () =>
                    h.ev(`(() => { const el = ${LAYER}?.querySelector("[data-chat-judge-line]"); el?.scrollIntoView({ block: "center" }); return !!el; })()`);

                await run("1. card alone", async (name) => {
                    const ok = await until(`s.look === "card"`);
                    await center();
                    await polishNap(500);
                    const s = await read();
                    await shot(h, "1-card-alone");
                    rec(`${name}: the last reply's judge is the light card (data-look card), no round line is drawn, and the card's row has no bar`, ok && s.lines === 1 && s.marks.length === 0 && s.shellBar == null, s);
                });

                await run("2. round starts", async (name) => {
                    const frames = await sample(1400, () => seedPair(h, [round({})]));
                    await polishNap(300);
                    const s = await read();
                    await shot(h, "2-round-in-card");
                    const g = growth(frames);
                    const m = s.marks[0];
                    rec(
                        `${name}: one round line, in the card's frame and data-embedded, reading ("Judge đang chấm reply này" or the English), with Open pair; the card's row carries the round's live bar and band; the card grew over several frames (${g.from} → ${g.to} px in ${g.changes} changes) and never showed two lines`,
                        s.look === "card" && s.marks.length === 1 && m.inFrame && m.embedded && m.state === "reading" &&
                            /đang chấm|is reading/i.test(m.text) && m.action === "pair" && s.shellBar === ROUND && s.shellBarState === "live" &&
                            s.shellBand != null && s.shellBand !== "rgba(0, 0, 0, 0)" && g.to > g.from && g.changes >= 4 &&
                            frames.every((f) => f.shown <= 1),
                        { s, growth: g }
                    );
                });

                await run("3. judged, narrow", async (name) => {
                    await seedPair(h, [round({ judged: true })]);
                    const ok = await until(`s.marks.length === 1 && s.marks[0].state === "live"`);
                    await polishNap(700);
                    const wide = await read();
                    await shot(h, "3-judged");
                    await h.ev(`(() => { const c = ${LAYER}?.querySelector("[data-chat-conversation]"); if (c) c.style.maxWidth = "300px"; return !!c; })()`);
                    await polishNap(600);
                    await center();
                    await polishNap(300);
                    const narrow = await read();
                    await shot(h, "3-judged-narrow");
                    await h.ev(`(() => { const c = ${LAYER}?.querySelector("[data-chat-conversation]"); c?.style.removeProperty("max-width"); return true; })()`);
                    await polishNap(400);
                    const inside = (s) => s.marks[0].actionBox != null && s.marks[0].actionBox.r <= s.frame.r && s.marks[0].actionBox.l >= s.frame.l;
                    rec(
                        `${name}: the judge answered, the foot reads the round's start and is still in the card; at 300px its Open pair stays inside the card's edges`,
                        ok && wide.marks[0].inFrame && wide.marks[0].embedded && inside(wide) && narrow.marks[0].inFrame && inside(narrow) && !narrow.marks[0].overflow,
                        { wide: wide.marks[0], frameWide: wide.frame, narrow: narrow.marks[0], frameNarrow: narrow.frame }
                    );
                });

                await run("4. ended", async (name) => {
                    await seedPair(h, [round({ ended: true, agreed: 2, open: 1 })]);
                    const ok = await until(`s.marks.length === 1 && s.marks[0].state === "ended"`);
                    await polishNap(800);
                    const s = await read();
                    await shot(h, "4-ended");
                    rec(`${name}: an ended round stays in the card's foot, and the card's row carries its grey bar`, ok && s.marks[0].inFrame && s.shellBarState === "ended", s);
                });

                await run("5. round gone", async (name) => {
                    const frames = await sample(1400, () => seedPair(h, []));
                    await polishNap(300);
                    const s = await read();
                    await shot(h, "5-round-gone");
                    const g = growth(frames);
                    rec(
                        `${name}: the foot closes over several frames (${g.from} → ${g.to} px in ${g.changes} changes), leaving the light card with no line and no bar`,
                        s.look === "card" && s.marks.length === 0 && s.shellBar == null && g.to < g.from && g.changes >= 4,
                        { s, growth: g }
                    );
                });

                await run("6. reduced motion", async (name) => {
                    await h.cdp("Emulation.setEmulatedMedia", { media: "", features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
                    await polishNap(300);
                    const frames = await sample(700, () => seedPair(h, [round({})]));
                    const g = growth(frames);
                    const s = await read();
                    await seedPair(h, []);
                    await polishNap(400);
                    await h.cdp("Emulation.setEmulatedMedia", { media: "", features: [{ name: "prefers-reduced-motion", value: "" }] });
                    rec(`${name}: under reduced motion the foot is at its full height at once (${g.changes} height change(s))`, s.marks.length === 1 && s.marks[0].inFrame && g.changes <= 2, { growth: g, frames: frames.slice(0, 8) });
                });

                await run("6b. cut short", async (name) => {
                    // the round comes, goes and comes back 120 ms apart: it must end as a slow press does, one line in the
                    // foot at the card's full height, with no wrapper left clipped or faded
                    const slow = await read();
                    await seedPair(h, [round({})]);
                    await polishNap(120);
                    await seedPair(h, []);
                    await polishNap(120);
                    await seedPair(h, [round({})]);
                    await until(`s.marks.length === 1`);
                    await polishNap(1500);
                    const s = await read();
                    const stuck = await h.ev(`(() => { const f = ${LAYER}?.querySelector("[data-chat-judge-frame]"); return [...(f?.querySelectorAll("*") ?? [])].filter((e) => e.classList.contains("overflow-hidden") || getComputedStyle(e).opacity !== "1" && !e.closest("[aria-hidden]")).length; })()`);
                    await seedPair(h, []);
                    await polishNap(1200);
                    const back = await read();
                    rec(
                        `${name}: round in, out and in again 120 ms apart ends with one line in the foot at the full card height (${s.frame?.h} px), nothing left clipped or faded; then out, the card is back at ${back.frame?.h} px (it was ${slow.frame?.h})`,
                        s.marks.length === 1 && s.marks[0].inFrame && s.marks[0].eff === 1 && s.frame.h > slow.frame.h && stuck === 0 &&
                            back.marks.length === 0 && back.frame.h === slow.frame.h,
                        { slow: slow.frame, s: s.frame, mark: s.marks[0], stuck, back: back.frame }
                    );
                });

                await run("7. next turn", async (name) => {
                    await seedPair(h, [round({})]);
                    await until(`s.marks.length === 1 && s.marks[0].inFrame`);
                    await polishNap(1200);
                    const frames = await sample(2000, async () => {
                        appendFileSync(
                            ctx.transcript,
                            [
                                userText(PICK, { cwd: ctx.dir, ts: new Date().toISOString() }),
                                assistantText(NEXT_REPLY, { cwd: ctx.dir, ts: new Date(Date.now() + 800).toISOString() }),
                            ].join("\n") + "\n"
                        );
                        await setRoster(h, roster(ctx, { idleSince: Date.now() + 1000 }));
                    });
                    await polishNap(500);
                    const s = await read();
                    await shot(h, "7-next-turn");
                    const doubled = frames.filter((f) => f.shown > 1);
                    const g = growth(frames, "slot");
                    rec(
                        `${name}: the old reply's judge becomes a line and the round's line moves to a row of its own under it (not embedded, carrying the bar); the card springs down to the line (${g.from} → ${g.to} px in ${g.changes} changes); two copies could be seen in ${doubled.length} frame(s)${doubled.length ? ` from ${doubled[0].t} to ${doubled.at(-1).t} ms` : ""}`,
                        s.look === "line" && s.marks.length === 1 && !s.marks[0].embedded && !s.marks[0].inFrame && s.marks[0].rowBar === ROUND &&
                            doubled.length === 0 && g.changes >= 4,
                        { s, doubled: doubled.length, growth: g, frames: frames.filter((f, i) => i < 30 && i % 2 === 0) }
                    );
                });

                return steps;
            },
            async teardown(h, ctx) {
                const failures = [];
                const attempt = async (what, fn) => {
                    try {
                        await fn();
                    } catch (e) {
                        failures.push(`${what}: ${e?.message ?? e}`);
                    }
                };
                await attempt("reduced motion back", () => h.cdp("Emulation.setEmulatedMedia", { media: "", features: [{ name: "prefers-reduced-motion", value: "" }] }));
                if (ctx.sized) await attempt("restore the window size", () => h.cdp("Emulation.clearDeviceMetricsOverride", {}));
                await attempt("drop the fakes", () => h.ev(`(() => { delete window.__chatSuggestFake; delete window.__chatJudgeFake; delete window.__jcFake; delete window.__jcS; return true; })()`));
                await attempt("put the generated pair commands back", () => restorePairRpc(h));
                await attempt("clear the pair mocks", () => seedPair(h, null));
                await attempt("drop the roster", () => restoreRoster(h));
                await attempt("put the fixture flag back", () => markFixture(h, false));
                await attempt("remove the transcript", () => rmSync(ctx.dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 }));
                if (failures.length > 0) throw new Error(failures.join("; "));
            },
        },
    ];
}
