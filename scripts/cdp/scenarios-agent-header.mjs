// agent-header-redesign: one agent's header as one row in the window's top bar, its ⋯ menu, and every case of the boards
// (docs/superpowers/specs/2026-12-17-agent-header-compact-design.md; frontend/app/view/agents/agentheader.tsx,
// agentheadermenu.ts, headermodel.ts, barheader.ts, cockpit/app-bar.tsx). One shot a step, and each step's text starts with
// the name of its board or case: Head, Main, Main-menu, Menu-submenus, Menus-working, Menus-idle, Menus-worker, Rail, Small,
// Split, Cell, States-asking / -ship / -done / -review / -asleep / -lead / -failed / -failed-narrow (its second shot
// States-failed-cell) / -queued, then Main-long-project,
// Menus-run, Menus-ended, Menus-held, Link, Views, Rail-folded, Rail-overview, Width-1 to Width-5 and Width-back, Safeguard,
// Right-click, Type, Away, Line, Lights and Settings.
// The roster is the `agent-header` cockpit fixture (scripts/cockpit-fixtures/scenarios.mjs), set straight into the page's
// dev mock roster atom, so no agent launches and no file is written. What it links to is real where the header reads it
// from wavesrv: a channel on a temp dir with deferred orchestrator runs (the lead's, one more the plain session started and
// one the busy agent started), two initiatives, and a temp design folder for the canvas agent. The worker's run, the finished
// worker's run and the dag naming their tasks are seeded in the page's object cache only (the engine never sees them), and
// the worker's queued heavy command is set into the job queue atom.
// A step that needs a window of its own sets it in CSS px (the page's zoom taken out, as app-bar-narrow does) and puts the
// pinned viewport back, so no step leans on the one before it. The width steps give the header a fixed width, which its
// ResizeObserver reads as a narrower slot's.
// kit is scenarios.mjs's RT_KIT (waveService, polishWaitFor, polishNap).

import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AGENT_HEADER_ENDED_TASK, AGENT_HEADER_IDS as IDS, agentHeader } from "../cockpit-fixtures/scenarios.mjs";
import { waitDrawn } from "./drawn.mjs";

const NAME = "agent-header-redesign";
const WAIT_MS = 8_000;
const RPC = { timeout: 30_000 };
const INITIATIVE = "Submit the ASIACCS draft";
const BUSY_INITIATIVE = "Quiet hours for every channel";
const CANVAS_TOPIC = "verify-header";
const LONG_PROJECT = "mit-thesis-asiaccs-2027-camera-ready-revisions-and-rebuttal";
// the pinned viewport (verify.mjs VERIFY_VIEWPORT): what a step puts back
const BASE = { width: 1600, height: 950, deviceScaleFactor: 1, mobile: false };
// CSS px: the Main board's window (a wide bar, the header in it, from 1536), and the smallest window's (MAIN_MIN_SIZE)
const MAIN_PX = 1560;
const SMALL_PX = 1280;
// the nav rail's two widths and the Agent list's (barheader.ts), which the bar's left part is the sum of
const RAIL_PX = [56, 78];
const TREE_PX = 280;
// the shot of a step: its name, as the boards are
const shot = (h, step) => h.shot(`cdp-shots/${NAME}-${step}.png`);
// a computed 1px border as the window draws it: at a fractional display scale Chromium snaps it to whole device pixels, so it
// reads 0.909091px at 110% (acHairline in scenarios.mjs). "no border" stays a compare with "0px"
const hairline = (w) => {
    const n = parseFloat(w ?? "");
    return n > 0.5 && n <= 1;
};
// the reason the failed agent's header shows (the fixture's own, scenarios.mjs agentHeader)
const FAILED_REASON = "claude: command not found";

// the app's own module instances, and the app's one AgentsViewModel (as scenarios-agent-start-failed.mjs reads them)
const LIB = `
    const mod = async (path) => {
        // the url as loaded, ?t= stamp kept: a module Vite hot-updated before the page loaded is served stamped, and
        // importing it bare loads a second instance whose atoms the app never reads
        const names = performance.getEntriesByType("resource").map((e) => e.name);
        const bare = (n) => n.split("?")[0];
        const hit = names.filter((n) => bare(n).endsWith("/" + path)).pop();
        const base = names.map(bare).find((n) => n.endsWith("/app/store/jotaiStore.ts"));
        if (hit == null && base == null) throw new Error("no app module url for " + path);
        return import(hit ?? base.replace("app/store/jotaiStore.ts", path));
    };
    const { globalStore } = await mod("app/store/jotaiStore.ts");
    const WOS = await mod("app/store/wos.ts");
    const agentsModel = () => {
        const nav = document.querySelector("nav");
        const key = nav && Object.keys(nav).find((k) => k.startsWith("__reactFiber$"));
        for (let f = key ? nav[key] : null; f; f = f.return) {
            if (f.memoizedProps?.model?.pendingLaunchesAtom) return f.memoizedProps.model;
        }
        throw new Error("no AgentsViewModel above the nav rail");
    };
`;
const pageEval = (h, body) => h.ev(`(async () => { ${LIB} ${body} })()`);

const setRoster = (h, roster) =>
    pageEval(
        h,
        `const { devMockAgentsAtom } = await mod("app/view/agents/devmock.ts");
        globalStore.set(devMockAgentsAtom, ${JSON.stringify(roster)});
        return true;`
    );

// a run and its dag that only the page holds: what the worker's lineage reads
const seedObjects = (h, objs) =>
    pageEval(
        h,
        `for (const obj of ${JSON.stringify(objs)}) {
            const oref = WOS.makeORef(obj.otype, obj.oid);
            await WOS.loadAndPinWaveObject(oref).catch(() => null);
            WOS.setObjectValue(obj);
        }
        return true;`
    );

// a run the engine holds, with `patch` set in the page's object cache only (the engine never sees it); gives the object the page
// held, for putRun. The header reads a started run's status from that object (runoriginstore.ts useRunsStartedBy)
const patchRun = (h, runId, patch) =>
    pageEval(
        h,
        `const oref = WOS.makeORef("run", ${JSON.stringify(runId)});
        await WOS.loadAndPinWaveObject(oref).catch(() => null);
        const prev = WOS.getObjectValue(oref);
        if (prev == null) return null;
        WOS.setObjectValue({ ...prev, ...${JSON.stringify(patch)} });
        return prev;`
    );
const putRun = (h, run) => (run == null ? Promise.resolve(false) : seedObjects(h, [run]));

const setQueue = (h, data) =>
    pageEval(
        h,
        `const { jobQueueAtom } = await mod("app/cockpit/jobqueuestore.ts");
        const prev = globalStore.get(jobQueueAtom);
        globalStore.set(jobQueueAtom, ${JSON.stringify(data)});
        return prev;`
    );

// The person's own Claude quota, pinned to no reading. On a wide window the bar draws it beside New (usagemeters.tsx
// PlanUsage: "5h … 0% 59m  wk … 31%"), about 285px of the room the header's slot has, and what it draws is the account's that
// day (claudequota.ts polls GetClaudeQuotaCommand every 5 min into savedRateLimitsAtom; the header fixture has no reading). The
// steps here were written for the room without it (the wide row at MAIN_PX), so they are read with it pinned out; how the header
// fits in less room is Small and Width-1 to Width-5's. A mock RPC client answers the two quota commands with an empty answer
// (quotaUsage gives null for it, so a poll records nothing) and hands every other call to the client that was there before
// (installAppBarMock in scenarios.mjs); then the saved readings are emptied. Gives the readings the atom held. A reload drops
// the mock, and goto only clicks the nav, so the pin stands for the scenario.
const QUOTA_MOCK_KEY = "__arcHeaderQuotaMock";
const pinQuotaOut = (h) =>
    pageEval(
        h,
        `const { RpcApi } = await mod("app/store/wshclientapi.ts");
        const { savedRateLimitsAtom } = await mod("app/view/agents/ratelimitstore.ts");
        if (!RpcApi || typeof RpcApi.setMockRpcClient !== "function") throw new Error("no RpcApi.setMockRpcClient to answer the quota with");
        // a mock left by an earlier run keeps its own previous client; a second one is not stacked over it
        if (!window.${QUOTA_MOCK_KEY}) {
            const prev = RpcApi.mockClient ?? null;
            RpcApi.setMockRpcClient({
                mockWshRpcCall(client, command, data, opts) {
                    if (command === "getclaudequota" || command === "refreshclaudequota") return Promise.resolve({});
                    return prev ? prev.mockWshRpcCall(client, command, data, opts) : client.wshRpcCall(command, data, opts);
                },
                mockWshRpcStream(client, command, data, opts) {
                    return prev ? prev.mockWshRpcStream(client, command, data, opts) : client.wshRpcStream(command, data, opts);
                },
            });
            window.${QUOTA_MOCK_KEY} = { api: RpcApi, prev };
        }
        const held = globalStore.get(savedRateLimitsAtom);
        globalStore.set(savedRateLimitsAtom, {});
        return held;`
    );
// puts back the client that was there and the readings the atom held
const restoreQuota = (h, held) =>
    pageEval(
        h,
        `const { savedRateLimitsAtom } = await mod("app/view/agents/ratelimitstore.ts");
        const m = window.${QUOTA_MOCK_KEY};
        if (m) {
            m.api.setMockRpcClient(m.prev);
            delete window.${QUOTA_MOCK_KEY};
        }
        globalStore.set(savedRateLimitsAtom, ${JSON.stringify(held)});
        return true;`
    );

// Chat or Terminal for one agent (chatmodestore.ts), and the agent in focus on the Agent surface
const showRaw = (h, id, mode) =>
    pageEval(
        h,
        `const { setChatMode } = await mod("app/view/agents/chatmodestore.ts");
        const { showTerminal } = await mod("app/view/agents/agentcenter.ts");
        setChatMode(${JSON.stringify(id)}, ${JSON.stringify(mode)});
        const model = agentsModel();
        showTerminal();
        globalStore.set(model.focusIdAtom, ${JSON.stringify(id)});
        globalStore.set(model.surfaceAtom, "agent");
        return true;`
    );

// the agent header's button choices (headerbuttonsstore.ts): each button on or off, or null for the defaults
const setHeaderButtons = (h, value) =>
    pageEval(
        h,
        `const { headerButtonsAtom } = await mod("app/view/agents/headerbuttonsstore.ts");
        const { HEADER_BUTTONS, DEFAULT_HEADER_BUTTONS } = await mod("app/view/agents/headerbuttons.ts");
        const want = ${JSON.stringify(value)} ?? DEFAULT_HEADER_BUTTONS;
        for (const b of HEADER_BUTTONS) globalStore.set(headerButtonsAtom, b, want[b]);
        return true;`
    );

// the details rail open or folded; gives what it was
const setRail = (h, on) =>
    pageEval(
        h,
        `const { railVisibleAtom } = await mod("app/view/agents/railstore.ts");
        const prev = globalStore.get(railVisibleAtom);
        globalStore.set(railVisibleAtom, ${JSON.stringify(on)});
        return prev;`
    );

// the Agent list folded to its strip or open (boardsplitstore.ts); gives what it was
const setTreeFolded = (h, on) =>
    pageEval(
        h,
        `const { treeFoldedAtom } = await mod("app/view/boards/boardsplitstore.ts");
        const prev = globalStore.get(treeFoldedAtom);
        globalStore.set(treeFoldedAtom, ${JSON.stringify(on)});
        return prev;`
    );

const BAR = `document.querySelector("[data-app-bar]")`;
// the header in the bar's slot: in a split it is in a cell instead, so this one is null there
const HEADER = `document.querySelector("[data-bar-header-slot] [data-agent-header]")`;
const CELL_HEADER = `document.querySelector("[data-agent-header-in-cell]")`;
const flatText = `((el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim())`;

// the colour a token class draws: what the header's words are read against
const PROBE = `((cls, prop) => { const s = document.createElement("span"); s.className = cls; document.body.appendChild(s); const v = getComputedStyle(s)[prop]; s.remove(); return v; })`;

// the header as the steps read it. `root` is the expression of the header's element: the bar's by default, a cell's for Cell
const readHeader = (root = HEADER) => `(() => {
    const hd = ${root};
    if (!hd) return null;
    const flat = ${flatText};
    const q = (s) => hd.querySelector(s);
    const box = (el) => {
        const b = el?.getBoundingClientRect();
        return b ? { left: Math.round(b.left * 10) / 10, right: Math.round(b.right * 10) / 10, top: Math.round(b.top), bottom: Math.round(b.bottom), width: Math.round(b.width), height: Math.round(b.height) } : null;
    };
    const probe = ${PROBE};
    const views = [...hd.querySelectorAll("[data-view-option]")];
    const name = q("[data-header-name]");
    const title = q("[data-header-title]");
    const pill = q("[data-agent-state-pill]");
    const ctx = q("[data-header-model] [title^='context:']");
    const kids = title ? [...title.children].map((c) => c.hasAttribute("data-header-name") ? "name" : c.hasAttribute("data-agent-header-more") ? "more" : c.hasAttribute("data-header-lead") ? "lead" : "dot") : [];
    const colour = (el) => (el ? getComputedStyle(el).color : null);
    return {
        width: hd.getAttribute("data-header-width"),
        labels: hd.getAttribute("data-header-labels"),
        step: Number(hd.getAttribute("data-header-step")),
        name: flat(name),
        nameTitle: name?.getAttribute("title") ?? "",
        nameCut: name != null && name.scrollWidth > name.clientWidth,
        state: flat(pill),
        statePill: pill != null,
        stateText: flat(q("[data-header-state]")),
        stateColour: colour(pill),
        ctxColour: colour(ctx),
        muted: probe("text-muted", "color"),
        warning: probe("text-warning", "color"),
        error_: probe("text-error", "color"),
        error: q("[data-agent-start-error]") ? flat(q("[data-agent-start-error]")) : null,
        // the px drawn before the colon (none) and after it (the row's gap)
        colonGaps: q("[data-agent-state-colon]") && pill && q("[data-agent-start-error]") ? { before: box(q("[data-agent-state-colon]")).left - box(pill).right, after: box(q("[data-agent-start-error]")).left - box(q("[data-agent-state-colon]")).right } : null,
        errorTitle: q("[data-agent-start-error]")?.getAttribute("title") ?? null,
        errorCut: !!q("[data-agent-start-error]") && q("[data-agent-start-error]").scrollWidth > q("[data-agent-start-error]").clientWidth,
        // the name as wide as it would draw uncut (an element that clips keeps its text's width as its scrollWidth)
        nameNatural: name?.scrollWidth ?? 0,
        model: q("[data-header-model]") ? flat(q("[data-header-model]")) : null,
        safeguard: !!q("[data-header-safeguard] svg"),
        items: [...hd.querySelectorAll("[data-header-item]")].map((e) => e.getAttribute("data-header-item")),
        views: views.map((b) => b.getAttribute("data-view-option")),
        selected: views.filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => b.getAttribute("data-view-option")),
        viewWords: views.map((b) => (b.textContent ?? "").trim()),
        viewDisabled: views.filter((b) => b.disabled).map((b) => b.getAttribute("data-view-option")),
        asleepTerminal: !!q("[data-view-option=terminal][data-chat-view-asleep]"),
        more: !!q("[data-agent-header-more]"),
        linkable: q("[data-agent-header-more]")?.getAttribute("data-initiative-link") ?? null,
        split: !!q("[data-agent-split]"),
        float: !!q("[data-agent-header-float]"),
        fullscreen: !!q("button[title^='Fullscreen terminal'], button[title^='Exit fullscreen']"),
        lead: !!q("[data-header-lead]"),
        // line 2, the run link, the initiative chip, the runtime mark and a × in the bar: all gone
        oldLine: !!q("[data-header-location], [data-run-link], [data-initiative-link-open], [data-header-clusters], [data-header-name] span[title='Claude Code']"),
        cellX: !!q("[data-agent-cell-remove]"),
        // the agent a cell's header is for (null in the bar)
        cellOf: hd.getAttribute("data-agent-header-in-cell"),
        done: q("[data-agent-header-done]") ? flat(q("[data-agent-header-done]")) : null,
        ship: q("[data-agent-header-ship]") ? { kind: q("[data-agent-header-ship]").getAttribute("data-agent-header-ship"), text: flat(q("[data-agent-header-ship]")) } : null,
        review: q("[data-header-item=review]") ? { text: flat(q("[data-header-item=review]")), label: q("[data-header-item=review]").getAttribute("aria-label") } : null,
        layout: !!q("button[aria-label=Layout]"),
        handle: !!q("[title='Drag to rearrange']"),
        queued: /queued/i.test(flat(hd)),
        kids,
        hd: box(hd),
        titleBox: box(title),
        side: box(q("[data-header-side]")),
        nameBox: box(name),
        moreBox: box(q("[data-agent-header-more]")),
        xBox: box(q("[data-agent-cell-remove]")),
        switchBox: box(q("[role=group][aria-label^='Show ']")),
        stateBox: box(q("[data-header-state]")),
        overflow: hd.scrollWidth - hd.clientWidth,
        ground: getComputedStyle(hd).backgroundColor,
    };
})()`;

// what waitDrawn holds still on (it must not throw): the header's rect and its fit attributes, the geometry readHeader then
// reads. `root` is the expression of the header's element, as for readHeader; null while the header is not drawn
const stillHeader = (root = HEADER) => `(() => {
    const hd = ${root};
    if (hd == null) return null;
    const b = hd.getBoundingClientRect();
    const r = (n) => Math.round(n * 10) / 10;
    return [r(b.left), r(b.right), r(b.top), r(b.bottom), hd.getAttribute("data-header-step"), hd.getAttribute("data-header-width"), hd.getAttribute("data-header-labels")];
})()`;

// what the bar draws: its scene, grounds, the left part's width, the lines, and where the header's slot starts
const readBar = `(() => {
    const bar = ${BAR};
    if (!bar) return null;
    const probe = ${PROBE};
    const box = (el) => {
        const b = el?.getBoundingClientRect();
        return b ? { left: Math.round(b.left * 10) / 10, right: Math.round(b.right * 10) / 10, top: Math.round(b.top * 10) / 10, bottom: Math.round(b.bottom * 10) / 10, width: Math.round(b.width), height: Math.round(b.height * 10) / 10 } : null;
    };
    const left = bar.querySelector("[data-bar-left]");
    const slot = bar.querySelector("[data-bar-header-slot]");
    const nav = document.querySelector("nav[data-nav-rail]");
    const hd = slot?.querySelector("[data-agent-header]");
    const name = hd?.querySelector("[data-header-name]");
    const cs = (el) => (el ? getComputedStyle(el) : null);
    return {
        scene: bar.getAttribute("data-bar-scene"),
        header: bar.hasAttribute("data-bar-header"),
        drag: bar.getAttribute("data-tauri-drag-region"),
        ceiling: bar.hasAttribute("data-pet-ceiling"),
        barBox: box(bar),
        leftBox: box(left),
        slotBox: box(slot),
        navBox: box(nav),
        titleBox: box(hd?.querySelector("[data-header-title]")),
        nameBox: box(name),
        barBg: cs(bar)?.backgroundColor,
        leftBg: cs(left)?.backgroundColor,
        leftBorderRight: cs(left)?.borderRightWidth,
        barBorderBottom: cs(bar)?.borderBottomWidth,
        surface: probe("bg-surface", "backgroundColor"),
        background: probe("bg-background", "backgroundColor"),
        line: !!bar.querySelector("[data-bar-line]"),
        lineBox: box(bar.querySelector("[data-bar-line]")),
        ruleStart: !!bar.querySelector('[data-bar-rule="start"]'),
        ruleEnd: !!bar.querySelector('[data-bar-rule="end"]'),
        bars: document.querySelectorAll("[data-app-bar]").length,
        inner: window.innerWidth,
        slotKids: slot ? slot.childElementCount : null,
    };
})()`;

// a real click or move at the element's centre, so a menu opens where the pointer is and a submenu opens on hover
async function pointAt(h, selector) {
    return h.ev(`(() => {
        const r = document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect();
        return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
    })()`);
}
async function mouse(h, selector) {
    const at = await pointAt(h, selector);
    if (at == null) return false;
    await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: at.x, y: at.y });
    for (const type of ["mousePressed", "mouseReleased"]) {
        await h.cdp("Input.dispatchMouseEvent", { type, x: at.x, y: at.y, button: "left", clickCount: 1 });
    }
    return true;
}
async function hover(h, selector) {
    const at = await pointAt(h, selector);
    if (at == null) return false;
    await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: at.x - 6, y: at.y });
    await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: at.x, y: at.y });
    return true;
}
const key = (h, k, code, vk, text) =>
    h.cdp("Input.dispatchKeyEvent", { type: "keyDown", key: k, code, windowsVirtualKeyCode: vk, ...(text ? { text } : {}) }).then(() =>
        h.cdp("Input.dispatchKeyEvent", { type: "keyUp", key: k, code, windowsVirtualKeyCode: vk })
    );
const closeMenu = (h) => key(h, "Escape", "Escape", 27);

// the open menu: its top-level rows (the submenus are portaled into the menu's element), each submenu's rows and the headings
const readMenu = `(() => {
    const host = document.querySelector("[data-context-menu]");
    if (!host) return null;
    const info = (el) => ({
        label: el.getAttribute("data-menu-item"),
        kind: el.getAttribute("data-header-menu"),
        off: el.getAttribute("aria-disabled") === "true",
        text: (el.innerText ?? "").replace(/\\s+/g, " ").trim(),
        title: el.getAttribute("title") ?? "",
        danger: /(^|\\s)text-error/.test(el.className),
        sub: !!el.querySelector("svg.lucide-chevron-right"),
    });
    const inSub = (el) => el.closest("[data-context-submenu]") != null;
    const all = [...host.querySelectorAll("[data-menu-item]")];
    const heads = [...host.querySelectorAll("div")].filter((d) => d.children.length === 0 && /uppercase/.test(d.className) && !d.hasAttribute("data-menu-item")).map((d) => d.textContent.trim());
    return {
        top: all.filter((e) => !inSub(e)).map(info),
        subs: [...host.querySelectorAll("[data-context-submenu]")].map((p) => [...p.querySelectorAll("[data-menu-item]")].map(info)),
        heads,
        text: (host.innerText ?? "").replace(/\\s+/g, " ").trim(),
    };
})()`;
const kinds = (rows) => (rows ?? []).map((r) => r.kind);
const rowOf = (rows, kind) => (rows ?? []).find((r) => r.kind === kind) ?? null;

// the steps' width walk: the header given a fixed width (its slot is as wide as the bar lets it, so a fixed one stands in
// for a narrower window's), or null for the slot's own
const fixWidth = (h, px) =>
    h.ev(`(() => {
        const hd = ${HEADER};
        if (!hd) return false;
        hd.style.flex = ${px == null ? '""' : '"0 0 auto"'};
        hd.style.width = ${px == null ? '""' : JSON.stringify(px + "px")};
        return true;
    })()`);

export default function (kit) {
    const { polishWaitFor, polishNap, waveService } = kit;
    const wait = (h, expr, ms = WAIT_MS) => polishWaitFor(h, expr, ms);

    // the page's zoom, once: the override is in window px, the bar's breakpoints in CSS px
    const measureZoom = async (h) => {
        await h.cdp("Emulation.setDeviceMetricsOverride", BASE);
        await polishNap(300);
        const inner = await h.ev("window.innerWidth");
        return inner > 0 ? BASE.width / inner : 1;
    };
    // the scenario's own window is MAIN_PX wide (the Main board's); a step that wants another sets it, and puts MAIN_PX back.
    // The runner and teardown put the pinned viewport (BASE) back after the scenario
    const mainView = (h, ctx) => h.cdp("Emulation.setDeviceMetricsOverride", { ...BASE, width: Math.ceil(MAIN_PX * ctx.zoom) });
    const sized = async (h, ctx, css, fn, height = BASE.height) => {
        await h.cdp("Emulation.setDeviceMetricsOverride", { ...BASE, width: Math.ceil(css * ctx.zoom), height });
        await polishNap(450);
        // the viewport's resize event and the header's ResizeObserver come with drawn frames: the header is in the bar's slot or
        // in the active cell
        await waitDrawn(h, "document", stillHeader(`(${HEADER} ?? ${CELL_HEADER})`));
        try {
            return await fn();
        } finally {
            await mainView(h, ctx);
            await polishNap(300);
        }
    };

    // the fixture's blocks are not real ones, so a pane's controller start fails ("error getting block: not found") and
    // the header reads failed to start, which rightly wins over the fixture's state (as in scenarios.mjs's job-queue
    // tag). Every agent here but the failed one is about its fixture state: clear that refusal once the pane has tried
    const clearStartError = async (h, id) => {
        await pageEval(
            h,
            `const { getStartErrorAtom } = await mod("app/view/agents/agentcontrollerstore.ts");
            globalStore.set(getStartErrorAtom(${JSON.stringify(`fx-blk-${id.slice(3)}`)}), undefined);
            return true;`
        );
    };
    // The failed agent is the one whose refusal the header must show as the fixture has it, and the controller's start error
    // (agentcontrollerstore.ts) wins over the roster's `startError`: its pane's own "error getting block: not found" would
    // show instead. So the page is waited for that error to be raised (a later one would take the place of what is set),
    // and then the reason this step wants is set into the same atom, which the header reads
    const startErrorOf = (h, id) =>
        pageEval(
            h,
            `const { getStartErrorAtom } = await mod("app/view/agents/agentcontrollerstore.ts");
            return globalStore.get(getStartErrorAtom(${JSON.stringify(`fx-blk-${id.slice(3)}`)})) ?? null;`
        );
    const setStartError = (h, id, reason) =>
        pageEval(
            h,
            `const { getStartErrorAtom } = await mod("app/view/agents/agentcontrollerstore.ts");
            globalStore.set(getStartErrorAtom(${JSON.stringify(`fx-blk-${id.slice(3)}`)}), ${JSON.stringify(reason)});
            return true;`
        );
    const paneRaisedError = async (h, id, ms = 4000) => {
        for (let waited = 0; waited < ms; waited += 250) {
            if ((await startErrorOf(h, id)) != null) return true;
            await polishNap(250);
        }
        return false;
    };
    const show = async (h, id, mode = "chat") => {
        await showRaw(h, id, mode);
        if (id === IDS.failed || id.startsWith("ended:")) {
            return;
        }
        await wait(h, `!!${HEADER}?.querySelector("[data-agent-start-error]")`, 3000);
        await clearStartError(h, id);
        await wait(h, `!${HEADER}?.querySelector("[data-agent-start-error]")`, 3000);
    };
    const waitHeader = (h, name, extra = "true") =>
        wait(h, `(${HEADER}?.querySelector("[data-header-name]")?.textContent ?? "").includes(${JSON.stringify(name)}) && (${extra})`);
    const settle = async (h, root = HEADER) => {
        // the fit takes one step per drawn frame (a ResizeObserver): wait until the header's fit and width stop moving
        await waitDrawn(h, root, stillHeader(root));
        return h.ev(`${root}?.getAttribute("data-header-step") ?? null`);
    };
    const openMenu = async (h, via = "[data-bar-header-slot] [data-agent-header-more]") => {
        await mouse(h, via);
        // the menu's element, not a row: a first group with nothing but the project's name has no row at all
        await wait(h, `!!document.querySelector("[data-context-menu]")`, 3000);
        await polishNap(300);
        return h.ev(readMenu);
    };
    const openSub = async (h, kind) => {
        await hover(h, `[data-context-menu] [data-header-menu="${kind}"]`);
        await wait(h, `!!document.querySelector("[data-context-menu] [data-context-submenu] [data-menu-item]")`, 3000);
        await polishNap(250);
        return h.ev(readMenu);
    };
    const bye = async (h) => {
        await closeMenu(h);
        await wait(h, `!document.querySelector("[data-context-menu]")`, 3000);
    };
    // a mounted Spec or Plan review ask opens its dialog over whatever agent is focused (docreviewstore.ts): out of the way
    const dismissDialog = async (h) => {
        if (await h.ev(`!!document.querySelector("[role=dialog]")`)) {
            await closeMenu(h);
            await wait(h, `!document.querySelector("[role=dialog]")`, 3000);
        }
    };

    return [
        {
            name: NAME,
            surface: "agent",
            async arrange(h) {
                const ctx = { cwd: mkdtempSync(join(tmpdir(), "verify-agent-header-")), runIds: [], effortOids: [], tabIds: [] };
                try {
                    await h.goto("agent");
                    ctx.zoom = await measureZoom(h);
                    // the header leaves its model and context to the rail while its Overview is open (agentheader.tsx)
                    ctx.prevRail = await setRail(h, false);
                    ctx.prevFolded = await setTreeFolded(h, false);
                    await setHeaderButtons(h, null);
                    // the bar's quota is pinned out (pinQuotaOut): a header read beside it has 285px less than its steps were written for
                    ctx.prevQuota = await pinQuotaOut(h);
                    if (!(await wait(h, `!document.querySelector("[data-app-usage]")`))) {
                        // step 0 fails with this and nothing else runs: no fixture is made for a header that has the wrong room
                        ctx.arrangeError = "the bar still draws the Claude quota (data-app-usage) with the saved readings emptied and the quota commands answered with none, so the header would be read without the room its steps were written for";
                        return ctx;
                    }
                    const bootTab = String(await h.ev("window.TabRpcClient.routeId")).replace(/^tab:/, "");
                    const wslist = await h.rpc("workspacelist", null);
                    ctx.workspaceId = (wslist.find((w) => (w.workspacedata?.tabids ?? []).includes(bootTab)) ?? wslist[0]).workspacedata.oid;
                    const ch = await h.rpc("createchannel", { name: "verify-agent-header", projectpath: ctx.cwd });
                    ctx.channelId = ch.oid;
                    const mk = async (goal, origintabid) => {
                        const made = await h.rpc(
                            "createrun",
                            { channelid: ctx.channelId, workspaceid: ctx.workspaceId, goal, runtime: "claude", mode: "orchestrator", deferstart: true, origintabid },
                            RPC
                        );
                        ctx.runIds.push(made.run.id);
                        return made.run.id;
                    };
                    // two runs the plain session started: the lead's run, and one more; and one the busy agent started
                    ctx.leadRunId = await mk("Schedule runs", IDS.plain);
                    ctx.quietRunId = await mk("Quiet hours for notifications", IDS.plain);
                    ctx.busyRunId = await mk("Mute the weekend digest", IDS.busy);
                    const effort = await h.rpc("effortcreate", { title: INITIATIVE, project: "mit-thesis", chunks: [{ label: "Fix the figures" }] });
                    ctx.effortOids.push(effort.effortoid);
                    const busyEffort = await h.rpc("effortcreate", { title: BUSY_INITIATIVE, project: "mit-thesis", chunks: [{ label: "Mute rules" }, { label: "Digest" }, { label: "Settings page" }] });
                    ctx.effortOids.push(busyEffort.effortoid);
                    // the worker's run, a done task's worker's run, and the dag that names both tasks under the lead's run, in the page only
                    ctx.workerRunId = randomUUID();
                    ctx.endedRunId = randomUUID();
                    const dagId = randomUUID();
                    await seedObjects(h, [
                        {
                            otype: "dag",
                            oid: dagId,
                            version: 1,
                            runid: ctx.leadRunId,
                            status: "executing",
                            tasks: [
                                { id: "T3", label: "Write servicesmodel.ts", runid: ctx.workerRunId, state: "running" },
                                { id: AGENT_HEADER_ENDED_TASK, label: "Parse the ledger", runid: ctx.endedRunId, state: "done" },
                            ],
                        },
                        { otype: "run", oid: ctx.workerRunId, version: 1, id: ctx.workerRunId, goal: "T3", mode: "quick", status: "running", dagoref: dagId, workspaceid: ctx.workspaceId, projectpath: ctx.cwd, phases: [], createdts: Date.now() },
                        { otype: "run", oid: ctx.endedRunId, version: 1, id: ctx.endedRunId, goal: AGENT_HEADER_ENDED_TASK, mode: "quick", status: "done", dagoref: dagId, workspaceid: ctx.workspaceId, projectpath: ctx.cwd, phases: [], createdts: Date.now() },
                    ]);
                    // the canvas agent's design folder: one board, in a temp project the canvas poller reads
                    const project = join(ctx.cwd, ".superpowers", "design", CANVAS_TOPIC, "project");
                    mkdirSync(project, { recursive: true });
                    writeFileSync(join(project, "canvas.json"), JSON.stringify({ boards: { "Main.dc.html": { w: 1440 } }, order: ["Main.dc.html"] }));
                    writeFileSync(join(project, "Main.dc.html"), "<!doctype html><title>Main</title><p>Main board</p>");
                    ctx.canvasDir = project;
                    ctx.roster = agentHeader(Date.now(), { leadRunId: ctx.leadRunId, workerRunId: ctx.workerRunId, effortId: effort.effortoid, busyEffortId: busyEffort.effortoid, endedRunId: ctx.leadRunId });
                    ctx.prevQueue = await setQueue(h, {
                        slots: 1,
                        mode: "auto",
                        jobs: [{ id: "fx-hdr-job", name: "task build:backend", bytes: 3.1e9, position: 2, queuedts: Date.now(), blockid: "fx-blk-hdr-worker" }],
                    });
                    await setRoster(h, ctx.roster);
                    ctx.ready = await wait(h, `!!document.querySelector('[data-agent-row="${IDS.plain}"]')`);
                } catch (e) {
                    ctx.arrangeError = String(e?.message ?? e);
                }
                return ctx;
            },
            async assert(h, ctx) {
                const steps = [];
                const rec = (step, ok, detail) => steps.push({ step, ok: ok === true, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
                rec("0. the fixture roster, its runs, two initiatives and the canvas folder were made", ctx.arrangeError == null && ctx.ready === true, ctx.arrangeError ?? { ready: ctx.ready });
                if (ctx.arrangeError != null) return steps;
                const near = (a, b, d = 1.5) => a != null && b != null && Math.abs(a - b) <= d;

                // every board below is read in the 1560px window; a step that wants another sets it itself and puts this back
                await mainView(h, ctx);
                await polishNap(450);

                // Head. The header close up: the dot, the name and ⋯ at the left; at the right state · model · context as one
                // grey text, then the view switch (icons only, the selected one filled). No second line, no runtime mark, no ×
                await setRail(h, false);
                await show(h, IDS.chat, "chat");
                await waitHeader(h, "Fix table 4.2", `!!${HEADER}.querySelector("[data-header-model]")`);
                await polishNap(400);
                const head = await h.ev(readHeader());
                await shot(h, "Head");
                rec(
                    "Head. one row in the bar: dot, name, ⋯ at the left; at the right working · sonnet 4.5 · its context as one grey text, then the view switch with icons only (Chat selected, Terminal beside it); no second line, no runtime mark, no ×; the name's tooltip has the whole name and the runtime",
                    head != null &&
                        head.kids.join() === "dot,name,more" &&
                        head.state === "working" &&
                        /^sonnet 4\.5\s*·\s*\d+(\.\d+)?k$/.test((head.model ?? "").replace(/\s+/g, " ")) &&
                        head.views.join() === "chat,terminal" &&
                        head.selected.join() === "chat" &&
                        head.viewWords.every((t) => t === "") &&
                        !head.oldLine &&
                        !head.cellX &&
                        head.hd.height <= 38 &&
                        head.titleBox.right <= head.side.left &&
                        head.stateBox.right <= head.switchBox.left &&
                        head.nameTitle.includes("Fix table 4.2 and chapter 5 figures") &&
                        head.nameTitle.includes("Claude Code"),
                    head
                );

                // Main. 1560px: the header in the bar, the sidebar's ground under the bar's left part, the Chat's under the
                // rest, the header 20px after the sidebar's border, no line under the bar, Chat directly under it, and the
                // three view buttons (Split, Float, Fullscreen) off by default so the row stays as drawn
                const main = await h.ev(readBar);
                const chatTop = await h.ev(`document.querySelector('[data-agent-terminal="${IDS.chat}"]')?.getBoundingClientRect().top ?? null`);
                const mainHead = await h.ev(readHeader());
                await shot(h, "Main");
                const railPx = main?.navBox?.width;
                rec(
                    "Main. 1560px: the bar's left part is the nav rail plus the Agent list wide on the sidebar's ground with its right border, the rest is the Chat's ground, the header (dot, then name) starts 20px after the border, no line under the bar, Chat directly under it, and Split, Float and Fullscreen are not in the header",
                    main != null &&
                        main.scene === "sidebar" &&
                        main.header &&
                        main.bars === 1 &&
                        main.barBox.height === 38 &&
                        RAIL_PX.includes(railPx) &&
                        near(main.leftBox.width, railPx + TREE_PX) &&
                        main.leftBg === main.surface &&
                        hairline(main.leftBorderRight) &&
                        main.barBg === main.background &&
                        near(main.titleBox.left - main.leftBox.right, 20) &&
                        main.nameBox.left > main.titleBox.left &&
                        !main.line &&
                        main.barBorderBottom === "0px" &&
                        chatTop != null &&
                        near(chatTop, main.barBox.bottom, 2) &&
                        mainHead != null &&
                        !mainHead.split &&
                        !mainHead.float &&
                        !mainHead.fullscreen,
                    { main, chatTop, split: mainHead?.split, float: mainHead?.float, fullscreen: mainHead?.fullscreen }
                );

                // Main-menu. ⋯ opens the one menu, at most nine rows at its top level: the project's name as its heading, the
                // initiative with its progress, Interrupt turn while the turn runs, Split, Open a tool…, View, More, Close
                // the initiative's title loads in the background: reopen until the row names it
                let menu = await openMenu(h);
                for (let n = 0; n < 6 && menu != null && rowOf(menu.top, "initiative")?.label !== INITIATIVE; n++) {
                    await bye(h);
                    await polishNap(500);
                    menu = await openMenu(h);
                }
                await shot(h, "Main-menu");
                rec(
                    `Main-menu. ⋯ opens the menu: the heading is mit-thesis, the initiative reads "${INITIATIVE}" with 0/1, then Interrupt turn, Split, Open a tool…, View, More and Close, at most nine rows`,
                    menu != null &&
                        menu.heads[0] === "mit-thesis" &&
                        menu.top.length <= 9 &&
                        menu.top[0]?.kind === "initiative" &&
                        menu.top[0].label === INITIATIVE &&
                        /0\/1$/.test(menu.top[0].text) &&
                        ["interrupt", "split", "tool", "view", "more", "close"].every((k) => kinds(menu.top).includes(k)) &&
                        !kinds(menu.top).includes("ship") &&
                        menu.top.at(-1).kind === "close",
                    menu
                );

                // Menu-submenus. View: Fullscreen, Float window and Show details; More: Redraw terminal and the rest, Delete last
                // in red with "to trash". Split is the header's own list of agents to show beside this one
                const viewMenu = await openSub(h, "view");
                const viewRows = viewMenu?.subs?.[0] ?? [];
                await shot(h, "Menu-submenus-View");
                const moreMenu = await openSub(h, "more");
                const moreRows = moreMenu?.subs?.at(-1) ?? [];
                await shot(h, "Menu-submenus-More");
                const del = rowOf(moreRows, "delete");
                const splitMenu = await openSub(h, "split");
                const splitRows = splitMenu?.subs?.at(-1) ?? [];
                await bye(h);
                rec(
                    "Menu-submenus. View holds Fullscreen, Float window and Show details; More holds Redraw terminal and ends with Delete in red and \"to trash\"; Split lists the agents of the project (or says there are none)",
                    kinds(viewRows).join() === "fullscreen,float,details" &&
                        viewRows[1].label === "Float window" &&
                        /Show details$/.test(viewRows[2].label) &&
                        kinds(moreRows).includes("redraw") &&
                        (del == null || (del.danger && /to trash$/.test(del.text) && moreRows.at(-1).kind === "delete")) &&
                        splitRows.length > 0,
                    { viewRows, moreRows, splitRows: splitRows.map((r) => r.label) }
                );

                // Menus-working. A working agent with an initiative and a run: the heading, the initiative with 2/3 (here 0/3:
                // the chunks are made pending), the run with its status, then Interrupt turn, Fork, Split, Open a tool…, View,
                // More, then Close
                await show(h, IDS.busy, "chat");
                await waitHeader(h, "Quiet hours for notifications");
                await polishNap(400);
                let working = await openMenu(h);
                for (let n = 0; n < 6 && working != null && (rowOf(working.top, "run") == null || rowOf(working.top, "initiative")?.label !== BUSY_INITIATIVE); n++) {
                    // the run and the initiative's title load in the background: reopen until both are in the menu
                    await bye(h);
                    await polishNap(500);
                    working = await openMenu(h);
                }
                await shot(h, "Menus-working");
                const runRow = rowOf(working?.top, "run");
                await bye(h);
                rec(
                    `Menus-working. mit-thesis, then "${BUSY_INITIATIVE}" with 0/3, the run it started with its status, Interrupt turn, Split, Open a tool…, View, More and Close; no Ship`,
                    working != null &&
                        working.heads[0] === "mit-thesis" &&
                        working.top.length <= 9 &&
                        rowOf(working.top, "initiative")?.label === BUSY_INITIATIVE &&
                        /0\/3$/.test(rowOf(working.top, "initiative")?.text ?? "") &&
                        runRow != null &&
                        /^run [0-9a-f]{8}/.test(runRow.label) &&
                        runRow.text.length > runRow.label.length &&
                        kinds(working.top).filter((k) => ["interrupt", "split", "tool", "view", "more", "close"].includes(k)).length === 6 &&
                        !kinds(working.top).includes("ship"),
                    working
                );

                // Menus-idle. An idle agent with no initiative: "Link to an initiative…" (key i), then Ship (Alt+S) in Interrupt's
                // place, and Commit only in More. The repo read the header does is set to a dirty branch that is ahead
                const shipGit = { dirty: 2, ahead: 1, upstream: "origin/main" };
                const setShipGit = (id, git) =>
                    pageEval(
                        h,
                        `const { shipGitAtom } = await mod("app/view/agents/shipstore.ts");
                        const cur = globalStore.get(shipGitAtom);
                        const next = { ...cur };
                        if (${JSON.stringify(git)} == null) delete next[${JSON.stringify(id)}]; else next[${JSON.stringify(id)}] = ${JSON.stringify(git)};
                        globalStore.set(shipGitAtom, next);
                        return true;`
                    );
                await show(h, IDS.ship, "chat");
                await waitHeader(h, "Rewrite the evaluation chapter");
                // the header's own read of the repo (a fixture has none) lands after the first draw and clears what is set
                // before it: set it until the Ship button shows
                for (let n = 0; n < 6; n++) {
                    await setShipGit(IDS.ship, shipGit);
                    if (await wait(h, `!!${HEADER}?.querySelector("[data-agent-header-ship]")`, 1500)) break;
                }
                await polishNap(300);
                const shipHeader = await h.ev(readHeader());
                const idle = await openMenu(h);
                await shot(h, "Menus-idle");
                const idleMore = await openSub(h, "more");
                const idleMoreRows = idleMore?.subs?.at(-1) ?? [];
                await bye(h);
                rec(
                    'Menus-idle. no initiative: "Link to an initiative…" with its key, then Ship with its key where Interrupt turn would be (none), and Commit only in More',
                    idle != null &&
                        idle.top.length <= 9 &&
                        rowOf(idle.top, "link")?.label === "Link to an initiative…" &&
                        rowOf(idle.top, "link").text.length > rowOf(idle.top, "link").label.length &&
                        rowOf(idle.top, "ship")?.label === "Ship" &&
                        rowOf(idle.top, "ship").text.length > "Ship".length &&
                        !kinds(idle.top).includes("interrupt") &&
                        !kinds(idle.top).includes("initiative") &&
                        kinds(idleMoreRows).includes("commit") &&
                        shipHeader?.linkable === IDS.ship,
                    { idle, idleMoreRows, linkable: shipHeader?.linkable }
                );

                // Menus-worker. A run's worker: "Go to the lead" (the lead is open), no link row, no Ship, no Delete
                await show(h, IDS.worker, "terminal");
                await waitHeader(h, "T3 · Write servicesmodel.ts");
                await polishNap(400);
                const workerMenu = await openMenu(h);
                await shot(h, "Menus-worker");
                const workerMore = await openSub(h, "more");
                const workerMoreRows = workerMore?.subs?.at(-1) ?? [];
                await bye(h);
                rec(
                    'Menus-worker. "Go to the lead" on, and no link row, no Ship and no Delete',
                    workerMenu != null &&
                        rowOf(workerMenu.top, "lead")?.label === "Go to the lead" &&
                        rowOf(workerMenu.top, "lead").off === false &&
                        !kinds(workerMenu.top).includes("link") &&
                        !kinds(workerMenu.top).includes("ship") &&
                        !kinds(workerMoreRows).includes("delete"),
                    { top: workerMenu?.top, workerMoreRows }
                );

                // Rail. The details panel on the Changes tab starts under the bar, which keeps the Chat's ground over it, and
                // has a 1px line on its top only while a header is in the bar
                await show(h, IDS.chat, "chat");
                await waitHeader(h, "Fix table 4.2");
                await setRail(h, true);
                await wait(h, `!!document.querySelector('aside[aria-label="Agent details"] [data-rail-tab="changes"]')`);
                await h.ev(`document.querySelector('aside[aria-label="Agent details"] [data-rail-tab="changes"]')?.click()`);
                await polishNap(500);
                const railBar = await h.ev(readBar);
                const rail = await h.ev(`(() => {
                    const a = document.querySelector('aside[aria-label="Agent details"]');
                    const r = a?.getBoundingClientRect();
                    return a && { top: Math.round(r.top * 10) / 10, left: Math.round(r.left), width: Math.round(r.width), borderTop: getComputedStyle(a).borderTopWidth, borderLeft: getComputedStyle(a).borderLeftWidth, tab: a.querySelector('[role="tab"][aria-selected="true"]')?.getAttribute("data-rail-tab") ?? null };
                })()`);
                await shot(h, "Rail");
                rec(
                    "Rail. the Changes tab open: the panel starts at the bar's bottom with a 1px line on its top and its left border, and the bar keeps the Chat's ground and its header over it",
                    rail != null &&
                        rail.tab === "changes" &&
                        near(rail.top, railBar.barBox.bottom, 1.5) &&
                        hairline(rail.borderTop) &&
                        hairline(rail.borderLeft) &&
                        railBar.header &&
                        railBar.barBg === railBar.background &&
                        railBar.slotBox.right > rail.left,
                    { rail, bar: railBar.barBox, slot: railBar.slotBox, header: railBar.header, barBg: railBar.barBg, background: railBar.background }
                );

                // Rail-folded. The panel folded to its strip: the strip has the line on its top too
                await setRail(h, false);
                await wait(h, `document.querySelector('aside[aria-label="Agent details"]')?.getBoundingClientRect().width < 80`, 3000);
                await polishNap(400);
                const strip = await h.ev(`(() => {
                    const a = document.querySelector('aside[aria-label="Agent details"]');
                    const r = a?.getBoundingClientRect();
                    return a && { top: Math.round(r.top * 10) / 10, width: Math.round(r.width), borderTop: getComputedStyle(a).borderTopWidth };
                })()`);
                const stripBar = await h.ev(readBar);
                await shot(h, "Rail-folded");
                rec(
                    "Rail-folded. the folded strip is under the bar with the line on its top",
                    strip != null && strip.width < 80 && hairline(strip.borderTop) && near(strip.top, stripBar.barBox.bottom, 1.5) && stripBar.header,
                    { strip, bar: stripBar.barBox, header: stripBar.header }
                );

                // Rail-overview. With the Overview tab open the rail holds model and context, so the row leaves them; a session
                // the safeguards moved keeps its shield
                await setRail(h, true);
                await wait(h, `!!document.querySelector('aside[aria-label="Agent details"] [data-rail-tab="overview"]')`);
                await h.ev(`document.querySelector('aside[aria-label="Agent details"] [data-rail-tab="overview"]')?.click()`);
                await polishNap(500);
                const noModel = await h.ev(readHeader());
                const sw0 = { from: "claude-opus-5-5", to: "claude-opus-4-8", ts: Date.now() - 10 * 60_000 };
                await setRoster(h, ctx.roster.map((a) => (a.id === IDS.chat ? { ...a, model: "opus 4.8", safeguard: sw0 } : a)));
                await wait(h, `!!${HEADER}?.querySelector("[data-header-safeguard] svg")`, 4000);
                const moved0 = await h.ev(readHeader());
                await shot(h, "Rail-overview");
                await setRoster(h, ctx.roster);
                await setRail(h, false);
                rec(
                    "Rail-overview. with the Overview tab open the row names no model and no context; a session the safeguards moved keeps its shield and its model",
                    noModel != null && noModel.model == null && moved0 != null && moved0.safeguard === true && /^opus 4\.8/.test(moved0.model ?? ""),
                    { noModel: noModel?.model, moved: moved0?.model, shield: moved0?.safeguard }
                );

                // Small. 1280px, the Agent list folded: the bar is one piece on the Chat's ground, the project box, a thin rule,
                // then the header
                await show(h, IDS.chat, "chat");
                await waitHeader(h, "Fix table 4.2");
                await setTreeFolded(h, true);
                const small = await sized(h, ctx, SMALL_PX, async () => {
                    await wait(h, `${BAR}?.getAttribute("data-bar-scene") === "one-piece"`, 3000);
                    await polishNap(300);
                    const bar = await h.ev(readBar);
                    const head = await h.ev(readHeader());
                    await shot(h, "Small");
                    return { bar, head };
                });
                await setTreeFolded(h, false);
                rec(
                    "Small. 1280px, list folded: one piece on the Chat's ground, the thin rule before the header, no sidebar border, no line under the bar, and the row fits its part of the bar",
                    small.bar?.scene === "one-piece" &&
                        small.bar.header &&
                        small.bar.barBg === small.bar.background &&
                        small.bar.ruleStart &&
                        small.bar.ruleEnd &&
                        small.bar.leftBorderRight === "0px" &&
                        !small.bar.line &&
                        small.bar.barBorderBottom === "0px" &&
                        small.bar.slotBox.left >= small.bar.leftBox.right &&
                        small.head != null &&
                        small.head.overflow <= 1 &&
                        small.head.more &&
                        small.head.views.includes("chat"),
                    { bar: small.bar, head: small.head }
                );

                // Split. Two agents of one project: the headers go to the cells (the active one's is the full row), the bar's
                // middle is empty and a 1px line runs under the bar
                await show(h, IDS.chat, "chat");
                await waitHeader(h, "Fix table 4.2");
                const opened = await pageEval(
                    h,
                    `const { openInSplit } = await mod("app/view/agents/gridstore.ts");
                    return openInSplit(agentsModel(), ${JSON.stringify(IDS.plain)});`
                );
                await wait(h, `!!${CELL_HEADER}`, 6000);
                // both cells' panes tried to start on a block that is not there
                await clearStartError(h, IDS.chat);
                await clearStartError(h, IDS.plain);
                await polishNap(600);
                const splitBar = await h.ev(readBar);
                const splitCells = await h.ev(`(() => ({
                    inCell: [...document.querySelectorAll("[data-agent-header-in-cell]")].map((e) => e.getAttribute("data-agent-header-in-cell")),
                    bars: [...document.querySelectorAll("[data-agent-cell-bar]")].map((e) => e.getAttribute("data-agent-cell-bar")),
                }))()`);
                await shot(h, "Split");
                rec(
                    "Split. the header is in the active cell and the other cell keeps its small bar; the app bar has no header in it, the sidebar still runs to the top, and a 1px line runs under the bar from the sidebar's edge to the window's right",
                    opened === true &&
                        splitBar.scene === "sidebar" &&
                        !splitBar.header &&
                        splitBar.line &&
                        splitBar.lineBox.height === 1 &&
                        near(splitBar.lineBox.left, splitBar.leftBox.width, 1.5) &&
                        splitBar.slotKids === 0 &&
                        splitCells.inCell.length === 1 &&
                        splitCells.bars.length >= 1,
                    { opened, bar: splitBar, cells: splitCells }
                );

                // Cell. The active cell's header: one 36px row on the Chat's ground: the drag handle, dot, name; at the right the
                // same items, the Layout button, ⋯ and ×. × takes the cell out of the split
                const cell = await h.ev(readHeader(CELL_HEADER));
                const cellBg = await h.ev(`getComputedStyle(${CELL_HEADER}).backgroundColor`);
                const bgToken = await h.ev(`${PROBE}("bg-background", "backgroundColor")`);
                await shot(h, "Cell");
                rec(
                    "Cell. one 36px row on the Chat's ground: drag handle, dot, name; the switch, the Layout button, ⋯ and × at the right in that order, no ⋯ beside the name",
                    cell != null &&
                        cell.hd.height === 36 &&
                        cellBg === bgToken &&
                        cell.handle &&
                        // the drag handle and the dot both read as "dot" here: the title's first two spans, then the name
                        cell.kids.join() === "dot,dot,name" &&
                        cell.layout &&
                        cell.more &&
                        cell.cellX &&
                        cell.switchBox.right <= cell.moreBox.left &&
                        cell.moreBox.right <= cell.xBox.left &&
                        cell.nameBox.right <= cell.side.left &&
                        !cell.split &&
                        !cell.float &&
                        !cell.fullscreen,
                    cell
                );

                // Right-click. A right-click on the header opens the same menu as ⋯, in a cell too: Split comes with the cell's
                // header (the button is not in it)
                const cellMenu = await openMenu(h, "[data-agent-header-in-cell] [data-agent-header-more]");
                await bye(h);
                await h.ev(`(() => {
                    const hd = ${CELL_HEADER};
                    const r = hd.querySelector("[data-header-name]").getBoundingClientRect();
                    hd.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + 4, clientY: r.top + 4, button: 2 }));
                })()`);
                await wait(h, `!!document.querySelector("[data-context-menu] [data-menu-item]")`, 3000);
                const cellRight = await h.ev(readMenu);
                await bye(h);
                // out of the split: × on the cell takes it out
                await mouse(h, "[data-agent-header-in-cell] [data-agent-cell-remove]");
                const back = await wait(h, `!${CELL_HEADER} && !!${HEADER}`, 6000);
                await polishNap(400);
                // and the same pair for the bar's header
                const barMenu = await openMenu(h);
                await bye(h);
                await h.ev(`(() => {
                    const hd = ${HEADER};
                    const r = hd.querySelector("[data-header-name]").getBoundingClientRect();
                    hd.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + 4, clientY: r.top + 4, button: 2 }));
                })()`);
                await wait(h, `!!document.querySelector("[data-context-menu] [data-menu-item]")`, 3000);
                const barRight = await h.ev(readMenu);
                await shot(h, "Right-click");
                await bye(h);
                rec(
                    "Right-click. a right-click on the header opens the rows ⋯ opens, in the cell and in the bar; × on the cell takes it out of the split and the header is back in the bar",
                    cellMenu != null &&
                        cellRight != null &&
                        kinds(cellMenu.top).join() === kinds(cellRight.top).join() &&
                        kinds(cellMenu.top).includes("split") &&
                        back === true &&
                        barMenu != null &&
                        barRight != null &&
                        kinds(barMenu.top).join() === kinds(barRight.top).join(),
                    { cell: kinds(cellMenu?.top), cellRight: kinds(cellRight?.top), back, bar: kinds(barMenu?.top), barRight: kinds(barRight?.top) }
                );

                // States. One agent for each state of the board, the header's right side as the board draws it
                const state = async (id, name, extra = "true") => {
                    await show(h, id, "chat");
                    await waitHeader(h, name, extra);
                    await polishNap(350);
                    // the state word's colour is a 140 ms transition
                    await waitDrawn(h, HEADER);
                    return h.ev(readHeader());
                };

                const asking = await state(IDS.lead, "Schedule runs");
                await shot(h, "States-asking");
                rec(
                    "States-asking. the lead asking: its state word in the asking colour (the dot is the only other colour), model and context in grey, the lead's mark before its name",
                    asking != null && asking.stateColour === asking.warning && asking.stateColour !== asking.muted && asking.lead && asking.kids.join() === "dot,lead,name,more" && /^opus 4\.5/.test(asking.model ?? ""),
                    asking
                );

                const shipState = await state(IDS.ship, "Rewrite the evaluation chapter");
                for (let n = 0; n < 6 && shipState?.ship == null; n++) {
                    await setShipGit(IDS.ship, shipGit);
                    await wait(h, `!!${HEADER}?.querySelector("[data-agent-header-ship]")`, 1500);
                }
                const shipNow = await h.ev(readHeader());
                await shot(h, "States-ship");
                rec(
                    'States-ship. idle with git work left: the Ship button with its word, before the state, and the state word grey',
                    shipNow?.ship?.kind === "ship" && shipNow.ship.text === "Ship" && shipNow.items.includes("ship") && shipNow.stateColour === shipNow.muted && shipNow.state === "idle",
                    shipNow
                );

                const doneState = await state(IDS.done, "Update the changelog");
                await shot(h, "States-done");
                rec(
                    "States-done. its work done: ✓ Close with its word, before the state",
                    doneState?.done != null && /^Close\b/.test(doneState.done) && doneState.items.includes("done") && doneState.state === "idle",
                    doneState
                );

                await show(h, IDS.review, "chat");
                await waitHeader(h, "Write the header spec");
                await wait(h, `!!${HEADER}?.querySelector("[data-header-item=review]") || !!document.querySelector("[role=dialog]")`, 5000);
                await dismissDialog(h);
                await wait(h, `!!${HEADER}?.querySelector("[data-header-item=review]")`, 4000);
                await polishNap(300);
                const review = await h.ev(readHeader());
                await shot(h, "States-review");
                rec(
                    "States-review. asking a Spec review: the amber \"Spec review\" button opens the review, then the state",
                    review?.review != null && /^Spec review/.test(review.review.text) && review.review.label === "Spec review" && review.items[0] === "review",
                    review
                );

                const asleep = await state(IDS.asleep, "Plan the ASIACCS rebuttal");
                await shot(h, "States-asleep");
                rec(
                    'States-asleep. a sleeping agent reads "asleep", its context is shown when known, and Terminal in the switch is off',
                    asleep?.state === "asleep" && asleep.stateColour === asleep.muted && /\d+(\.\d+)?k$/.test(asleep.model ?? "") && asleep.asleepTerminal && asleep.viewDisabled.includes("terminal"),
                    asleep
                );

                // States-lead is the asking step's roster entry again, with its terminal: the mark before the name, and the run
                // is in ⋯, not in the row
                await show(h, IDS.lead, "terminal");
                await waitHeader(h, "Schedule runs");
                await polishNap(300);
                const leadHead = await h.ev(readHeader());
                const leadMenu = await openMenu(h);
                const leadRun = rowOf(leadMenu?.top ?? [], "run") ?? rowOf(leadMenu?.top ?? [], "menu") ?? (leadMenu?.top ?? []).find((r) => r.kind === "run");
                await shot(h, "States-lead");
                await bye(h);
                rec(
                    `States-lead. a run's lead: the Workflow mark before its name, no run link in the row, and its run as a row of ⋯ ("run ${ctx.leadRunId.slice(0, 8)}")`,
                    leadHead?.lead === true && !leadHead.oldLine && leadRun != null && leadRun.label === `run ${ctx.leadRunId.slice(0, 8)}` && leadRun.sub === true,
                    { lead: leadHead?.lead, oldLine: leadHead?.oldLine, rows: leadMenu?.top }
                );

                await show(h, IDS.failed, "terminal");
                await waitHeader(h, "Check secrets before push", `!!${HEADER}.querySelector("[data-agent-start-error]")`);
                // the pane's refusal of its made-up block wins over the roster's reason: wait for it, then set the fixture's
                const raised = await paneRaisedError(h, IDS.failed);
                await setStartError(h, IDS.failed, FAILED_REASON);
                await wait(h, `${flatText}(${HEADER}?.querySelector("[data-agent-start-error]")) === ${JSON.stringify(FAILED_REASON)}`, 4000);
                await polishNap(300);
                await waitDrawn(h, HEADER);
                const failed = await h.ev(readHeader());
                await shot(h, "States-failed");
                // "failed to start: <error>": the colon touches the word, and the gap is after it
                const colonFits = (r) => r?.colonGaps != null && Math.abs(r.colonGaps.before) <= 1 && r.colonGaps.after >= 3;
                rec(
                    'States-failed. "failed to start: claude: command not found" in red with nothing after it: no model, no runtime name and no view switch',
                    failed?.state === "failed to start" &&
                        failed.error === "claude: command not found" &&
                        failed.stateColour === failed.error_ &&
                        failed.model == null &&
                        failed.views.length === 0 &&
                        /^failed to start:\s*claude: command not found$/.test(failed.stateText) &&
                        colonFits(failed),
                    { raised, ...failed }
                );

                // States-failed-narrow. The same agent with a long reason, in a header 470px wide and then in a split cell about
                // 520px wide: the reason is cut with an ellipsis (its full text its title) and is what gives way, so "failed to
                // start", ⋯ and the cell's × stay inside the row and the name keeps min(120px, its whole width). The reason
                // is lengthened so it is cut at both widths whatever the font draws it at (a header only 13px short of it
                // would read no cut)
                const longError = "claude: command not found: it is on neither PATH nor ~/.claude/local, so install Claude Code and start this agent again";
                // set through the controller's start error, which the header reads over the roster's (see setStartError)
                await setStartError(h, IDS.failed, longError);
                await wait(h, `(${HEADER}?.querySelector("[data-agent-start-error]")?.textContent ?? "").includes("install Claude Code")`, 4000);
                await fixWidth(h, 470);
                await settle(h);
                const failedNarrow = await h.ev(readHeader());
                await shot(h, "States-failed-narrow");
                await fixWidth(h, null);
                // the row as it is read: nothing past its right edge, the word whole, the reason cut with its text as the title
                const failedFits = (r, inCell = false) =>
                    r != null &&
                    r.hd != null &&
                    r.state === "failed to start" &&
                    r.error != null &&
                    r.errorCut === true &&
                    colonFits(r) &&
                    r.errorTitle === r.error &&
                    r.moreBox != null &&
                    r.moreBox.right <= r.hd.right + 0.5 &&
                    r.nameBox.width >= Math.min(120, r.nameNatural) - 1 &&
                    r.titleBox.right <= r.side.left + 0.5 &&
                    // the cell is the failed agent's own, and its × comes after ⋯ and ends inside the row
                    (!inCell || (r.cellOf === IDS.failed && r.xBox != null && r.moreBox.right <= r.xBox.left && r.xBox.right <= r.hd.right + 0.5));
                // in a split cell: its partner is another arcterm agent (a split holds one project's)
                const cellOpened = await pageEval(
                    h,
                    `const { openInSplit } = await mod("app/view/agents/gridstore.ts");
                    return openInSplit(agentsModel(), ${JSON.stringify(IDS.lead)});`
                );
                await wait(h, `!!${CELL_HEADER}`, 6000);
                await clearStartError(h, IDS.lead);
                // opening the lead's cell focused it, and the focused cell is the one with the full header (CELL_HEADER): the
                // failed agent's cell takes the focus back, and its header is waited for before the window is sized and read
                await pageEval(h, `globalStore.set(agentsModel().focusIdAtom, ${JSON.stringify(IDS.failed)}); return true;`);
                const cellIsFailed = await wait(h, `${CELL_HEADER}?.getAttribute("data-agent-header-in-cell") === ${JSON.stringify(IDS.failed)}`, 6000);
                // its pane may have raised its refusal again on the way: the long reason is set once more, and shows in the cell
                await setStartError(h, IDS.failed, longError);
                await wait(h, `(${CELL_HEADER}?.querySelector("[data-agent-start-error]")?.textContent ?? "").includes("install Claude Code")`, 4000);
                await polishNap(600);
                // the window that gives the cell about 520px: two cells share the room, so it narrows by twice the difference
                const cellWide = (await h.ev(readHeader(CELL_HEADER)))?.hd?.width ?? 520;
                const failedCell = await sized(h, ctx, Math.max(SMALL_PX, MAIN_PX - 2 * (cellWide - 520)), async () => {
                    await settle(h, CELL_HEADER);
                    const r = await h.ev(readHeader(CELL_HEADER));
                    await shot(h, "States-failed-cell");
                    return r;
                });
                // × takes the cell out of the split: it is there to press, and the header is back in the bar
                await mouse(h, "[data-agent-header-in-cell] [data-agent-cell-remove]");
                const failedBack = await wait(h, `!${CELL_HEADER} && !!${HEADER}`, 6000);
                // the fixture's reason back, as the roster has it
                await setStartError(h, IDS.failed, FAILED_REASON);
                rec(
                    "States-failed-narrow. the failed agent with a long reason, in a 470px header and in a cell of about 520px: the reason is cut with an ellipsis and its text is the title, \"failed to start\" is whole, ⋯ (and the cell's ×, after ⋯) sit inside the row's right edge, and the name keeps min(120px, its whole width)",
                    failedFits(failedNarrow) &&
                        cellOpened === true &&
                        cellIsFailed === true &&
                        failedFits(failedCell, "cell") &&
                        failedBack === true,
                    { narrow: failedNarrow, cell: failedCell, cellOpened, cellIsFailed, cellWide, failedBack }
                );

                await show(h, IDS.worker, "terminal");
                await waitHeader(h, "T3 · Write servicesmodel.ts");
                await wait(h, `/queued/i.test(${HEADER}?.textContent ?? "")`, 4000);
                const queued = await h.ev(readHeader());
                await shot(h, "States-queued");
                rec(
                    "States-queued. a worker whose heavy command waits: the queue's place in the state's place (\"queued\"), the lead's mark of its task nowhere",
                    queued?.queued === true && queued.statePill === false && queued.name === "T3 · Write servicesmodel.ts",
                    queued
                );

                // Main-long-project. A project name too long for the left part ends with an ellipsis inside it, the two buttons
                // after it stay whole and the switcher's list still opens, unclipped
                await show(h, IDS.chat, "chat");
                await waitHeader(h, "Fix table 4.2");
                const prevFilter = await pageEval(
                    h,
                    `const model = agentsModel();
                    const prev = globalStore.get(model.projectFilterAtom);
                    globalStore.set(model.projectFilterAtom, ${JSON.stringify(LONG_PROJECT)});
                    return prev;`
                );
                await polishNap(500);
                const longBar = await h.ev(`(() => {
                    const bar = ${BAR};
                    const left = bar.querySelector("[data-bar-left]").getBoundingClientRect();
                    const trigger = bar.querySelector('[data-project-switcher="bar"]');
                    const label = trigger?.querySelector("span.truncate");
                    const split = bar.querySelector("[data-bar-split]");
                    const buttons = [...split.querySelectorAll("button")].map((b) => { const r = b.getBoundingClientRect(); return { w: Math.round(r.width), right: Math.round(r.right) }; });
                    return {
                        cut: label != null && label.scrollWidth > label.clientWidth,
                        leftRight: Math.round(left.right),
                        leftWidth: Math.round(left.width),
                        buttons,
                        label: label?.textContent ?? null,
                    };
                })()`);
                await mouse(h, '[data-app-bar] [data-project-switcher="bar"]');
                await wait(h, `!!document.querySelector("[data-project-switcher-list]")`, 3000);
                await polishNap(400);
                const longList = await h.ev(`(() => {
                    const l = document.querySelector("[data-project-switcher-list]");
                    const r = l?.getBoundingClientRect();
                    return l && { shown: l.getClientRects().length > 0, width: Math.round(r.width), bottom: Math.round(r.bottom), inside: Math.round(window.innerHeight) };
                })()`);
                await shot(h, "Main-long-project");
                await mouse(h, '[data-app-bar] [data-project-switcher="bar"]');
                await pageEval(h, `globalStore.set(agentsModel().projectFilterAtom, ${JSON.stringify(prevFilter)}); return true;`);
                rec(
                    "Main-long-project. a long project name is cut with an ellipsis inside the left part (its width unchanged), the two buttons after it stay whole inside it, and the switcher's list opens in full",
                    longBar != null &&
                        longBar.cut &&
                        longBar.leftWidth === main.leftBox.width &&
                        longBar.buttons.length >= 2 &&
                        longBar.buttons.every((b) => b.right <= longBar.leftRight && b.w >= 20) &&
                        longList?.shown === true &&
                        longList.width >= 280 &&
                        longList.bottom <= longList.inside,
                    { longBar, longList }
                );

                // Menus-run. The plain session's run menu: its sections as a submenu, "Close the finished run" and "Hide the
                // finished run" in it. A third run is cancelled (finished) with a working session still open in it, so Close asks
                // first, naming it; Escape cancels (the fixture's tabs are not real, so nothing is closed). Hide is for a finished
                // run among the shown ones, and the cancelled run is not one (startedRunsShown leaves it out while the session
                // has others, as the run chip does): the session's second run is failed in the page's own copy of it for the
                // step and put back after
                const LOGS = { id: "fx-hdr-logs", name: "logs worker", project: "mit-thesis", task: "Tidy the logs", state: "working", agent: "claude", model: "sonnet 4.5", activeMs: 60_000, blockId: "fx-blk-hdr-logs", previousInfo: [] };
                const CLOSE_ROW = "Close the finished run";
                const HIDE_ROW = "Hide the finished run";
                const logsRun = await h.rpc(
                    "createrun",
                    { channelid: ctx.channelId, workspaceid: ctx.workspaceId, goal: "Tidy the logs", runtime: "claude", mode: "orchestrator", deferstart: true, origintabid: IDS.plain },
                    RPC
                );
                ctx.runIds.push(logsRun.run.id);
                await h.rpc("cancelrun", { channelid: ctx.channelId, runid: logsRun.run.id }, RPC);
                const quietBefore = await patchRun(h, ctx.quietRunId, { status: "failed" });
                await setRoster(h, [...ctx.roster, { ...LOGS, runId: logsRun.run.id }]);
                await show(h, IDS.plain, "chat");
                await waitHeader(h, "Pull history and sync");
                // the submenu is built as it opens, from runs that load and change status in the background: reopen until it reads right
                const runSub = async (want) => {
                    const deadline = Date.now() + WAIT_MS;
                    for (;;) {
                        const m = await openMenu(h);
                        const sub = m != null && rowOf(m.top, "run") != null ? await openSub(h, "run") : null;
                        const rows = sub?.subs?.at(-1) ?? [];
                        if (want(rows) || Date.now() > deadline) return { menu: m, rows, sub };
                        await bye(h);
                        await polishNap(400);
                    }
                };
                const offered = await runSub((rows) => rows.some((r) => r.kind === "close-runs") && rows.some((r) => r.kind === "hide-runs"));
                await shot(h, "Menus-run");
                const pressed = await h.ev(`(() => {
                    const el = document.querySelector('[data-context-menu] [data-run-menu-close="finished"]');
                    el?.click();
                    return !!el;
                })()`);
                const asked = await wait(h, `[...document.querySelectorAll("[role=dialog]")].some((d) => d.textContent.includes("Close runs"))`);
                const dialog = await h.ev(`(() => {
                    const d = [...document.querySelectorAll("[role=dialog]")].find((x) => x.textContent.includes("Close runs"));
                    return d ? { text: d.textContent.replace(/\\s+/g, " ").trim(), buttons: [...d.querySelectorAll("button")].map((b) => b.textContent.trim()) } : null;
                })()`);
                await shot(h, "Menus-run-confirm");
                await closeMenu(h);
                const cancelled = await wait(h, `![...document.querySelectorAll("[role=dialog]")].some((d) => d.textContent.includes("Close runs"))`);
                await setRoster(h, ctx.roster);
                const after = await runSub((rows) => !rows.some((r) => r.kind === "close-runs"));
                await bye(h);
                await putRun(h, quietBefore);
                const heads = offered.sub?.subs?.at(-1)?.length ?? 0;
                rec(
                    `Menus-run. the run row is a submenu: its rows are the runs (the sections as headings), then "${CLOSE_ROW}" and "${HIDE_ROW}"; Close asks first, naming logs worker as working, with a "${CLOSE_ROW}" button (Escape cancels); with no session of it open Close is gone and Hide stays`,
                    offered.rows.some((r) => r.kind === "close-runs" && r.label === CLOSE_ROW) &&
                        offered.rows.some((r) => r.kind === "hide-runs" && r.label === HIDE_ROW) &&
                        offered.rows.filter((r) => r.kind === "run").length >= 2 &&
                        heads > 0 &&
                        pressed === true &&
                        asked === true &&
                        /logs worker is working/.test(dialog?.text ?? "") &&
                        (dialog?.buttons ?? []).some((b) => b.startsWith(CLOSE_ROW)) &&
                        cancelled === true &&
                        !after.rows.some((r) => r.kind === "close-runs") &&
                        after.rows.some((r) => r.kind === "hide-runs"),
                    { quietWas: quietBefore?.status ?? null, offered: offered.rows.map((r) => [r.kind, r.label]), pressed, asked, dialog, cancelled, after: after.rows.map((r) => [r.kind, r.label]) }
                );

                // Menus-ended. A done task's worker has no terminal: ⋯ is there with the first group alone, the project's name
                // and the way back to the lead
                await showRaw(h, `ended:${ctx.leadRunId}:${AGENT_HEADER_ENDED_TASK}`, "terminal");
                await wait(h, `(${HEADER}?.querySelector("[data-header-name]")?.textContent ?? "").includes("Parse the ledger")`, 6000);
                await polishNap(400);
                const endedHead = await h.ev(readHeader());
                const endedMenu = await openMenu(h);
                await shot(h, "Menus-ended");
                await bye(h);
                rec(
                    "Menus-ended. a done task's worker: its ⋯ opens the first group only (the project's name and the way to the lead), with no Interrupt, no Split, no View, no More and no Close",
                    endedHead?.more === true &&
                        endedMenu != null &&
                        endedMenu.heads.length === 1 &&
                        endedMenu.top.every((r) => ["lead", "run", "origin", "initiative", "link"].includes(r.kind)) &&
                        !kinds(endedMenu.top).some((k) => ["interrupt", "ship", "fork", "tool", "split", "view", "more", "close"].includes(k)),
                    { more: endedHead?.more, name: endedHead?.name, menu: endedMenu }
                );

                // Menus-held. While the agent wakes or falls asleep the menu still opens: the first group works and every row
                // after it is off
                await show(h, IDS.plain, "chat");
                await waitHeader(h, "Pull history and sync");
                await pageEval(h, `const { wakingAtom } = await mod("app/view/agents/wakingstore.ts"); globalStore.set(wakingAtom, new Map([[${JSON.stringify(IDS.plain)}, 1]])); return true;`);
                await polishNap(400);
                const heldMenu = await openMenu(h);
                const heldRows = heldMenu?.top ?? [];
                await shot(h, "Menus-held");
                await bye(h);
                await pageEval(h, `const { wakingAtom } = await mod("app/view/agents/wakingstore.ts"); globalStore.set(wakingAtom, new Map()); return true;`);
                const firstGroup = ["initiative", "link", "run", "lead"];
                rec(
                    "Menus-held. waking: ⋯ still opens, the run row works (the first group) and Split, Open a tool…, View and Close are off",
                    heldMenu != null &&
                        heldRows.filter((r) => firstGroup.includes(r.kind) || r.sub && r.kind === "run").every((r) => r.off === false) &&
                        ["split", "tool", "view", "close"].every((k) => rowOf(heldRows, k)?.off === true),
                    heldRows.map((r) => [r.kind, r.off])
                );

                // Link. The picker hangs from the ⋯ button, for the menu's row, and gives the focus back to ⋯. ⋯ carries its
                // agent's id while the agent can be linked
                await show(h, IDS.ship, "chat");
                await waitHeader(h, "Rewrite the evaluation chapter");
                const moreSel = "[data-bar-header-slot] [data-agent-header-more]";
                const linkHd = await h.ev(readHeader());
                await openMenu(h);
                await mouse(h, '[data-context-menu] [data-header-menu="link"]');
                const pickerUp = await wait(h, `!!document.querySelector("[data-initiative-picker]")`, 4000);
                await polishNap(400);
                const picker = await h.ev(`(() => {
                    const p = document.querySelector("[data-initiative-picker]");
                    const m = document.querySelector(${JSON.stringify(moreSel)});
                    const pr = p?.getBoundingClientRect();
                    const mr = m?.getBoundingClientRect();
                    return p && mr && { top: Math.round(pr.top), left: Math.round(pr.left), right: Math.round(pr.right), moreLeft: Math.round(mr.left), moreRight: Math.round(mr.right), moreBottom: Math.round(mr.bottom), expanded: m.getAttribute("aria-expanded") };
                })()`);
                await shot(h, "Link");
                await closeMenu(h);
                await wait(h, `!document.querySelector("[data-initiative-picker]")`, 3000);
                const focusBack = await h.ev(`document.activeElement?.hasAttribute("data-agent-header-more") ?? false`);
                rec(
                    "Link. the menu's \"Link to an initiative…\" opens the picker under the ⋯ button (⋯ marked expanded), and Escape gives the focus back to ⋯, which carries its agent's id",
                    linkHd?.linkable === IDS.ship &&
                        pickerUp === true &&
                        picker != null &&
                        picker.top >= picker.moreBottom - 2 &&
                        picker.left <= picker.moreRight &&
                        picker.right >= picker.moreLeft &&
                        picker.expanded === "true" &&
                        focusBack === true,
                    { linkable: linkHd?.linkable, picker, focusBack }
                );

                // Views. A canvas agent's switch: Chat, Terminal and Canvas, each with its tooltip, and a press on each option
                // takes its view; the Canvas option carries a dot until the canvas has been looked at
                await pageEval(
                    h,
                    `const { attachCanvas } = await mod("app/view/agents/canvasstore.ts");
                    const { canvasDir } = await mod("app/view/agents/canvasmodel.ts");
                    attachCanvas(${JSON.stringify(IDS.canvas)}, { topic: ${JSON.stringify(CANVAS_TOPIC)}, dir: canvasDir(${JSON.stringify(ctx.cwd)}, ${JSON.stringify(CANVAS_TOPIC)}), projectDir: ${JSON.stringify(ctx.cwd)} });
                    return true;`
                );
                await show(h, IDS.canvas, "chat");
                await waitHeader(h, "Sketch the new header", `!!${HEADER}.querySelector("[data-view-option=canvas]")`);
                await polishNap(400);
                const views0 = await h.ev(readHeader());
                const titles = await h.ev(`[...${HEADER}.querySelectorAll("[data-view-option]")].map((b) => [b.getAttribute("data-view-option"), b.getAttribute("title"), b.getAttribute("aria-label")])`);
                const pressView = async (v) => {
                    await mouse(h, `[data-bar-header-slot] [data-view-option="${v}"]`);
                    await polishNap(450);
                    return (await h.ev(readHeader()))?.selected.join();
                };
                const afterCanvas = await pressView("canvas");
                const dotGone = await h.ev(`!${HEADER}?.querySelector("[data-view-option=canvas] [role=img]")`);
                const afterTerminal = await pressView("terminal");
                const afterChat = await pressView("chat");
                await shot(h, "Views");
                rec(
                    "Views. a canvas agent: Chat, Terminal and Canvas with their tooltips and names (Chat selected), and a press on Canvas, Terminal and Chat in turn selects each; the Canvas dot is gone once it has been shown",
                    views0?.views.join() === "chat,terminal,canvas" &&
                        views0.selected.join() === "chat" &&
                        views0.viewWords.every((t) => t === "") &&
                        titles.every(([v, title, label]) => title?.toLowerCase().startsWith(v) && label.toLowerCase() === v) &&
                        afterCanvas === "canvas" &&
                        dotGone === true &&
                        afterTerminal === "terminal" &&
                        afterChat === "chat",
                    { views0: views0?.views, selected: views0?.selected, titles, afterCanvas, dotGone, afterTerminal, afterChat }
                );

                // Width-1 to Width-5 and Width-back. The header given a fixed width, one step at a time as it narrows: below
                // 720px the short model and Split, Float and Fullscreen into ⋯ (here all three are on in Settings); then the words
                // to icons; the name cut; model and context out; Verify and servers bare. Each is undone in the reverse order
                await show(h, IDS.ship, "chat");
                await waitHeader(h, "Rewrite the evaluation chapter");
                for (let n = 0; n < 6; n++) {
                    await setShipGit(IDS.ship, shipGit);
                    if (await wait(h, `!!${HEADER}?.querySelector("[data-agent-header-ship]")`, 1500)) break;
                }
                await setHeaderButtons(h, { split: true, float: true, fullscreen: true });
                await wait(h, `!!${HEADER}?.querySelector("[data-agent-split]")`, 4000);
                await polishNap(300);
                const full = await h.ev(readHeader());
                // walk the width down until the row takes `want` steps past narrow, then read it
                const walkTo = async (want, from) => {
                    let px = from;
                    let read = null;
                    for (; px >= 240; px -= 20) {
                        await fixWidth(h, px);
                        await settle(h);
                        read = await h.ev(readHeader());
                        if (read != null && read.step >= want) break;
                    }
                    return { px, read };
                };
                await fixWidth(h, 700);
                await settle(h);
                const w1 = await h.ev(readHeader());
                await shot(h, "Width-1");
                rec(
                    "Width-1. below 720px (header 700px): narrow, the short model name, and Split, Float and Fullscreen only in ⋯ whatever Settings says; the words are still there",
                    full?.width === "wide" &&
                        full.split && full.float && full.fullscreen &&
                        w1?.width === "narrow" &&
                        !w1.split && !w1.float && !w1.fullscreen &&
                        /^sonnet\s*·/.test((w1.model ?? "").replace(/\s+/g, " ")) &&
                        (w1.step > 0 || w1.labels === "words"),
                    { full: { width: full?.width, split: full?.split }, w1 }
                );

                const s2 = await walkTo(1, 700);
                await shot(h, "Width-2");
                rec(
                    `Width-2. (header ${s2.px}px) the words give way to icons: Ship is its mark with the word as its name, "to review" is a number, and the state, ⋯ and the switch all stay`,
                    s2.read?.step >= 1 &&
                        s2.read.labels === "icons" &&
                        !/Ship/.test(s2.read.ship?.text ?? "Ship") &&
                        s2.read.more &&
                        s2.read.statePill &&
                        s2.read.views.length > 0 &&
                        s2.read.overflow <= 1,
                    s2.read
                );

                const s3 = await walkTo(2, s2.px);
                await shot(h, "Width-3");
                rec(
                    `Width-3. (header ${s3.px}px) the name is cut with an ellipsis, down to 120px at the least`,
                    s3.read?.step >= 2 && s3.read.nameCut && s3.read.nameBox.width >= 118 && s3.read.overflow <= 1 && s3.read.more,
                    s3.read
                );

                const s4 = await walkTo(3, s3.px);
                await shot(h, "Width-4");
                rec(
                    `Width-4. (header ${s4.px}px) model and context leave the row; the state, the buttons that ask for you, the switch and ⋯ stay`,
                    s4.read?.step >= 3 && s4.read.model == null && s4.read.statePill && s4.read.more && s4.read.views.length > 0 && s4.read.overflow <= 1,
                    s4.read
                );

                const s5 = await walkTo(4, s4.px);
                await shot(h, "Width-5");
                rec(
                    `Width-5. (header ${s5.px}px) the last step: Verify and servers as bare marks; nothing runs past the slot, and the state, the switch and ⋯ still show`,
                    s5.read?.step === 4 && s5.read.overflow <= 1 && s5.read.statePill && s5.read.more && s5.read.views.length > 0 && s5.read.titleBox.right <= s5.read.side.left,
                    s5.read
                );

                // Width-back: the width given back, the steps come back in reverse and the full row is whole again
                const seen = [];
                const slotW = Math.floor(await h.ev(`document.querySelector("[data-bar-header-slot]")?.getBoundingClientRect().width ?? 0`));
                for (const px of [s5.px + 60, s4.px + 60, s3.px + 60, s2.px + 60, slotW]) {
                    await fixWidth(h, px);
                    await settle(h);
                    const r = await h.ev(readHeader());
                    seen.push(r?.step);
                }
                await fixWidth(h, null);
                await settle(h);
                const wb = await h.ev(readHeader());
                await shot(h, "Width-back");
                rec(
                    "Width-back. with the room given back the steps are undone one at a time, the last first (the step never rises as the width grows), and the full row is back: words, the whole name, model and context",
                    seen.every((s, i) => i === 0 || s <= seen[i - 1]) &&
                        wb?.step === 0 &&
                        wb.labels === "words" &&
                        wb.model != null &&
                        !wb.nameCut &&
                        wb.ship?.text === "Ship",
                    { seen, wb }
                );
                await setHeaderButtons(h, null);
                await setShipGit(IDS.ship, null);

                // Safeguard. A session Claude's safeguards moved to Opus 4.8: wide, the model reads "opus 4.8" behind a shield, the
                // tooltip naming both models and the time; narrow (a header of 560px) the version stays whole; without the switch
                // the plain model is back
                const sw = { from: "claude-opus-5-5", to: "claude-opus-4-8", ts: Date.now() - 10 * 60_000 };
                await show(h, IDS.chat, "chat");
                await waitHeader(h, "Fix table 4.2");
                await setRoster(h, ctx.roster.map((a) => (a.id === IDS.chat ? { ...a, model: "opus 4.8", safeguard: sw } : a)));
                await wait(h, `!!${HEADER}?.querySelector("[data-header-safeguard] svg")`);
                await polishNap(300);
                const moved = await h.ev(readHeader());
                const movedTitle = await h.ev(`${HEADER}?.querySelector("[data-header-safeguard]")?.title ?? ""`);
                await shot(h, "Safeguard");
                await fixWidth(h, 560);
                await settle(h);
                const movedNarrow = await h.ev(readHeader());
                await fixWidth(h, null);
                await setRoster(h, ctx.roster);
                const unmoved = await wait(h, `!${HEADER}?.querySelector("[data-header-safeguard]")`);
                rec(
                    "Safeguard. a session the safeguards moved: wide reads opus 4.8 behind a shield, the tooltip says from Opus 5.5 to Opus 4.8 at the time; narrow keeps opus 4.8; without the switch the mark is gone",
                    /^opus 4\.8/.test(moved?.model ?? "") &&
                        moved.safeguard &&
                        /from Opus 5\.5 to Opus 4\.8 at \d\d:\d\d\./.test(movedTitle) &&
                        movedNarrow?.width === "narrow" &&
                        /^opus 4\.8/.test(movedNarrow.model ?? "") &&
                        unmoved,
                    { moved: moved?.model, movedTitle, movedNarrow: movedNarrow?.model, unmoved }
                );

                // Type. Pressing Chat in the bar and typing a letter puts it in the chat box: a button of the bar's header counts as
                // focus on the Agent surface
                await show(h, IDS.plain, "terminal");
                await waitHeader(h, "Pull history and sync");
                await mouse(h, '[data-bar-header-slot] [data-view-option="chat"]');
                await wait(h, `!!document.querySelector("[data-chat-input]")`, 5000);
                await polishNap(400);
                await key(h, "q", "KeyQ", 81, "q");
                await polishNap(400);
                const typed = await h.ev(`(() => {
                    const el = document.querySelector("[data-chat-input]");
                    return { text: (el?.value ?? el?.textContent ?? "").trim(), active: document.activeElement?.closest("[data-chat-input]") != null || document.activeElement === el };
                })()`);
                await shot(h, "Type");
                await key(h, "Backspace", "Backspace", 8);
                rec(
                    'Type. Chat pressed in the bar, then the letter q: it is in the chat box, which has the focus',
                    typed.text.includes("q") && typed.active,
                    typed
                );

                // Away. On the Cockpit the bar has no agent header and looks as it did: the sidebar's ground, its own bottom border,
                // no slot content
                await pageEval(h, `globalStore.set(agentsModel().surfaceAtom, "cockpit"); return true;`);
                await wait(h, `${BAR}?.getAttribute("data-bar-scene") === "plain"`, 4000);
                await polishNap(300);
                const away = await h.ev(readBar);
                const awayHeaders = await h.ev(`document.querySelectorAll("[data-bar-header-slot] [data-agent-header]").length`);
                await shot(h, "Away");
                await pageEval(h, `globalStore.set(agentsModel().surfaceAtom, "agent"); return true;`);
                await wait(h, `${BAR}?.getAttribute("data-bar-scene") !== "plain"`, 4000);
                rec(
                    "Away. on Cockpit: the bar is plain (no header in it), on the sidebar's ground with its own 1px bottom border, no line of the Agent surface and the header's slot empty",
                    away?.scene === "plain" &&
                        !away.header &&
                        away.barBg === away.surface &&
                        hairline(away.barBorderBottom) &&
                        !away.line &&
                        away.leftBorderRight === "0px" &&
                        awayHeaders === 0 &&
                        away.slotKids === 0 &&
                        away.barBox.height === 38,
                    { away, awayHeaders }
                );

                // Line. With no agent header in the bar a 1px line runs under it from the sidebar's edge: a project's Overview, then a
                // plain terminal alone (which keeps its own row)
                await pageEval(
                    h,
                    `const { showProjectOverview } = await mod("app/view/agents/agentcenter.ts");
                    showProjectOverview("mit-thesis");
                    globalStore.set(agentsModel().surfaceAtom, "agent");
                    return true;`
                );
                await wait(h, `!!${BAR}?.querySelector("[data-bar-line]")`, 4000);
                await polishNap(300);
                const overview = await h.ev(readBar);
                await shot(h, "Line");
                await pageEval(h, `const { showTerminal } = await mod("app/view/agents/agentcenter.ts"); showTerminal(); return true;`);
                // a plain terminal: a real tab with a shell and no agent status, so the roster lists it as a terminal
                let termLine = null;
                try {
                    const tabId = await waveService(h, "workspace", "CreateTab", [ctx.workspaceId, "verify-header-term", false]);
                    ctx.tabIds.push(tabId);
                    const tab = await waveService(h, "object", "GetObject", [`tab:${tabId}`]);
                    const blockId = tab?.blockids?.[0];
                    await h.rpc("setmeta", { oref: `block:${blockId}`, meta: { view: "term", controller: "shell", "cmd:cwd": "~" } });
                    await h.rpc("setmeta", { oref: `tab:${tabId}`, meta: { "session:project": "mit-thesis" } });
                    // the roster lists the new tab as a terminal once its status is known: wait for it, then open it
                    let listed = false;
                    for (let n = 0; n < 30 && !listed; n++) {
                        listed = await pageEval(h, `return globalStore.get(agentsModel().terminalsAtom).some((t) => t.id === ${JSON.stringify(tabId)});`);
                        if (!listed) await polishNap(300);
                    }
                    await pageEval(h, `agentsModel().openTerminal(${JSON.stringify(tabId)}); return true;`);
                    await polishNap(1200);
                    termLine = { listed, bar: await h.ev(readBar) };
                } catch (e) {
                    termLine = { error: String(e?.message ?? e) };
                }
                await shot(h, "Line-terminal");
                rec(
                    "Line. a project's Overview has the 1px line under the bar from the sidebar's edge and no header in the bar; a terminal alone keeps its own row, so the bar has the line and no agent header again",
                    overview?.line === true &&
                        !overview.header &&
                        overview.lineBox.height === 1 &&
                        near(overview.lineBox.left, overview.leftBox.width, 1.5) &&
                        termLine?.error == null &&
                        termLine?.listed === true &&
                        termLine.bar?.line === true &&
                        termLine.bar.header === false &&
                        termLine.bar.slotKids === 0,
                    { overview: { line: overview?.line, header: overview?.header, lineBox: overview?.lineBox }, termLine: termLine && { listed: termLine.listed, line: termLine.bar?.line, header: termLine.bar?.header, slotKids: termLine.bar?.slotKids, error: termLine.error } }
                );
                await show(h, IDS.chat, "chat");
                await waitHeader(h, "Fix table 4.2");

                // Lights. The Christmas theme's lights hang in the gap between the header's two parts and never over its words: the
                // first swag starts at the right of the title and reaches the side's left, and no bulb sits over either
                const prevPreset = await pageEval(
                    h,
                    `const { themePresetAtom } = await mod("app/view/agents/themestore.ts");
                    const prev = globalStore.get(themePresetAtom);
                    globalStore.set(themePresetAtom, "christmas");
                    return prev;`
                );
                ctx.prevPreset = prevPreset;
                await wait(h, `!!document.querySelector("[data-christmas-lights]")`, 5000);
                await polishNap(900);
                const lights = await h.ev(`(() => {
                    const hd = ${HEADER};
                    const title = hd?.querySelector("[data-header-title]")?.getBoundingClientRect();
                    const side = hd?.querySelector("[data-header-side]")?.getBoundingClientRect();
                    const words = [...hd.querySelectorAll("[data-header-name], [data-header-state]")].map((e) => e.getBoundingClientRect());
                    const bulbs = [...document.querySelectorAll("[data-christmas-lights] [data-bulb]")].map((b) => { const r = b.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; });
                    const over = (w, b) => b.l < w.right && w.left < b.r && b.t < w.bottom && w.top < b.b;
                    return {
                        bulbs: bulbs.length,
                        overWords: bulbs.filter((b) => words.some((w) => over(w, b))).length,
                        gapBulbs: bulbs.filter((b) => b.l >= title.right - 1 && b.r <= side.left + 1).length,
                        gap: Math.round(side.left - title.right),
                    };
                })()`);
                await shot(h, "Lights");
                await pageEval(
                    h,
                    `const { themePresetAtom } = await mod("app/view/agents/themestore.ts");
                    globalStore.set(themePresetAtom, ${JSON.stringify(prevPreset)});
                    return true;`
                );
                ctx.prevPreset = undefined;
                rec(
                    "Lights. Christmas on: the lights hang in the bar and no bulb is over the header's words (the name or the state)",
                    lights != null && lights.bulbs > 0 && lights.overWords === 0 && lights.gapBulbs > 0,
                    lights
                );

                // Settings. Settings → Appearance → Agent header: Split, Float window and Fullscreen, off by default, each
                // description naming the ⋯ menu as where it lives when off
                await setHeaderButtons(h, null);
                await h.goto("settings");
                await h.ev(`document.querySelector('button[data-section="appearance"]')?.click()`);
                const CARD = `document.querySelector('[data-settings-section="appearance"] [data-setting-card="agentheader"]')`;
                const cardUp = await wait(h, `!!${CARD}`, 5000);
                await h.ev(`${CARD}?.scrollIntoView({ block: "center" })`);
                await polishNap(400);
                const rows = await h.ev(`(() => {
                    const card = ${CARD};
                    return ["appearance.headersplit", "appearance.headerfloat", "appearance.headerfullscreen"].map((id) => {
                        const row = card?.querySelector('[data-setting-row="' + id + '"]');
                        return row && { id, on: row.querySelector('[role="switch"]')?.getAttribute("aria-checked") ?? null, text: row.textContent.replace(/\\s+/g, " ").trim(), changed: row.querySelector('[title="Changed from the default"]') != null };
                    });
                })()`);
                await shot(h, "Settings");
                await h.goto("agent");
                rec(
                    "Settings. the Agent header card has three switches, all off with no changed dot, described as living in the ⋯ menu (Split) or its View (Float window, Fullscreen)",
                    cardUp === true &&
                        rows.length === 3 &&
                        rows.every((r) => r != null && r.on === "false" && r.changed === false) &&
                        /Off keeps it in the ⋯ menu\./.test(rows[0].text) &&
                        /Off keeps it in the ⋯ menu's View\./.test(rows[1].text) &&
                        /Off keeps it in the ⋯ menu's View\./.test(rows[2].text),
                    rows
                );
                return steps;
            },
            async teardown(h, ctx) {
                const failures = [];
                const attempt = async (what, fn) => {
                    try {
                        await fn();
                    } catch (e) {
                        failures.push(`${what}: ${e?.message ?? e}`);
                    }
                };
                await attempt("shut a menu left open", () => closeMenu(h));
                await attempt("restore the viewport", () => h.cdp("Emulation.setDeviceMetricsOverride", BASE));
                if (ctx.prevPreset !== undefined) {
                    await attempt("restore the theme", () =>
                        pageEval(h, `const { themePresetAtom } = await mod("app/view/agents/themestore.ts"); globalStore.set(themePresetAtom, ${JSON.stringify(ctx.prevPreset)}); return true;`)
                    );
                }
                if (ctx.prevRail !== undefined) await attempt("restore the rail", () => setRail(h, ctx.prevRail));
                if (ctx.prevFolded !== undefined) await attempt("restore the Agent list", () => setTreeFolded(h, ctx.prevFolded));
                await attempt("restore the header width", () => fixWidth(h, null));
                await attempt("restore the header buttons", () => setHeaderButtons(h, null));
                if (ctx.prevQuota !== undefined) await attempt("restore the quota", () => restoreQuota(h, ctx.prevQuota));
                await attempt("clear the project filter", () => pageEval(h, `globalStore.set(agentsModel().projectFilterAtom, "all"); return true;`));
                await attempt("clear the waking mark", () => pageEval(h, `const { wakingAtom } = await mod("app/view/agents/wakingstore.ts"); globalStore.set(wakingAtom, new Map()); return true;`));
                await attempt("detach the canvas", () =>
                    pageEval(h, `const { detachCanvas } = await mod("app/view/agents/canvasstore.ts"); detachCanvas(${JSON.stringify(IDS.canvas)}); return true;`)
                );
                await attempt("drop the fixture roster", () => setRoster(h, null));
                if (ctx.prevQueue !== undefined) await attempt("restore the job queue", () => setQueue(h, ctx.prevQueue));
                for (const tabId of ctx.tabIds ?? []) {
                    await attempt(`close the terminal tab ${tabId}`, () => waveService(h, "workspace", "CloseTab", [ctx.workspaceId, tabId, false]));
                }
                for (const runId of ctx.runIds ?? []) {
                    await attempt(`cancel run ${runId}`, () => h.rpc("cancelrun", { channelid: ctx.channelId, runid: runId }, RPC));
                }
                if (ctx.channelId) await attempt("delete the channel", () => h.rpc("deletechannel", { channelid: ctx.channelId }));
                for (const oid of ctx.effortOids ?? []) await attempt("delete the initiative", () => h.rpc("effortdelete", { effortoid: oid }));
                await attempt("remove the temp dir", () => rmSync(ctx.cwd, { recursive: true, force: true }));
                if (failures.length > 0) throw new Error(failures.join("; "));
            },
        },
    ];
}
