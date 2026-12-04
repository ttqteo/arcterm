// The phone page: draws what waits on the owner from /api/waiting, answers questions, opens the chat with
// a handed-over agent (#agent/<tab>), turns remote mode off and subscribes to pushes. Every string from
// the server goes in as text, never as markup.

import { openChat } from "./chat.js";
import { askInline, chatTab, rowStateLabel } from "./chatmodel.js";
import {
    agentProject,
    answerFailNotice,
    answerText,
    base64UrlToBytes,
    buildAnswers,
    countsLine,
    failReason,
    formatAge,
    keptScroll,
    needsApproval,
    needYouTitle,
    optionCountLine,
    pageOutdated,
    permissionNotice,
    projectTitle,
    rowAgent,
    rowTabs,
    runCounts,
    runWorkerText,
    shownWord,
    splitRecommended,
    takeNotice,
    viewState,
} from "./model.js";
import {
    canStart,
    filterProjects,
    goalTooLong,
    keepPick,
    modelCaption,
    modelFor,
    projectAge,
    projectsState,
    startOutcome,
    visibleProjects,
} from "./newagentmodel.js";

const REFRESH_MS = 10 * 1000;
const PC_LOCK_REREAD_MS = 1500;
// Leaving a chat waits for its release post so the list never reads the agent as still handed. The chat bounds
// its own wait to about 2 s; this is the page's backstop, so the list can never wait longer than that.
const LEAVE_WAIT_MS = 3 * 1000;
const LAST_REACHED_KEY = "arc-remote.lastReached";
// an expired access session turns api calls into a redirect to the login; one reload per window sends the
// page through it without looping when the login itself keeps failing
const LOGIN_RELOAD_KEY = "arc-remote.loginReload";
const LOGIN_RELOAD_GAP_MS = 30 * 1000;
const HELD_KIND = "run-land-held";
const GONE_NOTICE = "That question was already answered or withdrawn, so nothing was sent.";

const ICON_CHEVRON_RIGHT = '<path d="M9 6l6 6-6 6"></path>';
const ICON_CHEVRON_LEFT = '<path d="M15 6l-6 6 6 6"></path>';
const ICON_PAUSE = '<path d="M8 5v14M16 5v14"></path>';
const ICON_DESK = '<rect x="3" y="4" width="18" height="12" rx="2"></rect><path d="M8 20h8M12 16v4"></path>';
const ICON_CHECK = '<path d="M5 12l5 5 9-10"></path>';
const ICON_CHEVRON_DOWN = '<path d="M6 9l6 6 6-6"></path>';
const ICON_PLUS = '<path stroke-linecap="round" d="M12 5v14M5 12h14"></path>';
const ICON_CLOSE = '<path stroke-linecap="round" d="M6 6l12 12M18 6L6 18"></path>';
const ICON_PICKED = '<path stroke-linecap="round" stroke-linejoin="round" d="M5 12.5l4.5 4.5L19 7"></path>';
const ICON_INFO =
    '<circle cx="12" cy="12" r="9.3"></circle><path stroke-linecap="round" d="M12 7.5v5M12 16.2h.01"></path>';

// the New agent sheet slides on a CSS transition (phone.css .sheet); a transitionend that never comes (the tab
// hidden mid-close) still removes the nodes after this
const SHEET_REMOVE_BACKSTOP_MS = 450;
const START_FAILED = "The agent did not start.";
const PROJECTS_UNREACHABLE = "arcterm is not reachable.";
const PROJECTS_NONE = "No projects yet. Run Claude Code in a folder at the desk once, and it shows here.";
const NO_MODEL_NOTE = "No model picked: Claude uses its own default.";
const GOAL_TOO_LONG = "The goal is over 16 KiB. Shorten it to start the agent.";

const app = document.getElementById("app");
const state = {
    loaded: false,
    list: null,
    error: null,
    answering: null, // { q, picks: number[][], texts: string[], sending }
    sent: null, // { q, text }
    notice: "",
    confirmOff: false,
    turnedOff: false,
    subscribing: false,
    subscribed: false,
    chat: null, // { tab, close } while a chat is open
    // how many chats are being left: their release posts are still going, so a list drawn now could read the
    // agent as handed over; render() waits for the count to reach zero
    leaving: 0,
    // which view render() drew last (null while a chat holds the page), so a redraw of the same view keeps its scroll
    drawn: null,
    // keys of shown rows whose reason the owner expanded; the 10s refresh redraws every row
    expanded: new Set(),
    // the 10s refresh redraws every row, so what a row shows lives here, not in its element:
    taking: new Set(), // tabs whose take is in flight
    takeErrors: new Map(), // tab -> "Not taken: <reason>", until that row's next take
    // an answer or an approval posted from an agent's row (keyed by its tab): pressed holds the rows whose post is
    // in flight, so a second press is ignored and their buttons stay off; rowNotices the line a refused or failed
    // post left on its row, until that row's next press or until the row leaves the list
    pressed: new Set(),
    rowNotices: new Map(),
    listScroll: 0, // the list's scroll offset when it was last drawn, for the way back from an answer page
    openRuns: new Set(), // keys of the run rows the owner opened
    pcError: "", // what the last Computer press answered when it was not 200
    build: "", // the build the first list named: the page's own code is that build's
    // the New agent sheet while it is open (see openSheet); render() and the outdated-page reload leave the page
    // alone until it closes
    sheet: null,
    starting: false, // a POST /api/agents/new is in flight, so even a sheet opened since cannot start a second
    closingSheet: null, // removes the nodes of a sheet still sliding away
    // { tab, notice, path, goal, listed }: an agent a sheet started that was not taken in time. Until it is taken
    // or leaves the list, every sheet opened offers Open this agent for it, never a second start on the same goal.
    created: null,
};

function h(tag, props, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props ?? {})) {
        if (v == null || v === false) {
            continue;
        }
        if (k === "class") {
            el.className = v;
        } else if (k.startsWith("on")) {
            el.addEventListener(k.slice(2), v);
        } else {
            el.setAttribute(k, v === true ? "" : String(v));
        }
    }
    el.append(...children.flat().filter((c) => c != null && c !== false && c !== ""));
    return el;
}

// icon markup is the constants above, never server data
function icon(paths, size, strokeWidth = 2) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("width", size);
    svg.setAttribute("height", size);
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", strokeWidth);
    svg.setAttribute("aria-hidden", "true");
    svg.innerHTML = paths;
    return svg;
}

function age(since) {
    return since > 0 ? formatAge(Date.now() - since) : "";
}

function clock(ts) {
    const d = new Date(ts);
    const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    if (d.toDateString() === new Date().toDateString()) {
        return time;
    }
    return `${d.toLocaleDateString([], { month: "short", day: "numeric" })}, ${time}`;
}

async function post(path, body) {
    return fetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        cache: "no-store",
        redirect: "manual",
    });
}

// one string field of an answer's JSON body, "" when the body is not JSON or lacks it
async function bodyField(res, field) {
    try {
        return (await res.json())[field] ?? "";
    } catch {
        return "";
    }
}

// an answer's JSON body, null when it is not JSON
async function bodyJson(res) {
    try {
        return await res.json();
    } catch {
        return null;
    }
}

function reloadForLogin() {
    const last = Number(sessionStorage.getItem(LOGIN_RELOAD_KEY) ?? 0);
    if (Date.now() - last < LOGIN_RELOAD_GAP_MS) {
        return false;
    }
    sessionStorage.setItem(LOGIN_RELOAD_KEY, String(Date.now()));
    location.reload();
    return true;
}

async function refresh() {
    if (state.turnedOff || document.visibilityState !== "visible") {
        return;
    }
    let list = null;
    let error = null;
    try {
        const res = await fetch("/api/waiting", { cache: "no-store", redirect: "manual" });
        if (res.type === "opaqueredirect" && reloadForLogin()) {
            return;
        }
        if (!res.ok) {
            throw new Error(`HTTP ${res.status}`);
        }
        list = await res.json();
        localStorage.setItem(LAST_REACHED_KEY, String(Date.now()));
    } catch (e) {
        error = e;
    }
    if (state.turnedOff) {
        return;
    }
    if (list && reloadIfOutdated(list.build)) {
        return;
    }
    state.loaded = true;
    state.list = list;
    state.error = error;
    // a refused take stays only on a row that is still listed
    const listed = new Set((list?.agents ?? []).map((a) => a.tab));
    for (const tab of state.takeErrors.keys()) {
        if (list && !listed.has(tab)) {
            state.takeErrors.delete(tab);
        }
    }
    // a notice from a press stays on its row while the row is in the list
    if (list) {
        const rows = rowTabs(list);
        for (const tab of state.rowNotices.keys()) {
            if (!rows.has(tab)) {
                state.rowNotices.delete(tab);
            }
        }
    }
    // the agent a sheet started is let go once it is handed over, or once it was listed and has left the list (it
    // may not be listed yet while it starts)
    if (list && state.created) {
        const handed = (list.handed ?? []).some((a) => a.tab === state.created.tab);
        if (handed || (state.created.listed && !listed.has(state.created.tab))) {
            state.created = null;
        } else if (listed.has(state.created.tab)) {
            state.created.listed = true;
        }
    }
    // an open answer keeps its picks and typing, a chat draws from its own stream and the New agent sheet sits
    // over the list (render() skips while it is open); the list redraws when the owner goes back to it
    if (!state.answering && !state.sent && !state.chat) {
        render();
    }
}

// Arc was updated while the page stayed open (a PWA can stay in memory for days): reload so the new page's
// code runs. Never mid-answer, in a chat, in the New agent sheet, while confirming Turn off or while something is
// typed into; the next refresh after that tries again.
function reloadIfOutdated(build) {
    if (!state.build) {
        state.build = build ?? "";
        return false;
    }
    if (!pageOutdated(state.build, build)) {
        return false;
    }
    const typing = document.activeElement?.matches?.("input, textarea, [contenteditable]") ?? false;
    if (state.answering || state.sent || state.chat || state.sheet || state.leaving > 0 || state.confirmOff || typing) {
        return false;
    }
    location.reload();
    return true;
}

function backToList() {
    state.answering = null;
    state.sent = null;
    render();
    refresh();
}

// header

function listHeader(sub) {
    return h(
        "header",
        { class: "head" },
        h(
            "div",
            { class: "head-row" },
            h("h1", null, needYouTitle(state.list)),
            h("span", { class: "chip chip-on" }, h("span", { class: "chip-dot" }), "Remote on")
        ),
        h("div", { class: "head-sub" }, sub)
    );
}

function backHeader() {
    return h(
        "header",
        { class: "back-head" },
        h("button", { type: "button", class: "link", onclick: backToList }, icon(ICON_CHEVRON_LEFT, 16), "Waiting")
    );
}

// the waiting list

function canTurnOnNotifications() {
    return (
        !state.subscribed &&
        !!state.list?.vapidpublic &&
        "serviceWorker" in navigator &&
        "PushManager" in window &&
        "Notification" in window &&
        Notification.permission === "default"
    );
}

async function turnOnNotifications() {
    state.subscribing = true;
    render();
    try {
        const permission = await Notification.requestPermission();
        if (permission === "granted") {
            const reg = await navigator.serviceWorker.ready;
            const sub = await reg.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: base64UrlToBytes(state.list.vapidpublic),
            });
            const res = await post("/api/subscribe", sub);
            if (!res.ok) {
                throw new Error(`arcterm answered ${res.status}`);
            }
            state.subscribed = true;
        }
    } catch (e) {
        state.notice = `Notifications did not turn on: ${e.message}`;
    }
    state.subscribing = false;
    render();
}

function notificationsButton() {
    if (!canTurnOnNotifications()) {
        return null;
    }
    return h(
        "button",
        { type: "button", class: "btn", disabled: state.subscribing, onclick: turnOnNotifications },
        state.subscribing ? "Turning on notifications…" : "Turn on notifications"
    );
}

function noticeLine() {
    return state.notice ? h("div", { class: "notice", role: "status" }, state.notice) : null;
}

// opens the full-screen answer page for a question: a Questions card and a row's Answer button both come here
function openAnswer(q) {
    state.notice = "";
    state.answering = { q, picks: q.questions.map(() => []), texts: q.questions.map(() => "") };
    render();
}

function questionCard(q) {
    const first = q.questions?.[0] ?? {};
    return h(
        "button",
        { type: "button", class: "card", onclick: () => openAnswer(q) },
        metaRow(q),
        first.header ? h("span", { class: "qheader" }, first.header) : null,
        h("span", { class: "qtext" }, first.question ?? ""),
        h(
            "span",
            { class: "card-foot" },
            h("span", null, optionCountLine(q)),
            h("span", { class: "card-go" }, "Answer", icon(ICON_CHEVRON_RIGHT, 12))
        )
    );
}

function metaRow(q) {
    const waited = age(q.waitingsince);
    return h(
        "span",
        { class: "meta" },
        h("span", { class: "rt-dot", "data-rt": q.runtime || "none", "aria-hidden": "true" }),
        h("span", { class: "meta-agent" }, q.source),
        q.project ? h("span", { class: "meta-project" }, q.project) : null,
        waited ? h("span", { class: "meta-age" }, `waiting ${waited}`) : null
    );
}

// the dot on an agent row's left: coloured by what the agent is doing, not by its runtime
function leadDot(agentState) {
    return h("span", { class: "lead-dot", "data-state": agentState, "aria-hidden": "true" });
}

// the first line of an agent row: state dot, name, the project when it differs, "On phone" for a handed-over agent,
// and the state chip
function agentMeta(a, onPhone = false) {
    const project = agentProject(a);
    return h(
        "span",
        { class: "meta" },
        leadDot(a.state),
        h("span", { class: "meta-agent" }, a.name || a.tab),
        project ? h("span", { class: "meta-project" }, project) : null,
        onPhone ? h("span", { class: "on-phone", "data-on-phone": true }, "On phone") : null,
        h(
            "span",
            { class: "state-chip", "data-state": a.state },
            h("span", { class: "state-dot", "aria-hidden": "true" }),
            rowStateLabel(a, Date.now())
        )
    );
}

// The head of a handed-over agent's row: a button, marked On phone, that opens its chat.
function handedRow(a) {
    return h(
        "button",
        {
            type: "button",
            class: "agent-row",
            "data-handed-row": a.tab,
            onclick: () => {
                location.hash = `#agent/${encodeURIComponent(a.tab)}`;
            },
        },
        agentMeta(a, true),
        h("span", { class: "agent-line-row" }, h("span", { class: "agent-line" }, a.line), icon(ICON_CHEVRON_RIGHT, 14))
    );
}

// The head of any other agent's row. One the phone can take is a button that takes it and opens its chat; one it
// cannot (a codex, agy or opencode session, an agent with no terminal) is a muted row, shown for the glance.
function agentRow(a) {
    if (!a.takeable) {
        return h(
            "div",
            { class: "agent-row untakeable", "data-agent-row": a.tab, "data-untakeable": true },
            agentMeta(a),
            a.line ? h("span", { class: "agent-line" }, a.line) : null
        );
    }
    const taking = state.taking.has(a.tab);
    const refused = state.takeErrors.get(a.tab);
    return h(
        "button",
        {
            type: "button",
            class: "agent-row",
            "data-agent-row": a.tab,
            "aria-busy": taking ? "true" : null,
            onclick: () => takeAgent(a.tab),
        },
        agentMeta(a),
        h(
            "span",
            { class: "agent-line-row" },
            h("span", { class: "agent-line" }, a.line),
            icon(ICON_CHEVRON_RIGHT, 14)
        ),
        taking ? h("span", { class: "take-note" }, "Taking…") : null,
        refused ? h("span", { class: "take-error", "data-take-error": true }, refused) : null
    );
}

// A tap takes the agent at once: on 200 its chat opens as a handed-over agent's does; on a refusal the row
// says why and stays listed. True when the take worked (the New agent sheet's Open this agent reads it).
async function takeAgent(tab) {
    if (state.taking.has(tab)) {
        return false;
    }
    state.taking.add(tab);
    state.takeErrors.delete(tab);
    render();
    let res = null;
    try {
        res = await post(`/api/agents/${encodeURIComponent(tab)}/hand`, {});
    } catch {
        // arcterm did not answer: takeNotice says so below
    }
    const reason = res?.status === 409 ? await bodyField(res, "reason") : "";
    state.taking.delete(tab);
    if (res?.ok) {
        if (state.created?.tab === tab) {
            state.created = null;
        }
        location.hash = `#agent/${encodeURIComponent(tab)}`;
        return true;
    }
    state.takeErrors.set(tab, takeNotice(res ? res.status : null, reason));
    render();
    return false;
}

// A project group's row: the agent's head (handedRow or agentRow, a button of its own) and, under it and outside
// it, the question the agent asks, the permission buttons of a handed agent and the line a press left. A press in a
// block never opens or takes the agent, and no button sits inside another.
function listRow(row) {
    const agent = rowAgent(row);
    if (!agent) {
        return null;
    }
    return h(
        "div",
        { class: "row", "data-phone-row-kind": row.kind },
        row.kind === "handed" ? handedRow(agent) : agentRow(agent),
        row.question ? questionBlock(row, agent.tab) : null,
        permissionBlock(row, agent.tab),
        rowNotice(agent.tab)
    );
}

// The agent's question, under its line. One the chat would answer with a tap (askInline) is answered here, an
// option per button; any other opens the answer page for it.
function questionBlock(row, tab) {
    const q = row.question;
    const first = q.questions?.[0] ?? {};
    const busy = state.pressed.has(tab);
    return h(
        "div",
        { class: "row-block", "data-row-question": q.oref },
        first.header ? h("span", { class: "qheader" }, first.header) : null,
        h("span", { class: "qtext" }, first.question ?? ""),
        askInline(q)
            ? h(
                  "div",
                  { class: "options", role: "group", "aria-label": first.header || "Options" },
                  first.options.map((opt, oi) =>
                      optionButton(opt, oi, {
                          "data-row-option": oi,
                          disabled: busy,
                          onclick: () => answerInRow(row, oi),
                      })
                  )
              )
            : h(
                  "button",
                  { type: "button", class: "btn", "data-row-answer": q.oref, onclick: () => openAnswer(q) },
                  "Answer"
              )
    );
}

// A handed agent that waits on a permission: the prompt in full (its line in the head is cut to one) and the two
// buttons. Any other agent in that state only shows its line, and is taken before it is answered.
function permissionBlock(row, tab) {
    if (!needsApproval(row)) {
        return null;
    }
    const agent = row.handed;
    const busy = state.pressed.has(tab);
    const path = (kind) => `/api/agents/${encodeURIComponent(tab)}/${kind}`;
    const decide = (kind) => () =>
        pressInRow(tab, () => post(path(kind), { permid: agent.permid }), permissionNoticeFor);
    return h(
        "div",
        { class: "row-block", "data-row-permission": tab },
        agent.line ? h("span", { class: "row-prompt" }, agent.line) : null,
        h(
            "div",
            { class: "btn-row" },
            h(
                "button",
                {
                    type: "button",
                    class: "btn btn-primary",
                    "data-row-approve": true,
                    disabled: busy,
                    onclick: decide("approve"),
                },
                "Approve"
            ),
            h(
                "button",
                { type: "button", class: "btn", "data-row-deny": true, disabled: busy, onclick: decide("deny") },
                "Deny"
            )
        )
    );
}

// what a press left on its row: it stays until the row's next press, or until the row leaves the list
function rowNotice(tab) {
    const text = state.rowNotices.get(tab);
    return text ? h("div", { class: "row-notice", "data-row-notice": true }, text) : null;
}

function answerInRow(row, optionIndex) {
    const q = row.question;
    const answers = buildAnswers(q.questions, [[optionIndex]], [""], q.prose);
    if (!answers) {
        return;
    }
    pressInRow(
        rowAgent(row).tab,
        () => post("/api/answer", { oref: q.oref, askid: q.askid, answers }),
        (res) => (res?.status === 409 ? GONE_NOTICE : answerFailNotice(res ? res.status : null))
    );
}

async function permissionNoticeFor(res) {
    return permissionNotice(res ? res.status : null, res ? await bodyJson(res) : null);
}

// One press from an agent's row posts once: a second press while it is out is ignored and the row's buttons stay
// off. When it went through, the list refreshes and the row loses what it asked; when it did not, noticeFor words
// why on the row and the list refreshes under it (a 409 means the desk moved first).
async function pressInRow(tab, send, noticeFor) {
    if (state.pressed.has(tab)) {
        return;
    }
    state.pressed.add(tab);
    state.rowNotices.delete(tab);
    render();
    let res = null;
    try {
        res = await send();
    } catch {
        // noticeFor words it as not reachable
    }
    if (res?.ok) {
        await refresh();
        state.pressed.delete(tab);
        render();
        return;
    }
    state.rowNotices.set(tab, await noticeFor(res));
    state.pressed.delete(tab);
    render();
    refresh();
}

// One row per run with a live worker: its name, its workers' counts and, when one of them needs the owner, a
// chip sending the owner to the desk. A tap opens the workers under it, read-only: a worker cannot be taken.
function runRow(run) {
    const open = state.openRuns.has(run.key);
    const toggle = () => {
        if (open) {
            state.openRuns.delete(run.key);
        } else {
            state.openRuns.add(run.key);
        }
        render();
    };
    return h(
        "div",
        { class: "run" },
        h(
            "button",
            {
                type: "button",
                class: "agent-row run-row",
                "data-run-row": run.key,
                "aria-expanded": open ? "true" : "false",
                onclick: toggle,
            },
            h(
                "span",
                { class: "meta" },
                h("span", { class: "meta-agent run-name" }, run.name || run.key),
                run.needsyou
                    ? h(
                          "span",
                          { class: "run-need", "data-run-needs": true },
                          icon(ICON_DESK, 11, 2),
                          "Needs you at the desk"
                      )
                    : null
            ),
            h(
                "span",
                { class: "agent-line-row" },
                h("span", { class: "agent-line" }, runCounts(run)),
                icon(ICON_CHEVRON_DOWN, 14)
            )
        ),
        open
            ? h(
                  "div",
                  { class: "run-workers" },
                  (run.workers ?? []).map((w) =>
                      h("div", { class: "run-worker", "data-run-worker": w.tab }, leadDot(w.state), runWorkerText(w))
                  )
              )
            : null
    );
}

// Computer: lock it and nudge its volume. One press is one request; only a refusal or a failure draws, so a
// run of volume taps does not rebuild the buttons under the finger.
async function pcPress(path, body) {
    let error = "";
    try {
        const res = await post(path, body);
        if (!res.ok) {
            error = failReason(res.status, await bodyField(res, "error"));
        }
    } catch {
        error = failReason(null, "");
    }
    if (error !== state.pcError) {
        state.pcError = error;
        render();
    }
    // the lock lands a moment after the call returns: read the state again then, not at the next 10 s tick
    if (!error && path === "/api/pc/lock") {
        setTimeout(refresh, PC_LOCK_REREAD_MS);
    }
}

// The word beside the Computer heading: the waiting list's locked, which is null where the computer cannot tell.
function pcLockState(locked) {
    if (locked !== true && locked !== false) {
        return null;
    }
    return h("span", { class: "pc-state", "data-pc-locked": String(locked) }, locked ? "Locked" : "Unlocked");
}

function pcSection() {
    if (!state.list?.pc) {
        return null;
    }
    const locked = state.list.locked === true;
    const button = (key, label, path, body, disabled = false) =>
        h(
            "button",
            { type: "button", class: "btn", "data-pc": key, disabled, onclick: () => pcPress(path, body) },
            label
        );
    return h(
        "section",
        { class: "section", "aria-label": "Computer" },
        h("div", { class: "pc-head" }, h("h2", null, "Computer"), pcLockState(state.list.locked)),
        button("lock", locked ? "Locked" : "Lock", "/api/pc/lock", {}, locked),
        h(
            "div",
            { class: "btn-row" },
            button("down", "Volume down", "/api/pc/volume", { step: "down" }),
            button("mute", "Mute", "/api/pc/volume", { step: "mute" }),
            button("up", "Volume up", "/api/pc/volume", { step: "up" })
        ),
        state.pcError ? h("div", { class: "send-error", role: "alert", "data-pc-error": true }, state.pcError) : null
    );
}

function shownRow(s) {
    return h(
        "div",
        { class: "shown" },
        h(
            "div",
            { class: "meta" },
            h(
                "span",
                { class: "word", "data-kind": s.kind },
                s.kind === HELD_KIND ? icon(ICON_PAUSE, 10, 2.4) : null,
                shownWord(s.kind)
            ),
            s.project ? h("span", { class: "meta-project" }, s.project) : null,
            s.waitingsince > 0 ? h("span", { class: "meta-age quiet" }, age(s.waitingsince)) : null
        ),
        h("div", { class: "shown-title" }, s.title),
        s.reason ? reasonBlock(s) : null,
        h("div", { class: "desk" }, icon(ICON_DESK, 13, 1.8), "Clear it at the desk")
    );
}

// a long reason (a held land's git output) shows three lines until the owner asks for the rest
function reasonBlock(s) {
    const open = state.expanded.has(s.key);
    const toggle = () => {
        if (open) {
            state.expanded.delete(s.key);
        } else {
            state.expanded.add(s.key);
        }
        render();
    };
    return [
        h("div", { class: open ? "shown-reason" : "shown-reason clamped" }, s.reason),
        h(
            "button",
            { type: "button", class: "link", "data-reason-toggle": true, onclick: toggle },
            open ? "Show less" : "Show all"
        ),
    ];
}

// a toggle shows only where the clamp cut something; that needs layout, so it runs after the draw
function hideNeedlessToggles() {
    for (const el of app.querySelectorAll(".shown-reason.clamped")) {
        if (el.scrollHeight <= el.clientHeight + 1) {
            el.nextElementSibling.hidden = true;
        }
    }
}

function offFooter(end = false) {
    const controls = state.confirmOff
        ? h(
              "div",
              { class: "btn-row" },
              h(
                  "button",
                  {
                      type: "button",
                      class: "btn",
                      onclick: () => {
                          state.confirmOff = false;
                          render();
                      },
                  },
                  "Keep it on"
              ),
              h("button", { type: "button", class: "btn btn-danger", onclick: turnOff }, "Turn off now")
          )
        : h(
              "button",
              {
                  type: "button",
                  class: "btn",
                  onclick: () => {
                      state.confirmOff = true;
                      render();
                  },
              },
              "Turn off remote mode"
          );
    return h(
        "footer",
        { class: end ? "foot foot-end" : "foot" },
        controls,
        h(
            "div",
            { class: "foot-text" },
            "This page goes offline, every handed-over agent goes back to the desk, and the PC may sleep again."
        )
    );
}

async function turnOff() {
    let res = null;
    try {
        res = await post("/api/off", {});
    } catch {
        // falls through to the notice below
    }
    state.confirmOff = false;
    if (!res?.ok) {
        state.notice = "Remote mode did not turn off: arcterm did not answer. Try again.";
        render();
        return;
    }
    localStorage.setItem(LAST_REACHED_KEY, String(Date.now()));
    // the listener is closing; a refresh racing it must not draw the list back
    state.turnedOff = true;
    state.list = null;
    state.error = new Error("turned off");
    render();
}

// one project group: its name, then its agents' rows in the order the server sent
function projectSection(group) {
    const name = projectTitle(group.project);
    return h(
        "section",
        { class: "section", "data-phone-project": group.project, "aria-label": name },
        h("h2", null, name),
        (group.rows ?? []).map(listRow)
    );
}

// Top to bottom: the questions no listed agent owns, each project's agents (a question in its agent's row), what
// waits at the desk, runs, New agent, Computer.
function mainView() {
    const orphans = state.list.orphans ?? [];
    const projects = state.list.projects ?? [];
    const shown = state.list.shown ?? [];
    const runs = state.list.runs ?? [];
    const allHeld = shown.every((s) => s.kind === HELD_KIND);
    return [
        listHeader(countsLine(state.list)),
        h(
            "main",
            { class: "main" },
            noticeLine(),
            notificationsButton(),
            orphans.length
                ? h(
                      "section",
                      { class: "section", "aria-label": "Questions" },
                      h("h2", null, "Questions"),
                      orphans.map(questionCard)
                  )
                : null,
            projects.map(projectSection),
            shown.length
                ? h(
                      "section",
                      { class: "section", "aria-label": allHeld ? "Held runs" : "Waiting at the desk" },
                      h("h2", null, allHeld ? "Held runs" : "Waiting at the desk"),
                      shown.map(shownRow)
                  )
                : null,
            runs.length
                ? h("section", { class: "section", "aria-label": "Runs" }, h("h2", null, "Runs"), runs.map(runRow))
                : null,
            newAgentButton(),
            pcSection(),
            offFooter(true)
        ),
    ];
}

function emptyView() {
    return [
        listHeader(countsLine(state.list)),
        h(
            "main",
            { class: "main main-blank" },
            noticeLine(),
            h("div", { class: "blank-title" }, "Nothing is waiting on you."),
            h("div", { class: "blank-text" }, "Your phone buzzes when one asks you something or a run is held."),
            newAgentButton(),
            notificationsButton(),
            pcSection()
        ),
        offFooter(),
    ];
}

function unreachableView() {
    const last = Number(localStorage.getItem(LAST_REACHED_KEY) ?? 0);
    return [
        h(
            "header",
            { class: "head" },
            h(
                "div",
                { class: "head-row" },
                h("h1", null, "Waiting on you"),
                h("span", { class: "chip chip-off" }, h("span", { class: "chip-dot" }), "Not reachable")
            ),
            h("div", { class: "head-sub" }, last ? `Last reached ${clock(last)}` : "Not reached from this phone yet")
        ),
        h(
            "main",
            { class: "main main-blank" },
            noticeLine(),
            h("div", { class: "blank-title" }, "arcterm is not reachable."),
            h(
                "div",
                { class: "blank-text" },
                "Remote mode is off, or the PC is asleep or offline. If you turned it off from here, that is expected. Turn it on at the desk with ",
                h("span", { class: "mono" }, "wsh remote on"),
                "."
            )
        ),
    ];
}

// answering

function foldFor(question) {
    const previews = (question.options ?? []).filter((o) => o.preview);
    if (!previews.length) {
        return null;
    }
    const summary =
        previews.length === 1
            ? `What the agent attached · preview of ${splitRecommended(previews[0].label).label}`
            : `What the agent attached · ${previews.length} previews`;
    return h(
        "details",
        { class: "fold" },
        h("summary", null, summary),
        h(
            "div",
            { class: "fold-body" },
            previews.map((o) =>
                h(
                    "div",
                    null,
                    h("div", { class: "fold-label" }, splitRecommended(o.label).label),
                    h("pre", { class: "fold-text" }, o.preview)
                )
            )
        )
    );
}

function questionHead(question) {
    return [
        question.header ? h("span", { class: "qheader" }, question.header) : null,
        h("h1", null, question.question ?? ""),
    ];
}

// An option as a button: its number, its label (with the recommended mark) and its description. The answer page
// draws one per option to pick from, a list row one to answer with; props adds what each needs.
function optionButton(opt, oi, props) {
    const { label, recommended } = splitRecommended(opt.label);
    return h(
        "button",
        { type: "button", class: recommended ? "option rec" : "option", ...props },
        h("span", { class: "option-num" }, String(oi + 1)),
        h(
            "span",
            { class: "option-body" },
            h(
                "span",
                { class: "option-label" },
                label,
                recommended ? h("span", { class: "rec-mark" }, "recommended") : null
            ),
            opt.description ? h("span", { class: "option-desc" }, opt.description) : null
        )
    );
}

function answerView() {
    const a = state.answering;
    const q = a.q;
    const rows = [];
    const inputs = [];
    const sendError = h("div", { class: "send-error", role: "alert", hidden: true });
    const send = h(
        "button",
        { type: "button", class: "btn btn-primary", onclick: () => sendAnswer(send, sendError) },
        "Send answer"
    );

    const sync = () => {
        q.questions.forEach((_, qi) => {
            const typed = a.texts[qi].trim() !== "";
            rows[qi].forEach((row, oi) => row.setAttribute("aria-checked", String(!typed && a.picks[qi].includes(oi))));
            inputs[qi].classList.toggle("typed", typed);
        });
        send.disabled = a.sending || buildAnswers(q.questions, a.picks, a.texts, q.prose) === null;
    };

    const pick = (qi, oi, multi) => {
        const picked = a.picks[qi];
        if (multi) {
            a.picks[qi] = picked.includes(oi) ? picked.filter((i) => i !== oi) : [...picked, oi];
        } else {
            a.picks[qi] = [oi];
        }
        // a pick replaces a typed answer, as on the cockpit's answer bar
        a.texts[qi] = "";
        inputs[qi].value = "";
        sync();
    };

    const blocks = q.questions.map((question, qi) => {
        const multi = !!question.multiselect;
        rows[qi] = (question.options ?? []).map((opt, oi) =>
            optionButton(opt, oi, {
                role: multi ? "checkbox" : "radio",
                "aria-checked": "false",
                onclick: () => pick(qi, oi, multi),
            })
        );
        const inputId = `own-${qi}`;
        inputs[qi] = h("input", {
            id: inputId,
            type: "text",
            placeholder: "Type a line for the agent",
            autocomplete: "off",
            oninput: (e) => {
                a.texts[qi] = e.target.value;
                sync();
            },
        });
        return h(
            "div",
            { class: "qblock" },
            questionHead(question),
            foldFor(question),
            rows[qi].length
                ? h(
                      "div",
                      {
                          class: "options",
                          role: multi ? "group" : "radiogroup",
                          "aria-label": question.header || "Options",
                      },
                      rows[qi]
                  )
                : null,
            h("div", { class: "own" }, h("label", { for: inputId }, "Or your own answer"), inputs[qi])
        );
    });
    sync();
    return [
        backHeader(),
        h("main", { class: "main main-answer" }, metaRow(q), blocks, sendError),
        h("footer", { class: "foot" }, send),
    ];
}

async function sendAnswer(button, errorLine) {
    const a = state.answering;
    const q = a.q;
    const answers = buildAnswers(q.questions, a.picks, a.texts, q.prose);
    if (!answers) {
        return;
    }
    a.sending = true;
    button.disabled = true;
    button.textContent = "Sending…";
    errorLine.hidden = true;
    let res = null;
    try {
        res = await post("/api/answer", { oref: q.oref, askid: q.askid, answers });
    } catch {
        // reported below as not reachable
    }
    if (res?.ok) {
        state.answering = null;
        state.sent = { q, text: answerText(q.questions, answers) };
        render();
        refresh();
        return;
    }
    if (res?.status === 409) {
        state.answering = null;
        state.notice = GONE_NOTICE;
        render();
        refresh();
        return;
    }
    errorLine.textContent = answerFailNotice(res ? res.status : null);
    errorLine.hidden = false;
    a.sending = false;
    button.disabled = false;
    button.textContent = "Send answer";
}

function sentView() {
    const { q, text } = state.sent;
    return [
        backHeader(),
        h(
            "main",
            { class: "main main-answer" },
            metaRow(q),
            q.questions.map((question) => h("div", { class: "qblock" }, questionHead(question))),
            h(
                "div",
                { class: "sent", "aria-live": "polite" },
                h("div", { class: "sent-title" }, icon(ICON_CHECK, 16, 2.2), "Answered"),
                h("div", { class: "sent-text" }, `Sent to ${q.source}: `, h("strong", null, text)),
                h("button", { type: "button", class: "link", onclick: backToList }, "Back to what is waiting")
            )
        ),
    ];
}

// the New agent sheet

function newAgentButton() {
    return h(
        "button",
        { type: "button", class: "btn btn-new", "data-new-agent": true, onclick: openSheet },
        icon(ICON_PLUS, 16, 1.8),
        "New agent"
    );
}

const pickedProject = (sheet) => sheet.projects.find((p) => p.path === sheet.path) ?? null;
// a model the owner tapped, else the project's saved route, else "" (claude's own default: no --model)
const pickedModel = (sheet) => sheet.modelPick ?? modelFor(pickedProject(sheet), sheet.models);
const prefersReducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

// Redraws one region of the sheet and puts the focus back on the same control, found by its data-key. A radio the
// owner just pressed lives in a region that is rebuilt, and the filter and goal boxes are never rebuilt at all.
function keepFocus(container, redraw) {
    const key = container.contains(document.activeElement) ? document.activeElement.dataset?.key : null;
    redraw();
    if (key) {
        container.querySelector(`[data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
    }
}

// Opens the sheet over the list: a sibling of #app, so the list stays behind it. Its fields live in `sheet`, and each
// region redraws on its own, so typing in the filter or goal box is never interrupted by a pick or a load.
function openSheet() {
    if (state.sheet) {
        return;
    }
    // a sheet still sliding away from the last close goes at once
    state.closingSheet?.();
    const sheet = {
        kind: "loading", // what the Project section shows: loading | ready | empty | failed
        projects: [],
        models: [],
        quota: "",
        query: "",
        expanded: false, // "Show N more" pressed
        path: "",
        goal: "",
        modelPick: null,
        failure: null, // { lead, text }: the alert above the button
        notice: "", // why an agent that exists was not taken
        openTab: "", // set once an agent exists but was not taken: Start agent becomes Open this agent
        taking: false, // Open this agent is waiting on its take
        regions: {},
    };
    const r = sheet.regions;
    r.filter = h("input", {
        id: "new-filter",
        type: "search",
        class: "sheet-input",
        placeholder: "Filter projects",
        autocomplete: "off",
        autocapitalize: "off",
        spellcheck: "false",
        hidden: true,
        "data-new-filter": true,
        oninput: (e) => filterChanged(sheet, e.target.value),
    });
    r.list = h("div", { class: "pick-list" });
    r.goal = h("textarea", {
        id: "new-goal",
        class: "sheet-input",
        rows: "4",
        placeholder: "What should the agent do?",
        "data-new-goal": true,
        oninput: (e) => goalChanged(sheet, e.target.value),
    });
    r.goalHint = h(
        "div",
        { class: "sheet-hint sheet-hint-error", hidden: true, "data-new-goal-hint": true },
        GOAL_TOO_LONG
    );
    r.models = h("section", {
        class: "sheet-sec",
        "aria-label": "Model",
        hidden: true,
        "data-new-model-section": true,
    });
    r.quota = h("div", { class: "notice sheet-note", role: "note", hidden: true, "data-new-quota": true });
    r.foot = h("div", { class: "sheet-foot" });
    r.startBtn = h(
        "button",
        { type: "button", class: "btn btn-primary", "data-new-start": true, onclick: () => startAgent(sheet) },
        "Start agent"
    );
    r.openBtn = h(
        "button",
        { type: "button", class: "btn btn-primary", "data-new-open": true, onclick: () => openCreated(sheet) },
        "Open this agent"
    );
    r.dialog = h(
        "div",
        {
            class: "sheet",
            role: "dialog",
            "aria-modal": "true",
            "aria-label": "New agent",
            tabindex: "-1",
            "data-new-sheet": true,
        },
        h(
            "div",
            { class: "sheet-head" },
            h("h1", null, "New agent"),
            h(
                "button",
                {
                    type: "button",
                    class: "icon-btn sheet-close",
                    "aria-label": "Close",
                    "data-new-close": true,
                    onclick: () => closeSheet(sheet),
                },
                icon(ICON_CLOSE, 16, 1.8)
            )
        ),
        h(
            "div",
            { class: "sheet-body" },
            h(
                "section",
                { class: "sheet-sec", "aria-label": "Project" },
                h("label", { class: "sheet-label", for: "new-filter" }, "Project"),
                r.filter,
                r.list
            ),
            h(
                "section",
                { class: "sheet-sec", "aria-label": "Goal" },
                h("label", { class: "sheet-label", for: "new-goal" }, "Goal"),
                r.goal,
                r.goalHint
            ),
            r.models,
            r.quota
        ),
        r.foot
    );
    r.root = h(
        "div",
        { class: "sheet-root" },
        h("div", { class: "scrim", "data-new-scrim": true, onclick: () => closeSheet(sheet) }),
        r.dialog
    );
    offerCreated(sheet);
    sheet.onKey = (e) => {
        if (e.key === "Escape") {
            closeSheet(sheet);
        }
    };
    document.addEventListener("keydown", sheet.onKey);
    state.sheet = sheet;
    app.inert = true;
    loadProjects(sheet);
    document.body.append(r.root);
    // read the layout so the closed position is committed, then the class below slides the sheet in
    r.root.getBoundingClientRect();
    r.root.classList.add("open");
    r.dialog.focus({ preventScroll: true });
}

// A sheet opened while an agent an earlier sheet started is still untaken comes back to that agent: its project and
// goal, the note on why it was not opened, and Open this agent in place of Start agent.
function offerCreated(sheet) {
    const c = state.created;
    if (!c) {
        return;
    }
    sheet.openTab = c.tab;
    sheet.notice = c.notice;
    sheet.path = c.path;
    sheet.goal = c.goal;
    sheet.regions.goal.value = c.goal;
}

// Slides the sheet away and removes its nodes when the slide ends (at once under reduced motion). Closing while it
// is still sliding in reverses from where it is. `redraw: false` is for a close that goes straight to a chat.
function closeSheet(sheet, { redraw = true } = {}) {
    if (state.sheet !== sheet) {
        return;
    }
    const { root, dialog } = sheet.regions;
    state.sheet = null;
    app.inert = false;
    document.removeEventListener("keydown", sheet.onKey);
    const remove = () => {
        root.remove();
        if (state.closingSheet === remove) {
            state.closingSheet = null;
        }
    };
    state.closingSheet = remove;
    root.classList.remove("open");
    if (prefersReducedMotion()) {
        remove();
    } else {
        dialog.addEventListener("transitionend", (e) => {
            if (e.target === dialog && e.propertyName === "transform") {
                remove();
            }
        });
        setTimeout(remove, SHEET_REMOVE_BACKSTOP_MS);
    }
    if (redraw) {
        render();
        refresh();
        app.querySelector("[data-new-agent]")?.focus({ preventScroll: true });
    }
}

function drawSheet(sheet) {
    drawProjects(sheet);
    drawModels(sheet);
    drawQuota(sheet);
    drawGoalHint(sheet);
    drawFoot(sheet);
}

async function loadProjects(sheet) {
    sheet.kind = "loading";
    drawSheet(sheet);
    let status = null;
    let body = null;
    try {
        const res = await fetch("/api/projects", { cache: "no-store", redirect: "manual" });
        status = res.status;
        body = res.ok ? await res.json() : null;
    } catch {
        // no answer, or an answer that is not JSON: projectsState reads either as failed
    }
    if (state.sheet !== sheet) {
        return;
    }
    const next = projectsState(status, body);
    sheet.kind = next.kind;
    Object.assign(sheet, next.options);
    sheet.path = keepPick(filterProjects(sheet.projects, sheet.query), sheet.path);
    drawSheet(sheet);
}

function filterChanged(sheet, query) {
    sheet.query = query;
    const matches = filterProjects(sheet.projects, query);
    // a pick the filter hides moves to the newest project that still shows; with none showing, nothing is picked
    sheet.path = matches.length ? keepPick(matches, sheet.path) : "";
    drawProjects(sheet);
    drawModels(sheet);
    drawFoot(sheet);
}

function goalChanged(sheet, goal) {
    sheet.goal = goal;
    drawGoalHint(sheet);
    syncStart(sheet);
}

function pickProject(sheet, path) {
    sheet.path = path;
    drawProjects(sheet);
    drawModels(sheet);
    drawFoot(sheet);
}

function projectRow(sheet, p) {
    const picked = p.path === sheet.path;
    return h(
        "button",
        {
            type: "button",
            class: picked ? "pick-row on" : "pick-row",
            role: "radio",
            "aria-checked": String(picked),
            "data-new-project": p.name,
            "data-key": p.path,
            onclick: () => pickProject(sheet, p.path),
        },
        picked ? icon(ICON_PICKED, 14, 2) : null,
        h("span", { class: "pick-name" }, p.name),
        h("span", { class: "pick-age" }, projectAge(p.lastactive, Date.now()))
    );
}

// what the Project section holds below the filter box
function projectsBody(sheet) {
    const text = (kind, line) => h("div", { class: "sheet-text", "data-new-state": kind }, line);
    if (sheet.kind === "loading") {
        return [h("div", { class: "sheet-text", role: "status", "data-new-state": "loading" }, "Loading projects…")];
    }
    if (sheet.kind === "failed") {
        return [
            text("failed", PROJECTS_UNREACHABLE),
            h(
                "button",
                {
                    type: "button",
                    class: "link sheet-retry",
                    "data-new-retry": true,
                    onclick: () => loadProjects(sheet),
                },
                "Try again"
            ),
        ];
    }
    if (sheet.kind === "empty") {
        return [text("empty", PROJECTS_NONE)];
    }
    const matches = filterProjects(sheet.projects, sheet.query);
    if (!matches.length) {
        return [text("nomatch", `No project matches “${sheet.query.trim()}”.`)];
    }
    const { rows, more } = visibleProjects(matches, sheet.path, sheet.expanded);
    return [
        h(
            "div",
            { class: "pick-rows", role: "radiogroup", "aria-label": "Project" },
            rows.map((p) => projectRow(sheet, p))
        ),
        more
            ? h(
                  "button",
                  {
                      type: "button",
                      class: "pick-more",
                      "data-new-more": true,
                      onclick: () => {
                          sheet.expanded = true;
                          drawProjects(sheet);
                      },
                  },
                  `Show ${more} more`
              )
            : null,
    ];
}

function drawProjects(sheet) {
    sheet.regions.filter.hidden = sheet.kind !== "ready";
    keepFocus(sheet.regions.list, () => sheet.regions.list.replaceChildren(...projectsBody(sheet).filter(Boolean)));
}

function drawModels(sheet) {
    const section = sheet.regions.models;
    section.hidden = sheet.kind !== "ready" || sheet.models.length === 0;
    if (section.hidden) {
        section.replaceChildren();
        return;
    }
    const picked = pickedModel(sheet);
    const caption = modelCaption(pickedProject(sheet), sheet.models) || (picked ? "" : NO_MODEL_NOTE);
    keepFocus(section, () =>
        section.replaceChildren(
            h("span", { class: "sheet-label", id: "new-model-label" }, "Model"),
            h(
                "div",
                { class: "model-grid", role: "radiogroup", "aria-labelledby": "new-model-label" },
                sheet.models.map((m) =>
                    h(
                        "button",
                        {
                            type: "button",
                            class: m.id === picked ? "model-btn on" : "model-btn",
                            role: "radio",
                            "aria-checked": String(m.id === picked),
                            "data-new-model": m.id,
                            "data-key": m.id,
                            onclick: () => {
                                sheet.modelPick = m.id;
                                drawModels(sheet);
                            },
                        },
                        m.label
                    )
                )
            ),
            caption ? h("span", { class: "sheet-hint", "data-new-caption": true }, caption) : null
        )
    );
}

// the 5-hour window line: informative, it never stops the start
function drawQuota(sheet) {
    const slot = sheet.regions.quota;
    const show = sheet.kind === "ready" && sheet.quota !== "";
    slot.hidden = !show;
    slot.replaceChildren(...(show ? [icon(ICON_INFO, 14, 1.8), h("span", null, sheet.quota)] : []));
}

function drawGoalHint(sheet) {
    sheet.regions.goalHint.hidden = !goalTooLong(sheet.goal);
}

// Start agent follows the fields and the in-flight start without being rebuilt (typing calls this on every key)
function syncStart(sheet) {
    const { startBtn } = sheet.regions;
    startBtn.disabled = !canStart({ ...sheet, starting: state.starting });
    startBtn.textContent = state.starting ? "Starting…" : "Start agent";
}

// the foot: the failure or the not-taken note, then Start agent, or Open this agent once one exists
function drawFoot(sheet) {
    const { foot, startBtn, openBtn } = sheet.regions;
    syncStart(sheet);
    openBtn.disabled = sheet.taking;
    openBtn.textContent = sheet.taking ? "Opening…" : "Open this agent";
    const failure = sheet.failure
        ? h(
              "div",
              { class: "sheet-alert", role: "alert", "data-new-failure": true },
              sheet.failure.lead ? [h("strong", null, sheet.failure.lead), " "] : null,
              sheet.failure.text
          )
        : null;
    const note =
        sheet.openTab && sheet.notice
            ? h("div", { class: "notice sheet-note", role: "status", "data-new-open-note": true }, sheet.notice)
            : null;
    foot.replaceChildren(...[failure, note, sheet.openTab ? openBtn : startBtn].filter(Boolean));
}

// Start agent: one POST that waits for the new agent to be taken. On taken the sheet closes into the agent's
// chat; if the agent exists but was not taken, Open this agent takes it and never creates a second one; on a
// failure the sheet stays, the goal kept, and Start agent can be pressed again.
async function startAgent(sheet) {
    if (!canStart({ ...sheet, starting: state.starting })) {
        return;
    }
    state.starting = true;
    sheet.failure = null;
    drawFoot(sheet);
    let status = null;
    let body = null;
    try {
        const res = await post("/api/agents/new", {
            path: sheet.path,
            goal: sheet.goal.trim(),
            model: pickedModel(sheet),
        });
        status = res.status;
        body = await res.json().catch(() => null);
    } catch {
        // no answer: startOutcome words it as not reachable
    }
    state.starting = false;
    const out = startOutcome(status, body);
    if (out.kind === "open") {
        state.created = { tab: out.tab, notice: out.message, path: sheet.path, goal: sheet.goal, listed: false };
    }
    if (state.sheet !== sheet) {
        // closed while it waited: a sheet opened since can start again (or, when the agent exists but was not
        // taken, offers it), and a failure the owner never saw goes on the list; a started agent shows there on
        // its own
        if (state.sheet) {
            if (out.kind === "open") {
                offerCreated(state.sheet);
                drawSheet(state.sheet);
            } else {
                drawFoot(state.sheet);
            }
        }
        if (out.kind === "failed") {
            state.notice = `${START_FAILED} ${out.message}`;
        }
        render();
        refresh();
        return;
    }
    if (out.kind === "taken") {
        closeSheet(sheet, { redraw: false });
        location.hash = `#agent/${encodeURIComponent(out.tab)}`;
        return;
    }
    if (out.kind === "open") {
        sheet.openTab = out.tab;
        sheet.notice = out.message;
    } else {
        sheet.failure = { lead: START_FAILED, text: out.message };
    }
    drawFoot(sheet);
}

// Open this agent: the take a project list row's tap does, for the agent the sheet created
async function openCreated(sheet) {
    if (sheet.taking) {
        return;
    }
    sheet.taking = true;
    sheet.failure = null;
    drawFoot(sheet);
    const tab = sheet.openTab;
    const ok = await takeAgent(tab);
    sheet.taking = false;
    if (state.sheet !== sheet) {
        return;
    }
    if (ok) {
        closeSheet(sheet, { redraw: false });
        return;
    }
    sheet.failure = { lead: "", text: state.takeErrors.get(tab) ?? "Not taken." };
    drawFoot(sheet);
}

function render() {
    // while a chat is open it draws itself, while one is being left its release is still in flight, and the New
    // agent sheet keeps the list behind it as it is (closing the sheet draws it)
    if (!state.loaded || state.chat || state.leaving > 0 || state.sheet) {
        return;
    }
    let kind;
    let view;
    if (state.sent) {
        kind = "sent";
        view = sentView();
    } else if (state.answering) {
        kind = "answer";
        view = answerView();
    } else {
        kind = viewState(state.list, state.error);
        view = kind === "main" ? mainView() : kind === "empty" ? emptyView() : unreachableView();
    }
    // a redraw of the same view (the 10s refresh, a press in a row) keeps the scroll position, and the list drawn
    // after an answer page returns to where it was left (keptScroll)
    const current = app.querySelector(".main")?.scrollTop ?? 0;
    if (state.drawn === "main") {
        state.listScroll = current;
    }
    const scroll = keptScroll(state.drawn, kind, current, state.listScroll);
    app.replaceChildren(...view);
    const main = app.querySelector(".main");
    if (main && scroll) {
        main.scrollTop = scroll;
    }
    state.drawn = kind;
    hideNeedlessToggles();
}

// the chat lives in the hash, so a reload or a push tap keeps it
async function route() {
    const tab = chatTab(location.hash);
    if ((state.chat?.tab ?? null) === tab) {
        return;
    }
    const left = state.chat;
    state.chat = null;
    state.drawn = null;
    // a push tap into a chat while the sheet is open: the chat draws into the page behind the sheet, so it goes
    if (tab && state.sheet) {
        closeSheet(state.sheet, { redraw: false });
    }
    // close() stops the stream at once and returns a Promise that settles when the release post is done
    const released = left ? closeChat(left) : null;
    if (tab) {
        const handed = state.list?.handed ?? [];
        const initial =
            handed.find((a) => a.tab === tab) ?? (state.list?.agents ?? []).find((a) => a.tab === tab) ?? null;
        state.chat = { tab, close: openChat(app, tab, { h, icon, post, initial, onBack: leaveChat }) };
        return;
    }
    if (released) {
        // the list must not read the agent as still handed, so it draws after the release, but never after
        // the backstop
        state.leaving += 1;
        await Promise.race([released, new Promise((resolve) => setTimeout(resolve, LEAVE_WAIT_MS))]);
        state.leaving -= 1;
    }
    // another route took the page while the release was going
    if (state.chat) {
        return;
    }
    render();
    refresh();
}

// close() settles whether or not the release worked: a failure is the chat's to log, not the list's to wait on
async function closeChat(chat) {
    try {
        await chat.close();
    } catch (e) {
        console.warn("arc remote: leaving the chat", e);
    }
}

function leaveChat() {
    history.replaceState(null, "", location.pathname + location.search);
    return route();
}

if ("serviceWorker" in navigator) {
    navigator.serviceWorker
        .register("sw.js")
        .catch((e) => console.warn("arc remote: service worker not registered", e));
}
document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
        state.turnedOff = false;
        refresh();
    }
});
window.addEventListener("hashchange", route);
setInterval(refresh, REFRESH_MS);
route();
refresh();
