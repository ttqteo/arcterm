// The phone page's chat with one handed-over agent: streams its transcript over /api/agents/<tab>/stream,
// pages older lines in from /api/agents/<tab>/transcript, draws them with the cockpit's projectors, and sends,
// stops, approves, denies and takes back through the action routes. Leaving the chat releases a take the
// phone never acted on. Every string from the server or the agent goes in as text, never as markup.
//
// The body draws only what changed: every chat item has a key (chatmodel.js), a new line keeps the nodes of the
// items it leaves alone, and a reader's finger on the screen is never moved from under it.

import {
    ASK_GONE_NOTICE,
    chatAskCard,
    chatItems,
    composerFor,
    drawPlan,
    endedText,
    headerStateLabel,
    liveElapsed,
    permissionCard,
} from "./chatmodel.js";
import { buildAnswers, splitRecommended } from "./model.js";
import { projectFor } from "./projectors.js";
import { allLines, canLoadOlder, createPages, merge, needMore, prependPage } from "./transcriptpages.js";

const HEADER_TICK_MS = 30 * 1000;
const ELAPSED_TICK_MS = 1000;
// a little slack so a list a pixel short of the end still follows new lines
const STICK_PX = 48;
// the release post may not hold the list up longer than this: the stream died with the tunnel, and a post
// into the same tunnel never answers
const RELEASE_TIMEOUT_MS = 2000;
const MOVED_ON = "The agent moved on; showing it as it is now.";
const EARLIER_LOADING = "Loading earlier messages";
const EARLIER_FAILED = "Could not load earlier messages. Scroll up to try again.";
const ICON_CHEVRON_LEFT = '<path d="M15 6l-6 6 6 6"></path>';
const MARKS = { ok: "✓", fail: "✗", pending: "·" };

/**
 * Draws the chat for tab into root until the returned close() is called. ui carries the page's own
 * helpers: h, icon, post, onBack (leave the chat for the list) and initial (the list's row for the tab, or
 * null), so the header shows before the stream's first agent event.
 *
 * close() returns a Promise that settles once the release of the take is done (within about 2 s, success or
 * not), and at once for a chat that already ended: the hand-over is gone then, so there is nothing to release.
 */
export function openChat(root, tab, ui) {
    const { h, icon, post } = ui;
    const st = {
        agent: ui.initial ?? null,
        // the history paged in above the first backlog, and the live tail below it
        pages: createPages(),
        // chat items in the last body drawn: what a page of older lines is measured against
        items: 0,
        // the item nodes in the body, in order, with the key each was drawn for (chatmodel.js drawPlan)
        nodes: [],
        keys: [],
        // reply text -> its parsed tree, from the last draw: a reply whose text did not change is not parsed again
        trees: new Map(),
        // the rows around the items, each { node, sig } or null: "earlier" above the first item, "card" (the
        // permission or ask card) and "notice" below the last; a row whose sig did not change keeps its node
        rows: { earlier: null, card: null, notice: null },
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
        error: "",
        sending: false,
        closed: false,
        ended: false,
        released: null,
        // the post of the send, stop, approve, deny or take back in flight, if any
        acting: null,
        live: null,
    };
    const base = `/api/agents/${encodeURIComponent(tab)}`;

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
            box.style.height = "auto";
            box.style.height = `${box.scrollHeight}px`;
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

    // a reconnect keeps every line: the browser sends the last event's id as Last-Event-ID, and the server
    // resumes the stream at that byte, so what arrives continues the tail with no gap and no repeat
    const es = new EventSource(`${base}/stream`);
    es.addEventListener("agent", (e) => {
        st.agent = JSON.parse(e.data);
        st.notice = "";
        // a sent answer reads Sent until the agent says something
        st.answer = "";
        readAsk();
        draw();
    });
    es.addEventListener("lines", (e) => {
        const firstBacklog = st.pages.oldest === null;
        st.pages = merge(st.pages, JSON.parse(e.data));
        drawBody();
        // the backlog's last lines can project to few messages (a tool-heavy turn), too few to overflow the
        // screen and so to scroll; page back for the screenful the reader would otherwise have to ask for
        if (firstBacklog) {
            fillScreen(st.items);
        }
    });
    es.addEventListener("ended", (e) => end(JSON.parse(e.data).reason));
    es.addEventListener("error", () => {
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

    function close() {
        if (st.closed) {
            return st.released ?? Promise.resolve();
        }
        st.closed = true;
        es.close();
        clearInterval(tick);
        clearInterval(elapsedTick);
        // a load waiting for a finger to lift has nothing left to draw into
        st.liftWaiters.splice(0).forEach((resolve) => resolve());
        // an ended chat has no hand-over left to release
        st.released = st.ended ? Promise.resolve() : release();
        return st.released;
    }

    // Gives back a take the phone never acted on: the server ends the hand-over only then, and no-ops for a
    // send, stop, approve or deny made since and for a hand-over made at the desk. An action still in flight
    // goes first, so a release cannot overtake the send it follows and turn it into a 410. Settles when the
    // post does or after RELEASE_TIMEOUT_MS from the leave (the wait for that action included), and never
    // rejects: a failure is logged and the leave goes on.
    function release() {
        return new Promise((resolve) => {
            const ctl = new AbortController();
            // the timer settles the Promise itself: the wait for an action that never answers has no fetch
            // to abort. The abort keeps a release that comes late (after that action settles) from going out.
            const timer = setTimeout(() => {
                console.warn(`arc remote: release of ${tab} timed out`);
                ctl.abort();
                resolve();
            }, RELEASE_TIMEOUT_MS);
            (st.acting ?? Promise.resolve())
                .catch(() => {})
                .then(() =>
                    fetch(`${base}/release`, {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: "{}",
                        cache: "no-store",
                        redirect: "manual",
                        signal: ctl.signal,
                    })
                )
                .then((res) => {
                    if (!res.ok) {
                        console.warn(`arc remote: release of ${tab} answered ${res.status || "a redirect"}`);
                    }
                })
                .catch((e) => {
                    // an abort is the timeout above, already logged
                    if (e?.name !== "AbortError") {
                        console.warn(`arc remote: release of ${tab} failed`, e);
                    }
                })
                .finally(() => {
                    clearTimeout(timer);
                    resolve();
                });
        });
    }

    function name() {
        return st.agent?.name || "The agent";
    }

    function titleBlock() {
        const a = st.agent;
        return h(
            "div",
            { class: "chat-title" },
            h("span", { class: "rt-dot", "data-rt": a?.runtime || "none", "aria-hidden": "true" }),
            h("span", { class: "chat-name" }, a?.name ?? ""),
            a?.project ? h("span", { class: "meta-project" }, a.project) : null
        );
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
        header.replaceChildren(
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
                          headerStateLabel(a, Date.now())
                      )
                    : null
            ),
            // in the header, away from the composer, so a thumb aiming for Send never stops the turn
            stop,
            h(
                "button",
                { type: "button", class: "take-back", "data-chat-takeback": true, onclick: takeBack },
                "Take back"
            )
        );
    }

    // the running call's elapsed ticks on its own, without redrawing the body
    function drawElapsed() {
        const el = body.querySelector("[data-chat-elapsed]");
        if (el && st.live) {
            el.textContent = liveElapsed(st.live, Date.now());
        }
    }

    function actionRow(item, live) {
        const verb = live && item.verb === "Ran" ? "Running" : item.verb;
        const elapsed = live ? liveElapsed(item, Date.now()) : "";
        const tail = elapsed
            ? h("span", { class: "act-tail", "data-chat-elapsed": true }, elapsed)
            : item.adds != null
              ? h(
                    "span",
                    { class: "act-tail" },
                    h("span", { class: "adds" }, `+${item.adds}`),
                    " ",
                    h("span", { class: "dels" }, `−${item.dels}`)
                )
              : item.summary
                ? h("span", { class: "act-tail" }, item.summary)
                : null;
        return h(
            "div",
            { class: live ? "act live" : "act", "data-mark": item.mark, "data-chat-action": true },
            h(
                "span",
                { class: "act-mark", "aria-hidden": "true" },
                live ? h("span", { class: "live-dot" }) : MARKS[item.mark]
            ),
            h("span", { class: "act-verb" }, verb),
            h("span", { class: "act-target" }, item.target),
            tail
        );
    }

    function replyBlock(tree) {
        return h("div", { class: "reply", "data-chat-reply": true }, tree.children.map(mdNode));
    }

    // one node of a reply's tree (chatmodel.js replyTree) as an element, every value as a text node.
    function mdNode(n) {
        const kids = () => (n.children ?? []).flatMap(mdNode);
        switch (n.type) {
            case "text":
                return n.value;
            case "paragraph":
                return h("p", null, kids());
            case "heading":
                return h(`h${n.depth}`, null, kids());
            case "thematicBreak":
                return h("hr");
            case "blockquote":
                return h("blockquote", null, kids());
            case "list":
                return h(n.ordered ? "ol" : "ul", { start: n.ordered && n.start !== 1 ? n.start : null }, kids());
            case "listItem":
                return listItem(n);
            case "table":
                return table(n);
            case "code":
                return h("pre", { class: "reply-code", "data-lang": n.lang || null }, n.value);
            case "emphasis":
                return h("em", null, kids());
            case "strong":
                return h("strong", null, kids());
            case "delete":
                return h("del", null, kids());
            case "highlight":
                return h("mark", null, kids());
            case "inlineCode":
                return h("code", null, n.value);
            case "break":
                return h("br");
            case "link":
                return h("a", { href: n.url, target: "_blank", rel: "noopener noreferrer" }, kids());
            default:
                return n.value ?? kids();
        }
    }

    // a tight item's paragraph is its text, as the cockpit draws it; a task item leads with its box as written
    function listItem(n) {
        const kids = n.children.flatMap((c) =>
            c.type === "paragraph" && !n.spread ? c.children.flatMap(mdNode) : mdNode(c)
        );
        const task = n.checked == null ? null : h("span", { class: "reply-task" }, n.checked ? "[x]" : "[ ]");
        return h("li", null, task, kids);
    }

    function table(n) {
        const row = (r, tag) =>
            h(
                "tr",
                null,
                r.children.map((c, i) => h(tag, { "data-align": n.align?.[i] }, c.children.flatMap(mdNode)))
            );
        const [head, ...body] = n.children;
        const tbody = body.length
            ? h(
                  "tbody",
                  null,
                  body.map((r) => row(r, "td"))
              )
            : null;
        return h("div", { class: "reply-table" }, h("table", null, h("thead", null, row(head, "th")), tbody));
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
            sent
                ? h("div", { class: "perm-note", role: "status", "data-chat-ask-sent": true }, "Sent")
                : h(
                      "div",
                      { class: "options", role: "group", "aria-label": question.header || "Options" },
                      (question.options ?? []).map((opt, oi) => {
                          const { label, recommended } = splitRecommended(opt.label);
                          return h(
                              "button",
                              {
                                  type: "button",
                                  class: recommended ? "option rec" : "option",
                                  disabled: st.answer === "sending",
                                  "data-chat-ask-option": String(oi),
                                  onclick: () => answerAsk(card, oi),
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

    // whether the chat answers the asking agent's question itself: the card is up, not the list's link
    function askInline() {
        return st.agent?.state === "asking" && st.ask?.inline === true;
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
            const res = await fetch("/api/waiting", { cache: "no-store", redirect: "manual" });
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

    // A tap on an option answers the question. The post is the chat's acting one, so a release cannot overtake
    // it: the server marks the take acted on once the answer goes through.
    async function answerAsk(card, optionIndex) {
        const q = card.question;
        const answers = buildAnswers(q.questions, [[optionIndex]], [""], q.prose);
        if (st.answer || st.closed || !answers) {
            return;
        }
        st.answer = "sending";
        st.error = "";
        st.notice = "";
        draw();
        let res = null;
        const posting = post("/api/answer", { oref: q.oref, askid: q.askid, answers });
        st.acting = posting;
        try {
            res = await posting;
        } catch {
            // reported below as not reachable
        }
        if (st.acting === posting) {
            st.acting = null;
        }
        if (st.closed) {
            return;
        }
        if (res?.ok) {
            st.answer = "sent";
        } else {
            st.answer = "";
            if (res?.status === 409) {
                // the question is no longer pending: nothing is left to answer
                st.ask = null;
                st.notice = ASK_GONE_NOTICE;
            } else {
                st.error = res
                    ? `Not sent: arcterm refused the answer (${res.status || "login expired"}). Try again.`
                    : "Not sent: arcterm is not reachable. Try again.";
            }
        }
        draw();
    }

    function itemNode(item) {
        if (item.kind === "user") {
            return h("div", { class: "bubble", "data-chat-user": true }, item.text);
        }
        if (item.kind === "action") {
            return actionRow(item, item === st.live);
        }
        return replyBlock(item.tree);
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
            // the card goes above the notice; the notice is last
            body.insertBefore(node, name === "card" ? (st.rows.notice?.node ?? null) : null);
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

    // Draws what changed since the last draw: items whose key matches keep their nodes (chatmodel.js drawPlan),
    // so a new line adds a node, a reply that grew has only its own node replaced, and an older page goes in
    // above. The rows around them are swapped in place. Never a replaceChildren of the items.
    //
    // anchor: this draw changes what lies above the reader (an older page, the line above the first message),
    // so the page is moved by what the nodes above did and the message under the reader stays where it was.
    // A draw for a live line adds below and leaves the position alone. The list follows the end when the
    // reader is within STICK_PX of it and no finger is down; with one down it never sets scrollTop (it keeps
    // what arrived in st.owed, and the finger lifting at the end catches up, see onTouchEnd).
    function drawBody(anchor = false) {
        const touching = st.touching;
        const atEnd = body.scrollHeight - body.scrollTop - body.clientHeight - st.owed < STICK_PX;
        const height = body.scrollHeight;
        const entries = st.agent ? projectFor(st.agent.runtime, allLines(st.pages)) : [];
        const trees = new Map();
        const items = chatItems(entries, st.trees, trees);
        st.trees = trees;
        st.items = items.length;
        const state = st.agent?.state;
        const last = items[items.length - 1];
        const pendingLast = last?.kind === "action" && last.mark === "pending";
        st.live = state === "working" && pendingLast ? last : null;
        // the permission card shows the call it waits on in full
        if (state === "permission" && pendingLast) {
            items.pop();
        }
        // a live row draws a different node from the settled one it becomes
        const keys = items.map((item) => (item === st.live ? `${item.key}|live` : item.key));

        const { head, tail } = drawPlan(st.keys, keys);
        const oldEnd = st.keys.length - tail;
        const mark = anchor && !touching && !atEnd ? anchorNode(head, oldEnd) : null;
        const fresh = items.slice(head, items.length - tail).map(itemNode);
        const ref = st.nodes[oldEnd] ?? st.rows.card?.node ?? st.rows.notice?.node ?? null;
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
        const ask = askInline() ? st.ask : null;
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
        } else if (atEnd) {
            body.scrollTop = body.scrollHeight;
        } else if (mark) {
            const shift = mark.node.getBoundingClientRect().top - mark.top;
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

    // asks for the page of lines before the oldest one held and draws it above; false when it did not come
    async function loadPage() {
        let res = null;
        try {
            res = await fetch(`${base}/transcript?before=${st.pages.oldest}`, {
                cache: "no-store",
                redirect: "manual",
            });
        } catch {
            // reported by the caller as a failed load
        }
        if (st.closed) {
            return false;
        }
        if (res?.status === 410) {
            end(await goneReason(res));
            return false;
        }
        if (!res?.ok) {
            return false;
        }
        let page = null;
        try {
            page = await res.json();
        } catch {
            return false;
        }
        if (st.closed) {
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
        return st.agent ? composerFor(st.agent, { askInline: askInline() }) : null;
    }

    function syncSend() {
        const c = composer();
        send.disabled = !c || c.disabled || st.sending || box.value.trim() === "";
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
                      // an ask the chat cannot answer (two questions, a typed answer) is answered in the list
                      st.agent.state === "asking" && !askInline()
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
        if (st.agent?.state === "permission") {
            act("deny", { text, permid: st.agent?.permid }, true);
        } else {
            act("send", { text }, true);
        }
    }

    // posts one action; the box clears only when Arc took it
    async function act(kind, payload, clearsBox = false) {
        st.sending = true;
        st.error = "";
        st.notice = "";
        draw();
        let res = null;
        const posting = post(`${base}/${kind}`, payload);
        st.acting = posting;
        try {
            res = await posting;
        } catch {
            // reported below as not reachable
        }
        if (st.acting === posting) {
            st.acting = null;
        }
        st.sending = false;
        if (st.closed) {
            return;
        }
        if (res?.ok) {
            if (clearsBox) {
                box.value = "";
                box.style.height = "";
            }
            if (kind === "takeback") {
                end("taken");
                return;
            }
        } else if (res?.status === 410) {
            end(await goneReason(res));
            return;
        } else if (res?.status === 409) {
            st.notice = MOVED_ON;
        } else {
            st.error = res
                ? `Not sent: arcterm refused it (${res.status || "login expired"}). Try again.`
                : "Not sent: arcterm is not reachable. Try again.";
        }
        draw();
    }

    function takeBack() {
        act("takeback", {});
    }

    function end(reason) {
        const who = name();
        const a = st.agent;
        // the hand-over is gone, so closing has nothing to release
        st.ended = true;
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
                { class: "main main-blank", "data-chat-ended": reason || "taken" },
                h("div", { class: "blank-title" }, "Back at the desk"),
                h("div", { class: "blank-text" }, endedText(who, reason)),
                h(
                    "button",
                    { type: "button", class: "link", onclick: ui.onBack },
                    icon(ICON_CHEVRON_LEFT, 14),
                    "Back to the list"
                )
            )
        );
    }

    root.replaceChildren(header, body, footer);
    draw();
    return close;
}

async function goneReason(res) {
    try {
        return (await res.json()).reason;
    } catch {
        return "";
    }
}
