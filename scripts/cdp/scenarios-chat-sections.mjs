// chat-sections: a long reply's sections stand apart in Chat (docs/superpowers/specs/2026-12-15-chat-prose-clarity-design.md,
// frontend/app/view/agents/remarksectiontitle.ts, tailwindsetup.css `.agent-md > [data-md-section]`). One fixture Claude
// agent over a real tab, whose transcript (a temp file) holds two replies. The first is the board's reply: prose, then two
// lines that are only bold text and one `#` heading, each starting a section, and a paragraph with bold and plain words on
// one line, which starts none. The second opens on a bold title. Chat draws 20px above each section title, keeps the
// paragraph gap (10px) above the mixed line, which follows a paragraph, and no space above either reply's first line. Nothing runs and nothing is
// written into ~/.claude/projects. A third reply holds a numbered list between two paragraphs and a bulleted one that
// ends it: each list's items stand 2.4em in, 4px apart, with muted markers (tailwindsetup.css `.agent-md[data-md-sections] ul`).
// kit is scenarios.mjs's RT_KIT (polishWaitFor, polishNap, waveService).

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";
import { checks } from "./checks.mjs";

const NAME = "chat-sections";
const AGENT_NAME = "sections";
const SESSION = "chat-sections";
const WAIT_MS = 15_000;
// the space above a section title and between two paragraphs of a long reply (tailwindsetup.css)
const TITLE_GAP = 20;
const PARA_GAP = 10;
const TOLERANCE = 0.75;

const REPLY = [
    "Merged `fix/rail-review-double` into `main`. A press in the review now keeps the review open.",
    "",
    "**Commits on `main`, all local and not pushed:**",
    "",
    "- `c3ed235` fix(brainstorm): a press in the review keeps the review",
    "- `1d1c888` docs(hand-checks): move the oldest lines into part 17",
    "",
    "# Checks",
    "",
    "- `task check:ts` passes.",
    "- The CDP scenario was not run.",
    "",
    "**Not changed (tell me if you want these too)**",
    "",
    "The Library card still shows the old count. It reads another store, so it needs its own fix.",
    "",
    "The **Library** count in the header is stale too.",
].join("\n");

const OPENS_ON_TITLE = ["**Done**", "", "The installer is in `releases/`."].join("\n");

// a list between two paragraphs, and one that ends the reply
const LISTS = [
    "I suggest this order:",
    "",
    "1. Run the model test: one question with Mythos 5.2 in arcterm.",
    "2. If that reply still feels heavy, compare the text color and weight.",
    "",
    "If the reply reads well, the UI needs no more work.",
    "",
    "- **Text color.** The body text looks brighter and heavier than in the Claude app.",
    "- **Distractions.** The red meter pulls your eye away.",
].join("\n");
// the indent of a long reply's list items, in em of its font, and the gaps around them (tailwindsetup.css)
const LIST_INDENT_EM = 2.4;
const ITEM_GAP = 4;
const LIST_TOP_GAP = 6;

function writeFixture(dir) {
    const at = (agoMs) => ({ cwd: dir, ts: new Date(Date.now() - agoMs).toISOString() });
    return AC.writeTranscript(dir, SESSION, [
        AC.userText("Merge the rail review fix.", at(30 * 60_000)),
        AC.assistantText(REPLY, at(29 * 60_000)),
        AC.userText("Build the installer.", at(20 * 60_000)),
        AC.assistantText(OPENS_ON_TITLE, at(19 * 60_000)),
        AC.userText("Does the UI need changes?", at(10 * 60_000)),
        AC.assistantText(LISTS, at(9 * 60_000)),
    ]);
}

const layerOf = (id) => `document.querySelector('[data-agent-chat="${id}"]')`;

// each reply's blocks as Chat draws them: tag, words, whether it is marked a section title, its margin-top and the gap
// from the block above it (from the reply's own top for the first)
const seen = (id) => `(() => {
    const layer = ${layerOf(id)};
    const replies = [...(layer?.querySelectorAll("[data-chat-prose] .agent-md") ?? [])];
    return replies.map((md) => {
        const top = md.getBoundingClientRect().top;
        const blocks = [...md.children].filter((el) => !el.hasAttribute("data-md-selection-layer"));
        return blocks.map((el, i) => {
            const r = el.getBoundingClientRect();
            const above = i === 0 ? top : blocks[i - 1].getBoundingClientRect().bottom;
            return {
                tag: el.tagName.toLowerCase(),
                text: (el.textContent ?? "").replace(/\\s+/g, " ").trim().slice(0, 48),
                title: el.hasAttribute("data-md-section"),
                margin: parseFloat(getComputedStyle(el).marginTop),
                gap: Math.round((r.top - above) * 100) / 100,
            };
        });
    });
})()`;

// the third reply's lists as Chat draws them: each item's indent from the reply's edge in em, the gaps between items,
// above the list (from the paragraph before) and below it (to the block after, null for the last), its own bottom
// margin, and whether the marker is drawn in another colour than the item's text
const listsSeen = (id) => `(() => {
    const md = [...(${layerOf(id)}?.querySelectorAll("[data-chat-prose] .agent-md") ?? [])][2];
    if (!md) return null;
    const left = md.getBoundingClientRect().left;
    const fontPx = parseFloat(getComputedStyle(md).fontSize);
    const r2 = (n) => Math.round(n * 100) / 100;
    return [...md.querySelectorAll(":scope > ul, :scope > ol")].map((list) => {
        const box = list.getBoundingClientRect();
        const items = [...list.children];
        const prev = list.previousElementSibling;
        const next = list.nextElementSibling;
        return {
            tag: list.tagName.toLowerCase(),
            indentEm: items.map((li) => r2((li.getBoundingClientRect().left - left) / fontPx)),
            itemGaps: items.slice(1).map((li, i) => r2(li.getBoundingClientRect().top - items[i].getBoundingClientRect().bottom)),
            above: prev ? r2(box.top - prev.getBoundingClientRect().bottom) : null,
            below: next ? r2(next.getBoundingClientRect().top - box.bottom) : null,
            marginBottom: parseFloat(getComputedStyle(list).marginBottom),
            mutedMarker: getComputedStyle(items[0], "::marker").color !== getComputedStyle(items[0]).color,
        };
    });
})()`;

export default function (kit) {
    const { polishWaitFor, polishNap } = kit;
    const { makeTab, closeTabs } = AC.tabFixtures(kit);

    const roster = (ctx) => [
        {
            id: ctx.id,
            name: AGENT_NAME,
            project: "fx-chat-sections",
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
                const ctx = { dir: mkdtempSync(join(tmpdir(), "verify-chat-sections-")) };
                try {
                    ctx.path = writeFixture(ctx.dir);
                    await h.goto("agent");
                    const { tabId, blockId } = await makeTab(h, ctx, { label: AGENT_NAME });
                    ctx.id = tabId;
                    ctx.blockId = blockId;
                    await AC.setRoster(h, roster(ctx));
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
                try {
                    const loaded = await polishWaitFor(h, `((r) => r.length >= 2 && r[0].length >= 8)(${seen(ctx.id)})`, WAIT_MS);
                    await h.ev(`${layerOf(ctx.id)}?.querySelector("[data-chat-prose] .agent-md")?.scrollIntoView({ block: "start" })`);
                    await polishNap(500);
                    const [reply = [], second = []] = (await h.ev(seen(ctx.id))) ?? [];
                    await h.shot(`cdp-shots/${NAME}.png`);
                    const near = (got, want) => typeof got === "number" && Math.abs(got - want) <= TOLERANCE;
                    const titles = reply.filter((b) => b.title);
                    const mixed = reply.find((b) => b.text.startsWith("The Library count"));

                    const c = checks();
                    c.is("the reply drew", loaded, reply.length);
                    c.eq(
                        "section titles",
                        titles.map((b) => [b.tag, b.text]),
                        [
                            ["p", "Commits on main, all local and not pushed:"],
                            ["h1", "Checks"],
                            ["p", "Not changed (tell me if you want these too)"],
                        ]
                    );
                    for (const b of titles) {
                        c.is(`20px above "${b.text.slice(0, 16)}"`, near(b.gap, TITLE_GAP) && near(b.margin, TITLE_GAP), b);
                    }
                    c.is("first line: no space above", reply[0]?.title === false && near(reply[0]?.gap, 0) && reply[0]?.margin === 0, reply[0]);
                    c.is("bold and plain on one line: the paragraph gap", mixed?.title === false && near(mixed?.gap, PARA_GAP), mixed);
                    rec(
                        `${NAME}: 1. a long reply in Chat: 20px above each of its two bold-only lines and its # heading, no space above its first line, and the paragraph gap (10px) above a line with bold and plain words`,
                        c,
                        reply
                    );

                    const c2 = checks();
                    c2.eq("opens on a bold title", second[0]?.text, "Done");
                    c2.is("no section mark on the first line", second[0]?.title === false, second[0]);
                    c2.is("no space above it", near(second[0]?.gap, 0) && second[0]?.margin === 0, second[0]);
                    rec(`${NAME}: 2. a reply that opens on a bold title draws no space above it`, c2, second);

                    await h.ev(`[...(${layerOf(ctx.id)}?.querySelectorAll("[data-chat-prose] .agent-md") ?? [])][2]?.scrollIntoView({ block: "start" })`);
                    await polishNap(500);
                    const lists = (await h.ev(listsSeen(ctx.id))) ?? [];
                    await h.shot(`cdp-shots/${NAME}-lists.png`);
                    const [ol, ul] = lists;
                    const c3 = checks();
                    c3.eq("two lists, numbered then bulleted", lists.map((l) => l.tag), ["ol", "ul"]);
                    for (const l of lists) {
                        c3.is(`${l.tag}: items ${LIST_INDENT_EM}em in`, l.indentEm.every((em) => Math.abs(em - LIST_INDENT_EM) <= 0.1), l.indentEm);
                        c3.is(`${l.tag}: ${ITEM_GAP}px between items`, l.itemGaps.every((g) => near(g, ITEM_GAP)), l.itemGaps);
                        c3.is(`${l.tag}: ${LIST_TOP_GAP}px above`, near(l.above, LIST_TOP_GAP), l.above);
                        c3.is(`${l.tag}: muted marker`, l.mutedMarker, l.mutedMarker);
                    }
                    c3.is(`ol: the paragraph gap (${PARA_GAP}px) below`, near(ol?.below, PARA_GAP), ol?.below);
                    c3.is("ul ends the reply: no margin below", ul?.below === null && ul?.marginBottom === 0, ul);
                    rec(
                        `${NAME}: 3. a long reply's lists stand in ${LIST_INDENT_EM}em from its paragraphs, ${ITEM_GAP}px between items, ${LIST_TOP_GAP}px above, the paragraph gap below, a muted marker, and no margin under a list that ends the reply`,
                        c3,
                        lists
                    );
                } catch (e) {
                    rec(`${NAME}: the scenario threw`, false, String(e?.stack ?? e));
                }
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
                await step("restore the roster", () => AC.restoreRoster(h));
                await step("drop the focus", () => AC.agentPage(h, `globalStore.set(agentsModel().focusIdAtom, undefined); return true;`));
                await step("close the fixture tab", () => closeTabs(h, ctx));
                await step("remove the fixture transcript", () => rmSync(ctx.dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 }));
                await step("go home", () => h.goto("cockpit"));
            },
        },
    ];
}
