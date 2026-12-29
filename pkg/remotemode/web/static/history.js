// The History screen (#history): a computer's past conversations, newest first, with a search over their titles.
// A tap opens one to read (#session/<id>), or the agent that has it open (#agent/<tab>).

import { addPage, groupByDay, manageNotice, sessionMeta } from "./managemodel.js";

const SEARCH_WAIT_MS = 250;
const ICON_CHEVRON_LEFT = '<path d="M15 6l-6 6 6 6"></path>';
const ICON_CHEVRON_RIGHT = '<path d="M9 6l6 6-6 6"></path>';

/** What the screen keeps while a conversation is read, so the way back lands on the same list and place. */
export function createHistory() {
    return { rows: [], next: "", query: "", loaded: false, scroll: 0 };
}

/**
 * Draws the screen into root. ui carries the page's h, icon and onBack, api, where the machine is asked, where, its name
 * ("" for the page's own), and hash(kind, id), the hash of a page of it; keep is createHistory's. Returns a function
 * that leaves it.
 */
export function openHistory(root, keep, ui) {
    const { h, icon } = ui;
    const st = { loading: false, error: "", asked: 0, closed: false, timer: 0 };
    const list = h("div", { class: "history-list", "data-history-list": true });
    const search = h("input", {
        type: "search",
        class: "sheet-input",
        placeholder: "Search conversations",
        "aria-label": "Search conversations",
        autocomplete: "off",
        autocapitalize: "off",
        value: keep.query,
        "data-history-search": true,
        oninput: () => {
            clearTimeout(st.timer);
            st.timer = setTimeout(() => {
                keep.query = search.value.trim();
                load(true);
            }, SEARCH_WAIT_MS);
        },
    });
    const main = h("main", { class: "main history" }, search, list);

    // the first page of the query, or the page after the ones held; an answer a newer ask overtook is dropped
    async function load(fresh) {
        const asked = ++st.asked;
        st.loading = true;
        st.error = "";
        draw();
        const params = new URLSearchParams();
        if (keep.query) {
            params.set("q", keep.query);
        }
        if (!fresh && keep.next) {
            params.set("cursor", keep.next);
        }
        let res = null;
        let page = null;
        try {
            res = await fetch(`${ui.api}/sessions?${params}`, { cache: "no-store", redirect: "manual" });
            page = await res.json().catch(() => null);
        } catch {
            // worded below as not reachable
        }
        if (st.closed || asked !== st.asked) {
            return;
        }
        st.loading = false;
        if (res?.ok && page) {
            keep.rows = addPage(fresh ? [] : keep.rows, page);
            keep.next = page.next ?? "";
            keep.loaded = true;
        } else {
            st.error = manageNotice(res ? res.status : null, page).replace("Not done", "Not loaded");
        }
        draw();
    }

    function row(s) {
        return h(
            "button",
            {
                type: "button",
                class: "agent-row history-row",
                "data-history-row": s.id,
                onclick: () => {
                    keep.scroll = main.scrollTop;
                    location.hash = s.tab ? ui.hash("agent", s.tab) : ui.hash("session", s.id);
                },
            },
            h(
                "span",
                { class: "history-text" },
                h("span", { class: "history-title" }, s.title || "Untitled conversation"),
                h("span", { class: s.tab ? "history-meta open" : "history-meta" }, sessionMeta(s, Date.now()))
            ),
            icon(ICON_CHEVRON_RIGHT, 14)
        );
    }

    function draw() {
        const groups = groupByDay(keep.rows, Date.now()).map((g) =>
            h("section", { class: "section", "aria-label": g.title }, h("h2", null, g.title), g.rows.map(row))
        );
        const blank =
            keep.loaded && !st.loading && !st.error && !keep.rows.length
                ? h("div", { class: "blank-text" }, keep.query ? "No conversation matches." : "No conversations yet.")
                : null;
        const foot = st.error
            ? [
                  h("div", { class: "send-error", role: "alert" }, st.error),
                  h("button", { type: "button", class: "btn", onclick: () => load(!keep.rows.length) }, "Try again"),
              ]
            : st.loading
              ? [h("div", { class: "blank-text", role: "status" }, "Loading conversations…")]
              : keep.next
                ? [
                      h(
                          "button",
                          { type: "button", class: "btn", "data-history-more": true, onclick: () => load(false) },
                          "Load more"
                      ),
                  ]
                : [];
        list.replaceChildren(...groups, ...(blank ? [blank] : []), ...foot);
    }

    root.replaceChildren(
        h(
            "header",
            { class: "back-head chat-head" },
            h(
                "button",
                { type: "button", class: "icon-btn", "aria-label": "Back to the list", onclick: ui.onBack },
                icon(ICON_CHEVRON_LEFT, 18)
            ),
            h("h1", { class: "history-head" }, ui.where ? `History · ${ui.where}` : "History")
        ),
        main
    );
    draw();
    main.scrollTop = keep.scroll;
    // a list already held shows at once and is read again under it only when it is a single page
    if (!keep.loaded || keep.rows.length <= 40) {
        load(true);
    }

    return () => {
        st.closed = true;
        clearTimeout(st.timer);
    };
}
