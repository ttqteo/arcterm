// The row of buttons under a message and the messages pinned from it (2027-01-02), one scenario:
//
//   chat-pins: under a message the row is Copy, Pin, ⚖ (a reply's) and …, which holds Add to initiative…, Fork from here
//   and Mark unread from here (chatconversation.tsx BubbleCopy, MoreButton). A pinned message keeps its pin in sight with
//   the pointer away, in the place the button has on hover. The pinned prompt's band counts the pins (chatpinlist.tsx) and
//   lists them in the order the messages were sent; a row goes to its message, one the lines read so far do not hold
//   included; × takes it out. The pins are kept by session (chatpinsstore.ts) and come back after a reload.
//
// A fixture Claude agent over a real tab and the page's dev mock roster, as scenarios-chat-narrow.mjs makes it; no real
// agent is launched. Its transcript is long enough that its first turns are neither drawn nor read at first.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";

const WAIT_MS = 15000;
const PROJECT = "verify-chat-pins";
const SESSION = "chat-pins-session";
const TURNS = 220;
const PINS_KEY = "chat.pins";
const q = JSON.stringify;

export default function (kit) {
    const { waveService, polishWaitFor, polishNap, ahReload, GRID_KEY, GRID_EMPTY } = kit;
    const { makeTab, closeTabs } = AC.tabFixtures({ waveService });
    const KEYS = [GRID_KEY, "agent.chatmode", PINS_KEY];

    const roster = (ctx) => [
        {
            id: ctx.tab.tabId,
            name: "pins source",
            project: PROJECT,
            task: "",
            agent: "claude",
            model: "opus 5.5",
            state: "idle",
            idleSince: Date.now() - 60_000,
            blockId: ctx.tab.blockId,
            transcriptPath: ctx.transcript,
        },
    ];

    const scenario = {
        name: "chat-pins",
        surface: "agent",
        async arrange(h) {
            const ctx = { dir: mkdtempSync(join(tmpdir(), "verify-chat-pins-")), prev: {} };
            try {
                for (const k of KEYS) ctx.prev[k] = await h.ev(`localStorage.getItem(${q(k)})`);
                const base = Date.now() - 7_200_000;
                const o = (sec) => ({ cwd: ctx.dir, ts: new Date(base + sec * 1000).toISOString() });
                const lines = [];
                for (let i = 1; i <= TURNS; i++) {
                    lines.push(AC.userText(`question ${i}`, { ...o(i * 10), uuid: `u${i}` }));
                    lines.push(
                        AC.assistantText(`**Answer ${i}** says what was asked.\n\nIt has a second paragraph, so a few turns fill the view.`, {
                            ...o(i * 10 + 2),
                            uuid: `a${i}`,
                        })
                    );
                }
                ctx.transcript = AC.writeTranscript(ctx.dir, SESSION, lines);
                await h.ev(`(() => {
                    localStorage.removeItem("agent.chatmode");
                    localStorage.removeItem(${q(PINS_KEY)});
                    localStorage.setItem(${q(GRID_KEY)}, ${q(JSON.stringify(GRID_EMPTY))});
                    return true;
                })()`);
                if (!(await ahReload(h))) throw new Error("the page did not come back after the reload");
                await h.goto("agent");
                ctx.tab = await makeTab(h, ctx, { label: "pins source" });
                await AC.setRoster(h, roster(ctx));
                await AC.focusAgent(h, ctx.tab.tabId);
            } catch (e) {
                ctx.arrangeError = String(e?.message ?? e);
            }
            return ctx;
        },

        async assert(h, ctx) {
            const steps = [];
            const rec = (step, ok, detail) => steps.push({ step, ok: ok === true, detail: JSON.stringify(detail) });
            if (ctx.arrangeError != null) {
                rec("0. the fixture agent and its transcript", false, ctx.arrangeError);
                return steps;
            }
            const layer = `document.querySelector('[data-agent-chat="${ctx.tab.tabId}"]')`;
            const msg = (uuid) => `${layer}?.querySelector('[data-chat-record="${uuid}"]')`;
            const until = (expr, ms = WAIT_MS) => polishWaitFor(h, expr, ms);
            const click = (expr) => h.ev(`(() => { const el = ${expr}; el?.click(); return !!el; })()`);
            const hover = async (expr) => {
                const at = await h.ev(`(() => {
                    const el = ${expr};
                    if (!el) return null;
                    el.scrollIntoView({ block: "nearest" });
                    const b = el.getBoundingClientRect();
                    return { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) };
                })()`);
                if (at == null) return false;
                await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", ...at });
                await polishNap(400);
                return true;
            };
            const away = async () => {
                await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: 2, y: 2 });
                await h.ev(`(document.activeElement?.blur?.(), true)`);
                await polishNap(400);
            };
            // what the row under a message draws: its buttons by what they are, and how much of each the row shows (Copy, an
            // IconButton, rests at 0.7 of its own everywhere, which is left out)
            const row = (uuid) =>
                h.ev(`(() => {
                    const r = ${msg(uuid)}?.querySelector("[data-chat-copy]");
                    if (!r) return null;
                    const shown = (el) => {
                        let o = 1;
                        for (let p = el.parentElement; p && p !== r.parentElement; p = p.parentElement) o *= Number(getComputedStyle(p).opacity);
                        return Math.round(o * 100) / 100;
                    };
                    return [...r.querySelectorAll("button")].map((b) => ({
                        is: b.hasAttribute("data-chat-pin") ? "pin"
                            : b.hasAttribute("data-chat-more") ? "more"
                            : b.hasAttribute("data-chat-judge-reply") ? "judge"
                            : "copy",
                        shown: shown(b),
                        pressed: b.getAttribute("aria-pressed"),
                        x: Math.round(b.getBoundingClientRect().x),
                    }));
                })()`);
            const menu = `[...document.querySelectorAll("[data-context-menu] [data-menu-item]")]`;
            const menuLabels = () => h.ev(`${menu}.map((m) => m.getAttribute("data-menu-item"))`);
            const pickMenu = (label) => click(`${menu}.find((m) => m.getAttribute("data-menu-item") === ${q(label)})`);
            const closeMenu = () =>
                AC.agentPage(h, `const C = await mod("app/store/contextmenu.ts"); C.closeContextMenu(); return true;`);
            // the band on screen last: one leaving is drawn beside the one arriving for a moment
            const chip = `[...(${layer}?.querySelectorAll("[data-chat-pins]") ?? [])].at(-1)`;
            const count = (n) => until(`${chip}?.getAttribute("data-chat-pins") === ${q(String(n))}`);
            const listed = () =>
                h.ev(`[...document.querySelectorAll("[data-pin-list] [data-pin-item]")].map((r) => [r.dataset.pinItem, r.textContent])`);

            try {
                await h.cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
                const last = TURNS;
                const loaded = await until(`!!${msg(`a${last}`)}`);
                const firstRead = await h.ev(`!${msg("u2")}`);
                await hover(msg(`a${last}`));
                const reply = await row(`a${last}`);
                await h.shot("cdp-shots/chat-pins-1-row.png");
                const kinds = (reply ?? []).map((b) => b.is).join();
                rec(
                    "1. under a reply the row is Copy, Pin, ⚖ and …, all shown on hover, nothing pinned and no count on the band",
                    loaded && firstRead && (kinds === "copy,pin,judge,more" || kinds === "copy,pin,more") &&
                        reply.every((b) => b.shown === 1) && reply[1].pressed === "false" && (await h.ev(`!${chip}`)),
                    { loaded, firstRead, reply }
                );

                await click(`${msg(`a${last}`)}?.querySelector("[data-chat-more]")`);
                await until(`${menu}.length > 0`, 4000);
                const labels = await menuLabels();
                // the pointer leaves for the menu: the row stays while its menu is open
                await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: 2, y: 2 });
                await polishNap(400);
                const held = await row(`a${last}`);
                await h.shot("cdp-shots/chat-pins-2-more.png");
                await closeMenu();
                rec(
                    "2. … holds Add to initiative…, Fork from here and Mark unread from here, and the row stays while it is open",
                    labels.join() === "Add to initiative…,Fork from here,Mark unread from here" && held?.every((b) => b.shown === 1),
                    { labels, held }
                );

                await hover(msg(`a${last}`));
                const before = await row(`a${last}`);
                await click(`${msg(`a${last}`)}?.querySelector("[data-chat-pin]")`);
                const one = await count(1);
                await away();
                const idle = await row(`a${last}`);
                await h.shot("cdp-shots/chat-pins-3-pinned.png");
                const pinOf = (r) => r?.find((b) => b.is === "pin");
                rec(
                    "3. Pin pins the reply: the band counts 1, and with the pointer away only the pin shows, where the button was",
                    one && pinOf(idle)?.pressed === "true" && pinOf(idle).shown === 1 && pinOf(idle).x === pinOf(before)?.x &&
                        idle.filter((b) => b.is !== "pin").every((b) => b.shown === 0),
                    { one, before, idle }
                );

                // your message, from its right-click menu
                await h.ev(`(() => {
                    const r = ${msg(`u${last}`)}.getBoundingClientRect();
                    ${msg(`u${last}`)}.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.x + r.width / 2, clientY: r.y + 8, button: 2 }));
                    return true;
                })()`);
                await until(`${menu}.length > 0`, 4000);
                const rightClick = await menuLabels();
                await pickMenu("Pin");
                const two = await count(2);
                rec("4. right-click on your message offers Pin, and it pins it too", rightClick.includes("Pin") && two, { rightClick, two });

                // one far up, which the lines read so far do not hold
                await AC.agentPage(
                    h,
                    `const P = await mod("app/view/agents/chatpinsstore.ts");
                    P.toggleChatPin(${q(SESSION)}, { uuid: "a3", who: "agent", text: "**Answer 3** says what was asked.", at: 1 });
                    return true;`
                );
                await count(3);
                await click(chip);
                await until(`document.querySelectorAll("[data-pin-list] [data-pin-item]").length === 3`, 4000);
                await polishNap(500);
                const rows = await listed();
                await h.shot("cdp-shots/chat-pins-5-list.png");
                rec(
                    "5. the count opens the list of pins in the order the messages were sent, each with who wrote it and one plain line",
                    q(rows) ===
                        q([
                            ["a3", "ClaudeAnswer 3 says what was asked."],
                            [`u${last}`, `Youquestion ${last}`],
                            [`a${last}`, `ClaudeAnswer ${last} says what was asked.`],
                        ]),
                    { rows }
                );

                await click(`document.querySelector('[data-pin-item="a3"]')`);
                const reached = await until(`!!${msg("a3")}`, 30000);
                await polishNap(1500);
                const at = await h.ev(`(() => {
                    const el = ${msg("a3")};
                    const band = [...${layer}.querySelectorAll("[data-pinned-prompt] > *")].at(-1);
                    if (!el) return null;
                    const r = el.getBoundingClientRect();
                    const b = band?.getBoundingClientRect();
                    // the count as the person sees it: what is drawn at its middle is the count, not what shoved it out
                    const c = ${chip}?.getBoundingClientRect();
                    const on = c && document.elementFromPoint(c.x + c.width / 2, c.y + c.height / 2);
                    return {
                        top: Math.round(r.top),
                        band: Math.round(b?.bottom ?? -1),
                        view: window.innerHeight,
                        countSeen: !!on?.closest("[data-chat-pins]"),
                    };
                })()`);
                await h.shot("cdp-shots/chat-pins-6-jump.png");
                rec(
                    "6. picking one the lines read so far do not hold reads back to it and brings its top under the band, the count still in sight",
                    reached && at != null && at.top >= at.band - 2 && at.top - at.band < 80 && at.countSeen,
                    { reached, at }
                );

                await click(chip);
                await until(`document.querySelectorAll("[data-pin-list] [data-pin-item]").length === 3`, 4000);
                await click(`document.querySelector('[data-pin-remove="a3"]')`);
                const fewer = await count(2);
                const still = (await listed()).map(([id]) => id);
                rec("7. × takes a pin out and leaves the list open on the rest", fewer && still.join() === `u${last},a${last}`, { fewer, still });

                if (!(await ahReload(h))) throw new Error("the page did not come back after the reload");
                await h.goto("agent");
                await AC.setRoster(h, roster(ctx));
                await AC.focusAgent(h, ctx.tab.tabId);
                const back = await count(2);
                rec("8. after a reload the pins are still there", back, { back });
            } catch (e) {
                rec("the steps ran to the end", false, String(e?.message ?? e));
            }
            return steps;
        },

        async teardown(h, ctx) {
            const step = async (what, fn) => {
                try {
                    await fn();
                } catch (e) {
                    console.error(`chat-pins teardown: ${what} failed: ${e?.message ?? e}`);
                }
            };
            await step("close the menu", () =>
                AC.agentPage(h, `const C = await mod("app/store/contextmenu.ts"); C.closeContextMenu(); return true;`)
            );
            await step("restore the roster", () => AC.restoreRoster(h));
            await step("close the fixture tab", () => closeTabs(h, ctx));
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
