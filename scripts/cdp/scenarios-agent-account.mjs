// agent-account: the Claude account word every claude agent shows, on one account or more
// (agentaccountbadge.ts, agentaccountstore.ts): [data-chat-account] left of the model under the chat box (chatfooter.tsx).
// The sidebar rows never name the account ([data-row-account] stays absent).
// The page's claudeIdentityAtom is set to the /login account plus a Work token account (a dev store holds no second
// account), and a mock roster holds two claude agents: A, a real tab whose chat is open, on the /login account (its usage
// names none), and B on Work. Steps: two accounts, A's footer names its account left of the model chip and no row names
// one; B moved to /login, A's word stays; B back on Work, it stays and still no row names one; A with no usage yet, in a
// project tied to Work (projects.json claudeaccount, set in the page's config only), names Work and not the active
// /login. The tree is opened for the run. Teardown puts the identity, the roster, the config, the tree's fold and the tab
// back.

import * as AC from "./agent-page-fixtures.mjs";

const NAME = "agent-account";
const PROJECT = "verify-agent-account";
const LOGIN = "me@verify.test";
const WORK = { id: "awork", label: "Work", email: "work@verify.test" };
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

    const setIdentity = (h, identity) =>
        AC.agentPage(
            h,
            `const R = await mod("app/view/agents/ratelimitstore.ts");
            if (!("__agentAccountPrevIdentity" in window)) window.__agentAccountPrevIdentity = globalStore.get(R.claudeIdentityAtom);
            globalStore.set(R.claudeIdentityAtom, ${JSON.stringify(identity)});
            return true;`
        );

    // the page's copy of the config with PROJECT tied to an account; the store's own projects.json is not touched
    const tieProject = (h, accountId) =>
        AC.agentPage(
            h,
            `const G = await mod("app/store/global.ts");
            const cfg = globalStore.get(G.atoms.fullConfigAtom);
            if (!("__agentAccountPrevConfig" in window)) window.__agentAccountPrevConfig = cfg;
            globalStore.set(G.atoms.fullConfigAtom, { ...cfg, projects: { ...cfg?.projects, ${JSON.stringify(PROJECT)}: { path: "", claudeaccount: ${JSON.stringify(accountId)} } } });
            return true;`
        );

    const roster = (ctx, bAccount, aUsage = { contextpct: 20 }) => [
        {
            id: ctx.tab.tabId,
            name: "account A",
            blockId: ctx.tab.blockId,
            project: PROJECT,
            task: "",
            agent: "claude",
            model: "opus 4.8",
            state: "idle",
            ...(aUsage ? { usage: aUsage } : {}),
        },
        {
            id: "fx-account-b",
            name: "account B",
            project: PROJECT,
            task: "",
            agent: "claude",
            model: "sonnet 4.8",
            state: "idle",
            usage: bAccount ? { contextpct: 10, account: bAccount } : { contextpct: 10 },
        },
    ];

    // what the two rows (nothing) and A's footer draw of the account, with where A's word and model chip sit
    const read = (h, a) =>
        h.ev(`(() => {
            const flat = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();
            const row = (id) => document.querySelector('[data-agent-row="' + id + '"] [data-row-account]');
            const footer = document.querySelector('[data-agent-chat="${a}"] [data-chat-footer]');
            const word = footer?.querySelector("[data-chat-account]");
            // the right group (study toggle, model, mode, ring), found by its mark: the footer's first child is the branch
            // and total at the left when there are any, so the account no longer sits first or the group second
            const chip = footer?.querySelector("[data-chat-footer-group]") ?? null;
            const box = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { left: Math.round(b.left), right: Math.round(b.right), width: Math.round(b.width) }; };
            const inner = word?.querySelector(".truncate");
            return {
                rowA: row("${a}") ? { text: flat(row("${a}")), title: row("${a}").getAttribute("title") } : null,
                rowB: row("fx-account-b") ? { text: flat(row("fx-account-b")), title: row("fx-account-b").getAttribute("title") } : null,
                footer: !!footer,
                word: word ? { text: flat(word), title: word.getAttribute("title"), box: box(word), clipped: inner ? inner.scrollWidth > inner.clientWidth : false } : null,
                chip: box(chip),
                footerBox: box(footer),
            };
        })()`);

    return [
        {
            name: NAME,
            surface: "agent",
            async arrange(h) {
                const ctx = {};
                try {
                    ctx.tab = await makeTab(h, ctx, { label: "account A" });
                    // the tree drawn open, whatever this store last left it
                    ctx.folded = await AC.agentPage(h, `const B = await mod("app/view/boards/boardsplitstore.ts"); const was = globalStore.get(B.treeFoldedAtom); globalStore.set(B.treeFoldedAtom, false); return was;`);
                    await setIdentity(h, { loginEmail: LOGIN, accounts: [{ id: WORK.id, label: WORK.label, email: WORK.email }] });
                    ctx.identity = true;
                    await AC.setRoster(h, roster(ctx, WORK.id));
                    ctx.roster = true;
                    await AC.agentPage(h, `const M = await mod("app/view/agents/chatmodestore.ts"); M.setChatMode(${JSON.stringify(ctx.tab.tabId)}, "chat"); return true;`);
                    await AC.focusAgent(h, ctx.tab.tabId);
                } catch (e) {
                    ctx.arrangeError = String(e?.message ?? e);
                }
                return ctx;
            },
            async assert(h, ctx) {
                const steps = [];
                const rec = (step, ok, detail) => steps.push({ step, ok: ok === true, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
                if (ctx.arrangeError != null) {
                    rec("0. the fixture tab, the identity and the roster", false, ctx.arrangeError);
                    return steps;
                }
                const A = ctx.tab.tabId;
                const sel = `document.querySelector('[data-agent-chat="${A}"] [data-chat-account]')`;

                // 1. two accounts in play
                const up = await waitFor(h, `!!${sel}`);
                await nap(500);
                let got = await read(h, A);
                await h.shot("cdp-shots/agent-account-1-two.png");
                rec(
                    `1. two accounts: A's footer "${LOGIN}" titled "Claude account: ${LOGIN}", just left of the model chip (not adrift mid-line); no row names an account`,
                    up &&
                        got.rowA == null &&
                        got.rowB == null &&
                        got.word?.text === LOGIN &&
                        got.word?.title === `Claude account: ${LOGIN}` &&
                        got.chip != null &&
                        got.word.box.right <= got.chip.left &&
                        // beside it, a gap's width away: a capped box once left the line's free width between them
                        got.chip.left - got.word.box.right <= 24,
                    got
                );

                // 2. B moves to the /login account: one account in play, A's footer still names it
                await AC.setRoster(h, roster(ctx, null));
                const kept = await waitFor(h, `!!${sel}`);
                await nap(500);
                got = await read(h, A);
                await h.shot("cdp-shots/agent-account-2-one.png");
                rec(`2. one account: A's footer still reads "${LOGIN}", no row names an account`, kept && got.footer && got.word?.text === LOGIN && got.rowA == null && got.rowB == null, got);

                // 3. B back on Work: the footer word stays, still on no row
                await AC.setRoster(h, roster(ctx, WORK.id));
                const back = await waitFor(h, `!!${sel}`);
                rec(`3. back to two accounts: the footer word stays, no row word`, back && !(await h.ev(`!!document.querySelector("[data-row-account]")`)), await read(h, A));

                // 4. A just resumed, no usage yet, in a project tied to Work: wavesrv started it on Work. It once named the
                // active /login account until its first report, so a resume read as an account switch
                ctx.config = true;
                await tieProject(h, WORK.id);
                await AC.setRoster(h, roster(ctx, WORK.id, null));
                const named = await waitFor(h, `(${sel}?.textContent ?? "").trim() === ${JSON.stringify(WORK.label)}`, 4000);
                got = await read(h, A);
                await h.shot("cdp-shots/agent-account-4-project.png");
                rec(`4. no usage yet, in a project tied to ${WORK.label}: the footer reads "${WORK.label}", not the active ${LOGIN}`, named && got.word?.title === `Claude account: ${WORK.label}`, got);
                return steps;
            },
            async teardown(h, ctx) {
                if (ctx.identity) {
                    await AC.agentPage(
                        h,
                        `const R = await mod("app/view/agents/ratelimitstore.ts");
                        if ("__agentAccountPrevIdentity" in window) { globalStore.set(R.claudeIdentityAtom, window.__agentAccountPrevIdentity); delete window.__agentAccountPrevIdentity; }
                        return true;`
                    ).catch(() => {});
                }
                if (ctx.config) {
                    await AC.agentPage(
                        h,
                        `const G = await mod("app/store/global.ts");
                        if ("__agentAccountPrevConfig" in window) { globalStore.set(G.atoms.fullConfigAtom, window.__agentAccountPrevConfig); delete window.__agentAccountPrevConfig; }
                        return true;`
                    ).catch(() => {});
                }
                if (ctx.roster) await AC.restoreRoster(h).catch(() => {});
                if (ctx.folded === true) {
                    await AC.agentPage(h, `const B = await mod("app/view/boards/boardsplitstore.ts"); globalStore.set(B.treeFoldedAtom, true); return true;`).catch(() => {});
                }
                await closeTabs(h, ctx).catch(() => {});
            },
        },
    ];
}
