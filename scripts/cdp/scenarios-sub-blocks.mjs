// sub-blocks: By work draws a block inside a block (docs/superpowers/specs/2026-12-14-sub-blocks-design.md D8-D11;
// frontend/app/view/agents/agenttree.tsx BlockDivider, BlockGap and openBlockMenu, agentblocks.ts, railblocks.ts,
// agentgroupstore.ts moveBlockInto / placeBlockAt / syncBlockLinks). Move into… in a block's right-click menu keeps it as a block
// of its own inside another one, drawn a step in under its parent's divider and folding with it; dragging its divider to a gap
// at a level above puts it back, and a gap among another block's children refuses the drop. Dropped on the middle of another
// block's divider (BlockInto, railblocks.ts canMoveInto), a divider moves into that block as Move into… does.
//
// The roster is a fixture the page holds (AC.setRoster), so nothing starts a process and nothing is written to ~/.claude: in
// the project arc-verify-subblocks, thesis (one own agent), evo-pov (two agents the model placed), evo-read (one agent) and SIEM
// (one agent), each but evo-pov a block made by hand (a hand place and `session:handblocks`), and an initiative with two
// agents. Every agent is idle and none of thesis's, evo-pov's or evo-read's is the one open, so no asking lift or kept row moves
// a block except where a step says (step 5 makes evo-read's agent ask). The block order is seeded so the top level reads thesis,
// evo-pov, evo-read, SIEM, the initiative. Auto sort stays off (the key is taken out), so no grouping call runs.
//
// verify.mjs pins every scenario to By project and reloads. arrange takes `agent.tree.mode` out (so the page opens on By work),
// seeds the block order, empties the unread counts and the folds, reloads, then writes the places and the made list to the
// workspace (and no links) and sets the roster. Step 8 reloads the page with the roster in public/cockpit-fixtures/active.json
// (the file the dev app reads at boot, as the line-review scenarios write theirs), since a reload takes the page's own fixture
// roster out and the rail prunes the links of blocks no live agent is in (syncBlockLinks). Teardown puts back `session:groups`,
// `session:handblocks` and `session:blockparents` as they were found, the local storage keys it touched, the fixture file and
// the roster, and reloads the page onto the live roster.

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { agentPage, setRoster, restoreRoster } from "./agent-page-fixtures.mjs";

const NAME = "sub-blocks";
const PROJECT = "arc-verify-subblocks";
const WAIT_MS = 15_000;
// the spring a block's divider and a row move on is over well before this
const SETTLE_MS = 700;
const q = JSON.stringify;
const shot = (h, step) => h.shot(`cdp-shots/${NAME}-${step}.png`);
const FIXTURE = new URL("../../public/cockpit-fixtures/active.json", import.meta.url);

const EFFORT = "fx-sb-effort";
const EFFORT_KEY = `effort:${EFFORT}`;
const THESIS = "label:thesis";
const EVO_POV = "label:evo-pov";
const EVO_READ = "label:evo-read";
const SIEM = "label:SIEM";
// the keys the scenario changes, put back in teardown: the mode, the block order, the hand order of the items, the unread
// counts, the blocks folded and Auto sort
const LS_KEYS = ["agent.tree.mode", "agent.tree.blockorder", "agent.tree.order", "agent.unread", "agent.tree.collapsedblocks", "agent.tree.autosort"];
const START_ORDER = [THESIS, EVO_POV, EVO_READ, SIEM, EFFORT_KEY];

const id = (name) => `fx-sb-${name}`;
const transcript = (name) => `C:/arc-verify/sub-blocks-${name}.jsonl`;
// laterKey (launch.ts sessionIdFromTranscript): the transcript's file name, which is how a place is filed
const session = (name) => `sub-blocks-${name}`;

// the roster: the initiative's agents first (so no agent of the blocks under test takes the focus), then thesis's own, evo-pov's
// two, evo-read's and SIEM's. `over` carries the states a step changes: er1 asking (step 5), thesis's own agent gone (step 9).
function roster(ctx, over = {}) {
    const { now } = ctx;
    const a = (name, task, state, extra = {}) => ({
        agent: "claude",
        model: "opus",
        task,
        state,
        project: PROJECT,
        id: id(name),
        name,
        transcriptPath: transcript(name),
        ...(state === "asking" ? { blockedMs: 90_000 } : { idleSince: now - 120_000 }),
        ...extra,
    });
    return [
        a("ia", "plan the initiative's first chunk", "idle", { effortId: EFFORT }),
        a("ib", "review the initiative's spec", "idle", { effortId: EFFORT }),
        ...(over.noThesisAgent ? [] : [a("th0", "thesis: the outline", "idle")]),
        a("ep1", "evo-pov: the point of view", "idle"),
        a("ep2", "evo-pov: the second reading", "idle"),
        a("er1", "evo-read: the reader", over.ask ? "asking" : "idle"),
        a("si1", "SIEM: the rule set", "idle"),
    ];
}

// where each session was put: thesis's, evo-read's and SIEM's by hand (and each of the three is in `session:handblocks`), evo-pov's
// two by the grouping model
const places = (now) => ({
    [session("th0")]: { block: THESIS, by: "hand", at: now },
    [session("ep1")]: { block: EVO_POV, by: "model", at: now },
    [session("ep2")]: { block: EVO_POV, by: "model", at: now },
    [session("er1")]: { block: EVO_READ, by: "hand", at: now },
    [session("si1")]: { block: SIEM, by: "hand", at: now },
});
const MADE = [THESIS, EVO_READ, SIEM];

// the rail as the steps read it, as the page holds it: the blocks and agent rows in document order. A divider says how deep it
// is drawn (`data-block-depth`), its count, its mark and whether it is folded; every row says its level (its wrapper's
// `data-block-level`, absent at 0) and whether it is shown: a folded block's rows stay in the list, closed to height 0 and hidden
const RAIL = `(() => {
    const tree = document.querySelector("[data-agent-tree]");
    if (tree == null) return null;
    const wrapOf = (el) => el.closest("[data-agent-active-rows] > div");
    const shownOf = (w) => w != null && w.getBoundingClientRect().height > 0 && getComputedStyle(w).visibility !== "hidden";
    const seq = [];
    for (const el of tree.querySelectorAll("[data-block-divider], [data-agent-row]")) {
        const w = wrapOf(el);
        const level = Number(w?.getAttribute("data-block-level") ?? 0);
        const shown = shownOf(w);
        if (el.hasAttribute("data-block-divider")) {
            seq.push({
                kind: "block",
                key: el.getAttribute("data-block-divider"),
                depth: Number(el.getAttribute("data-block-depth")),
                level,
                shown,
                count: Number(el.getAttribute("data-block-count")),
                countText: (el.querySelector("[data-block-count-text]")?.textContent ?? "").trim(),
                source: el.getAttribute("data-block-source"),
                icon: el.querySelector("[data-block-icon]")?.getAttribute("data-block-icon") ?? null,
                folded: el.hasAttribute("data-block-folded"),
            });
        } else {
            seq.push({ kind: "agent", id: el.getAttribute("data-agent-row"), level, shown });
        }
    }
    return { mode: document.querySelector("[data-agent-active-rows]")?.getAttribute("data-tree-mode") ?? null, seq };
})()`;

const short = (s) => String(s).replace(/^fx-sb-/, "");

// The rail as a list of lines, each block `<key>@<depth>` and each run of agents under one block at one level
// `<ids joined by +>@<level>` (ids sorted, so the order of two agents of one block is not the check's business).
// `shownOnly` leaves out the rows a fold shut.
function outline(rail, shownOnly = false) {
    const out = [];
    let run = [];
    const flush = () => {
        if (run.length > 0) out.push(`${run.map((e) => short(e.id)).sort().join("+")}@${run[0].level}`);
        run = [];
    };
    for (const e of rail?.seq ?? []) {
        if (shownOnly && !e.shown) continue;
        if (e.kind === "block") {
            flush();
            out.push(`${e.key}@${e.depth}`);
        } else {
            if (run.length > 0 && run[0].level !== e.level) flush();
            run.push(e);
        }
    }
    flush();
    return out;
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// a map of links, whatever the order its entries were written in
const sortedLinks = (m) => JSON.stringify(Object.entries(m ?? {}).sort(([a], [b]) => (a < b ? -1 : 1)));
const blockOf = (rail, key) => (rail?.seq ?? []).find((e) => e.kind === "block" && e.key === key);

// the outlines the steps expect (ids are the roster's names without the fixture prefix)
const INITIAL = [THESIS + "@0", "th0@0", EVO_POV + "@0", "ep1+ep2@0", EVO_READ + "@0", "er1@0", SIEM + "@0", "si1@0", EFFORT_KEY + "@0", "ia+ib@0"];
// step 2: evo-read inside evo-pov, its divider right under evo-pov's and before evo-pov's own agents
const IN_EVO_POV = [THESIS + "@0", "th0@0", EVO_POV + "@0", EVO_READ + "@1", "er1@1", "ep1+ep2@0", SIEM + "@0", "si1@0", EFFORT_KEY + "@0", "ia+ib@0"];
// step 3, the Prototype's board: thesis › evo-pov › evo-read; the child blocks come first, then thesis's own agent
const NESTED = [THESIS + "@0", EVO_POV + "@1", EVO_READ + "@2", "er1@2", "ep1+ep2@1", "th0@0", SIEM + "@0", "si1@0", EFFORT_KEY + "@0", "ia+ib@0"];
// step 5: thesis folded, evo-read's agent (asking) drawn alone right under its divider at its level
const FOLDED = [THESIS + "@0", "er1@0", SIEM + "@0", "si1@0", EFFORT_KEY + "@0", "ia+ib@0"];
// step 6: evo-read dragged to the top level, before SIEM
const OUT = [THESIS + "@0", EVO_POV + "@1", "ep1+ep2@1", "th0@0", EVO_READ + "@0", "er1@0", SIEM + "@0", "si1@0", EFFORT_KEY + "@0", "ia+ib@0"];
// step 9: thesis with no agent of its own, kept by evo-pov inside it
const NO_OWN = [THESIS + "@0", EVO_POV + "@1", "ep1+ep2@1", EVO_READ + "@0", "er1@0", SIEM + "@0", "si1@0", EFFORT_KEY + "@0", "ia+ib@0"];
// step 10: evo-read dropped on the middle of SIEM's divider, inside SIEM before SIEM's own agent
const INTO_SIEM = [THESIS + "@0", EVO_POV + "@1", "ep1+ep2@1", SIEM + "@0", EVO_READ + "@1", "er1@1", "si1@0", EFFORT_KEY + "@0", "ia+ib@0"];

// ---- the page's side ----

// a synthetic drag in the page: one DataTransfer for the whole drag, as rail-blocks drives it. The drag starts on the divider and
// lands on the block gap `gapSel` names (data-block-gap is the key of the block it sits above, data-block-gap-parent the level
// it belongs to, "" at the top). It says whether the gap refused (data-block-gap-refused) and whether its line lit
// (data-block-gap-on) once the drag was over it.
const dragDivider = (h, blockKey, gapSel) =>
    agentPage(
        h,
        `const dt = new DataTransfer();
        const fire = (el, type) => el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }));
        const div = () => document.querySelector('[data-block-divider="' + ${q(blockKey)} + '"]');
        const gap = () => document.querySelector(${q(gapSel)});
        if (!div()) return { started: false, why: "no divider" };
        fire(div(), "dragstart");
        const gapsUp = await until(() => gap() != null, 3000);
        let on = null;
        let refused = null;
        let parent = null;
        if (gapsUp) {
            refused = gap().hasAttribute("data-block-gap-refused");
            parent = gap().getAttribute("data-block-gap-parent");
            fire(gap(), "dragover");
            await nap(120);
            on = gap()?.hasAttribute("data-block-gap-on") ?? null;
            fire(gap(), "drop");
            await nap(250);
        }
        const again = div();
        if (again) fire(again, "dragend");
        (await mod("app/view/agents/agentdragstore.ts")).endAgentDrag();
        await nap(100);
        return { started: true, gapsUp, on, refused, parent };`
    );

// a synthetic drag of a divider over another block's divider, at heights on it as the pointer would be (`probe`: 0 its top
// edge, 0.5 its middle, 1 its bottom): the event lands on the divider and bubbles to the list's drop zone, which picks the gap
// nearest that height (treeorder.ts nearestGap), so this drives the real hit test, not a gap's own element. It says whether the
// target's middle refuses the drag (data-block-into-refused) and, at each height, what lit: the divider's middle
// (data-block-into-on) or a gap between the blocks (data-block-gap-on). The drag stays on (its DataTransfer on window), so a
// step can take its picture before dragFinish drops it.
const dragOverDivider = (h, blockKey, targetKey, probe) =>
    agentPage(
        h,
        `const dt = new DataTransfer();
        window.__subBlocksDrag = dt;
        const div = (k) => document.querySelector('[data-block-divider="' + k + '"]');
        const fireAt = (el, type, frac) => {
            const r = el.getBoundingClientRect();
            el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt, clientX: Math.round(r.left + r.width / 2), clientY: Math.round(r.top + r.height * frac) }));
        };
        const lit = () => {
            const into = document.querySelector("[data-block-into-on]");
            const gap = document.querySelector("[data-block-gap-on]");
            if (into) return { into: into.getAttribute("data-block-into") };
            if (gap) return { gap: gap.getAttribute("data-block-gap"), parent: gap.getAttribute("data-block-gap-parent") };
            return null;
        };
        if (!div(${q(blockKey)}) || !div(${q(targetKey)})) return { started: false, why: "no divider" };
        div(${q(targetKey)}).scrollIntoView({ block: "nearest" });
        div(${q(blockKey)}).dispatchEvent(new DragEvent("dragstart", { bubbles: true, cancelable: true, dataTransfer: dt }));
        const into = () => document.querySelector('[data-block-into="' + ${q(targetKey)} + '"]');
        const up = await until(() => into() != null, 3000);
        const refused = into()?.hasAttribute("data-block-into-refused") ?? null;
        const seen = {};
        for (const frac of ${q(probe)}) {
            fireAt(div(${q(targetKey)}), "dragover", frac);
            await nap(120);
            seen[frac] = lit();
        }
        return { started: true, up, refused, seen };`
    );

// ends the drag dragOverDivider left on: drops it on the target's divider at height `dropAt` (as dragOverDivider's probe), or
// with null drops nothing, then ends the drag
const dragFinish = (h, blockKey, targetKey, dropAt) =>
    agentPage(
        h,
        `const dt = window.__subBlocksDrag ?? new DataTransfer();
        delete window.__subBlocksDrag;
        const div = (k) => document.querySelector('[data-block-divider="' + k + '"]');
        const target = div(${q(targetKey)});
        if (target && ${q(dropAt)} != null) {
            const r = target.getBoundingClientRect();
            target.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt, clientX: Math.round(r.left + r.width / 2), clientY: Math.round(r.top + r.height * ${q(dropAt)}) }));
            await nap(250);
        }
        const again = div(${q(blockKey)});
        if (again) again.dispatchEvent(new DragEvent("dragend", { bubbles: true, cancelable: true, dataTransfer: dt }));
        (await mod("app/view/agents/agentdragstore.ts")).endAgentDrag();
        await nap(100);
        return true;`
    );

// the workspace's maps this scenario writes, as the page holds them
const readWorkspace = (h) =>
    agentPage(
        h,
        `const { atoms } = await mod("app/store/global-atoms.ts");
        const ws = globalStore.get(atoms.workspace);
        return {
            oid: ws?.oid ?? null,
            groups: ws?.meta?.["session:groups"] ?? null,
            made: ws?.meta?.["session:handblocks"] ?? null,
            parents: ws?.meta?.["session:blockparents"] ?? null,
        };`
    );
// the links as the rail reads them (agentgroupstore.ts blockParentsAtom: {} when there are none)
const parentsNow = (h) =>
    agentPage(h, `const S = await mod("app/view/agents/agentgroupstore.ts"); return globalStore.get(S.blockParentsAtom);`);
const blockOrderStored = (h) => h.ev(`JSON.parse(localStorage.getItem("agent.tree.blockorder") ?? "null")`);
// the agent open (the roster's focus), for a step's detail: one of the blocks under test being open would keep its row under a fold
const focusNow = (h) =>
    agentPage(h, `const model = agentsModel(); return globalStore.get(model.focusIdAtom) ?? null;`).catch(() => null);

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
// the pointer moved onto the element's centre, as the person's mouse (a row of a context menu opens its submenu on it)
async function hover(h, selector) {
    const at = await centerOf(h, selector);
    if (at == null) return false;
    await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: at.x, y: at.y });
    return true;
}
const key = async (h, name, code, vk) => {
    await h.cdp("Input.dispatchKeyEvent", { type: "keyDown", key: name, code, windowsVirtualKeyCode: vk });
    await h.cdp("Input.dispatchKeyEvent", { type: "keyUp", key: name, code, windowsVirtualKeyCode: vk });
};

const divider = (blockKey) => `[data-block-divider="${blockKey}"]`;
const menuItem = (label) => `[data-context-menu] [data-menu-item="${label}"]`;
const moveInto = (blockKey) => `[data-context-submenu] [data-move-into="${blockKey}"]`;
// the open menu's own rows (no submenu's), and the open submenu's rows with the block each one moves into
const ROOT_ITEMS = `[...document.querySelectorAll("[data-context-menu] [data-menu-item]")].filter((el) => !el.closest("[data-context-submenu]")).map((el) => el.getAttribute("data-menu-item"))`;
const SUB_ITEMS = `[...document.querySelectorAll("[data-context-submenu] [data-menu-item]")].map((el) => ({ label: el.getAttribute("data-menu-item"), key: el.getAttribute("data-move-into") }))`;

export default function (kit) {
    const { polishWaitFor, polishNap, ahReload } = kit;

    return [
        {
            name: NAME,
            surface: "agent",
            async arrange(h) {
                const ctx = { now: Date.now(), prev: {}, installed: {}, prevFixture: existsSync(FIXTURE) ? readFileSync(FIXTURE, "utf8") : null };
                // a throw past this point still returns ctx, so teardown undoes whatever was already set
                try {
                    for (const k of LS_KEYS) ctx.prev[k] = await h.ev(`localStorage.getItem(${q(k)})`);
                    // a profile that never picked a mode: the key is absent, so the page opens on By work
                    await h.ev(
                        `for (const k of ["agent.tree.mode", "agent.tree.order", "agent.unread", "agent.tree.collapsedblocks", "agent.tree.autosort"]) localStorage.removeItem(k);`
                    );
                    await h.ev(`localStorage.setItem("agent.tree.blockorder", ${q(JSON.stringify(START_ORDER))})`);
                    ctx.installed.keys = true;
                    if (!(await ahReload(h))) throw new Error("the page did not come back after the reload");
                    await h.goto("agent");
                    ctx.workspace = await readWorkspace(h);
                    if (ctx.workspace.oid == null) throw new Error("the page holds no workspace");
                    // the places and the made list go in before the roster, with no links: the steps make them
                    ctx.installed.workspace = true;
                    await h.rpc("setmeta", {
                        oref: `workspace:${ctx.workspace.oid}`,
                        meta: { "session:groups": places(ctx.now), "session:handblocks": MADE, "session:blockparents": null },
                    });
                    await agentPage(h, `await WOS.reloadWaveObject(WOS.makeORef("workspace", ${q(ctx.workspace.oid)})); return true;`);
                    await setRoster(h, roster(ctx));
                    ctx.installed.roster = true;
                } catch (e) {
                    ctx.arrangeError = String(e?.message ?? e);
                }
                return ctx;
            },
            async assert(h, ctx) {
                const steps = [];
                const rec = (step, ok, detail) => steps.push({ step, ok: ok === true, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
                if (ctx.arrangeError != null) {
                    rec("arrange the fixture roster, places and block order", false, ctx.arrangeError);
                    return steps;
                }
                const read = () => h.ev(RAIL);
                const until = (expr, ms = WAIT_MS) => polishWaitFor(h, expr, ms);
                // poll the rail until its outline (every row, or only the shown ones) is `want`; returns whether it came to be
                const waitOutline = async (want, shownOnly = false, ms = WAIT_MS) => {
                    const end = Date.now() + ms;
                    while (Date.now() < end) {
                        if (same(outline(await read(), shownOnly), want)) return true;
                        await polishNap(200);
                    }
                    return same(outline(await read(), shownOnly), want);
                };
                // poll the links until they are `want` (entries in any order)
                const waitLinks = async (want, ms = 8000) => {
                    const end = Date.now() + ms;
                    while (Date.now() < end) {
                        if (sortedLinks(await parentsNow(h)) === sortedLinks(want)) return true;
                        await polishNap(200);
                    }
                    return sortedLinks(await parentsNow(h)) === sortedLinks(want);
                };
                const closeMenu = async () => {
                    await key(h, "Escape", "Escape", 27);
                    return until(`!document.querySelector("[data-context-menu]")`, 3000);
                };
                // right-clicks a block's divider and returns what the menu holds: its own rows
                const openMenu = async (blockKey) => {
                    const right = await click(h, divider(blockKey), "right");
                    const up = right && (await until(`document.querySelector('[data-context-menu] [data-menu-item]') != null`, 5000));
                    return { up, items: up ? await h.ev(`(() => ${ROOT_ITEMS})()`) : [] };
                };
                // hovers Move into… and returns the rows of the submenu it opens
                const openMoveInto = async () => {
                    const hovered = await hover(h, menuItem("Move into…"));
                    const up = hovered && (await until(`document.querySelector("[data-context-submenu] [data-menu-item]") != null`, 5000));
                    return { up, rows: up ? await h.ev(`(() => ${SUB_ITEMS})()`) : [] };
                };
                try {
                    const start = await waitOutline(INITIAL);
                    await polishNap(SETTLE_MS);
                    const rail0 = await read();
                    const links0 = await parentsNow(h);
                    const focus0 = await focusNow(h);

                    // 1. move-into-menu: the divider of evo-read (a label block) has Rename, Merge into… and Move into…; Move into…
                    //    lists every work block but evo-read itself, in drawn order: thesis, evo-pov, SIEM and the initiative
                    const menu1 = await openMenu(EVO_READ);
                    const sub1 = menu1.up ? await openMoveInto() : { up: false, rows: [] };
                    await shot(h, "1-move-into-menu");
                    rec(
                        "1. move-into-menu: right-clicking evo-read's divider shows Rename, Merge into… and Move into…; Move into… lists thesis, evo-pov, SIEM and the initiative, not evo-read",
                        start &&
                            same(blockOf(rail0, THESIS)?.depth, 0) &&
                            Object.keys(links0).length === 0 &&
                            menu1.up &&
                            same(menu1.items, ["Rename", "Merge into…", "Move into…"]) &&
                            sub1.up &&
                            same(sub1.rows.map((r) => r.key), [THESIS, EVO_POV, SIEM, EFFORT_KEY]) &&
                            !sub1.rows.some((r) => r.key === EVO_READ),
                        { start, outline: outline(rail0), focus: focus0, links0, menu1, sub1 }
                    );

                    // 2. move-into: picking evo-pov draws evo-read's divider (depth 1) right under evo-pov's, its agent one level in,
                    //    before evo-pov's own agents; evo-pov counts 3; the workspace holds evo-read → evo-pov
                    const picked2 = sub1.up && (await click(h, moveInto(EVO_POV)));
                    const moved2 = picked2 && (await waitOutline(IN_EVO_POV));
                    await polishNap(SETTLE_MS);
                    const rail2 = await read();
                    const links2 = await parentsNow(h);
                    const ws2 = await readWorkspace(h);
                    await shot(h, "2-move-into");
                    rec(
                        "2. move-into: Move into… → evo-pov draws evo-read's divider (data-block-depth 1) right under evo-pov's with its agent at level 1, before evo-pov's own agents; evo-pov counts 3; `session:blockparents` holds evo-read → evo-pov",
                        picked2 === true &&
                            moved2 &&
                            blockOf(rail2, EVO_READ)?.depth === 1 &&
                            blockOf(rail2, EVO_READ)?.count === 1 &&
                            blockOf(rail2, EVO_POV)?.depth === 0 &&
                            blockOf(rail2, EVO_POV)?.count === 3 &&
                            blockOf(rail2, EVO_POV)?.countText === "3" &&
                            (rail2?.seq ?? []).find((e) => e.kind === "agent" && e.id === id("er1"))?.level === 1 &&
                            sortedLinks(links2) === sortedLinks({ [EVO_READ]: EVO_POV }) &&
                            sortedLinks(ws2.parents) === sortedLinks({ [EVO_READ]: EVO_POV }),
                        { picked2, moved2, outline: outline(rail2), links2, stored: ws2.parents, evoPov: blockOf(rail2, EVO_POV), evoRead: blockOf(rail2, EVO_READ) }
                    );

                    // 3. nested (the Prototype's board): Move evo-pov into thesis gives thesis (0, count 4), evo-pov (1, 3), evo-read
                    //    (2, 1), evo-read's agent (2), evo-pov's agents (1), thesis's own agent (0), then the other blocks. evo-pov's
                    //    Move into… lists neither evo-pov nor evo-read
                    const menu3 = await openMenu(EVO_POV);
                    const sub3 = menu3.up ? await openMoveInto() : { up: false, rows: [] };
                    const picked3 = sub3.up && (await click(h, moveInto(THESIS)));
                    const moved3 = picked3 && (await waitOutline(NESTED));
                    await polishNap(SETTLE_MS);
                    const rail3 = await read();
                    const links3 = await parentsNow(h);
                    // evo-pov's menu again, now that it sits inside thesis with evo-read inside it
                    const menu3b = await openMenu(EVO_POV);
                    const sub3b = menu3b.up ? await openMoveInto() : { up: false, rows: [] };
                    await shot(h, "3-nested");
                    const shut3 = await closeMenu();
                    await polishNap(SETTLE_MS);
                    // What's new's picture of this feature (CHANGELOG's big line)
                    await h.whatsnewShot("sub-blocks", { selector: "[data-agent-tree]" }).catch((e) => console.log(`whatsnew shot sub-blocks: ${e.message}`));
                    rec(
                        "3. nested: Move evo-pov into thesis gives thesis (0, count 4), evo-pov (1, 3), evo-read (2, 1), evo-read's agent (2), evo-pov's agents (1), thesis's own agent (0), then the other blocks; evo-pov's Move into… lists neither evo-pov nor evo-read",
                        picked3 === true &&
                            moved3 &&
                            blockOf(rail3, THESIS)?.depth === 0 &&
                            blockOf(rail3, THESIS)?.count === 4 &&
                            blockOf(rail3, EVO_POV)?.depth === 1 &&
                            blockOf(rail3, EVO_POV)?.count === 3 &&
                            blockOf(rail3, EVO_READ)?.depth === 2 &&
                            blockOf(rail3, EVO_READ)?.count === 1 &&
                            sortedLinks(links3) === sortedLinks({ [EVO_READ]: EVO_POV, [EVO_POV]: THESIS }) &&
                            menu3b.up &&
                            sub3b.up &&
                            same(sub3b.rows.map((r) => r.key), [THESIS, SIEM, EFFORT_KEY]) &&
                            shut3,
                        { picked3, moved3, outline: outline(rail3), links3, thesis: blockOf(rail3, THESIS), sub3b, shut3 }
                    );

                    // 4. initiative-menu: the initiative's divider has a menu with Move into… only (no Rename, no Merge: its title is the
                    //    initiative's)
                    const menu4 = await openMenu(EFFORT_KEY);
                    await shot(h, "4-initiative-menu");
                    const shut4 = menu4.up && (await closeMenu());
                    await polishNap(300);
                    rec(
                        "4. initiative-menu: the initiative's divider menu holds Move into… only",
                        menu4.up && same(menu4.items, ["Move into…"]) && shut4 === true,
                        { menu4, shut4 }
                    );

                    // 5. fold: with evo-read's agent asking, folding thesis shuts the evo-pov and evo-read dividers and the idle agents,
                    //    and draws evo-read's agent right under thesis's divider at level 0; thesis still counts 4. The step puts the
                    //    agent back to idle and opens thesis when it ends.
                    await setRoster(h, roster(ctx, { ask: true }));
                    const asking5 = await waitOutline(NESTED);
                    const toggle5 = `[data-block-toggle="${THESIS}"]`;
                    const clicked5 = await click(h, toggle5);
                    const folded5 = clicked5 && (await waitOutline(FOLDED, true));
                    await polishNap(SETTLE_MS);
                    const rail5 = await read();
                    await shot(h, "5-fold");
                    const thesis5 = blockOf(rail5, THESIS);
                    const shownRows5 = (rail5?.seq ?? []).filter((e) => e.shown).map((e) => (e.kind === "block" ? e.key : short(e.id)));
                    rec(
                        "5. fold: with evo-read's agent asking, folding thesis shuts the evo-pov and evo-read dividers and the idle agents, and draws evo-read's agent right under thesis's divider at level 0; thesis still counts 4",
                        asking5 &&
                            clicked5 === true &&
                            folded5 &&
                            thesis5?.folded === true &&
                            thesis5?.count === 4 &&
                            thesis5?.countText === "4" &&
                            !shownRows5.includes(EVO_POV) &&
                            !shownRows5.includes(EVO_READ) &&
                            !["th0", "ep1", "ep2"].some((a) => shownRows5.includes(a)) &&
                            shownRows5.indexOf("er1") === shownRows5.indexOf(THESIS) + 1,
                        { asking5, clicked5, folded5, shown: shownRows5, thesis: thesis5, outline: outline(rail5, true) }
                    );
                    // back to idle and thesis open, whatever the checks found
                    await setRoster(h, roster(ctx));
                    if (thesis5?.folded === true) await click(h, toggle5);
                    await waitOutline(NESTED);
                    await polishNap(SETTLE_MS);

                    // 6. drag-out: dragging evo-read's divider to the top-level gap before SIEM puts it at depth 0 before SIEM, still
                    //    drawn with its one agent; the workspace holds evo-read → "" (put at the top by hand); evo-pov counts 2
                    const drag6 = await dragDivider(h, EVO_READ, `[data-block-gap="${SIEM}"][data-block-gap-parent=""]`);
                    const out6 = await waitOutline(OUT);
                    await polishNap(SETTLE_MS);
                    const rail6 = await read();
                    const want6 = { [EVO_READ]: "", [EVO_POV]: THESIS };
                    const linked6 = await waitLinks(want6);
                    const ws6 = await readWorkspace(h);
                    await shot(h, "6-drag-out");
                    rec(
                        "6. drag-out: dragging evo-read's divider to the top-level gap before SIEM puts it at depth 0 before SIEM, still drawn with its one agent; `session:blockparents` holds evo-read → \"\"; evo-pov counts 2",
                        drag6.started &&
                            drag6.on === true &&
                            drag6.refused === false &&
                            drag6.parent === "" &&
                            out6 &&
                            blockOf(rail6, EVO_READ)?.depth === 0 &&
                            blockOf(rail6, EVO_READ)?.count === 1 &&
                            blockOf(rail6, EVO_POV)?.count === 2 &&
                            blockOf(rail6, THESIS)?.count === 3 &&
                            linked6 &&
                            sortedLinks(ws6.parents) === sortedLinks(want6),
                        { drag6, out6, outline: outline(rail6), linked6, stored: ws6.parents }
                    );

                    // 7. refused: dragging thesis's divider shows the gap above evo-pov's divider (a gap among thesis's own children)
                    //    with data-block-gap-refused, and a drop there changes nothing
                    const before7 = { outline: outline(await read()), links: await parentsNow(h), order: await blockOrderStored(h) };
                    const drag7 = await dragDivider(h, THESIS, `[data-block-gap="${EVO_POV}"]`);
                    await polishNap(SETTLE_MS);
                    const rail7 = await read();
                    const after7 = { outline: outline(rail7), links: await parentsNow(h), order: await blockOrderStored(h) };
                    await shot(h, "7-refused");
                    rec(
                        "7. refused: dragging thesis's divider shows the gap above evo-pov's divider with data-block-gap-refused (no line lit), and a drop there changes nothing",
                        drag7.started &&
                            drag7.gapsUp === true &&
                            drag7.refused === true &&
                            drag7.on === false &&
                            drag7.parent === THESIS &&
                            same(after7.outline, before7.outline) &&
                            same(after7.outline, OUT) &&
                            sortedLinks(after7.links) === sortedLinks(before7.links) &&
                            same(after7.order, before7.order),
                        { drag7, before7, after7 }
                    );

                    // 8. reload: after a reload the rail is as step 7 left it. The page's fixture roster goes with the reload, so it is
                    //    written to the file the dev app reads at boot first.
                    mkdirSync(new URL(".", FIXTURE), { recursive: true });
                    writeFileSync(FIXTURE, JSON.stringify(roster(ctx), null, 2));
                    ctx.installed.fixtureFile = true;
                    const back8 = await ahReload(h);
                    await h.goto("agent");
                    const same8 = back8 && (await waitOutline(OUT));
                    await polishNap(SETTLE_MS);
                    const rail8 = await read();
                    const links8 = await parentsNow(h);
                    await shot(h, "8-reload");
                    rec(
                        "8. reload: after a reload the rail is as step 7 left it (evo-read at the top level before SIEM, evo-pov inside thesis) and the links are still stored",
                        back8 === true &&
                            same8 &&
                            sortedLinks(links8) === sortedLinks({ [EVO_READ]: "", [EVO_POV]: THESIS }) &&
                            blockOf(rail8, EVO_POV)?.depth === 1 &&
                            blockOf(rail8, EVO_READ)?.depth === 0,
                        { back8, same8, outline: outline(rail8), links8 }
                    );

                    // 9. parent-no-own: with thesis's own agent off the roster, thesis stays drawn with the hand mark (the person's
                    //    nesting keeps it), evo-pov inside it, count 2
                    await setRoster(h, roster(ctx, { noThesisAgent: true }));
                    const kept9 = await waitOutline(NO_OWN);
                    await polishNap(SETTLE_MS);
                    const rail9 = await read();
                    const links9 = await parentsNow(h);
                    await shot(h, "9-parent-no-own");
                    const thesis9 = blockOf(rail9, THESIS);
                    rec(
                        "9. parent-no-own: with thesis's own agent taken off the roster, thesis stays drawn with the hand mark, evo-pov inside it, count 2",
                        kept9 &&
                            thesis9?.depth === 0 &&
                            thesis9?.source === "hand" &&
                            thesis9?.icon === "hand" &&
                            thesis9?.count === 2 &&
                            blockOf(rail9, EVO_POV)?.depth === 1 &&
                            sortedLinks(links9) === sortedLinks({ [EVO_READ]: "", [EVO_POV]: THESIS }),
                        { kept9, outline: outline(rail9), thesis9, links9 }
                    );

                    // 10. drop-into: no divider has a drop on its middle until a divider drags. Dragging evo-read's divider over SIEM's,
                    //     its top edge lights the gap above SIEM (a reorder) and its middle rings SIEM's divider; dropped on the
                    //     middle, evo-read goes inside SIEM (depth 1, before SIEM's own agent), as Move into… → SIEM would put it
                    const noneBefore10 = await h.ev(`document.querySelectorAll("[data-block-into]").length === 0`);
                    const drag10 = await dragOverDivider(h, EVO_READ, SIEM, [0.05, 0.5]);
                    await shot(h, "10-drop-into-hover");
                    await dragFinish(h, EVO_READ, SIEM, 0.5);
                    const in10 = await waitOutline(INTO_SIEM);
                    await polishNap(SETTLE_MS);
                    const rail10 = await read();
                    const want10 = { [EVO_READ]: SIEM, [EVO_POV]: THESIS };
                    const linked10 = await waitLinks(want10);
                    const noneAfter10 = await h.ev(`document.querySelectorAll("[data-block-into]").length === 0`);
                    await shot(h, "10-drop-into");
                    rec(
                        "10. drop-into: dragging evo-read's divider over SIEM's lights the gap above SIEM at its top edge and rings SIEM's divider at its middle; dropped on the middle, evo-read sits inside SIEM (depth 1, before SIEM's own agent), SIEM counts 2, `session:blockparents` holds evo-read → SIEM; no divider offers the drop before or after the drag",
                        noneBefore10 === true &&
                            drag10.started &&
                            drag10.up === true &&
                            drag10.refused === false &&
                            same(drag10.seen?.["0.05"], { gap: SIEM, parent: "" }) &&
                            same(drag10.seen?.["0.5"], { into: SIEM }) &&
                            in10 &&
                            blockOf(rail10, EVO_READ)?.depth === 1 &&
                            blockOf(rail10, SIEM)?.count === 2 &&
                            linked10 &&
                            noneAfter10 === true,
                        { noneBefore10, drag10, in10, outline: outline(rail10), linked10, links: await parentsNow(h), noneAfter10 }
                    );

                    // 11. into-refused: evo-pov dragged over the middle of thesis's divider (the block it sits in now) and thesis over
                    //     evo-pov's (a block inside it) light nothing (data-block-into-refused), and a drop there changes nothing
                    const before11 = { outline: outline(await read()), links: await parentsNow(h) };
                    const drag11a = await dragOverDivider(h, EVO_POV, THESIS, [0.5]);
                    await shot(h, "11-into-refused");
                    await dragFinish(h, EVO_POV, THESIS, 0.5);
                    const drag11b = await dragOverDivider(h, THESIS, EVO_POV, [0.5]);
                    await dragFinish(h, THESIS, EVO_POV, 0.5);
                    await polishNap(SETTLE_MS);
                    const after11 = { outline: outline(await read()), links: await parentsNow(h) };
                    rec(
                        "11. into-refused: evo-pov over the middle of thesis's divider (its parent now) and thesis over evo-pov's (inside it) are refused with nothing lit, and the drops change nothing",
                        drag11a.started &&
                            drag11a.refused === true &&
                            drag11a.seen?.["0.5"] === null &&
                            drag11b.started &&
                            drag11b.refused === true &&
                            drag11b.seen?.["0.5"] === null &&
                            same(after11.outline, before11.outline) &&
                            same(after11.outline, INTO_SIEM) &&
                            sortedLinks(after11.links) === sortedLinks(before11.links),
                        { drag11a, drag11b, before11, after11 }
                    );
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
                // a drag left half done, a menu left open
                await step("end any drag", () => agentPage(h, `(await mod("app/view/agents/agentdragstore.ts")).endAgentDrag(); return true;`));
                await step("close any menu", () => h.cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }));
                // the fixture file first, so a reload below comes back on the live roster
                if (ctx.installed?.fixtureFile) {
                    await step("put the roster file back", async () => {
                        if (ctx.prevFixture != null) writeFileSync(FIXTURE, ctx.prevFixture);
                        else rmSync(FIXTURE, { force: true });
                    });
                }
                if (ctx.installed?.roster) await step("restore the roster", () => restoreRoster(h));
                if (ctx.installed?.workspace && ctx.workspace?.oid != null) {
                    // the rail prunes links as the roster changes (syncBlockLinks): let that settle before the maps go back as found
                    await step("wait for the rail to settle", () => new Promise((r) => setTimeout(r, SETTLE_MS)));
                    await step("put the workspace's places, made list and links back", () =>
                        h.rpc("setmeta", {
                            oref: `workspace:${ctx.workspace.oid}`,
                            meta: {
                                "session:groups": ctx.workspace.groups,
                                "session:handblocks": ctx.workspace.made,
                                "session:blockparents": ctx.workspace.parents,
                            },
                        })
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
