// Scenario `asking-jump`: the rail's "asking" jump (frontend/app/view/agents/askingjump.ts, AskingJump in agenttree.tsx).
// Flat, a fixture roster of 30 idle agents between two that end their last message on a question (`question: true`, as
// the Stop hook reports it): Q1 first in the hand-set order, Q2 last, and the agent open is an idle one. Scrolled to the
// top, Q1 shows and Q2 is below the list's edge: one pill at the bottom, "1 asking", none at the top (1). A click scrolls
// Q2's row into view and opens it; the bottom pill goes, since the agent open is never counted (2). Scrolled to the
// bottom with an idle agent open again, Q1 is above: the top pill says "1 asking" and the bottom one is gone (3); its
// click brings Q1 into view and opens it (4).
//
// Only a mock roster (devmock.ts): no tab, no controller, nothing runs.

import * as AC from "./agent-page-fixtures.mjs";
import { checks } from "./checks.mjs";

const NAME = "asking-jump";
const P = "arc-verify-asking-jump";
const Q1 = "fx-aj-q1";
const Q2 = "fx-aj-q2";
const IDLE = Array.from({ length: 30 }, (_, i) => `fx-aj-idle-${String(i).padStart(2, "0")}`);
const LS_KEYS = ["agent.tree.mode", "agent.tree.order", "board.bubbles", "agent.openboards"];
const WAIT_MS = 10_000;

const q = JSON.stringify;
const PILL = (side) => `[data-asking-jump="${side}"]`;

export default function (kit) {
    const { polishNap, ahReload } = kit;

    const roster = (now) => {
        const a = (id, name, extra = {}) => ({
            agent: "claude",
            model: "opus",
            task: "",
            state: "idle",
            project: P,
            id,
            name,
            idleSince: now - 120_000,
            ...extra,
        });
        return [
            a(Q1, "first question agent", { question: true }),
            ...IDLE.map((id, i) => a(id, `idle agent ${i}`)),
            a(Q2, "last question agent", { question: true }),
        ];
    };

    // the pills as drawn, and where the two question rows sit against the scroller
    const state = (h) =>
        h.ev(`(() => {
            const scroller = document.querySelector("[data-agent-scroll]");
            const view = scroller?.getBoundingClientRect();
            const place = (id) => {
                const el = document.querySelector('[data-agent-waits="' + id + '"]');
                if (!el || !view) return null;
                const r = el.getBoundingClientRect();
                return r.bottom < view.top + 12 ? "above" : r.top > view.bottom - 12 ? "below" : "in view";
            };
            const pill = (side) => document.querySelector('[data-asking-jump="' + side + '"]')?.textContent?.trim() ?? null;
            return {
                above: pill("above"),
                below: pill("below"),
                q1: place(${q(Q1)}),
                q2: place(${q(Q2)}),
                overflow: scroller ? scroller.scrollHeight > scroller.clientHeight : null,
            };
        })()`);
    const scenario = {
        name: NAME,
        surface: "agent",

        async arrange(h) {
            const ctx = { prev: {} };
            let at = "reading the keys";
            try {
                for (const k of LS_KEYS) ctx.prev[k] = await h.ev(`localStorage.getItem(${q(k)})`);
                at = "setting Flat and the order";
                await h.ev(`localStorage.setItem("agent.tree.mode", ${q(q("flat"))})`);
                await h.ev(`localStorage.setItem("agent.tree.order", ${q(q([Q1, ...IDLE, Q2].map((id) => `agent:${id}`)))})`);
                await h.ev(`localStorage.removeItem("board.bubbles"); localStorage.removeItem("agent.openboards")`);
                if (!(await ahReload(h))) throw new Error("the page did not come back after the reload");
                await h.goto("agent");
                at = "seeding the roster";
                await AC.setRoster(h, roster(Date.now()));
                await AC.focusAgent(h, IDLE[0]);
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
                steps.push({ step: "0. Flat, a roster of 30 idle agents between two question agents", ok: false, detail: ctx.arrangeError });
                return steps;
            }
            const run = async (name, fn) => {
                try {
                    await fn(name);
                } catch (e) {
                    steps.push({ step: name, ok: false, detail: `the step threw: ${String(e?.message ?? e)}` });
                }
            };
            const shot = async (name) => {
                try {
                    await h.shot(`cdp-shots/${NAME}-${name}.png`);
                } catch (e) {
                    console.error(`${NAME}: the shot ${name} failed: ${e?.message ?? e}`);
                }
            };
            const until = async (fn, ms = WAIT_MS) => {
                for (let waited = 0; waited < ms; waited += 150) {
                    if (await fn()) return true;
                    await polishNap(150);
                }
                return false;
            };
            const scrollTo = (where) =>
                h.ev(`(() => {
                    const s = document.querySelector("[data-agent-scroll]");
                    if (!s) return false;
                    s.scrollTop = ${where === "top" ? 0 : "s.scrollHeight"};
                    return true;
                })()`);
            const focusId = () => AC.agentPage(h, `return globalStore.get(agentsModel().focusIdAtom);`);
            const click = (side) =>
                h.ev(`(() => { const el = document.querySelector(${q(PILL(side))}); el?.click(); return el != null; })()`);

            await run("1. at the top: Q2 below the edge, one bottom pill \"1 asking\", no top pill", async (name) => {
                await until(async () => (await state(h)).q2 != null);
                await scrollTo("top");
                await until(async () => (await state(h)).below != null);
                const s = await state(h);
                const c = checks();
                c.is("the list scrolls", s.overflow === true, s.overflow);
                c.eq("Q1", s.q1, "in view");
                c.eq("Q2", s.q2, "below");
                c.eq("bottom pill", s.below, "1 asking");
                c.eq("no top pill", s.above, null);
                await shot("1-below");
                rec(name, c, s);
            });

            await run("2. its click brings Q2 into view and opens it; the bottom pill goes", async (name) => {
                const clicked = await click("below");
                await until(async () => (await focusId()) === Q2 && (await state(h)).q2 === "in view");
                await until(async () => (await state(h)).below == null);
                const s = await state(h);
                const c = checks();
                c.is("clicked", clicked, clicked);
                c.eq("open", await focusId(), Q2);
                c.eq("Q2", s.q2, "in view");
                c.eq("no bottom pill", s.below, null);
                await shot("2-jumped");
                rec(name, c, s);
            });

            await run("3. at the bottom with an idle agent open: Q1 above, the top pill \"1 asking\", no bottom pill", async (name) => {
                await AC.focusAgent(h, IDLE[0]);
                await scrollTo("bottom");
                await until(async () => (await state(h)).above != null);
                const s = await state(h);
                const c = checks();
                c.eq("Q1", s.q1, "above");
                c.eq("top pill", s.above, "1 asking");
                c.eq("Q2 in view, the open one not counted either way", s.q2, "in view");
                c.eq("no bottom pill", s.below, null);
                await shot("3-above");
                rec(name, c, s);
            });

            await run("4. the top pill's click brings Q1 into view and opens it", async (name) => {
                const clicked = await click("above");
                await until(async () => (await focusId()) === Q1 && (await state(h)).q1 === "in view");
                await until(async () => (await state(h)).above == null);
                const s = await state(h);
                const c = checks();
                c.is("clicked", clicked, clicked);
                c.eq("open", await focusId(), Q1);
                c.eq("Q1", s.q1, "in view");
                c.eq("no top pill", s.above, null);
                rec(name, c, s);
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
            await step("go home", () => h.goto("cockpit"));
        },
    };

    return [scenario];
}
