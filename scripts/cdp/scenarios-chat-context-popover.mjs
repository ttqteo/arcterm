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

const nap = (ms) => new Promise((r) => setTimeout(r, ms));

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

    const roster = (ctx, { sleeping = null } = {}) => [
        {
            id: ctx.tab.tabId,
            name: "popover A",
            blockId: ctx.tab.blockId,
            project: PROJECT,
            task: "",
            agent: "claude",
            model: "opus 4.8",
            state: "idle",
            cwd: CWD,
            transcriptPath: TRANSCRIPT,
            usage: { contextpct: 20, contextmax: 1_000_000 },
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
                // that the full branch cannot sit beside the group, wide enough that the icon, the dot, the total and the group can.
                await seed(h, ctx);
                await waitFor(h, `!!${layerOf(A)}.querySelector("[data-chat-branch]")`);
                await nap(500);
                const wide = await read(h, A);
                let width = NARROW_PX;
                let pick = null;
                if (wide.left && wide.icon && wide.dot && wide.total && wide.group != null) {
                    const gaps = 3 * 6 - 1; // the grid's three column gaps, less the icon's -1px margin
                    const minLeft = wide.icon.box.width + wide.dot.box.width + wide.total.box.width + gaps;
                    const lo = minLeft + wide.group.width + UNDER_GAP_PX * 2 + UNDER_PAD_PX;
                    const hi = wide.left.box.width + wide.group.width + UNDER_GAP_PX * 2 + UNDER_PAD_PX;
                    pick = { lo: Math.round(lo), hi: Math.round(hi) };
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
                // the agent becomes its bubble and the surface opens that bubble's window.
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
                    windowed && look === "window" && got.left == null && got.account == null && got.group != null && closed,
                    { look, closed, got }
                );
                return steps;
            },
            async teardown(h, ctx) {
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
