// rail-pinned: the pinned agents stand in a block of their own at the top of the Agent rail, five at most (docs/superpowers/specs/
// 2026-12-08-gom-nhom-agent-design.md; frontend/app/view/agents/pinmodel.ts, pinstore.ts, agenttree.tsx PinnedHeader and the
// pinned block). The roster is a fixture the page holds (AC.setRoster), so nothing starts a process and nothing is written to
// ~/.claude: eight agents to pin (pin one … pin eight, the first pinned the oldest) and twenty-four that stay in the list, enough
// that the list below the block overflows and scrolls. A project of its own: arc-verify-pinned.
//
// The pins are written to `session:pins` on the workspace, through the app's own store (pinstore.ts setPinned) and through a row's
// menu (Pin to top). Step 3 pins the fourth and fifth from the menu and then looks at the menu of a sixth: its Pin to top is off,
// says 5 / 5 and, hovered, the line that names the oldest pin to drop. Step 4 goes over the cap the way a profile from before the
// cap shipped is over it: setPinned never refuses (the cap is the menu's), so pinning the last three puts eight rows in the block.
//
// By work groups agents with a small-model call, which this fixture must never make: the page's RpcApi.AgentGroupCommand is replaced
// by an answer that files nothing (as scenarios-rail-blocks.mjs and boards-fixtures.mjs replace theirs). verify.mjs pins every
// scenario to By project and reloads: arrange sets `agent.tree.mode` to By work itself and reloads, and teardown puts each key back,
// restores the workspace's pins and reloads onto the live roster.

import { agentPage, restoreRoster, setRoster } from "./agent-page-fixtures.mjs";
import { waitDrawn } from "./drawn.mjs";

const NAME = "rail-pinned";
const PROJECT = "arc-verify-pinned";
const WAIT_MS = 15_000;
// the spring the pinned block opens on and a row moves on is over well before this
const SETTLE_MS = 700;
const q = JSON.stringify;
const shot = (h, step) => h.shot(`cdp-shots/${NAME}-${step}.png`);

// the keys the scenario changes, put back in teardown: the mode, the hand order of the items, the block order, the unread counts
const LS_KEYS = ["agent.tree.mode", "agent.tree.order", "agent.tree.blockorder", "agent.unread"];

const PINNABLE = ["one", "two", "three", "four", "five", "six", "seven", "eight"];
const LISTED = Array.from({ length: 24 }, (_, i) => String(i + 1).padStart(2, "0"));
const id = (name) => `fx-rp-${name}`;
const transcript = (name) => `C:/arc-verify/rail-pinned-${name}.jsonl`;

// the roster: the eight agents to pin first, then the ones that stay in the list
function roster(now) {
    const a = (name, task, state, extra = {}) => ({
        agent: "claude",
        model: "opus",
        task,
        state,
        project: PROJECT,
        id: id(name),
        name: task,
        transcriptPath: transcript(name),
        ...(state === "idle" ? { idleSince: now - 120_000 } : { activeMs: 90_000 }),
        ...extra,
    });
    return [
        ...PINNABLE.map((n) => a(n, `pin ${n}`, "idle")),
        ...LISTED.map((n, i) => a(`l${n}`, `listed ${n}`, i % 3 === 0 ? "working" : "idle")),
    ];
}

// ---- the page's side ----

// the grouping turn answers with no label: By work asks about every agent that has no block, and none may reach a model
const installGrouping = (h) =>
    agentPage(
        h,
        `const { RpcApi } = await mod("app/store/wshclientapi.ts");
        window.__railPinnedGroupCalls = 0;
        RpcApi.AgentGroupCommand = async () => {
            window.__railPinnedGroupCalls += 1;
            return { labels: {} };
        };
        return true;`
    );
const removeGrouping = (h) =>
    agentPage(
        h,
        `const { RpcApi } = await mod("app/store/wshclientapi.ts");
        delete RpcApi.AgentGroupCommand;
        delete window.__railPinnedGroupCalls;
        return true;`
    );
const readWorkspace = (h) =>
    agentPage(
        h,
        `const { atoms } = await mod("app/store/global-atoms.ts");
        const ws = globalStore.get(atoms.workspace);
        return { oid: ws?.oid ?? null, pins: ws?.meta?.["session:pins"] ?? null };`
    );
// pin or unpin through the app's own store: written whole to the workspace, so the caller waits for it to land
const setPinned = (h, name, on) =>
    agentPage(
        h,
        `const { setPinned } = await mod("app/view/agents/pinstore.ts");
        setPinned(${q(transcript(name))}, ${on});
        return true;`
    );
// how many live pins the store counts and the header's own text
const pinState = (h) =>
    h.ev(`(() => ({
        count: document.querySelector("[data-agent-pinned-count]")?.textContent?.replace(/\\s+/g, " ").trim() ?? null,
        rows: [...document.querySelectorAll("[data-agent-pinned-block] [data-agent-row]")].map((e) => e.getAttribute("data-agent-row")),
    }))()`);
const treeMode = (h) => agentPage(h, `const T = await mod("app/view/agents/treeviewstore.ts"); return globalStore.get(T.treeModeAtom);`);
const setTreeMode = (h, mode) =>
    agentPage(h, `const T = await mod("app/view/agents/treeviewstore.ts"); globalStore.set(T.treeModeAtom, ${q(mode)}); return true;`);

// ---- the pointer ----

const centerOf = (h, selector) =>
    h.ev(`(() => {
        const el = document.querySelector(${q(selector)});
        if (!el) return null;
        el.scrollIntoView({ block: "nearest" });
        const r = el.getBoundingClientRect();
        return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    })()`);
// a real click (press and release) at the element's centre, with the left or the right button
async function click(h, selector, button = "left") {
    const at = await centerOf(h, selector);
    if (at == null) return false;
    await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: at.x, y: at.y });
    for (const type of ["mousePressed", "mouseReleased"]) {
        await h.cdp("Input.dispatchMouseEvent", {
            type,
            x: at.x,
            y: at.y,
            button,
            buttons: type === "mousePressed" ? (button === "right" ? 2 : 1) : 0,
            clickCount: 1,
        });
    }
    return true;
}
const MENU = "[data-context-menu]";
const PIN_ITEM = `${MENU} [data-menu-item="Pin to top"]`;
const rowSel = (name) => `[data-agent-row="${id(name)}"]`;

export default function (kit) {
    const { polishWaitFor, polishNap, ahReload } = kit;

    return [
        {
            name: NAME,
            surface: "agent",
            async arrange(h) {
                const ctx = { now: Date.now(), prev: {}, installed: {} };
                // a throw past this point still returns ctx, so teardown undoes whatever was already set
                try {
                    for (const k of LS_KEYS) ctx.prev[k] = await h.ev(`localStorage.getItem(${q(k)})`);
                    // verify.mjs pinned By project: this scenario is By work's, so it sets the mode itself and reloads
                    await h.ev(`localStorage.setItem("agent.tree.mode", ${q(JSON.stringify("work"))}); localStorage.removeItem("agent.tree.order"); localStorage.removeItem("agent.tree.blockorder"); localStorage.removeItem("agent.unread");`);
                    ctx.installed.keys = true;
                    if (!(await ahReload(h))) throw new Error("the page did not come back after the reload");
                    await h.goto("agent");
                    ctx.workspace = await readWorkspace(h);
                    await installGrouping(h);
                    ctx.installed.grouping = true;
                    await setRoster(h, roster(ctx.now));
                    ctx.installed.roster = true;
                    // the first three pins, one at a time so each is stamped after the one before it (the first is the oldest)
                    for (const [i, name] of PINNABLE.slice(0, 3).entries()) {
                        await setPinned(h, name, true);
                        const landed = await polishWaitFor(
                            h,
                            `document.querySelectorAll("[data-agent-pinned-block] [data-agent-row]").length === ${i + 1}`,
                            WAIT_MS
                        );
                        if (!landed) throw new Error(`pin ${name} did not reach the pinned block`);
                        await polishNap(50);
                    }
                    await polishNap(SETTLE_MS);
                } catch (e) {
                    ctx.arrangeError = String(e?.message ?? e);
                }
                return ctx;
            },
            async assert(h, ctx) {
                const steps = [];
                const rec = (step, ok, detail) => steps.push({ step, ok: ok === true, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
                if (ctx.arrangeError != null) {
                    rec("arrange the fixture roster and three pinned agents in By work", false, ctx.arrangeError);
                    return steps;
                }
                const until = (expr, ms = WAIT_MS) => polishWaitFor(h, expr, ms);
                // the pinned block's geometry and look, against the rail and the list below it
                const GEOMETRY = `(() => {
                    const tree = document.querySelector("[data-agent-tree]");
                    const block = document.querySelector("[data-agent-pinned-block]");
                    const scroller = document.querySelector("[data-agent-pinned-scroll]");
                    const header = document.querySelector("[data-agent-pinned-header]");
                    const list = document.querySelector("[data-agent-scroll]");
                    if (!tree || !block || !scroller || !header || !list) return null;
                    const t = tree.getBoundingClientRect();
                    const b = block.getBoundingClientRect();
                    const bs = getComputedStyle(block);
                    const ts = getComputedStyle(tree);
                    const clear = (c) => c === "transparent" || c === "rgba(0, 0, 0, 0)";
                    return {
                        listHoldsBlock: list.contains(block),
                        blockFirst: !!(block.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING),
                        top: Math.round(b.top - t.top),
                        height: Math.round(b.height),
                        rail: Math.round(t.height),
                        bg: bs.backgroundColor,
                        railBg: ts.backgroundColor,
                        ownBg: !clear(bs.backgroundColor) && bs.backgroundColor !== ts.backgroundColor,
                        ruleStyle: bs.borderBottomStyle,
                        ruleWidth: parseFloat(bs.borderBottomWidth),
                        listScrolls: list.scrollHeight > list.clientHeight,
                        listTop: list.scrollTop,
                        pinnedScrolls: scroller.scrollHeight > scroller.clientHeight,
                        pinnedTop: scroller.scrollTop,
                        headerAtTop: Math.round(header.getBoundingClientRect().top - scroller.getBoundingClientRect().top),
                    };
                })()`;
                try {
                    // 1. the block stands at the top with its own background and a rule under it, and the list scrolls under it, not it
                    // the block eases open on a spring and its rows enter, both run by JS frames, so geometry read straight after the
                    // arrange can catch them mid-way. Two reads a nap apart can agree when the off-screen window drew no frame between
                    // them (docs/superpowers/specs/2026-12-19-agent-rail-scenario-flakes-design.md, Decision 2): wait for drawn frames
                    // instead (drawn.mjs), until the block's top and height and each row's top and bottom are the same on the last
                    // frames. A state that never settles still reads after DRAWN_MAX_MS, and drawn1.settled says which it was
                    const drawn1 = await waitDrawn(
                        h,
                        `document.querySelector("[data-agent-pinned-block]")`,
                        `(() => {
                            const block = document.querySelector("[data-agent-pinned-block]");
                            if (!block) return null;
                            const r = block.getBoundingClientRect();
                            return [
                                r.top,
                                r.height,
                                ...[...block.querySelectorAll("[data-agent-row]")].map((e) => {
                                    const b = e.getBoundingClientRect();
                                    return [b.top, b.bottom];
                                }),
                            ];
                        })()`
                    );
                    const g1 = await h.ev(GEOMETRY);
                    await shot(h, "1-pinned-block");
                    await h.ev(`(() => { const l = document.querySelector("[data-agent-scroll]"); l.scrollTop = l.scrollHeight; return l.scrollTop; })()`);
                    await polishNap(250);
                    const g1b = await h.ev(GEOMETRY);
                    const pinnedStill = await h.ev(`(() => {
                        const tree = document.querySelector("[data-agent-tree]").getBoundingClientRect();
                        return [...document.querySelectorAll("[data-agent-pinned-block] [data-agent-row]")].map((e) => {
                            const r = e.getBoundingClientRect();
                            return r.top >= tree.top && r.bottom <= tree.bottom;
                        });
                    })()`);
                    await shot(h, "1b-list-scrolled");
                    await h.ev(`document.querySelector("[data-agent-scroll]").scrollTop = 0`);
                    rec(
                        "1. The pinned block stands at the top of the rail with its own background and a rule under it, outside the list's scroll area; the list scrolls under it and the block stays where it is, its rows in view",
                        g1 != null &&
                            g1b != null &&
                            !g1.listHoldsBlock &&
                            g1.blockFirst &&
                            g1.top >= 0 &&
                            g1.top <= 8 &&
                            g1.ownBg &&
                            // a 1px border snaps to whole device pixels, so at a fractional scale it reads 0.8px: a solid line of 0.5-1px
                            // (as scenarios-kael1125-label.mjs reads its chip's border)
                            g1.ruleStyle === "solid" &&
                            g1.ruleWidth > 0.5 &&
                            g1.ruleWidth <= 1 &&
                            g1.listScrolls &&
                            g1b.listTop > 0 &&
                            g1b.top === g1.top &&
                            pinnedStill.length === 3 &&
                            pinnedStill.every(Boolean),
                        { drawn1, g1, listTopAfter: g1b?.listTop, topAfter: g1b?.top, pinnedStill }
                    );

                    // 2. its header reads 3 / 5
                    const s2 = await pinState(h);
                    const title2 = await h.ev(`(document.querySelector("[data-agent-pinned-header]")?.textContent ?? "").replace(/\\s+/g, " ").trim()`);
                    rec(
                        "2. The pinned block's header reads `3 / 5` for three pinned agents, and the block holds exactly those three rows",
                        s2.count === "3 / 5" && /Pinned/.test(title2) && s2.rows.length === 3 && PINNABLE.slice(0, 3).every((n) => s2.rows.includes(id(n))),
                        { s2, title2 }
                    );

                    // 3. the fourth and fifth pins go through the row's menu; the sixth is refused with the line that names the oldest pin
                    const pinViaMenu = async (name, want) => {
                        const opened = await click(h, rowSel(name), "right");
                        const item = opened && (await until(`!!document.querySelector('${PIN_ITEM}')`, 5000));
                        const enabled = item && (await h.ev(`document.querySelector('${PIN_ITEM}')?.getAttribute("aria-disabled") !== "true"`));
                        const pressed = enabled && (await click(h, PIN_ITEM));
                        const landed = pressed && (await until(`document.querySelectorAll("[data-agent-pinned-block] [data-agent-row]").length === ${want}`, 8000));
                        return { opened, item, enabled, pressed, landed };
                    };
                    const fourth = await pinViaMenu("four", 4);
                    const fifth = await pinViaMenu("five", 5);
                    await polishNap(SETTLE_MS);
                    const s3 = await pinState(h);
                    const sixthOpened = await click(h, rowSel("l01"), "right");
                    const sixthItem = sixthOpened && (await until(`!!document.querySelector('${PIN_ITEM}')`, 5000));
                    const sixth = await h.ev(`(() => {
                        const el = document.querySelector('${PIN_ITEM}');
                        return el == null ? null : {
                            disabled: el.getAttribute("aria-disabled") === "true",
                            hint: (el.textContent ?? "").replace(/\\s+/g, " ").trim(),
                            line: el.getAttribute("title"),
                        };
                    })()`);
                    await shot(h, "3-sixth-refused");
                    // a press on the off item does nothing: the block stays at five and the menu stays open until Escape
                    if (sixth != null) await click(h, PIN_ITEM);
                    await polishNap(300);
                    if (await h.ev(`!!document.querySelector("${MENU}")`)) {
                        await h.cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
                        await h.cdp("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
                        await until(`!document.querySelector("${MENU}")`, 3000);
                    }
                    const s3b = await pinState(h);
                    rec(
                        "3. Pin to top works from a row's menu up to five; for a sixth agent the item is off, reads `5 / 5` and its line names the oldest pin to drop (pin one); pressing it pins nothing and the block still shows five rows",
                        fourth.landed &&
                            fifth.landed &&
                            s3.count === "5 / 5" &&
                            s3.rows.length === 5 &&
                            sixthItem &&
                            sixth != null &&
                            sixth.disabled &&
                            /5 \/ 5/.test(sixth.hint) &&
                            /Pin limit is 5/.test(sixth.line ?? "") &&
                            /pin one/.test(sixth.line ?? "") &&
                            /oldest pin/.test(sixth.line ?? "") &&
                            s3b.count === "5 / 5" &&
                            s3b.rows.length === 5 &&
                            !s3b.rows.includes(id("l01")),
                        { fourth, fifth, s3, sixth, s3b }
                    );

                    // 4. eight pinned rows (a profile that was over the cap before it shipped keeps every pin): the block stops at a third
                    //    of the rail and scrolls inside itself, its header staying at the block's top
                    for (const [i, name] of PINNABLE.slice(5).entries()) {
                        await setPinned(h, name, true);
                        await until(`document.querySelectorAll("[data-agent-pinned-block] [data-agent-row]").length === ${6 + i}`, WAIT_MS);
                        await polishNap(50);
                    }
                    await polishNap(SETTLE_MS);
                    const s4 = await pinState(h);
                    const g4 = await h.ev(GEOMETRY);
                    await shot(h, "4-eight-pinned");
                    await h.ev(`(() => { const s = document.querySelector("[data-agent-pinned-scroll]"); s.scrollTop = s.scrollHeight; return s.scrollTop; })()`);
                    await polishNap(250);
                    const g4b = await h.ev(GEOMETRY);
                    await shot(h, "4b-pinned-scrolled");
                    await h.ev(`document.querySelector("[data-agent-pinned-scroll]").scrollTop = 0`);
                    rec(
                        "4. With eight rows pinned (header `8 / 5`) the block stops at a third of the rail's height and scrolls inside itself: the list below does not move, the block stays at the top and its header stays at the block's top",
                        s4.count === "8 / 5" &&
                            s4.rows.length === 8 &&
                            g4 != null &&
                            g4b != null &&
                            g4.height <= Math.floor(g4.rail / 3) + 1 &&
                            g4.height >= Math.floor(g4.rail * 0.3) &&
                            g4.pinnedScrolls &&
                            g4b.pinnedTop > 0 &&
                            g4b.listTop === g4.listTop &&
                            g4b.top === g4.top &&
                            g4b.height === g4.height &&
                            g4b.headerAtTop === 0,
                        { s4, rail: g4?.rail, height: g4?.height, pinnedScrolls: g4?.pinnedScrolls, pinnedTopAfter: g4b?.pinnedTop, listTop: [g4?.listTop, g4b?.listTop], headerAtTop: g4b?.headerAtTop }
                    );

                    // 5. By project draws no pinned block and keeps one scroll area; the pinned agents are at the top of their folder
                    await setTreeMode(h, "project");
                    const project5 = await until(
                        `document.querySelector("[data-agent-active-rows]")?.getAttribute("data-tree-mode") === "project" && !document.querySelector("[data-agent-pinned-block]")`,
                        8000
                    );
                    await polishNap(SETTLE_MS);
                    const s5 = await h.ev(`(() => {
                        const folder = document.querySelector('[data-agent-folder="${PROJECT}"]');
                        const marks = [...document.querySelectorAll("[data-agent-pinned]")].length;
                        const first = document.querySelector("[data-agent-active-rows] [data-agent-row]")?.getAttribute("data-agent-row") ?? null;
                        return {
                            mode: document.querySelector("[data-agent-active-rows]")?.getAttribute("data-tree-mode") ?? null,
                            block: document.querySelector("[data-agent-pinned-block]") != null,
                            pinnedScroll: document.querySelector("[data-agent-pinned-scroll]") != null,
                            header: document.querySelector("[data-agent-pinned-header]") != null,
                            scrollAreas: document.querySelectorAll("[data-agent-tree] [data-agent-scroll]").length,
                            folder: folder != null,
                            marks,
                            first,
                        };
                    })()`);
                    await shot(h, "5-by-project");
                    rec(
                        "5. By project draws no pinned block (no header, no second scroll area): the rail keeps its one scroll area, and the pinned agents carry their pin mark in their folder",
                        project5 &&
                            s5.mode === "project" &&
                            !s5.block &&
                            !s5.pinnedScroll &&
                            !s5.header &&
                            s5.scrollAreas === 1 &&
                            s5.folder &&
                            s5.marks >= 5,
                        s5
                    );
                    // back on By work: the block returns, so the page is as the scenario found it for teardown
                    await setTreeMode(h, "work");
                    const back = await until(`!!document.querySelector("[data-agent-pinned-block]")`, 8000);
                    if (!back) rec("the pinned block returned on By work after By project", false, await treeMode(h));
                } catch (e) {
                    rec("the scenario ran to its end", false, String(e?.message ?? e));
                }
                return steps;
            },
            // best-effort, so one failed undo does not strand the rest
            async teardown(h, ctx) {
                const step = async (what, fn) => {
                    try {
                        await fn();
                    } catch (e) {
                        console.error(`${NAME} teardown: ${what} failed: ${e?.message ?? e}`);
                    }
                };
                // an Escape with no menu open would leave the Agent surface, so only a menu that is open is closed
                await step("close an open menu", async () => {
                    if (await h.ev(`!!document.querySelector("${MENU}")`)) {
                        await h.cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
                        await h.cdp("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
                    }
                });
                if (ctx.installed?.roster) await step("restore the roster", () => restoreRoster(h));
                if (ctx.installed?.grouping) await step("take the grouping stand-in out", () => removeGrouping(h));
                if (ctx.workspace?.oid != null) {
                    await step("put the workspace's pins back", () =>
                        h.rpc("setmeta", { oref: `workspace:${ctx.workspace.oid}`, meta: { "session:pins": ctx.workspace.pins } })
                    );
                }
                if (ctx.installed?.keys) {
                    await step("restore the saved keys", async () => {
                        for (const k of LS_KEYS) {
                            const prev = ctx.prev?.[k];
                            await h.ev(prev == null ? `localStorage.removeItem(${q(k)})` : `localStorage.setItem(${q(k)}, ${q(prev)})`);
                        }
                    });
                }
                await step("reload onto the live roster", () => ahReload(h));
                await step("go home", () => h.goto("cockpit"));
            },
        },
    ];
}
