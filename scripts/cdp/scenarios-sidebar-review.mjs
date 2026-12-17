// Scenario `sidebar-review`: Review the sidebar (docs/superpowers/specs/2026-12-14-sidebar-review-design.md). The Sidebar
// panel's Review button (the app bar's list-mode half opens the panel, railmodebutton.tsx) opens a page on the Agent surface that lists every agent in the sidebar, each with a summary and a
// Close / Keep switch, and Close N closes the ones set to Close.
// Written against the plan's DOM contract ([data-review-button] in the panel, the trigger's [data-rail-review], [data-review-page], [data-review-row], the switches, the
// footer), so it runs without the page's code beside it. The page is one list: a group's head carries
// [data-review-group] and its [data-review-group-count], each row names its group in [data-review-row-group]. Every step
// that shows the page also checks, once the motion settles, that each row is drawn once under a head that counts it: a
// list per group once left a moved row drawn in its old group, reading `Reading…` (steps 7, 9 and 10). Ten steps:
//
//    1  Review opens the page: the rows in their groups with the counts, no plain terminal or run session, the header line,
//       Kept earlier folded, the held row on `Reading…`, the codex and no-transcript lines, the footer, the trigger on `shown`
//    2  the working agent flipped to Close shows its warning, `Close 4 agents` and a dimmed title (the Prototype's step;
//       takes the What's new picture)
//    3  the held answer released: the row moves into its group with its summary, the header reads 7 of 7
//    4  Kept earlier opened on its head: the cached summary, and `Kept earlier.` for the row with none
//    5  a row's title opens that agent, the trigger carries its dot and the panel reads Back to review; pressing it brings
//       the page back with the flip
//    6  Close N: the keep command carries the D17 paths, the closed tabs are gone from wavesrv's workspace, the page leaves
//    7  reopened, Esc leaves and sends no keep command
//    8  a project filter on a project with no agents: `No agents to review.`
//    9  a failed read shows `Could not read this agent.`; Read again streams again and the row reads
//   10  a row that is no tab and a real tab set to Close: the tab closes, the other row keeps its error line, the page stays
//
// Real fixture tabs under a fixture roster (agent-page-fixtures.mjs), so the closes close real tabs. An RPC mock stands in
// for wavesrv's two review commands: `reviewsidebar` answers from a script, one answer held until a step releases it, and
// `reviewsidebarkeep` is only recorded. No haiku call is ever made. Clicks and Esc are real CDP input events.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";
import { checks } from "./checks.mjs";

const NAME = "sidebar-review";
const WAIT_MS = 15_000;
const SHORT_MS = 5_000;
// the layout spring (visualDuration 0.35s) and a fold have come to rest well within this
const SETTLE_MS = 2_000;
const PROJECT = "verify-sidebar-review";
const EMPTY_PROJECT = "verify-sidebar-review-empty";
const MOCK_KEY = "__sidebarReviewMock";
const VK = { Escape: 27 };
const q = JSON.stringify;

// the copy the page writes where the answer carries none
const READING = "Reading…";
const CODEX_LINE = "No summary: only Claude agents are read for now.";
const EMPTY_LINE = "No conversation yet.";
const KEPT_LINE = "Kept earlier.";
const FAILED_LINE = "Could not read this agent.";
const HEADER_6 = "6 of 7 read · 2 skipped, kept earlier";
const HEADER_7 = "7 of 7 read · 2 skipped, kept earlier";

const read = (summary, suggest) => ({ status: "read", summary, suggest });

// The agents on the roster, in sidebar order, each over a real fixture tab. `answer` is what the mock's stream says for it.
// rule: idle, committed and read, so the rules decide Close (D8) and haiku's Keep is not used. haikuA / haikuB: idle, no
// rule, haiku says Close. keeper: haiku says Keep. asking / working: the rules decide Keep. held: its answer is held until
// step 3. keptA / keptB: kept in an earlier review, one with a cached summary. codex: never read. noTranscript: a Claude
// agent with no conversation yet.
const AGENTS = [
    {
        key: "rule",
        name: "sync retries",
        extra: { committed: true },
        answer: read("Added retries to the sync client and committed them. Nothing is left but a push.", "keep"),
    },
    {
        key: "haikuA",
        name: "rename config keys",
        answer: read("Renamed the config keys and updated the docs. Nothing is left to do.", "close"),
    },
    {
        key: "haikuB",
        name: "flaky date test",
        answer: read("Fixed the flaky date test and merged the branch. Nothing is left.", "close"),
    },
    {
        key: "keeper",
        name: "rate limiter",
        answer: read("Started a rate limiter but stopped before wiring it in. The wiring is left.", "keep"),
    },
    {
        key: "asking",
        name: "settings question",
        state: "asking",
        answer: read("Asks whether to migrate the old settings file now or on first launch.", "keep"),
    },
    {
        key: "working",
        name: "bulk migration",
        state: "working",
        answer: read("Migrating 40 files to the new format; about half are done.", "keep"),
    },
    {
        key: "held",
        name: "export script",
        hold: true,
        answer: read("Wrote the export script and ran it once. Its output format still needs a look.", "keep"),
    },
    {
        key: "keptA",
        name: "design review wait",
        answer: { status: "kept", summary: "Kept last week: waiting on the design review." },
    },
    { key: "keptB", name: "billing spike", answer: { status: "kept" } },
    { key: "codex", name: "codex lint pass", harness: "codex", answer: { status: "skipped", suggest: "keep" } },
    { key: "noTranscript", name: "fresh agent", path: false, answer: { status: "empty", suggest: "keep" } },
];
const BY_KEY = Object.fromEntries(AGENTS.map((a) => [a.key, a]));

// rows that must not show: a plain terminal and an engine session. Mock only, no tab.
const TERM_ID = "fx-sr-terminal";
const RUN_ID = "fx-sr-run-worker";
// step 10's row: an id that is no tab, so its close fails with "tab … not found in workspace"
const GHOST_ID = "fx-sr-ghost";
const GHOST_ANSWER = read("A ghost: no tab backs this row.", "keep");

// the Claude transcripts the rows with a path carry; written, so Chat (step 5) can open one
const TRANSCRIPT_TEXT = (a) => [
    `look at ${a.name}`,
    `Looked at ${a.name}: this is a fixture conversation for the review scenario.`,
];

// --- page expressions -------------------------------------------------------------------------------------------------

const FLAT = `((el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim())`;

// everything the scenario reads of the review, as one object; { page: false } when the page is not on screen
const SNAPSHOT = `(() => {
    const flat = ${FLAT};
    // the Review button lives in the Sidebar panel, closed at rest: what it would say the panel's trigger carries
    const trigger = document.querySelector("[data-rail-mode-button]");
    const page = document.querySelector("[data-review-page]");
    const out = {
        page: page != null,
        review: trigger?.getAttribute("data-rail-review") ?? null,
        dot: trigger?.querySelector("[data-rail-review-dot]") != null,
    };
    if (!page) return out;
    const num = (el) => {
        const m = /\\d+/.exec(flat(el));
        return m ? Number(m[0]) : null;
    };
    out.header = flat(document.querySelector("[data-review-header-line]"));
    out.readAgain = document.querySelector("[data-review-read-again]") != null;
    out.rows = [...document.querySelectorAll("[data-review-row]")].map((r) => {
        const sum = r.querySelector("[data-review-summary]");
        const title = r.querySelector("[data-review-title]");
        const on = (which) => r.querySelector('[data-review-switch="' + which + '"]')?.getAttribute("aria-pressed") ?? null;
        const err = r.querySelector("[data-review-row-error]");
        return {
            id: r.getAttribute("data-review-row"),
            group: r.getAttribute("data-review-row-group"),
            pick: r.getAttribute("data-review-pick"),
            title: flat(title),
            color: title ? getComputedStyle(title).color : null,
            summary: flat(sum),
            faint: sum != null && sum.hasAttribute("data-faint"),
            close: on("close"),
            keep: on("keep"),
            error: err ? flat(err) : null,
            height: Math.round(r.getBoundingClientRect().height),
        };
    });
    out.groups = {};
    for (const g of document.querySelectorAll("[data-review-group]")) {
        out.groups[g.getAttribute("data-review-group")] = num(g.querySelector("[data-review-group-count]"));
    }
    const toggle = document.querySelector("[data-review-kept-toggle]");
    out.kept = toggle ? { expanded: toggle.getAttribute("aria-expanded") } : null;
    const empty = document.querySelector("[data-review-empty]");
    out.empty = empty ? flat(empty) : null;
    const foot = document.querySelector("[data-review-footer]");
    out.footer = foot
        ? {
              line: flat(foot.querySelector("[data-review-footer-line]")),
              warnings: [...foot.querySelectorAll("[data-review-warning]")].map((w) => flat(w)),
              close: flat(foot.querySelector("[data-review-close]")),
              cancel: foot.querySelector("[data-review-cancel]") != null,
          }
        : null;
    return out;
})()`;

// What breaks "each row drawn once, under its group's head" in a snapshot, by fixture key: a row drawn twice, a row under
// no head, a head whose count is not the rows drawn under it (folded Kept earlier draws none). A row folding away breaks
// it for a moment, so a step reads it once the motion settles (`settled`).
function drawnWrong(s, names) {
    if (!s?.page) return [];
    const rows = s.rows ?? [];
    const name = (id) => names[id] ?? id;
    const wrong = [];
    const times = new Map();
    for (const r of rows) times.set(r.id, (times.get(r.id) ?? 0) + 1);
    for (const [id, n] of times) if (n > 1) wrong.push(`${name(id)} drawn ${n} times`);
    for (const r of rows) if (r.group == null || s.groups?.[r.group] == null) wrong.push(`${name(r.id)} under no head (group ${r.group})`);
    for (const [g, count] of Object.entries(s.groups ?? {})) {
        const drawn = rows.filter((r) => r.group === g).length;
        const want = g === "kept" && s.kept?.expanded !== "true" ? 0 : count;
        if (drawn !== want) wrong.push(`${g}: ${drawn} rows drawn under a head counting ${count}`);
    }
    return wrong;
}

const rowSel = (id) => `[data-review-row="${id}"]`;
const switchExpr = (id, which) => `document.querySelector('${rowSel(id)} [data-review-switch="${which}"]')`;
const norm = (p) => String(p).replace(/\\/g, "/").toLowerCase();

export default function (kit) {
    const { waveService, polishNap, ahReload, GRID_KEY, GRID_EMPTY } = kit;
    const { makeTab, closeTabs } = AC.tabFixtures({ waveService });

    // --- input ------------------------------------------------------------------------------------------------------

    async function press(h, name, nap = 400) {
        for (const type of ["keyDown", "keyUp"]) {
            await h.cdp("Input.dispatchKeyEvent", { type, key: name, code: name, windowsVirtualKeyCode: VK[name] });
        }
        await polishNap(nap);
    }

    // A mouse click at the middle of the element `expr` evaluates to, after scrolling it into view and letting it settle.
    // False when none is drawn, or when something else covers its middle (the sticky footer over a row, say).
    async function click(h, expr) {
        const measure = () =>
            h.ev(`(() => {
                const el = ${expr};
                if (!el) return null;
                el.scrollIntoView({ block: "center", inline: "nearest" });
                const r = el.getBoundingClientRect();
                if (!(r.width > 0 && r.height > 0)) return null;
                const x = Math.round(r.x + r.width / 2);
                const y = Math.round(r.y + r.height / 2);
                const hit = document.elementFromPoint(x, y);
                return { x, y, top: hit != null && (hit === el || el.contains(hit)) };
            })()`);
        let box = await measure();
        for (let i = 0; i < 8 && box != null; i++) {
            await polishNap(120);
            const again = await measure();
            const steady = again != null && again.x === box.x && again.y === box.y;
            box = again;
            if (steady) break;
        }
        if (box == null || !box.top) return false;
        await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: box.x, y: box.y });
        for (const type of ["mousePressed", "mouseReleased"]) {
            await h.cdp("Input.dispatchMouseEvent", { type, x: box.x, y: box.y, button: "left", clickCount: 1 });
        }
        await polishNap(300);
        return true;
    }

    async function shot(h, name) {
        try {
            await h.shot(`cdp-shots/${NAME}-${name}.png`);
        } catch (e) {
            console.error(`${NAME}: the shot ${name} failed: ${e?.message ?? e}`);
        }
    }

    // polls a Node-side check until it holds
    async function until(check, ms = SHORT_MS) {
        for (let waited = 0; waited < ms; waited += 200) {
            if (await check()) return true;
            await polishNap(200);
        }
        return false;
    }

    const snap = (h) => h.ev(SNAPSHOT);
    // polls the snapshot until `ok(s)` holds; resolves to that snapshot, or to the last one read when time ran out
    async function untilSnap(h, ok, ms = SHORT_MS) {
        let s = await snap(h);
        for (let waited = 0; waited < ms; waited += 200) {
            if (ok(s)) return { held: true, s };
            await polishNap(200);
            s = await snap(h);
        }
        return { held: ok(s), s };
    }
    // the page once each row is drawn once under its head (drawnWrong), or as it stood after SETTLE_MS; `wrong` lists what
    // still breaks it, [] when it holds
    async function settled(h, names) {
        const got = await untilSnap(h, (s) => drawnWrong(s, names).length === 0, SETTLE_MS);
        return { ...got, wrong: drawnWrong(got.s, names) };
    }

    // --- the RPC mock -----------------------------------------------------------------------------------------------

    // Stands in for wavesrv's two review commands and records what the page sends; every other call goes on to whatever
    // client was installed before. `reviewsidebar` is answered from m.answers, in input order but for the held ids (m.hold),
    // which wait for m.release(id); an id in m.failOnce answers `failed` once. Each stream is kept in m.streams with the
    // facts it was given, the ids it answered and whether it was cancelled. `reviewsidebarkeep` is recorded in m.calls.
    async function installMock(h, answers, hold) {
        const got = await AC.agentPage(
            h,
            `const api = (await mod("app/store/wshclientapi.ts")).RpcApi;
            if (!api || typeof api.setMockRpcClient !== "function") return "no-api";
            if (window.${MOCK_KEY}) return "already-installed";
            const prev = api.mockClient ?? null;
            const m = { api, prev, calls: [], streams: [], answers: ${q(answers)}, hold: ${q(hold)}, released: {}, failOnce: {} };
            m.release = (id) => {
                m.released[id] = true;
                for (const c of m.streams) if (c.waitingOn === id && c.wake) c.wake();
            };
            m.stream = (data) => {
                const facts = data?.agents ?? [];
                const call = { agents: facts.map((a) => a.id), facts, sent: [], cancelled: false, waitingOn: null, wake: null };
                m.streams.push(call);
                const heldNow = (id) => m.hold[id] === true && m.released[id] !== true;
                const order = [...call.agents.filter((id) => !heldNow(id)), ...call.agents.filter(heldNow)];
                let i = 0;
                let done = false;
                const stop = () => {
                    call.cancelled = true;
                    done = true;
                    if (call.wake) call.wake();
                };
                const end = { done: true, value: undefined };
                return {
                    async next() {
                        if (done || call.cancelled) return end;
                        if (i >= order.length) {
                            done = true;
                            return end;
                        }
                        const id = order[i++];
                        if (heldNow(id)) {
                            await new Promise((res) => {
                                call.waitingOn = id;
                                call.wake = res;
                            });
                            call.waitingOn = null;
                            call.wake = null;
                        } else {
                            await new Promise((res) => setTimeout(res, 40));
                        }
                        if (call.cancelled) return end;
                        let out = m.answers[id];
                        if (m.failOnce[id]) {
                            delete m.failOnce[id];
                            out = { status: "failed", error: "the read timed out" };
                        }
                        if (!out) out = { status: "failed", error: "no scripted answer" };
                        call.sent.push(id);
                        return { done: false, value: { ...out, id } };
                    },
                    async return() {
                        stop();
                        return end;
                    },
                    async throw(e) {
                        stop();
                        throw e;
                    },
                    [Symbol.asyncIterator]() {
                        return this;
                    },
                };
            };
            api.setMockRpcClient({
                mockWshRpcCall(client, command, data, opts) {
                    if (command === "reviewsidebarkeep") {
                        m.calls.push({ command, data });
                        return Promise.resolve(null);
                    }
                    return prev ? prev.mockWshRpcCall(client, command, data, opts) : client.wshRpcCall(command, data, opts);
                },
                mockWshRpcStream(client, command, data, opts) {
                    if (command === "reviewsidebar") return m.stream(data);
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
    const keepCalls = (h) => h.ev(`(window.${MOCK_KEY}?.calls ?? []).filter((c) => c.command === "reviewsidebarkeep")`);
    const clearCalls = (h) => h.ev(`(() => { if (window.${MOCK_KEY}) window.${MOCK_KEY}.calls.length = 0; return true; })()`);
    const release = (h, id) => h.ev(`(() => { window.${MOCK_KEY}?.release(${q(id)}); return true; })()`);
    const failOnce = (h, id) => h.ev(`(() => { if (window.${MOCK_KEY}) window.${MOCK_KEY}.failOnce[${q(id)}] = true; return true; })()`);
    // how many streams the page has started, and the newest one's ids, answers sent and cancelled flag
    const streamInfo = (h) =>
        h.ev(`(() => {
            const m = window.${MOCK_KEY};
            if (!m) return null;
            const last = m.streams[m.streams.length - 1];
            return { streams: m.streams.length, last: last ? { agents: last.agents, sent: last.sent, cancelled: last.cancelled } : null };
        })()`);
    const streamFacts = (h, n) => h.ev(`window.${MOCK_KEY}?.streams[${n}]?.facts ?? null`);

    // --- fixtures ---------------------------------------------------------------------------------------------------

    const roster = (ctx, { without = [], ghost = false } = {}) => {
        const now = Date.now();
        const base = {
            project: PROJECT,
            task: "",
            agent: "claude",
            model: "opus",
            state: "idle",
            usage: { contextpct: 20 },
        };
        const rows = AGENTS.filter((a) => !without.includes(a.key)).map((a, i) => {
            const tab = ctx.tab[a.key];
            const state = a.state ?? "idle";
            return {
                ...base,
                id: tab.tabId,
                name: a.name,
                blockId: tab.blockId,
                agent: a.harness ?? "claude",
                state,
                ...(state === "idle" ? { idleSince: now - (20 + i * 7) * 60_000 } : { stateSince: now - 6 * 60_000 }),
                ...(state === "asking"
                    ? {
                          blockedMs: 6 * 60_000,
                          ask: {
                              questions: [
                                  {
                                      question: "Migrate the old settings file now or on first launch?",
                                      options: [{ label: "Now" }, { label: "On first launch" }],
                                  },
                              ],
                          },
                      }
                    : {}),
                ...(state === "working" ? { activity: "Editing migrate.ts" } : {}),
                ...(ctx.paths[a.key] ? { transcriptPath: ctx.paths[a.key] } : {}),
                ...(a.extra ?? {}),
            };
        });
        rows.push(
            { ...base, id: TERM_ID, name: "plain shell", kind: "terminal", agent: "terminal" },
            {
                ...base,
                id: RUN_ID,
                name: "run worker",
                state: "working",
                stateSince: now - 3 * 60_000,
                runId: "fx-sr-run",
            }
        );
        if (ghost) rows.push({ ...base, id: GHOST_ID, name: "ghost agent", idleSince: now - 90 * 60_000 });
        return rows;
    };

    const idOf = (ctx, key) => ctx.tab[key].tabId;
    const keyById = (ctx) => ({
        ...Object.fromEntries(Object.entries(ctx.tab).map(([k, t]) => [t.tabId, k])),
        [TERM_ID]: "terminal",
        [RUN_ID]: "run",
        [GHOST_ID]: "ghost",
    });
    // the row of a key in a snapshot, or null
    const rowOf = (ctx, s, key) => s.rows?.find((r) => r.id === idOf(ctx, key)) ?? null;
    // the keys of the rows in a group, sorted
    const inGroup = (ctx, s, g) => (s.rows ?? []).filter((r) => r.group === g).map((r) => keyById(ctx)[r.id] ?? r.id).sort();

    // the tab ids wavesrv's workspace holds now (h.rpc goes round the page's RPC mock)
    async function workspaceTabs(h, ctx) {
        const list = await h.rpc("workspacelist", null);
        const ws = list.find((w) => w.workspacedata?.oid === ctx.workspaceId);
        return ws?.workspacedata?.tabids ?? [];
    }

    // the tabs Close N took are no longer the test's to close in teardown
    const forget = (ctx, keys) => {
        const gone = new Set(keys.map((k) => idOf(ctx, k)));
        ctx.tabIds = (ctx.tabIds ?? []).filter((id) => !gone.has(id));
    };

    const scenario = {
        name: NAME,
        surface: "agent",

        async arrange(h) {
            const ctx = { dir: mkdtempSync(join(tmpdir(), "verify-sidebar-review-")), prev: {}, tab: {}, paths: {} };
            let at = "reading the keys";
            try {
                for (const k of [GRID_KEY, "agent.chatmode"]) ctx.prev[k] = await h.ev(`localStorage.getItem(${q(k)})`);

                at = "writing the transcripts";
                for (const a of AGENTS) {
                    if (a.path === false) continue;
                    const [ask, answer] = TRANSCRIPT_TEXT(a);
                    ctx.paths[a.key] = AC.writeTranscript(ctx.dir, `sr-${a.key}`, [
                        AC.userText(ask, { cwd: ctx.dir, ts: new Date(Date.now() - 600_000).toISOString() }),
                        AC.assistantText(answer, { cwd: ctx.dir, ts: new Date(Date.now() - 598_000).toISOString() }),
                    ]);
                }

                at = "resetting the stores";
                await h.ev(`localStorage.setItem(${q(GRID_KEY)}, ${q(JSON.stringify(GRID_EMPTY))})`);
                await h.ev(`localStorage.removeItem("agent.chatmode")`);
                if (!(await ahReload(h))) throw new Error("the page did not come back after the reload");
                await h.goto("agent");
                ctx.prevFilter = await AC.agentPage(h, `return globalStore.get(agentsModel().projectFilterAtom);`);
                await AC.agentPage(h, `globalStore.set(agentsModel().projectFilterAtom, "all"); return true;`);

                at = "making the tabs";
                for (const a of AGENTS) ctx.tab[a.key] = await makeTab(h, ctx, { label: `sr ${a.key}` });

                at = "installing the RPC mock";
                const answers = Object.fromEntries(AGENTS.map((a) => [idOf(ctx, a.key), a.answer]));
                answers[GHOST_ID] = GHOST_ANSWER;
                const hold = Object.fromEntries(AGENTS.filter((a) => a.hold).map((a) => [idOf(ctx, a.key), true]));
                await installMock(h, answers, hold);

                at = "setting the roster";
                await AC.setRoster(h, roster(ctx));
                // every fixture agent has read its turns: the rule row is Close only while its unread count is 0
                await AC.agentPage(
                    h,
                    `const U = await mod("app/view/agents/unreadagentsstore.ts");
                    const ids = new Set(${q(Object.values(ctx.tab).map((t) => t.tabId))});
                    globalStore.set(U.unreadAgentsAtom, new Map([...globalStore.get(U.unreadAgentsAtom)].filter(([id]) => !ids.has(id))));
                    return true;`
                );
            } catch (e) {
                ctx.arrangeError = `${at}: ${String(e?.message ?? e)}`;
            }
            return ctx;
        },

        async assert(h, ctx) {
            const steps = [];
            const rec = (step, c, detail) =>
                steps.push({ step, ok: c.ok, detail: typeof detail === "string" ? detail : JSON.stringify(detail), checks: c.list });
            if (ctx.arrangeError != null) {
                steps.push({ step: "0. the fixture tabs, transcripts, roster and RPC mock", ok: false, detail: ctx.arrangeError });
                return steps;
            }
            const run = async (name, fn) => {
                try {
                    await fn(name);
                } catch (e) {
                    steps.push({ step: name, ok: false, detail: `the step threw: ${String(e?.message ?? e)}` });
                }
            };
            await h.cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
            const ID = (key) => idOf(ctx, key);
            const NAMES = keyById(ctx);
            const ONCE = "each row is drawn once, under its group's head, once the motion settles";
            // Review is the Sidebar panel's foot: open the panel from the app bar's list-mode half, read what the button says,
            // press it. False when either press misses; the label is the panel button's words before the press.
            const pressReview = async () => {
                const opened = await click(h, `document.querySelector("[data-rail-mode-button]")`);
                const shown = opened && (await until(() => h.ev(`document.querySelector("[data-rail-mode-menu] [data-review-button]") != null`), SHORT_MS));
                await polishNap(300);
                const label = shown ? await h.ev(`document.querySelector("[data-review-button]")?.textContent?.trim() ?? null`) : null;
                const pressed = shown && (await click(h, `document.querySelector("[data-review-button]")`));
                const shut = pressed && (await until(() => h.ev(`document.querySelector("[data-rail-mode-menu]") == null`), SHORT_MS));
                return { ok: pressed && shut, label };
            };
            // a snapshot for a step's detail: the rows by fixture key, without the colour and height only a check reads
            const trim = (s) =>
                s.rows
                    ? {
                          ...s,
                          rows: s.rows.map((r) => ({
                              row: keyById(ctx)[r.id] ?? r.id,
                              group: r.group,
                              pick: r.pick,
                              title: r.title,
                              summary: r.summary,
                              faint: r.faint,
                              error: r.error,
                          })),
                      }
                    : s;
            // the 11 Claude and codex rows of the first stream's input, as the page sent them
            const KEYS = AGENTS.map((a) => a.key).sort();

            // 1. Review opens the page
            await run("1. Review opens the page: the rows in their groups, the header, Kept earlier folded, the footer", async (name) => {
                const pressed1 = await pressReview();
                const clicked = pressed1.ok;
                const ready = await untilSnap(
                    h,
                    (s) => s.page && s.rows.filter((r) => r.summary === READING).length === 1,
                    WAIT_MS
                );
                const info = await streamInfo(h);
                // the non-held answers all landed (ten of eleven), and the command's facts are there to read
                await until(async () => ((await streamInfo(h))?.last?.sent.length ?? 0) >= AGENTS.length - 1, WAIT_MS);
                const s = (await snap(h)) ?? ready.s;
                const once = await settled(h, NAMES);
                const facts = (await streamFacts(h, 0)) ?? [];
                const fact = (key) => facts.find((a) => a.id === ID(key));
                await shot(h, "1-opened");

                const c = checks();
                c.is("pressed the Sidebar panel's Review button, which read Review sidebar, and the panel closed", clicked && pressed1.label === "Review sidebar", pressed1);
                c.is("the page is on screen", s.page, s.page);
                c.eq("the panel's trigger says the review page shows, with no dot", { review: s.review, dot: s.dot }, { review: "shown", dot: false });
                c.eq("Suggested to close: the rule's row, and haiku's two", inGroup(ctx, s, "close"), ["haikuA", "haikuB", "rule"]);
                c.eq("Suggested to keep: the keeper, the asking, the working, codex and the no-transcript row", inGroup(ctx, s, "keep"), [
                    "asking",
                    "codex",
                    "keeper",
                    "noTranscript",
                    "working",
                ]);
                c.eq("Still reading: the held row", inGroup(ctx, s, "reading"), ["held"]);
                c.eq("the groups' counts", { close: s.groups?.close, keep: s.groups?.keep, reading: s.groups?.reading, kept: s.groups?.kept }, { close: 3, keep: 5, reading: 1, kept: 2 });
                c.eq("no plain terminal and no run session row", (s.rows ?? []).filter((r) => r.id === TERM_ID || r.id === RUN_ID).map((r) => r.id), []);
                c.eq("one stream, for the eleven agents and neither the terminal nor the run session", { streams: info?.streams, ids: (facts ?? []).map((a) => keyById(ctx)[a.id] ?? a.id).sort() }, { streams: 1, ids: KEYS });
                c.eq(
                    "the facts it sent: the rule row idle, committed and read; the working and asking states; codex's harness; no path for the no-transcript row",
                    {
                        rule: { state: fact("rule")?.state, committed: fact("rule")?.committed === true, unread: fact("rule")?.unread ?? 0, harness: fact("rule")?.harness },
                        working: fact("working")?.state,
                        asking: fact("asking")?.state,
                        codex: fact("codex")?.harness,
                        noPath: !fact("noTranscript")?.transcriptpath,
                    },
                    { rule: { state: "idle", committed: true, unread: 0, harness: "claude" }, working: "working", asking: "asking", codex: "codex", noPath: true }
                );
                c.eq("the header line", s.header, HEADER_6);
                c.eq("Kept earlier is folded, with count 2", { expanded: s.kept?.expanded, count: s.groups?.kept }, { expanded: "false", count: 2 });
                c.eq("the held row reads Reading…", rowOf(ctx, s, "held")?.summary, READING);
                c.eq("codex's line, faint", { summary: rowOf(ctx, s, "codex")?.summary, faint: rowOf(ctx, s, "codex")?.faint }, { summary: CODEX_LINE, faint: true });
                c.eq("the no-transcript row's line, faint", { summary: rowOf(ctx, s, "noTranscript")?.summary, faint: rowOf(ctx, s, "noTranscript")?.faint }, { summary: EMPTY_LINE, faint: true });
                c.eq("haiku's summary on a read row", rowOf(ctx, s, "haikuA")?.summary, BY_KEY.haikuA.answer.summary);
                c.eq("the footer's button", s.footer?.close, "Close 3 agents");
                c.has("the footer's line", s.footer?.line ?? "", "3 agents will be closed. Their conversations stay in History.");
                c.eq("no warning yet", s.footer?.warnings, []);
                c.eq(ONCE, once.wrong, []);
                rec(name, c, { clicked, ready: ready.held, info, s: trim(s) });
            });

            // 2. the working agent flipped to Close
            await run("2. the working agent flipped to Close: its warning, Close 4 agents, a dimmed title", async (name) => {
                const before = rowOf(ctx, await snap(h), "working");
                const clicked = await click(h, switchExpr(ID("working"), "close"));
                // the title's colour moves with a transition: read it once it matches the Close rows'
                const after = await untilSnap(
                    h,
                    (s) => rowOf(ctx, s, "working")?.pick === "close" && rowOf(ctx, s, "working")?.color === rowOf(ctx, s, "rule")?.color,
                    SHORT_MS
                );
                const s = after.s;
                const row = rowOf(ctx, s, "working");
                const once = await settled(h, NAMES);
                await shot(h, "2-working-to-close");
                let picture = null;
                try {
                    picture = await h.whatsnewShot("sidebar-review", { selector: "[data-review-page]" });
                } catch (e) {
                    console.log(`whatsnew shot sidebar-review: ${e?.message ?? e}`);
                }

                const c = checks();
                c.is("pressed Close on the working row", clicked, clicked);
                c.eq("the row's pick and its switch", { pick: row?.pick, close: row?.close, keep: row?.keep }, { pick: "close", close: "true", keep: "false" });
                c.eq("the row stays in its suggestion's group", row?.group, "keep");
                c.has("its title is the fixture's", row?.title ?? "", BY_KEY.working.name);
                c.eq("one warning, naming the agent", s.footer?.warnings, [`${row?.title} is still working and will be stopped.`]);
                c.eq("the footer's button", s.footer?.close, "Close 4 agents");
                c.is("its title is dimmed: a colour of its own, the same as a Close row's", before != null && row != null && row.color !== before.color && row.color === rowOf(ctx, s, "rule")?.color, { before: before?.color, after: row?.color, rule: rowOf(ctx, s, "rule")?.color });
                c.eq("the held row is still reading", rowOf(ctx, s, "held")?.summary, READING);
                c.eq("the header line is unchanged", s.header, HEADER_6);
                c.eq(ONCE, once.wrong, []);
                rec(name, c, { clicked, picture: picture?.comment ?? picture, s: trim(s) });
            });

            // 3. the held answer released
            await run("3. the held answer released: the row moves into its group with its summary, the header reads 7 of 7", async (name) => {
                await release(h, ID("held"));
                const landed = await untilSnap(h, (s) => rowOf(ctx, s, "held")?.group === "keep" && rowOf(ctx, s, "held")?.summary === BY_KEY.held.answer.summary, SHORT_MS);
                await polishNap(300);
                const s = await snap(h);
                const once = await settled(h, NAMES);
                await shot(h, "3-held-answered");

                const c = checks();
                c.is("the row left Still reading and reads its summary", landed.held, rowOf(ctx, s, "held"));
                c.eq("the row's group", rowOf(ctx, s, "held")?.group, "keep");
                c.eq("its summary is haiku's, not faint", { summary: rowOf(ctx, s, "held")?.summary, faint: rowOf(ctx, s, "held")?.faint }, { summary: BY_KEY.held.answer.summary, faint: false });
                c.eq("the header line", s.header, HEADER_7);
                // read once the motion settles: Still reading's head folds away on the spring, so at 300ms it can still be there
                c.eq("the groups' counts", { close: once.s.groups?.close, keep: once.s.groups?.keep, reading: once.s.groups?.reading ?? 0, kept: once.s.groups?.kept }, { close: 3, keep: 6, reading: 0, kept: 2 });
                c.eq("the step 2 flip is kept: Close 4 agents", { close: s.footer?.close, working: rowOf(ctx, s, "working")?.pick }, { close: "Close 4 agents", working: "close" });
                c.eq(ONCE, once.wrong, []);
                rec(name, c, { landed: landed.held, s: trim(s) });
            });

            // 4. Kept earlier opens
            await run("4. Kept earlier opened on its head: the cached summary, and Kept earlier. for the row with none", async (name) => {
                const clicked = await click(h, `document.querySelector("[data-review-kept-toggle]")`);
                const open = await untilSnap(
                    h,
                    (s) => s.kept?.expanded === "true" && rowOf(ctx, s, "keptA")?.height > 0 && rowOf(ctx, s, "keptB")?.height > 0,
                    SHORT_MS
                );
                await polishNap(500);
                const s = await snap(h);
                const once = await settled(h, NAMES);
                await shot(h, "4-kept-earlier-open");

                const a = rowOf(ctx, s, "keptA");
                const b = rowOf(ctx, s, "keptB");
                const c = checks();
                c.is("pressed Kept earlier's head", clicked, clicked);
                c.eq("the head says it is open", s.kept?.expanded, "true");
                c.is("both rows are drawn", open.held, { a: a?.height, b: b?.height });
                c.eq("both are in Kept earlier", { a: a?.group, b: b?.group }, { a: "kept", b: "kept" });
                c.eq("the cached summary, not faint", { summary: a?.summary, faint: a?.faint }, { summary: BY_KEY.keptA.answer.summary, faint: false });
                c.eq("the row with none reads Kept earlier., faint", { summary: b?.summary, faint: b?.faint }, { summary: KEPT_LINE, faint: true });
                c.eq("their switches start on Keep", { a: [a?.close, a?.keep], b: [b?.close, b?.keep] }, { a: ["false", "true"], b: ["false", "true"] });
                c.eq("the footer is unchanged", s.footer?.close, "Close 4 agents");
                c.eq(ONCE, once.wrong, []);
                rec(name, c, { open: open.held, s: trim(s) });
            });

            // 5. opening an agent, and Back to review
            await run("5. a row's title opens the agent, the trigger carries its dot and the panel reads Back to review; pressing it brings the page back with the flip", async (name) => {
                const streamsBefore = (await streamInfo(h))?.streams;
                const clicked = await click(h, `document.querySelector('${rowSel(ID("keeper"))} [data-review-open]')`);
                const away = await untilSnap(h, (s) => !s.page && s.review === "waiting", WAIT_MS);
                const focus = await AC.agentPage(h, `return globalStore.get(agentsModel().focusIdAtom);`);
                await shot(h, "5-agent-opened");
                const behind = away.s;

                const pressed5 = await pressReview();
                const back = pressed5.ok;
                const returned = await untilSnap(h, (s) => s.page && rowOf(ctx, s, "working") != null, SHORT_MS);
                await polishNap(300);
                const s = await snap(h);
                const info = await streamInfo(h);
                const once = await settled(h, NAMES);
                await shot(h, "5-back-to-review");

                const c = checks();
                c.is("pressed the row's title", clicked, clicked);
                c.eq("that agent is open", focus, ID("keeper"));
                c.is("the page is off screen while it shows", away.held && !behind.page, behind);
                c.eq("the trigger says a review waits, and carries its dot", { review: behind.review, dot: behind.dot }, { review: "waiting", dot: true });
                c.is("the panel's button read Back to review, and was pressed", back && pressed5.label === "Back to review", pressed5);
                c.is("the page is back", returned.held, s.page);
                c.eq("the trigger says the page shows again, the dot gone", { review: s.review, dot: s.dot }, { review: "shown", dot: false });
                c.eq("the step 2 flip is kept", { pick: rowOf(ctx, s, "working")?.pick, close: s.footer?.close }, { pick: "close", close: "Close 4 agents" });
                c.eq("the session was kept: no new stream", info?.streams, streamsBefore);
                c.eq(ONCE, once.wrong, []);
                rec(name, c, { streamsBefore, info, s: trim(s) });
            });

            // 6. Close N
            await run("6. Close N: the keep command, the closed tabs gone, the page left", async (name) => {
                await clearCalls(h);
                const clicked = await click(h, `document.querySelector("[data-review-close]")`);
                const left = await untilSnap(h, (s) => !s.page, WAIT_MS);
                const closedKeys = ["rule", "haikuA", "haikuB", "working"];
                const keptKeys = ["keeper", "asking", "held", "keptA", "keptB", "codex", "noTranscript"];
                let tabs = await workspaceTabs(h, ctx);
                await until(async () => {
                    tabs = await workspaceTabs(h, ctx);
                    return closedKeys.every((k) => !tabs.includes(ID(k)));
                }, WAIT_MS);
                const calls = await keepCalls(h);
                const paths = (calls[0]?.data?.transcriptpaths ?? []).map(norm).sort();
                // D17: read, kept and skipped rows left on Keep carry a mark; the flipped one, the Close rows and the row with no path do not
                const want = ["keeper", "asking", "held", "keptA", "keptB", "codex"].map((k) => norm(ctx.paths[k])).sort();
                await shot(h, "6-closed");

                const c = checks();
                c.is("pressed Close 4 agents", clicked, clicked);
                c.eq("one keep command went out", calls.length, 1);
                c.eq("its paths: the Keep rows that were read, kept or skipped, and no Close row", paths, want);
                c.eq("the four Close rows' tabs are gone from wavesrv's workspace", closedKeys.filter((k) => tabs.includes(ID(k))), []);
                c.eq("the other tabs remain", keptKeys.filter((k) => !tabs.includes(ID(k))), []);
                c.is("the page has left", left.held, left.s);
                c.eq("the trigger says no review, with no dot", { review: left.s.review, dot: left.s.dot }, { review: null, dot: false });
                rec(name, c, { clicked, calls, paths, want, tabs });
                forget(ctx, closedKeys);
                // wavesrv's roster would no longer list the four: the mock's does not follow a closed tab
                await AC.setRoster(h, roster(ctx, { without: closedKeys }));
            });

            // 7. Esc
            await run("7. reopened, Esc closes the page and sends no keep command", async (name) => {
                await clearCalls(h);
                const opened = (await pressReview()).ok;
                // Kept earlier is folded in a new session, so at least the five rows outside it are drawn
                const up = await untilSnap(h, (s) => s.page && s.rows.length >= 5, WAIT_MS);
                await until(async () => {
                    const i = await streamInfo(h);
                    return i?.last != null && i.last.sent.length === i.last.agents.length;
                }, WAIT_MS);
                // every answer in: the rows read on reopening have moved to their groups
                const once = await settled(h, NAMES);
                await shot(h, "7-reopened");
                await press(h, "Escape");
                const left = await untilSnap(h, (s) => !s.page, SHORT_MS);
                const calls = await keepCalls(h);

                const c = checks();
                c.is("pressed Review", opened, opened);
                c.is("the page opened", up.held, up.s.page);
                c.eq(ONCE, once.wrong, []);
                c.is("Esc closed the page", left.held, left.s);
                c.eq("no keep command was sent", calls.length, 0);
                c.eq("the trigger says no review, with no dot: the session ended", { review: left.s.review, dot: left.s.dot }, { review: null, dot: false });
                rec(name, c, { opened, calls, s: trim(once.s) });
            });

            // 8. a project with no agents
            await run("8. with the project filter on a project with no agents the page says No agents to review.", async (name) => {
                await AC.agentPage(h, `globalStore.set(agentsModel().projectFilterAtom, ${q(EMPTY_PROJECT)}); return true;`);
                await polishNap(300);
                const opened = (await pressReview()).ok;
                const up = await untilSnap(h, (s) => s.page && s.empty != null, WAIT_MS);
                await shot(h, "8-empty");
                const s = up.s;

                const c = checks();
                c.is("pressed Review", opened, opened);
                c.is("the page opened", s.page, s.page);
                c.eq("the empty state", s.empty, "No agents to review.");
                c.eq("no rows", s.rows?.length, 0);
                rec(name, c, { opened, s: trim(s) });
                await press(h, "Escape");
                await AC.agentPage(h, `globalStore.set(agentsModel().projectFilterAtom, "all"); return true;`);
                await polishNap(300);
            });

            // 9. a failed read, and Read again
            await run("9. a failed read shows Could not read this agent. on Keep; Read again streams again and the row reads", async (name) => {
                const startN = (await streamInfo(h))?.streams ?? 0;
                await failOnce(h, ID("keeper"));
                const opened = (await pressReview()).ok;
                const failed = await untilSnap(h, (s) => s.page && rowOf(ctx, s, "keeper")?.summary === FAILED_LINE, WAIT_MS);
                await shot(h, "9-failed-read");
                const row = rowOf(ctx, failed.s, "keeper");
                const midInfo = await streamInfo(h);
                const again = await click(h, `document.querySelector("[data-review-read-again]")`);
                const ok = await untilSnap(h, (s) => rowOf(ctx, s, "keeper")?.summary === BY_KEY.keeper.answer.summary, WAIT_MS);
                await until(async () => {
                    const i = await streamInfo(h);
                    return i?.last != null && i.last.sent.length === i.last.agents.length;
                }, WAIT_MS);
                const info = await streamInfo(h);
                const once = await settled(h, NAMES);
                await shot(h, "9-read-again");

                const c = checks();
                c.is("pressed Review", opened, opened);
                c.eq("the row says the read failed", row?.summary, FAILED_LINE);
                c.eq("and sits on Keep", { pick: row?.pick, keep: row?.keep }, { pick: "keep", keep: "true" });
                c.eq("one stream so far", (midInfo?.streams ?? 0) - startN, 1);
                c.is("pressed Read again", again, again);
                c.eq("the mock counts two streams for the step", (info?.streams ?? 0) - startN, 2);
                c.eq("the row now reads", rowOf(ctx, ok.s, "keeper")?.summary, BY_KEY.keeper.answer.summary);
                c.eq(ONCE, once.wrong, []);
                rec(name, c, { opened, startN, midInfo, info, s: trim(once.s) });
            });

            // 10. a close that fails
            await run("10. a row that is no tab and a real tab set to Close: the tab closes, the other row keeps its error, the page stays", async (name) => {
                // wavesrv's roster gains a row that is no tab; the page adds it at Read again (D5)
                await AC.setRoster(h, roster(ctx, { without: ["rule", "haikuA", "haikuB", "working"], ghost: true }));
                const again = await click(h, `document.querySelector("[data-review-read-again]")`);
                const joined = await untilSnap(h, (s) => s.page && (s.rows ?? []).some((r) => r.id === GHOST_ID && r.summary === GHOST_ANSWER.summary), WAIT_MS);
                const ghostFlip = await click(h, switchExpr(GHOST_ID, "close"));
                const keeperFlip = await click(h, switchExpr(ID("keeper"), "close"));
                const armed = await untilSnap(h, (s) => s.footer?.close === "Close 2 agents", SHORT_MS);
                await shot(h, "10-before-close");
                await clearCalls(h);
                const clicked = await click(h, `document.querySelector("[data-review-close]")`);
                const errored = await untilSnap(h, (s) => (s.rows ?? []).some((r) => r.id === GHOST_ID && r.error), WAIT_MS);
                await polishNap(500);
                const s = await snap(h);
                const once = await settled(h, NAMES);
                let tabs = await workspaceTabs(h, ctx);
                await until(async () => {
                    tabs = await workspaceTabs(h, ctx);
                    return !tabs.includes(ID("keeper"));
                }, WAIT_MS);
                const calls = await keepCalls(h);
                await shot(h, "10-ghost-failed");
                const ghost = (s.rows ?? []).find((r) => r.id === GHOST_ID) ?? null;
                const keeper = rowOf(ctx, s, "keeper");

                const c = checks();
                c.is("pressed Read again", again, again);
                c.is("the new row joined at Read again", joined.held, joined.s.rows?.map((r) => keyById(ctx)[r.id] ?? r.id));
                c.is("flipped the new row and the keeper to Close", ghostFlip && keeperFlip, { ghostFlip, keeperFlip });
                c.eq("the footer reads Close 2 agents", armed.s.footer?.close, "Close 2 agents");
                c.is("pressed Close 2 agents", clicked, clicked);
                c.eq("one keep command went out", calls.length, 1);
                c.eq("the real tab is gone from wavesrv's workspace", tabs.includes(ID("keeper")), false);
                c.eq("the other tabs remain", ["asking", "held", "keptA", "keptB", "codex", "noTranscript"].filter((k) => !tabs.includes(ID(k))), []);
                c.is("the ghost row stays with an error line", errored.held && ghost != null && !!ghost.error, ghost);
                c.is("the real tab's row has no error", keeper == null || !keeper.error, keeper?.error ?? null);
                c.is("the page stays", s.page, s.page);
                c.eq(ONCE, once.wrong, []);
                rec(name, c, { calls, ghost, tabs, s: trim(s) });
                forget(ctx, ["keeper"]);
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
            await step("cancel the review session", () =>
                AC.agentPage(
                    h,
                    `const S = await mod("app/view/agents/reviewstore.ts");
                    if (typeof S.cancelReview === "function") S.cancelReview();
                    return true;`
                )
            );
            await step("put the project filter back", () =>
                AC.agentPage(h, `globalStore.set(agentsModel().projectFilterAtom, ${q(ctx.prevFilter ?? "all")}); return true;`)
            );
            await step("remove the RPC mock", () => removeMock(h));
            await step("restore the roster", () => AC.restoreRoster(h));
            await step("close the fixture tabs", () => closeTabs(h, ctx));
            await step("restore the keys", () =>
                h.ev(`(() => {
                    for (const [k, v] of Object.entries(${q(ctx.prev ?? {})})) {
                        if (v == null) localStorage.removeItem(k);
                        else localStorage.setItem(k, v);
                    }
                    return true;
                })()`)
            );
            await step("reload onto the live roster", () => ahReload(h));
            if (ctx.dir) await step(`remove ${ctx.dir}`, () => rmSync(ctx.dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 }));
            await step("go home", () => h.goto("cockpit"));
        },
    };

    return [scenario];
}
