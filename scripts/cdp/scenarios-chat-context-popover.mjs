// chat-context-popover: what Chat's footer shows beside the context ring (docs/superpowers/specs/2026-12-14-chat-context-popover-design.md,
// boards Main.dc.html and States.dc.html). This file holds the footer's left part (task 2): the git branch and the session's
// total tokens at the line's left (chatfooter.tsx, chatfootermodel.ts footerLeft), `[branch · total] … [account] [model]
// [mode] [ring]`.
//
// A real tab whose Chat is open (Chat mode), and the page's dev mock roster holding one Claude agent for it: usage.contextpct
// 20 on a 1M window, a transcriptPath and a cwd. The branch comes from the session archive entry whose transcriptpath is the
// agent's (liveBranches), the total from liveTokensAtom. The page's claudeIdentityAtom is set to a /login account plus a Work
// one, so the account word is on the line and the narrow step has something to cut. Steps: the branch and the total beside the
// right group, no folder name; no branch, only the total and no dot; a narrow Chat, where the branch truncates and the total,
// the dot and the right group stay whole on one row with the account gone; asleep, the left part gives way to the moon words
// and comes back on wake; a bubble's window (a stubbed board tied to the agent, boards-fixtures.mjs) leaves it out. Teardown
// closes the board and puts the atoms, the stubs, the roster, the tree's fold and the tab back.
//
// Steps 6-15 are the context popover the ring opens (chatcontextpopover.tsx, ctxbreakdownview.tsx; task 3). The breakdown is
// seeded through window.__arcCtxBreakdown.seed, never read: an open on an `idle` Claude folder starts a real headless claude,
// so the folder is seeded before the first open and Refresh / Try again are never clicked. The ring is a button (aria-haspopup
// dialog) whose click opens a 360px dialog above it; ready, it lists the groups in contextGroups' order with each share of
// the window and a bar filled to the context in use, a group folds open to plain rows, the cache line (agentCacheStatusAtom
// + agentCacheStatusIdAtom, seeded) and the free line sit over Compact, the read time and Refresh; Escape closes it with the
// focus back on the ring and a press outside closes it; reading with nothing read shows the skeleton, failed shows the
// error and Try again; a Claude agent with no window (the unreadable view) shows the head, a plain bar and Compact and starts
// no read; asleep dims the groups and drops Compact and the cache line; Compact closes the popover and types /compact into
// the agent's block (ControllerInputCommand, stubbed through RpcApi.setMockRpcClient: the fixture block is a real shell).

import * as AC from "./agent-page-fixtures.mjs";
import { installBoardStubs, putBoard, removeBoardStubs } from "./boards-fixtures.mjs";

const NAME = "chat-context-popover";
const PROJECT = "verify-chat-context-popover";
const BOARD = "b0c7a001";
const BOARD_NAME = "ctx-popover-board";
const CWD = `${AC.FIXTURE_DIR}\\ctx-popover-folder`;
const TRANSCRIPT = `${AC.FIXTURE_DIR}\\chat-context-popover.jsonl`;
const LOGIN = "me@verify.test";
const WORK = { id: "awork", label: "Work", email: "work@verify.test" };
const BRANCH = "feat/chat-context-popover";
const TOTAL = 1_612_408;
const TOTAL_TEXT = "1.6M tokens";
const TOTAL_TITLE = "1,612,408 tokens processed this session, cache reads included";
const NARROW_PX = 420;
// the line under the box: pl-2.5 + pr-2 around its content, and the gap between two of its items
const UNDER_PAD_PX = 18;
const UNDER_GAP_PX = 14;
const WAIT_MS = 10_000;
const WINDOW = 1_000_000;
// the folder of step 13's agent, whose store state must stay `idle`: no read starts for an unreadable view
const UNREAD_CWD = `${AC.FIXTURE_DIR}\\ctx-popover-unreadable`;
// the breakdown's read time: past two minutes, and the popover's "Read 2 min ago" holds until three
const READ_AGO_MS = 125_000;
const DIALOG = `document.querySelector('[role="dialog"][aria-label="Context"]')`;
const GROUP_ORDER = ["messages", "tools", "memory", "skills", "prompt", "agents", "mcp"];
// the least a branch part asks for before it falls off the footer's visible row (chatfooter.tsx flex-[1_1_96px])
const BRANCH_MIN_PX = 96;
const ESC = { key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 };

const nap = (ms) => new Promise((r) => setTimeout(r, ms));

// ctxRailBreakdown (scenarios.mjs) is a private function there, so this is its copy: the breakdown ctxbreakdown.test.ts lays
// out (Opus, a 1M window). The groups that load every turn add up to 37.3k, so at 200k in use Messages is 162.7k: 16% of the
// window, drawn "163k". Its memory files sit at paths that need not exist: the popover's rows never open a file.
function ctxBreakdown() {
    const home = "C:\\Users\\verify\\.claude";
    return {
        model: "claude-opus-5-5",
        windowtokens: WINDOW,
        readat: Date.now() - READ_AGO_MS,
        categories: [
            { name: "System prompt", tokens: 2500 },
            { name: "System tools", tokens: 10100 },
            { name: "MCP tools", tokens: 676 },
            { name: "MCP server instructions", tokens: 1100 },
            { name: "MCP tools (deferred)", tokens: 32700, deferred: true },
            { name: "System tools (deferred)", tokens: 17100, deferred: true },
            { name: "Custom agents", tokens: 423 },
            { name: "Memory files", tokens: 16000 },
            { name: "Skills", tokens: 6500 },
            { name: "Messages", tokens: 1600 },
            { name: "Compact buffer", tokens: 3000 },
            { name: "Free space", tokens: 958100 },
        ],
        memoryfiles: [
            { name: "CLAUDE.md", source: "User", path: `${home}\\CLAUDE.md`, tokens: 275 },
            { name: "AGENTS.md", source: "Project", path: `${CWD}\\AGENTS.md`, tokens: 14800 },
            { name: "MEMORY.md", source: "AutoMem", path: `${CWD}\\.claude-memory\\MEMORY.md`, tokens: 925 },
        ],
        skills: Array.from({ length: 9 }, (_, i) => ({ name: `s${i}`, source: "User", tokens: (i + 1) * 10 })),
        agents: [{ name: "superpowers:code-reviewer", source: "Plugin", path: `${CWD}\\.claude\\agents\\code-reviewer.md`, tokens: 350 }],
        mcpservers: [{ server: "stitch", tools: 18, tokens: 22900 }],
    };
}

export default function (kit) {
    const { makeTab, closeTabs } = AC.tabFixtures({ waveService: kit.waveService });

    async function waitFor(h, expr, ms = WAIT_MS) {
        for (let waited = 0; waited < ms; waited += 150) {
            if (await h.ev(expr).catch(() => false)) return true;
            await nap(150);
        }
        return false;
    }

    async function shot(h, name) {
        try {
            await h.shot(`cdp-shots/chat-context-popover-${name}.png`);
        } catch (e) {
            console.error(`chat-context-popover: the shot ${name} failed: ${e?.message ?? e}`);
        }
    }

    const layerOf = (id) => `document.querySelector('[data-agent-chat="${id}"]')`;

    const setIdentity = (h, identity) =>
        AC.agentPage(
            h,
            `const R = await mod("app/view/agents/ratelimitstore.ts");
            if (!("__chatCtxPopPrevIdentity" in window)) window.__chatCtxPopPrevIdentity = globalStore.get(R.claudeIdentityAtom);
            globalStore.set(R.claudeIdentityAtom, ${JSON.stringify(identity)});
            return true;`
        );

    // `cwd` and `usage` are step 13's: a folder nothing seeded, and a percent with no window
    const roster = (ctx, { sleeping = null, cwd = CWD, usage = { contextpct: 20, contextmax: WINDOW } } = {}) => [
        {
            id: ctx.tab.tabId,
            name: "popover A",
            blockId: ctx.tab.blockId,
            project: PROJECT,
            task: "",
            agent: "claude",
            model: "opus 4.8",
            state: "idle",
            cwd,
            transcriptPath: TRANSCRIPT,
            usage,
            ...(sleeping != null ? { sleeping } : {}),
        },
    ];

    // The archive entry that gives the agent its branch, and the session's total tokens. The total is set after the last
    // roster change: useLiveTokens (the tree's) reads the fixture's missing transcript on the roster's first sight of it and
    // drops an id it no longer watches, so the page is given a moment to finish that before the atom is set. `branch` ""
    // is a folder that is no git repo.
    const seed = async (h, ctx, { branch = BRANCH, total = TOTAL } = {}) => {
        await AC.agentPage(
            h,
            `const S = await mod("app/view/agents/sessionsarchivestore.ts");
            const T = await mod("app/view/agents/livetokensstore.ts");
            if (!("__chatCtxPopArchive" in window)) window.__chatCtxPopArchive = { value: globalStore.get(S.sessionsArchiveAtom) };
            if (!("__chatCtxPopTokens" in window)) window.__chatCtxPopTokens = { value: globalStore.get(T.liveTokensAtom) };
            const now = Date.now();
            globalStore.set(S.sessionsArchiveAtom, [{
                id: "ctx-popover-session", runtime: "claude", projectpath: ${JSON.stringify(CWD)}, projectname: ${JSON.stringify(PROJECT)},
                branch: ${JSON.stringify(branch)}, task: "", model: "opus 4.8", tokenstotal: 0, lastactivets: now,
                resumecommand: "claude --resume ctx-popover-session", transcriptpath: ${JSON.stringify(TRANSCRIPT)},
                status: "done", startedts: now - 60_000, durationms: 60_000, events: [],
            }]);
            const next = new Map(globalStore.get(T.liveTokensAtom));
            ${total == null ? `next.delete(${JSON.stringify(ctx.tab.tabId)});` : `next.set(${JSON.stringify(ctx.tab.tabId)}, ${total});`}
            globalStore.set(T.liveTokensAtom, next);
            return true;`
        );
    };

    // what the footer draws: the left part cell by cell, the account, the right group and the asleep words, with their boxes
    const read = (h, id) =>
        h.ev(`(() => {
            const flat = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();
            const layer = ${layerOf(id)};
            const under = layer?.querySelector("[data-chat-under]") ?? null;
            const left = layer?.querySelector("[data-chat-footer-left]") ?? null;
            const group = layer?.querySelector("[data-chat-footer-group]") ?? null;
            const account = layer?.querySelector("[data-chat-account]") ?? null;
            const branch = left?.querySelector("[data-chat-branch]") ?? null;
            const dot = left?.querySelector("[data-chat-dot]") ?? null;
            const total = left?.querySelector("[data-chat-total]") ?? null;
            const icon = left?.querySelector("svg[data-chat-branch-icon]") ?? null;
            const asleep = layer?.querySelector("[data-chat-asleep]") ?? null;
            const box = (el) => {
                if (!el) return null;
                const b = el.getBoundingClientRect();
                return { left: Math.round(b.left), right: Math.round(b.right), top: Math.round(b.top), bottom: Math.round(b.bottom), width: Math.round(b.width), height: Math.round(b.height) };
            };
            const clipped = (el) => (el ? el.scrollWidth > el.clientWidth : null);
            return {
                layer: !!layer,
                underWidth: under ? Math.round(under.clientWidth) : null,
                layerWidth: layer ? Math.round(layer.getBoundingClientRect().width) : null,
                left: left ? { text: [branch, dot, total].filter(Boolean).map(flat).join(" "), box: box(left) } : null,
                icon: icon ? { box: box(icon) } : null,
                branch: branch ? { text: flat(branch), title: branch.getAttribute("title"), clipped: clipped(branch), box: box(branch) } : null,
                dot: dot ? { text: flat(dot), box: box(dot) } : null,
                total: total ? { text: flat(total), title: total.getAttribute("title"), clipped: clipped(total), box: box(total) } : null,
                account: account ? { text: flat(account), box: box(account), slot: box(account.parentElement) } : null,
                group: box(group),
                asleep: asleep ? { text: flat(asleep), moon: !!asleep.querySelector("svg") } : null,
            };
        })()`);

    // the fixture board closed, and the saved bubbles, hidden list and open windows back as the page had them (idempotent)
    const closeFixtureBoard = (h) =>
        AC.agentPage(
            h,
            `const S = await mod("app/view/boards/boardsplitstore.ts");
            const E = await mod("app/view/boards/boardentries.ts");
            const BB = await mod("app/view/boards/boardbubblesstore.ts");
            const O = await mod("app/view/agents/chatbubblestore.ts");
            for (const b of [...globalStore.get(E.openBoardsAtom).values()]) {
                if (b.boardId === ${JSON.stringify(BOARD)}) S.closeBoard(agentsModel(), b);
            }
            const prev = window.__chatCtxPopBoard;
            if (prev) {
                globalStore.set(BB.boardBubblesAtom, prev.bubbles);
                globalStore.set(S.hiddenBoardsAtom, prev.hidden);
                globalStore.set(O.bubbleOpenAtom, prev.open);
                delete window.__chatCtxPopBoard;
            }
            return true;`
        );

    const narrowTo = (h, id, px) =>
        h.ev(`(() => { const l = ${layerOf(id)}; if (!l) return false; l.style.width = ${px == null ? '""' : JSON.stringify(px + "px")}; return true; })()`);

    // --- the popover's seams -----------------------------------------------------------------------------------------

    // the dev-only seam in ctxbreakdownstore.ts: any state for a folder, no claude spawned
    const seedCtx = (h, cwd, state) =>
        h.ev(`(() => {
            if (!window.__arcCtxBreakdown) return false;
            window.__arcCtxBreakdown.seed(${JSON.stringify(cwd)}, ${JSON.stringify(state)});
            return true;
        })()`);
    const storeState = (h, cwd) =>
        AC.agentPage(h, `const S = await mod("app/view/agents/ctxbreakdownstore.ts"); return globalStore.get(S.ctxBreakdownAtom(${JSON.stringify(cwd)})).state;`);

    // the folder the popover reads in is railCwdsAtom[id] first (the rail's key, so the two share one read)
    const seedRailCwd = (h, id, cwd) =>
        AC.agentPage(
            h,
            `const R = await mod("app/view/agents/railstore.ts");
            if (!("__chatCtxPopRailCwds" in window)) window.__chatCtxPopRailCwds = { value: globalStore.get(R.railCwdsAtom) };
            globalStore.set(R.railCwdsAtom, { ...globalStore.get(R.railCwdsAtom), [${JSON.stringify(id)}]: ${JSON.stringify(cwd)} });
            return true;`
        );

    // the cache countdown of agent `id`, two minutes into an hour-long cache ("58m left"); set again before a step that reads
    // it, since the rail's own load for the focused agent writes the same two atoms
    const seedCache = (h, id) =>
        AC.agentPage(
            h,
            `const C = await mod("app/view/agents/cachestatusstore.ts");
            if (!("__chatCtxPopCache" in window)) window.__chatCtxPopCache = { status: globalStore.get(C.agentCacheStatusAtom), id: globalStore.get(C.agentCacheStatusIdAtom) };
            globalStore.set(C.agentCacheStatusIdAtom, ${JSON.stringify(id)});
            globalStore.set(C.agentCacheStatusAtom, { lastWriteTs: Math.floor(Date.now() / 1000) - 120, oneHour: true });
            return true;`
        );

    const ringExpr = (id) => `${layerOf(id)}?.querySelector("[data-chat-context]")`;
    const clickRing = (h, id) => h.ev(`(() => { const r = ${ringExpr(id)}; if (!r) return false; r.click(); return true; })()`);
    const press = async (h, k) => {
        for (const type of ["keyDown", "keyUp"]) await h.cdp("Input.dispatchKeyEvent", { type, ...k });
    };

    // opens the popover with a click on the ring and waits for the dialog and its reveal; false when it never came
    async function openPopover(h, id) {
        if (await h.ev(`!!${DIALOG}`)) return true;
        await clickRing(h, id);
        const up = await waitFor(h, `!!${DIALOG}`, 5000);
        await nap(500);
        return up;
    }

    // closes it with Escape (the dialog holds the focus on open); a click on the ring when Escape did not take
    async function closePopover(h, id) {
        if (!(await h.ev(`!!${DIALOG}`))) return true;
        await press(h, ESC);
        if (await waitFor(h, `!${DIALOG}`, 1500)) return true;
        await clickRing(h, id);
        return waitFor(h, `!${DIALOG}`, 3000);
    }

    // what the popover and its ring draw, with the boxes the steps compare
    const readPop = (h, id) =>
        h.ev(`(() => {
            const flat = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();
            const box = (el) => {
                if (!el) return null;
                const b = el.getBoundingClientRect();
                return { left: Math.round(b.left), right: Math.round(b.right), top: Math.round(b.top), bottom: Math.round(b.bottom), width: Math.round(b.width), height: Math.round(b.height) };
            };
            const ring = ${ringExpr(id)};
            const dlg = ${DIALOG};
            const q = (sel) => dlg?.querySelector(sel) ?? null;
            const text = (sel) => (q(sel) ? flat(q(sel)) : null);
            const part = (sel) => (q(sel) ? { text: flat(q(sel)), box: box(q(sel)) } : null);
            // a bar's segments as a share of its track
            const filled = (wrap) => {
                const track = wrap?.firstElementChild ?? null;
                if (!track) return null;
                const w = track.getBoundingClientRect().width;
                return w > 0 ? [...track.children].reduce((n, s) => n + s.getBoundingClientRect().width, 0) / w : null;
            };
            const groups = [...(dlg?.querySelectorAll("[data-ctx-group]") ?? [])].map((g) => {
                const k = [...g.children];
                return {
                    id: g.getAttribute("data-ctx-group"),
                    box: box(g),
                    button: g.tagName === "BUTTON",
                    label: flat(k[1]),
                    tag: flat(k[2]),
                    tokens: flat(k[3]),
                    pct: flat(k[4]),
                    swatchOpacity: k[0] ? getComputedStyle(k[0]).opacity : null,
                    tokensOpacity: k[3] ? getComputedStyle(k[3]).opacity : null,
                };
            });
            const memBtn = q('[data-ctx-group="memory"]');
            const memRows = [...(dlg?.querySelectorAll('[data-ctx-rows="memory"] [data-ctx-row]') ?? [])];
            const chev = memBtn?.lastElementChild?.firstElementChild ?? null;
            const bar = q("[data-ctx-bar]");
            return {
                ring: ring
                    ? {
                          tag: ring.tagName,
                          type: ring.getAttribute("type"),
                          haspopup: ring.getAttribute("aria-haspopup"),
                          expanded: ring.getAttribute("aria-expanded"),
                          focused: document.activeElement === ring,
                          text: flat(ring),
                          pct: ring.getAttribute("data-chat-context"),
                          title: ring.getAttribute("title"),
                          box: box(ring),
                      }
                    : null,
                dialog: dlg
                    ? {
                          box: box(dlg),
                          role: dlg.getAttribute("role"),
                          label: dlg.getAttribute("aria-label"),
                          focusInside: dlg.contains(document.activeElement),
                          layers: [...dlg.querySelectorAll("[data-ctx-layer]")].map((l) => l.getAttribute("data-ctx-layer")),
                          region: q("[data-ctx-popover]")?.getAttribute("data-ctx-region") ?? null,
                      }
                    : null,
                head: { used: text("[data-ctx-used]"), figure: text("[data-ctx-figure]") },
                groups,
                bar: bar ? { fill: filled(bar), opacity: getComputedStyle(bar).opacity, segs: bar.firstElementChild?.children.length ?? 0 } : null,
                plain: q("[data-ctx-bar-plain]") ? { fill: filled(q("[data-ctx-bar-plain]")) } : null,
                memory: memBtn
                    ? {
                          expanded: memBtn.getAttribute("aria-expanded"),
                          rows: memRows.length,
                          rowText: memRows.map(flat),
                          bad: memRows.filter((r) => r.matches("button, a, [data-ctx-open-file]") || !!r.querySelector("button, a")).length,
                          chevronClass: chev?.getAttribute("class") ?? null,
                          rotate: chev ? getComputedStyle(chev).rotate : null,
                          transform: chev ? getComputedStyle(chev).transform : null,
                      }
                    : null,
                cache: part("[data-ctx-cache-line]"),
                free: part("[data-ctx-free]"),
                compact: part("[data-ctx-compact]"),
                readAgo: part("[data-ctx-read-ago]"),
                refresh: part("[data-ctx-refresh]"),
                retry: part("[data-ctx-retry]"),
                reading: part("[data-ctx-reading]"),
                readingNote: text("[data-ctx-reading-note]"),
                failed: text("[data-ctx-failed]"),
                skeleton: dlg ? dlg.querySelectorAll(".animate-pulse").length : 0,
            };
        })()`);

    return [
        {
            name: NAME,
            surface: "agent",
            async arrange(h) {
                const ctx = {};
                try {
                    ctx.tab = await makeTab(h, ctx, { label: "popover A" });
                    // the tree drawn open, whatever this store last left it
                    ctx.folded = await AC.agentPage(h, `const B = await mod("app/view/boards/boardsplitstore.ts"); const was = globalStore.get(B.treeFoldedAtom); globalStore.set(B.treeFoldedAtom, false); return was;`);
                    await setIdentity(h, { loginEmail: LOGIN, accounts: [{ id: WORK.id, label: WORK.label, email: WORK.email }] });
                    ctx.identity = true;
                    await AC.setRoster(h, roster(ctx));
                    ctx.roster = true;
                    await AC.agentPage(h, `const M = await mod("app/view/agents/chatmodestore.ts"); M.setChatMode(${JSON.stringify(ctx.tab.tabId)}, "chat"); return true;`);
                    await AC.focusAgent(h, ctx.tab.tabId);
                    // let the tree's read of the fixture's missing transcript land before the total is set
                    await nap(1500);
                    ctx.seeded = true;
                    await seed(h, ctx);
                } catch (e) {
                    ctx.arrangeError = String(e?.message ?? e);
                }
                return ctx;
            },
            async assert(h, ctx) {
                const steps = [];
                const rec = (step, ok, detail) => steps.push({ step, ok: ok === true, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
                if (ctx.arrangeError != null) {
                    rec("0. the fixture tab, the identity, the roster and the seeded branch and total", false, ctx.arrangeError);
                    return steps;
                }
                const A = ctx.tab.tabId;
                const leftSel = `${layerOf(A)}?.querySelector("[data-chat-footer-left]")`;
                const groupSel = `${layerOf(A)}?.querySelector("[data-chat-footer-group]")`;

                // 1. the branch and the total at the line's left, on the group's line and left of it. The page's own read of the
                // session archive may land after arrange seeded it and replace the entry, so the seed is made again until the
                // branch shows (a few tries): that read is the page's, the step is about what the footer draws
                let up = false;
                let got = null;
                for (let attempt = 0; attempt < 3 && !up; attempt++) {
                    await seed(h, ctx);
                    up = await waitFor(h, `!!${layerOf(A)}.querySelector("[data-chat-branch]") && !!${layerOf(A)}.querySelector("[data-chat-total]")`, 5000);
                    await nap(600);
                    got = await read(h, A);
                    up = up && got.branch != null;
                }
                await shot(h, "1-branch-total");
                const sameLine = (g) => g.left != null && g.group != null && g.left.box.top < g.group.bottom && g.group.top < g.left.box.bottom;
                rec(
                    `1. the footer's left reads "${BRANCH} · ${TOTAL_TEXT}" with the branch icon and the exact-count title, on the right group's line and left of it, no folder name${got.account != null ? ", and the account between them" : ""}`,
                    up &&
                        got.left?.text === `${BRANCH} · ${TOTAL_TEXT}` &&
                        !got.left.text.includes(PROJECT) &&
                        got.icon != null &&
                        got.icon.box.width > 0 &&
                        got.dot?.text === "·" &&
                        got.total?.title === TOTAL_TITLE &&
                        got.branch?.clipped === false &&
                        sameLine(got) &&
                        got.left.box.right <= got.group.left &&
                        got.account != null &&
                        got.account.box.left >= got.left.box.right &&
                        got.account.box.right <= got.group.left,
                    got
                );

                // 2. the folder is no git repo: only the total, with no dot
                await seed(h, ctx, { branch: "" });
                const bare = await waitFor(h, `!${layerOf(A)}.querySelector("[data-chat-branch]") && !!${layerOf(A)}.querySelector("[data-chat-total]")`);
                await nap(400);
                got = await read(h, A);
                await shot(h, "2-no-branch");
                rec(
                    `2. no branch known: the left reads "${TOTAL_TEXT}" alone, with no branch, icon or dot, and its exact-count title`,
                    bare &&
                        got.left?.text === TOTAL_TEXT &&
                        got.branch == null &&
                        got.icon == null &&
                        got.dot == null &&
                        got.total?.title === TOTAL_TITLE &&
                        sameLine(got),
                    got
                );

                // 3. a narrow Chat: the branch truncates, the total and the dot stay whole, the account is cut to nothing and the
                // right group stays on the line's first row. The width is picked from what the line measures: narrow enough
                // that the full branch cannot sit beside the group, wide enough that the total, the branch's 96px and the group
                // can. Below that the branch falls whole to the row nobody sees (chatfooter.tsx, since 49d5a77c4), so it is read
                // on the first row too.
                await seed(h, ctx);
                await waitFor(h, `!!${layerOf(A)}.querySelector("[data-chat-branch]")`);
                await nap(500);
                const wide = await read(h, A);
                let width = NARROW_PX;
                let pick = null;
                if (wide.left && wide.icon && wide.dot && wide.total && wide.group != null) {
                    // the branch's part asks for 96px (flex-basis) beside the total, or wraps off the visible row
                    const minLeft = BRANCH_MIN_PX + wide.total.box.width;
                    // narrowTo sets the layer's width; the line under the box is that less Chat's own padding
                    const inset = wide.layerWidth != null && wide.underWidth != null ? wide.layerWidth - wide.underWidth : 0;
                    const lo = minLeft + wide.group.width + UNDER_GAP_PX * 2 + UNDER_PAD_PX + inset;
                    const hi = wide.left.box.width + wide.group.width + UNDER_GAP_PX * 2 + UNDER_PAD_PX + inset;
                    pick = { lo: Math.round(lo), hi: Math.round(hi), inset };
                    if (!(width >= lo + 2 && width <= hi - 12)) width = Math.round((lo + hi) / 2);
                }
                await narrowTo(h, A, width);
                const squeezed = await waitFor(h, `(() => { const b = ${layerOf(A)}?.querySelector("[data-chat-branch]"); return !!b && b.scrollWidth > b.clientWidth; })()`, 5000);
                await nap(500);
                got = await read(h, A);
                await shot(h, "3-narrow");
                const accountGone = got.account == null || got.account.slot == null || got.account.slot.width < 2;
                rec(
                    `3. narrow Chat (${width}px): the branch name is truncated, the total reads "${TOTAL_TEXT}" whole after the dot, the account is gone, and the right group is on the line's first row, level with the left part`,
                    squeezed &&
                        pick != null &&
                        got.branch?.clipped === true &&
                        Math.abs(got.branch.box.top - got.left.box.top) <= 4 &&
                        got.total?.text === TOTAL_TEXT &&
                        got.total.clipped === false &&
                        got.dot?.text === "·" &&
                        got.icon != null &&
                        got.dot.box.left >= got.branch.box.right - 1 &&
                        got.total.box.left >= got.dot.box.right - 1 &&
                        got.total.box.right <= got.left.box.right + 1 &&
                        accountGone &&
                        got.group != null &&
                        Math.abs(got.group.top - got.left.box.top) <= 4 &&
                        got.group.left >= got.left.box.right &&
                        (got.underWidth ?? 0) <= width,
                    { width, pick, wide: { left: wide.left?.box, group: wide.group }, got }
                );
                await narrowTo(h, A, null);

                // 4. asleep: the left part gives way to the moon and its words, and is back on wake
                await AC.setRoster(h, roster(ctx, { sleeping: { since: Date.now() - 60_000, freedBytes: 0 } }));
                const slept = await waitFor(h, `!${leftSel} && !!${layerOf(A)}.querySelector("[data-chat-asleep]")`);
                await nap(400);
                got = await read(h, A);
                await shot(h, "4-asleep");
                const asleepOk = slept && got.left == null && got.asleep != null && got.asleep.moon && got.asleep.text !== "";
                await AC.setRoster(h, roster(ctx));
                await seed(h, ctx);
                const woke = await waitFor(h, `!!${leftSel} && !${layerOf(A)}.querySelector("[data-chat-asleep]")`);
                await nap(400);
                const back = await read(h, A);
                await shot(h, "4b-awake");
                rec(
                    `4. asleep, the left part is gone and the moon words show; awake again it reads "${BRANCH} · ${TOTAL_TEXT}" once more`,
                    asleepOk && woke && back.left?.text === `${BRANCH} · ${TOTAL_TEXT}` && back.asleep == null,
                    { asleep: got, awake: back }
                );

                // 5. the agent's bubble window is open: the footer keeps to the model, the mode and the context. A window stays
                // open only while its agent is a bubble of the board in front (agentsurface.tsx folds any other), so a board
                // (the page's board commands stubbed, boards-fixtures.mjs) is tied to the agent and opened as the app opens one:
                // the agent becomes its bubble, folded, and a click on it opens its window.
                await installBoardStubs(h);
                ctx.stubs = true;
                await putBoard(h, { id: BOARD, name: BOARD_NAME, project: PROJECT, agent: { tabid: A, title: "popover A" }, turns: [], elements: [] });
                await AC.agentPage(
                    h,
                    `const S = await mod("app/view/boards/boardsplitstore.ts");
                    const BB = await mod("app/view/boards/boardbubblesstore.ts");
                    const O = await mod("app/view/agents/chatbubblestore.ts");
                    window.__chatCtxPopBoard = { bubbles: globalStore.get(BB.boardBubblesAtom), hidden: globalStore.get(S.hiddenBoardsAtom), open: globalStore.get(O.bubbleOpenAtom) };
                    S.openBoard(agentsModel(), ${JSON.stringify(A)}, ${JSON.stringify(PROJECT)}, ${JSON.stringify(BOARD)});
                    return true;`
                );
                ctx.board = true;
                // a board comes on the stage with its chats folded (79dc561aa): wait for the bubble, then click it open, as
                // boards-split 1b does
                const bubbleSel = `[data-chat-bubbles] [data-chat-bubble="${A}"]`;
                const folded = await waitFor(
                    h,
                    `document.querySelector('[data-agent-terminal="${A}"]')?.getAttribute("data-cell-look") === "bubble" && !!document.querySelector(${JSON.stringify(bubbleSel)})`,
                    15_000
                );
                await h.ev(`document.querySelector(${JSON.stringify(bubbleSel)})?.click()`);
                const windowed = await waitFor(
                    h,
                    `document.querySelector('[data-agent-terminal="${A}"]')?.getAttribute("data-cell-look") === "window" && !${leftSel} && !!${groupSel}`,
                    15_000
                );
                await nap(600);
                got = await read(h, A);
                const look = await h.ev(`document.querySelector('[data-agent-terminal="${A}"]')?.getAttribute("data-cell-look") ?? null`);
                await shot(h, "5-bubble");
                // the board closed again, so the steps after this one start from the plain Chat
                await closeFixtureBoard(h);
                const closed = await waitFor(
                    h,
                    `document.querySelector('[data-agent-terminal="${A}"]')?.getAttribute("data-cell-look") !== "window" && !!${leftSel}`,
                    10_000
                );
                rec(
                    `5. with the agent's bubble window open (the agent a bubble of the board in front) the footer has no left part and no account, and keeps the right group; with the board closed the plain Chat and its left part are back`,
                    folded && windowed && look === "window" && got.left == null && got.account == null && got.group != null && closed,
                    { folded, look, closed, got }
                );

                // --- the popover (steps 6-15) ---------------------------------------------------------------------------
                // Everything it reads is seeded before the first open: the breakdown ready (an open on an `idle` Claude folder
                // would start a real headless claude), the folder under the rail's key, and the agent's cache countdown. Refresh
                // and Try again are never clicked.
                const ringUp = await waitFor(h, `${ringExpr(A)}?.getAttribute("data-chat-context") === "20"`);
                await seedRailCwd(h, A, CWD);
                ctx.popSeeded = true;
                await seedCtx(h, CWD, { state: "ready", data: ctxBreakdown() });
                await seedCache(h, A);

                // 6. the ring is a button; a click opens the Context dialog above it, right-aligned to it, about 360px wide
                const up6 = await openPopover(h, A);
                let pop = await readPop(h, A);
                await shot(h, "6-open");
                const picture = await h
                    .whatsnewShot("chat-context-popover", { selector: '[role="dialog"][aria-label="Context"]' })
                    .catch((e) => ({ error: String(e?.message ?? e) }));
                rec(
                    `6. the ring is a button with aria-haspopup=dialog; a click opens [role=dialog][aria-label=Context] above it, right edges within 8px, about 360px wide; the ring reads aria-expanded=true; the head reads "20% used" and "200k of 1M"`,
                    ringUp &&
                        up6 &&
                        pop.ring?.tag === "BUTTON" &&
                        pop.ring.type === "button" &&
                        pop.ring.haspopup === "dialog" &&
                        pop.ring.expanded === "true" &&
                        // at 200k tokens the ring is past the warn line: it names them beside the percent ("20% · 200k")
                        /^20%/.test(pop.ring.text) &&
                        pop.ring.pct === "20" &&
                        pop.dialog?.role === "dialog" &&
                        pop.dialog.label === "Context" &&
                        pop.dialog.box.bottom <= pop.ring.box.top &&
                        Math.abs(pop.dialog.box.right - pop.ring.box.right) <= 8 &&
                        pop.dialog.box.width >= 340 &&
                        pop.dialog.box.width <= 380 &&
                        pop.dialog.focusInside === true &&
                        pop.head.used === "20% used" &&
                        pop.head.figure === "200k of 1M",
                    { pop, picture }
                );

                // 7. the ready breakdown: the groups in contextGroups' order, Messages first with "≈", each share of the window
                // (Messages 16%), and the bar's segments filling about a fifth of its track
                const settled7 = await waitFor(h, `${DIALOG}?.querySelectorAll("[data-ctx-layer]").length === 1 && !!${DIALOG}?.querySelector("[data-ctx-bar]")`, 5000);
                pop = await readPop(h, A);
                await shot(h, "7-groups");
                const messages = pop.groups.find((g) => g.id === "messages");
                rec(
                    `7. ready: the groups run ${GROUP_ORDER.join(", ")}; Messages has "≈", reads 163k and "16%" (of the 1M window) and no other group has "≈"; the bar's segments fill 0.17 to 0.23 of its track`,
                    settled7 &&
                        JSON.stringify(pop.groups.map((g) => g.id)) === JSON.stringify(GROUP_ORDER) &&
                        messages?.label.includes("≈") === true &&
                        messages.tag === "Compact shrinks" &&
                        messages.tokens === "163k" &&
                        messages.pct === "16%" &&
                        pop.groups.filter((g) => g.id !== "messages").every((g) => !g.label.includes("≈") && g.tag === "every turn") &&
                        pop.bar != null &&
                        pop.bar.segs === GROUP_ORDER.length &&
                        pop.bar.fill >= 0.17 &&
                        pop.bar.fill <= 0.23 &&
                        pop.dialog.region === "data",
                    { groups: pop.groups, bar: pop.bar, region: pop.dialog?.region }
                );

                // 8. Memory files folds open: three rows, none a button or a link, and its chevron turned
                await h.ev(`${DIALOG}?.querySelector('[data-ctx-group="memory"]')?.click()`);
                await waitFor(h, `getComputedStyle(${DIALOG}?.querySelector('[data-ctx-group="memory"]')?.lastElementChild?.firstElementChild ?? document.body).rotate === "90deg"`, 3000);
                await nap(500);
                pop = await readPop(h, A);
                await shot(h, "8-memory-open");
                rec(
                    `8. Memory files folds open: three rows, none a button, link or open-file control, and the chevron turned 90°`,
                    pop.memory?.expanded === "true" &&
                        pop.memory.rows === 3 &&
                        pop.memory.bad === 0 &&
                        pop.memory.chevronClass?.includes("rotate-90") === true &&
                        (pop.memory.rotate === "90deg" || (pop.memory.transform != null && pop.memory.transform !== "none")),
                    { memory: pop.memory }
                );

                // 9. under the groups: the cache line, the free line, then Compact, the read time and Refresh on one row
                await seedCache(h, A);
                await waitFor(h, `!!${DIALOG}?.querySelector("[data-ctx-cache-line]")`, 3000);
                await nap(300);
                pop = await readPop(h, A);
                await shot(h, "9-footer");
                const lastGroup = pop.groups.at(-1) ?? { box: { bottom: Infinity } };
                rec(
                    `9. the cache line reads "Cache warm …m · after that the next turn rewrites these 200k", then "Free 800k · autocompact keeps 3k", then Compact, "Read 2 min ago" and Refresh on one row`,
                    /^Cache warm \d+m · after that the next turn rewrites these 200k$/.test(pop.cache?.text ?? "") &&
                        pop.free?.text === "Free 800k · autocompact keeps 3k" &&
                        pop.compact?.text === "Compact" &&
                        pop.readAgo?.text === "Read 2 min ago" &&
                        pop.refresh?.text === "Refresh" &&
                        pop.cache.box.top >= lastGroup.box.bottom - 1 &&
                        pop.free.box.top >= pop.cache.box.bottom - 1 &&
                        pop.compact.box.top >= pop.free.box.bottom - 1 &&
                        Math.abs(pop.compact.box.top - pop.refresh.box.top) <= 6 &&
                        pop.compact.box.right <= pop.readAgo.box.left &&
                        pop.readAgo.box.right <= pop.refresh.box.left,
                    { cache: pop.cache, free: pop.free, compact: pop.compact, readAgo: pop.readAgo, refresh: pop.refresh }
                );

                // 10. Escape closes it and puts the focus on the ring; reopened, a real press outside closes it
                const focusBefore = pop.dialog.focusInside;
                await press(h, ESC);
                const closed10 = await waitFor(h, `!${DIALOG}`, 5000);
                await nap(300);
                const afterEsc = await readPop(h, A);
                await shot(h, "10-escaped");
                await clickRing(h, A);
                const reopened = await waitFor(h, `!!${DIALOG}`, 5000);
                await nap(500);
                const spot = await h.ev(`(() => {
                    const l = ${layerOf(A)}?.getBoundingClientRect();
                    if (!l) return null;
                    const x = Math.round(l.left + 24);
                    const y = Math.round(l.top + 24);
                    const hit = document.elementFromPoint(x, y);
                    return { x, y, outside: !!hit && !${DIALOG}?.contains(hit) && !hit.closest("[data-chat-footer-group]") };
                })()`);
                if (spot?.outside) {
                    for (const type of ["mousePressed", "mouseReleased"]) {
                        await h.cdp("Input.dispatchMouseEvent", { type, x: spot.x, y: spot.y, button: "left", clickCount: 1 });
                    }
                }
                const closed10b = await waitFor(h, `!${DIALOG}`, 5000);
                await nap(300);
                const afterPress = await readPop(h, A);
                rec(
                    `10. Escape closes the popover and the focus is on the ring (aria-expanded=false); reopened, a press outside closes it`,
                    focusBefore === true &&
                        closed10 &&
                        afterEsc.dialog == null &&
                        afterEsc.ring?.expanded === "false" &&
                        afterEsc.ring.focused === true &&
                        reopened &&
                        spot?.outside === true &&
                        closed10b &&
                        afterPress.ring?.expanded === "false",
                    { focusBefore, closed10, afterEsc: afterEsc.ring, reopened, spot, closed10b, afterPress: afterPress.ring }
                );

                // 11. a first open with the read running (nothing read before): a skeleton bar and rows, what it is reading and
                // that it takes about 30 s, "Reading…" at the bottom right, Compact still there
                await seedCtx(h, CWD, { state: "reading" });
                await seedCache(h, A);
                const up11 = await openPopover(h, A);
                await waitFor(h, `${DIALOG}?.querySelectorAll("[data-ctx-layer]").length === 1`, 5000);
                pop = await readPop(h, A);
                await shot(h, "11-reading");
                rec(
                    `11. reading with nothing read before: a skeleton bar and three skeleton rows, "Reading what fills the 200k from Claude Code's /context… about 30 s. It runs beside the agent and adds nothing to the conversation.", "Reading…" at the bottom right, Compact shown, no groups`,
                    up11 &&
                        pop.dialog?.region === "skeleton" &&
                        pop.skeleton >= 4 &&
                        pop.groups.length === 0 &&
                        pop.readingNote === "Reading what fills the 200k from Claude Code's /context… about 30 s. It runs beside the agent and adds nothing to the conversation." &&
                        pop.reading?.text === "Reading…" &&
                        pop.dialog.box.right - pop.reading.box.right <= 24 &&
                        pop.dialog.box.bottom - pop.reading.box.bottom <= 24 &&
                        pop.compact?.text === "Compact" &&
                        pop.compact.box.left < pop.reading.box.left &&
                        /^Cache warm/.test(pop.cache?.text ?? "") &&
                        pop.refresh == null &&
                        pop.retry == null,
                    { region: pop.dialog?.region, skeleton: pop.skeleton, reading: pop.reading, readingNote: pop.readingNote, compact: pop.compact }
                );

                // 12. the read failed: the error in a sentence, Try again, no groups
                await closePopover(h, A);
                await seedCtx(h, CWD, { state: "failed", error: "it took longer than 90 s. Try again between turns." });
                const up12 = await openPopover(h, A);
                await waitFor(h, `${DIALOG}?.querySelectorAll("[data-ctx-layer]").length === 1`, 5000);
                pop = await readPop(h, A);
                await shot(h, "12-failed");
                rec(
                    `12. failed: "Couldn't read /context: it took longer than 90 s. Try again between turns." with Try again at the bottom right, a plain bar, and no groups`,
                    up12 &&
                        pop.dialog?.region === "failed" &&
                        pop.failed === "Couldn't read /context: it took longer than 90 s. Try again between turns." &&
                        pop.retry?.text === "Try again" &&
                        pop.dialog.box.right - pop.retry.box.right <= 24 &&
                        pop.groups.length === 0 &&
                        pop.plain != null &&
                        pop.skeleton === 0 &&
                        pop.compact?.text === "Compact",
                    { region: pop.dialog?.region, failed: pop.failed, retry: pop.retry, plain: pop.plain }
                );

                // 13. the unreadable view: a Claude agent that reports a percent and no window (Chat is Claude-only, so this is the
                // view a Claude agent can reach): the head with no figure, a plain bar filled to the percent, Compact, and no
                // read started for its folder, which stays `idle`
                await closePopover(h, A);
                await AC.setRoster(h, roster(ctx, { cwd: UNREAD_CWD, usage: { contextpct: 34 } }));
                await seedRailCwd(h, A, UNREAD_CWD);
                const ring13 = await waitFor(h, `${ringExpr(A)}?.getAttribute("data-chat-context") === "34"`);
                const up13 = await openPopover(h, A);
                await waitFor(h, `${DIALOG}?.querySelectorAll("[data-ctx-layer]").length === 1`, 5000);
                pop = await readPop(h, A);
                const folder13 = await storeState(h, UNREAD_CWD);
                await shot(h, "13-unreadable");
                rec(
                    `13. no window to size it against: the head reads "34% used" with no figure, a plain bar filled to about 34%, Compact, no groups, no skeleton and no Refresh, and the folder's store state stays idle`,
                    ring13 &&
                        up13 &&
                        pop.dialog?.region === "plain" &&
                        pop.head.used === "34% used" &&
                        pop.head.figure == null &&
                        pop.plain != null &&
                        pop.plain.fill >= 0.3 &&
                        pop.plain.fill <= 0.38 &&
                        pop.compact?.text === "Compact" &&
                        pop.groups.length === 0 &&
                        pop.skeleton === 0 &&
                        pop.refresh == null &&
                        pop.retry == null &&
                        pop.cache == null &&
                        folder13 === "idle",
                    { region: pop.dialog?.region, head: pop.head, plain: pop.plain, compact: pop.compact, folder13 }
                );

                // 14. asleep: "20% at last turn" with no figure, every group listed and dimmed, no Compact and no cache line (the
                // countdown is seeded, so its absence is the popover's)
                await closePopover(h, A);
                await AC.setRoster(h, roster(ctx, { sleeping: { since: Date.now() - 60_000, freedBytes: 0 } }));
                await seedRailCwd(h, A, CWD);
                await seedCtx(h, CWD, { state: "ready", data: ctxBreakdown() });
                await seedCache(h, A);
                const slept14 = await waitFor(h, `!!${layerOf(A)}.querySelector("[data-chat-asleep]") && ${ringExpr(A)}?.getAttribute("data-chat-context") === "20"`);
                const up14 = await openPopover(h, A);
                await waitFor(h, `${DIALOG}?.querySelectorAll("[data-ctx-layer]").length === 1 && !!${DIALOG}?.querySelector("[data-ctx-bar]")`, 5000);
                await nap(300);
                pop = await readPop(h, A);
                await shot(h, "14-asleep");
                rec(
                    `14. asleep: the head reads "20% at last turn" with no figure, all seven groups are listed and dimmed (the bar, swatches and figures at 0.6), and there is no Compact and no cache line`,
                    slept14 &&
                        up14 &&
                        pop.head.used === "20% at last turn" &&
                        pop.head.figure == null &&
                        pop.groups.length === GROUP_ORDER.length &&
                        pop.bar?.opacity === "0.6" &&
                        pop.groups.every((g) => g.swatchOpacity === "0.6" && g.tokensOpacity === "0.6") &&
                        pop.compact == null &&
                        pop.cache == null &&
                        pop.free != null,
                    { slept14, head: pop.head, bar: pop.bar, groups: pop.groups.map((g) => [g.id, g.swatchOpacity, g.tokensOpacity]), compact: pop.compact, cache: pop.cache }
                );

                // 15. Compact: a click closes the popover and types /compact into the agent's block. The fixture block is a real
                // shell, so ControllerInputCommand is stubbed (RpcApi.setMockRpcClient, as scenarios-study-toggle.mjs does), the
                // client before it kept for teardown, and the calls it caught for the block read back, decoded and joined.
                await closePopover(h, A);
                await AC.setRoster(h, roster(ctx));
                await waitFor(h, `!${layerOf(A)}.querySelector("[data-chat-asleep]") && ${ringExpr(A)}?.getAttribute("data-chat-context") === "20"`);
                await seedCache(h, A);
                const stub = await AC.agentPage(
                    h,
                    `const api = (await mod("app/store/wshclientapi.ts")).RpcApi;
                    if (!api || typeof api.setMockRpcClient !== "function") return "no-api";
                    if (window.__chatCtxPopRpc) return "already-installed";
                    const prev = api.mockClient ?? null;
                    const m = { api, prev, inputs: [] };
                    api.setMockRpcClient({
                        mockWshRpcCall(client, command, data, opts) {
                            if (command === "controllerinput") {
                                m.inputs.push({ blockid: data?.blockid ?? null, data64: data?.inputdata64 ?? "" });
                                return Promise.resolve(null);
                            }
                            return prev ? prev.mockWshRpcCall(client, command, data, opts) : client.wshRpcCall(command, data, opts);
                        },
                        mockWshRpcStream(client, command, data, opts) {
                            return prev ? prev.mockWshRpcStream(client, command, data, opts) : client.wshRpcStream(command, data, opts);
                        },
                    });
                    window.__chatCtxPopRpc = m;
                    return "installed";`
                );
                ctx.rpc = stub === "installed";
                const up15 = await openPopover(h, A);
                const compactUp = await waitFor(h, `!!${DIALOG}?.querySelector("[data-ctx-compact]")`, 3000);
                await shot(h, "15-before-compact");
                await h.ev(`${DIALOG}?.querySelector("[data-ctx-compact]")?.click()`);
                const closed15 = await waitFor(h, `!${DIALOG}`, 5000);
                const sent = await waitFor(h, `(window.__chatCtxPopRpc?.inputs ?? []).some((c) => c.blockid === ${JSON.stringify(ctx.tab.blockId)})`, 5000);
                await nap(800);
                const calls = await h.ev(`window.__chatCtxPopRpc?.inputs ?? []`);
                const typed = calls
                    .filter((c) => c.blockid === ctx.tab.blockId)
                    .map((c) => Buffer.from(c.data64, "base64").toString("latin1"))
                    .join("");
                await shot(h, "15-compacted");
                const after15 = await readPop(h, A);
                rec(
                    `15. a click on Compact closes the popover and the ControllerInputCommand calls caught for the agent's block, joined, start with /compact`,
                    stub === "installed" &&
                        up15 &&
                        compactUp &&
                        closed15 &&
                        after15.ring?.expanded === "false" &&
                        sent &&
                        typed.startsWith("/compact"),
                    { stub, closed15, sent, typed, calls: calls.length, ring: after15.ring }
                );
                return steps;
            },
            async teardown(h, ctx) {
                // the popover closed first, and the RPC stub out before the board stubs and the tab it was installed over
                if (ctx.tab != null) await closePopover(h, ctx.tab.tabId).catch(() => {});
                if (ctx.rpc) {
                    await AC.agentPage(
                        h,
                        `const m = window.__chatCtxPopRpc;
                        if (m) { m.api.setMockRpcClient(m.prev); delete window.__chatCtxPopRpc; }
                        return true;`
                    ).catch(() => {});
                }
                if (ctx.popSeeded) {
                    await seedCtx(h, CWD, { state: "idle" }).catch(() => {});
                    await seedCtx(h, UNREAD_CWD, { state: "idle" }).catch(() => {});
                    await AC.agentPage(
                        h,
                        `const C = await mod("app/view/agents/cachestatusstore.ts");
                        const R = await mod("app/view/agents/railstore.ts");
                        if ("__chatCtxPopCache" in window) {
                            globalStore.set(C.agentCacheStatusAtom, window.__chatCtxPopCache.status);
                            globalStore.set(C.agentCacheStatusIdAtom, window.__chatCtxPopCache.id);
                            delete window.__chatCtxPopCache;
                        }
                        if ("__chatCtxPopRailCwds" in window) { globalStore.set(R.railCwdsAtom, window.__chatCtxPopRailCwds.value); delete window.__chatCtxPopRailCwds; }
                        return true;`
                    ).catch(() => {});
                }
                if (ctx.tab != null) await narrowTo(h, ctx.tab.tabId, null).catch(() => {});
                if (ctx.board) await closeFixtureBoard(h).catch(() => {});
                if (ctx.stubs) await removeBoardStubs(h).catch(() => {});
                if (ctx.roster) await AC.restoreRoster(h).catch(() => {});
                if (ctx.seeded) {
                    await AC.agentPage(
                        h,
                        `const S = await mod("app/view/agents/sessionsarchivestore.ts");
                        const T = await mod("app/view/agents/livetokensstore.ts");
                        if ("__chatCtxPopArchive" in window) { globalStore.set(S.sessionsArchiveAtom, window.__chatCtxPopArchive.value); delete window.__chatCtxPopArchive; }
                        if ("__chatCtxPopTokens" in window) { globalStore.set(T.liveTokensAtom, window.__chatCtxPopTokens.value); delete window.__chatCtxPopTokens; }
                        return true;`
                    ).catch(() => {});
                }
                if (ctx.identity) {
                    await AC.agentPage(
                        h,
                        `const R = await mod("app/view/agents/ratelimitstore.ts");
                        if ("__chatCtxPopPrevIdentity" in window) { globalStore.set(R.claudeIdentityAtom, window.__chatCtxPopPrevIdentity); delete window.__chatCtxPopPrevIdentity; }
                        return true;`
                    ).catch(() => {});
                }
                if (ctx.folded === true) {
                    await AC.agentPage(h, `const B = await mod("app/view/boards/boardsplitstore.ts"); globalStore.set(B.treeFoldedAtom, true); return true;`).catch(() => {});
                }
                await closeTabs(h, ctx).catch(() => {});
            },
        },
    ];
}
