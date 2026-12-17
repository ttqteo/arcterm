// rail-mode: the app bar's split button, the project filter on its left and the Agent list's mode on its right (docs/superpowers/
// specs/2026-12-08-rail-block-menu-design.md §1, §2, §4; frontend/app/view/agents/railmodebutton.tsx, treemodes.ts,
// projectswitcher.tsx `joined`, cockpit/app-bar.tsx). The roster is a fixture the page holds (AC.setRoster), so nothing starts a
// process and nothing is written to ~/.claude: two agents of one initiative (effortId), which By work draws as a block under a
// divider, and one that stands in no block. A project of its own: arc-verify-mode.
//
// By work asks a small model to name the agents' topics, which this fixture must never reach: the page's RpcApi.AgentGroupCommand
// is replaced by an answer that files nothing (as scenarios-rail-blocks.mjs does), so the one block on the rail is the
// initiative's.
//
// The right half opens the Sidebar panel (2026-12-17): Group by as three segments (one radio group), Auto sort under them in By
// work, Row shows, the Hidden apps part and Review the sidebar at its foot. A pick applies at once and leaves the panel open.
//
// Steps 1-5 drive the button with the pointer; 6 and 7 are the keyboard: Enter from the focused button opens the panel on the
// picked segment, → and ← move the pick along the group, and Escape closes the panel with the focus back on the button, nothing
// else on Agent (the surface, the agent in focus and its pane) reacting to the key. They put the mode back as they found it.
// 8 is the panel icon's fold; 9 the panel's Hidden apps part, on two fixture services set into the page's services atom; 10 the
// Row shows chips and All settings; 11 the switch of another machine's block. Review is scenarios-sidebar-review.mjs's.
//
// verify.mjs pins every scenario to By project and reloads: arrange sets `agent.tree.mode` to By work itself (recording the value
// it found) and reloads; teardown puts each key back, takes the fixtures out and reloads onto the live roster.

import { agentPage, focusAgent, restoreRoster, setRoster } from "./agent-page-fixtures.mjs";
import { checks } from "./checks.mjs";

const NAME = "rail-mode";
const PROJECT = "arc-verify-mode";
const WAIT_MS = 15_000;
// the spring a rail's block and the menu's reveal move on is over well before this
const SETTLE_MS = 700;
const q = JSON.stringify;
const shot = (h, step) => h.shot(`cdp-shots/${NAME}-${step}.png`);

// the keys the scenario changes, put back in teardown: the mode, the hand order of the items, the block order, the unread
// counts, and whether the list is folded (step 8 folds it with the panel icon)
const LS_KEYS = [
    "agent.tree.mode",
    "agent.tree.order",
    "agent.tree.blockorder",
    "agent.unread",
    "agent.tree.folded",
    "apps.hidden",
    "agent.row.fields",
    "agent.peer.hidden",
];

// step 11's other machine, a name the peer port never answers for: its block stays folded, so nothing crosses the tailnet
const MACHINE = "fx-rm-mac";
// the machines the panel and the list know, set into the page's atom (null puts back the read at the next reload)
const setMachines = (h, machines) =>
    agentPage(
        h,
        `const P = await mod("app/view/agents/peerblockstore.ts");
        globalStore.set(P.peerMachinesAtom, ${q(machines)});
        return true;`
    );

// step 9's two held services, which the person hides from the list and shows again from the menu's Hidden apps part: the
// first with a name too long for the menu, so its row truncates (railmodebutton.tsx). Running, so a Hide takes them out.
const APPS = { long: "fx-rm-app-long", short: "fx-rm-app-short" };
const APP_LIST = (now) => [
    { id: APPS.long, name: "a dev server with a name far too long for the menu", command: "npm run dev", dir: "C:/arc-verify/rail-mode", project: PROJECT, state: "running", port: 5197, startedms: now - 60_000, autostart: false },
    { id: APPS.short, name: "docs", command: "npm run docs", dir: "C:/arc-verify/rail-mode", project: PROJECT, state: "running", port: 5198, startedms: now - 60_000, autostart: false },
];

const EFFORT = "fx-rm-effort";
const id = (name) => `fx-rm-${name}`;
const transcript = (name) => `C:/arc-verify/rail-mode-${name}.jsonl`;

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
        a("ea", "plan the initiative's first chunk", "working", { effortId: EFFORT }),
        a("eb", "review the initiative's spec", "idle", { effortId: EFFORT }),
        a("lone", "an agent in no block", "idle"),
    ];
}

// ---- the page's side ----

// the grouping turn answers with no label: By work asks about every agent that has no block, and none may reach a model
const installGrouping = (h) =>
    agentPage(
        h,
        `const { RpcApi } = await mod("app/store/wshclientapi.ts");
        window.__railModeGroupCalls = 0;
        RpcApi.AgentGroupCommand = async () => {
            window.__railModeGroupCalls += 1;
            return { labels: {} };
        };
        return true;`
    );
const removeGrouping = (h) =>
    agentPage(
        h,
        `const { RpcApi } = await mod("app/store/wshclientapi.ts");
        delete RpcApi.AgentGroupCommand;
        delete window.__railModeGroupCalls;
        return true;`
    );

const treeMode = (h) => agentPage(h, `const T = await mod("app/view/agents/treeviewstore.ts"); return globalStore.get(T.treeModeAtom);`);
// what the page's storage holds for the mode, as the person's profile would (atomWithStorage writes JSON)
const storedMode = (h) => h.ev(`JSON.parse(localStorage.getItem("agent.tree.mode") ?? "null")`);

// the split button as the app bar draws it: both halves, the right one's words, icon and tooltip, and the geometry that makes
// them one box (touching, one rule between them, the outer corners rounded and the inner ones square)
const SPLIT = `(() => {
    const split = document.querySelector("[data-bar-split]");
    const left = split?.querySelector('[data-project-switcher="bar"]') ?? null;
    // the right half is a box of two buttons: the panel icon folds the list, the words and chevron open the mode menu
    const right = split?.querySelector("[data-rail-mode-box]") ?? null;
    const modeButton = right?.querySelector("[data-rail-mode-button]") ?? null;
    const foldButton = right?.querySelector("[data-rail-fold-button]") ?? null;
    const num = (el, prop) => (el == null ? null : parseFloat(getComputedStyle(el)[prop]));
    const L = left?.getBoundingClientRect() ?? null;
    const R = right?.getBoundingClientRect() ?? null;
    const radii = (el) => ({ tl: num(el, "borderTopLeftRadius"), tr: num(el, "borderTopRightRadius"), br: num(el, "borderBottomRightRadius"), bl: num(el, "borderBottomLeftRadius") });
    return {
        split: split != null,
        left: left != null,
        right: right != null,
        leftJoined: left?.hasAttribute("data-project-switcher-joined") ?? null,
        leftText: left?.textContent?.trim() ?? null,
        mode: modeButton?.getAttribute("data-rail-mode-button") ?? null,
        text: modeButton?.querySelector("[data-rail-mode-text]")?.textContent?.trim() ?? null,
        icon: foldButton?.querySelector("[data-rail-mode-icon]")?.getAttribute("data-rail-mode-icon") ?? null,
        iconSize: (() => { const s = foldButton?.querySelector("[data-rail-mode-icon]")?.getBoundingClientRect(); return s ? [Math.round(s.width), Math.round(s.height)] : null; })(),
        iconInModeButton: modeButton?.querySelector("[data-rail-mode-icon]") != null,
        // the tooltip host lifts a hovered title into data-arc-title (titletiphost.tsx): a step that closed the panel with the
        // words leaves the pointer resting on them
        title: modeButton?.getAttribute("title") ?? modeButton?.getAttribute("data-arc-title") ?? null,
        label: modeButton?.getAttribute("aria-label") ?? null,
        fold: foldButton == null ? null : { title: foldButton.getAttribute("title"), label: foldButton.getAttribute("aria-label"), pressed: foldButton.getAttribute("aria-pressed"), popup: foldButton.getAttribute("aria-haspopup") },
        foldLeftOfMode: (() => { const f = foldButton?.getBoundingClientRect(); const m = modeButton?.getBoundingClientRect(); return f && m ? f.right <= m.left + 0.5 : null; })(),
        width: R == null ? null : Math.round(R.width * 10) / 10,
        gap: L && R ? Math.round((R.left - L.right) * 10) / 10 : null,
        sameRow: L && R ? Math.abs(L.top - R.top) < 0.5 && Math.abs(L.bottom - R.bottom) < 0.5 : null,
        rule: { rightLeft: num(right, "borderLeftWidth"), leftRight: num(left, "borderRightWidth") },
        leftRadius: radii(left),
        rightRadius: radii(right),
    };
})()`;

// the rail: its block dividers (what the mode switches on and off), its agent rows, and the mode it draws
const RAIL = `(() => {
    const tree = document.querySelector("[data-agent-tree]");
    return {
        up: tree != null,
        mode: document.querySelector("[data-agent-active-rows]")?.getAttribute("data-tree-mode") ?? null,
        dividers: tree ? [...tree.querySelectorAll("[data-block-divider]")].map((e) => e.getAttribute("data-block-divider")) : [],
        agents: tree ? tree.querySelectorAll("[data-agent-row]").length : 0,
    };
})()`;

// the open Sidebar panel: its parts' names, the Group by segments in document order with what each says, the Auto sort switch,
// the Row shows chips, the foot's Review button, and where the focus is
const MENU = `(() => {
    const menu = document.querySelector("[data-rail-mode-menu]");
    if (menu == null) return null;
    const auto = menu.querySelector("[data-rail-auto-sort]");
    return {
        role: menu.getAttribute("role"),
        label: menu.getAttribute("aria-label"),
        popup: document.querySelector("[data-rail-mode-button]")?.getAttribute("aria-haspopup") ?? null,
        expanded: document.querySelector("[data-rail-mode-button]")?.getAttribute("aria-expanded") ?? null,
        parts: [...menu.querySelectorAll('[role="group"]')].map((g) => g.getAttribute("aria-label")),
        group: menu.querySelector('[role="radiogroup"]')?.getAttribute("aria-label") ?? null,
        rows: [...menu.querySelectorAll("[data-rail-mode-option]")].map((r) => ({
            id: r.getAttribute("data-rail-mode-option"),
            label: r.textContent.trim(),
            name: r.getAttribute("aria-label"),
            role: r.getAttribute("role"),
            checked: r.getAttribute("aria-checked"),
            tab: r.tabIndex,
        })),
        autoSort: auto == null ? null : { role: auto.getAttribute("role"), checked: auto.getAttribute("aria-checked") },
        fields: [...menu.querySelectorAll("[data-rail-row-field]")].map((b) => b.textContent.trim()),
        review: menu.querySelector("[data-review-button]")?.textContent?.trim() ?? null,
        settingsLink: menu.querySelector("[data-rail-settings-link]")?.textContent?.trim() ?? null,
        inside: (() => { const p = menu.getBoundingClientRect(); return [...menu.querySelectorAll("button")].every((b) => { const r = b.getBoundingClientRect(); return r.left >= p.left - 0.5 && r.right <= p.right + 0.5; }); })(),
        focused: document.activeElement?.getAttribute("data-rail-mode-option") ?? null,
    };
})()`;

// ---- the pointer ----

const centerOf = (h, selector) =>
    h.ev(`(() => {
        const el = document.querySelector(${q(selector)});
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    })()`);

// a real click (press and release) at the element's centre
async function click(h, selector) {
    const at = await centerOf(h, selector);
    if (at == null) return false;
    await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: at.x, y: at.y });
    for (const type of ["mousePressed", "mouseReleased"]) {
        await h.cdp("Input.dispatchMouseEvent", { type, x: at.x, y: at.y, button: "left", buttons: type === "mousePressed" ? 1 : 0, clickCount: 1 });
    }
    return true;
}

// ---- the keyboard ----

// a key as the keyboard sends it, down and up (Enter carries its character, as a real Enter does)
const key = async (h, name, code, vk) => {
    await h.cdp("Input.dispatchKeyEvent", { type: "keyDown", key: name, code, windowsVirtualKeyCode: vk, ...(name === "Enter" ? { text: "\r" } : {}) });
    await h.cdp("Input.dispatchKeyEvent", { type: "keyUp", key: name, code, windowsVirtualKeyCode: vk });
};

// what else on the Agent surface could take a key the menu was meant to keep: the surface (Escape on Agent goes back to the
// Cockpit), the focused agent, what the centre shows and the terminal's fullscreen
const surfaceState = (h) =>
    agentPage(
        h,
        `const C = await mod("app/view/agents/agentcenter.ts");
        const R = await mod("app/view/agents/railstore.ts");
        const model = agentsModel();
        return {
            surface: globalStore.get(model.surfaceAtom),
            focus: globalStore.get(model.focusIdAtom),
            center: globalStore.get(C.centerModeAtom),
            fullscreen: globalStore.get(R.terminalFullscreenAtom),
        };`
    );

const BUTTON = "[data-rail-mode-button]";
const OPTION = (mode) => `[data-rail-mode-menu] [data-rail-mode-option="${mode}"]`;
// the panel icon at the right half's left, which folds the list (railmodebutton.tsx)
const FOLD = "[data-rail-fold-button]";
const FOLD_BUTTON = `(() => {
    const b = document.querySelector(${q(FOLD)});
    if (b == null) return null;
    return {
        // the tooltip host lifts a hovered title into data-arc-title (titletiphost.tsx), and the pointer rests on the icon
        title: b.getAttribute("title") ?? b.getAttribute("data-arc-title"),
        pressed: b.getAttribute("aria-pressed"),
        state: b.getAttribute("data-rail-fold-button"),
    };
})()`;
// the list itself: drawn, folded to its strip, and whether any strip stands beside the open list (none does: folding is
// the panel icon's, agenttreeslot.tsx)
const FOLD_STATE = `(() => ({
    tree: document.querySelector("[data-agent-tree]") != null,
    strip: document.querySelector('[data-agent-tree-strip="folded"]') != null,
    stripBesideOpen: document.querySelector('[data-agent-tree-strip="open"]') != null,
}))()`;
// the button holds the focus
const ON_BUTTON = `document.activeElement?.hasAttribute("data-rail-mode-button") === true`;
const ON_FOLD = `document.activeElement?.hasAttribute("data-rail-fold-button") === true`;
const MENU_OPEN = `document.querySelector("[data-rail-mode-menu]") != null`;

// the panel's Hidden apps part (step 9): its count, its label, each app's name (whether it is cut) and its Show button, where
// the focus is, and whether the list itself still draws a hidden-apps line at its foot (it must not)
const HIDDEN_PART = `(() => {
    const part = document.querySelector("[data-rail-mode-menu] [data-rail-hidden-apps]");
    const right = document.querySelector("[data-rail-mode-menu]")?.getBoundingClientRect().right ?? 0;
    return {
        part: part == null ? null : {
            count: part.getAttribute("data-rail-hidden-apps"),
            label: part.getAttribute("aria-label"),
            text: [...part.children].find((c) => c.getAttribute("aria-hidden") != null)?.textContent?.trim() ?? null,
            names: [...part.querySelectorAll(".truncate")].map((n) => ({
                text: n.textContent.trim(),
                cut: n.scrollWidth > n.clientWidth + 1,
            })),
            rows: [...part.querySelectorAll("[data-rail-show-app]")].map((r) => ({
                id: r.getAttribute("data-rail-show-app"),
                text: r.textContent.trim(),
                name: r.getAttribute("aria-label"),
                title: r.getAttribute("title") ?? r.getAttribute("data-arc-title"),
                inside: r.getBoundingClientRect().right <= right + 0.5,
            })),
        },
        focused: document.activeElement?.getAttribute("data-rail-show-app") ?? document.activeElement?.getAttribute("data-rail-mode-option") ?? null,
        footLine: document.querySelector("[data-agent-hidden-apps]") != null,
    };
})()`;
const appRow = (sid) => `document.querySelector('[data-agent-tree] [data-service-row="${sid}"]') != null`;
const hideApps = (h, ids, hidden) =>
    agentPage(
        h,
        `const S = await mod("app/view/agents/servicesstore.ts");
        for (const sid of ${q(ids)}) S.setServiceHidden(sid, ${hidden});
        return true;`
    );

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
                    // verify.mjs pinned By project: this scenario starts on By work, so it sets the mode itself and reloads
                    await h.ev(
                        `localStorage.setItem("agent.tree.mode", ${q(JSON.stringify("work"))}); localStorage.removeItem("agent.tree.order"); localStorage.removeItem("agent.tree.blockorder"); localStorage.removeItem("agent.unread"); localStorage.removeItem("agent.peer.hidden");`
                    );
                    ctx.installed.keys = true;
                    if (!(await ahReload(h))) throw new Error("the page did not come back after the reload");
                    await h.goto("agent");
                    await installGrouping(h);
                    ctx.installed.grouping = true;
                    await setRoster(h, roster(ctx.now));
                    ctx.installed.roster = true;
                    // the person's own machines would add a part to the panel: none until step 11 brings its own
                    await setMachines(h, []);
                } catch (e) {
                    ctx.arrangeError = String(e?.message ?? e);
                }
                return ctx;
            },
            async assert(h, ctx) {
                const steps = [];
                // ok is a boolean, or a checks() list (checks.mjs): its verdict, and its named conditions for the report
                const rec = (step, ok, detail) => {
                    const c = typeof ok === "object" && ok != null ? ok : null;
                    steps.push({
                        step,
                        ok: c ? c.ok : ok === true,
                        detail: typeof detail === "string" ? detail : JSON.stringify(detail),
                        ...(c ? { checks: c.list } : {}),
                    });
                };
                if (ctx.arrangeError != null) {
                    rec("arrange the fixture roster on By work", false, ctx.arrangeError);
                    return steps;
                }
                const until = (expr, ms = WAIT_MS) => polishWaitFor(h, expr, ms);
                const read = (expr) => h.ev(expr);
                // the rail has drawn its mode with at least `n` block dividers (`n` 0: none at all) and its agent rows
                const railIs = (mode, dividers) =>
                    until(
                        `(() => {
                            const tree = document.querySelector("[data-agent-tree]");
                            const d = tree ? tree.querySelectorAll("[data-block-divider]").length : -1;
                            return document.querySelector("[data-agent-active-rows]")?.getAttribute("data-tree-mode") === ${q(mode)} &&
                                (tree?.querySelectorAll("[data-agent-row]").length ?? 0) >= 3 && ${dividers ? "d >= 1" : "d === 0"};
                        })()`
                    );
                // Settings → Appearance → Agent list as the person reads it: the segmented control's labels and the chosen one
                const settingsRow = async () => {
                    await h.goto("settings");
                    const opened = await (async () => {
                        await h.ev(`document.querySelector('button[data-section="appearance"]')?.click()`);
                        return until(`document.querySelector('[data-settings-section="appearance"]') != null`, 5000);
                    })();
                    const row = await h.ev(`(() => {
                        const row = document.querySelector('[data-setting-row="appearance.treemode"]');
                        row?.scrollIntoView({ block: "center" });
                        // the row header's key pill is a button too (it copies the setting's key), and a mode off its default
                        // brings a Revert button (icon only; its hover class also names bg-surface-selected): neither is a mode
                        const buttons = [...(row?.querySelectorAll('button:not([data-key-pill]):not([aria-label="Revert to default"])') ?? [])];
                        return {
                            labels: buttons.map((b) => b.textContent.trim()),
                            selected: buttons.filter((b) => b.classList.contains("bg-surface-selected")).map((b) => b.textContent.trim()),
                            desc: row?.textContent?.replace(/\\s+/g, " ").trim() ?? null,
                        };
                    })()`);
                    return { opened, ...row };
                };
                try {
                    // 1. on Agent the split shows both halves; the right one reads By work with the grouped icon
                    const up1 = await railIs("work", true);
                    const s1 = await read(SPLIT);
                    const rail1 = await read(RAIL);
                    await shot(h, "1-split");
                    // the left half is the project filter as before: pressing it opens the project list, pressing away closes it
                    await click(h, '[data-project-switcher="bar"]');
                    const list1 = await until(`document.querySelector('[data-project-option="all"]') != null`, 5000);
                    await click(h, '[data-project-switcher="bar"]');
                    const closed1 = await until(`document.querySelector('[data-project-option="all"]') == null`, 5000);
                    const c1 = checks();
                    c1.is("the rail is on By work and draws a block divider", up1 && rail1.mode === "work" && rail1.dividers.length >= 1, rail1);
                    c1.is("both halves are in one split", s1.split && s1.left && s1.right, s1);
                    c1.is("the left half is the joined form of the project filter", s1.leftJoined === true && s1.leftText === "All projects", { joined: s1.leftJoined, text: s1.leftText });
                    c1.eq("the right half reads By work", s1.text, "By work");
                    c1.eq("its icon is the grouped panel, 14px", [s1.icon, s1.iconSize], ["grouped", [14, 14]]);
                    c1.eq(
                        "the icon is a button of its own, left of the words, that folds the list (not the menu's)",
                        [s1.iconInModeButton, s1.foldLeftOfMode, s1.fold],
                        [false, true, { title: "Fold agents", label: "Fold agents", pressed: "false", popup: null }]
                    );
                    c1.eq("its tooltip", s1.title, "Agent list: By work");
                    c1.eq("its accessible name", s1.label, "Agent list: By work");
                    c1.eq("it carries the mode it shows", s1.mode, "work");
                    c1.is("the halves touch, on one row", s1.gap === 0 && s1.sameRow === true, { gap: s1.gap, sameRow: s1.sameRow });
                    // a 1px border, which the app's zoom can draw as a fraction of a pixel: it is a rule when it is there and at most 1
                    c1.is(
                        "one rule between them: the right half's left border, and none on the left half's right",
                        s1.rule.rightLeft > 0 && s1.rule.rightLeft <= 1 && s1.rule.leftRight === 0,
                        s1.rule
                    );
                    c1.is(
                        "the outer corners are rounded and the inner ones square",
                        s1.leftRadius.tl > 0 && s1.leftRadius.bl > 0 && s1.leftRadius.tr === 0 && s1.leftRadius.br === 0 &&
                            s1.rightRadius.tr > 0 && s1.rightRadius.br > 0 && s1.rightRadius.tl === 0 && s1.rightRadius.bl === 0,
                        { left: s1.leftRadius, right: s1.rightRadius }
                    );
                    c1.is("the left half still opens the project list, and closes it", list1 && closed1, { list1, closed1 });
                    rec("1. On Agent the app bar's split button shows both halves: the project filter, and on its right the grouped panel icon (a button of its own, Fold agents) then By work with the title `Agent list: By work`", c1, s1);

                    // 2. the right half opens the Sidebar panel: Group by's three segments with Work picked, Auto sort, Row shows,
                    //    and Review at its foot
                    await click(h, BUTTON);
                    const open2 = await until(`document.querySelector("[data-rail-mode-menu]") != null`, 5000);
                    await polishNap(SETTLE_MS);
                    const menu2 = await read(MENU);
                    await shot(h, "2-menu-open");
                    const c2 = checks();
                    c2.is("the panel opened", open2 && menu2 != null, menu2);
                    c2.eq("it is a dialog named Sidebar, and the button says it opens one and that it is open", [menu2?.role, menu2?.label, menu2?.popup, menu2?.expanded], ["dialog", "Sidebar", "dialog", "true"]);
                    c2.eq("its parts, in order: Group by, Row shows (no Hidden apps while nothing is hidden)", menu2?.parts, ["Group by", "Row shows"]);
                    c2.eq("Group by is one radio group", menu2?.group, "Group by");
                    c2.eq("three segments, Work, None, Project", menu2?.rows.map((r) => r.label), ["Work", "None", "Project"]);
                    c2.eq("each named in full for a screen reader", menu2?.rows.map((r) => r.name), ["By work", "No grouping", "By project"]);
                    c2.eq("their ids are the stored values, flat included", menu2?.rows.map((r) => r.id), ["work", "flat", "project"]);
                    c2.eq("each is a radio", menu2?.rows.map((r) => r.role), ["radio", "radio", "radio"]);
                    c2.eq("only Work is checked", menu2?.rows.map((r) => r.checked), ["true", "false", "false"]);
                    c2.eq("the group is one Tab stop, on the pick", menu2?.rows.map((r) => r.tab), [0, -1, -1]);
                    c2.eq("the focus is on the picked segment", menu2?.focused, "work");
                    c2.eq("in By work, Auto sort is a switch, off", menu2?.autoSort, { role: "switch", checked: "false" });
                    c2.eq("Row shows has the five row fields", menu2?.fields, ["Model", "Branch", "RAM", "Tokens", "Age"]);
                    c2.eq("the foot's button reads Review sidebar", menu2?.review, "Review sidebar");
                    c2.eq("the head links to All settings", menu2?.settingsLink, "All settings →");
                    c2.is("nothing sticks out of the panel", menu2?.inside === true, menu2?.inside);
                    rec("2. Opening the right half shows the Sidebar panel: Group by (Work, None, Project, Work picked and focused), Auto sort, Row shows, and Review sidebar at its foot", c2, menu2);

                    // 3. pick No grouping: the panel stays open with None picked and no Auto sort; closed, the button has no text
                    //    and the bare icon, the rail has no divider, the store and Settings agree
                    const picked3 = await click(h, OPTION("flat"));
                    const flat3 = await railIs("flat", false);
                    await polishNap(SETTLE_MS);
                    const menu3 = await read(MENU);
                    await shot(h, "3-panel-none-picked");
                    await click(h, BUTTON);
                    const closed3 = await until(`document.querySelector("[data-rail-mode-menu]") == null`, 5000);
                    await polishNap(SETTLE_MS);
                    const s3 = await read(SPLIT);
                    const rail3 = await read(RAIL);
                    const atom3 = await treeMode(h);
                    const stored3 = await storedMode(h);
                    await shot(h, "3-no-grouping");
                    const settings3 = await settingsRow();
                    await shot(h, "3b-settings-agent-list");
                    await h.goto("agent");
                    const c3 = checks();
                    c3.is("the pick landed and left the panel open", picked3 && menu3 != null, { picked3, open: menu3 != null });
                    c3.eq("None is checked there, and Auto sort went with By work", [menu3?.rows.map((r) => r.checked), menu3?.autoSort], [["false", "true", "false"], null]);
                    c3.is("the words closed it", closed3, closed3);
                    c3.eq("the button has no text", s3.text, null);
                    c3.eq("its icon is the bare panel", s3.icon, "bare");
                    c3.eq("its tooltip", s3.title, "Agent list: no grouping");
                    c3.eq("it carries the stored word", s3.mode, "flat");
                    c3.is("the button shrank to its icon and chevron", s3.width != null && s1.width != null && s3.width < s1.width - 20, { before: s1.width, after: s3.width });
                    c3.is("the left half did not move", s3.leftText === s1.leftText && s3.left && s3.leftJoined === true, { text: s3.leftText });
                    c3.is("the rail draws No grouping: agent rows and no block divider", flat3 && rail3.mode === "flat" && rail3.dividers.length === 0 && rail3.agents >= 3, rail3);
                    c3.eq("the atom reads flat", atom3, "flat");
                    c3.eq("the stored value is still \"flat\"", stored3, "flat");
                    c3.is("Settings → Agent list offers By work, No grouping and By project", settings3.opened && JSON.stringify(settings3.labels) === JSON.stringify(["By work", "No grouping", "By project"]), settings3.labels);
                    c3.eq("and shows No grouping selected", settings3.selected, ["No grouping"]);
                    c3.is("its description names the mode No grouping, not Flat", /No grouping/.test(settings3.desc ?? "") && !/\bFlat\b/.test(settings3.desc ?? ""), settings3.desc);
                    rec("3. Picking None leaves the panel open on it (no Auto sort); closed, the button has no text and the bare icon, the rail no block divider, `agent.tree.mode` \"flat\", and Settings → Agent list is on No grouping", c3, { menu3, s3, rail3, atom3, stored3, settings3 });

                    // 4. the button is still there with no grouping; picking By work brings the dividers back
                    const there4 = await until(`document.querySelector(${q(BUTTON)}) != null`, 5000);
                    await click(h, BUTTON);
                    const open4 = await until(`document.querySelector("[data-rail-mode-menu]") != null`, 5000);
                    await polishNap(SETTLE_MS);
                    const menu4 = await read(MENU);
                    await shot(h, "4-menu-from-no-grouping");
                    const picked4 = await click(h, OPTION("work"));
                    const back4 = await railIs("work", true);
                    // a click away closes the panel (the click-away layer takes it, so nothing under it is pressed)
                    await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: 640, y: 420 });
                    for (const type of ["mousePressed", "mouseReleased"]) {
                        await h.cdp("Input.dispatchMouseEvent", { type, x: 640, y: 420, button: "left", buttons: type === "mousePressed" ? 1 : 0, clickCount: 1 });
                    }
                    const closed4 = await until(`document.querySelector("[data-rail-mode-menu]") == null`, 5000);
                    await polishNap(SETTLE_MS);
                    const s4 = await read(SPLIT);
                    const rail4 = await read(RAIL);
                    const stored4 = await storedMode(h);
                    await shot(h, "4-back-to-work");
                    const c4 = checks();
                    c4.is("the button was still there with no grouping, and opened", there4 && open4, { there4, open4 });
                    c4.eq("its panel had None checked", menu4?.rows.map((r) => r.checked), ["false", "true", "false"]);
                    c4.is("the pick landed, and a click away closed the panel", picked4 && closed4, { picked4, closed4 });
                    c4.is("the dividers are back", back4 && rail4.mode === "work" && rail4.dividers.length >= 1, rail4);
                    c4.eq("the button reads By work with the grouped icon again", [s4.text, s4.icon, s4.title], ["By work", "grouped", "Agent list: By work"]);
                    c4.eq("the stored value is work", stored4, "work");
                    rec("4. With no grouping the button is still there; picking Work brings the block dividers and the words back, and a click away closes the panel", c4, { s4, rail4, stored4 });

                    // 5. off the Agent surface the right half is gone and the project filter stands alone
                    await h.goto("code");
                    const gone5 = await until(`document.querySelector(${q(BUTTON)}) == null && document.querySelector('[data-project-switcher="bar"]') != null`, 8000);
                    await polishNap(300);
                    const s5 = await read(SPLIT);
                    await shot(h, "5-code-alone");
                    const alone5 = await read(`(() => {
                        const el = document.querySelector('[data-project-switcher="bar"]');
                        const cs = el ? getComputedStyle(el) : null;
                        const r = (p) => (cs ? parseFloat(cs[p]) : null);
                        return {
                            joined: el?.hasAttribute("data-project-switcher-joined") ?? null,
                            radius: { tl: r("borderTopLeftRadius"), tr: r("borderTopRightRadius"), br: r("borderBottomRightRadius"), bl: r("borderBottomLeftRadius") },
                            border: { right: r("borderRightWidth"), left: r("borderLeftWidth") },
                            splitMates: document.querySelector("[data-bar-split]")?.children.length ?? null,
                        };
                    })()`);
                    await h.goto("agent");
                    const back5 = await until(`document.querySelector(${q(BUTTON)}) != null`, 8000);
                    const c5 = checks();
                    c5.is("the right half is gone on Code", gone5 && !s5.right, s5);
                    c5.is("the project filter is still in the bar, not joined", s5.left && alone5.joined === false, alone5);
                    c5.is("it stands alone: every corner rounded, no rule at its right", alone5.radius.tl > 0 && alone5.radius.tr > 0 && alone5.radius.br > 0 && alone5.radius.bl > 0 && alone5.border.right === 0, alone5);
                    c5.eq("it is the only thing in its group", alone5.splitMates, 1);
                    c5.is("the right half comes back on Agent", back5, back5);
                    rec("5. On another surface (Code) the right half is gone and the project filter stands alone with both corners rounded; it joins again on Agent", c5, { s5, alone5, back5 });

                    // 6. the keyboard: Enter on the focused button opens the panel on the picked segment, → moves the pick to the
                    //    next one (applied at once, the panel stays), Escape closes it with the focus back on the button. An agent is
                    //    in focus (the idle one, so a stray Escape could only go back to the Cockpit), which is what a key the panel
                    //    failed to keep would show on.
                    await focusAgent(h, id("lone"));
                    await polishNap(SETTLE_MS);
                    const found6 = await storedMode(h);
                    const onButton6 = await read(`(() => { document.querySelector(${q(BUTTON)})?.focus(); return ${ON_BUTTON}; })()`);
                    const before6 = await surfaceState(h);
                    await key(h, "Enter", "Enter", 13);
                    const open6 = await until(`document.querySelector("[data-rail-mode-menu]") != null`, 5000);
                    await polishNap(SETTLE_MS);
                    const menu6 = await read(MENU);
                    await key(h, "ArrowRight", "ArrowRight", 39);
                    const flat6 = await railIs("flat", false);
                    await polishNap(150);
                    const down6 = await read(MENU);
                    await shot(h, "6-keyboard-menu");
                    await key(h, "Escape", "Escape", 27);
                    const closed6 = await until(`document.querySelector("[data-rail-mode-menu]") == null`, 5000);
                    await polishNap(SETTLE_MS);
                    const stored6 = await storedMode(h);
                    const atom6 = await treeMode(h);
                    const s6 = await read(SPLIT);
                    const focusBack6 = await read(ON_BUTTON);
                    const after6 = await surfaceState(h);
                    await shot(h, "6b-keyboard-picked");
                    const c6 = checks();
                    c6.eq("it started on By work with the idle agent in focus on Agent", [found6, before6.surface, before6.focus], ["work", "agent", id("lone")]);
                    c6.is("the button took the focus", onButton6, onButton6);
                    c6.is("Enter on the focused button opened the panel", open6 && menu6 != null && menu6.expanded === "true", menu6);
                    c6.eq("with the focus on the picked segment", menu6?.focused, "work");
                    c6.eq("→ moved the pick and the focus to the next segment, None, the panel still open", [down6?.focused, down6?.rows.map((r) => r.checked)], ["flat", ["false", "true", "false"]]);
                    c6.is("the rail took it at once, and Escape closed the panel", flat6 && closed6, { flat6, closed6 });
                    c6.eq("the mode is stored, and the atom agrees", [stored6, atom6], ["flat", "flat"]);
                    c6.eq("the button carries it", s6.mode, "flat");
                    c6.is("the focus is back on the button", focusBack6, focusBack6);
                    c6.eq("nothing else on the surface moved (surface, agent in focus, centre, fullscreen)", after6, before6);
                    rec("6. From the keyboard: Enter on the focused right half opens the panel on the picked segment, → moves the pick to None (the mode is stored at once), Escape closes the panel with the focus back on the button, and nothing else on Agent reacts", c6, { found6, menu6, down6, stored6, atom6, focusBack6, before6, after6 });

                    // 7. Escape in the open panel closes it with the focus on the button, and nothing else on the surface takes it (a
                    //    stray Escape on Agent goes back to the Cockpit). Then the mode goes back to what step 6 found, by the keys too:
                    //    ← from None, and Tab walks the panel round to where it started.
                    await h.ev(`document.querySelector(${q(BUTTON)})?.focus()`);
                    const before7 = await surfaceState(h);
                    await key(h, "Enter", "Enter", 13);
                    const open7 = await until(`document.querySelector("[data-rail-mode-menu]") != null`, 5000);
                    await polishNap(SETTLE_MS);
                    const menu7 = await read(MENU);
                    await key(h, "Escape", "Escape", 27);
                    const closed7 = await until(`document.querySelector("[data-rail-mode-menu]") == null`, 5000);
                    await polishNap(SETTLE_MS);
                    const focusBack7 = await read(ON_BUTTON);
                    const after7 = await surfaceState(h);
                    const s7 = await read(SPLIT);
                    const stored7 = await storedMode(h);
                    await shot(h, "7-escape-closed");
                    // the way back: a stray Escape that left the surface is walked back first, so the restore can run
                    if (after7.surface !== "agent") {
                        await h.goto("agent");
                    }
                    await until(`document.querySelector(${q(BUTTON)}) != null`, 8000);
                    await h.ev(`document.querySelector(${q(BUTTON)})?.focus()`);
                    await key(h, "Enter", "Enter", 13);
                    const reopen7 = await until(`document.querySelector("[data-rail-mode-menu]") != null`, 5000);
                    await polishNap(SETTLE_MS);
                    await key(h, "ArrowLeft", "ArrowLeft", 37);
                    const back7 = await railIs("work", true);
                    await polishNap(150);
                    const up7 = await read(MENU);
                    // Tab from the pick through the rest of the panel (Auto sort, five chips, All settings is before the group,
                    // Review at the foot) comes round to the head and the pick again: the focus never leaves the open panel
                    const walk7 = [];
                    for (let i = 0; i < 10; i++) {
                        await key(h, "Tab", "Tab", 9);
                        walk7.push(await read(`(() => { const a = document.activeElement; return a?.getAttribute("data-rail-mode-option") ?? a?.getAttribute("data-rail-row-field") ?? (a?.hasAttribute("data-rail-auto-sort") ? "auto" : a?.hasAttribute("data-review-button") ? "review" : a?.hasAttribute("data-rail-settings-link") ? "settings" : a?.tagName ?? null); })()`));
                    }
                    await key(h, "Escape", "Escape", 27);
                    await until(`document.querySelector("[data-rail-mode-menu]") == null`, 5000);
                    await polishNap(SETTLE_MS);
                    const restored7 = await storedMode(h);
                    const c7 = checks();
                    c7.eq("the step started on Agent with the same agent in focus", [before7.surface, before7.focus], ["agent", id("lone")]);
                    c7.is("Enter opened the panel, with the focus on the picked segment, None", open7 && menu7?.focused === "flat" && menu7?.expanded === "true", menu7);
                    c7.is("Escape closed it", closed7, closed7);
                    c7.is("the focus is on the button", focusBack7, focusBack7);
                    c7.eq("nothing else on the surface reacted to the Escape (surface, agent in focus, centre, fullscreen)", after7, before7);
                    c7.eq("the Escape picked nothing: the mode and the button still read No grouping", [stored7, s7.mode], ["flat", "flat"]);
                    c7.is("the panel opened again from the keys, and ← moved the pick and the focus to Work", reopen7 && up7?.focused === "work" && up7?.rows[0]?.checked === "true", up7);
                    c7.is("the rail is back on By work, as the step found it", back7 && restored7 === found6, { back7, restored7, found6 });
                    c7.eq(
                        "Tab walks the panel and comes round inside it: Auto sort, the five chips, Review, then the head's All settings and the pick",
                        walk7,
                        ["auto", "model", "branch", "ram", "tokens", "age", "review", "settings", "work", "auto"]
                    );
                    rec("7. Escape in the open panel closes it with the focus on the button, and nothing else on Agent reacts to it (the surface, the agent in focus and its pane are unchanged); the mode is then put back by ←, and Tab keeps the focus inside the open panel", c7, { menu7, after7, before7, up7, walk7, restored7 });

                    // 8. the panel icon folds the list away and opens it again, without opening the menu, and says so in its
                    //    pressed state and title. Open, no strip stands beside the list; folded, the strip is there for the
                    //    agent dots and the peek card. A press on the icon while the menu is open folds and shuts the menu.
                    const before8 = await read(FOLD_STATE);
                    const btn8 = await read(FOLD_BUTTON);
                    const clicked8 = await click(h, FOLD);
                    const folded8 = await until(`document.querySelector("[data-agent-tree]") == null && document.querySelector('[data-agent-tree-strip="folded"]') != null`, 5000);
                    await polishNap(SETTLE_MS);
                    const menuAfter8 = await read(MENU_OPEN);
                    const after8 = await read(FOLD_STATE);
                    const pressed8 = await read(FOLD_BUTTON);
                    const stored8 = await read(`localStorage.getItem("agent.tree.folded")`);
                    await shot(h, "8-folded");
                    // with the menu open, a press on the icon unfolds and shuts the menu
                    const open8 = (await click(h, BUTTON)) && (await until(MENU_OPEN, 5000));
                    await polishNap(SETTLE_MS);
                    await click(h, FOLD);
                    const back8 = await until(`document.querySelector("[data-agent-tree]") != null && document.querySelector('[data-agent-tree-strip="folded"]') == null`, 5000);
                    const shut8 = await until(`document.querySelector("[data-rail-mode-menu]") == null`, 5000);
                    await polishNap(SETTLE_MS);
                    const end8 = await read(FOLD_STATE);
                    const endBtn8 = await read(FOLD_BUTTON);
                    // the keyboard: Enter on the focused icon folds, a second Enter opens it again, and the focus stays on it
                    await h.ev(`document.querySelector(${q(FOLD)})?.focus()`);
                    await key(h, "Enter", "Enter", 13);
                    const keyFold8 = await until(`document.querySelector('[data-agent-tree-strip="folded"]') != null`, 5000);
                    await polishNap(SETTLE_MS);
                    await key(h, "Enter", "Enter", 13);
                    const keyOpen8 = await until(`document.querySelector("[data-agent-tree]") != null && document.querySelector('[data-agent-tree-strip="folded"]') == null`, 5000);
                    await polishNap(SETTLE_MS);
                    const keyFocus8 = await read(ON_FOLD);
                    await shot(h, "8-unfolded");
                    const c8 = checks();
                    c8.eq("it started with the list open and no strip beside it", before8, { tree: true, strip: false, stripBesideOpen: false });
                    c8.eq("the icon reads Fold agents, not pressed", btn8, { title: "Fold agents", pressed: "false", state: "open" });
                    c8.is("a click on it folded the list to its strip", clicked8 && folded8, { clicked8, folded8 });
                    c8.eq("and opened no menu", menuAfter8, false);
                    c8.eq("folded, the strip is there and the list is gone", after8, { tree: false, strip: true, stripBesideOpen: false });
                    c8.eq("the icon reads Show agents, pressed", pressed8, { title: "Show agents", pressed: "true", state: "folded" });
                    c8.eq("the fold is stored", stored8, "true");
                    c8.is("with the menu open, a click on the icon opened the list and shut the menu", open8 && back8 && shut8, { open8, back8, shut8 });
                    c8.eq("open again, no strip is left beside it and the icon is not pressed", [end8, endBtn8?.pressed], [{ tree: true, strip: false, stripBesideOpen: false }, "false"]);
                    c8.is("from the keys, Enter on the icon folds and a second Enter opens, the focus staying on it", keyFold8 && keyOpen8 && keyFocus8, { keyFold8, keyOpen8, keyFocus8 });
                    rec("8. The panel icon is the fold: a click folds the list to its strip without opening the menu and reads Show agents, pressed; a click with the menu open opens the list and shuts the menu; Enter on the focused icon does the same", c8, { before8, btn8, after8, pressed8, end8, stored8 });

                    // 9. the apps hidden from the list are named in the panel, each with its Show, and nowhere else. Two running
                    //    services join the feed's list (set once it has answered, so its answer cannot land after ours), every app
                    //    starts shown, and the panel has no Hidden apps part. Hidden, both leave the list and the panel names them
                    //    with Show all; Tab walks from the pick past Auto sort and the chips to the first Show; Enter on it and a
                    //    click on the other each put a row back, the panel staying open with the focus on the pick.
                    const fed9 = await agentPage(
                        h,
                        `const S = await mod("app/view/agents/servicesstore.ts");
                        const ok = await until(() => globalStore.get(S.servicesAtom) != null, 8000);
                        globalStore.set(S.servicesAtom, [...(globalStore.get(S.servicesAtom) ?? []), ...${q(APP_LIST(ctx.now))}]);
                        for (const sid of globalStore.get(S.hiddenServicesAtom)) S.setServiceHidden(sid, false);
                        return ok;`
                    );
                    ctx.installed.services = true;
                    const rows9 = await until(`${appRow(APPS.long)} && ${appRow(APPS.short)}`, 8000);
                    await click(h, BUTTON);
                    await until(MENU_OPEN, 5000);
                    await polishNap(SETTLE_MS);
                    const none9 = await read(HIDDEN_PART);
                    await key(h, "Escape", "Escape", 27);
                    await until(`!(${MENU_OPEN})`, 5000);
                    await hideApps(h, [APPS.long, APPS.short], true);
                    const gone9 = await until(`!(${appRow(APPS.long)}) && !(${appRow(APPS.short)})`, 5000);
                    await polishNap(SETTLE_MS);
                    const foot9 = await read(HIDDEN_PART);
                    await shot(h, "9-hidden-list");
                    await h.ev(`document.querySelector(${q(BUTTON)})?.focus()`);
                    await key(h, "Enter", "Enter", 13);
                    await until(MENU_OPEN, 5000);
                    await polishNap(SETTLE_MS);
                    const both9 = await read(HIDDEN_PART);
                    await shot(h, "9-hidden-menu");
                    // the panel opens on Work: Tab passes Auto sort and the five chips and lands on the first Show
                    for (let i = 0; i < 7; i++) {
                        await key(h, "Tab", "Tab", 9);
                        await polishNap(50);
                    }
                    const walk9 = await read(HIDDEN_PART);
                    await key(h, "Enter", "Enter", 13);
                    const back9 = await until(appRow(APPS.long), 5000);
                    await polishNap(SETTLE_MS);
                    const open9 = await read(MENU_OPEN);
                    const focus9 = await read(HIDDEN_PART);
                    const still9 = await read(appRow(APPS.short));
                    // one left: no Show all; a click on its Show shows it, and the part goes
                    const one9 = await read(HIDDEN_PART);
                    await shot(h, "9-one-hidden");
                    await click(h, `[data-rail-show-app="${APPS.short}"]`);
                    const back9b = await until(appRow(APPS.short), 5000);
                    await polishNap(SETTLE_MS);
                    const after9b = await read(HIDDEN_PART);
                    const open9b = await read(MENU_OPEN);
                    await key(h, "Escape", "Escape", 27);
                    await until(`!(${MENU_OPEN})`, 5000);
                    // Show all puts both back at once
                    await hideApps(h, [APPS.long, APPS.short], true);
                    await until(`!(${appRow(APPS.long)}) && !(${appRow(APPS.short)})`, 5000);
                    await click(h, BUTTON);
                    await until(MENU_OPEN, 5000);
                    await polishNap(SETTLE_MS);
                    await click(h, `[data-rail-show-app="all"]`);
                    const all9 = await until(`${appRow(APPS.long)} && ${appRow(APPS.short)}`, 5000);
                    await polishNap(SETTLE_MS);
                    const empty9 = await read(HIDDEN_PART);
                    await key(h, "Escape", "Escape", 27);
                    await until(`!(${MENU_OPEN})`, 5000);
                    const c9 = checks();
                    c9.is("the feed answered and both apps have a row in the list", fed9 && rows9, { fed9, rows9 });
                    c9.eq("with nothing hidden the panel has no Hidden apps part", none9.part, null);
                    c9.is("hidden, both rows leave the list", gone9, gone9);
                    c9.eq("and the list draws no hidden-apps line at its foot", foot9.footLine, false);
                    c9.eq("the panel's part counts two and is named Hidden apps", [both9.part?.count, both9.part?.label, both9.part?.text], ["2", "Hidden apps", "Hidden apps"]);
                    c9.eq("its buttons: a Show for each app in the services' order, then Show all", both9.part?.rows.map((r) => r.id), [APPS.long, APPS.short, "all"]);
                    c9.eq("they read Show, Show, Show all", both9.part?.rows.map((r) => r.text), ["Show", "Show", "Show all"]);
                    c9.eq("each Show is named for its app", [both9.part?.rows[0]?.name, both9.part?.rows[1]?.name], [`Show ${APP_LIST(0)[0].name}`, "Show docs"]);
                    c9.is("the short name reads whole", both9.part?.names[1]?.text === "docs" && both9.part?.names[1]?.cut === false, both9.part?.names[1]);
                    c9.is(
                        "the long name is cut inside the panel, its Show stays inside, and the Show's title carries the name whole",
                        both9.part?.names[0]?.cut === true && both9.part?.rows[0]?.inside === true && both9.part?.rows[0]?.title === `Show ${APP_LIST(0)[0].name} in the Agent list`,
                        { name: both9.part?.names[0], row: both9.part?.rows[0] }
                    );
                    c9.eq("Tab from the pick reaches the first Show", walk9.focused, APPS.long);
                    c9.is("Enter on it put its row back, and the panel stayed open", back9 && open9, { back9, open9 });
                    c9.eq("the focus went to the pick, not out of the panel", focus9.focused, "work");
                    c9.eq("the other app is still hidden", still9, false);
                    c9.eq("with one left the part counts one and has no Show all", [one9.part?.count, one9.part?.rows.map((r) => r.id)], ["1", [APPS.short]]);
                    c9.is("a click on its Show put it back; the part went and the panel stayed, the focus on the pick", back9b && after9b.part == null && open9b && after9b.focused === "work", { back9b, open9b, after9b });
                    c9.is("Show all put both back at once", all9, all9);
                    c9.eq("with nothing hidden again the part is gone", empty9.part, null);
                    rec("9. The panel names the apps hidden from the list (Hidden apps: each name with its Show, and Show all for two or more) and only while one is hidden; the list draws no line for them; Tab reaches the Shows, and a Show from the keys or the pointer puts the row back with the panel still open and the focus on the pick", c9, { none9, both9, walk9, one9, after9b, empty9 });

                    // 10. Row shows: a chip turns a field of the agent rows off and on, the same switch Settings → Appearance →
                    //     Agent sidebar draws; All settings opens Settings on Appearance and closes the panel
                    const RAM_CHIP = `[data-rail-mode-menu] [data-rail-row-field="ram"]`;
                    const chip = () => read(`document.querySelector(${q(RAM_CHIP)})?.getAttribute("aria-pressed") ?? null`);
                    const storedFields = () => h.ev(`JSON.parse(localStorage.getItem("agent.row.fields") ?? "null")`);
                    await click(h, BUTTON);
                    await until(MENU_OPEN, 5000);
                    await polishNap(SETTLE_MS);
                    const before10 = await chip();
                    await click(h, RAM_CHIP);
                    await polishNap(150);
                    const off10 = await chip();
                    const stored10 = await storedFields();
                    const open10 = await read(MENU_OPEN);
                    await shot(h, "10-ram-off");
                    await click(h, "[data-rail-settings-link]");
                    const settings10 = await until(`document.querySelector('[data-settings-section="appearance"]') != null`, 8000);
                    const shut10 = await read(`!(${MENU_OPEN})`);
                    const switch10 = await read(`(() => {
                        const row = document.querySelector('[data-setting-row="appearance.rowram"]');
                        row?.scrollIntoView({ block: "center" });
                        return row?.querySelector('[role="switch"]')?.getAttribute("aria-checked") ?? null;
                    })()`);
                    await shot(h, "10-settings-appearance");
                    await h.goto("agent");
                    await until(`document.querySelector(${q(BUTTON)}) != null`, 8000);
                    await click(h, BUTTON);
                    await until(MENU_OPEN, 5000);
                    await polishNap(SETTLE_MS);
                    await click(h, RAM_CHIP);
                    await polishNap(150);
                    const on10 = await chip();
                    await key(h, "Escape", "Escape", 27);
                    await until(`!(${MENU_OPEN})`, 5000);
                    const c10 = checks();
                    c10.eq("RAM starts shown", before10, "true");
                    c10.eq("a click on its chip turned it off, the panel staying open", [off10, open10], ["false", true]);
                    c10.eq("the stored row fields say so", stored10?.ram, false);
                    c10.is("All settings opened Settings on Appearance and closed the panel", settings10 && shut10, { settings10, shut10 });
                    c10.eq("Settings' RAM switch reads off too", switch10, "false");
                    c10.eq("a second click turned it back on", on10, "true");
                    rec("10. A Row shows chip turns a field of the agent rows off and on (the panel staying open), the same value Settings → Appearance → Agent sidebar shows; All settings opens Settings on Appearance", c10, { before10, off10, stored10, switch10, on10 });

                    // 11. Other machines: a switch per machine takes its block out of the list at once and puts it back, and the
                    //     pick is stored; with no machine known the panel has no such part
                    const SWITCH = `[data-rail-mode-menu] [data-rail-machine="${MACHINE}"]`;
                    const machine11 = () =>
                        read(`(() => ({
                            part: document.querySelector("[data-rail-mode-menu] [data-rail-machines]")?.getAttribute("aria-label") ?? null,
                            on: document.querySelector(${q(SWITCH)})?.getAttribute("aria-checked") ?? null,
                            block: document.querySelector('[data-agent-tree] [data-peer-block="${MACHINE}"]') != null,
                            stored: JSON.parse(localStorage.getItem("agent.peer.hidden") ?? "[]"),
                            open: ${MENU_OPEN},
                        }))()`);
                    await click(h, BUTTON);
                    await until(MENU_OPEN, 5000);
                    await polishNap(SETTLE_MS);
                    const none11 = await machine11();
                    await setMachines(h, [MACHINE]);
                    await until(`document.querySelector(${q(SWITCH)}) != null`, 5000);
                    const before11 = await machine11();
                    await shot(h, "11-machine-on");
                    await click(h, SWITCH);
                    await polishNap(150);
                    const off11 = await machine11();
                    await shot(h, "11-machine-off");
                    await click(h, SWITCH);
                    await polishNap(150);
                    const on11 = await machine11();
                    await key(h, "Escape", "Escape", 27);
                    await until(`!(${MENU_OPEN})`, 5000);
                    const c11 = checks();
                    c11.eq("with no other machine known the panel has no such part", none11.part, null);
                    c11.eq("a known machine has a switch, on, and its block in the list", [before11.part, before11.on, before11.block], ["Other machines", "true", true]);
                    c11.eq("switched off, its block is gone, the pick stored and the panel still open", [off11.on, off11.block, off11.stored, off11.open], ["false", false, [MACHINE], true]);
                    c11.eq("switched on again, its block is back and nothing is stored as hidden", [on11.on, on11.block, on11.stored], ["true", true, []]);
                    rec("11. Other machines: each known machine has a switch that takes its block out of the Agent list and puts it back, the panel staying open; no part while no machine is known", c11, { none11, before11, off11, on11 });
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
                if (ctx.installed?.services) {
                    await step("take the fixture apps out", () =>
                        agentPage(
                            h,
                            `const S = await mod("app/view/agents/servicesstore.ts");
                            const ids = ${q(Object.values(APPS))};
                            globalStore.set(S.servicesAtom, (globalStore.get(S.servicesAtom) ?? []).filter((s) => !ids.includes(s.id)));
                            return true;`
                        )
                    );
                }
                if (ctx.installed?.roster) await step("restore the roster", () => restoreRoster(h));
                if (ctx.installed?.grouping) await step("take the grouping stand-in out", () => removeGrouping(h));
                if (ctx.installed?.keys) {
                    await step("restore the saved keys", async () => {
                        for (const k of LS_KEYS) {
                            const prev = ctx.prev?.[k];
                            await h.ev(prev == null ? `localStorage.removeItem(${q(k)})` : `localStorage.setItem(${q(k)}, ${q(prev)})`);
                        }
                    });
                }
                // the reload drops an open menu with the rest of the page's state
                await step("reload onto the live roster", () => ahReload(h));
                await step("go home", () => h.goto("cockpit"));
            },
        },
    ];
}
