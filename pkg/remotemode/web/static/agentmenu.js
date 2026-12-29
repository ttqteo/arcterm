// The ⋯ menu of one agent: a sheet from the bottom with Rename, Sleep or Wake, and Close, over the list or the chat.
// It is a sibling of #app (phone.css .sheet), so a redraw of the page behind leaves it alone.

import { manageNotice, menuItems } from "./managemodel.js";

const REMOVE_BACKSTOP_MS = 450;

/**
 * Opens the menu for agent. ui carries the page's h, icon and post, and api, where the agent's machine is asked; onDone(act) runs once an act went through, and
 * onClosed() when the sheet goes, whichever way. Returns a function that closes it.
 */
export function openAgentMenu(agent, ui) {
    const { h, post } = ui;
    const app = document.getElementById("app");
    const st = { view: "items", busy: "", error: "", note: "", background: [], name: agent.name ?? "", closed: false };

    const content = h("div", { class: "menu-content" });
    const dialog = h(
        "div",
        { class: "sheet menu", role: "dialog", "aria-modal": "true", "aria-label": "Agent actions", tabindex: "-1" },
        h(
            "div",
            { class: "menu-head" },
            h("div", { class: "menu-title" }, agent.name || agent.tab),
            agent.project ? h("div", { class: "menu-where" }, agent.project) : null
        ),
        content
    );
    dialog.dataset.agentMenu = agent.tab;
    const root = h("div", { class: "sheet-root" }, h("div", { class: "scrim", onclick: close }), dialog);

    const button = (label, props, cls = "btn") =>
        h("button", { type: "button", class: cls, disabled: st.busy !== "", ...props }, label);
    const cancel = () => button("Cancel", { onclick: () => show("items") });

    function show(view) {
        st.view = view;
        st.error = "";
        draw();
        content.querySelector("input")?.focus();
    }

    async function act(kind, body = {}) {
        if (st.busy) {
            return;
        }
        st.busy = kind;
        st.error = "";
        draw();
        let res = null;
        let answer = null;
        try {
            res = await post(`${ui.api}/agents/${encodeURIComponent(agent.tab)}/${kind}`, body);
            answer = await res.json().catch(() => null);
        } catch {
            // manageNotice words it as not reachable
        }
        st.busy = "";
        if (!res?.ok) {
            st.error = manageNotice(res ? res.status : null, answer);
            draw();
            return;
        }
        if (answer?.background?.length) {
            st.background = answer.background;
            show("background");
            return;
        }
        ui.onDone?.(kind);
        if (answer?.compacting) {
            st.note = "It writes a summary first, then sleeps.";
            show("note");
            return;
        }
        close();
    }

    function views() {
        switch (st.view) {
            case "rename": {
                const input = h("input", {
                    id: "menu-name",
                    class: "sheet-input",
                    value: st.name,
                    autocomplete: "off",
                    "data-menu-name": true,
                    oninput: (e) => {
                        st.name = e.target.value;
                    },
                    onkeydown: (e) => {
                        if (e.key === "Enter" && !e.isComposing) {
                            act("rename", { name: st.name.trim() });
                        }
                    },
                });
                return [
                    h("label", { class: "sheet-label", for: "menu-name" }, "Name"),
                    input,
                    h(
                        "div",
                        { class: "btn-row" },
                        cancel(),
                        button(
                            st.busy ? "Saving…" : "Save",
                            { "data-menu-save": true, onclick: () => act("rename", { name: st.name.trim() }) },
                            "btn btn-primary"
                        )
                    ),
                ];
            }
            case "close":
                return [
                    h(
                        "p",
                        { class: "menu-text" },
                        "Its tab closes on the computer. The conversation stays in History, where you can continue it."
                    ),
                    h(
                        "div",
                        { class: "btn-row" },
                        cancel(),
                        button(
                            st.busy ? "Closing…" : "Close agent",
                            { "data-menu-close-now": true, onclick: () => act("close") },
                            "btn btn-danger"
                        )
                    ),
                ];
            case "background":
                return [
                    h("p", { class: "menu-text" }, "It still has work running in the background, which sleep ends:"),
                    h(
                        "div",
                        { class: "menu-list" },
                        st.background.map((line) => h("div", null, line))
                    ),
                    h(
                        "div",
                        { class: "btn-row" },
                        cancel(),
                        button(
                            st.busy ? "Putting to sleep…" : "Sleep anyway",
                            { "data-menu-sleep-now": true, onclick: () => act("sleep", { force: true }) },
                            "btn btn-danger"
                        )
                    ),
                ];
            case "note":
                return [
                    h("p", { class: "menu-text", role: "status" }, st.note),
                    button("Done", { onclick: close }, "btn btn-primary"),
                ];
            default:
                return menuItems(agent).map((item) =>
                    h(
                        "button",
                        {
                            type: "button",
                            class: item.danger ? "menu-item danger" : "menu-item",
                            "data-menu-item": item.key,
                            disabled: st.busy !== "",
                            onclick: () => (item.asks ? show(item.key) : act(item.key)),
                        },
                        h("span", null, st.busy === item.key ? item.busy : item.label),
                        h("span", { class: "menu-hint" }, item.hint)
                    )
                );
        }
    }

    function draw() {
        if (st.closed) {
            return;
        }
        content.className = st.view === "items" ? "menu-content" : "menu-content menu-form";
        content.replaceChildren(
            ...views(),
            ...(st.error ? [h("div", { class: "send-error", role: "alert", "data-menu-error": true }, st.error)] : [])
        );
    }

    function onKey(e) {
        if (e.key === "Escape") {
            close();
        }
    }

    function close() {
        if (st.closed) {
            return;
        }
        st.closed = true;
        app.inert = false;
        document.removeEventListener("keydown", onKey);
        root.classList.remove("open");
        const remove = () => root.remove();
        dialog.addEventListener("transitionend", (e) => {
            if (e.target === dialog) {
                remove();
            }
        });
        setTimeout(remove, REMOVE_BACKSTOP_MS);
        ui.onClosed?.();
    }

    draw();
    document.addEventListener("keydown", onKey);
    app.inert = true;
    document.body.append(root);
    // read the layout so the closed position is committed, then the class slides the sheet in
    root.getBoundingClientRect();
    root.classList.add("open");
    dialog.focus({ preventScroll: true });
    return close;
}
