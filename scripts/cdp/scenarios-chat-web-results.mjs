// chat-web-results: a web search and a page fetch in Chat's steps (frontend/app/view/agents/webresult.ts, the "web"
// detail of ToolDetailBody in narrationtimeline.tsx, chatstepsview.tsx). One fixture Claude agent over a real tab, whose
// transcript (a temp file) holds one finished turn: the agent searches the web, fetches a page, a second fetch fails,
// and it answers. The finished turn is one "Worked for" line over its answer (docs/superpowers/specs/2026-12-16-chat-calm-work-design.md),
// the stretch inside it, so the line is pressed first (a stretch out of sight has no width to truncate a title in). Then
// the stretch, opened, shows a "Searched the web" row named by its query with "· 3 links" (one with a
// title long enough to truncate), a "Fetched" row named by its url, and the failed fetch with its error and no chevron.
// The search row opens to its links and the search's answer; the fetch row opens to what it read. A click on a link is
// not made: it would open the person's browser. Nothing runs and nothing is written into ~/.claude/projects.
// kit is scenarios.mjs's RT_KIT (polishWaitFor, polishNap, waveService).

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";

const NAME = "chat-web-results";
const AGENT_NAME = "searches the web";
const SESSION = "chat-web-results";
const WAIT_MS = 15_000;
const QUERY = "agent cockpit naming conventions 2026";
const PAGE = "https://example.com/blog/agent-architecture";
const LONG_TITLE =
    "A very long page title that runs past the width of the panel, so it has to truncate with an ellipsis instead of pushing its host out";

const layerOf = (id) => `document.querySelector('[data-agent-chat="${id}"]')`;

// what the agent's Chat shows of its one stretch, read in one call: the turn's folded line, whether the stretch is drawn,
// and the stretch's own line and rows
const seen = (id) => `(() => {
    const layer = ${layerOf(id)};
    const work = layer?.querySelector("[data-chat-work]");
    const turn = layer?.querySelector("[data-chat-turn-fold]");
    const rows = [...(work?.querySelectorAll("[data-chat-step]") ?? [])];
    const web = [...(work?.querySelectorAll("[data-tool-web]") ?? [])];
    return {
        turn: {
            lines: layer?.querySelectorAll("[data-chat-turn-fold]").length ?? 0,
            expanded: turn?.getAttribute("aria-expanded") ?? null,
            text: (turn?.textContent ?? "").replace(/\\s+/g, " ").trim(),
            inWork: turn?.closest("[data-chat-work]") != null,
        },
        workShown: work != null && work.getClientRects().length > 0,
        work: work != null,
        line: work?.querySelector("[data-fold-sentence]")?.textContent.trim() ?? null,
        rows: rows.map((r) => ({
            verb: r.querySelector("[data-chat-step-verb]")?.textContent.trim() ?? null,
            text: r.textContent.trim(),
            opens: r.getAttribute("role") === "button",
            open: r.getAttribute("aria-expanded") === "true",
        })),
        panels: web.map((p) => {
            const links = [...p.querySelectorAll("[data-tool-web-link]")];
            return {
                links: links.map((l) => {
                    const [title, host] = l.querySelectorAll("span");
                    return {
                        title: title?.textContent ?? "",
                        host: host?.textContent ?? "",
                        url: l.getAttribute("title"),
                        // the title truncates and the host keeps its width: it stays inside the link
                        truncated: title != null && title.scrollWidth > title.clientWidth,
                        hostInside: host != null && host.getBoundingClientRect().right <= l.getBoundingClientRect().right + 1,
                    };
                }),
                text: p.querySelector(".agent-md")?.textContent.trim() ?? "",
            };
        }),
    };
})()`;

function writeFixture(dir) {
    const at = (agoMs) => ({ cwd: dir, ts: new Date(Date.now() - agoMs).toISOString() });
    const links = [
        { title: "Naming agent supervision tools", url: "https://www.example.org/naming" },
        { title: LONG_TITLE, url: "https://docs.example.net/a/very/long/path/to/a/page" },
        { url: "https://example.dev/untitled" },
    ];
    const search = [
        `Web search results for query: "${QUERY}"`,
        "",
        `Links: ${JSON.stringify(links)}`,
        "",
        "Most tools call it a **control plane** or a **cockpit**:",
        "",
        "- control plane: the orchestration side",
        "- cockpit: the view a person drives agents from",
        "",
        "",
        "REMINDER: You MUST include the sources above in your response to the user using markdown hyperlinks.",
    ].join("\n");
    const path = AC.writeTranscript(dir, SESSION, [
        AC.userText("What do other tools call this part?", at(5 * 60_000)),
        AC.toolUse("toolu_web_search", "WebSearch", { query: QUERY }, at(4 * 60_000)),
        AC.toolResult("toolu_web_search", search, at(4 * 60_000 - 3_000)),
        AC.toolUse("toolu_web_fetch", "WebFetch", { url: PAGE, prompt: "What does it call the view?" }, at(4 * 60_000 - 4_000)),
        AC.toolResult("toolu_web_fetch", "The page calls it the **agent cockpit**, a single window over every running agent.", at(4 * 60_000 - 6_000)),
        AC.toolUse("toolu_web_fail", "WebFetch", { url: "https://gone.example.com/x", prompt: "Read it" }, at(4 * 60_000 - 7_000)),
        AC.toolResult("toolu_web_fail", "Request failed with status code 404", { ...at(4 * 60_000 - 8_000), isError: true }),
        AC.assistantText("They mostly say control plane or cockpit.", at(3 * 60_000)),
    ]);
    return { path };
}

export default function (kit) {
    const { polishWaitFor, polishNap } = kit;
    const { makeTab, closeTabs } = AC.tabFixtures(kit);

    const roster = (ctx) => [
        {
            id: ctx.id,
            name: AGENT_NAME,
            project: "fx-chat-web-results",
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
                const ctx = { dir: mkdtempSync(join(tmpdir(), "verify-chat-web-")) };
                try {
                    Object.assign(ctx, writeFixture(ctx.dir));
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
                const rec = (step, ok, detail) => steps.push({ step, ok: ok === true, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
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
                const clickRow = (n) =>
                    h.ev(`(() => { const el = ${layerOf(id)}?.querySelectorAll("[data-chat-work] [data-chat-step]")[${n}]; el?.scrollIntoView({ block: "center" }); el?.click(); return !!el; })()`);

                await run("1. rows", async (name) => {
                    // the finished turn is one "Worked for" line with the stretch out of sight; the line opens it, then the stretch
                    const turnUp = await until(`s.turn.lines === 1 && s.work`);
                    const closed = await h.ev(seen(id));
                    await h.ev(`(() => { const el = ${layerOf(id)}?.querySelector("[data-chat-turn-fold]"); el?.scrollIntoView({ block: "center" }); el?.click(); return !!el; })()`);
                    const turnOpen = await until(`s.turn.expanded === "true" && s.workShown`);
                    await polishNap(500);
                    await h.ev(`${layerOf(id)}?.querySelector("[data-chat-work] [data-fold]")?.click()`);
                    const ok = await until(`s.rows.length === 3`);
                    await polishNap(500);
                    const s = await h.ev(seen(id));
                    await h.shot("cdp-shots/chat-web-results-1-rows.png");
                    const [search, fetch, failed] = s.rows;
                    rec(
                        `${name}: the finished turn is one "Worked for" line with its stretch out of sight, and pressing it draws the stretch; opened, the search row names its query and its 3 links and opens; the fetch row names its url and opens; the failed fetch shows its error and does not open`,
                        turnUp &&
                            closed.turn.expanded === "false" &&
                            closed.turn.text.startsWith("Worked") &&
                            !closed.turn.inWork &&
                            !closed.workShown &&
                            turnOpen &&
                            ok &&
                            search.verb === "Searched the web" &&
                            search.text.includes(QUERY) &&
                            search.text.includes("3 links") &&
                            search.opens &&
                            fetch.verb === "Fetched" &&
                            fetch.text.includes(PAGE) &&
                            fetch.opens &&
                            failed.verb === "Fetch failed" &&
                            failed.text.includes("404") &&
                            !failed.opens,
                        s
                    );
                });

                await run("2. search opened", async (name) => {
                    await clickRow(0);
                    const ok = await until(`s.panels.length === 1 && s.panels[0].links.length === 3`);
                    await polishNap(500);
                    const s = await h.ev(seen(id));
                    await h.shot("cdp-shots/chat-web-results-2-search.png");
                    const p = s.panels[0];
                    rec(
                        `${name}: opened, the search shows its 3 links (an untitled one by its host, a long title truncated beside its host) and its answer without the REMINDER line`,
                        ok &&
                            p.links[0].host === "example.org" &&
                            p.links[1].truncated &&
                            p.links[1].hostInside &&
                            p.links[2].title === "example.dev" &&
                            p.text.includes("control plane") &&
                            !p.text.includes("REMINDER"),
                        p
                    );
                });

                await run("3. fetch opened", async (name) => {
                    await clickRow(0);
                    await until(`s.panels.length === 0`);
                    await clickRow(1);
                    const ok = await until(`s.panels.length === 1 && s.panels[0].links.length === 0`);
                    await polishNap(500);
                    const s = await h.ev(seen(id));
                    await h.shot("cdp-shots/chat-web-results-3-fetch.png");
                    rec(`${name}: the fetch row opens to what it read, with no link list`, ok && s.panels[0].text.includes("agent cockpit"), s.panels);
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
                await step("restore the roster", () => AC.restoreRoster(h));
                await step("drop the focus", () => AC.agentPage(h, `globalStore.set(agentsModel().focusIdAtom, undefined); return true;`));
                await step("close the fixture tab", () => closeTabs(h, ctx));
                await step("remove the fixture transcript", () => rmSync(ctx.dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 }));
                await step("go home", () => h.goto("cockpit"));
            },
        },
    ];
}
