// Scenario `chat-spotlight`: Chat's Spotlight mode (frontend/app/view/agents/chatspotlight.ts, chatspotlightview.ts,
// chatspotlightstore.ts, the rules in tailwindsetup.css; docs/superpowers/specs/2027-01-03-chat-spotlight-design.md).
// Flat, a fixture roster: the agent open (a real tab and a transcript, so it draws a Chat), Q1 first in the list and Q2
// last, both ending their last message on a question, and 30 idle agents between, so Q2 sits below the list's edge.
//
// 1 the button in Chat's corner turns it on: the nav rail, the Agent list, the right panel, the app bar and the footer are
// at 35%, while Chat, the open agent's name and dot, Q1's row and the "1 asking" pill stay at 1 and the regions' grounds
// keep their colours; 2 a reply, your message and what is typed are #ffffff, a code block is not; 3 the pointer in the
// Agent list lights it alone, and it fades again as the pointer leaves; 4 a row's menu keeps the list lit with the pointer
// in the menu, and the focus on New lights the bar; 5 Terminal brings everything back with the switch still on, and Chat
// fades it again; 6 Alt+Shift+R in the message box turns it off and on; 7 the Settings row and the button are one switch;
// 8 the three corner buttons stand side by side on a wide pane and stack on a narrow one, never over the text.
//
// Only a mock roster (devmock.ts) over one plain tab: no agent runs.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";
import { checks } from "./checks.mjs";

const NAME = "chat-spotlight";
const P = "arc-verify-chat-spotlight";
const Q1 = "fx-cs-q1";
const Q2 = "fx-cs-q2";
const IDLE = Array.from({ length: 30 }, (_, i) => `fx-cs-idle-${String(i).padStart(2, "0")}`);
const WHITE = "rgb(255, 255, 255)";
const WAIT_MS = 10_000;
// wide enough for the footer and the figures in the app bar
const VIEWPORT = { width: 1680, height: 950 };
const q = JSON.stringify;

export default function (kit) {
    const { waveService, polishWaitFor, polishNap, ahReload, GRID_KEY, GRID_EMPTY } = kit;
    const { makeTab, closeTabs } = AC.tabFixtures({ waveService });
    const LS_KEYS = [
        "agent.tree.mode", "agent.tree.order", "board.bubbles", "agent.openboards", "agent.chatmode", "chat.focusRead", "chat.spotlight", GRID_KEY,
    ];

    const roster = (ctx) => {
        const a = (id, name, extra = {}) => ({
            agent: "claude", model: "opus", task: "", state: "idle", project: P, id, name, idleSince: Date.now() - 120_000, ...extra,
        });
        return [
            a(ctx.tab.tabId, "spotlight source", { blockId: ctx.tab.blockId, transcriptPath: ctx.transcript }),
            a(Q1, "first question agent", { question: true }),
            ...IDLE.map((id, i) => a(id, `idle agent ${i}`)),
            a(Q2, "last question agent", { question: true }),
        ];
    };

    const size = (h, v) => h.cdp("Emulation.setDeviceMetricsOverride", { ...v, deviceScaleFactor: 1, mobile: false });

    const scenario = {
        name: NAME,
        surface: "agent",

        async arrange(h) {
            const ctx = { prev: {}, dir: mkdtempSync(join(tmpdir(), "verify-chat-spotlight-")) };
            let at = "reading the keys";
            try {
                for (const k of LS_KEYS) ctx.prev[k] = await h.ev(`localStorage.getItem(${q(k)})`);
                ctx.viewport = await h.ev("({ width: window.innerWidth, height: window.innerHeight })");
                await size(h, VIEWPORT);
                const base = Date.now() - 7_200_000;
                const o = (sec) => ({ cwd: ctx.dir, ts: new Date(base + sec * 1000).toISOString() });
                ctx.transcript = AC.writeTranscript(ctx.dir, "chat-spotlight", [
                    AC.userText("what does the mode change?", { ...o(0), uuid: "u1" }),
                    AC.assistantText(
                        ["The words of this reply turn white, and what stands around them fades.", "```sh\ntask check:ts\nnpm test\n```", "A code block keeps its own colours."].join("\n\n"),
                        { ...o(2), uuid: "a1" }
                    ),
                ]);
                at = "setting Flat, the order and the switch off";
                await h.ev(`(() => {
                    for (const k of ${q(LS_KEYS)}) localStorage.removeItem(k);
                    localStorage.setItem("agent.tree.mode", ${q(q("flat"))});
                    localStorage.setItem("agent.tree.order", ${q(q([Q1, ...IDLE, Q2].map((id) => `agent:${id}`)))});
                    localStorage.setItem(${q(GRID_KEY)}, ${q(JSON.stringify(GRID_EMPTY))});
                    return true;
                })()`);
                if (!(await ahReload(h))) throw new Error("the page did not come back after the reload");
                await h.goto("agent");
                at = "making the tab";
                ctx.tab = await makeTab(h, ctx, { label: "spotlight source" });
                at = "seeding the roster";
                await AC.setRoster(h, roster(ctx));
                await AC.focusAgent(h, ctx.tab.tabId);
            } catch (e) {
                ctx.arrangeError = `${at}: ${String(e?.message ?? e)}`;
            }
            return ctx;
        },

        async assert(h, ctx) {
            const steps = [];
            const rec = (step, c, detail) => steps.push({ step, ok: c.ok, detail: JSON.stringify(detail), checks: c.list });
            if (ctx.arrangeError != null) {
                steps.push({ step: "0. the fixture agent, its transcript and the list around it", ok: false, detail: ctx.arrangeError });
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
            const A = ctx.tab.tabId;
            const CHAT = `document.querySelector('[data-agent-chat="${A}"]')`;
            const BUTTON = `${CHAT}?.querySelector("[data-chat-spotlight-toggle]")`;
            const until = (expr, ms = WAIT_MS) => polishWaitFor(h, expr, ms);

            // how much of each part shows, its ancestors' fades included, and the grounds and words that must or must not change
            const look = () =>
                h.ev(`(() => {
                    const shown = (el) => {
                        if (!el) return null;
                        let o = 1;
                        for (let p = el; p; p = p.parentElement) o *= Number(getComputedStyle(p).opacity);
                        return Math.round(o * 100) / 100;
                    };
                    const at = (sel) => document.querySelector(sel);
                    const ink = (el) => (el ? getComputedStyle(el).color : null);
                    const ground = (sel) => (at(sel) ? getComputedStyle(at(sel)).backgroundColor : null);
                    const chat = ${CHAT};
                    return {
                        root: { on: document.documentElement.hasAttribute("data-spotlight"), dim: document.documentElement.dataset.spotDim ?? null },
                        faded: {
                            nav: shown(at('[data-nav-rail] button[aria-label="Cockpit"]')),
                            tree: shown(at('[data-agent-row="${IDLE[0]}"]')),
                            panel: shown(at('aside[aria-label="Agent details"] [data-spot="panel"]')),
                            bar: shown(at("[data-launcher-open]")),
                            // not the hints, which step back to 60% on their own while the terminal has the focus
                            footer: shown(at("[data-hints-footer] [data-bug-report-button]")),
                        },
                        full: {
                            chat: shown(chat?.querySelector("[data-chat-prose]")),
                            box: shown(chat?.querySelector("[data-chat-input]")),
                            name: shown(at("[data-app-bar] [data-header-name]")),
                            dot: shown(at("[data-app-bar] [data-header-dot]")),
                            askingRow: shown(at('[data-agent-row="${Q1}"]')),
                            pill: shown(at('[data-asking-jump="below"]')),
                        },
                        pill: at('[data-asking-jump="below"]')?.textContent?.trim() ?? null,
                        grounds: [ground("[data-nav-rail]"), ground("[data-agent-tree]"), ground('aside[aria-label="Agent details"]'), ground("[data-app-bar]"), ground("[data-hints-footer]")],
                        ink: {
                            reply: ink(chat?.querySelector("[data-chat-prose] p")),
                            you: ink(chat?.querySelector('[data-chat-record="u1"] .spot-ink')),
                            box: ink(chat?.querySelector("[data-chat-input]")),
                            code: ink(chat?.querySelector("[data-code-line] span") ?? chat?.querySelector("[data-code-line]")),
                        },
                        pressed: ${BUTTON}?.getAttribute("aria-pressed") ?? null,
                        stored: localStorage.getItem("chat.spotlight"),
                    };
                })()`);
            const center = (expr) =>
                h.ev(`(() => {
                    const r = ${expr}?.getBoundingClientRect();
                    return r ? { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) } : null;
                })()`);
            const mouse = (type, at, extra = {}) => h.cdp("Input.dispatchMouseEvent", { type, ...at, ...extra });
            // the pointer over an element, past the 140 ms fade
            const over = async (expr) => {
                const at = await center(expr);
                if (at == null) throw new Error(`nothing to point at: ${expr}`);
                await mouse("mouseMoved", at);
                await polishNap(400);
                return at;
            };
            const press = async (expr, button = "left") => {
                const at = await over(expr);
                for (const type of ["mousePressed", "mouseReleased"]) await mouse(type, at, { button, clickCount: 1 });
                await polishNap(400);
            };
            // the pointer and the focus both out of every region: the pointer over the reply, the focus in the message box
            const rest = async () => {
                await h.ev(`(${CHAT}?.querySelector("[data-chat-input]")?.focus(), true)`);
                await over(`${CHAT}?.querySelector("[data-chat-prose]")`);
            };
            // Alt+Shift+R: the modifier bits are Alt 1, Shift 8
            const key = async () => {
                for (const type of ["rawKeyDown", "keyUp"]) {
                    await h.cdp("Input.dispatchKeyEvent", { type, key: "R", code: "KeyR", modifiers: 9, windowsVirtualKeyCode: 82 });
                }
                await polishNap(400);
            };
            const all = (c, what, got, want) => {
                for (const [k, v] of Object.entries(got)) c.eq(`${what}: ${k}`, v, want);
            };

            let off = null;
            await run("1. the button fades the five regions to 35% and leaves Chat, the agent's name and dot, the asking row and its pill at 1", async (name) => {
                await h.cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
                await until(`!!${BUTTON} && !!${CHAT}?.querySelector("[data-chat-prose] p") && !!document.querySelector('[data-agent-row="${Q1}"]')`);
                // from the top, Q1's row shows and Q2's is below the list's edge
                await h.ev(`(() => { const s = document.querySelector("[data-agent-scroll]"); if (s) s.scrollTop = 0; return true; })()`);
                await until(`!!document.querySelector('[data-asking-jump="below"]')`);
                await rest();
                off = await look();
                await press(BUTTON);
                await rest();
                const on = await look();
                const c = checks();
                all(c, "before", off.faded, 1);
                c.eq("before, not pressed", off.pressed, "false");
                c.eq("pressed", on.pressed, "true");
                c.eq("remembered", on.stored, "true");
                all(c, "faded", on.faded, 0.35);
                all(c, "full", on.full, 1);
                c.eq("pill", on.pill, "1 asking");
                c.eq("the grounds keep their colours", on.grounds.join(), off.grounds.join());
                await shot("1-on");
                rec(name, c, { off, on });
            });

            await run("2. a reply, your message and the message box are #ffffff, a code block keeps its colour", async (name) => {
                const on = await look();
                const c = checks();
                c.eq("reply", on.ink.reply, WHITE);
                c.eq("your message", on.ink.you, WHITE);
                c.eq("message box", on.ink.box, WHITE);
                c.is("the reply was not white before", off?.ink.reply != null && off.ink.reply !== WHITE, off?.ink.reply);
                c.is("code", on.ink.code != null && on.ink.code === off?.ink.code, on.ink.code);
                rec(name, c, { off: off?.ink, on: on.ink });
            });

            await run("3. the pointer in the Agent list lights the list alone; it fades again as the pointer leaves", async (name) => {
                await over(`document.querySelector('[data-agent-row="${IDLE[1]}"]')`);
                const inside = await look();
                await shot("3-list-lit");
                await rest();
                const left = await look();
                const c = checks();
                const { tree, ...others } = inside.faded;
                c.eq("the list", tree, 1);
                all(c, "the others", others, 0.35);
                all(c, "after it left", left.faded, 0.35);
                rec(name, c, { inside: inside.faded, left: left.faded });
            });

            await run("4. a row's menu keeps the list lit with the pointer in the menu; the focus on New lights the bar", async (name) => {
                await press(`document.querySelector('[data-agent-row="${IDLE[1]}"]')`, "right");
                const up = await until(`!!document.querySelector("[data-context-menu] [data-menu-item]")`, 4000);
                await over(`document.querySelector("[data-context-menu] [data-menu-item]")`);
                const inMenu = await look();
                await shot("4-menu");
                await AC.agentPage(h, `const C = await mod("app/store/contextmenu.ts"); C.closeContextMenu(); return true;`);
                await rest();
                const shut = await look();
                await h.ev(`(document.querySelector("[data-launcher-open]")?.focus(), true)`);
                await polishNap(400);
                const focused = await look();
                await rest();
                const c = checks();
                c.is("the menu opened", up, up);
                c.eq("the list, the pointer in its menu", inMenu.faded.tree, 1);
                c.eq("the bar meanwhile", inMenu.faded.bar, 0.35);
                c.eq("the list, its menu closed", shut.faded.tree, 0.35);
                c.eq("the bar, the focus in it", focused.faded.bar, 1);
                c.eq("the list meanwhile", focused.faded.tree, 0.35);
                rec(name, c, { inMenu: inMenu.faded, shut: shut.faded, focused: focused.faded });
            });

            await run("5. Terminal brings everything back with the switch still on, and Chat fades it again", async (name) => {
                const mode = (m) => AC.agentPage(h, `const M = await mod("app/view/agents/chatmodestore.ts"); M.setChatMode(${q(A)}, ${q(m)}); return true;`);
                await mode("terminal");
                await until(`!document.documentElement.hasAttribute("data-spotlight")`, 4000);
                await polishNap(400);
                const terminal = await look();
                await shot("5-terminal");
                await mode("chat");
                await until(`document.documentElement.hasAttribute("data-spotlight") && !!${CHAT}?.querySelector("[data-chat-prose] p")`, 4000);
                await rest();
                const chat = await look();
                const c = checks();
                c.eq("the root in Terminal", terminal.root.on, false);
                all(c, "in Terminal", terminal.faded, 1);
                c.eq("the switch in Terminal", terminal.stored, "true");
                all(c, "back in Chat", chat.faded, 0.35);
                rec(name, c, { terminal, chat });
            });

            await run("6. Alt+Shift+R in the message box turns it off, and on again, and types nothing", async (name) => {
                await rest();
                await key();
                const gone = await look();
                await key();
                const back = await look();
                const typed = await h.ev(`${CHAT}?.querySelector("[data-chat-input]")?.textContent ?? null`);
                const c = checks();
                all(c, "off", gone.faded, 1);
                c.eq("off, not pressed", gone.pressed, "false");
                c.eq("off, the reply's colour", gone.ink.reply, off?.ink.reply);
                c.eq("on, pressed", back.pressed, "true");
                c.eq("nothing typed", typed, "");
                rec(name, c, { gone, back, typed });
            });

            await run("7. Settings → Appearance → Chat's Spotlight row and the button are one switch", async (name) => {
                const ROW = `document.querySelector('[data-setting-row="chat.spotlight"] [role="switch"]')`;
                const settings = async () => {
                    await h.goto("settings");
                    await h.ev(`(document.querySelector('button[data-section="appearance"]')?.click(), true)`);
                    await until(`!!${ROW}`, 5000);
                    await h.ev(`(${ROW}?.scrollIntoView({ block: "center" }), true)`);
                    await polishNap(400);
                    return h.ev(`${ROW}?.getAttribute("aria-checked") ?? null`);
                };
                const first = await settings();
                const away = await h.ev(`document.documentElement.hasAttribute("data-spotlight")`);
                await shot("7-settings");
                await h.ev(`(${ROW}?.click(), true)`);
                const turned = await until(`${ROW}?.getAttribute("aria-checked") === "false"`, 2000);
                await h.goto("agent");
                await until(`!!${BUTTON}`, 5000);
                const pressed = (await look()).pressed;
                await press(BUTTON);
                const again = await settings();
                await h.goto("agent");
                await until(`!!${BUTTON}`, 5000);
                const c = checks();
                c.eq("the row, the button on", first, "true");
                c.eq("no fade on Settings", away, false);
                c.is("the row turns off", turned, turned);
                c.eq("the button after the row's off", pressed, "false");
                c.eq("the row after the button's on", again, "true");
                rec(name, c, { first, away, turned, pressed, again });
            });

            await run("8. the corner's three buttons: side by side on a wide pane, stacked on a narrow one, never over the reply", async (name) => {
                const corner = () =>
                    h.ev(`(() => {
                        const box = (sel) => { const r = ${CHAT}?.querySelector(sel)?.getBoundingClientRect(); return r ? { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom) } : null; };
                        return {
                            pane: Math.round(${CHAT}?.querySelector("[data-chat-scroller]")?.parentElement?.getBoundingClientRect().width ?? 0),
                            skim: box("[data-chat-skim-toggle]"),
                            spot: box("[data-chat-spotlight-toggle]"),
                            pill: box("[data-chat-focus-read-group]"),
                            prose: box("[data-chat-prose]"),
                        };
                    })()`);
                // the window is sized until the pane is about `want` wide
                const sized = async (want) => {
                    let width = VIEWPORT.width;
                    let c = await corner();
                    for (let pass = 0; pass < 6 && Math.abs(c.pane - want) > 20; pass++) {
                        width += want - c.pane;
                        await size(h, { width, height: VIEWPORT.height });
                        await polishNap(700);
                        c = await corner();
                    }
                    return c;
                };
                const wide = await sized(1130);
                await shot("8-wide");
                const narrow = await sized(730);
                await shot("8-narrow");
                await size(h, VIEWPORT);
                await polishNap(500);
                const c = checks();
                c.is("wide: about 1130px", Math.abs(wide.pane - 1130) <= 20, wide.pane);
                c.is("wide: one row, Focus read, Spotlight, Skim", wide.pill?.r < wide.spot?.l && wide.spot?.r < wide.skim?.l && wide.spot?.t === wide.skim?.t && wide.pill?.t === wide.skim?.t, wide);
                c.is("wide: clear of the reply", wide.prose?.r <= wide.pill?.l - 4, wide.prose);
                c.is("narrow: about 730px", Math.abs(narrow.pane - 730) <= 20, narrow.pane);
                c.is("narrow: one column, Skim, Spotlight, Focus read", narrow.skim?.b < narrow.spot?.t && narrow.spot?.b < narrow.pill?.t && narrow.spot?.r === narrow.skim?.r && narrow.pill?.r === narrow.skim?.r, narrow);
                c.is("narrow: clear of the reply", narrow.prose?.r <= narrow.pill?.l - 4, narrow.prose);
                rec(name, c, { wide, narrow });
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
            await step("restore the viewport", async () => {
                if (ctx.viewport != null) await size(h, ctx.viewport);
            });
            await step("restore the roster", () => AC.restoreRoster(h));
            await step("close the tab", () => closeTabs(h, ctx));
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
            await step("drop the transcript", async () => rmSync(ctx.dir, { recursive: true, force: true }));
        },
    };

    return [scenario];
}
