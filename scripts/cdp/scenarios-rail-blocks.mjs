// rail-blocks: By work cuts the Agent rail into blocks, each under a divider (docs/superpowers/specs/2026-12-08-gom-nhom-agent-design.md;
// frontend/app/view/agents/agentblocks.ts, flatlist.ts blockRows, agentgroupstore.ts, railblocks.ts, agenttree.tsx BlockDivider).
// The roster is a fixture the page holds (AC.setRoster), so nothing starts a process and nothing is written to ~/.claude:
// two agents of one initiative (effortId), three that the grouping turn files under "Thesis", two under "Docs", one it files
// under a label of its own ("Solo topic", a block of one item, so it falls into Other), one it leaves out, a run with no
// lead, a board with a bubble, a service, and, from step 10 on, two sleepers (one of them in the initiative). A project of
// its own: arc-verify-blocks.
//
// The grouping turn runs for real up to the wire: it runs only once Auto sort is on (the By work menu, step 2a), the rail
// raises it, agentgroupstore.ts debounces it 3 s, and its reply is written to `session:groups` on the workspace. The page's
// RpcApi.AgentGroupCommand is replaced here by a scripted answer
// (installGrouping), the way boards-fixtures.mjs replaces the board commands, so the step runs the same on a vault with a
// Background AI key and on one without, spends no tokens, and never sends a title off the machine. The server's own paths
// (a key missing, a reply that does not parse) are Go tests (pkg/agentgroup, wshserver_agentgroup_test.go). The stub
// records every call, which step 6 reads to see what the next turn was asked.
//
// verify.mjs pins every scenario to By project and reloads. arrange takes `agent.tree.mode` out (a profile that never picked
// a mode: step 1 proves it opens on By work), seeds the block order, empties the unread counts, reloads, and records what it
// found. teardown puts each key back, restores the workspace's `session:groups`, `session:handblocks` and `session:pins` as
// they were, takes the fixtures out, and reloads the page onto the live roster.
//
// Steps 11-17 are the agent row's menu (docs/superpowers/specs/2026-12-08-rail-block-menu-design.md §3): Move to block lists
// the drawn blocks and files the agent by hand, New block… opens a name box above its row and makes a block that stays with
// one agent, which survives a reload and leaves with its last agent; Escape and an empty box change nothing; No grouping has
// no such item. They drive the real menu and name box with the pointer and the keyboard. Step 14 reloads the page, so it
// puts the scripted turn and the roster back, which a reload takes out with the rest of the page's fixtures.
// Steps 18-20 are what the pointer steps above leave: 18 is Move to block from the keyboard (↓ to the item, → into the submenu,
// ↓ to another block, Enter), 19 is By project, whose agent menu has no Move to block, and 20 is an agent with no transcript
// (a roster entry of its own, `nosess`), whose Move to block is off with its reason as the title. They run after the reload of
// step 14, on a rail with no board, run or service rows. Teardown puts `session:groups` (step 18 files an agent by hand),
// `session:handblocks`, the saved keys (the mode, which 19 changes and puts back) and the roster back as they were found.

import { agentPage, setRoster, restoreRoster } from "./agent-page-fixtures.mjs";
import { installBoardStubs, putBoard, removeBoardStubs } from "./boards-fixtures.mjs";

const NAME = "rail-blocks";
const PROJECT = "arc-verify-blocks";
const WAIT_MS = 15_000;
// a turn's window (agentgroupstore GROUPING_WINDOW_MS, 3 s) and the call after it
const TURN_MS = 20_000;
// how long the rail is watched, with Auto sort off, for a call that must not come (the turn's window is 3 s)
const NO_TURN_MS = 5_000;
// the spring a block's divider, a row and the Grouping-is-off line move on is over well before this
const SETTLE_MS = 700;
const q = JSON.stringify;
const shot = (h, step) => h.shot(`cdp-shots/${NAME}-${step}.png`);

const EFFORT = "fx-rb-effort";
const EFFORT_KEY = `effort:${EFFORT}`;
const BOARD = { project: PROJECT, id: "rb-board", name: "Blocks board" };
const BOARD_KEY = `${BOARD.project}/${BOARD.id}`;
const RUN = { lead: "rb-lead-run", worker: "rb-worker-run", dag: "rb-dag", projectpath: `C:/arc-verify/${PROJECT}` };
const SERVICE_ID = "fx-rb-service";
// the keys the scenario changes, put back in teardown: the mode, the block order, the hand order of the items, the boards
// folded, and the unread counts
const LS_KEYS = ["agent.tree.mode", "agent.tree.blockorder", "agent.tree.order", "agent.unread", "agent.tree.collapsedblocks", "agent.tree.autosort"];
// the order the blocks start in, so the asking agent's lift (step 5) and the drag (step 7) have a known order to move from
const START_ORDER = [EFFORT_KEY, "label:Thesis", "label:Docs"];
// the block Thesis becomes in step 8 (the Docs block is merged into it), and the one New block… makes in steps 13-16
const PAPERS_KEY = "label:Papers";
const HAND_NAME = "Hand made";
const HAND_KEY = `label:${HAND_NAME}`;

const id = (name) => `fx-rb-${name}`;
const transcript = (name) => `C:/arc-verify/rail-blocks-${name}.jsonl`;
// laterKey (launch.ts sessionIdFromTranscript): the transcript's file name, which is how a place is filed
const session = (name) => `rail-blocks-${name}`;

// What the scripted grouping turn answers, by session id. th3 is named Thesis too: step 6 moves it into Docs by hand, and a
// turn that wrongly asked about it again would be answered Thesis, which placeInBlock must refuse for a placed session.
const LABELS = {
    [session("th1")]: "Thesis",
    [session("th2")]: "Thesis",
    [session("th3")]: "Thesis",
    [session("dc1")]: "Docs",
    [session("dc2")]: "Docs",
    [session("solo")]: "Solo topic",
    [session("late")]: "Docs",
};

// the roster: `over` carries the states a step changes (dc2 asking, an agent that opens later)
function roster(ctx, over = {}) {
    const { now } = ctx;
    const slept = { since: now - 30 * 60_000, freedBytes: 200 * 2 ** 20 };
    const a = (name, task, state, extra = {}) => ({
        agent: "claude",
        model: "opus",
        task,
        state,
        project: PROJECT,
        id: id(name),
        name,
        transcriptPath: transcript(name),
        ...(state === "idle" ? { idleSince: now - 120_000 } : state === "asking" ? { blockedMs: 90_000 } : { activeMs: 90_000 }),
        ...extra,
    });
    return [
        a("ea", "plan the initiative's first chunk", "working", { effortId: EFFORT }),
        a("eb", "review the initiative's spec", "idle", { effortId: EFFORT }),
        a("th1", "thesis chapter one: related work", "working"),
        a("th2", "thesis chapter two: the oracle", "idle"),
        a("th3", "thesis chapter three: results", "idle"),
        a("dc1", "docs: the API guide", "working"),
        a("dc2", "docs: the changelog", over.dc2 ?? "idle"),
        a("solo", "a lone topic", "idle"),
        a("loose", "an agent the model leaves out", "idle"),
        a("bub", "board bubble", "working", { transcriptPath: undefined }),
        a("worker", "run worker", "working", { runId: RUN.worker, transcriptPath: undefined }),
        // two sleepers asleep 30 minutes (step 10): a sleeper keeps its row where it is, in its block like any agent
        ...(over.sleepers
            ? [
                  a("sleepa", "sleeper with no initiative", "idle", { sleeping: slept }),
                  a("sleepu", "sleeper in the initiative", "idle", { sleeping: slept, effortId: EFFORT }),
              ]
            : []),
        ...(over.late ? [a("late", "docs: the migration page", "working")] : []),
        ...(over.late2 ? [a("late2", "a topic nobody can name", "working")] : []),
        // an agent that heads its own item and has no transcript yet (step 20): no session id, so nothing to file in a block
        ...(over.nosess ? [a("nosess", "an agent with no transcript yet", "idle", { transcriptPath: undefined })] : []),
    ];
}

// the run with no lead (a dag naming one task whose worker run is the worker agent's), as agent-list-flat seeds it: the
// tree draws the run's row, a head that is no agent's
const runObjects = (now) => [
    {
        otype: "dag",
        oid: RUN.dag,
        version: 1,
        id: RUN.dag,
        runid: RUN.lead,
        channelid: "",
        title: "Blocks run",
        parallelism: 1,
        tasks: [{ id: "t1", label: "Cut the list", state: "running", runid: RUN.worker }],
        status: "running",
        failures: 0,
        createdts: now,
        updatedts: now,
    },
    { otype: "run", oid: RUN.lead, version: 1, goal: "fixture run with no lead", mode: "orchestrator", status: "executing", phases: [], projectpath: RUN.projectpath, dagoref: RUN.dag, createdts: now },
    { otype: "run", oid: RUN.worker, version: 1, goal: "fixture worker run", mode: "orchestrator", status: "executing", phases: [], projectpath: RUN.projectpath, dagoref: RUN.dag, createdts: now },
];

// the held service the rail lists, seeded once the feed has answered (ensureServicesFeed sets the atom from wavesrv's status)
const SERVICE = (now) => ({
    id: SERVICE_ID,
    name: "blocks service",
    command: "npm run dev",
    dir: RUN.projectpath,
    project: PROJECT,
    state: "running",
    port: 5199,
    startedms: now - 60_000,
    autostart: false,
});

// ---- the page's side ----

// what the rail draws, in document order: block dividers (with what they show), agent rows, the run row, the board row,
// an asleep group row (there should be none), services, and the Grouping-is-off line
const RAIL = `(() => {
    const tree = document.querySelector("[data-agent-tree]");
    if (tree == null) return null;
    const flat = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();
    const seq = [];
    const sel = "[data-block-divider], [data-agent-row], [data-agent-run-row], [data-tree-board], [data-asleep-group], [data-service-row], [data-grouping-off]";
    for (const el of tree.querySelectorAll(sel)) {
        if (el.hasAttribute("data-block-divider")) {
            seq.push({
                kind: "block",
                key: el.getAttribute("data-block-divider"),
                source: el.getAttribute("data-block-source"),
                count: Number(el.getAttribute("data-block-count")),
                label: flat(el.querySelector("[data-block-label]")),
                countText: flat(el.querySelector("[data-block-count-text]")),
                icon: el.querySelector("[data-block-icon]")?.getAttribute("data-block-icon") ?? null,
                rule: el.querySelector("[data-block-rule]") != null,
                project: el.hasAttribute("data-project-divider"),
            });
        } else if (el.hasAttribute("data-agent-row")) {
            seq.push({ kind: "agent", id: el.getAttribute("data-agent-row"), moved: el.hasAttribute("data-agent-moved"), mark: el.querySelector("[data-agent-moved-mark]") != null });
        } else if (el.hasAttribute("data-agent-run-row")) {
            seq.push({ kind: "run", id: el.getAttribute("data-agent-run-row") });
        } else if (el.hasAttribute("data-tree-board")) {
            seq.push({ kind: "board", id: el.getAttribute("data-tree-board") });
        } else if (el.hasAttribute("data-asleep-group")) {
            seq.push({ kind: "asleep", group: el.getAttribute("data-asleep-group"), text: flat(el) });
        } else if (el.hasAttribute("data-service-row")) {
            seq.push({ kind: "service", id: el.getAttribute("data-service-row") });
        } else {
            seq.push({ kind: "off", text: flat(el) });
        }
    }
    return {
        mode: document.querySelector("[data-agent-active-rows]")?.getAttribute("data-tree-mode") ?? null,
        seq,
    };
})()`;

// the blocks of a reading: each divider with the agent rows under it, up to the next divider
function blocksOf(rail) {
    const out = [];
    let cur = null;
    for (const e of rail?.seq ?? []) {
        if (e.kind === "block") {
            cur = { ...e, agents: [], moved: [], marked: [] };
            out.push(cur);
        } else if (e.kind === "asleep") {
            cur = null;
        } else if (e.kind === "agent" && cur != null) {
            cur.agents.push(e.id);
            if (e.moved) cur.moved.push(e.id);
            if (e.mark) cur.marked.push(e.id);
        }
    }
    return out;
}
const keysOf = (rail) => blocksOf(rail).map((b) => b.key);

// a synthetic drag in the page: one DataTransfer for the whole drag, the way agent-list-flat drives it. An item drag starts on
// the agent's row and lands on a gap (data-tree-gap, keyed by the item the gap sits above); a divider drag starts on the
// divider and lands on a block gap (data-block-gap, keyed by the block it sits above). The drag is ended by the row's own
// dragend and, as a backstop for a row that remounted under the drop, by the store's endAgentDrag.
const dragItem = (h, agentId, gapKey) =>
    agentPage(
        h,
        `const dt = new DataTransfer();
        const fire = (el, type) => el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }));
        const row = () => document.querySelector('[data-agent-row="' + ${q(agentId)} + '"]');
        const gap = () => document.querySelector('[data-tree-gap="' + ${q(gapKey)} + '"]');
        if (!row()) return { started: false, why: "no row" };
        fire(row(), "dragstart");
        const gapsUp = await until(() => gap() != null, 3000);
        let on = null;
        if (gapsUp) {
            fire(gap(), "dragover");
            await nap(120);
            on = gap()?.hasAttribute("data-tree-gap-on") ?? null;
            fire(gap(), "drop");
            await nap(250);
        }
        const again = row();
        if (again) fire(again, "dragend");
        (await mod("app/view/agents/agentdragstore.ts")).endAgentDrag();
        await nap(100);
        return { started: true, gapsUp, on };`
    );
const dragDivider = (h, blockKey, beforeKey) =>
    agentPage(
        h,
        `const dt = new DataTransfer();
        const fire = (el, type) => el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }));
        const div = () => document.querySelector('[data-block-divider="' + ${q(blockKey)} + '"]');
        const gap = () => document.querySelector('[data-block-gap="' + ${q(beforeKey)} + '"]');
        if (!div()) return { started: false, why: "no divider" };
        fire(div(), "dragstart");
        const gapsUp = await until(() => gap() != null, 3000);
        let on = null;
        if (gapsUp) {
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
        return { started: true, gapsUp, on };`
    );

// the scripted grouping turn (see the header): `st.calls` records every ask, `st.unavailable` makes it answer as a server with
// no key does
const installGrouping = (h) =>
    agentPage(
        h,
        `const { RpcApi } = await mod("app/store/wshclientapi.ts");
        const st = (window.__railBlocksGroup = { calls: [], labels: ${q(LABELS)}, unavailable: "" });
        RpcApi.AgentGroupCommand = async (_client, data) => {
            st.calls.push(structuredClone(data));
            if (st.unavailable !== "") return { labels: {}, unavailable: st.unavailable };
            const labels = {};
            for (const s of data.sessions ?? []) if (st.labels[s.sessionid] != null) labels[s.sessionid] = st.labels[s.sessionid];
            return { labels };
        };
        return true;`
    );
const removeGrouping = (h) =>
    agentPage(
        h,
        `const { RpcApi } = await mod("app/store/wshclientapi.ts");
        delete RpcApi.AgentGroupCommand;
        delete window.__railBlocksGroup;
        return true;`
    );
const groupingCalls = (h) => agentPage(h, `return window.__railBlocksGroup?.calls ?? [];`);
const setUnavailable = (h, value) =>
    agentPage(h, `if (window.__railBlocksGroup) window.__railBlocksGroup.unavailable = ${q(value)}; return true;`);

// the workspace's maps this scenario's places, hand-made blocks and pins live in, as the page holds them
const readWorkspace = (h) =>
    agentPage(
        h,
        `const { atoms } = await mod("app/store/global-atoms.ts");
        const ws = globalStore.get(atoms.workspace);
        return {
            oid: ws?.oid ?? null,
            groups: ws?.meta?.["session:groups"] ?? null,
            made: ws?.meta?.["session:handblocks"] ?? null,
            pins: ws?.meta?.["session:pins"] ?? null,
        };`
    );
// the row whose rename box is open (renamingRowAtom), null when none is
const renamingNow = (h) =>
    agentPage(h, `const R = await mod("app/view/agents/rowrenameatom.ts"); return globalStore.get(R.renamingRowAtom);`);
const placesNow = (h) =>
    agentPage(h, `const S = await mod("app/view/agents/agentgroupstore.ts"); return globalStore.get(S.blockPlacesAtom);`);
const blockOrderStored = (h) => h.ev(`JSON.parse(localStorage.getItem("agent.tree.blockorder") ?? "null")`);

// the Agent list's mode atom, read as the page holds it
const treeMode = (h) => agentPage(h, `const T = await mod("app/view/agents/treeviewstore.ts"); return globalStore.get(T.treeModeAtom);`);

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
    await h.cdp("Input.dispatchKeyEvent", { type: "keyDown", key: name, code, windowsVirtualKeyCode: vk, ...(name === "Enter" ? { text: "\r" } : {}) });
    await h.cdp("Input.dispatchKeyEvent", { type: "keyUp", key: name, code, windowsVirtualKeyCode: vk });
};

const MENU = '[data-context-menu] [data-menu-item="';
const menuItem = (label) => `${MENU}${label}"]`;
const subMenuItem = (label) => `[data-context-submenu] [data-menu-item="${label}"]`;
// the open submenu as drawn, row by row: its label, the block key an agent menu's row files into (data-move-block), whether
// the radio's dot shows (the block the agent is in), whether the row is off, and whether a rule stands between it and the
// row above
const SUBMENU = `(() => [...document.querySelectorAll("[data-context-submenu] [data-menu-item]")].map((el) => ({
    label: el.getAttribute("data-menu-item"),
    block: el.getAttribute("data-move-block"),
    checked: el.querySelector("span.rounded-full") != null,
    disabled: el.getAttribute("aria-disabled") === "true",
    afterRule: el.previousElementSibling != null && !el.previousElementSibling.hasAttribute("data-menu-item"),
})))()`;
// where the open menu's highlight stands, which the arrow keys move: the labels of the rows carrying it in the root panel, and
// (label and block key) in an open submenu. A row is lit by ITEM_ACTIVE (contextmenu.tsx), `bg-accent/12`, or `bg-error/10` for a
// danger row; there is one per level.
const HILITE = `(() => {
    const lit = [...document.querySelectorAll("[data-context-menu] [data-menu-item]")].filter(
        (el) => el.classList.contains("bg-accent/12") || el.classList.contains("bg-error/10")
    );
    return {
        root: lit.filter((el) => !el.closest("[data-context-submenu]")).map((el) => el.getAttribute("data-menu-item")),
        sub: lit.filter((el) => el.closest("[data-context-submenu]")).map((el) => ({ label: el.getAttribute("data-menu-item"), block: el.getAttribute("data-move-block") })),
    };
})()`;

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
                    // a profile that never picked a mode: the key is absent, so the page opens on By work (step 1)
                    await h.ev(`localStorage.removeItem("agent.tree.mode"); localStorage.removeItem("agent.tree.order"); localStorage.removeItem("agent.unread"); localStorage.removeItem("agent.tree.autosort");`);
                    await h.ev(`localStorage.setItem("agent.tree.blockorder", ${q(JSON.stringify(START_ORDER))})`);
                    ctx.installed.keys = true;
                    if (!(await ahReload(h))) throw new Error("the page did not come back after the reload");
                    await h.goto("agent");
                    ctx.workspace = await readWorkspace(h);
                    // the scripted turn goes in before the roster does: nothing here may reach a real model
                    await installGrouping(h);
                    ctx.installed.grouping = true;
                    await installBoardStubs(h);
                    ctx.installed.boards = true;
                    await setRoster(h, roster(ctx));
                    ctx.installed.roster = true;
                    await agentPage(
                        h,
                        `for (const obj of ${q(runObjects(ctx.now))}) {
                            const oref = WOS.makeORef(obj.otype, obj.oid);
                            await WOS.loadAndPinWaveObject(oref).catch(() => null);
                            WOS.setObjectValue(obj);
                        }
                        return true;`
                    );
                    await putBoard(h, { id: BOARD.id, name: BOARD.name, project: BOARD.project, agent: { tabid: id("bub"), title: "board bubble" } });
                    await agentPage(
                        h,
                        `const S = await mod("app/view/boards/boardbubblesstore.ts");
                        globalStore.set(S.boardBubblesAtom, ${q({ [BOARD_KEY]: [id("bub")] })});
                        return true;`
                    );
                    // the service list is the feed's: set it once the feed has answered, so its answer cannot land after ours
                    const fed = await agentPage(
                        h,
                        `const S = await mod("app/view/agents/servicesstore.ts");
                        const ok = await until(() => globalStore.get(S.servicesAtom) != null, 8000);
                        globalStore.set(S.servicesAtom, [...(globalStore.get(S.servicesAtom) ?? []), ${q(SERVICE(ctx.now))}]);
                        return ok;`
                    );
                    ctx.installed.services = true;
                    if (!fed) ctx.arrangeError = "the services feed never answered, so the fixture service was set under it";
                } catch (e) {
                    ctx.arrangeError = String(e?.message ?? e);
                }
                return ctx;
            },
            async assert(h, ctx) {
                const steps = [];
                const rec = (step, ok, detail) => steps.push({ step, ok: ok === true, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
                if (ctx.arrangeError != null) {
                    rec("arrange the fixture roster, run, board, service and scripted grouping turn", false, ctx.arrangeError);
                    return steps;
                }
                const read = () => h.ev(RAIL);
                const blocksNow = async () => blocksOf(await read());
                const until = (expr, ms = WAIT_MS) => polishWaitFor(h, expr, ms);
                // turns Auto sort on from the Sidebar panel in By work with the pointer: the switch turns on and the panel stays
                // open, and Escape shuts it. Returns what it saw.
                const turnAutoSortOn = async () => {
                    const opened = (await click(h, "[data-rail-mode-button]")) && (await until(`document.querySelector('[data-rail-auto-sort="off"]') != null`, 5000));
                    const pressed = opened && (await click(h, '[data-rail-auto-sort="off"]'));
                    const on = pressed && (await until(`document.querySelector('[data-rail-auto-sort]')?.getAttribute("aria-checked") === "true"`, 5000));
                    const stayed = on && (await h.ev(`document.querySelector("[data-rail-mode-menu]") != null`));
                    await shot(h, "2a-auto-sort-on");
                    await key(h, "Escape", "Escape", 27);
                    const shut = await until(`document.querySelector("[data-rail-mode-menu]") == null`, 5000);
                    const stored = await h.ev(`localStorage.getItem("agent.tree.autosort")`);
                    return { opened, pressed, on, stayed, shut, stored };
                };
                // poll the rail's blocks until `pred(blocks)` holds: what a row's place says is read from the blocks, not from where
                // it stands in the document (Other, below every labelled block, would read as "after" any of their dividers)
                const waitBlocks = async (pred, ms = WAIT_MS) => {
                    const end = Date.now() + ms;
                    while (Date.now() < end) {
                        if (pred(await blocksNow())) return true;
                        await polishNap(200);
                    }
                    return pred(await blocksNow());
                };
                const inBlock = (key, agent) => (blocks) => blocks.find((b) => b.key === key)?.agents.includes(agent) === true;
                // the rail has at least these dividers (keys), in no particular order
                const hasDividers = (keys) =>
                    `(() => { const have = [...document.querySelectorAll("[data-block-divider]")].map((e) => e.getAttribute("data-block-divider")); return ${q(keys)}.every((k) => have.includes(k)); })()`;
                const sameKeys = (a, b) => a.length === b.length && a.every((k, i) => k === b[i]);
                try {
                    // 1. a profile with no stored mode opens on By work; Settings → Appearance offers the three modes
                    const stored1 = await h.ev(`localStorage.getItem("agent.tree.mode")`);
                    const up1 = await until(`document.querySelector("[data-agent-active-rows]")?.getAttribute("data-tree-mode") === "work"`, 5000);
                    const atom1 = await treeMode(h);
                    await shot(h, "1-default");
                    await h.goto("settings");
                    const opened1 = await (async () => {
                        await h.ev(`document.querySelector('button[data-section="appearance"]')?.click()`);
                        return until(`document.querySelector('[data-settings-section="appearance"]') != null`, 5000);
                    })();
                    const options1 = await h.ev(`(() => {
                        const row = document.querySelector('[data-setting-row="appearance.treemode"]');
                        row?.scrollIntoView({ block: "center" });
                        // the row header's key pill is a button too (it copies the setting's key): it is not a mode
                        const buttons = [...(row?.querySelectorAll("button:not([data-key-pill])") ?? [])];
                        return { labels: buttons.map((b) => b.textContent.trim()), selected: buttons.filter((b) => b.className.includes("bg-surface-selected")).map((b) => b.textContent.trim()) };
                    })()`);
                    await shot(h, "1b-settings-agent-list");
                    const stored1b = await h.ev(`localStorage.getItem("agent.tree.mode")`);
                    await h.goto("agent");
                    rec(
                        "1. A profile with no stored `agent.tree.mode` opens on By work, and Settings → Appearance → Agent list offers By work, No grouping and By project with By work chosen (nothing is written by looking)",
                        stored1 == null &&
                            up1 &&
                            atom1 === "work" &&
                            opened1 &&
                            JSON.stringify(options1.labels) === JSON.stringify(["By work", "No grouping", "By project"]) &&
                            JSON.stringify(options1.selected) === JSON.stringify(["By work"]) &&
                            stored1b == null,
                        { stored1, up1, atom1, opened1, options1, stored1b }
                    );

                    // 2. with Auto sort off (a profile that never turned it on) nothing is filed: Other holds every agent with no
                    //    block and its divider has no Sort button. Auto sort, ticked in the By work menu, makes one call, and the
                    //    rail reads initiative, Thesis, Docs, then Other, each under a divider with its mark, label, count and rule
                    await polishNap(NO_TURN_MS);
                    const unasked2 = (await groupingCalls(h)).length === 0;
                    const noSort2 = await h.ev(`document.querySelector("[data-block-sort]") == null`);
                    await shot(h, "2a-auto-sort-off");
                    const auto2 = await turnAutoSortOn();
                    const cut2 = auto2.on && (await until(hasDividers([EFFORT_KEY, "label:Thesis", "label:Docs", "*other"]), TURN_MS));
                    rec(
                        "2a. With Auto sort off no grouping call runs and Other's divider has no Sort button; ticking Auto sort in the By work menu keeps the menu open, saves it, and makes one call",
                        unasked2 && noSort2 && auto2.stayed && auto2.shut && auto2.stored === "true" && cut2 && (await groupingCalls(h)).length === 1,
                        { unasked2, noSort2, auto2, cut2 }
                    );
                    await polishNap(SETTLE_MS);
                    const rail2 = await read();
                    const blocks2 = blocksOf(rail2);
                    const by2 = Object.fromEntries(blocks2.map((b) => [b.key, b]));
                    await shot(h, "2-blocks");
                    rec(
                        "2. By work cuts the rail into blocks in the stored order (the initiative, Thesis, Docs, Other last), each under a divider that shows its icon, its label, its count and a rule",
                        cut2 &&
                            sameKeys(keysOf(rail2), [EFFORT_KEY, "label:Thesis", "label:Docs", "*other"]) &&
                            by2[EFFORT_KEY]?.source === "effort" &&
                            by2[EFFORT_KEY]?.icon === "effort" &&
                            by2["label:Thesis"]?.source === "model" &&
                            by2["label:Thesis"]?.icon === "model" &&
                            by2["label:Thesis"]?.label === "Thesis" &&
                            by2["label:Docs"]?.label === "Docs" &&
                            by2["*other"]?.source === "other" &&
                            by2["*other"]?.icon == null &&
                            by2["*other"]?.label === "Other" &&
                            by2[EFFORT_KEY]?.count === 2 &&
                            by2["label:Thesis"]?.count === 3 &&
                            by2["label:Docs"]?.count === 2 &&
                            by2["*other"]?.count >= 2 &&
                            blocks2.every((b) => b.rule && b.countText === String(b.count) && b.label !== "" && !b.project) &&
                            [id("th1"), id("th2"), id("th3")].every((a) => (by2["label:Thesis"]?.agents ?? []).includes(a)) &&
                            [id("dc1"), id("dc2")].every((a) => (by2["label:Docs"]?.agents ?? []).includes(a)) &&
                            [id("ea"), id("eb")].every((a) => (by2[EFFORT_KEY]?.agents ?? []).includes(a)),
                        { cut2, blocks: blocks2.map(({ key: k, source, icon, label, count, countText, rule, agents }) => ({ k, source, icon, label, count, countText, rule, agents })) }
                    );

                    // 3. the heads that name their project in a flat list still do under By work: the run, the service. The board
                    //    stands in the Boards block, before Other, and its second line names the agent that drew it instead
                    const proj3 = await h.ev(`(() => {
                        const at = (sel) => document.querySelector(sel)?.getAttribute("data-tree-row-project") ?? null;
                        const rows = [...document.querySelectorAll("[data-agent-active-rows] > div")];
                        const idx = (sel) => {
                            const el = document.querySelector(sel);
                            return el == null ? -1 : rows.indexOf(el.closest("[data-agent-active-rows] > div"));
                        };
                        return {
                            boardBy: document.querySelector('[data-tree-board="${BOARD.id}"] [data-tree-board-by]')?.textContent?.trim() ?? null,
                            boardProject: at('[data-tree-board="${BOARD.id}"] [data-tree-row-project]'),
                            boardsAt: idx('[data-boards-divider="*boards"]'),
                            boardAt: idx('[data-tree-board="${BOARD.id}"]'),
                            otherAt: idx('[data-block-divider="*other"]'),
                            run: at("[data-agent-run-row] [data-tree-row-project]"),
                            service: at('[data-service-row="${SERVICE_ID}"] [data-tree-row-project]'),
                        };
                    })()`);
                    await shot(h, "3-heads-name-project");
                    // What's new's picture of this feature (CHANGELOG's big line)
                    await h.whatsnewShot("rail-blocks", { selector: "[data-agent-tree]", version: "1.17.0", pad: 8, size: { width: 640, height: 320 } }).catch((e) => console.log(`whatsnew shot rail-blocks: ${e.message}`));
                    rec(
                        "3. A run head and a service still name their project under By work; the board stands in the Boards block, before Other, its second line naming the agent that drew it",
                        proj3.run === PROJECT &&
                            proj3.service === PROJECT &&
                            proj3.boardBy === "bub" &&
                            proj3.boardProject == null &&
                            proj3.boardsAt >= 0 &&
                            proj3.boardAt === proj3.boardsAt + 1 &&
                            proj3.otherAt > proj3.boardAt,
                        proj3
                    );

                    // 4. a block holding one item falls into Other, which sits last
                    const rail4 = await read();
                    const seq4 = rail4.seq;
                    const other4 = seq4.findIndex((e) => e.kind === "block" && e.key === "*other");
                    const after4 = other4 >= 0 ? seq4.slice(other4 + 1) : null;
                    const blocks4 = blocksOf(rail4);
                    const solo4 = blocks4.find((b) => b.agents.includes(id("solo")))?.key ?? null;
                    await shot(h, "4-other-last");
                    rec(
                        "4. A block with one item (the agent filed under its own label, Solo topic) draws no divider of its own: it falls into Other, which is the last block",
                        solo4 === "*other" &&
                            !blocks4.some((b) => b.key === "label:Solo topic") &&
                            blocks4.at(-1)?.key === "*other" &&
                            after4 != null &&
                            after4.every((e) => e.kind !== "block") &&
                            blocks4.at(-1).agents.includes(id("loose")),
                        { solo4, keys: keysOf(rail4), other4, after: after4?.map((e) => e.kind) ?? null }
                    );

                    // 5. the block holding the asking agent rises to the top and drops back once it is answered
                    const before5 = keysOf(await read());
                    await setRoster(h, roster(ctx, { dc2: "asking" }));
                    const lifted5 = await until(`document.querySelector("[data-block-divider]")?.getAttribute("data-block-divider") === "label:Docs"`, 8000);
                    await polishNap(SETTLE_MS);
                    const during5 = keysOf(await read());
                    await shot(h, "5-asking-lifts-its-block");
                    await setRoster(h, roster(ctx));
                    const dropped5 = await until(`document.querySelector("[data-block-divider]")?.getAttribute("data-block-divider") === ${q(EFFORT_KEY)}`, 8000);
                    await polishNap(SETTLE_MS);
                    const after5 = keysOf(await read());
                    await shot(h, "5b-answered-drops-back");
                    rec(
                        "5. The block holding the asking agent rises to the top of the list (Other stays last) and drops back to its place when the agent is answered",
                        lifted5 &&
                            dropped5 &&
                            sameKeys(before5, [EFFORT_KEY, "label:Thesis", "label:Docs", "*other"]) &&
                            sameKeys(during5, ["label:Docs", EFFORT_KEY, "label:Thesis", "*other"]) &&
                            sameKeys(after5, [EFFORT_KEY, "label:Thesis", "label:Docs", "*other"]),
                        { before5, during5, after5 }
                    );

                    // 6. dragging an agent into another block moves it there and marks it moved by hand; the next grouping turn
                    //    leaves it there. th3 (Thesis) is dropped on the gap above dc2, a gap inside Docs.
                    const drag6 = await dragItem(h, id("th3"), `agent:${id("dc2")}`);
                    const moved6 = await waitBlocks(
                        (bs) => inBlock("label:Docs", id("th3"))(bs) && bs.find((b) => b.key === "label:Docs").moved.includes(id("th3")),
                        8000
                    );
                    await polishNap(SETTLE_MS);
                    const blocks6 = await blocksNow();
                    const docs6 = blocks6.find((b) => b.key === "label:Docs");
                    const thesis6 = blocks6.find((b) => b.key === "label:Thesis");
                    const place6 = (await placesNow(h))[session("th3")];
                    await shot(h, "6-moved-by-hand");
                    // a new agent opens: the next turn (Auto sort is on) asks about it, and not about th3 (it has a place)
                    await setRoster(h, roster(ctx, { late: true }));
                    const turned6 = await polishWaitFor(
                        h,
                        `(window.__railBlocksGroup?.calls ?? []).some((c) => (c.sessions ?? []).some((s) => s.sessionid === ${q(session("late"))}))`,
                        TURN_MS
                    );
                    const filed6 = await waitBlocks(inBlock("label:Docs", id("late")), 8000);
                    const calls6 = await groupingCalls(h);
                    const ask6 = calls6.find((c) => (c.sessions ?? []).some((s) => s.sessionid === session("late")));
                    await polishNap(SETTLE_MS);
                    const after6 = await blocksNow();
                    const docsAfter6 = after6.find((b) => b.key === "label:Docs");
                    await shot(h, "6b-next-turn-leaves-it");
                    rec(
                        "6. Dragging an agent into another block moves it there and marks it moved by hand (a hand place on the workspace); the next grouping turn asks about the new agent only, hands over the labels drawn, and leaves the moved one where it was put",
                        drag6.started &&
                            drag6.on === true &&
                            moved6 &&
                            docs6?.agents.includes(id("th3")) &&
                            docs6?.moved.includes(id("th3")) &&
                            docs6?.marked.includes(id("th3")) &&
                            !thesis6?.agents.includes(id("th3")) &&
                            thesis6?.count === 2 &&
                            docs6?.count === 3 &&
                            place6?.block === "label:Docs" &&
                            place6?.by === "hand" &&
                            turned6 &&
                            ask6 != null &&
                            !ask6.sessions.some((s) => s.sessionid === session("th3")) &&
                            ["Thesis", "Docs"].every((l) => (ask6.known ?? []).includes(l)) &&
                            !(ask6.known ?? []).includes("Other") &&
                            filed6 &&
                            docsAfter6?.agents.includes(id("th3")) &&
                            !after6.find((b) => b.key === "label:Thesis")?.agents.includes(id("th3")),
                        { drag6, moved6, docs: docs6?.agents, thesis: thesis6?.agents, place6, turned6, asked: ask6?.sessions?.map((s) => s.sessionid), known: ask6?.known, filed6, docsAfter: docsAfter6?.agents }
                    );

                    // 7. dragging a divider reorders the blocks; the agents inside each keep their order
                    const inside7 = Object.fromEntries((await blocksNow()).map((b) => [b.key, b.agents]));
                    const drag7 = await dragDivider(h, "label:Docs", EFFORT_KEY);
                    const reordered7 = await until(`document.querySelector("[data-block-divider]")?.getAttribute("data-block-divider") === "label:Docs"`, 8000);
                    await polishNap(SETTLE_MS);
                    const rail7 = await read();
                    const stored7 = await blockOrderStored(h);
                    await shot(h, "7-divider-reordered");
                    const inside7After = Object.fromEntries(blocksOf(rail7).map((b) => [b.key, b.agents]));
                    rec(
                        "7. Dragging the Docs divider above the initiative's reorders the blocks (Docs, initiative, Thesis, Other last) and writes the order; the agents inside each block keep their order",
                        drag7.started &&
                            drag7.on === true &&
                            reordered7 &&
                            sameKeys(keysOf(rail7), ["label:Docs", EFFORT_KEY, "label:Thesis", "*other"]) &&
                            Array.isArray(stored7) &&
                            stored7[0] === "label:Docs" &&
                            Object.keys(inside7).every((k) => JSON.stringify(inside7[k]) === JSON.stringify(inside7After[k])),
                        { drag7, keys: keysOf(rail7), stored7, inside7, inside7After }
                    );

                    // 8. Rename from the divider's menu renames the block everywhere; Merge into… folds one block into another
                    const menu8 = await click(h, '[data-block-divider="label:Thesis"]', "right");
                    const menuUp8 = menu8 && (await until(`!!document.querySelector('${menuItem("Rename")}')`, 5000));
                    const labels8 = await h.ev(`[...document.querySelectorAll("[data-context-menu] [data-menu-item]")].map((e) => e.getAttribute("data-menu-item"))`);
                    await shot(h, "8-divider-menu");
                    const clickedRename8 = menuUp8 && (await click(h, menuItem("Rename")));
                    const box8 = clickedRename8 && (await until(`!!document.querySelector('[data-block-rename="label:Thesis"]')`, 5000));
                    await h.ev(`(() => { const el = document.querySelector('[data-block-rename="label:Thesis"]'); el?.focus(); el?.select(); return !!el; })()`);
                    await h.cdp("Input.insertText", { text: "Papers" });
                    await shot(h, "8b-rename-box");
                    await key(h, "Enter", "Enter", 13);
                    const renamed8 = await until(`!!document.querySelector('[data-block-divider="label:Papers"]') && !document.querySelector('[data-block-divider="label:Thesis"]')`, 8000);
                    await polishNap(SETTLE_MS);
                    const rail8 = await read();
                    const papers8 = blocksOf(rail8).find((b) => b.key === "label:Papers");
                    const stored8 = await blockOrderStored(h);
                    const places8 = await placesNow(h);
                    await shot(h, "8c-renamed");
                    rec(
                        "8a. Renaming a block from its divider's menu (Rename, type, Enter) renames it everywhere: its divider, its agents' places (now by hand), and its row in the stored order",
                        menuUp8 &&
                            labels8.includes("Rename") &&
                            labels8.includes("Merge into…") &&
                            box8 &&
                            renamed8 &&
                            papers8?.label === "Papers" &&
                            papers8?.source === "hand" &&
                            [id("th1"), id("th2")].every((a) => papers8.agents.includes(a) && papers8.moved.includes(a)) &&
                            // a block made by hand shows the hand on its divider only, none on its rows
                            papers8.marked.length === 0 &&
                            Array.isArray(stored8) &&
                            stored8.includes("label:Papers") &&
                            !stored8.includes("label:Thesis") &&
                            !Object.values(places8).some((p) => p.block === "label:Thesis") &&
                            [session("th1"), session("th2")].every((s) => places8[s]?.block === "label:Papers" && places8[s]?.by === "hand"),
                        { labels8, box8, renamed8, label: papers8?.label, source: papers8?.source, agents: papers8?.agents, stored8, keys: keysOf(rail8) }
                    );

                    // Merge into…: Docs into Papers, from the divider's menu and its submenu
                    const menu8b = await click(h, '[data-block-divider="label:Docs"]', "right");
                    const mergeUp = menu8b && (await until(`!!document.querySelector('${menuItem("Merge into…")}')`, 5000));
                    await hover(h, menuItem("Merge into…"));
                    const subUp = await until(`!!document.querySelector('${subMenuItem("Papers")}')`, 5000);
                    const subLabels = await h.ev(`[...document.querySelectorAll("[data-context-submenu] [data-menu-item]")].map((e) => e.getAttribute("data-menu-item"))`);
                    await shot(h, "8d-merge-menu");
                    const clickedMerge = subUp && (await click(h, subMenuItem("Papers")));
                    const merged8 = await until(`!document.querySelector('[data-block-divider="label:Docs"]') && !!document.querySelector('[data-block-divider="label:Papers"]')`, 8000);
                    await polishNap(SETTLE_MS);
                    const rail8b = await read();
                    const papers8b = blocksOf(rail8b).find((b) => b.key === "label:Papers");
                    const stored8b = await blockOrderStored(h);
                    const wanted8b = ["th1", "th2", "th3", "dc1", "dc2", "late"].map(id);
                    await shot(h, "8e-merged");
                    rec(
                        "8b. Merge into… folds Docs into Papers: the Docs divider is gone, every one of its agents sits under Papers (all by hand now), and the stored order drops Docs and keeps Papers",
                        mergeUp &&
                            subUp &&
                            subLabels.includes("Papers") &&
                            !subLabels.includes("Other") &&
                            !subLabels.includes("Docs") &&
                            clickedMerge &&
                            merged8 &&
                            sameKeys(keysOf(rail8b), [EFFORT_KEY, "label:Papers", "*other"]) &&
                            wanted8b.every((a) => papers8b?.agents.includes(a) && papers8b?.moved.includes(a)) &&
                            papers8b?.count === wanted8b.length &&
                            papers8b?.source === "hand" &&
                            Array.isArray(stored8b) &&
                            !stored8b.includes("label:Docs") &&
                            stored8b.includes("label:Papers"),
                        { menu8b, subLabels, merged8, keys: keysOf(rail8b), agents: papers8b?.agents, count: papers8b?.count, stored8b }
                    );

                    // 9. with no Background AI key the Other block carries the line that says grouping is off, and it opens Settings → Background AI
                    await setUnavailable(h, "nokey");
                    await setRoster(h, roster(ctx, { late: true, late2: true }));
                    const off9 = await until(`!!document.querySelector("[data-grouping-off]")`, TURN_MS);
                    await polishNap(SETTLE_MS);
                    const where9 = await h.ev(`(() => {
                        const line = document.querySelector("[data-grouping-off]");
                        const other = document.querySelector('[data-block-divider="*other"]');
                        return {
                            text: (line?.textContent ?? "").replace(/\\s+/g, " ").trim(),
                            // the line is drawn in the wrapper of Other's divider, right after it
                            underOther: !!other && !!line && other.parentElement.contains(line),
                            right: !!other && !!line && !!(other.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING),
                        };
                    })()`);
                    await shot(h, "9-grouping-off");
                    const clicked9 = off9 && (await click(h, "[data-grouping-off]"));
                    const settings9 = clicked9 && (await until(`document.querySelector('[data-settings-section="headless"]') != null`, 8000));
                    const name9 = await h.ev(
                        `((document.querySelector('button[data-section="headless"]')?.textContent ?? "") + " | " + (document.querySelector('[data-settings-section="headless"]')?.textContent ?? "")).replace(/\\s+/g, " ").trim()`
                    );
                    await shot(h, "9b-background-ai");
                    await h.goto("agent");
                    rec(
                        "9. With no Background AI key the Other block carries the line that says grouping is off (right under its divider), and pressing it opens Settings → Background AI",
                        off9 && /Grouping is off/.test(where9.text) && where9.underOther && where9.right && clicked9 && settings9 && /Background AI/.test(name9),
                        { off9, where9, clicked9, settings9, name9 }
                    );

                    // 10. a sleeper keeps its row where it is: the initiative's in that block, the other among the agents, and no
                    // asleep group gathers them
                    await setRoster(h, roster(ctx, { late: true, late2: true, sleepers: true }));
                    const kept10 = await waitBlocks(inBlock(EFFORT_KEY, id("sleepu")), WAIT_MS);
                    const other10 = await until(`!!document.querySelector('[data-agent-row="${id("sleepa")}"]')`, 8000);
                    await polishNap(SETTLE_MS);
                    const rail10 = await read();
                    const effort10 = blocksOf(rail10).find((b) => b.key === EFFORT_KEY);
                    const asleep10 = rail10.seq.some((e) => e.kind === "asleep");
                    await shot(h, "10-sleepers-in-place");
                    await setRoster(h, roster(ctx, { late: true, late2: true }));
                    await until(`!document.querySelector('[data-agent-row="${id("sleepu")}"]')`, 8000);
                    rec(
                        "10. A sleeper keeps its row where it is: the initiative's sleeper in the initiative's block (counted there), the other a row of the rail, and no `N asleep` row is drawn",
                        kept10 && effort10?.agents.includes(id("sleepu")) && effort10?.count === 3 && other10 && !asleep10,
                        { kept10, effort: effort10?.agents, count: effort10?.count, other10, asleep10 }
                    );

                    // ---- the agent row's menu: Move to block and New block… ----
                    // right-click the agent's row, wait for its menu, and hover Move to block to open the submenu
                    const openMoveMenu = async (agentId) => {
                        const right = await click(h, `[data-agent-row="${agentId}"]`, "right");
                        const menu = right && (await until(`!!document.querySelector('${menuItem("Move to block")}')`, 5000));
                        const hovered = menu && (await hover(h, menuItem("Move to block")));
                        const sub = hovered && (await until(`!!document.querySelector('[data-context-submenu] [data-move-block]')`, 5000));
                        return { right, menu, sub, items: sub ? await h.ev(SUBMENU) : [] };
                    };
                    const closeMenu = async () => {
                        await key(h, "Escape", "Escape", 27);
                        return until(`!document.querySelector("[data-context-menu]")`, 3000);
                    };
                    // New block… from the open submenu, and the name box it opens above the agent's row
                    const openNameBox = async (agentId) => {
                        const clicked = await click(h, subMenuItem("New block…"));
                        const box = clicked && (await until(`!!document.querySelector('[data-new-block-row="${agentId}"] input[data-new-block-name]')`, 5000));
                        return { clicked, box };
                    };
                    const nameBoxState = (agentId) =>
                        h.ev(`(() => {
                            const row = document.querySelector('[data-agent-row="${agentId}"]');
                            const box = document.querySelector('[data-new-block-row="${agentId}"]');
                            const input = box?.querySelector("input");
                            const r = row?.getBoundingClientRect();
                            const b = box?.getBoundingClientRect();
                            return {
                                focused: input != null && document.activeElement === input,
                                placeholder: input?.getAttribute("placeholder") ?? null,
                                // the box stands right above the agent's row, with nothing drawn between them
                                above: !!r && !!b && b.bottom <= r.top + 1 && r.top - b.bottom < 16,
                                icon: box?.querySelector("[data-block-icon]")?.getAttribute("data-block-icon") ?? null,
                                // it is a row of its own, no divider yet: the rail's divider count does not move
                                dividers: document.querySelectorAll("[data-block-divider]").length,
                            };
                        })()`);
                    const everything = async () => ({
                        places: JSON.stringify(await placesNow(h)),
                        order: JSON.stringify(await blockOrderStored(h)),
                        made: JSON.stringify((await readWorkspace(h)).made),
                        keys: JSON.stringify(keysOf(await read())),
                    });
                    // the Agent list's mode, picked from the app bar's right half with the pointer (steps 17 and 19): the Sidebar
                    // panel stays open after a pick, so Escape shuts it before the step goes on
                    const setMode = async (mode) => {
                        const opened = (await click(h, "[data-rail-mode-button]")) && (await until(`document.querySelector("[data-rail-mode-menu]") != null`, 5000));
                        const picked = opened && (await click(h, `[data-rail-mode-menu] [data-rail-mode-option="${mode}"]`));
                        const drawn = picked && (await until(`document.querySelector("[data-agent-active-rows]")?.getAttribute("data-tree-mode") === ${q(mode)}`, 8000));
                        await key(h, "Escape", "Escape", 27);
                        const shut = await until(`document.querySelector("[data-rail-mode-menu]") == null`, 5000);
                        return drawn && shut;
                    };

                    // 11. Move to block on an agent's menu: every drawn block as a radio row in the rail's order, Other last, the
                    //     agent's own ticked and off, then a rule and New block…
                    const drawn11 = blocksOf(await read());
                    const menu11 = await openMoveMenu(id("solo"));
                    const rows11 = menu11.items.filter((i) => i.block != null);
                    const own11 = rows11.filter((i) => i.checked);
                    const last11 = menu11.items.at(-1);
                    await shot(h, "11-move-to-block-menu");
                    rec(
                        "11. Right-clicking an agent's row in By work offers Move to block, whose submenu lists the blocks the rail draws, in its order with Other last, the agent's own ticked and not pickable, then a rule and New block…",
                        menu11.right === true &&
                            menu11.menu === true &&
                            menu11.sub === true &&
                            sameKeys(rows11.map((i) => i.block), drawn11.map((b) => b.key)) &&
                            sameKeys(rows11.map((i) => i.label), drawn11.map((b) => b.label)) &&
                            rows11.at(-1)?.block === "*other" &&
                            own11.length === 1 &&
                            own11[0].block === drawn11.find((b) => b.agents.includes(id("solo")))?.key &&
                            own11[0].disabled &&
                            rows11.filter((i) => !i.checked).every((i) => !i.disabled) &&
                            last11?.label === "New block…" &&
                            last11?.afterRule === true &&
                            !last11?.disabled,
                        { drawn: drawn11.map((b) => ({ key: b.key, label: b.label })), items: menu11.items }
                    );

                    // 12. picking another block moves the agent under it, and its place goes from the model's to the person's
                    const before12 = await placesNow(h);
                    const pick12 = await click(h, `[data-context-submenu] [data-move-block="${PAPERS_KEY}"]`);
                    const moved12 = await waitBlocks((bs) => inBlock(PAPERS_KEY, id("solo"))(bs) && bs.find((b) => b.key === PAPERS_KEY).moved.includes(id("solo")), 8000);
                    await polishNap(SETTLE_MS);
                    const menuGone12 = await until(`!document.querySelector("[data-context-menu]")`, 3000);
                    const place12 = (await placesNow(h))[session("solo")];
                    const after12 = await blocksNow();
                    await shot(h, "12-moved-from-the-menu");
                    rec(
                        "12. Picking another block in Move to block closes the menu, moves the agent under it and files it there by hand (it was the model's place before)",
                        pick12 &&
                            moved12 &&
                            menuGone12 &&
                            before12[session("solo")]?.by === "model" &&
                            place12?.block === PAPERS_KEY &&
                            place12?.by === "hand" &&
                            !after12.find((b) => b.key === "*other")?.agents.includes(id("solo")),
                        { pick12, moved12, menuGone12, before: before12[session("solo")], place12, papers: after12.find((b) => b.key === PAPERS_KEY)?.agents }
                    );

                    // 13. New block… opens a name box above the agent's row; a name and Enter draws a divider with a count of 1 right
                    //     before the block the agent left, the agent under it, and the workspace lists its key as made by hand
                    const papers13 = blocksOf(await read()).find((b) => b.key === PAPERS_KEY);
                    const menu13 = await openMoveMenu(id("dc2"));
                    const own13 = menu13.items.filter((i) => i.block != null && i.checked).map((i) => i.block);
                    const open13 = menu13.sub ? await openNameBox(id("dc2")) : { clicked: false, box: false };
                    // the box opens on the spring and the rows below make room as it grows: measure and shoot it once it is open
                    await polishNap(SETTLE_MS);
                    const geo13 = open13.box ? await nameBoxState(id("dc2")) : null;
                    await shot(h, "13-new-block-box");
                    await h.cdp("Input.insertText", { text: HAND_NAME });
                    const typed13 = await h.ev(`document.querySelector("[data-new-block-name]")?.value ?? null`);
                    await key(h, "Enter", "Enter", 13);
                    const made13 = await until(`!!document.querySelector('[data-block-divider="${HAND_KEY}"]')`, 8000);
                    await polishNap(SETTLE_MS);
                    const rail13 = await read();
                    const hand13 = blocksOf(rail13).find((b) => b.key === HAND_KEY);
                    const papersAfter13 = blocksOf(rail13).find((b) => b.key === PAPERS_KEY);
                    const ws13 = await readWorkspace(h);
                    const place13 = (await placesNow(h))[session("dc2")];
                    const order13 = await blockOrderStored(h);
                    const boxGone13 = await h.ev(`document.querySelector("[data-new-block-row]") == null`);
                    await shot(h, "13b-new-block");
                    rec(
                        "13. New block… opens a name box (\"Name the new block\") right above the agent's row, focused; a name and Enter draws a new divider with a count of 1 right before the block the agent left, the agent under it by hand, and `session:handblocks` holds its key",
                        menu13.sub === true &&
                            own13.length === 1 &&
                            own13[0] === PAPERS_KEY &&
                            open13.box === true &&
                            geo13?.focused === true &&
                            geo13?.placeholder === "Name the new block" &&
                            geo13?.above === true &&
                            geo13?.icon === "hand" &&
                            geo13?.dividers === drawn11.length &&
                            typed13 === HAND_NAME &&
                            made13 &&
                            boxGone13 === true &&
                            sameKeys(keysOf(rail13), [EFFORT_KEY, HAND_KEY, PAPERS_KEY, "*other"]) &&
                            hand13?.count === 1 &&
                            hand13?.countText === "1" &&
                            hand13?.source === "hand" &&
                            hand13?.label === HAND_NAME &&
                            sameKeys(hand13?.agents ?? [], [id("dc2")]) &&
                            hand13?.moved.includes(id("dc2")) &&
                            papersAfter13?.count === (papers13?.count ?? 0) - 1 &&
                            !papersAfter13?.agents.includes(id("dc2")) &&
                            place13?.block === HAND_KEY &&
                            place13?.by === "hand" &&
                            Array.isArray(ws13.made) &&
                            ws13.made.includes(HAND_KEY) &&
                            Array.isArray(order13) &&
                            order13.indexOf(HAND_KEY) >= 0 &&
                            order13.indexOf(HAND_KEY) === order13.indexOf(PAPERS_KEY) - 1,
                        { own13, open13, geo13, typed13, boxGone13, keys: keysOf(rail13), hand13, papers: [papers13?.count, papersAfter13?.count], place13, made: ws13.made, order13 }
                    );

                    // 14. the block outlives a reload: the one-row block is still drawn from the workspace's two lists
                    await h.ev(`window.__railBlocksMarker = 1`);
                    if (!(await ahReload(h))) throw new Error("the page did not come back after the reload");
                    const fresh14 = (await h.ev(`window.__railBlocksMarker ?? null`)) == null;
                    await h.goto("agent");
                    // the reload took the page's fixtures with it: the scripted turn first, then the roster
                    await installGrouping(h);
                    await setRoster(h, roster(ctx, { late: true, late2: true }));
                    const back14 = await until(hasDividers([HAND_KEY]), TURN_MS);
                    await polishNap(SETTLE_MS);
                    const rail14 = await read();
                    const hand14 = blocksOf(rail14).find((b) => b.key === HAND_KEY);
                    const ws14 = await readWorkspace(h);
                    await shot(h, "14-after-reload");
                    rec(
                        "14. After a reload the one-row block is still drawn, with its agent under it (the key is on the workspace, not in the page)",
                        fresh14 &&
                            back14 &&
                            hand14?.count === 1 &&
                            sameKeys(hand14?.agents ?? [], [id("dc2")]) &&
                            hand14?.source === "hand" &&
                            sameKeys(keysOf(rail14), [EFFORT_KEY, HAND_KEY, PAPERS_KEY, "*other"]) &&
                            Array.isArray(ws14.made) &&
                            ws14.made.includes(HAND_KEY),
                        { fresh14, back14, hand14, keys: keysOf(rail14), made: ws14.made }
                    );

                    // 15. moving that agent into another block takes the divider and the key away
                    const menu15 = await openMoveMenu(id("dc2"));
                    const own15 = menu15.items.filter((i) => i.block != null && i.checked).map((i) => i.block);
                    const pick15 = menu15.sub && (await click(h, `[data-context-submenu] [data-move-block="${PAPERS_KEY}"]`));
                    const gone15 = await until(`!document.querySelector('[data-block-divider="${HAND_KEY}"]')`, 8000);
                    await waitBlocks(inBlock(PAPERS_KEY, id("dc2")), 8000);
                    await polishNap(SETTLE_MS);
                    const rail15 = await read();
                    const ws15 = await readWorkspace(h);
                    const place15 = (await placesNow(h))[session("dc2")];
                    await shot(h, "15-block-left-with-its-agent");
                    rec(
                        "15. Moving the lone agent into another block removes the block's divider, and its key leaves `session:handblocks`",
                        menu15.sub === true &&
                            own15.length === 1 &&
                            own15[0] === HAND_KEY &&
                            pick15 &&
                            gone15 &&
                            sameKeys(keysOf(rail15), [EFFORT_KEY, PAPERS_KEY, "*other"]) &&
                            blocksOf(rail15).find((b) => b.key === PAPERS_KEY)?.agents.includes(id("dc2")) &&
                            place15?.block === PAPERS_KEY &&
                            place15?.by === "hand" &&
                            !(ws15.made ?? []).includes(HAND_KEY),
                        { own15, pick15, gone15, keys: keysOf(rail15), place15, made: ws15.made }
                    );

                    // 16. Escape in the name box changes nothing, and neither does Enter on an empty one
                    const before16 = await everything();
                    const menu16 = await openMoveMenu(id("dc2"));
                    const open16 = menu16.sub ? await openNameBox(id("dc2")) : { clicked: false, box: false };
                    await h.cdp("Input.insertText", { text: "Nope" });
                    const typed16 = await h.ev(`document.querySelector("[data-new-block-name]")?.value ?? null`);
                    await key(h, "Escape", "Escape", 27);
                    const closed16 = await until(`document.querySelector("[data-new-block-row]") == null`, 5000);
                    await polishNap(SETTLE_MS);
                    const afterEsc16 = await everything();
                    const renamingEsc16 = await renamingNow(h);
                    const menu16b = await openMoveMenu(id("dc2"));
                    const open16b = menu16b.sub ? await openNameBox(id("dc2")) : { clicked: false, box: false };
                    await key(h, "Enter", "Enter", 13);
                    const closed16b = await until(`document.querySelector("[data-new-block-row]") == null`, 5000);
                    await polishNap(SETTLE_MS);
                    const afterEmpty16 = await everything();
                    const renamingEmpty16 = await renamingNow(h);
                    await shot(h, "16-nothing-changed");
                    rec(
                        "16. Escape in the new block's name box closes it and changes nothing (no block, no place, no order, no key), and so does Enter on an empty box",
                        open16.box === true &&
                            typed16 === "Nope" &&
                            closed16 &&
                            JSON.stringify(afterEsc16) === JSON.stringify(before16) &&
                            renamingEsc16 == null &&
                            open16b.box === true &&
                            closed16b &&
                            JSON.stringify(afterEmpty16) === JSON.stringify(before16) &&
                            renamingEmpty16 == null &&
                            !afterEmpty16.keys.includes("Nope"),
                        { open16, typed16, closed16, same: JSON.stringify(afterEsc16) === JSON.stringify(before16), renamingEsc16, open16b, closed16b, sameEmpty: JSON.stringify(afterEmpty16) === JSON.stringify(before16), renamingEmpty16, before16, afterEsc16, afterEmpty16 }
                    );

                    // 17. In No grouping the agent's menu has no Move to block (read as the menu opens), and By work brings it back
                    const flat17 = await setMode("flat");
                    const right17 = await click(h, `[data-agent-row="${id("th1")}"]`, "right");
                    const menu17 = right17 && (await until(`!!document.querySelector('${menuItem("Rename")}')`, 5000));
                    const labels17 = await h.ev(`[...document.querySelectorAll("[data-context-menu] [data-menu-item]")].map((e) => e.getAttribute("data-menu-item"))`);
                    await shot(h, "17-no-grouping-menu");
                    await closeMenu();
                    const work17 = await setMode("work");
                    const rightBack17 = await click(h, `[data-agent-row="${id("th1")}"]`, "right");
                    const labelsBack17 = rightBack17 ? await h.ev(`[...document.querySelectorAll("[data-context-menu] [data-menu-item]")].map((e) => e.getAttribute("data-menu-item"))`) : [];
                    await closeMenu();
                    rec(
                        "17. In No grouping the agent's menu has no Move to block (the mode is read as the menu opens), and back in By work it is there again",
                        flat17 === true &&
                            menu17 === true &&
                            labels17.includes("Rename") &&
                            !labels17.includes("Move to block") &&
                            !labels17.includes("New block…") &&
                            work17 === true &&
                            labelsBack17.includes("Move to block"),
                        { flat17, menu17, labels17, work17, labelsBack17 }
                    );

                    // 18 (h). Move to block from the keyboard: the menu opens on its first row, ↓ reaches Move to block, → opens its
                    //    submenu on the first block that can be picked, ↓ moves to the next one and Enter files the agent there by
                    //    hand. `loose` stands in Other with no place of its own, so any block is a way out of it.
                    const before18 = await placesNow(h);
                    const right18 = await click(h, `[data-agent-row="${id("loose")}"]`, "right");
                    const menu18 = right18 && (await until(`!!document.querySelector('${menuItem("Move to block")}')`, 5000));
                    let lit18 = menu18 ? await h.ev(HILITE) : { root: [], sub: [] };
                    const opened18 = lit18.root;
                    let downs18 = 0;
                    while (menu18 && lit18.root[0] !== "Move to block" && downs18 < 30) {
                        await key(h, "ArrowDown", "ArrowDown", 40);
                        downs18 += 1;
                        await polishNap(60);
                        lit18 = await h.ev(HILITE);
                    }
                    const reached18 = lit18.root;
                    await key(h, "ArrowRight", "ArrowRight", 39);
                    const sub18 = await until(`!!document.querySelector('[data-context-submenu] [data-move-block]')`, 5000);
                    await polishNap(150);
                    const rows18 = sub18 ? await h.ev(SUBMENU) : [];
                    const entered18 = await h.ev(HILITE);
                    const pickable18 = rows18.filter((i) => i.block != null && !i.disabled);
                    const own18 = rows18.find((i) => i.block != null && i.checked)?.block ?? null;
                    await key(h, "ArrowDown", "ArrowDown", 40);
                    await polishNap(150);
                    const stepped18 = await h.ev(HILITE);
                    await shot(h, "18-keyboard-move-to-block");
                    const target18 = pickable18[1]?.block ?? null;
                    await key(h, "Enter", "Enter", 13);
                    const moved18 =
                        target18 != null &&
                        (await waitBlocks((bs) => inBlock(target18, id("loose"))(bs) && bs.find((b) => b.key === target18).moved.includes(id("loose")), 8000));
                    const menuGone18 = await until(`!document.querySelector("[data-context-menu]")`, 3000);
                    await polishNap(SETTLE_MS);
                    const place18 = (await placesNow(h))[session("loose")];
                    const after18 = await blocksNow();
                    await shot(h, "18b-moved-from-the-keyboard");
                    rec(
                        "18 (h). Move to block from the keyboard: ↓ from the menu's first row reaches Move to block, → opens its submenu on the first block that can be picked (the agent's own is off and skipped), ↓ moves to the next, and Enter closes the menu and files the agent under that block by hand",
                        menu18 === true &&
                            opened18[0] !== "Move to block" &&
                            downs18 >= 1 &&
                            reached18.length === 1 &&
                            reached18[0] === "Move to block" &&
                            sub18 === true &&
                            own18 != null &&
                            pickable18.length >= 2 &&
                            pickable18.every((i) => i.block !== own18) &&
                            entered18.root[0] === "Move to block" &&
                            entered18.sub.length === 1 &&
                            entered18.sub[0].block === pickable18[0].block &&
                            stepped18.sub.length === 1 &&
                            stepped18.sub[0].block === target18 &&
                            target18 !== own18 &&
                            before18[session("loose")]?.by !== "hand" &&
                            moved18 === true &&
                            menuGone18 === true &&
                            place18?.block === target18 &&
                            place18?.by === "hand" &&
                            !after18.find((b) => b.key === own18)?.agents.includes(id("loose")),
                        { menu18, opened18, downs18, reached18, sub18, own18, pickable: pickable18.map((i) => i.block), entered18, stepped18, target18, before: before18[session("loose")], moved18, menuGone18, place18, loose: after18.find((b) => b.agents.includes(id("loose")))?.key }
                    );

                    // 19 (i). By project: the agent row's menu has no Move to block, since that mode draws no blocks to move between
                    const proj19 = await setMode("project");
                    const rowUp19 = await until(`!!document.querySelector('[data-agent-row="${id("th1")}"]')`, 8000);
                    const rail19 = (await read())?.mode ?? null;
                    const right19 = rowUp19 && (await click(h, `[data-agent-row="${id("th1")}"]`, "right"));
                    const menu19 = right19 && (await until(`!!document.querySelector('${menuItem("Rename")}')`, 5000));
                    const labels19 = menu19 ? await h.ev(`[...document.querySelectorAll("[data-context-menu] [data-menu-item]")].map((e) => e.getAttribute("data-menu-item"))`) : [];
                    await shot(h, "19-by-project-menu");
                    await closeMenu();
                    // the mode back to By work, as the steps after and the teardown find it
                    const work19 = await setMode("work");
                    rec(
                        "19 (i). In By project the agent row's menu has no Move to block and no New block… (it has Rename), and By work brings the mode back",
                        proj19 === true &&
                            rail19 === "project" &&
                            rowUp19 === true &&
                            menu19 === true &&
                            labels19.includes("Rename") &&
                            !labels19.includes("Move to block") &&
                            !labels19.includes("New block…") &&
                            work19 === true,
                        { proj19, rail19, rowUp19, menu19, labels19, work19 }
                    );

                    // 20 (j). An agent that heads an item and has no transcript yet has no session to file: Move to block is on its menu,
                    //    off, and its title says why. The arrows skip it and the pointer on it opens no submenu.
                    await setRoster(h, roster(ctx, { late: true, late2: true, nosess: true }));
                    const rowUp20 = await until(`!!document.querySelector('[data-agent-row="${id("nosess")}"]')`, 8000);
                    // the new row and the ones around it move on the spring: the pointer goes where the row has settled, or it lands on a neighbour
                    await polishNap(SETTLE_MS);
                    const heads20 = (await blocksNow()).find((b) => b.agents.includes(id("nosess")))?.key ?? null;
                    const right20 = rowUp20 && (await click(h, `[data-agent-row="${id("nosess")}"]`, "right"));
                    const menu20 = right20 && (await until(`!!document.querySelector('${menuItem("Rename")}')`, 5000));
                    const item20 = menu20
                        ? await h.ev(`(() => {
                            const el = document.querySelector('${menuItem("Move to block")}');
                            return el == null ? null : { disabled: el.getAttribute("aria-disabled") === "true", title: el.getAttribute("title") };
                        })()`)
                        : null;
                    // ↓ round the whole menu once: the highlight never stands on the off row
                    const seen20 = [];
                    for (let i = 0; menu20 && i < 40; i++) {
                        await key(h, "ArrowDown", "ArrowDown", 40);
                        await polishNap(60);
                        const at = (await h.ev(HILITE)).root[0] ?? null;
                        if (seen20.length > 1 && at === seen20[0]) break;
                        seen20.push(at);
                    }
                    const hovered20 = menu20 && (await hover(h, menuItem("Move to block")));
                    await polishNap(300);
                    const submenu20 = await h.ev(`!!document.querySelector("[data-context-submenu]")`);
                    await shot(h, "20-no-transcript-menu");
                    // the menu is this agent's: Copy id, under More, shows its short id (the first 8 characters)
                    const more20 = menu20 && (await hover(h, "[data-agent-menu-more]")) && (await until(`!!document.querySelector('${subMenuItem("Copy id")}')`, 5000));
                    const copyId20 = more20 ? await h.ev(`document.querySelector('${subMenuItem("Copy id")}').textContent.trim()`) : "";
                    await closeMenu();
                    await setRoster(h, roster(ctx, { late: true, late2: true }));
                    rec(
                        "20 (j). An agent with no transcript yet, heading an item, shows Move to block off with a title saying it has no transcript; the arrow keys skip it and hovering it opens no submenu",
                        rowUp20 === true &&
                            heads20 != null &&
                            menu20 === true &&
                            item20 != null &&
                            item20.disabled === true &&
                            /no transcript/.test(item20.title ?? "") &&
                            copyId20.endsWith(id("nosess").slice(0, 8)) &&
                            seen20.length >= 3 &&
                            !seen20.includes("Move to block") &&
                            hovered20 === true &&
                            submenu20 === false,
                        { rowUp20, heads20, menu20, item20, seen20, hovered20, submenu20, more20, copyId20 }
                    );

                    // 21. a press on a block's divider folds it to the divider (its rows close on the spring), which keeps its
                    // count; an agent asking you, working or with a turn you have not read stays drawn under it (railblocks.ts
                    // foldMarks), so the divider carries no asking badge and no unread pill. A second press opens it with every
                    // row back. dc2 asks and has 2 unread turns, and the roster's working agents work: those alone stay drawn
                    // under the fold, the idle ones close.
                    await setRoster(h, roster(ctx, { late: true, late2: true, dc2: "asking" }));
                    await agentPage(
                        h,
                        `const U = await mod("app/view/agents/unreadagentsstore.ts");
                        globalStore.set(U.unreadAgentsAtom, new Map([[${q(id("dc2"))}, 2]]));
                        return true;`
                    );
                    await until(`!!document.querySelector('[data-agent-row="${id("dc2")}"]')`, 8000);
                    await polishNap(SETTLE_MS);
                    const home21 = (await blocksNow()).find((b) => b.agents.includes(id("dc2")));
                    // a folded block's rows stay in the list, closed to height 0 and hidden (foldmotion.ts shutVariants): a row
                    // is shown while its wrapper has height and is not hidden
                    const SHOWN21 = `((a) => { const r = document.querySelector('[data-agent-row="' + a + '"]'); const w = r?.closest("[data-agent-active-rows] > div"); return w != null && w.getBoundingClientRect().height > 0 && getComputedStyle(w).visibility !== "hidden"; })`;
                    const toggle21 = home21 != null ? `[data-block-toggle="${home21.key}"]` : null;
                    const div21 = home21 != null ? `document.querySelector('[data-block-divider="${home21.key}"]')` : "null";
                    const WORKING21 = new Set(["ea", "th1", "dc1", "bub", "worker", "late", "late2"].map(id));
                    const kept21 = (home21?.agents ?? []).filter((a) => a === id("dc2") || WORKING21.has(a)).sort();
                    const folded21 = toggle21 != null && (await click(h, toggle21)) && (await until(`${div21}?.hasAttribute("data-block-folded") === true && ${q(home21?.agents ?? [])}.filter(${SHOWN21}).length === ${kept21.length}`, 8000));
                    await polishNap(SETTLE_MS);
                    const shut21 = await h.ev(`(() => { const d = ${div21}; return d == null ? null : {
                        count: (d.querySelector("[data-block-count-text]")?.textContent ?? "").trim(),
                        text: (d.textContent ?? "").replace(/\\s+/g, " ").trim(),
                        expanded: d.querySelector("[data-block-toggle]")?.getAttribute("aria-expanded"),
                        unread: d.querySelector("[data-block-unread]")?.getAttribute("data-block-unread") ?? null,
                        rows: ${q(home21?.agents ?? [])}.filter(${SHOWN21}).sort(),
                        asks: (${SHOWN21})(${q(id("dc2"))}),
                    }; })()`);
                    await shot(h, "21-block-folded");
                    const opened21 = folded21 && (await click(h, toggle21)) && (await until(`${div21}?.hasAttribute("data-block-folded") === false`, 8000));
                    const back21 = opened21 && (await waitBlocks((b) => b.find((x) => x.key === home21.key)?.agents.length === home21.agents.length, 8000));
                    const unreadOpen21 = await h.ev(`${div21}?.querySelector("[data-block-unread]") != null`);
                    await agentPage(
                        h,
                        `const U = await mod("app/view/agents/unreadagentsstore.ts");
                        globalStore.set(U.unreadAgentsAtom, new Map());
                        return true;`
                    );
                    await setRoster(h, roster(ctx, { late: true, late2: true }));
                    rec(
                        "21. A press on a block's divider folds it: its idle rows go but the agents asking, working or unread inside, which stay drawn under it, and the divider keeps its count with no asking badge and no unread pill; a second press opens it with every row back",
                        home21 != null &&
                            folded21 === true &&
                            shut21 != null &&
                            kept21.length < home21.agents.length &&
                            JSON.stringify(shut21.rows) === JSON.stringify(kept21) &&
                            shut21.asks === true &&
                            shut21.count === String(home21.agents.length) &&
                            !/asking/.test(shut21.text) &&
                            shut21.unread === null &&
                            shut21.expanded === "false" &&
                            opened21 === true &&
                            back21 === true &&
                            unreadOpen21 === false,
                        { home21: home21?.key, kept21, folded21, shut21, opened21, back21, unreadOpen21 }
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
                // a drag left half done, a menu left open, a rename box left open
                await step("end any drag", () => agentPage(h, `(await mod("app/view/agents/agentdragstore.ts")).endAgentDrag(); return true;`));
                if (ctx.installed?.services) {
                    await step("take the fixture service out", () =>
                        agentPage(
                            h,
                            `const S = await mod("app/view/agents/servicesstore.ts");
                            globalStore.set(S.servicesAtom, (globalStore.get(S.servicesAtom) ?? []).filter((s) => s.id !== ${q(SERVICE_ID)}));
                            return true;`
                        )
                    );
                }
                if (ctx.installed?.boards) await step("remove the board stubs", () => removeBoardStubs(h));
                if (ctx.installed?.roster) await step("restore the roster", () => restoreRoster(h));
                if (ctx.installed?.grouping) await step("take the scripted grouping turn out", () => removeGrouping(h));
                if (ctx.workspace?.oid != null) {
                    await step("put the workspace's places and pins back", () =>
                        h.rpc("setmeta", {
                            oref: `workspace:${ctx.workspace.oid}`,
                            meta: { "session:groups": ctx.workspace.groups, "session:handblocks": ctx.workspace.made, "session:pins": ctx.workspace.pins },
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
