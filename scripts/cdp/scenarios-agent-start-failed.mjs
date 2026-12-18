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
// Four steps watch what a dead launch does around the roster (frontend/app/view/agents): 1c, a refused start and a
// pre-session exit raise no "Finished" notification, leave no unread and no "finished" row on the Cockpit's Events rail
// (arrange watches the two launches die, on the Cockpit with the window's focus emulated, through a log of the toasts and
// of the roster's rows); 5d, a relaunch that boots reads "Starting…" in Chat (a staged controller status, since the real
// boot of this node block lasts a few milliseconds); 9, after a real page reload the Cockpit's Idle list holds the exited
// agent without Chat opening it; 9b, a plain terminal whose shell ended (a staged done status) never reads exited before
// its session, which it has none to start. The OS notification route and a real harness's relaunch are
// docs/hand-checks.md's.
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
// notifyevents.ts COALESCE_MS: a burst of events is held this long before it is delivered, so a toast that was coming has
// come once it has passed (plus a margin); the toast lives 6 s (notificationstore.ts TOAST_TTL_MS), so the read is inside it
const COALESCE_MS = 2_000;
const COALESCE_MARGIN_MS = 1_500;
// the label of the toast a finished turn raises (notifyevents.ts diffEvents)
const FINISHED_LABEL = "Finished";
// the page's boot, a reload included, to its Idle list listing the exited agent
const RELOAD_LIST_WAIT_MS = 10_000;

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
// the header has no runtime mark any more: its runtime's label is the end of the name's tooltip ("<name> · Claude Code"), or
// "Unknown" for an agent with none
const headerState = `(() => {
    const hd = ${HEADER};
    if (!hd) return null;
    const flat = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();
    const pill = hd.querySelector("[data-agent-state-pill]");
    const dot = hd.querySelector("[data-header-dot]");
    const err = hd.querySelector("[data-agent-start-error]");
    return {
        text: flat(hd),
        runtime: ["Claude Code", "Unknown"].find((t) => (hd.querySelector("[data-header-name]")?.getAttribute("title") ?? "").endsWith(" · " + t)) ?? null,
        pill: flat(pill),
        // the state the dot stands for: the row draws the word only for a failed start
        dot: dot?.getAttribute("data-header-dot") ?? null,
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
        return row
            ? {
                  state: row.state,
                  hasIdleSince: row.idleSince != null,
                  activity: row.activity ?? null,
                  exitedBeforeSession: row.exitedBeforeSession === true,
                  startError: row.startError ?? null,
              }
            : null;`
    );

// the roster row before the app's overlays (the model's baseRosterAtom: wavesrv's idle event as it came, with the exit's
// idle stamp the overlay drops while the controller reads done), and how long ago that stamp is against the idle grace
const baseRow = (h, tabId) =>
    pageEval(
        h,
        `const { IDLE_GRACE_MS } = await mod("app/view/agents/agentsviewmodel.ts");
        const row = globalStore.get(agentsModel().baseRosterAtom).find((a) => a.id === ${JSON.stringify(tabId)});
        return row
            ? {
                  state: row.state,
                  idleSince: row.idleSince ?? null,
                  transcriptPath: row.transcriptPath ?? null,
                  ageMs: row.idleSince != null ? Date.now() - row.idleSince : null,
                  graceMs: IDLE_GRACE_MS,
              }
            : null;`
    );

// Every toast the stack ever held from here on, by id (title, its eyebrow's label, its message): a toast that came and went
// between two reads is still in it. The stack's own atom is read through a subscription, the app's module instance.
const TOAST_LOG = "__arcStartFailedToastLog";
const startToastLog = (h) =>
    pageEval(
        h,
        `const { toastsAtom } = await mod("app/cockpit/notificationstore.ts");
        if (window.${TOAST_LOG}) return "already-started";
        const seen = new Map();
        const note = () => {
            for (const t of globalStore.get(toastsAtom)) {
                if (!seen.has(t.id)) seen.set(t.id, { title: t.title, label: t.eyebrow?.label ?? null, message: t.message });
            }
        };
        note();
        window.${TOAST_LOG} = { seen, unsub: globalStore.sub(toastsAtom, note) };
        return "started";`
    );
const readToastLog = (h) => h.ev(`(() => { const l = window.${TOAST_LOG}; return l ? [...l.seen.values()] : null; })()`);
const stopToastLog = (h) =>
    h.ev(`(() => {
        const l = window.${TOAST_LOG};
        if (!l) return false;
        l.unsub();
        delete window.${TOAST_LOG};
        return true;
    })()`);
// the toasts on screen that say Finished, by their text: the label sits in the toast's eyebrow, beside the title
const finishedToastsOnScreen = `(() => {
    const flat = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();
    return [...document.querySelectorAll("[data-notification-item]")]
        .map((root) => flat(root))
        .filter((t) => t.includes(${JSON.stringify(FINISHED_LABEL)}));
})()`;

// The Cockpit's Events rail (cockpitrail.tsx, a CollapsibleRail): its aside, whether the open panel is in it (the list sits in
// [data-rail-scroll]; a collapsed rail is only a strip with an Events button) and its rows. cockpiteventsrail.tsx marks a row
// with data-rail-event (its kind) and data-rail-focus (the agent's id; absent on an engine event of a run with no lead).
const RAIL = `document.querySelector('aside[aria-label="Events"]')`;
const RAIL_PANEL = `${RAIL}?.querySelector("[data-rail-scroll]") != null`;
// the rail's width slide (collapsiblerail.tsx), which a shot taken at once would catch halfway
const RAIL_SLIDE_MS = 700;
const railState = `(() => {
    const flat = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();
    const aside = ${RAIL};
    return {
        aside: aside != null,
        panel: aside?.querySelector("[data-rail-scroll]") != null,
        strip: aside?.querySelector('button[aria-label="Events"]') != null,
        empty: flat(aside).includes("Nothing has changed state yet"),
        rows: [...(aside?.querySelectorAll("[data-rail-event]") ?? [])].map((el) => ({
            event: el.getAttribute("data-rail-event"),
            focus: el.getAttribute("data-rail-focus"),
            text: flat(el),
        })),
    };
})()`;

// What the rail's rule (cockpitevents.ts agentTransitions) makes of these agents' rows as the roster holds them now, each moving
// from working to idle: the rows as they are, and the same rows with the two marks of a dead launch (startError,
// exitedBeforeSession) taken off, which a plain agent's move is. The rail lists the second as finished and the first not, so
// an empty list on screen is the rule's and not a rail that never watched or a row that never carried its attribute.
const railRuleProbe = (h, ids) =>
    pageEval(
        h,
        `const { agentTransitions } = await mod("app/view/agents/cockpitevents.ts");
        const ids = ${JSON.stringify(ids)};
        const rows = globalStore.get(agentsModel().agentsAtom).filter((a) => ids.includes(a.id));
        const prev = Object.fromEntries(rows.map((a) => [a.id, { state: "working" }]));
        const events = (agents) => agentTransitions(prev, agents, Date.now()).events.map((e) => e.focusId + ":" + e.kind);
        const plain = rows.map(({ startError, exitedBeforeSession, ...rest }) => rest);
        return { rows: rows.length, dead: events(rows), plain: events(plain) };`
    );

// the agents' unread counts (unreadagentsstore.ts), as [id, count] pairs
const unreadOf = (h) =>
    pageEval(
        h,
        `const { unreadAgentsAtom } = await mod("app/view/agents/unreadagentsstore.ts");
        return [...globalStore.get(unreadAgentsAtom).entries()];`
    );

// Where notifysync.tsx would send a finished turn of this agent right now, rebuilt from the same atoms its routing context
// reads (its focus, the window's size, the agents in view, the Settings toggles): "toast" is a toast in the app. It makes
// a step's "no toast" mean something: the move it watches would have raised one here, were the roster to call it a finish.
const routeProbe = (h, tabId) =>
    pageEval(
        h,
        `const G = await mod("app/store/global.ts");
        const { routeNotify } = await mod("app/view/agents/notifyevents.ts");
        const { windowSize } = await mod("app/view/agents/windowsize.ts");
        const { floatModeAtom, floatMiniAtom } = await mod("app/view/agents/floatstore.ts");
        const { viewingIds } = await mod("app/view/agents/unreadagents.ts");
        const { centerModeAtom } = await mod("app/view/agents/agentcenter.ts");
        const { agentGridAtom } = await mod("app/view/agents/gridstore.ts");
        const model = agentsModel();
        const focused = globalStore.get(G.atoms.documentHasFocus);
        const surface = globalStore.get(model.surfaceAtom);
        const size = windowSize(globalStore.get(floatModeAtom), globalStore.get(floatMiniAtom));
        const viewing = viewingIds(
            focused,
            surface === "agent",
            globalStore.get(centerModeAtom),
            globalStore.get(model.focusIdAtom),
            globalStore.get(agentGridAtom)
        );
        const setting = (key) => globalStore.get(G.getSettingsKeyAtom(key)) ?? true;
        const settings = { os: setting("notify:os"), toast: setting("notify:toast"), reply: setting("notify:reply") };
        const event = { kind: "reply", target: { kind: "agent", agentId: ${JSON.stringify(tabId)} }, label: ${JSON.stringify(FINISHED_LABEL)},
            tone: "done", title: "probe", body: "", loud: false };
        return {
            focused,
            documentFocus: document.hasFocus(),
            surface,
            size,
            viewing: [...viewing],
            settings,
            route: routeNotify(event, { focused, size, viewing, settings }),
        };`
    );

// Focus emulation makes document.hasFocus() true while the window sits behind another one; the focus event is what sets
// atoms.documentHasFocus (global-atoms.ts), so a toast routes in the app and not to the OS. Off again, the atom follows the
// document's own focus.
async function emulateFocus(h, on) {
    await h.cdp("Emulation.setFocusEmulationEnabled", { enabled: on });
    await h.ev(`window.dispatchEvent(new Event(${on ? '"focus"' : 'document.hasFocus() ? "focus" : "blur"'}))`);
}

// Every state the roster gave a row of this run's agents, in order (a row is one of ours when its name or project holds the
// run's tag): id, name, state, whether the overlay marked it exited before its session, its start error, and when. It is read
// for the move from working to idle of a launch that died: the Agent surface mounts a new tab's pane at once (panemounts.ts)
// and the pane's terminal starts the block's controller, so there is no window to start a launch by hand and watch it; the
// log is installed before the tabs exist and sees the real move, snapshot by snapshot.
const ROSTER_LOG = "__arcStartFailedRosterLog";
const startRosterLog = (h, tag) =>
    pageEval(
        h,
        `if (window.${ROSTER_LOG}) return "already-started";
        const model = agentsModel();
        const log = [];
        const last = new Map();
        const note = () => {
            for (const a of globalStore.get(model.agentsAtom)) {
                if (!(a.name + " " + (a.project ?? "")).includes(${JSON.stringify(tag)})) continue;
                const key = [a.state, a.exitedBeforeSession === true, a.startError ?? ""].join("|");
                if (last.get(a.id) === key) continue;
                last.set(a.id, key);
                log.push({ id: a.id, name: a.name, state: a.state, exitedBeforeSession: a.exitedBeforeSession === true,
                    startError: a.startError ?? null, at: Date.now() });
            }
        };
        note();
        window.${ROSTER_LOG} = { log, unsub: globalStore.sub(model.agentsAtom, note) };
        return "started";`
    );
const readRosterLog = (h) => h.ev(`(() => { const l = window.${ROSTER_LOG}; return l ? [...l.log] : null; })()`);
const stopRosterLog = (h) =>
    h.ev(`(() => {
        const l = window.${ROSTER_LOG};
        if (!l) return false;
        l.unsub();
        delete window.${ROSTER_LOG};
        return true;
    })()`);
// whether the log shows this agent working and, after that, idle (and idle the way `idle` says: the start error, or the mark)
const wentIdle = (log, id, idle) => {
    const own = (log ?? []).filter((e) => e.id === id);
    const w = own.findIndex((e) => e.state === "working");
    return w >= 0 && own.slice(w + 1).some((e) => e.state === "idle" && idle(e));
};

// The store reads the block's controller as a relaunch that is booting: running, started after the exit that the roster's
// idle row still carries (that row is wavesrv's one idle event, and the roster overlay drops its stamp only while the
// controller reads done). A newer version than the store holds, which setControllerStatus keeps over the older.
const stageRelaunch = (h, tabId, blockId) =>
    pageEval(
        h,
        `const { getControllerStatusAtom } = await mod("app/view/agents/agentcontrollerstore.ts");
        const row = globalStore.get(agentsModel().baseRosterAtom).find((a) => a.id === ${JSON.stringify(tabId)});
        const a = getControllerStatusAtom(${JSON.stringify(blockId)});
        const cur = globalStore.get(a);
        const idleSince = row?.idleSince ?? null;
        if (!cur || idleSince == null) return { staged: false, hasStatus: !!cur, idleSince };
        const startts = Math.max(Date.now(), idleSince + 1);
        globalStore.set(a, { ...cur, shellprocstatus: "running", shellprocstartts: startts, shellprocexitts: 0,
            shellprocexitcode: 0, version: cur.version + 1 });
        return { staged: true, idleSince, startts };`
    );

// the real status put back as a reload leaves it, the store forgetting it and the app reading it again (agentcontrollerstore.ts
// seedControllerStatus, which Chat's mount and the shell's seed call): what the backend holds, not what was staged
const reseedProcStatus = (h, blockId) =>
    pageEval(
        h,
        `const { getControllerStatusAtom, seedControllerStatus } = await mod("app/view/agents/agentcontrollerstore.ts");
        globalStore.set(getControllerStatusAtom(${JSON.stringify(blockId)}), undefined);
        await seedControllerStatus(${JSON.stringify(blockId)});
        const s = globalStore.get(getControllerStatusAtom(${JSON.stringify(blockId)}));
        return s ? { status: s.shellprocstatus, code: s.shellprocexitcode, startts: s.shellprocstartts ?? 0, exitts: s.shellprocexitts ?? 0 } : null;`
    );

// Whether this agent's Chat was ever in the page's DOM since it loaded, installed in every new document (a reload's): a
// Chat that mounted and went again would have read the controller status itself (chatpane.tsx seedControllerStatus), and
// the step would then show Chat's read and not the shell's.
const chatWatchSource = (tabId) => `(() => {
    window.__arcChatSeen = false;
    const look = () => { if (document.querySelector('[data-agent-chat="${tabId}"]')) window.__arcChatSeen = true; };
    new MutationObserver(look).observe(document, { childList: true, subtree: true });
})()`;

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

// A plain terminal tab, as launchAgent makes one for runtime "terminal" (launch.ts buildLaunchMeta: a shell controller, and a
// cmd:cwd so the session sidebar finds its terminal block; the tab gets no session:agent). session:label is the rename a person
// gives a terminal: it makes the row's name this label, so the row is found by name in a list. The page's own terminal pane
// mounts at once and starts the shell, as it does for any tab.
async function makeTerminalTab(kit, h, ctx, label) {
    const tabId = await kit.waveService(h, "workspace", "CreateTab", [ctx.workspaceId, label, false]);
    ctx.tabIds.push(tabId);
    const tab = await kit.waveService(h, "object", "GetObject", [`tab:${tabId}`]);
    const blockId = tab?.blockids?.[0];
    if (!blockId) throw new Error(`the new tab ${label} has no block`);
    ctx.blockIds = { ...ctx.blockIds, [tabId]: blockId };
    await h.rpc("setmeta", { oref: `block:${blockId}`, meta: { view: "term", controller: "shell", "cmd:cwd": "~" } });
    await h.rpc("setmeta", { oref: `tab:${tabId}`, meta: { "session:project": label, "session:label": label } });
    await pageEval(
        h,
        `await WOS.reloadWaveObject(WOS.makeORef("block", ${JSON.stringify(blockId)}));
        await WOS.reloadWaveObject(WOS.makeORef("tab", ${JSON.stringify(tabId)}));
        return true;`
    );
    return tabId;
}

// the tab's row in the roster the app reads for a tab id: its agents (model.agentsAtom, the only list the roster overlay and the
// Cockpit's Idle list read) and its plain terminals (model.terminalsAtom), joined as uiclient.ts and gridstore.ts join them
const anyRosterRow = (h, tabId) =>
    pageEval(
        h,
        `const model = agentsModel();
        const inAgents = globalStore.get(model.agentsAtom).find((a) => a.id === ${JSON.stringify(tabId)});
        const inTerminals = globalStore.get(model.terminalsAtom).find((a) => a.id === ${JSON.stringify(tabId)});
        const row = inAgents ?? inTerminals;
        return row
            ? {
                  kind: row.kind ?? "agent",
                  state: row.state,
                  name: row.name,
                  activity: row.activity ?? null,
                  exitedBeforeSession: row.exitedBeforeSession === true,
                  startError: row.startError ?? null,
                  hasTranscriptPath: !!row.transcriptPath,
                  inAgentsAtom: inAgents != null,
                  inTerminalsAtom: inTerminals != null,
              }
            : null;`
    );

// The store reads the block's shell as ended: done, with a version newer than the status the store holds, so
// setControllerStatus's newest-wins keeps it over what the shell reported before. A block whose shell has reported nothing yet
// gets a status of its own. Unlike stageRelaunch's one (cur.version + 1, which holds because that node process has ended and
// reports nothing more), a running shell is still live: its first prompt republishes its status, with a fresh millisecond
// version (blockcontroller.go recordAndMaybePublishOutput, utilds.VersionTs), about a second after it starts, and that would
// replace a status one version ahead. So the staged version leads the clock by a minute, and nothing the shell reports during
// the step replaces it; the step's put-back forgets it and reads the real one again.
const STAGED_VERSION_LEAD_MS = 60_000;
const stageShellDone = (h, blockId) =>
    pageEval(
        h,
        `const { getControllerStatusAtom } = await mod("app/view/agents/agentcontrollerstore.ts");
        const a = getControllerStatusAtom(${JSON.stringify(blockId)});
        const cur = globalStore.get(a);
        const exitts = Date.now();
        const next = { ...(cur ?? { blockid: ${JSON.stringify(blockId)}, shellprocstartts: exitts - 1000 }),
            shellprocstatus: "done", shellprocexitcode: 0, shellprocexitts: exitts,
            version: Math.max(cur?.version ?? 0, exitts) + ${STAGED_VERSION_LEAD_MS} };
        globalStore.set(a, next);
        return { hadStatus: cur != null, was: cur?.shellprocstatus ?? null, version: next.version, prevVersion: cur?.version ?? null };`
    );

// What the roster overlay and the send path decide for this row and the status the store holds for its block, by the app's own
// rules (chatempty.ts), and the same two decisions for the row with its kind taken away, as an agent's: the control that shows
// the staged status is one that would read exited, so a terminal's "no" is the rule's and not a status that did nothing.
const terminalRules = (h, tabId, blockId) =>
    pageEval(
        h,
        `const { exitedBeforeSession, withExitedBeforeSession, needsControllerStatus } = await mod("app/view/agents/chatempty.ts");
        const { getControllerStatusAtom } = await mod("app/view/agents/agentcontrollerstore.ts");
        const model = agentsModel();
        const row = [...globalStore.get(model.agentsAtom), ...globalStore.get(model.terminalsAtom)].find((a) => a.id === ${JSON.stringify(tabId)});
        if (!row) return null;
        const status = globalStore.get(getControllerStatusAtom(${JSON.stringify(blockId)}));
        const asAgent = { ...row, kind: undefined };
        return {
            kind: row.kind ?? null,
            status: status?.shellprocstatus ?? null,
            exitedBeforeSession: exitedBeforeSession(row, status),
            overlayHandsRowBack: withExitedBeforeSession(row, status) === row,
            needsStatusRead: needsControllerStatus(row, undefined),
            asAgentExitedBeforeSession: exitedBeforeSession(asAgent, status),
            asAgentNeedsStatusRead: needsControllerStatus(asAgent, undefined),
        };`
    );

// the Idle list's rows: each row's name, and its first line (the name, the project, the activity line, the age)
const idleRows = `(() => {
    const s = ${IDLE_SECTION};
    if (!s) return null;
    const flat = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();
    return [...s.querySelectorAll("b")].map((b) => ({ name: flat(b), line: flat(b.parentElement) }));
})()`;
// the line the Idle list gives an agent that ended before its session (chatempty.ts EXITED_BEFORE_SESSION_ACTIVITY)
const EXITED_ACTIVITY = "Exited before it started a session";

export default function (kit) {
    const { polishWaitFor, waveService } = kit;
    return [
        {
            name: NAME,
            surface: "agent",
            async arrange(h) {
                const tag = randomUUID().slice(0, 8);
                const ctx = { tabIds: [], tag };
                await h.goto("agent");
                const bootTab = String(await h.ev("window.TabRpcClient.routeId")).replace(/^tab:/, "");
                const wslist = await h.rpc("workspacelist", null);
                const ws = wslist.find((w) => (w.workspacedata?.tabids ?? []).includes(bootTab)) ?? wslist[0];
                ctx.workspaceId = ws.workspacedata.oid;
                // a throw past this point still returns ctx, so teardown closes whatever was already made
                try {
                    // Step 1c watches two launches die, so what watches is up before they exist: the Cockpit showing, so
                    // neither agent is in view; the window's focus emulated, so a notification would be an in-app toast; and
                    // a log of every toast and of every state the roster gives these agents' rows (see startRosterLog).
                    await h.goto("cockpit");
                    await emulateFocus(h, true);
                    ctx.focusEmulated = true;
                    await startToastLog(h);
                    ctx.toastLogOn = true;
                    await startRosterLog(h, tag);
                    ctx.rosterLogOn = true;
                    // no controller: ResyncController returns without starting anything, so it stays booting
                    ctx.bootingId = await makeAgentTab(kit, h, ctx, `start-booting-${tag}`, { view: "term" });
                    ctx.failingName = `start-failed-${tag}`;
                    ctx.failingId = await makeAgentTab(kit, h, ctx, ctx.failingName, {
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
                    // Both launches start by themselves (their panes mount at once) and die: the failing one is refused, the
                    // exiting one's process ends. The wait is for the roster to have shown both moving from working to idle,
                    // and then for the notification hold (COALESCE_MS) and a margin, so a toast that was coming has come by
                    // the time step 1c reads the log; the toast lives 6 s, and the log keeps it past that.
                    for (const deadline = Date.now() + REFUSAL_WAIT_MS + EXITED_WAIT_MS; Date.now() < deadline; await sleep(150)) {
                        const log = await readRosterLog(h);
                        if (
                            wentIdle(log, ctx.failingId, (e) => (e.startError ?? "").includes(REFUSAL)) &&
                            wentIdle(log, ctx.exitedId, (e) => e.exitedBeforeSession)
                        ) {
                            break;
                        }
                    }
                    await sleep(COALESCE_MS + COALESCE_MARGIN_MS);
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
                await polishWaitFor(h, `!!${HEADER}?.querySelector("[data-header-dot]")`, ROSTER_WAIT_MS);
                const booting = await h.ev(headerState);
                const bootingRow = await h.ev(treeRow(ctx.bootingId));
                await h.shot("cdp-shots/agent-start-failed-1-booting.png");
                rec(
                    "1. a booting launch's header names its runtime, not Unknown, and reads working",
                    booting != null &&
                        booting.runtime === "Claude Code" &&
                        booting.dot === "working" &&
                        booting.error == null,
                    JSON.stringify(booting)
                );
                rec(
                    "1b. its tree row is not marked failed",
                    bootingRow.row && !bootingRow.mark && !bootingRow.text.includes("failed to start"),
                    JSON.stringify(bootingRow)
                );

                // A launch that dies before its session folds from working to idle without a turn ever ending, so it is no
                // finished turn: no "Finished" notification (notifyevents.ts diffEvents) and no unread (unreadagents.ts
                // nextUnread). arrange watched both launches die: the Cockpit showing, so neither agent was in view, the
                // window's focus emulated, so a notification would have been an in-app toast, and a log of every roster
                // state of the two rows and of every toast the stack held (not only the ones still on screen now). They
                // start by themselves (the Agent surface mounts a new tab's pane at once, and its terminal starts the
                // controller), so there was no pending-launch window to start them by hand in: the log saw the real move.
                // Here the Cockpit shows again (for the shot), the route a finished turn of the exited agent would take
                // is probed with the same atoms notifysync.tsx reads, and the logs are read.
                await h.goto("cockpit");
                const route = await routeProbe(h, ctx.exitedId);
                const rosterLog = await readRosterLog(h);
                const failingRow = await rosterRow(h, ctx.failingId);
                const exitedMarked = await rosterRow(h, ctx.exitedId);
                const exitedDone = await procStatus(h, ctx.blockIds[ctx.exitedId]);
                const toastLog = await readToastLog(h);
                const mine = (text) => text.includes(`start-exited-${ctx.tag}`) || text.includes(`start-failed-${ctx.tag}`);
                const finishedToasts = (toastLog ?? []).filter((t) => t.label === FINISHED_LABEL && mine(t.title));
                const finishedOnScreen = (await h.ev(finishedToastsOnScreen)).filter(mine);
                const unread = await unreadOf(h);
                // The Events rail (cockpiteventsrail.tsx useRailTracking, which watched both launches move while the Cockpit
                // showed) lists a plain agent's move to idle as finished, so a dead launch must leave no such row. Its list
                // is on the page only while the rail is open: a collapsed one is opened as a person does, by the strip's
                // Events button (the rail starts open, so this is for a window that left it closed), and the detail says so.
                let rail = await h.ev(railState);
                let railOpenedBy = null;
                if (!rail.panel && rail.strip) {
                    await h.ev(`${RAIL}?.querySelector('button[aria-label="Events"]')?.click()`);
                    railOpenedBy = "the collapsed strip's Events button";
                    await polishWaitFor(h, RAIL_PANEL, 3000);
                    await sleep(RAIL_SLIDE_MS);
                    rail = await h.ev(railState);
                }
                const deadIds = [ctx.failingId, ctx.exitedId];
                const railForThem = rail.rows.filter((r) => deadIds.includes(r.focus));
                const railRule = await railRuleProbe(h, deadIds);
                await h.shot("cdp-shots/agent-start-failed-1c-no-finished.png");
                await stopToastLog(h);
                ctx.toastLogOn = false;
                await stopRosterLog(h);
                ctx.rosterLogOn = false;
                await emulateFocus(h, false);
                ctx.focusEmulated = false;
                recChecks(
                    "1c. a refused start and a pre-session exit raise no Finished notification and leave no unread",
                    {
                        // both rows read working (their pending launches), then idle: the move this step is about
                        failingWentWorkingToIdle: wentIdle(rosterLog, ctx.failingId, (e) => (e.startError ?? "").includes(REFUSAL)),
                        exitedWentWorkingToIdle: wentIdle(rosterLog, ctx.exitedId, (e) => e.exitedBeforeSession),
                        focusedInApp: route.focused === true,
                        cockpitShowing: route.surface === "cockpit" && route.viewing.length === 0,
                        // a Finished here would have been a toast: the absence below means something
                        finishedWouldBeToast: route.route === "toast",
                        failingReadsIdleWithError: failingRow?.state === "idle" && (failingRow.startError ?? "").includes(REFUSAL),
                        exitedControllerDone: exitedDone?.status === "done",
                        exitedRowMarked: exitedMarked?.exitedBeforeSession === true && exitedMarked.state === "idle",
                        toastLogRead: toastLog != null,
                        noFinishedToast: finishedToasts.length === 0,
                        noFinishedToastOnScreen: finishedOnScreen.length === 0,
                        noUnread: !unread.some(([id]) => id === ctx.failingId || id === ctx.exitedId),
                        // the Events rail: its list is on the page, and holds no finished row of either launch
                        railShown: rail.panel,
                        noFinishedRailRow: rail.panel && !railForThem.some((r) => r.event === "finished"),
                        // the rule behind it, on the rows as the roster holds them: none for the dead launches, finished for the
                        // same two rows without their marks (so the list above is empty by the rule, not by a rail that
                        // never watched or rows that carry no attribute)
                        railRuleSkipsDeadLaunches: railRule.rows === 2 && railRule.dead.length === 0,
                        railRuleListsAPlainMove:
                            railRule.rows === 2 &&
                            railRule.plain.length === 2 &&
                            railRule.plain.every((e) => e.endsWith(":finished")),
                    },
                    {
                        rosterLog,
                        route,
                        failingRow,
                        exitedDone,
                        exitedMarked,
                        toasts: toastLog,
                        finishedOnScreen,
                        unread,
                        // the rail's rows for the failing and the exited agent (their ids are the rows' data-rail-focus), what
                        // else the list held, and how the rail was shown
                        rail: {
                            railOpenedBy: railOpenedBy ?? "it was open",
                            panel: rail.panel,
                            empty: rail.empty,
                            rowsForThem: railForThem,
                            allRows: rail.rows.map((r) => `${r.event}:${r.focus ?? "-"}`),
                            rule: railRule,
                        },
                        staging: "the app's own panes started both controllers on the Cockpit; a roster and toast log was installed before the tabs existed",
                    }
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

                // While a Restart boots, the roster's row still holds the exit event's idle (wavesrv publishes it once), so
                // Chat's empty area, which decides from the roster, read "New conversation" until the harness reported
                // (chatempty.ts relaunching). This block's real boot lasts a few milliseconds (node prints a line and exits),
                // so the step stages what the store holds during one: the controller running, started after the row's idle
                // stamp, the settled exit it held replaced by it. It waits for the exit of 5c's run to settle first (its
                // idle event and its done status), since a later real event would take the staged one's place. The real
                // status is put back the way a reload leaves it, forgotten and read again, as 5b does.
                const settled = await waitProcStatus(
                    h,
                    exitedBlock,
                    (s) => s?.status === "done" && s.exitts >= s.startts,
                    EXITED_WAIT_MS
                );
                await polishWaitFor(h, exitedWithPeek(ctx.exitedId), EXITED_WAIT_MS);
                const idleRow = await baseRow(h, ctx.exitedId);
                const staged = await stageRelaunch(h, ctx.exitedId, exitedBlock);
                const stagedStatus = await procStatus(h, exitedBlock);
                const startingUp = await polishWaitFor(
                    h,
                    `!!document.querySelector('[data-agent-chat="${ctx.exitedId}"] [data-chat-empty="starting"]')`,
                    ROSTER_WAIT_MS
                );
                const relaunch = await h.ev(emptyChat(ctx.exitedId));
                await h.shot("cdp-shots/agent-start-failed-5d-relaunch-starting.png");
                const restored = await reseedProcStatus(h, exitedBlock);
                const exitedBack = await polishWaitFor(h, exitedWithPeek(ctx.exitedId), EXITED_WAIT_MS);
                recChecks(
                    "5d. a relaunch that boots reads Starting Claude Code in Chat, not New conversation",
                    {
                        priorExitSettled: settled?.status === "done",
                        rowHoldsExitIdle: idleRow?.state === "idle" && idleRow.idleSince != null && idleRow.transcriptPath == null,
                        staged: staged.staged === true,
                        startAfterIdleStamp: staged.staged === true && staged.startts > staged.idleSince,
                        storeReadsRunning: stagedStatus?.status === "running",
                        startingUp,
                        phaseStarting: relaunch?.phase === "starting",
                        titleStarting: relaunch?.title === "Starting Claude Code…",
                        notNewConversation: relaunch != null && !relaunch.title.includes("New conversation"),
                        realStatusBack: restored?.status === "done" && restored.code === EXIT_CODE,
                        exitedAgain: exitedBack,
                    },
                    { idleRow, staged, stagedStatus, relaunch, restored }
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

                // 9. A reload loses the controller status events, and the roster seeds each block from its one retained
                // agent:status, which for an agent that exited before its session is an idle row with the exit's stamp and no
                // transcript path: inside the idle grace, so the Cockpit hid it (an empty card) until Chat mounted and read the
                // status. The always-mounted shell reads it now (cockpitshell.tsx ShellSync, seedControllerStatusOnce), so the
                // list holds the agent at once. It runs last: a real reload, with the Cockpit showing and Live only off, as
                // step 7 left it (the model's atoms are not kept across a reload, and Live only starts off). Chat's own read is
                // ruled out twice, as the row's Chat not being in the page now, and never having been in it since it loaded
                // (a watcher installed in every new document): a Chat that came and went would have seeded the status itself.
                // The Agent surface resumes on the saved grid's focused cell after a reload (cockpitsurfacemodel.ts
                // resolveShownAgent) and mounts that agent's pane, Chat included: step 8 left it on the exited agent, whose own
                // Chat would then read the status and hide what the shell does. A person's reload resumes on the agent they
                // had in focus, and the Cockpit's other agents have no pane then, so the step does the same: a second
                // agent that exits before its session, made as the first is (so the roster lists it after the reload, which a
                // launch with no process never gets), is put in focus, and the saved grid resumes on it.
                ctx.otherName = `start-other-${ctx.tag}`;
                ctx.otherId = await makeAgentTab(kit, h, ctx, ctx.otherName, {
                    view: "term",
                    controller: "cmd",
                    cmd: "node",
                    "cmd:args": ["-e", EXIT_PROGRAM],
                    "cmd:shell": false,
                    "cmd:cwd": "~",
                });
                let otherReported = null;
                for (const deadline = Date.now() + EXITED_WAIT_MS; Date.now() < deadline; await sleep(150)) {
                    const base = await baseRow(h, ctx.otherId);
                    const row = await rosterRow(h, ctx.otherId);
                    if (base?.idleSince != null && row?.exitedBeforeSession) {
                        otherReported = { base, row };
                        break;
                    }
                }
                await focusAgent(h, ctx.otherId);
                const gridSaved = await polishWaitFor(
                    h,
                    `(localStorage.getItem("agent.grids") ?? "").includes(${JSON.stringify(ctx.otherId)})`,
                    3000
                );
                const gridBefore = await h.ev(`localStorage.getItem("agent.grids")`);
                await h.goto("cockpit");
                const watch = await h.cdp("Page.addScriptToEvaluateOnNewDocument", { source: chatWatchSource(ctx.exitedId) });
                ctx.chatWatchId = watch?.identifier;
                await h.ev("window.__arcBeforeReload = true");
                await h.reload();
                const bootedAt = Date.now();
                const freshPage = (await h.ev("window.__arcBeforeReload !== true")) === true;
                await h.goto("cockpit");
                const listUp = await polishWaitFor(h, `!!${IDLE_SECTION}`, RELOAD_LIST_WAIT_MS);
                if (listUp && !(await h.ev(`${IDLE_SECTION}.hasAttribute("data-open")`))) {
                    await h.ev(`${IDLE_SECTION}.querySelector("h2")?.click()`);
                }
                const listOpen = await polishWaitFor(h, `${IDLE_SECTION}?.hasAttribute("data-open") === true`, 3000);
                const listed = await polishWaitFor(
                    h,
                    `((${idleState})?.names ?? []).includes(${JSON.stringify(ctx.exitedName)})`,
                    RELOAD_LIST_WAIT_MS
                );
                const listedAfterMs = Date.now() - bootedAt;
                const afterReload = await h.ev(idleState);
                // a moment for the Agent surface to finish mounting the panes it will mount, then which Chats are in the page
                await sleep(1500);
                const chatNow = await h.ev(`!!document.querySelector('[data-agent-chat="${ctx.exitedId}"]')`);
                const chatEver = await h.ev("window.__arcChatSeen === true");
                const mountedChats = await h.ev(
                    `[...document.querySelectorAll("[data-agent-chat]")].map((e) => e.getAttribute("data-agent-chat"))`
                );
                const statusAfter = await procStatus(h, exitedBlock);
                const rowAfter = await rosterRow(h, ctx.exitedId);
                const stampAfter = await baseRow(h, ctx.exitedId);
                const cardAfter = await h.ev(`!!${gridCard(ctx.exitedId)}`);
                await h.shot("cdp-shots/agent-start-failed-9-after-reload.png");
                recChecks(
                    "9. after a page reload the Cockpit's Idle list holds the exited agent without Chat opening it",
                    {
                        freshPage,
                        idleListShown: listUp,
                        idleListOpen: listOpen,
                        listsExitedAgent: listed,
                        rowSaysWhy: (afterReload?.text ?? "").includes("Exited before it started a session"),
                        notOnGrid: cardAfter === false,
                        // the exit's idle stamp is inside the idle grace: without the overlay the Cockpit would hide the row,
                        // so its place in the list is the overlay's (the status read) and not the grace running out
                        stampInsideGrace: stampAfter?.ageMs != null && stampAfter.ageMs < stampAfter.graceMs,
                        noTranscriptPath: stampAfter?.transcriptPath == null,
                        rosterMarksIt: rowAfter?.exitedBeforeSession === true && rowAfter.state === "idle",
                        chatNotMounted: chatNow === false,
                        chatNeverMounted: chatEver === false,
                        statusDone: statusAfter?.status === "done",
                    },
                    {
                        listedAfterMs,
                        afterReload,
                        rowAfter,
                        stampAfter,
                        statusAfter,
                        chatNow,
                        chatEver,
                        mountedChats,
                        cardAfter,
                        // what the reload resumed on instead: the second agent, exited and in focus before it
                        otherId: ctx.otherId,
                        otherReported,
                        gridSaved,
                        gridBefore,
                    }
                );

                // 9b. A plain terminal has a block, reads idle and has no transcript path, as an agent that ended before its
                // session does, but it has no session to start and its tab outlives its shell (shellcontroller.go
                // agentShouldCloseOnExit closes a non-agent block only with cmd:closeonexit; Enter starts the shell again), so a
                // controller status of done is only its shell ending: it never reads "Exited before it started a session"
                // (chatempty.ts exitedBeforeSession, which withExitedBeforeSession and the send path share, and
                // needsControllerStatus, which the reload's seed reads). A terminal sits in model.terminalsAtom, which neither
                // the roster overlay nor the Cockpit's Idle list reads, so the rows and the list alone would stay as they are
                // with or without that rule: the step also asks the app's own rules about the terminal's real row and the
                // staged status, and about the same row as an agent's (which does read exited), so its "no" is the rule's.
                // The terminal is a real tab, and its shell starts by itself; the status the store holds is staged as done
                // once the shell reports running, at a version that leads the clock (stageShellDone: the shell's first prompt
                // republishes its status a second later, which would replace one just ahead), and put back the way 5b does,
                // forgotten and read again. It runs after 9's reload, which this tab must not change.
                await h.goto("cockpit");
                ctx.terminalName = `start-term-${ctx.tag}`;
                try {
                    ctx.terminalId = await makeTerminalTab(kit, h, ctx, ctx.terminalName);
                } catch (e) {
                    rec(
                        "9b. a plain terminal whose shell ended does not read exited before its session",
                        false,
                        JSON.stringify({ terminalTab: `could not make a plain terminal tab: ${e?.message ?? e}` })
                    );
                    return steps;
                }
                const termBlock = ctx.blockIds[ctx.terminalId];
                let termRow = null;
                for (const deadline = Date.now() + ROSTER_WAIT_MS; Date.now() < deadline; await sleep(150)) {
                    termRow = await anyRosterRow(h, ctx.terminalId);
                    if (termRow?.kind === "terminal") {
                        break;
                    }
                }
                const shellBefore = await waitProcStatus(h, termBlock, (s) => s?.status === "running", EXITED_WAIT_MS);
                let termStaged = null;
                let termRules = null;
                let termStillStaged = null;
                let termRowAfter = null;
                let termIdle = null;
                let termIdleOpen = false;
                let termRestored = null;
                try {
                    termStaged = await stageShellDone(h, termBlock);
                    const termIdleUp = await polishWaitFor(h, `!!${IDLE_SECTION}`, ROSTER_WAIT_MS);
                    if (termIdleUp && !(await h.ev(`${IDLE_SECTION}.hasAttribute("data-open")`))) {
                        await h.ev(`${IDLE_SECTION}.querySelector("h2")?.click()`);
                    }
                    termIdleOpen = await polishWaitFor(h, `${IDLE_SECTION}?.hasAttribute("data-open") === true`, 3000);
                    // a reading that must not appear has no state to wait for: a second lets the roster recompute and the list draw
                    await sleep(1_000);
                    termRowAfter = await anyRosterRow(h, ctx.terminalId);
                    termRules = await terminalRules(h, ctx.terminalId, termBlock);
                    termIdle = await h.ev(idleRows);
                    termStillStaged = await procStatus(h, termBlock);
                    await h.shot("cdp-shots/agent-start-failed-9b-terminal-shell-ended.png");
                } finally {
                    termRestored = await reseedProcStatus(h, termBlock);
                }
                const termIdleNames = (termIdle ?? []).map((r) => r.name);
                recChecks(
                    "9b. a plain terminal whose shell ended does not read exited before its session",
                    {
                        rowIsTerminal: termRow?.kind === "terminal",
                        // the staged status is the store's, and still was after the reads
                        stagedDone: termStaged != null && termStillStaged?.status === "done",
                        rowNotMarked: termRowAfter?.kind === "terminal" && termRowAfter.exitedBeforeSession === false,
                        activityNotExited: termRowAfter != null && !(termRowAfter.activity ?? "").includes(EXITED_ACTIVITY),
                        rowStillIdle: termRowAfter?.state === "idle" && !termRowAfter.hasTranscriptPath,
                        // the rules, on the real row and the staged status
                        ruleSaysNotExited: termRules?.exitedBeforeSession === false,
                        overlayHandsRowBack: termRules?.overlayHandsRowBack === true,
                        seedReadsNothing: termRules?.needsStatusRead === false,
                        // the controls: as an agent's, the same row and status read exited and want their status read
                        controlAgentReadsExited: termRules?.asAgentExitedBeforeSession === true,
                        controlAgentWantsRead: termRules?.asAgentNeedsStatusRead === true,
                        // the Idle list: shown and open, still saying the line on the agent that earned it (so the line would
                        // show), and with no row for the terminal at all
                        idleListShown: termIdle != null,
                        idleListOpen: termIdleOpen,
                        listStillSaysItForTheExitedAgent: (termIdle ?? []).some(
                            (r) => r.name === ctx.exitedName && r.line.includes(EXITED_ACTIVITY)
                        ),
                        terminalNotInIdleList: termRowAfter != null && !termIdleNames.includes(termRowAfter.name),
                        noIdleRowSaysItForTerminal: !(termIdle ?? []).some(
                            (r) => r.name === ctx.terminalName && r.line.includes(EXITED_ACTIVITY)
                        ),
                        // the real status back: not the staged done
                        realStatusBack: termRestored == null || termRestored.status !== "done",
                    },
                    {
                        terminalTab: { tabId: ctx.terminalId, blockId: termBlock, name: ctx.terminalName },
                        shellBefore,
                        staged: termStaged,
                        termRow,
                        termRowAfter,
                        rules: termRules,
                        stillStaged: termStillStaged,
                        idleRows: termIdle,
                        restored: termRestored,
                    }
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
                // step 1c's focus emulation and toast log (it puts them back itself once its checks are read; a throw before
                // that leaves them), and step 9's watcher, installed in every new document
                if (ctx.toastLogOn) {
                    await step("stop the toast log", () => stopToastLog(h));
                }
                if (ctx.rosterLogOn) {
                    await step("stop the roster log", () => stopRosterLog(h));
                }
                if (ctx.focusEmulated) {
                    await step("turn focus emulation off", () => emulateFocus(h, false));
                }
                if (ctx.chatWatchId != null) {
                    await step("remove the chat watcher", () =>
                        h.cdp("Page.removeScriptToEvaluateOnNewDocument", { identifier: ctx.chatWatchId })
                    );
                }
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
