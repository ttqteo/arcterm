// agent-start-failed: the Agent surface's start-failure state, through a real refusal on the resync path (ported from the
// fork's commit 43835037e, onto our header and tree rows: frontend/app/view/agents/agentheader.tsx, agenttree.tsx). Two
// agent tabs made as launchAgent makes them (CreateTab, the launch meta, the tab's session meta, a pending launch). The
// failing one's block names a remote connection, which ResyncController refuses before it starts anything
// (pkg/blockcontroller/blockcontroller.go: a shell or cmd controller on a non-local connection); the booting one has no
// controller, so it never starts and stays a pending launch. Nothing runs and nothing is written to disk.
// A third tab is an agent whose process ends before it reports a session (pkg/blockcontroller keptBeforeSession: tab
// meta session:agent, no transcript path, no resume args): its block runs a command that prints a line and exits 3 at
// once, the controller keeps the block, and Chat's empty state reads it as exited with Restart (chatempty.ts). A real
// harness exiting before a session is not staged: none does that on demand at no cost, and this real process exit takes
// the same controller path. Still nothing is written to disk.
// kit is scenarios.mjs's RT_KIT (waveService, polishWaitFor).

import { randomUUID } from "node:crypto";

const NAME = "agent-start-failed";
const REMOTE_CONN = "ssh:arc-verify-none";
const REFUSAL = "remote connections are not supported";
const ROSTER_WAIT_MS = 5_000;
const REFUSAL_WAIT_MS = 10_000;
// the exiting block: node prints this line and ends with EXIT_CODE. The program has no quotes in it, so no shell's
// quoting touches the one argument; "arc-exit-line" is the regex's source, which node prints as the text.
const EXIT_LINE = "arc-exit-line";
const EXIT_CODE = 3;
const EXIT_PROGRAM = `console.log(/${EXIT_LINE}/.source);process.exit(${EXIT_CODE})`;
const EXITED_WAIT_MS = 15_000;

// the app's own module instances, and the app's one AgentsViewModel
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
    // the nav rail, not the Agent tree: with no agent yet the Agent surface renders the launch hero and no tree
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

const focusAgent = (h, tabId) =>
    pageEval(
        h,
        `const model = agentsModel();
        globalStore.set(model.focusIdAtom, ${JSON.stringify(tabId)});
        globalStore.set(model.surfaceAtom, "agent");
        return true;`
    );

// Chat or Terminal for one agent (chatmodestore.ts); "chat" drops the stored entry again
const setMode = (h, tabId, mode) =>
    pageEval(
        h,
        `const { setChatMode } = await mod("app/view/agents/chatmodestore.ts");
        setChatMode(${JSON.stringify(tabId)}, ${JSON.stringify(mode)});
        return true;`
    );

const HEADER = `document.querySelector("[data-agent-header]")`;
// the header's runtime mark carries its runtime's label as a title: "Claude Code", or "Unknown" for an agent with none
const headerState = `(() => {
    const hd = ${HEADER};
    if (!hd) return null;
    const flat = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();
    const pill = hd.querySelector("[data-agent-state-pill]");
    const err = hd.querySelector("[data-agent-start-error]");
    return {
        text: flat(hd),
        runtime: [...hd.querySelectorAll("span[title]")].map((el) => el.getAttribute("title")).find((t) => t === "Claude Code" || t === "Unknown") ?? null,
        pill: flat(pill),
        pillError: pill?.classList.contains("text-error") ?? false,
        error: err ? flat(err) : null,
    };
})()`;

// the row's glyph against the theme's error color, both as the browser computes them, and what the row says
const treeRow = (tabId) => `(() => {
    const row = document.querySelector('[data-agent-row="${tabId}"]');
    if (!row) return { row: false };
    const flat = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();
    const mark = row.querySelector("[data-tree-start-error]");
    const probe = document.createElement("span");
    probe.style.color = "var(--color-error)";
    document.body.appendChild(probe);
    const want = getComputedStyle(probe).color;
    probe.remove();
    return {
        row: true,
        text: flat(row),
        mark: mark != null,
        color: mark ? getComputedStyle(mark).color : null,
        want,
        glyphState: row.querySelector("[data-agent-glyph-state]")?.getAttribute("data-agent-glyph-state") ?? null,
    };
})()`;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Chat's empty state for one agent (chatpane.tsx ChatEmpty): its phase, the lines it shows and its Restart button
const emptyChat = (tabId) => `(() => {
    const empty = document.querySelector('[data-agent-chat="${tabId}"] [data-chat-empty]');
    if (!empty) return null;
    const flat = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();
    const btn = empty.querySelector("[data-chat-empty-restart]");
    return {
        phase: empty.getAttribute("data-chat-empty"),
        title: flat(empty.querySelector("[data-chat-empty-title]")),
        detail: flat(empty.querySelector("[data-chat-empty-detail]")),
        peek: (empty.querySelector("[data-chat-empty-peek]")?.textContent ?? "").split("\\n").filter((l) => l !== ""),
        restart: btn ? flat(btn) : null,
        restartEnabled: btn ? !btn.disabled : false,
    };
})()`;

// the exited state is up, and its peek holds the printed line (the screen read can trail the status by a second)
const exitedWithPeek = (tabId) =>
    `(() => {
        const empty = document.querySelector('[data-agent-chat="${tabId}"] [data-chat-empty="exited"]');
        return !!empty && (empty.querySelector("[data-chat-empty-peek]")?.textContent ?? "").includes(${JSON.stringify(EXIT_LINE)});
    })()`;

// the block's controller status as the app's store holds it (agentcontrollerstore.ts)
const procStatus = (h, blockId) =>
    pageEval(
        h,
        `const { getControllerStatusAtom } = await mod("app/view/agents/agentcontrollerstore.ts");
        const s = globalStore.get(getControllerStatusAtom(${JSON.stringify(blockId)}));
        return s ? { status: s.shellprocstatus, code: s.shellprocexitcode, startts: s.shellprocstartts ?? 0, exitts: s.shellprocexitts ?? 0 } : null;`
    );

// what a reload does to the store: the status events before it are lost, so Chat must read the status again
const forgetProcStatus = (h, blockId) =>
    pageEval(
        h,
        `const { getControllerStatusAtom } = await mod("app/view/agents/agentcontrollerstore.ts");
        globalStore.set(getControllerStatusAtom(${JSON.stringify(blockId)}), undefined);
        return true;`
    );

async function waitProcStatus(h, blockId, ok, ms) {
    let last = null;
    for (const deadline = Date.now() + ms; Date.now() < deadline; await sleep(150)) {
        last = await procStatus(h, blockId);
        if (ok(last)) return last;
    }
    return last;
}

// a message sent to the exited agent: Chat's box (the Lexical editor, chateditor.tsx: a contenteditable, not a textarea) and
// everything the send leaves on screen. The agent ended before it reported a session, so the send starts nothing: it ends
// in the error toast that points at Restart and the text back in the box; a bubble still pending then is the bug.
const chatBox = (tabId) => `document.querySelector('[data-agent-chat="${tabId}"] [data-agent-chat-composer] [data-chat-input]')`;
const flatText = (s) => s.replace(/\s+/g, " ").trim();
const boxText = (tabId) => `((e) => (e ? e.innerText.replace(/\\s+/g, " ").trim() : null))(${chatBox(tabId)})`;
// the Agent surface stays mounted off-screen, so the box exists while another surface shows: it takes typing only drawn
const chatBoxShown = (tabId) => `((e) => !!e && e.getClientRects().length > 0)(${chatBox(tabId)})`;

// A toast is its root (notificationtoasts.tsx data-notification-item). The root holds the body (data-notification-toast: the
// text, and what pressing it opens) and, as siblings of the body, the action buttons and the close button, so the text is
// read from the body and the action and the close from the root. The toast of a failed send is the one whose body says
// "not sent" (its title: "Message to <name> not sent").
const NOT_SENT = "not sent";
const notSentRoot = `(() => {
    const flat = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();
    return [...document.querySelectorAll("[data-notification-item]")].find((root) =>
        flat(root.querySelector("[data-notification-toast]")).includes(${JSON.stringify(NOT_SENT)})) ?? null;
})()`;
const notSentToast = `((root) => {
    if (!root) return null;
    const flat = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();
    const action = root.querySelector("[data-notification-action]");
    return {
        text: flat(root.querySelector("[data-notification-toast]")),
        action: action ? flat(action) : null,
        close: root.querySelector("[data-notification-close]") != null,
    };
})(${notSentRoot})`;
// every failed-send toast closed by its close button (a click on a root's own button), how many were there
const dismissNotSent = `(() => {
    const flat = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();
    let n = 0;
    for (const root of document.querySelectorAll("[data-notification-item]")) {
        if (!flat(root.querySelector("[data-notification-toast]")).includes(${JSON.stringify(NOT_SENT)})) continue;
        root.querySelector("[data-notification-close]")?.click();
        n++;
    }
    return n;
})()`;
// presses the failed-send toast's action button, false when it has none
const pressNotSentAction = `((root) => {
    const b = root?.querySelector("[data-notification-action]");
    if (!b) return false;
    b.click();
    return true;
})(${notSentRoot})`;

const sendState = (tabId) => `(() => {
    const chat = document.querySelector('[data-agent-chat="${tabId}"]');
    return {
        pending: chat ? chat.querySelectorAll("[data-chat-pending]").length : -1,
        box: ${boxText(tabId)},
        toast: ${notSentToast},
        phase: chat?.querySelector("[data-chat-empty]")?.getAttribute("data-chat-empty") ?? null,
        restart: !!chat?.querySelector("[data-chat-empty-restart]"),
    };
})()`;
// What the toast of a send to an agent that ended before its session says: the agent's process exited before it started a
// session, and to restart it, with a Restart action beside the body (the body's own words carry no capital "Restart"). It
// shows nothing of wavesrv's wake error (its tab id, its CLI hint).
const EXITED_WORDS = "exited before it started a session";
const RESTART_WORDS = "restart it";
const RESTART_ACTION = "Restart";
const WAKE_ERROR = "not a live agent session";
// a multi-line message can wait out the 8 s echo stage before it fails; no wake runs, so nothing waits longer
const SEND_WAIT_MS = 20_000;

// The Cockpit's Idle list (idlesection.tsx, folded until its header is pressed): its root says whether it is open, and each
// row (a <b> with the agent's name) carries a compact composer (agentcomposer.tsx AgentComposer), found by its placeholder.
// Idle rows carry no data-agent-id. A card on the grid is found by that id.
const IDLE_SECTION = `document.querySelector("[data-cockpit-surface] [data-idle-section]")`;
const idleState = `(() => {
    const s = ${IDLE_SECTION};
    if (!s) return null;
    const flat = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();
    return { open: s.hasAttribute("data-open"), names: [...s.querySelectorAll("b")].map(flat), text: flat(s) };
})()`;
const idleComposer = (name) =>
    `[...document.querySelectorAll("[data-idle-section] [data-agent-composer] textarea")].find((t) => t.placeholder === ${JSON.stringify(`message ${name}…`)})`;
const gridCard = (tabId) => `document.querySelector('[data-cockpit-surface] [data-agent-id="${tabId}"]')`;
// the agent's row in the roster the Cockpit reads (the model's agentsAtom, after the overlays): its state, and whether it still
// carries an idle stamp (the exit event's, which the Idle list's grace would hide it behind), so a failure of step 7 shows
// which side was wrong: the roster's row or the list that drew it
const rosterRow = (h, tabId) =>
    pageEval(
        h,
        `const row = globalStore.get(agentsModel().agentsAtom).find((a) => a.id === ${JSON.stringify(tabId)});
        return row ? { state: row.state, hasIdleSince: row.idleSince != null, activity: row.activity ?? null } : null;`
    );

// what wavesrv answers a wake for an agent whose controller has not ended (AgentsWakeCommand): a send that found no input
// chan on a controller still starting gets it. A layer over RpcApi answers the exited tab's wake with it, and passes every
// other call down, so the step shows the toast's wording for that case without a harness held mid-start.
const WAKE_MOCK_KEY = "__arcStartFailedWakeMock";
const installWakeNotAsleep = (h, tabId, name) =>
    pageEval(
        h,
        `const api = (await mod("app/store/wshclientapi.ts")).RpcApi;
        if (window.${WAKE_MOCK_KEY}) return "already-installed";
        const prev = api.mockClient ?? null;
        const m = { api, prev, calls: 0 };
        api.setMockRpcClient({
            mockWshRpcCall(client, command, data, opts) {
                if (command === "agentswake" && data?.tab === ${JSON.stringify(tabId)}) {
                    m.calls++;
                    return Promise.reject(new Error(${JSON.stringify(`agent "${name}" is not asleep`)}));
                }
                return prev ? prev.mockWshRpcCall(client, command, data, opts) : client.wshRpcCall(command, data, opts);
            },
            mockWshRpcStream(client, command, data, opts) {
                return prev ? prev.mockWshRpcStream(client, command, data, opts) : client.wshRpcStream(command, data, opts);
            },
        });
        window.${WAKE_MOCK_KEY} = m;
        return "installed";`
    );
const removeWakeNotAsleep = (h) =>
    h.ev(`(() => {
        const m = window.${WAKE_MOCK_KEY};
        if (!m) return "absent";
        m.api.setMockRpcClient(m.prev);
        delete window.${WAKE_MOCK_KEY};
        return "removed";
    })()`);
const wakeMockCalls = (h) => h.ev(`window.${WAKE_MOCK_KEY}?.calls ?? 0`);

// the store reads the block's controller as starting (shellprocstatus init, a newer version than the exit it held), as it
// does between a launch and its process: the send then takes the wake path, not the exited-before-session one
const markStarting = (h, blockId) =>
    pageEval(
        h,
        `const { getControllerStatusAtom } = await mod("app/view/agents/agentcontrollerstore.ts");
        const a = getControllerStatusAtom(${JSON.stringify(blockId)});
        const cur = globalStore.get(a);
        if (!cur) return false;
        globalStore.set(a, { ...cur, shellprocstatus: "init", shellprocexitts: 0, version: cur.version + 1 });
        return true;`
    );

async function pressKey(h, key, vk, modifiers = 0, commands) {
    for (const type of ["keyDown", "keyUp"]) {
        await h.cdp("Input.dispatchKeyEvent", {
            type,
            key,
            code: key.length === 1 ? `Key${key.toUpperCase()}` : key,
            windowsVirtualKeyCode: vk,
            modifiers,
            ...(commands ? { commands } : {}),
        });
    }
}

// the box emptied as a person does it: focus, select all, Backspace (a script's selectAll + delete races Lexical's own
// selection, scenarios.mjs acClear)
async function clearChatBox(h, tabId) {
    await h.ev(`(${chatBox(tabId)})?.focus()`);
    const ctrlOrMeta = (await h.ev(`/Mac/i.test(navigator.platform)`)) ? 4 : 2;
    await pressKey(h, "a", 65, ctrlOrMeta, ["selectAll"]);
    await pressKey(h, "Backspace", 8);
}

// types a message into the box through the page's own input path, a new line (Shift+Enter) between its lines, then Enter
async function sendFromChatBox(h, tabId, text) {
    await h.ev(`(${chatBox(tabId)})?.focus()`);
    const lines = text.split("\n");
    for (let i = 0; i < lines.length; i++) {
        if (i > 0) await pressKey(h, "Enter", 13, 8);
        await h.cdp("Input.insertText", { text: lines[i] });
    }
    const typed = await h.ev(boxText(tabId));
    await pressKey(h, "Enter", 13);
    return typed;
}

const termLines = (tabId) => `(() => {
    const view = document.querySelector('[data-agent-terminal="${tabId}"] [data-term-view]');
    const key = view && Object.keys(view).find((k) => k.startsWith("__reactFiber$"));
    let tw = null;
    for (let f = key ? view[key] : null; f && !tw; f = f.return) {
        if (f.memoizedProps?.model?.termRef?.current?.terminal) tw = f.memoizedProps.model.termRef.current;
    }
    const b = tw?.terminal.buffer.active;
    const out = [];
    for (let y = 0; b && y < b.length; y++) out.push(b.getLine(y)?.translateToString(true) ?? "");
    return out;
})()`;

// CreateTab is a wavesrv service call, which the page cannot reach cross-origin, so Node makes it
async function makeAgentTab(kit, h, ctx, label, blockMeta) {
    const tabId = await kit.waveService(h, "workspace", "CreateTab", [ctx.workspaceId, label, false]);
    ctx.tabIds.push(tabId);
    const tab = await kit.waveService(h, "object", "GetObject", [`tab:${tabId}`]);
    const blockId = tab?.blockids?.[0];
    if (!blockId) throw new Error(`the new tab ${label} has no block`);
    ctx.blockIds = { ...ctx.blockIds, [tabId]: blockId };
    await h.rpc("setmeta", { oref: `block:${blockId}`, meta: blockMeta });
    await h.rpc("setmeta", { oref: `tab:${tabId}`, meta: { "session:agent": "claude", "session:project": label } });
    await pageEval(
        h,
        `await WOS.reloadWaveObject(WOS.makeORef("block", ${JSON.stringify(blockId)}));
        const model = agentsModel();
        const pending = { tabId: ${JSON.stringify(tabId)}, blockId: ${JSON.stringify(blockId)}, name: ${JSON.stringify(label)},
            project: ${JSON.stringify(label)}, ts: Date.now(), runtime: "claude" };
        globalStore.set(model.pendingLaunchesAtom, [...globalStore.get(model.pendingLaunchesAtom), pending]);
        return true;`
    );
    return tabId;
}

export default function (kit) {
    const { polishWaitFor, waveService } = kit;
    return [
        {
            name: NAME,
            surface: "agent",
            async arrange(h) {
                const tag = randomUUID().slice(0, 8);
                const ctx = { tabIds: [] };
                await h.goto("agent");
                const bootTab = String(await h.ev("window.TabRpcClient.routeId")).replace(/^tab:/, "");
                const wslist = await h.rpc("workspacelist", null);
                const ws = wslist.find((w) => (w.workspacedata?.tabids ?? []).includes(bootTab)) ?? wslist[0];
                ctx.workspaceId = ws.workspacedata.oid;
                // a throw past this point still returns ctx, so teardown closes whatever was already made
                try {
                    // no controller: ResyncController returns without starting anything, so it stays booting
                    ctx.bootingId = await makeAgentTab(kit, h, ctx, `start-booting-${tag}`, { view: "term" });
                    ctx.failingId = await makeAgentTab(kit, h, ctx, `start-failed-${tag}`, {
                        view: "term",
                        controller: "cmd",
                        cmd: "claude",
                        "cmd:args": [],
                        "agent:baseargs": [],
                        "cmd:shell": false,
                        "cmd:jwt": true,
                        "cmd:cwd": "~",
                        connection: REMOTE_CONN,
                    });
                    // no transcript path and no resume args in cmd:args (node has no resume flag), so the controller keeps the
                    // block when its process ends. It starts when the agent is focused and its terminal mounts.
                    ctx.exitedName = `start-exited-${tag}`;
                    ctx.exitedId = await makeAgentTab(kit, h, ctx, ctx.exitedName, {
                        view: "term",
                        controller: "cmd",
                        cmd: "node",
                        "cmd:args": ["-e", EXIT_PROGRAM],
                        "cmd:shell": false,
                        "cmd:cwd": "~",
                    });
                } catch (e) {
                    ctx.arrangeError = String(e?.message ?? e);
                }
                return ctx;
            },
            async assert(h, ctx) {
                const steps = [];
                const rec = (step, ok, detail) => steps.push({ step, ok, detail });
                // a step of named checks: it passes when every check holds, and its detail names the ones that did not, then
                // everything the step saw
                const recChecks = (step, checks, seen) =>
                    rec(
                        step,
                        Object.values(checks).every(Boolean),
                        JSON.stringify({
                            failed: Object.entries(checks)
                                .filter(([, ok]) => !ok)
                                .map(([name]) => name),
                            ...seen,
                        })
                    );
                if (ctx.arrangeError != null) {
                    rec("arrange the agent tabs", false, ctx.arrangeError);
                    return steps;
                }

                await focusAgent(h, ctx.bootingId);
                // an agent opens in Chat; this step reads Terminal's header, which carries the Alt+C keycap too
                await setMode(h, ctx.bootingId, "terminal");
                await polishWaitFor(h, `(${HEADER}?.textContent ?? "").includes("start-booting-")`, ROSTER_WAIT_MS);
                await polishWaitFor(h, `!!${HEADER}?.querySelector("[data-agent-state-pill]")`, ROSTER_WAIT_MS);
                const booting = await h.ev(headerState);
                const bootingRow = await h.ev(treeRow(ctx.bootingId));
                await h.shot("cdp-shots/agent-start-failed-1-booting.png");
                rec(
                    "1. a booting launch's header names its runtime, not Unknown, and reads working",
                    booting != null &&
                        booting.runtime === "Claude Code" &&
                        booting.pill === "working" &&
                        booting.error == null,
                    JSON.stringify(booting)
                );
                rec(
                    "1b. its tree row is not marked failed",
                    bootingRow.row && !bootingRow.mark && !bootingRow.text.includes("failed to start"),
                    JSON.stringify(bootingRow)
                );

                await focusAgent(h, ctx.failingId);
                await polishWaitFor(h, `!!${HEADER}?.querySelector("[data-agent-start-error]")`, REFUSAL_WAIT_MS);
                const failed = await h.ev(headerState);
                await h.shot("cdp-shots/agent-start-failed-2-header.png");
                rec(
                    "2. a launch whose controller is refused reads failed to start with the error in the Agent header",
                    failed != null &&
                        failed.text.includes("start-failed-") &&
                        failed.pill === "failed to start" &&
                        failed.pillError &&
                        (failed.error ?? "").includes(REFUSAL),
                    JSON.stringify(failed)
                );

                const row = await h.ev(treeRow(ctx.failingId));
                await h.shot("cdp-shots/agent-start-failed-3-tree.png");
                rec(
                    "3. its tree row reads failed to start, in the error tone, and is no longer working",
                    row.row &&
                        row.mark &&
                        row.color === row.want &&
                        row.text.includes("failed to start") &&
                        row.glyphState !== "working",
                    JSON.stringify(row)
                );

                const printed = await polishWaitFor(
                    h,
                    `${termLines(ctx.failingId)}.some((l) => l.includes("[arc] could not start:"))`,
                    REFUSAL_WAIT_MS
                );
                const lines = (await h.ev(termLines(ctx.failingId))).filter((l) => l.trim() !== "");
                rec(
                    "4. the terminal prints could not start",
                    printed && lines.some((l) => l.includes("[arc] could not start:") && l.includes(REFUSAL)),
                    JSON.stringify(lines.slice(-4))
                );

                // An agent whose process ends before it reports a session keeps its tab, and Chat says why.
                const exitedBlock = ctx.blockIds[ctx.exitedId];
                await focusAgent(h, ctx.exitedId);
                const showed = await polishWaitFor(h, exitedWithPeek(ctx.exitedId), EXITED_WAIT_MS);
                const exited = await h.ev(emptyChat(ctx.exitedId));
                await h.shot("cdp-shots/agent-start-failed-5-exited.png");
                // past the close-on-exit delay (2 s), which a closed tab would have been gone after
                await sleep(2_500);
                const objectOf = async (oref) => {
                    try {
                        return await waveService(h, "object", "GetObject", [oref]);
                    } catch {
                        return null;
                    }
                };
                const tabAfter = await objectOf(`tab:${ctx.exitedId}`);
                const blockAfter = await objectOf(`block:${exitedBlock}`);
                const first = await procStatus(h, exitedBlock);
                rec(
                    "5. a process that ends before it reports a session keeps its tab, and Chat reads exited with its exit, the printed line and a Restart",
                    showed &&
                        exited?.phase === "exited" &&
                        exited.title.includes("exited before it started a session") &&
                        /^exit 3 · after /.test(exited.detail) &&
                        exited.peek.some((l) => l.includes(EXIT_LINE)) &&
                        !exited.peek.some((l) => /process finished|command exited/.test(l)) &&
                        (exited.restart ?? "").startsWith("Restart ") &&
                        exited.restartEnabled &&
                        tabAfter != null &&
                        blockAfter != null &&
                        first?.status === "done" &&
                        first.code === EXIT_CODE,
                    JSON.stringify({ exited, first, tab: tabAfter != null, block: blockAfter != null })
                );

                // A reload loses the status events, and the cell remounts: the store forgets the status as a reload does,
                // the agent's Chat layer leaves (Terminal, another agent in focus) and comes back, and the state is the
                // same, read from the backend, with the same stamps and the same time.
                await pageEval(
                    h,
                    `document.querySelector('[data-agent-chat="${ctx.exitedId}"] [data-chat-empty]').__arcBeforeRemount = true; return true;`
                );
                await forgetProcStatus(h, exitedBlock);
                await focusAgent(h, ctx.bootingId);
                await setMode(h, ctx.exitedId, "terminal");
                const left = await polishWaitFor(h, `!document.querySelector('[data-agent-chat="${ctx.exitedId}"]')`, ROSTER_WAIT_MS);
                await focusAgent(h, ctx.exitedId);
                await setMode(h, ctx.exitedId, "chat");
                const back = await polishWaitFor(
                    h,
                    `(() => {
                        const el = document.querySelector('[data-agent-chat="${ctx.exitedId}"] [data-chat-empty="exited"]');
                        return !!el && !el.__arcBeforeRemount && (el.querySelector("[data-chat-empty-peek]")?.textContent ?? "").includes(${JSON.stringify(EXIT_LINE)});
                    })()`,
                    EXITED_WAIT_MS
                );
                const again = await h.ev(emptyChat(ctx.exitedId));
                const reread = await procStatus(h, exitedBlock);
                rec(
                    "5b. after the cell remounts and the store lost the status, it is still exited, read from the backend, with the same exit stamp",
                    left &&
                        back &&
                        again?.phase === "exited" &&
                        again.detail === exited?.detail &&
                        reread?.status === "done" &&
                        reread.exitts === first?.exitts &&
                        reread.startts === first?.startts &&
                        reread.code === EXIT_CODE,
                    JSON.stringify({ left, back, again, first, reread })
                );

                // Restart runs the block's launch again: the start stamp is newer, and the state is starting while it runs or
                // exited again (this process ends at once) with the new stamps
                const clicked = await h.ev(
                    `(() => { const b = document.querySelector('[data-agent-chat="${ctx.exitedId}"] [data-chat-empty-restart]'); if (!b || b.disabled) return false; b.click(); return true; })()`
                );
                const ran = await waitProcStatus(
                    h,
                    exitedBlock,
                    (s) =>
                        s != null &&
                        s.startts > (first?.startts ?? 0) &&
                        (s.status === "running" || (s.status === "done" && s.exitts >= s.startts)),
                    EXITED_WAIT_MS
                );
                await polishWaitFor(
                    h,
                    `(() => { const p = document.querySelector('[data-agent-chat="${ctx.exitedId}"] [data-chat-empty]')?.getAttribute("data-chat-empty"); return p === "starting" || p === "exited"; })()`,
                    EXITED_WAIT_MS
                );
                const afterRestart = await h.ev(emptyChat(ctx.exitedId));
                rec(
                    "5c. Restart runs it again: a newer start stamp, and Chat reads starting or exited again",
                    clicked === true &&
                        ran != null &&
                        ran.startts > (first?.startts ?? 0) &&
                        (afterRestart?.phase === "starting" ||
                            (afterRestart?.phase === "exited" && /^exit 3 · after /.test(afterRestart.detail))),
                    JSON.stringify({ clicked, first, ran, afterRestart })
                );

                // A message typed into Chat's box while the agent is exited goes to a dead terminal: a one-line message of
                // 200 characters or fewer fails typing, a multi-line or longer one goes in as a paste and fails at its
                // Enter, and both read "no shell input chan" (chatpending.ts processGone). This agent ended before it
                // reported a session (no transcript path), so the send starts nothing (chatempty.ts exitedBeforeSession): the
                // send must not stay a pending bubble (which hid Restart and waited out the pending limit) but end with the
                // text back in the box, an error toast that names the agent and points at Restart (with none of wavesrv's
                // wake error: its tab id, its CLI hint), and the exited state with its Restart drawn again. The toast lives
                // 6 s: it is read the moment the send has ended (before the shot and the exited-state wait), by its root.
                const exitedAgain = await polishWaitFor(h, exitedWithPeek(ctx.exitedId), EXITED_WAIT_MS);
                const oneLine = "ping the exited agent";
                const manyLines = Array.from({ length: 6 }, (_, i) => `line ${i + 1} of a message sent to an exited agent`).join("\n");
                const sends = [
                    {
                        step: "6. a one-line message sent to the exited agent comes back to the box with a toast that points at Restart",
                        text: oneLine,
                        shot: "6",
                    },
                    {
                        step: "6b. a multi-line message of over 200 characters sent to it comes back the same way",
                        text: manyLines,
                        shot: "6b",
                    },
                ];
                for (const [i, send] of sends.entries()) {
                    if (i > 0) {
                        // the first send's text and toast are cleared (its close button) and the agent is exited again before
                        // the next goes, so the toast read below is this send's
                        await clearChatBox(h, ctx.exitedId);
                        await h.ev(dismissNotSent);
                        await polishWaitFor(h, `${notSentRoot} === null`, 5000);
                        await polishWaitFor(h, exitedWithPeek(ctx.exitedId), EXITED_WAIT_MS);
                    }
                    const typed = await sendFromChatBox(h, ctx.exitedId, send.text);
                    // the send has ended once its bubble is gone and the toast that says "not sent" is up: its action is checked
                    // below, so a toast without one fails with what it showed instead of timing out
                    const ended = await polishWaitFor(
                        h,
                        `(() => { const s = ${sendState(ctx.exitedId)}; return s.pending === 0 && s.toast != null; })()`,
                        SEND_WAIT_MS
                    );
                    const outcome = await h.ev(sendState(ctx.exitedId));
                    // the exited state comes back under the dropped bubble, with the Restart button
                    const backExited = await polishWaitFor(
                        h,
                        `(() => { const s = ${sendState(ctx.exitedId)}; return s.phase === "exited" && s.restart; })()`,
                        EXITED_WAIT_MS
                    );
                    await h.shot(`cdp-shots/agent-start-failed-${send.shot}-sent-to-exited.png`);
                    const toast = outcome.toast;
                    recChecks(
                        send.step,
                        {
                            exitedAgain,
                            typedInBox: typed === flatText(send.text),
                            ended,
                            noBubble: outcome.pending === 0,
                            textBackInBox: outcome.box === flatText(send.text),
                            toastNamesAgent: (toast?.text ?? "").includes("start-exited-"),
                            toastSaysExited: (toast?.text ?? "").includes(EXITED_WORDS),
                            toastSaysRestartIt: (toast?.text ?? "").includes(RESTART_WORDS),
                            toastActionRestart: toast?.action === RESTART_ACTION,
                            noWakeError: toast != null && !toast.text.includes(WAKE_ERROR),
                            noTabId: toast != null && !toast.text.includes(ctx.exitedId),
                            backExited,
                        },
                        { typed, outcome, backExited }
                    );
                }

                // The compact composers share Chat's one send path but have no Restart of their own. An agent whose process
                // ended before it reported a session reads idle in the roster at once (chatempty.ts withExitedBeforeSession,
                // as a launch refused to start does), so the Cockpit lists it in its Idle list, whose row carries a composer.
                // By now it is no pending launch: wavesrv's exit event made it an ordinary idle row stamped with the exit time,
                // which the Cockpit would count recently idle and hide, its card empty, for the idle grace; the overlay
                // drops that stamp, so the row parks in the list instead of on no list. The roster needs the controller
                // status to list it, and the status stays in the store, so nothing here forgets it. A send from the Idle
                // row's composer reaches no process, takes Chat's exited-before-session branch and ends as Chat's does: the
                // text back in the box and a toast that offers Restart on itself, with none of wavesrv's roster error. Live
                // only hides the Idle list: off for this step, put back in teardown.
                await h.ev(dismissNotSent);
                await clearChatBox(h, ctx.exitedId);
                const statusBeforeIdle = await procStatus(h, exitedBlock);
                ctx.liveOnlyWas = await pageEval(
                    h,
                    `const model = agentsModel();
                    const was = globalStore.get(model.liveOnlyAtom);
                    globalStore.set(model.liveOnlyAtom, false);
                    return was;`
                );
                await h.goto("cockpit");
                const idleUp = await polishWaitFor(h, `!!${IDLE_SECTION}`, ROSTER_WAIT_MS);
                // the list is folded until its header is pressed (the click on its h2 reaches the header)
                if (idleUp && !(await h.ev(`${IDLE_SECTION}.hasAttribute("data-open")`))) {
                    await h.ev(`${IDLE_SECTION}.querySelector("h2")?.click()`);
                }
                const idleOpen = await polishWaitFor(h, `${IDLE_SECTION}?.hasAttribute("data-open") === true`, 3000);
                const composer = await polishWaitFor(h, `!!(${idleComposer(ctx.exitedName)})`, 3000);
                const idleSeen = await h.ev(idleState);
                const onGrid = await h.ev(`!!${gridCard(ctx.exitedId)}`);
                const roster = await rosterRow(h, ctx.exitedId);
                const cardLine = "ping it from the idle list";
                const typedCard = composer
                    ? await (async () => {
                          await h.ev(`(${idleComposer(ctx.exitedName)})?.focus()`);
                          await h.cdp("Input.insertText", { text: cardLine });
                          const typedIn = await h.ev(`(${idleComposer(ctx.exitedName)})?.value ?? null`);
                          await pressKey(h, "Enter", 13);
                          return typedIn;
                      })()
                    : null;
                const cardEnded = await polishWaitFor(h, `${notSentToast}?.action === ${JSON.stringify(RESTART_ACTION)}`, SEND_WAIT_MS);
                // read the moment the send has ended: the toast lives 6 s
                const cardToast = await h.ev(notSentToast);
                const cardBox = await h.ev(`(${idleComposer(ctx.exitedName)})?.value ?? null`);
                await h.shot("cdp-shots/agent-start-failed-7-card-sent-to-exited.png");
                recChecks(
                    "7. a message from the Cockpit's Idle list to the exited agent comes back to its box with a toast that offers Restart, and no roster error",
                    {
                        statusSeeded: statusBeforeIdle?.status === "done",
                        idleListShown: idleUp,
                        idleListOpen: idleOpen,
                        listsExitedAgent: (idleSeen?.names ?? []).includes(ctx.exitedName),
                        rowSaysWhy: (idleSeen?.text ?? "").includes("Exited before it started a session"),
                        notOnGrid: onGrid === false,
                        composer,
                        typedInBox: typedCard === cardLine,
                        cardEnded,
                        toastNamesAgent: (cardToast?.text ?? "").includes(ctx.exitedName),
                        toastSaysExited: (cardToast?.text ?? "").includes(EXITED_WORDS),
                        toastSaysRestartIt: (cardToast?.text ?? "").includes(RESTART_WORDS),
                        noPressRestart: cardToast != null && !cardToast.text.includes("press Restart"),
                        noWakeError: cardToast != null && !cardToast.text.includes(WAKE_ERROR),
                        noTabId: cardToast != null && !cardToast.text.includes(ctx.exitedId),
                        toastActionRestart: cardToast?.action === RESTART_ACTION,
                        textBackInBox: cardBox === cardLine,
                    },
                    {
                        statusBeforeIdle,
                        liveOnlyWas: ctx.liveOnlyWas,
                        idleSeen,
                        onGrid,
                        roster,
                        typedCard,
                        cardToast,
                        cardBox,
                    }
                );

                // the toast's Restart runs the block's launch again, as Chat's does (agentcontrollerstore.ts
                // restartAgentProcess): a newer start stamp, then running or exited again
                const beforeToastRestart = await procStatus(h, exitedBlock);
                // the action button is a sibling of the toast's body: pressed from the toast's root
                const pressed = await h.ev(pressNotSentAction);
                const ranAgain = await waitProcStatus(
                    h,
                    exitedBlock,
                    (s) =>
                        s != null &&
                        s.startts > (beforeToastRestart?.startts ?? 0) &&
                        (s.status === "running" || (s.status === "done" && s.exitts >= s.startts)),
                    EXITED_WAIT_MS
                );
                const toastClosed = await polishWaitFor(h, `${notSentRoot} === null`, 3000);
                recChecks(
                    "7b. the toast's Restart runs the agent again: a newer start stamp, and the toast closes",
                    {
                        pressed: pressed === true,
                        hadStatus: beforeToastRestart != null,
                        newerStart: ranAgain != null && ranAgain.startts > (beforeToastRestart?.startts ?? Infinity),
                        toastClosed,
                    },
                    { pressed, beforeToastRestart, ranAgain, toastClosed }
                );

                // A send that finds no input chan on a controller that is still starting: the wake answers "not asleep",
                // and the toast says it is still starting and to send again once it is up, not that its process exited,
                // and offers no Restart. The store reads the controller as starting, and the wake's answer is wavesrv's own
                // words for that case. The roster's row still reads idle from the exit event (wavesrv's retained idle
                // status), and marking the controller starting changes only the store's status, so Chat's empty state
                // (idle, no process ended) is not what decides the send: the controller status is, which the send path
                // reads (agentcomposer.tsx, chatempty.ts exitedBeforeSession). So the step checks that status, init right
                // after the mark, and that the toast offers no Restart. Reading starting takes the exited reading from the
                // agent, and with it the Idle row's composer, so the send is Chat's: the agent in focus in Chat mode, and
                // the status marked starting after the box is ready. Chat's box shares the agent's draft with the Idle
                // row's, which still holds step 7's text: it is emptied first.
                await waitProcStatus(h, exitedBlock, (s) => s?.status === "done", EXITED_WAIT_MS);
                await focusAgent(h, ctx.exitedId);
                await setMode(h, ctx.exitedId, "chat");
                const chatUp = await polishWaitFor(h, chatBoxShown(ctx.exitedId), ROSTER_WAIT_MS);
                await clearChatBox(h, ctx.exitedId);
                const boxEmptied = await polishWaitFor(h, `${boxText(ctx.exitedId)} === ""`, 3000);
                const starting = await markStarting(h, exitedBlock);
                // what the send path will read: the store's controller status for this block
                const startingStatus = await procStatus(h, exitedBlock);
                const mocked = await installWakeNotAsleep(h, ctx.exitedId, ctx.exitedName);
                const startLine = "ping it while it starts";
                const typedStart = chatUp && boxEmptied ? await sendFromChatBox(h, ctx.exitedId, startLine) : null;
                const startEnded = await polishWaitFor(h, `(${notSentToast}?.text ?? "").includes("still starting")`, SEND_WAIT_MS);
                // read the moment the send has ended: the toast lives 6 s
                const startOutcome = await h.ev(sendState(ctx.exitedId));
                const wakes = await wakeMockCalls(h);
                await h.shot("cdp-shots/agent-start-failed-8-still-starting.png");
                await removeWakeNotAsleep(h);
                await forgetProcStatus(h, exitedBlock);
                const startToast = startOutcome.toast;
                recChecks(
                    "8. a send from Chat's box to an agent still starting comes back with a toast that says it is still starting and to send it again once it is up, with no Restart",
                    {
                        chatUp,
                        boxEmptied,
                        starting: starting === true,
                        controllerInit: startingStatus?.status === "init",
                        mocked: mocked === "installed",
                        typedInBox: typedStart === flatText(startLine),
                        startEnded,
                        oneWake: wakes === 1,
                        noBubble: startOutcome.pending === 0,
                        toastSaysStillStarting: (startToast?.text ?? "").includes("It is still starting"),
                        toastSaysSendAgain: (startToast?.text ?? "").includes("send it again once it is up"),
                        // not "exited" alone: the agent's own name (start-exited-<tag>) is in the toast's title
                        noExited:
                            startToast != null &&
                            !startToast.text.includes("exited before") &&
                            !startToast.text.includes("had exited"),
                        noNotAsleep: startToast != null && !startToast.text.includes("not asleep"),
                        noAction: startToast != null && startToast.action == null,
                        textBackInBox: startOutcome.box === flatText(startLine),
                    },
                    // startOutcome holds Chat's empty phase and its Restart too (ready, with the roster row idle): seen, not
                    // checked, since the controller status above is what the send reads
                    { typedStart, startingStatus, wakes, startOutcome }
                );
                return steps;
            },
            // best-effort, so one failed step does not strand the rest
            async teardown(h, ctx) {
                const step = async (what, fn) => {
                    try {
                        await fn();
                    } catch (e) {
                        console.error(`${NAME} teardown: ${what} failed: ${e?.message ?? e}`);
                    }
                };
                await step("remove the wake mock", () => removeWakeNotAsleep(h));
                // step 7 turned the Cockpit's Live only off to show its Idle list: put back what it was
                if (typeof ctx.liveOnlyWas === "boolean") {
                    await step("put Live only back", () =>
                        pageEval(
                            h,
                            `const model = agentsModel();
                            globalStore.set(model.liveOnlyAtom, ${JSON.stringify(ctx.liveOnlyWas)});
                            return true;`
                        )
                    );
                }
                const ids = JSON.stringify(ctx.tabIds ?? []);
                await step("drop the pending launches", () =>
                    pageEval(
                        h,
                        `const model = agentsModel();
                        const ids = ${ids};
                        globalStore.set(model.pendingLaunchesAtom, globalStore.get(model.pendingLaunchesAtom).filter((p) => !ids.includes(p.tabId)));
                        return true;`
                    )
                );
                if (ctx.bootingId) {
                    await step("drop the booting agent's Terminal mode", () => setMode(h, ctx.bootingId, "chat"));
                }
                if (ctx.exitedId) {
                    await step("drop the exited agent's chat mode", () => setMode(h, ctx.exitedId, "chat"));
                }
                for (const tabId of ctx.tabIds ?? []) {
                    await step(`close tab ${tabId}`, () =>
                        waveService(h, "workspace", "CloseTab", [ctx.workspaceId, tabId, false])
                    );
                }
                await step("go home", () => h.goto("cockpit"));
            },
        },
    ];
}
