// chat-pair-blocks: Chat's pair cards (docs/superpowers/specs/2026-11-25-chat-pair-blocks-design.md,
// frontend/app/view/agents/pairblocks.ts / chatpairblock.tsx). One fixture Claude agent over a real tab, whose transcript
// (a temp file) holds two replies that end with a ```arc-pair list, then two that hold a ```arc-judge fence (a judge writes
// them in its own Chat; drawn here beside the lists so one agent shows every card): edits with claims, and edits that keep
// every item. The agent is the working agent of
// a pair in the page's dev mock (devMockPairsAtom), whose server view is the newest list with the judge's marks overlaid:
// D2 reopened, a judge's new point, A6 not answered yet. The newest list draws in full with Agreed folded (and opened on a
// press), the earlier list as one folded row (opened on a press), the judge's fences as their edits cards (a row's claims
// open on a press, the keeps fold into one Kept row that opens on a press, the all-keep card says No edits), and a chip
// answers both sides through PairSayCommand (stubbed: nothing is sent). Nothing runs and nothing is written into
// ~/.claude/projects.
// kit is scenarios.mjs's RT_KIT (polishWaitFor, polishNap, waveService).

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";
import { checks } from "./checks.mjs";
import { pairRpcCalls, restorePairRpc, seedPair, stubPairRpc } from "./pair-fixtures.mjs";

const NAME = "chat-pair-blocks";
const AGENT_NAME = "pair blocks";
const SESSION = "chat-pair-blocks";
const PAIR_ID = "pair-fx-chat-blocks";
const JUDGE_TAB = "4c6ba858-0d7e-4f31-8a90-b1c2d3e4f5a6";
const WAIT_MS = 15_000;
const shot = (h, step) => h.shot(`cdp-shots/${NAME}-${step}.png`);

const fence = (lang, ...lines) => ["```" + lang, ...lines, "```"].join("\n");

const OLDER = fence(
    "arc-pair",
    "D1 Lock the §16 threshold before the pilot",
    "O2 Pilot cases outside the 305 test split",
    "O3 Estimate the Docker hours",
    "A4 Run the probe now or after the benign gate? [Now | After the gate]"
);
const NEWEST = fence(
    "arc-pair",
    "D1 Lock the §16 threshold before the pilot — you sign §16",
    "D2 Pilot cases outside the 305 test split",
    "D3 Docker hours are 11 for the full run",
    "O5 Does §16.8 cover PREREG §16.5?",
    "A6 Is a 50% compliance threshold fine? -- the judge said 'for example 50%' [50%, go on | Keep 70%]"
);
// the judge's edits, in the list's order: a keep, a change with a wrong and a held claim (open at first), a drop whose one
// claim is held (folded), an add; a claim before the first edit stands under the whole reply. Dropping O5 (an open item)
// leaves the server's Decided as the mock has it.
const JUDGE = fence(
    "arc-judge",
    "unverified: the 11 Docker hours hold for the full run — not re-measured",
    "keep D1 — you sign §16 before the pilot",
    "change D2: draw the pilot cases from the dev split only — the dev split overlaps the test split on 9 cases",
    "  wrong: the pilot cases are outside the test split — split.py:41 samples from both",
    "  held: — split.py:12 the test split has 305 cases",
    "drop O5 — §16.8 already covers PREREG §16.5",
    "  held: — PREREG.md:41 §16.8 names §16.5",
    "add: log the two dropped cases before McNemar — McNemar needs paired cases"
);
const KEPT = fence("arc-judge", "keep D1", "keep D3 — the hours are measured", "summary: Both agree; A6 waits on you.", "no new points");

function writeFixture(dir) {
    const at = (agoMs) => ({ cwd: dir, ts: new Date(Date.now() - agoMs).toISOString() });
    return AC.writeTranscript(dir, SESSION, [
        AC.userText("Plan the oracle-tightening run with the judge.", at(30 * 60_000)),
        AC.assistantText(`Read the judge's three points.\n\n${OLDER}`, at(29 * 60_000)),
        AC.userText("Go on.", at(20 * 60_000)),
        AC.assistantText(`Checked the Docker cost and the split.\n\n${NEWEST}`, at(19 * 60_000)),
        AC.assistantText(`The judge's marks, as it wrote them:\n\n${JUDGE}`, at(18 * 60_000)),
        AC.assistantText(`The judge's next marks:\n\n${KEPT}`, at(17 * 60_000)),
    ]);
}

const item = (num, kind, text, extra = {}) => ({
    num,
    kind,
    text,
    note: "",
    chips: [],
    msgid: "",
    reopenedby: "",
    newby: "",
    answer: "",
    ...extra,
});

// the pair as wavesrv would send it: the newest list is its anchor, and the judge's marks are overlaid on it
function pairOf(workerTab, now) {
    const side = (tab, name) => ({ tab, name, harness: "claude" });
    return {
        id: PAIR_ID,
        project: "fx-chat-pair",
        worker: side(workerTab, AGENT_NAME),
        judges: [side(JUDGE_TAB, `Judge: ${AGENT_NAME}`)],
        state: "relaying",
        stopreason: "",
        owed: false,
        messagecount: 0,
        lastts: now,
        holdheavy: false,
        tokencap: 0,
        tokens: 0,
        note: "",
        createdts: now - 30 * 60_000,
        messages: [],
        decided: {
            asks: [
                item(6, "asks", "Is a 50% compliance threshold fine?", {
                    note: "the judge said 'for example 50%'",
                    chips: ["50%, go on", "Keep 70%"],
                }),
            ],
            agreed: [
                item(1, "agreed", "Lock the §16 threshold before the pilot", { note: "you sign §16" }),
                item(3, "agreed", "Docker hours are 11 for the full run"),
            ],
            open: [
                item(2, "open", "Pilot cases outside the 305 test split", { reopenedby: JUDGE_TAB }),
                item(5, "open", "Does §16.8 cover PREREG §16.5?"),
                item(0, "open", "McNemar needs paired cases; log the two dropped ones first", { newby: JUDGE_TAB }),
            ],
        },
    };
}

const layerOf = (id) => `document.querySelector('[data-agent-chat="${id}"]')`;

// what the agent's Chat shows of its pair cards, read in one call
const seen = (id) => `(() => {
    const layer = ${layerOf(id)};
    const flat = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();
    const latest = layer?.querySelector('[data-chat-pair="latest"]');
    const older = layer?.querySelector('[data-chat-pair="older"]');
    const [judge, kept] = [...(layer?.querySelectorAll('[data-chat-judge="marks"]') ?? [])];
    const card = (j) => j == null ? null : {
        head: flat(j.querySelector("[data-chat-bscard-head]")?.parentElement),
        stat: flat(j.querySelector("[data-chat-judge-stat]")),
        edits: [...j.querySelectorAll("[data-chat-judge-edit]")].map((e) => ({
            kind: e.getAttribute("data-chat-judge-edit"),
            open: e.hasAttribute("data-chat-judge-open"),
            action: flat(e.querySelector("[data-chat-judge-edit-action]")),
            text: flat(e.querySelector("[data-chat-judge-edit-text]")),
            all: flat(e),
            claims: [...e.querySelectorAll("[data-chat-judge-claim]")].map((c) => c.getAttribute("data-chat-judge-claim")),
        })),
        whole: [...j.querySelectorAll("[data-chat-judge-whole] [data-chat-judge-claim]")].map((c) => flat(c)),
        noEdits: flat(j.querySelector("[data-chat-judge-no-edits]")),
        kept: flat(j.querySelector("[data-chat-judge-kept-toggle]")),
        keptOpen: j.querySelector("[data-chat-judge-kept]")?.getAttribute("data-chat-judge-kept") ?? null,
    };
    const labels = (id) => [...(latest?.querySelector('[data-chat-pair-section="' + id + '"]')?.querySelectorAll("[data-chat-pair-item]") ?? [])]
        // An A item's AskBox and the NumberedRow inside it both carry the hook: count the outer one.
        .filter((r) => r.parentElement?.closest("[data-chat-pair-item]") == null)
        .map((r) => r.getAttribute("data-chat-pair-item"));
    const agreed = latest?.querySelector('[data-chat-pair-section="agreed"]');
    return {
        latest: latest == null ? null : {
            current: latest.getAttribute("data-chat-pair-current"),
            head: flat(latest.querySelector("[data-chat-bscard-head]")?.parentElement),
            asks: labels("asks"),
            open: labels("open"),
            openText: flat(latest.querySelector('[data-chat-pair-section="open"]')),
            agreedOpen: agreed?.hasAttribute("data-chat-pair-open") ?? null,
            agreedToggle: flat(agreed?.querySelector("[data-chat-pair-agreed-toggle]")),
            agreed: labels("agreed"),
            chips: [...latest.querySelectorAll("[data-chat-pair-chip]")].map((c) => c.getAttribute("data-chat-pair-chip")),
            other: latest.querySelector("[data-chat-pair-other]") != null,
        },
        older: older == null ? null : { open: older.hasAttribute("data-chat-pair-open"), text: flat(older) },
        judge: card(judge),
        kept: card(kept),
        olderCount: layer?.querySelectorAll('[data-chat-pair="older"]').length ?? 0,
        latestCount: layer?.querySelectorAll('[data-chat-pair="latest"]').length ?? 0,
        code: [...(layer?.querySelectorAll("[data-code-head]") ?? [])].filter((c) => /arc-pair|arc-judge/.test(c.textContent)).length,
    };
})()`;

export default function (kit) {
    const { polishWaitFor, polishNap } = kit;
    const { makeTab, closeTabs } = AC.tabFixtures(kit);

    const roster = (ctx) => [
        {
            id: ctx.id,
            name: AGENT_NAME,
            project: "fx-chat-pair",
            task: "",
            state: "idle",
            idleSince: Date.now() - 30_000,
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
                const ctx = { dir: mkdtempSync(join(tmpdir(), "verify-chat-pair-")) };
                try {
                    ctx.path = writeFixture(ctx.dir);
                    await h.goto("agent");
                    const { tabId, blockId } = await makeTab(h, ctx, { label: AGENT_NAME });
                    ctx.id = tabId;
                    ctx.blockId = blockId;
                    await AC.setRoster(h, roster(ctx));
                    await stubPairRpc(h);
                    await seedPair(h, [pairOf(tabId, Date.now())]);
                    await AC.agentPage(h, `const M = await mod("app/view/agents/chatmodestore.ts"); M.setChatMode(${JSON.stringify(tabId)}, "chat"); return true;`);
                    await AC.focusAgent(h, tabId);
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
                const id = ctx.id;
                const until = (cond) => polishWaitFor(h, `((s) => ${cond})(${seen(id)})`, WAIT_MS);
                const run = async (name, fn) => {
                    try {
                        await fn(name);
                    } catch (e) {
                        rec(name, false, `the step threw: ${String(e?.message ?? e)}`);
                    }
                };
                const scrollTo = (sel) =>
                    h.ev(`(() => { const el = ${layerOf(id)}?.querySelector(${JSON.stringify(sel)}); el?.scrollIntoView({ block: "center" }); return !!el; })()`);
                const click = (sel) =>
                    h.ev(`(() => { const el = ${layerOf(id)}?.querySelector(${JSON.stringify(sel)}); el?.click(); return !!el; })()`);

                await run("1. newest list", async (name) => {
                    await until(`s.latest?.current === "true" && s.judge != null && s.kept != null`);
                    await scrollTo('[data-chat-pair="latest"]');
                    await polishNap(500);
                    const s = await h.ev(seen(id));
                    await shot(h, "1-newest");
                    const l = s.latest;
                    const c = checks();
                    c.eq("one newest card", s.latestCount, 1);
                    c.has("head counts", l?.head, "2 agreed · 3 open");
                    c.has("head waits", l?.head, "1 waits on you");
                    c.eq("Waits on you", l?.asks, ["A6"]);
                    c.eq("chips", l?.chips, ["50%, go on", "Keep 70%"]);
                    c.is("other… chip", l?.other === true, l?.other);
                    c.eq("Still open", l?.open, ["D2", "O5", "new"]);
                    c.has("D2 reopened", l?.openText, "reopened by judge 4c6ba858");
                    c.eq("Agreed folded", l?.agreedOpen, false);
                    c.eq("Agreed rows while folded", l?.agreed, []);
                    c.has("Agreed toggle count", l?.agreedToggle, "Agreed2");
                    c.has("Agreed toggle names D3", l?.agreedToggle, "D3 agreed in this reply");
                    c.eq("fences left as code", s.code, 0);
                    rec(
                        `${name}: the newest arc-pair list draws as the Pair list card, the pair's current list: head "2 agreed · 3 open" and "1 waits on you"; Waits on you holds A6 with its two chips and other…; Still open holds D2 (reopened by judge 4c6ba858), O5 and the judge's unnumbered new point; Agreed is folded to one row naming D3 as agreed in this reply; no arc-pair or arc-judge block is left as code`,
                        c,
                        s
                    );
                });

                await run("2. Agreed opened", async (name) => {
                    await click("[data-chat-pair-agreed-toggle]");
                    const ok = await until(`s.latest?.agreedOpen === true && s.latest.agreed.length === 2`);
                    await polishNap(700);
                    const s = await h.ev(seen(id));
                    await shot(h, "2-agreed-open");
                    const c = checks();
                    c.is("opens on a press", ok, s.latest?.agreedOpen);
                    c.eq("Agreed rows", s.latest?.agreed, ["D1", "D3"]);
                    rec(`${name}: pressing Agreed opens its list in the card: D1 and D3`, c, s);
                });

                await run("3. older list", async (name) => {
                    await scrollTo('[data-chat-pair="older"]');
                    await polishNap(400);
                    const before = await h.ev(seen(id));
                    await shot(h, "3-older-folded");
                    await click('[data-chat-pair="older"] > button');
                    const ok = await until(`s.older?.open === true`);
                    await polishNap(700);
                    const s = await h.ev(seen(id));
                    await shot(h, "3-older-open");
                    const c = checks();
                    c.eq("one older card", s.olderCount, 1);
                    c.eq("folded at first", before.older?.open, false);
                    c.has("folded row counts", before.older?.text, "1 agreed · 2 open · 1 waits on you");
                    c.has("folded row says replaced", before.older?.text, "a newer list replaced it");
                    c.is("opens on a press", ok, s.older?.open);
                    c.hasAll("opened lines", s.older?.text, ["Agreed #1", "Open #2", "Open #3", "Ask #4"]);
                    rec(
                        `${name}: the earlier list draws as one folded row ("Pair list", "1 agreed · 2 open · 1 waits on you", "a newer list replaced it"), and a press opens its lines (badged Agreed #1, Open #2, Open #3, Ask #4)`,
                        c,
                        { before: before.older, after: s.older }
                    );
                });

                await run("4. judge edits", async (name) => {
                    await scrollTo('[data-chat-judge="marks"]');
                    await polishNap(500);
                    const s = await h.ev(seen(id));
                    await shot(h, "4-judge");
                    const j = s.judge;
                    const [change, drop, add] = j?.edits ?? [];
                    const c = checks();
                    c.has("head", j?.head, "Judge's edits");
                    c.eq("stat", j?.stat?.replace(/\s/g, ""), "+1−1~1");
                    c.eq("edits", j?.edits?.length, 3);
                    c.eq("Kept row", j?.kept, "Kept · D1");
                    c.eq("Kept folded", j?.keptOpen, "folded");
                    c.eq("Change row", [change?.kind, change?.action], ["change", "Change"]);
                    c.has("Change new words", change?.text, "draw the pilot cases from the dev split only");
                    c.hasAll("Change list says", change?.all, [
                        "The list says: Pilot cases outside the 305 test split",
                        "overlaps the test split on 9 cases",
                    ]);
                    c.is("Change open at first", change?.open === true, change?.open);
                    c.eq("Change claims", change?.claims, ["wrong", "held"]);
                    c.has("Change toggle", change?.all, "1 wrong · 1 held");
                    c.eq("Drop row", [drop?.kind, drop?.action], ["drop", "Drop"]);
                    c.has("Drop item", drop?.text, "O5");
                    c.is("Drop folded", drop != null && !drop.open, drop?.open);
                    c.eq("Drop claims while folded", drop?.claims, []);
                    c.has("Drop toggle", drop?.all, "1 held");
                    c.eq("Add row", [add?.kind, add?.action], ["add", "Add"]);
                    c.has("Add step", add?.text, "log the two dropped cases before McNemar");
                    c.eq("whole-reply claims", j?.whole?.length, 1);
                    c.hasAll("whole-reply claim", j?.whole?.[0], ["Unverified", "the 11 Docker hours hold"]);
                    rec(
                        `${name}: the arc-judge fence draws as the Judge's edits card: head stat "+1 −1 ~1"; the edits in the list's order: Change D2 with its new words, "The list says: Pilot cases…" and its why, opened at first on its wrong claim (Wrong before Held, the toggle "1 wrong · 1 held"), Drop O5 folded on its one held claim, Add with its step; Keep D1 folded under them as "Kept · D1"; the claim before the first edit sits under "Under the whole reply"`,
                        c,
                        s.judge
                    );
                });

                await run("4a. a row's claims open on a press", async (name) => {
                    await click('[data-chat-judge-edit="drop"] [data-chat-judge-claims-toggle]');
                    const ok = await until(`s.judge?.edits[1]?.open === true && s.judge.edits[1].claims.length === 1`);
                    await polishNap(700);
                    const s = await h.ev(seen(id));
                    await shot(h, "4a-judge-claims");
                    const c = checks();
                    c.is("opens on a press", ok, s.judge?.edits?.[1]?.open);
                    c.hasAll("its claim", s.judge?.edits?.[1]?.all, ["Held", "PREREG.md:41 §16.8 names §16.5"]);
                    rec(
                        `${name}: pressing "1 held" under Drop O5 opens its claim: Held, with its evidence (PREREG.md:41 …)`,
                        c,
                        s.judge?.edits[1]
                    );
                });

                await run("4d. kept opens", async (name) => {
                    await click('[data-chat-judge="marks"] [data-chat-judge-kept-toggle]');
                    const ok = await until(`s.judge?.keptOpen === "open" && s.judge.edits.length === 4`);
                    await polishNap(700);
                    const s = await h.ev(seen(id));
                    await shot(h, "4d-judge-kept-open");
                    const keep = s.judge?.edits[3];
                    const c = checks();
                    c.is("opens on a press", ok, s.judge?.keptOpen);
                    c.eq("Keep row", [keep?.kind, keep?.action], ["keep", "Keep"]);
                    c.hasAll("Keep text", keep?.text, ["D1", "Lock the §16 threshold before the pilot"]);
                    c.has("Keep why", keep?.all, "you sign §16 before the pilot");
                    rec(
                        `${name}: pressing "Kept · D1" opens its keep row under the edits: Keep D1 with the item's own text and its why`,
                        c,
                        s.judge
                    );
                });

                await run("4c. all kept", async (name) => {
                    await h.ev(`(() => { const all = ${layerOf(id)}?.querySelectorAll('[data-chat-judge="marks"]'); all?.[all.length - 1]?.scrollIntoView({ block: "center" }); return true; })()`);
                    await polishNap(500);
                    const s = await h.ev(seen(id));
                    await shot(h, "4c-judge-kept");
                    const k = s.kept;
                    const c = checks();
                    c.eq("stat", k?.stat, "No edits");
                    c.eq("rows", k?.edits?.length, 2);
                    c.is(
                        "rows without action words",
                        k?.edits?.every((e) => e.kind === "keep" && e.action === "") === true,
                        k?.edits?.map((e) => [e.kind, e.action])
                    );
                    c.has("D3 why", k?.edits?.[1]?.all, "the hours are measured");
                    c.is("No edits line", k?.noEdits?.startsWith("No edits") === true, k?.noEdits);
                    rec(
                        `${name}: a fence that keeps every item draws the card with "No edits" as its stat, its keep rows without action words (D1, D3 with its why), and the line "No edits: the judge keeps every item as it is."`,
                        c,
                        k
                    );
                });

                // a board open beside Chat leaves its column ~200px: the conversation is held to that width here, and the
                // judge card is read for its geometry wide and narrow
                const judgeBoxes = () =>
                    h.ev(`(() => {
                        const judge = ${layerOf(id)}?.querySelector('[data-chat-judge="marks"]');
                        if (judge == null) return null;
                        const r = (el) => { const b = el.getBoundingClientRect(); return { l: Math.round(b.left), r: Math.round(b.right), t: Math.round(b.top), b: Math.round(b.bottom), w: Math.round(b.width), h: Math.round(b.height) }; };
                        const head = judge.querySelector("[data-chat-bscard-head]");
                        const tag = judge.querySelector("[data-chat-bscard-tag]");
                        const box = judge.querySelector("[data-chat-judge-edits]");
                        return {
                            card: r(judge),
                            box: r(box),
                            boxCut: box.scrollWidth > box.clientWidth + 1,
                            headCut: head.scrollWidth > head.clientWidth + 1,
                            tag: r(tag),
                            texts: [...judge.querySelectorAll("[data-chat-judge-edit-text]")].map(r),
                        };
                    })()`);
                await run("4b. judge edits, narrow", async (name) => {
                    await scrollTo('[data-chat-judge="marks"]');
                    await polishNap(300);
                    const wide = await judgeBoxes();
                    await h.ev(`(() => { const c = ${layerOf(id)}?.querySelector("[data-chat-conversation]"); if (c) c.style.maxWidth = "240px"; return !!c; })()`);
                    await polishNap(500);
                    await scrollTo('[data-chat-judge="marks"]');
                    await polishNap(300);
                    const narrow = await judgeBoxes();
                    await shot(h, "4b-judge-narrow");
                    await h.ev(`(() => { const c = ${layerOf(id)}?.querySelector("[data-chat-conversation]"); if (c) c.style.removeProperty("max-width"); return true; })()`);
                    await polishNap(300);
                    // each row's text (its action and item set in its first line) takes the box's width bar the sign column
                    const fills = (b) => b.texts.length >= 3 && b.texts.every((t) => t.w >= b.box.w - 50);
                    const c = checks();
                    c.is("wide card ≥ 354px", wide != null && wide.card.w >= 354, wide?.card.w);
                    c.is("narrow card < 354px", narrow != null && narrow.card.w < 354, narrow?.card.w);
                    c.is("wide rows fill the box", wide != null && fills(wide), wide && { box: wide.box.w, texts: wide.texts.map((t) => t.w) });
                    c.is("narrow rows fill the box", narrow != null && fills(narrow), narrow && { box: narrow.box.w, texts: narrow.texts.map((t) => t.w) });
                    c.eq("wide box cut", wide?.boxCut, false);
                    c.eq("narrow box cut", narrow?.boxCut, false);
                    c.eq("narrow head cut", narrow?.headCut, false);
                    c.is("narrow stat on one line", narrow != null && narrow.tag.h <= 20, narrow?.tag.h);
                    rec(
                        `${name}: on a wide and on a narrow card (Chat held to 240px, as with a board open) each edit's text takes the box's width bar its sign column, nothing in the box runs past its edge, and the head ("Judge's edits") stays whole with its stat on one line`,
                        c,
                        { wide, narrow }
                    );
                });

                await run("5. chip answers", async (name) => {
                    await scrollTo('[data-chat-pair="latest"]');
                    await click('[data-chat-pair-chip="50%, go on"]');
                    let calls = [];
                    for (let i = 0; i < 20 && calls.length === 0; i++) {
                        calls = await pairRpcCalls(h, "PairSayCommand");
                        if (calls.length === 0) await polishNap(250);
                    }
                    const call = calls[0];
                    const c = checks();
                    c.eq("calls", calls.length, 1);
                    c.eq(
                        "PairSayCommand",
                        call == null ? null : { pairid: call.pairid, text: call.text, to: call.to, item: call.item },
                        { pairid: PAIR_ID, text: "50%, go on", to: "both", item: 6 }
                    );
                    rec(
                        `${name}: a chip on the newest card answers both sides, tagged with its A item (PairSayCommand {pairid, text "50%, go on", to both, item 6})`,
                        c,
                        calls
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
                await step("restore the roster", () => AC.restoreRoster(h));
                await step("drop the focus", () => AC.agentPage(h, `globalStore.set(agentsModel().focusIdAtom, undefined); return true;`));
                await step("close the fixture tab", () => closeTabs(h, ctx));
                await step("remove the fixture transcript", () => rmSync(ctx.dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 }));
                await step("go home", () => h.goto("cockpit"));
            },
        },
    ];
}
