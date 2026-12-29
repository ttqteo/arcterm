// The phone page's chat with one agent: streams its transcript over /api/agents/<tab>/stream, pages older lines in from
// /api/agents/<tab>/transcript, draws them with the cockpit's projectors, and sends, stops, approves and denies
// through the action routes. A past conversation (ui.session) is drawn the same way with no stream: its lines come from
// /api/sessions/<id>/transcript, and a message opens it as an agent. Every string from the server or the agent goes in
// as text, never as markup.
//
// The items are the desk's own (projectors.js chatItemsFor), built when the lines change; chatsteps.js draws them
// (replies, folded stretches of tools, commands, dividers) from what chatstepsmodel.js says each holds.
//
// The body draws only what changed: every chat item has a key (its stable key and a signature of what it draws), a
// new line keeps the nodes of the items it leaves alone, and a reader's finger on the screen is never moved from
// under it.
//
// An agent's chat has two more tabs beside it, Changes and Files (agentfiles.js): the composer is the chat's alone.

import { openAgentFiles } from "./agentfiles.js";
import { openAgentMenu } from "./agentmenu.js";
import {
    ASK_GONE_NOTICE,
    cachedTree,
    chatAskCard,
    composerFor,
    drawPlan,
    endedText,
    headerStateLabel,
    liveElapsed,
    messageArrived,
    permissionCard,
} from "./chatmodel.js";
import { stepsView } from "./chatsteps.js";
import { isBlank, isOpen, itemSignature, itemView, liveAction, stableKeys, tailMode } from "./chatstepsmodel.js";
import { CHAT_TABS } from "./filesmodel.js";
import { manageNotice } from "./managemodel.js";
import { answerFailNotice, buildAnswers, failReason, permissionNotice, splitRecommended } from "./model.js";
import { chatItemsFor } from "./projectors.js";
import { allLines, canLoadOlder, createPages, merge, needMore, prependPage } from "./transcriptpages.js";

const HEADER_TICK_MS = 30 * 1000;
const ELAPSED_TICK_MS = 1000;
// a little slack so a list a pixel short of the end still follows new lines
const STICK_PX = 48;
const MOVED_ON = "The agent moved on; showing it as it is now.";
const EARLIER_LOADING = "Loading earlier messages";
const EARLIER_FAILED = "Could not load earlier messages. Scroll up to try again.";
const PAST_FAILED = "Could not load this conversation.";
const ICON_MORE = '<path stroke-linecap="round" stroke-width="3" d="M12 5.5h.01M12 12h.01M12 18.5h.01"></path>';
const ICON_CHEVRON_LEFT = '<path d="M15 6l-6 6 6 6"></path>';

/**
 * Draws the chat for tab into root until the returned close() is called. ui carries the page's own helpers: h, icon,
 * post, api (where the agent's machine is asked), where (that machine's name, "" for the page's own), onBack (leave the
 * chat for the list), initial (the list's row for the tab, or null), so the header shows before
 * the stream's first agent event, and draft ({text, error}, or null), a message that did not go with the conversation it
 * was to continue. For a past conversation tab is null and ui carries session ({id, title, project, lastactive,
 * resumable}) and onResumed(tab, draft), called once a message opened it as an agent.
 */
export function openChat(root, tab, ui) {
    const { h, icon, post } = ui;
    const st = {
        agent: ui.session
            ? {
                  tab: "",
                  name: ui.session.title || "Past conversation",
                  project: ui.session.project,
                  runtime: "claude",
                  state: "past",
                  since: ui.session.lastactive ?? 0,
                  resumable: ui.session.resumable,
              }
            : (ui.initial ?? null),
        // the history paged in above the first backlog, and the live tail below it
        pages: createPages(),
        // chat items in the last body drawn: what a page of older lines is measured against
        items: 0,
        // the desk's chat items of the lines held ({ entries, items, stable }), built when the lines change (chatNow):
        // a draw that only toggles a fold reads them back. chatPages and chatRuntime are what they were built from
        chat: null,
        chatPages: null,
        chatRuntime: "",
        // the item nodes in the body, in order, with the key each was drawn for (chatmodel.js drawPlan)
        nodes: [],
        keys: [],
        // reply text -> its parsed tree (chatmodel.js cachedTree): a reply whose text did not change is not parsed again
        trees: new Map(),
        // what the reader opened, key -> true or false (chatstepsmodel.js foldKey, stepKey, cardKey): the key names the
        // item by its stable key, so it holds as lines arrive and pages are prepended, and is gone with the chat
        open: new Map(),
        // the rows around the items, each { node, sig } or null: "earlier" above the first item, "pending"
        // (the message on its way), "card" (the permission or ask card) and "notice" below the last; a row whose sig did not change keeps its node
        rows: { earlier: null, pending: null, card: null, notice: null },
        // "", "loading" or "failed": the line above the first message
        earlier: "",
        // a finger is on the body; owed is how far the end moved away under it while it was there
        touching: false,
        owed: 0,
        // resolvers of the loads waiting for the finger to lift
        liftWaiters: [],
        // the asking agent's question from /api/waiting (chatmodel.js chatAskCard), and where its answer is:
        // "" (not answered), "sending" or "sent" (until the next agent event)
        ask: null,
        askRead: 0,
        answer: "",
        paging: false,
        // a failed load waits for the reader to scroll off the top and back before it tries again
        stalled: false,
        notice: "",
        error: ui.draft?.error ?? "",
        sending: false,
        closed: false,
        // the message on its way: { text, before (the stable keys held when it was sent), sent }, drawn under the chat
        // until the transcript holds it
        pending: null,
        // closes the agent's menu while it is open
        menu: null,
        // the tab on screen (filesmodel.js CHAT_TABS), and where the chat was left: { top, end } while another tab is
        tab: "chat",
        left: null,
        // the call still running at the end of the chat while the agent works (its action), which the elapsed ticks on
        live: null,
    };
    const past = ui.session ?? null;
    const base = past
        ? `${ui.api}/sessions/${encodeURIComponent(past.id)}`
        : `${ui.api}/agents/${encodeURIComponent(tab)}`;
    const steps = stepsView({
        h,
        icon,
        open: st.open,
        toggle: toggleOpen,
        tree: (text) => cachedTree(st.trees, text),
    });

    const header = h("header", { class: "back-head chat-head" });
    const body = h("main", { class: "main chat-body", "aria-live": "polite", "data-chat-body": true });
    // the nodes stay put, so the browser's own scroll anchoring would move the page a second time on top of the
    // anchor drawBody keeps by hand
    body.style.overflowAnchor = "none";
    const box = h("textarea", {
        id: "chat-msg",
        rows: "1",
        autocomplete: "off",
        oninput: () => {
            sizeBox();
            syncSend();
        },
    });
    const boxLabel = h("label", { for: "chat-msg", class: "sr-only" });
    const send = h("button", { type: "button", class: "chat-send", "data-chat-send": true, onclick: onSend }, "Send");
    const stop = h(
        "button",
        { type: "button", class: "btn btn-danger stop", "data-chat-stop": true, onclick: () => act("stop", {}) },
        h("span", { class: "stop-mark", "aria-hidden": "true" }),
        "Stop"
    );
    const note = h("div", { class: "chat-note", "data-chat-note": true });
    const errorLine = h("div", { class: "send-error", role: "alert" });
    const footer = h(
        "footer",
        { class: "foot chat-foot" },
        note,
        h("div", { class: "composer" }, boxLabel, box, send),
        errorLine
    );

    const files = past ? null : openAgentFiles(base, { h, icon });
    const panes = { chat: body, changes: files?.changes, files: files?.files };
    const tabs = past
        ? null
        : h(
              "div",
              { class: "chat-tabs", role: "tablist", "aria-label": "Agent" },
              CHAT_TABS.map(({ key, label }) =>
                  h(
                      "button",
                      {
                          type: "button",
                          class: "chat-tab",
                          role: "tab",
                          "data-chat-tab": key,
                          onclick: () => showTab(key),
                      },
                      label
                  )
              )
          );

    // a reconnect keeps every line: the browser sends the last event's id as Last-Event-ID, and the server
    // resumes the stream at that byte, so what arrives continues the tail with no gap and no repeat
    const es = past ? null : new EventSource(`${base}/stream`);
    es?.addEventListener("agent", (e) => {
        const was = st.agent?.state;
        st.agent = JSON.parse(e.data);
        // a turn that ended without the message showing took it some other way (a command prints no prompt)
        if (st.pending?.sent && was !== st.agent.state && st.agent.state === "idle") {
            st.pending = null;
        }
        if (was !== st.agent.state) {
            st.notice = "";
        }
        // a sent answer reads Sent until the agent says something
        st.answer = "";
        readAsk();
        draw();
    });
    es?.addEventListener("lines", (e) => {
        const firstBacklog = st.pages.oldest === null;
        st.pages = merge(st.pages, JSON.parse(e.data));
        drawBody();
        // the backlog's last lines can project to few messages (a tool-heavy turn), too few to overflow the
        // screen and so to scroll; page back for the screenful the reader would otherwise have to ask for
        if (firstBacklog) {
            fillScreen(st.items);
        }
    });
    es?.addEventListener("ended", () => end());
    es?.addEventListener("error", () => {
        // closed for good (a refused or redirected answer); the list says whether Arc is reachable
        if (es.readyState === EventSource.CLOSED && !st.closed) {
            ui.onBack();
        }
    });
    body.addEventListener("scroll", onScroll);
    // passive: they only note where a finger is, so they never hold the scroll up
    body.addEventListener("touchstart", onTouchStart, { passive: true });
    body.addEventListener("touchend", onTouchEnd, { passive: true });
    body.addEventListener("touchcancel", onTouchEnd, { passive: true });
    const tick = setInterval(drawHeader, HEADER_TICK_MS);
    const elapsedTick = setInterval(drawElapsed, ELAPSED_TICK_MS);

    // A pane off screen has no scroll of its own, so the chat's place is kept here: its end when it was at the end.
    function showTab(key) {
        if (st.tab === "chat" && key !== "chat") {
            const end = body.scrollHeight - body.scrollTop - body.clientHeight < STICK_PX;
            st.left = { top: body.scrollTop, end };
        }
        st.tab = key;
        drawTabs();
        if (key === "chat" && st.left) {
            body.scrollTop = st.left.end ? body.scrollHeight : st.left.top;
            st.left = null;
        }
        files.show(key);
    }

    function drawTabs() {
        if (past) {
            return;
        }
        for (const node of tabs.children) {
            node.setAttribute("aria-selected", String(node.dataset.chatTab === st.tab));
        }
        for (const [key, pane] of Object.entries(panes)) {
            pane.hidden = key !== st.tab;
        }
        footer.hidden = st.tab !== "chat";
    }

    function sizeBox() {
        box.style.height = "auto";
        box.style.height = `${box.scrollHeight}px`;
    }

    function close() {
        if (st.closed) {
            return;
        }
        st.closed = true;
        es?.close();
        clearInterval(tick);
        clearInterval(elapsedTick);
        st.menu?.();
        files?.close();
        // a load waiting for a finger to lift has nothing left to draw into
        st.liftWaiters.splice(0).forEach((resolve) => resolve());
    }

    // a past conversation's last page, then the screenful above it
    async function loadPast() {
        const page = await fetchPage("");
        if (st.closed) {
            return;
        }
        if (!page) {
            st.notice = PAST_FAILED;
            draw();
            return;
        }
        st.pages = merge(st.pages, { ...page, backlog: true });
        drawBody();
        fillScreen(st.items);
    }

    function name() {
        return st.agent?.name || "The agent";
    }

    function titleBlock() {
        return h("div", { class: "chat-title" }, h("span", { class: "chat-name" }, st.agent?.name ?? ""));
    }

    function backButton() {
        return h(
            "button",
            { type: "button", class: "icon-btn", "aria-label": "Back to the list", onclick: ui.onBack },
            icon(ICON_CHEVRON_LEFT, 18)
        );
    }

    function drawHeader() {
        const a = st.agent;
        const parts = [
            backButton(),
            h(
                "div",
                { class: "chat-who" },
                titleBlock(),
                a
                    ? h(
                          "div",
                          { class: "state-line", "data-state": a.state, "data-chat-state": true },
                          h("span", { class: "state-dot", "aria-hidden": "true" }),
                          h(
                              "span",
                              { class: "state-text" },
                              [ui.where, a.project, headerStateLabel(a, Date.now())].filter(Boolean).join(" · ")
                          )
                      )
                    : null
            ),
            // in the header, away from the composer, so a thumb aiming for Send never stops the turn
            stop,
            past || !a
                ? null
                : h(
                      "button",
                      {
                          type: "button",
                          class: "icon-btn more",
                          "aria-label": `Actions for ${name()}`,
                          "data-chat-menu": true,
                          onclick: openMenu,
                      },
                      icon(ICON_MORE, 18)
                  ),
        ];
        header.replaceChildren(...parts.filter(Boolean));
    }

    // the acts of the agent's row in the list; its name and state come back with the stream
    function openMenu() {
        st.menu = openAgentMenu(st.agent, {
            h,
            icon,
            post,
            api: ui.api,
            onClosed: () => {
                st.menu = null;
            },
            onDone: (act) => {
                if (act === "close") {
                    ui.onBack();
                }
            },
        });
    }

    // the running call's elapsed ticks on its own, without redrawing the body
    function drawElapsed() {
        const el = body.querySelector("[data-chat-elapsed]");
        if (el && st.live) {
            el.textContent = liveElapsed(st.live, Date.now());
        }
    }

    function permissionBlock(entries) {
        const card = permissionCard(entries, st.agent);
        return h(
            "div",
            { class: "perm", "data-chat-permission": true },
            h(
                "div",
                { class: "perm-head" },
                card.tool ? h("span", { class: "qheader perm-tool" }, card.tool) : null,
                h("span", { class: "perm-ask" }, card.ask)
            ),
            card.target ? h("div", { class: "perm-target" }, card.target) : null,
            h("div", { class: "perm-note" }, "The agent is paused until you choose."),
            h(
                "div",
                { class: "btn-row" },
                h(
                    "button",
                    {
                        type: "button",
                        class: "btn btn-primary",
                        disabled: st.sending,
                        "data-chat-approve": true,
                        onclick: () => act("approve", { permid: st.agent?.permid }),
                    },
                    "Approve"
                ),
                h(
                    "button",
                    {
                        type: "button",
                        class: "btn",
                        disabled: st.sending,
                        "data-chat-deny": true,
                        onclick: () => act("deny", denyBody(), true),
                    },
                    "Deny"
                )
            )
        );
    }

    // The ask card: the asking agent's one question, answered with a tap on an option (chatmodel.js chatAskCard
    // says which asks come here). It borrows the permission card's look and the answer page's option buttons.
    function askBlock(card) {
        const question = card.question.questions[0];
        const sent = st.answer === "sent";
        const paragraphs = (question.question ?? "").split(/\n{2,}/).filter((p) => p.trim() !== "");
        return h(
            "div",
            { class: "perm", "data-chat-ask": true },
            question.header
                ? h("div", { class: "perm-head" }, h("span", { class: "qheader perm-tool" }, question.header))
                : null,
            // a paragraph's own line breaks stay (the calls a Token burn card lists, one to a line)
            paragraphs.map((p, i) =>
                h(
                    "p",
                    { class: i ? "perm-note" : "perm-ask" },
                    p.split("\n").flatMap((line, li) => (li ? [h("br"), line] : [line]))
                )
            ),
            card.inline ? null : h("div", { class: "perm-note" }, "Answer below, or from its row in the list."),
            sent
                ? h("div", { class: "perm-note", role: "status", "data-chat-ask-sent": true }, "Sent")
                : h(
                      "div",
                      {
                          class: "options",
                          role: "group",
                          "aria-label": question.header || "Options",
                          hidden: !card.inline,
                      },
                      (question.options ?? []).map((opt, oi) => {
                          const { label, recommended } = splitRecommended(opt.label);
                          return h(
                              "button",
                              {
                                  type: "button",
                                  class: recommended ? "option rec" : "option",
                                  disabled: st.answer === "sending",
                                  "data-chat-ask-option": String(oi),
                                  onclick: () => answerAsk(card, [oi], ""),
                              },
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
                      })
                  )
        );
    }

    // the asking agent's question when the chat answers it: a tap on an option, or typed words
    function askNow() {
        return st.agent?.state === "asking" && st.ask?.typed ? st.ask : null;
    }

    // The agent's question, read from /api/waiting on each agent event that is asking (not on a timer). A read
    // that fails or finds no question leaves the card out, and the note sends the reader to the list.
    async function readAsk() {
        const read = ++st.askRead;
        if (st.agent?.state !== "asking") {
            st.ask = null;
            return;
        }
        let waiting = null;
        try {
            const res = await fetch(`${ui.api}/waiting`, { cache: "no-store", redirect: "manual" });
            waiting = res.ok ? await res.json() : null;
        } catch {
            // no card: the list is where the question is answered
        }
        // a newer agent event, or a leave, took over while this read was out
        if (st.closed || read !== st.askRead) {
            return;
        }
        st.ask = waiting ? chatAskCard(waiting, st.agent) : null;
        draw();
    }

    // A tap on an option, or the words typed in the box, answer the question. The box clears only when they went.
    async function answerAsk(card, picks, text) {
        const q = card.question;
        const answers = buildAnswers(q.questions, [picks], [text], q.prose);
        if (st.answer || st.closed || !answers) {
            return;
        }
        st.answer = "sending";
        st.error = "";
        st.notice = "";
        draw();
        let res = null;
        try {
            res = await post(`${ui.api}/answer`, { oref: q.oref, askid: q.askid, answers });
        } catch {
            // reported below as not reachable
        }
        if (st.closed) {
            return;
        }
        if (res?.ok) {
            // the agent may have worked on before this answer came back: its card is gone, and Sent would hold the box
            st.answer = st.agent?.state === "asking" ? "sent" : "";
            if (text) {
                clearBox();
            }
        } else {
            st.answer = "";
            if (res?.status === 409) {
                // the question is no longer pending: nothing is left to answer
                st.ask = null;
                st.notice = ASK_GONE_NOTICE;
            } else {
                st.error = answerFailNotice(res ? res.status : null);
            }
        }
        draw();
    }

    // One of the rows around the items. A row whose sig is unchanged keeps its node (so a button under a finger
    // is not replaced by a redraw); a changed one is swapped in place; an empty sig takes the row away.
    function syncRow(name, sig, build) {
        const cur = st.rows[name];
        if ((cur?.sig ?? "") === sig) {
            return;
        }
        const node = sig ? build() : null;
        if (cur && node) {
            cur.node.replaceWith(node);
        } else if (cur) {
            cur.node.remove();
        } else if (name === "earlier") {
            body.prepend(node);
        } else {
            // below the items: the message on its way, the card, then the notice
            const after = ["pending", "card", "notice"];
            const next = after.slice(after.indexOf(name) + 1).find((n) => st.rows[n]);
            body.insertBefore(node, next ? st.rows[next].node : null);
        }
        st.rows[name] = node ? { node, sig } : null;
    }

    // The first node that stays and has not scrolled off the top, and where it is: after the draw the page is
    // moved so it is back there, which keeps the message under the reader's thumb where it was.
    function anchorNode(head, oldEnd) {
        const edge = body.getBoundingClientRect().top;
        for (let i = 0; i < st.nodes.length; i++) {
            if (i >= head && i < oldEnd) {
                continue;
            }
            const at = st.nodes[i].getBoundingClientRect();
            if (at.bottom > edge) {
                return { node: st.nodes[i], top: at.top };
            }
        }
        return null;
    }

    // The desk's chat items of the lines held: projected when the lines changed (a `lines` event, a page) or the
    // agent's runtime did, and read back by every draw after that, a fold toggle included. `stable` is each item's
    // key, which does not move when a page lands above it (chatstepsmodel.js stableKeys).
    function chatNow() {
        const runtime = st.agent?.runtime ?? "";
        if (st.chat === null || st.chatPages !== st.pages || st.chatRuntime !== runtime) {
            const { entries, items } = runtime ? chatItemsFor(runtime, allLines(st.pages)) : { entries: [], items: [] };
            st.chat = { entries, items, stable: stableKeys(items, entries) };
            st.chatPages = st.pages;
            st.chatRuntime = runtime;
        }
        return st.chat;
    }

    // the node a fold, step or card was drawn with, found by the key it toggles
    function findToggle(key) {
        return [...body.querySelectorAll("[data-toggle]")].find((n) => n.dataset.toggle === key) ?? null;
    }

    // A tap on a fold, a command step or a `!` card. The row the finger is on stays where it is: its place is taken
    // before the draw, and given back after it, so the rows that open appear under it instead of pushing it away.
    // The list does not follow the end for it. A row already scrolled off the top (a toggle that did not come from a
    // finger) has no place to keep: the draw anchors on a node below it, as an older page does.
    function toggleOpen(key, fallback, node) {
        const at = node.getBoundingClientRect();
        const pin = { key, top: at.top, visible: at.bottom > body.getBoundingClientRect().top };
        st.open.set(key, !isOpen(st.open, key, fallback));
        drawBody(false, pin);
    }

    function pendingBubble(p) {
        const words = p.sent
            ? "Sent"
            : p.wakes
              ? "Waking it, then sending…"
              : past
                ? "Opening it, then sending…"
                : "Sending…";
        return h(
            "div",
            { class: "ci ci-you", "data-chat-pending": true },
            h("div", { class: "bubble pending" }, p.text),
            h("div", { class: "pending-note", role: "status" }, words)
        );
    }

    // Draws what changed since the last draw: items whose key matches keep their nodes (chatmodel.js drawPlan),
    // so a new line adds a node, an item that grew or had a fold toggled has only its own node replaced, and an
    // older page goes in above. The rows around them are swapped in place. Never a replaceChildren of the items.
    // An item's key is its stable key and a signature of what it draws, open folds included.
    //
    // anchor: this draw changes what lies above the reader (an older page, the line above the first message),
    // so the page is moved by what the nodes above did and the message under the reader stays where it was.
    // pin: this draw is a toggle (toggleOpen). A draw for a live line adds below and leaves the position alone. The
    // list follows the end when the reader is within STICK_PX of it and no finger is down; with one down it never
    // sets scrollTop (it keeps what arrived in st.owed, and the finger lifting at the end catches up, see onTouchEnd).
    function drawBody(anchor = false, pin = null) {
        const touching = st.touching;
        const atEnd = body.scrollHeight - body.scrollTop - body.clientHeight - st.owed < STICK_PX;
        const height = body.scrollHeight;
        const { entries, items, stable } = chatNow();
        const state = st.agent?.state;
        const mode = tailMode(items, state);
        st.live = liveAction(items, mode);
        // what each item draws: the tail's mode is the last item's (a live stretch, the permission card's call left
        // out), and an item with nothing left to draw (a call the permission card holds) is out
        const shown = [];
        items.forEach((item, i) => {
            const m = i === items.length - 1 ? mode : "";
            if (!isBlank(itemView(item, m))) {
                shown.push({ item, stable: stable[i], mode: m });
            }
        });
        st.items = shown.length;
        const keys = shown.map((s) => `${s.stable}|${itemSignature(s.item, s.stable, s.mode, st.open)}`);

        const { head, tail } = drawPlan(st.keys, keys);
        const oldEnd = st.keys.length - tail;
        // where the reader is held: the tapped row (found again after the draw) while it is on screen, else a node
        // that stays
        const mark = pin?.visible
            ? { key: pin.key, top: pin.top }
            : (pin || anchor) && !touching && (pin || !atEnd)
              ? anchorNode(head, oldEnd)
              : null;
        const fresh = shown.slice(head, shown.length - tail).map((s) => steps.itemNode(s.item, s.stable, s.mode));
        const ref = st.nodes[oldEnd] ?? st.rows.pending?.node ?? st.rows.card?.node ?? st.rows.notice?.node ?? null;
        st.nodes.slice(head, oldEnd).forEach((node) => node.remove());
        fresh.forEach((node) => body.insertBefore(node, ref));
        st.nodes = [...st.nodes.slice(0, head), ...fresh, ...st.nodes.slice(oldEnd)];
        st.keys = keys;

        // the line above the first message waits for the finger to lift: it would push everything down
        syncRow("earlier", touching ? (st.rows.earlier?.sig ?? "") : st.earlier, () =>
            h(
                "div",
                { class: "blank-text", "data-chat-earlier": st.earlier },
                st.earlier === "loading" ? EARLIER_LOADING : EARLIER_FAILED
            )
        );
        if (st.pending && messageArrived(st.pending.text, items, stable, st.pending.before)) {
            st.pending = null;
        }
        const pending = st.pending;
        syncRow("pending", pending ? `${pending.text}|${pending.sent}|${pending.wakes}` : "", () =>
            pendingBubble(pending)
        );
        const ask = askNow();
        syncRow(
            "card",
            state === "permission"
                ? JSON.stringify(["permission", permissionCard(entries, st.agent), st.sending])
                : ask
                  ? JSON.stringify(["ask", ask.question.askid, st.answer])
                  : "",
            () => (state === "permission" ? permissionBlock(entries) : askBlock(ask))
        );
        syncRow("notice", st.notice, () => h("div", { class: "notice", role: "status" }, st.notice));

        if (touching) {
            if (atEnd) {
                st.owed = Math.max(0, st.owed + body.scrollHeight - height);
            }
        } else if (atEnd && !pin) {
            body.scrollTop = body.scrollHeight;
        } else if (mark) {
            const node = mark.node ?? findToggle(mark.key);
            const shift = node ? node.getBoundingClientRect().top - mark.top : 0;
            if (Math.abs(shift) >= 0.5) {
                body.scrollTop += shift;
            }
        }
    }

    function onTouchStart() {
        st.touching = true;
    }

    // The finger lifted (the last one, with several down). What it held back goes in now: the older page a load
    // waited with, else the line above the first message; and a reader who was at the end when the finger went
    // down, and so was not followed while it was, is caught up with what arrived.
    function onTouchEnd(e) {
        if (e.touches?.length) {
            return;
        }
        st.touching = false;
        const owed = st.owed;
        st.owed = 0;
        const waiting = st.liftWaiters.splice(0);
        if (st.closed) {
            waiting.forEach((resolve) => resolve());
            return;
        }
        if (!waiting.length && st.earlier !== (st.rows.earlier?.sig ?? "")) {
            drawBody(true);
        }
        if (owed > 0 && body.scrollHeight - body.scrollTop - body.clientHeight - owed < STICK_PX) {
            body.scrollTop = body.scrollHeight;
        }
        // each load goes on to draw its page above, with the anchor kept
        waiting.forEach((resolve) => resolve());
    }

    // Being less than a screen from the top loads the page of older messages, and the next one once that
    // lands, until the reader is a screen or more below the top or the session's start is reached. After a
    // failure it waits for the reader to scroll off that stretch and back, so a dead tunnel is not asked
    // again by the scroll its own redraw causes.
    function onScroll() {
        if (body.scrollTop >= body.clientHeight) {
            st.stalled = false;
        } else if (!st.stalled) {
            fillScreen(0);
        }
    }

    // Pages older lines in, one request at a time, until `gained` chat items reach a screenful or the
    // session's start is reached. gained starts at the items already shown when the first backlog fills a
    // screen that cannot scroll, and at 0 for a scroll to the top. It loops on the pages, not on scroll
    // events: a backlog that projects to few items never overflows, so no scroll event would come.
    async function fillScreen(gained) {
        if (st.paging || st.closed || !st.agent || !canLoadOlder(st.pages) || !needMore(gained)) {
            return;
        }
        st.paging = true;
        st.earlier = "loading";
        drawBody(true);
        let failed = false;
        try {
            while (!st.closed && canLoadOlder(st.pages) && needMore(gained)) {
                const before = st.items;
                if (!(await loadPage())) {
                    failed = true;
                    break;
                }
                gained += st.items - before;
            }
        } finally {
            st.paging = false;
        }
        if (st.closed) {
            return;
        }
        st.earlier = failed ? "failed" : "";
        st.stalled = failed;
        drawBody(true);
    }

    // asks for a page of lines, null when it did not come; a 410 (the agent is gone) ends the chat
    async function fetchPage(query) {
        let res = null;
        try {
            res = await fetch(`${base}/transcript${query}`, { cache: "no-store", redirect: "manual" });
        } catch {
            return null; // reported by the caller as a failed load
        }
        if (st.closed) {
            return null;
        }
        if (res.status === 410 && !past) {
            end();
            return null;
        }
        return res.ok ? res.json().catch(() => null) : null;
    }

    // the page of lines before the oldest one held, drawn above it; false when it did not come
    async function loadPage() {
        const page = await fetchPage(`?before=${st.pages.oldest}`);
        if (!page || st.closed) {
            return false;
        }
        // a page that lands under a finger waits, undrawn, until it lifts: a swipe never has scrollTop set under
        // it. The page is merged after the wait, so no other draw shows it early, and fillScreen asks for no
        // second page meanwhile (it is still inside this load).
        if (st.touching) {
            await new Promise((resolve) => st.liftWaiters.push(resolve));
            if (st.closed) {
                return false;
            }
        }
        st.pages = prependPage(st.pages, page);
        drawBody(true);
        return true;
    }

    function composer() {
        return st.agent ? composerFor(st.agent, { ask: st.ask }) : null;
    }

    function syncSend() {
        const c = composer();
        send.disabled = !c || c.disabled || st.sending || st.answer !== "" || box.value.trim() === "";
    }

    function drawFooter() {
        const c = composer();
        box.placeholder = c?.placeholder ?? "";
        box.disabled = !c || c.disabled;
        boxLabel.textContent = c?.label ?? "";
        stop.hidden = !c?.stop;
        stop.disabled = st.sending;
        note.replaceChildren(
            ...(c?.note
                ? [
                      c.note,
                      // an ask of several questions is answered in the list
                      st.agent.state === "asking" && !askNow()
                          ? h("button", { type: "button", class: "link", onclick: ui.onBack }, "Back to the list")
                          : null,
                  ].filter(Boolean)
                : [])
        );
        note.hidden = !c?.note;
        errorLine.textContent = st.error;
        errorLine.hidden = !st.error;
        syncSend();
    }

    function draw() {
        if (st.closed) {
            return;
        }
        drawHeader();
        drawBody();
        drawFooter();
    }

    // a deny names the request the phone showed, as an approve does, so it answers that prompt and no newer one
    function denyBody() {
        const text = box.value.trim();
        return text ? { text, permid: st.agent?.permid } : { permid: st.agent?.permid };
    }

    function onSend() {
        const text = box.value.trim();
        if (!text) {
            return;
        }
        const ask = askNow();
        if (ask) {
            answerAsk(ask, [], text);
        } else if (st.agent?.state === "permission") {
            act("deny", { text, permid: st.agent?.permid }, true);
        } else {
            sendMessage(text);
        }
    }

    function clearBox() {
        box.value = "";
        box.style.height = "";
    }

    // Sends the box's text. It leaves the box at once and shows as a bubble on its way, since waking an agent takes a
    // while; one that did not go is put back.
    async function sendMessage(text) {
        if (st.sending) {
            return;
        }
        st.pending = { text, before: new Set(chatNow().stable), sent: false, wakes: st.agent?.state === "asleep" };
        clearBox();
        st.sending = true;
        st.error = "";
        st.notice = "";
        body.scrollTop = body.scrollHeight;
        draw();
        let res = null;
        let answer = null;
        try {
            res = await post(past ? `${base}/resume` : `${base}/send`, { text });
            answer = await res.json().catch(() => null);
        } catch {
            // worded below as not reachable
        }
        st.sending = false;
        if (st.closed) {
            return;
        }
        if (res?.ok && past) {
            ui.onResumed(answer?.tab ?? "", answer?.unsent ? { text, error: `Not sent: ${answer.unsent}.` } : null);
            return;
        }
        if (res?.status === 410 && !past) {
            end();
            return;
        }
        if (res?.ok) {
            if (st.pending) {
                st.pending = { ...st.pending, sent: true };
            }
        } else {
            st.pending = null;
            // what was typed since stays; the text goes back in front of it
            box.value = [text, box.value.trim()].filter(Boolean).join("\n");
            sizeBox();
            const status = res ? res.status : null;
            st.error = past ? manageNotice(status, answer) : permissionNotice(status, answer);
        }
        draw();
    }

    // posts one action; the box clears only when Arc took it
    async function act(kind, payload, clearsBox = false) {
        st.sending = true;
        st.error = "";
        st.notice = "";
        draw();
        let res = null;
        try {
            res = await post(`${base}/${kind}`, payload);
        } catch {
            // reported below as not reachable
        }
        st.sending = false;
        if (st.closed) {
            return;
        }
        if (res?.ok) {
            if (clearsBox) {
                clearBox();
            }
        } else if (res?.status === 410) {
            end();
            return;
        } else if (res?.status === 409) {
            st.notice = MOVED_ON;
        } else {
            st.error = `Not sent: ${failReason(res ? res.status : null, "")}. Try again.`;
        }
        draw();
    }

    function end() {
        const who = name();
        const a = st.agent;
        close();
        root.replaceChildren(
            h(
                "header",
                { class: "back-head chat-head" },
                backButton(),
                a ? h("div", { class: "chat-who" }, titleBlock()) : null
            ),
            h(
                "main",
                { class: "main main-blank", "data-chat-ended": true },
                h("div", { class: "blank-title" }, "This agent is gone"),
                h("div", { class: "blank-text" }, endedText(who)),
                h(
                    "button",
                    { type: "button", class: "link", onclick: ui.onBack },
                    icon(ICON_CHEVRON_LEFT, 14),
                    "Back to the list"
                )
            )
        );
    }

    root.replaceChildren(...[header, tabs, body, files?.changes, files?.files, footer].filter(Boolean));
    drawTabs();
    if (ui.draft?.text) {
        box.value = ui.draft.text;
        sizeBox();
    }
    draw();
    if (past) {
        loadPast();
    }
    return close;
}
