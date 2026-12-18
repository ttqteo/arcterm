// What the agent finds while a question stays open: notes and recon it adds then are out of sight behind the question,
// so they read as new, and the question links to them. kit holds scenarios.mjs's brainstorm helpers.
//
// The fixture plays a mid-brainstorm report: the user asked for current trends, and the agent kept question 2 open
// with a summary in its why and the findings as notes. The pane's first read is what the user has seen.
//
// The question and its New findings link are the rail's Brainstorm tab's while the brainstorm talks
// (docs/superpowers/specs/2026-12-14-brainstorm-in-right-rail-design.md P1, P4, P8): the link opens the design in the center
// over Chat or the terminal, with the findings open, and its back chip then reads Close the design. The recon entries marked
// new are Decided so far's, the tab's Decided view (docs/superpowers/specs/2026-12-17-decided-in-rail-design.md): a read
// picks it on the tab's switch for the recon rows and goes back to Question.

const TOPIC = "lag-alerts-findings";
const TALK = `document.querySelector("[data-brainstorm-talk]")`;
// Decided so far: the details rail's own, else the first one drawn (a design opened beside it has a second)
const DECIDED = `(document.querySelector('aside[aria-label="Agent details"] [data-brainstorm-rail]') ?? document.querySelector("[data-brainstorm-rail]"))`;
// the tab's switch, Question · Decided · Boards
const VIEW_TAB = (name) => `document.querySelector('[data-rail-brainstorm] [data-rail-talk-tab="${name}"]')`;
const showView = async (h, name) => {
    await h.ev(`${VIEW_TAB(name)}?.click()`);
    return polishWaitFor(h, `${VIEW_TAB(name)}?.getAttribute("aria-selected") === "true"`, 2000);
};
const NAME = "brainstorm-new-findings";

const Q2 = {
    n: 2,
    part: "thresholds",
    text: "When should a lag page fire?",
    why: "Lag past 15 minutes loses enrichment for the SOC dashboards; I cannot tell how fast you want to hear.",
    options: [
        { label: "Lag past a fixed line", detail: "Page once lag is past 15 minutes.", pick: true },
        { label: "Lag still growing", detail: "Page when lag has grown for 5 straight minutes." },
    ],
};
const SUMMARY =
    "Most teams now page on lag that keeps growing, not on a fixed line, and alert per partition. That points at the second answer; a fixed line still suits a hard deadline.";
const Q2_REPORTED = { ...Q2, why: `${SUMMARY} ${Q2.why}` };

const PARTS = [
    { id: "intent", title: "Intent and why", state: "yours", body: "The team that owns a consumer group hears first." },
    { id: "thresholds", title: "When it pages", state: "asked", body: "" },
    {
        id: "today",
        title: "What runs today",
        kind: "note",
        from: "recon",
        gist: "kafka-exporter scrapes 14 groups; nothing pages on lag yet.",
        body: "kafka-exporter scrapes 14 consumer groups. There are no lag rules in Alertmanager.",
    },
];
const FINDINGS = [
    {
        id: "trend-growth",
        title: "Paging on growth",
        kind: "note",
        from: "research",
        gist: "Most teams page on lag that keeps growing, not on a fixed line.",
        body: "Burrow and the Grafana Kafka mixin both judge a group by whether its lag keeps rising over a window.",
    },
    {
        id: "trend-partition",
        title: "Per-partition lag",
        kind: "note",
        from: "research",
        gist: "Lag is judged per partition: one stuck partition hides in a group's average.",
        body: "A group average can stay flat while one partition stops; alert on the worst partition.",
    },
];
const RECON_OLD = {
    kind: "recon",
    q: "I offered to look at your Prometheus targets. You said yes.",
    a: "14 consumer groups scraped by kafka-exporter, no lag rules yet.",
    into: ["today"],
};
const RECON_NEW = {
    kind: "recon",
    q: "You asked: research current trends in lag alerting",
    a: "Paging on growth per partition is the common practice now.",
    into: ["trend-growth", "trend-partition"],
};
const Q1 = { kind: "question", n: 1, q: "Who should hear first?", a: "The owning team.", into: ["intent"] };

const file = (over) => ({
    v: 1,
    title: "Consumer lag alerts",
    spec: "docs/superpowers/specs/2026-10-22-lag-alerts-design.md",
    question: Q2,
    working: null,
    parts: PARTS,
    history: [Q1, RECON_OLD],
    done: false,
    check: null,
    run: null,
    ...over,
});
const ASKING = file({});
const REPORTED = file({ question: Q2_REPORTED, parts: [...PARTS, ...FINDINGS], history: [Q1, RECON_OLD, RECON_NEW] });

// bsShowFile waits for the center's pane, and in the talk phase the center draws none: the question is the rail's Brainstorm
// tab's. So when it finds no pane, the rail is put on that tab and the talk view is what must be drawn. Null once it is, else
// why not. When bsShowFile itself knows the talk phase this changes nothing
function talkShower(kit) {
    const { bsShowFile, bsShowTalk, polishWaitFor } = kit;
    return async (h, ctx) => {
        const missing = await bsShowFile(h, ctx);
        if (missing == null || ctx.launchError != null || !ctx.inRoster) return missing;
        if ((await bsShowTalk(h, ctx)) && (await polishWaitFor(h, `!!${TALK}`, 3000))) return null;
        return missing;
    };
}

export default function (kit) {
    const { bsArrangeAgent, bsTeardownAgent, skipStep, bsWrite, bsUntil, bsBrief, bsCloseDesign, bsPartSel, polishWaitFor, BS_PANE } = kit;
    const showFile = talkShower(kit);

    // as bsBoardScenario: arrange the agent with `file`, show it (its question in the rail's tab), then `check` what is drawn
    const talkScenario = (name, topic, file, check) => ({
        name,
        surface: "agent",
        arrange: (h) => bsArrangeAgent(h, topic, file),
        async assert(h, ctx) {
            const missing = await showFile(h, ctx);
            if (missing != null) return [skipStep(name, `could not verify: ${missing}`)];
            const steps = [];
            const rec = (step, ok, detail) => steps.push({ step, ok, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
            await check(h, ctx, rec);
            return steps;
        },
        teardown: (h, ctx) => bsTeardownAgent(h, ctx, name),
    });

    // the link is the question's, in the tab; the design it opens, its back chip and its rows are the center pane's
    const LINK = `${TALK}?.querySelector("[data-brainstorm-new-findings]")`;
    // the link is read with Question shown, the recon rows with Decided shown; the tab is left on Question
    const readMarks = async (h) => {
        const link = await h.ev(`${LINK} ? (${LINK}.innerText ?? "").replace(/\\s+/g, " ").trim() : null`);
        await showView(h, "decided");
        const marks = await readRest(h);
        await showView(h, "question");
        return { link, ...marks };
    };
    const readRest = (h) =>
        h.ev(`(() => {
            const flat = (el) => (el?.innerText ?? "").replace(/\\s+/g, " ").trim();
            const pane = ${BS_PANE};
            const decided = ${DECIDED};
            return {
                back: flat(pane?.querySelector("[data-brainstorm-back]")),
                unseen: [...(pane?.querySelectorAll("[data-brainstorm-part][data-unseen]") ?? [])].map((p) => p.getAttribute("data-brainstorm-part")),
                open: [...(pane?.querySelectorAll("[data-brainstorm-part]") ?? [])]
                    .filter((p) => p.querySelector("[data-brainstorm-row-toggle]")?.getAttribute("aria-expanded") === "true")
                    .map((p) => p.getAttribute("data-brainstorm-part")),
                newTag: [...(pane?.querySelectorAll("[data-brainstorm-part][data-unseen]") ?? [])].every((p) => flat(p).includes("New")),
                recon: [...(decided?.querySelectorAll("[data-brainstorm-history] > div") ?? [])]
                    .filter((r) => flat(r.querySelector("span")).startsWith("Recon"))
                    .map((r) => flat(r.querySelector("span"))),
            };
        })()`);

    return [
        talkScenario(NAME, TOPIC, ASKING, async (h, ctx, rec) => {
            const s1 = await bsUntil(h, ctx, (s) => s.question.includes(Q2.text));
            const m1 = await readMarks(h);
            rec(
                "1. question 2 open in the rail's Brainstorm tab, nothing added since the tab first read the file: no New findings link, no recon marked new",
                s1.ok && s1.talk && m1.link === null && JSON.stringify(m1.recon) === JSON.stringify(["Recon"]),
                { ...bsBrief(s1), marks: m1 }
            );

            // the agent answers a request for research: the summary in why, the findings as notes, a recon entry
            bsWrite(ctx, REPORTED);
            const s2 = await bsUntil(h, ctx, (s) => s.why.startsWith(SUMMARY));
            const linked = await polishWaitFor(h, `!!${LINK}`, 3000);
            const m2 = await readMarks(h);
            await h.shot("cdp-shots/brainstorm-new-findings.png");
            rec(
                "2. the question stays open in the tab with the summary in its why, New findings · 2 under it, and the new recon marked new in Decided so far; the center holds no design",
                s2.ok &&
                    linked &&
                    s2.talk &&
                    s2.view === null &&
                    s2.question.includes(Q2.text) &&
                    m2.link === "New findings · 2" &&
                    JSON.stringify(m2.recon) === JSON.stringify(["Recon · new", "Recon"]),
                { ...bsBrief(s2), why: s2.why, marks: m2 }
            );

            await h.ev(`${LINK}?.click()`);
            const opened = await polishWaitFor(h, `!!${BS_PANE}?.querySelector("[data-brainstorm-back]")`, 3000);
            await polishWaitFor(h, `${bsPartSel("trend-partition")}?.querySelector("[data-brainstorm-row-body]") != null`, 3000);
            const m3 = await readMarks(h);
            await h.shot("cdp-shots/brainstorm-new-findings-open.png");
            const ids = FINDINGS.map((p) => p.id);
            rec(
                "3. New findings in the tab opens the design in the center, over Chat or the terminal, with both findings open and marked New and Close the design as its back chip; the note seen before is not marked",
                opened &&
                    m3.back === "Close the design" &&
                    ids.every((id) => m3.unseen.includes(id) && m3.open.includes(id)) &&
                    !m3.unseen.includes("today") &&
                    m3.newTag,
                m3
            );

            const closed = await bsCloseDesign(h);
            const m4 = await readMarks(h);
            rec(
                "4. with the design closed the marks are cleared: no link in the tab, the recon no longer new",
                closed && m4.link === null && JSON.stringify(m4.recon) === JSON.stringify(["Recon", "Recon"]),
                { closed, marks: m4 }
            );
        }),
    ];
}
