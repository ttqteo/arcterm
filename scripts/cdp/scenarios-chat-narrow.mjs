// Chat in a medium or narrow window (2026-12-16), one scenario:
//
//   chat-narrow-window: below ~1358 CSS px the details rail folds by itself and keeps its own choice there
//   (railstore.ts railVisibleAtom); the header's model and context show only while the rail does not (agentheader.tsx);
//   the usage-limit warning waits behind the context line's +1 (chatwarnings.ts, [data-chat-warnings-more]); the
//   footer's branch shows in full or at 96px and more, never as a letter (chatfooter.tsx). The rail's fold and the
//   limit row's reveal are sampled on every frame, so a change drawn in one frame fails.
//
// A fixture Claude agent over a real tab and the page's dev mock roster, as scenarios-chat-suggest-card.mjs makes it; no
// real agent is launched. Its context reads 220k of 1M, past the red line, and its account 80% of the week.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";

const WAIT_MS = 15000;
const PROJECT = "verify-chat-narrow";
const LOGIN = "me@verify.test";
const VIEW = { width: 1600, height: 950, deviceScaleFactor: 1, mobile: false };
const WIDE_CSS = 1440;
const NARROW_CSS = 1242;
const RAIL_KEYS = ["agent.rail.visible", "agent.rail.narrowVisible", "agent.rail.tab", "arc.chatLimitSnooze"];

export default function (kit) {
    const { waveService, polishWaitFor, polishNap, ahReload, GRID_KEY, GRID_EMPTY } = kit;
    const { makeTab, closeTabs } = AC.tabFixtures({ waveService });
    const KEYS = [GRID_KEY, "agent.chatmode", ...RAIL_KEYS];

    const scenario = {
        name: "chat-narrow-window",
        surface: "agent",
        async arrange(h) {
            const ctx = { dir: mkdtempSync(join(tmpdir(), "verify-chat-narrow-")), prev: {} };
            try {
                for (const k of KEYS) ctx.prev[k] = await h.ev(`localStorage.getItem(${JSON.stringify(k)})`);
                ctx.transcript = AC.writeTranscript(ctx.dir, "chat-narrow-session", [
                    AC.userText("publish the page", { cwd: ctx.dir, ts: new Date(Date.now() - 600_000).toISOString() }),
                    AC.assistantText("Done: the page is live.", { cwd: ctx.dir, ts: new Date(Date.now() - 598_000).toISOString() }),
                ]);
                await h.ev(`(() => {
                    for (const k of ${JSON.stringify(["agent.chatmode", ...RAIL_KEYS])}) localStorage.removeItem(k);
                    localStorage.setItem(${JSON.stringify(GRID_KEY)}, ${JSON.stringify(JSON.stringify(GRID_EMPTY))});
                    return true;
                })()`);
                await h.cdp("Emulation.setDeviceMetricsOverride", VIEW);
                if (!(await ahReload(h))) throw new Error("the page did not come back after the reload");
                await h.goto("agent");
                ctx.zoom = VIEW.width / (await h.ev("window.innerWidth"));
                ctx.tab = await makeTab(h, ctx, { label: "narrow chat" });
                const now = Date.now();
                const fake = {
                    identity: { loginEmail: LOGIN, accounts: [] },
                    saved: {
                        [`claude:${LOGIN}`]: {
                            weekpct: 80,
                            weekreset: Math.floor((now + 14 * 3_600_000) / 1000),
                            fivehourpct: 5,
                            fivehourreset: Math.floor((now + 4 * 3_600_000) / 1000),
                            capturedAt: now,
                        },
                    },
                    active: "",
                };
                await h.ev(`(() => { window.__chatLimitFake = ${JSON.stringify(fake)}; return true; })()`);
                await AC.setRoster(h, [
                    {
                        id: ctx.tab.tabId,
                        name: "Developer Interview Prep interface",
                        project: PROJECT,
                        task: "",
                        agent: "claude",
                        model: "opus 5.5",
                        state: "idle",
                        idleSince: now - 60_000,
                        usage: { contextpct: 22, contextmax: 1_000_000 },
                        blockId: ctx.tab.blockId,
                        transcriptPath: ctx.transcript,
                    },
                ]);
                await AC.focusAgent(h, ctx.tab.tabId);
                // the footer's branch and total, which a fixture transcript has no scan for
                await AC.agentPage(
                    h,
                    `const A = await mod("app/view/agents/sessionsarchivestore.ts");
                    const T = await mod("app/view/agents/livetokensstore.ts");
                    window.__narrowPrev = { archive: globalStore.get(A.sessionsArchiveAtom), tokens: globalStore.get(T.liveTokensAtom) };
                    return true;`
                );
            } catch (e) {
                ctx.arrangeError = String(e?.message ?? e);
            }
            return ctx;
        },

        async assert(h, ctx) {
            const steps = [];
            const rec = (step, ok, detail) => steps.push({ step, ok: ok === true, detail: JSON.stringify(detail) });
            if (ctx.arrangeError != null) {
                rec("0. the fixture agent, its transcript and the limit fake", false, ctx.arrangeError);
                return steps;
            }
            const A = ctx.tab.tabId;
            const layer = `document.querySelector('[data-agent-chat="${A}"]')`;
            const rail = `document.querySelector('aside[aria-label="Agent details"]')`;
            const resize = async (css) => {
                await h.cdp("Emulation.setDeviceMetricsOverride", { ...VIEW, width: Math.ceil(css * ctx.zoom) });
            };
            const read = () =>
                h.ev(`(() => {
                    const flat = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();
                    const layer = ${layer};
                    const more = layer?.querySelector("[data-chat-warnings-more]");
                    return {
                        win: window.innerWidth,
                        rail: Math.round(${rail}?.getBoundingClientRect().width ?? -1),
                        chat: Math.round(layer?.getBoundingClientRect().width ?? -1),
                        model: flat(document.querySelector("[data-agent-header] [data-header-model]")) || null,
                        nudge: !!layer?.querySelector("[data-chat-context-nudge]"),
                        limit: !!layer?.querySelector("[data-chat-limit-strip]"),
                        // what a click on Send's middle would land on: Jarvis stood there once the rail folded
                        send: (() => {
                            const b = layer?.querySelector("[data-chat-box]")?.getBoundingClientRect();
                            return b ? !!document.elementFromPoint(b.right - 24, b.bottom - 22)?.closest("[data-chat-box]") : null;
                        })(),
                        jarvisInRail: !!${rail}?.querySelector("[data-app-jarvis]"),
                        more: more ? { text: flat(more), expanded: more.getAttribute("aria-expanded"), title: more.title } : null,
                    };
                })()`);
            // runs `act` while every frame's value of `expr` is kept: how many different sizes the change passed through
            const frames = async (expr, act) => {
                await h.ev(`(() => {
                    const r = (window.__narrowFrames = { seen: [], stop: false });
                    const tick = () => { const v = ${expr}; if (r.seen.at(-1) !== v) r.seen.push(v); if (!r.stop) requestAnimationFrame(tick); };
                    tick();
                    return true;
                })()`);
                await act();
                await polishNap(1200);
                return h.ev(`(() => { window.__narrowFrames.stop = true; return window.__narrowFrames.seen; })()`);
            };
            const railW = `Math.round(${rail}?.getBoundingClientRect().width ?? -1)`;
            const limitH = `Math.round(${layer}?.querySelector("[data-chat-limit-strip]")?.parentElement.getBoundingClientRect().height ?? 0)`;
            const click = (sel) => h.ev(`(() => { const b = ${layer}?.querySelector(${JSON.stringify(sel)}); b?.click(); return !!b; })()`);

            await resize(WIDE_CSS);
            await polishWaitFor(h, `!!${layer}?.querySelector("[data-chat-context-nudge]")`, WAIT_MS);
            await polishNap(900);
            const wide = await read();
            rec("1. a wide window: the rail is open, and the header leaves the model and context to it", wide.rail === 300 && wide.model == null, wide);

            const folding = await frames(railW, () => resize(NARROW_CSS));
            const narrow = await read();
            await h.shot("cdp-shots/chat-narrow-folded.png");
            rec("2. a 1242 CSS px window folds the rail to its strip, and the header shows the model and 220k again", narrow.rail === 44 && /220k/.test(narrow.model ?? "") && narrow.chat >= 700, narrow);
            rec("2b. Jarvis stands at the folded rail's foot, off Chat's Send button", narrow.send && narrow.jarvisInRail && !wide.jarvisInRail, narrow);
            rec("3. the rail slides shut, not in one frame", folding.length > 4 && folding.at(-1) === 44, folding);

            rec("4. one warning row: the context line, with the limit behind a +1 that names it", narrow.nudge && !narrow.limit && narrow.more?.text === "+1" && /80%/.test(narrow.more.title), narrow);
            const opening = await frames(limitH, () => click("[data-chat-warnings-more]"));
            const both = await read();
            await h.shot("cdp-shots/chat-narrow-both.png");
            rec("5. +1 opens the limit's row over it, in more than one frame", both.limit && both.nudge && both.more?.expanded === "true" && opening.length > 4, { both, opening });
            // Snooze's menu opens out of the row: nothing may clip it once the row has settled
            await click("[data-chat-limit-snooze]");
            await polishNap(500);
            const menu = await h.ev(`(() => {
                const b = ${layer}?.querySelector('[data-chat-limit-snooze-choice="1h"]')?.getBoundingClientRect();
                return b ? document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)?.getAttribute("data-chat-limit-snooze-choice") : null;
            })()`);
            rec("6. Snooze's menu opens whole out of the row", menu === "1h", menu);
            await click("[data-chat-limit-snooze]");
            await polishNap(400);
            const closing = await frames(limitH, () => click("[data-chat-warnings-more]"));
            const folded = await read();
            rec("7. pressed again, the limit's row folds away", !folded.limit && folded.more?.expanded === "false" && closing.length > 4, { folded, closing });
            for (let i = 0; i < 3; i++) {
                await click("[data-chat-warnings-more]");
                await polishNap(60);
            }
            await polishNap(1200);
            const fast = { ...(await read()), h: await h.ev(limitH) };
            rec("8. three fast presses end as one slow one: the row open, at its full height", fast.limit && Math.abs(fast.h - Math.max(...opening)) <= 1, { fast, full: Math.max(...opening) });
            await click("[data-chat-warnings-more]");
            await polishNap(900);

            // the footer's branch, at the chat's own widths: seeded each time, since a scan may replace it
            const branchAt = async (name, px) => {
                await AC.agentPage(
                    h,
                    `const A = await mod("app/view/agents/sessionsarchivestore.ts");
                    const T = await mod("app/view/agents/livetokensstore.ts");
                    globalStore.set(T.liveTokensAtom, new Map([[${JSON.stringify(A)}, 8_000_000]]));
                    globalStore.set(A.sessionsArchiveAtom, [{ runtime: "claude", id: "chat-narrow-session", transcriptpath: ${JSON.stringify(ctx.transcript)}, projectname: ${JSON.stringify(PROJECT)}, task: "publish the page", branch: ${JSON.stringify(name)}, status: "done", startedts: Date.now(), lastactivets: Date.now(), events: [] }]);
                    ${layer}.style.maxWidth = ${JSON.stringify(px == null ? "" : `${px}px`)};
                    return true;`
                );
                await polishNap(500);
                return h.ev(`(() => {
                    const b = ${layer}.querySelector("[data-chat-branch]");
                    const t = ${layer}.querySelector("[data-chat-total]");
                    if (!b || !t) return { branch: !!b, total: !!t };
                    const br = b.getBoundingClientRect(), tr = t.getBoundingClientRect();
                    const row = b.closest("[data-chat-footer-left] > span").getBoundingClientRect();
                    return { px: ${px ?? 0}, shown: br.top < row.bottom - 2, width: Math.round(br.width), full: b.scrollWidth <= b.clientWidth, total: tr.top < row.bottom - 2 && tr.right <= row.right + 1 };
                })()`);
            };
            const branches = [];
            for (const name of ["master", "wave/0b3a8217-59da-438e-a1c5-0aeb6b792a33"]) {
                for (const px of [null, 640, 560, 520, 480, 440, 400]) branches.push({ name: name.slice(0, 8), ...(await branchAt(name, px)) });
            }
            await branchAt("master", null);
            await h.shot("cdp-shots/chat-narrow-footer.png");
            rec(
                "9. the footer's branch is whole, or cut at 60px or more, or not shown; the total always is",
                branches.every((b) => b.total && (!b.shown || b.full || b.width >= 60)) && branches.some((b) => b.shown) && branches.some((b) => b.shown === false),
                branches
            );

            // the person opens the rail in the narrow window: it stays, through a wide window and back
            await h.ev(`(() => { ${rail}.querySelector('button[aria-label="Agent details"]').click(); return true; })()`);
            await polishNap(900);
            const opened = await read();
            await resize(WIDE_CSS);
            await polishNap(700);
            await resize(NARROW_CSS);
            await polishNap(900);
            const back = await read();
            rec("10. opened by hand in the narrow window, the rail stays open there", opened.rail === 300 && opened.model == null && back.rail === 300, { opened, back });
            await h.ev(`(() => { ${rail}.querySelector('button[aria-label="Collapse panel"]').click(); return true; })()`);
            await polishNap(700);
            await resize(WIDE_CSS);
            await polishNap(900);
            const wideAgain = await read();
            rec("11. folded there, it is still open in a wide window", wideAgain.rail === 300, wideAgain);

            await click("[data-chat-context-nudge-later]");
            await polishNap(1200);
            const later = await read();
            rec("12. Later on the context line leaves the limit's row in its place", !later.nudge && later.limit, later);
            return steps;
        },

        async teardown(h, ctx) {
            const step = async (what, fn) => {
                try {
                    await fn();
                } catch (e) {
                    console.error(`chat-narrow-window teardown: ${what} failed: ${e?.message ?? e}`);
                }
            };
            await step("remove the fakes", () =>
                AC.agentPage(
                    h,
                    `delete window.__chatLimitFake;
                    if (window.__narrowPrev) {
                        globalStore.set((await mod("app/view/agents/sessionsarchivestore.ts")).sessionsArchiveAtom, window.__narrowPrev.archive);
                        globalStore.set((await mod("app/view/agents/livetokensstore.ts")).liveTokensAtom, window.__narrowPrev.tokens);
                        delete window.__narrowPrev;
                    }
                    return true;`
                )
            );
            await step("restore the roster", () => AC.restoreRoster(h));
            await step("close the fixture tab", () => closeTabs(h, ctx));
            await step("restore the keys", () =>
                h.ev(`(() => {
                    for (const [k, v] of Object.entries(${JSON.stringify(ctx.prev ?? {})})) {
                        if (v == null) localStorage.removeItem(k);
                        else localStorage.setItem(k, v);
                    }
                    return true;
                })()`)
            );
            await step("restore the window", () => h.cdp("Emulation.setDeviceMetricsOverride", VIEW));
            await step("reload onto the live roster", () => ahReload(h));
            if (ctx.dir) await step(`remove ${ctx.dir}`, () => rmSync(ctx.dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 }));
            await step("go home", () => h.goto("cockpit"));
        },
    };

    return [scenario];
}
