// Draws the chat's items (chatstepsmodel.js itemView) with the page's own `h`: the prompt bubbles and the chips and
// cards of commands, Arc's messages, the agent's prose, its stretches of tools as a fold row over step rows, and the
// dividers. Every string from the server or the agent goes in as text, never as markup.
//
// Step rows are the `[data-chat-action]` rows chat.js has always drawn (data-mark, .act-verb, .act-target, .act-tail,
// the live class); a stretch's fold, a command step's output and a `!` card open on a tap, and what is open is kept
// by the caller (chat.js `open`, a Map keyed as chatstepsmodel.js foldKey, stepKey and cardKey say).

import { liveElapsed } from "./chatmodel.js";
import { cardKey, foldKey, isOpen, itemView, stepKey } from "./chatstepsmodel.js";

const ICON_CHEVRON = '<path d="M9 6l6 6-6 6"></path>';

const COPIED_MS = 1500;

// The desk's code colouring (highlight.js), loaded when a chat first draws a block that names a language.
let highlighter = null;

// Colours pre's code in place once the colouring is here; a language it does not know, or a load that failed, leaves
// the block plain.
async function colour(pre, code, lang) {
    if (!lang) {
        return;
    }
    highlighter ??= import("./highlight.js").catch((e) => {
        console.warn("arc remote: code colouring did not load", e);
        highlighter = null;
        return null;
    });
    const lines = (await highlighter)?.codeTokens(code, lang);
    if (!lines) {
        return;
    }
    const nodes = lines.flatMap((tokens, i) => [
        ...(i ? ["\n"] : []),
        ...tokens.map((token) => {
            const span = document.createElement("span");
            span.className = token.cls;
            span.textContent = token.t;
            return span;
        }),
    ]);
    pre.replaceChildren(...nodes);
}

/**
 * The drawing of one chat. ui carries the page's h and icon; open is the Map of what the reader opened; toggle(key,
 * fallback, node) flips one (fallback is what it is when never touched) and redraws, keeping node where it is; tree(text)
 * is a reply's markdown tree (chatmodel.js replyTree, kept by text).
 */
export function stepsView({ h, icon, open, toggle, tree }) {
    // ---- markdown: one node of a reply's tree as an element, every value as a text node ----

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
                return codeBlock(n);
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

    // fenced code: its language and Copy over it, as the desk's block has; one line is a compact row
    function codeBlock(n) {
        const lang = n.lang ?? "";
        const pre = h("pre", { class: "reply-code", "data-lang": lang || null }, n.value);
        colour(pre, n.value, lang);
        const copy = copyButton(n.value);
        if (!n.value.includes("\n")) {
            return h("div", { class: "code compact" }, pre, copy);
        }
        return h(
            "div",
            { class: "code" },
            h("div", { class: "code-head" }, h("span", { class: "code-lang" }, lang), copy),
            pre
        );
    }

    // navigator.clipboard needs https (or loopback), which the page always has
    function copyButton(text) {
        const button = h(
            "button",
            {
                type: "button",
                class: "code-copy",
                "aria-label": "Copy code",
                onclick: async () => {
                    try {
                        await navigator.clipboard.writeText(text);
                        button.textContent = "Copied";
                    } catch {
                        button.textContent = "Not copied";
                    }
                    setTimeout(() => (button.textContent = "Copy"), COPIED_MS);
                },
            },
            "Copy"
        );
        return button;
    }

    // a tight item's paragraph is its text, as the cockpit draws it; a task item leads with its box
    function listItem(n) {
        const kids = n.children.flatMap((c) =>
            c.type === "paragraph" && !n.spread ? c.children.flatMap(mdNode) : mdNode(c)
        );
        if (n.checked == null) {
            return h("li", null, kids);
        }
        const box = h("input", { type: "checkbox", disabled: true, checked: n.checked });
        return h("li", { class: "reply-task" }, box, kids);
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

    const markdown = (text, props) => h("div", { class: "reply", ...props }, tree(text).children.map(mdNode));

    // ---- what opens ----

    // a row that opens when tapped: a button carrying the key it toggles (chat.js finds the node again by it)
    function opener(tag, props, key, fallback, ...children) {
        const shown = isOpen(open, key, fallback);
        return h(
            tag,
            {
                type: "button",
                ...props,
                "aria-expanded": String(shown),
                "data-toggle": key,
                onclick: (e) => toggle(key, fallback, e.currentTarget),
            },
            ...children
        );
    }

    const chevron = () => h("span", { class: "chev", "aria-hidden": "true" }, icon(ICON_CHEVRON, 13));

    // a dashed ring whose dashes run round it, as the desk marks a call with no result yet
    function spinner() {
        const ring = icon('<circle cx="12" cy="12" r="9" pathLength="60" stroke-dasharray="2 3"></circle>', 13, 2.4);
        return h("span", { class: "spin", role: "img", "aria-label": "Working" }, ring);
    }

    // ---- steps ----

    function actionRow(row, props, children) {
        const elapsed = row.running && row.startedAt > 0 ? liveElapsed(row, Date.now()) : "";
        const tail = elapsed
            ? h("span", { class: "act-tail", "data-chat-elapsed": true }, elapsed)
            : row.tail?.kind === "edits"
              ? h(
                    "span",
                    { class: "act-tail" },
                    h("span", { class: "adds" }, `+${row.tail.adds}`),
                    " ",
                    h("span", { class: "dels" }, `−${row.tail.dels}`)
                )
              : row.tail
                ? h("span", { class: "act-tail" }, row.tail.text)
                : null;
        return {
            props: {
                ...props,
                class: row.running ? `${props.class} live` : props.class,
                "data-mark": row.mark,
                "data-chat-action": true,
            },
            children: [
                h("span", { class: "act-verb" }, row.verb),
                h(
                    "span",
                    { class: row.code ? "act-target code-target" : row.soft ? "act-target soft" : "act-target" },
                    row.target
                ),
                row.count > 1 ? h("span", { class: "act-count" }, `×${row.count}`) : null,
                tail,
                row.running ? spinner() : null,
                children,
            ],
        };
    }

    function stepNode(row, stable, part) {
        const key = stepKey(stable, part, row.start);
        const opens = row.output != null;
        const shown = opens && isOpen(open, key);
        const act = actionRow(row, { class: opens ? "act opens" : "act" }, opens ? chevron() : null);
        const head = opens ? opener("button", act.props, key, false, act.children) : h("div", act.props, act.children);
        return h(
            "div",
            {
                class: "step",
                "data-chat-step": true,
                "data-chat-step-kind": row.kind,
                "data-chat-subagent": row.subagent ? true : null,
            },
            head,
            row.subagent?.description ? h("div", { class: "step-sub" }, row.subagent.description) : null,
            shown
                ? h(
                      "div",
                      { class: "step-body", "data-chat-step-output": true },
                      row.command ? h("pre", { class: "step-command" }, row.command) : null,
                      h("pre", { class: "step-output" }, row.output.text),
                      row.output.hidden > 0 ? h("div", { class: "step-more" }, `${row.output.hidden} more lines`) : null
                  )
                : null
        );
    }

    function workNode(part, stable) {
        const steps = () =>
            h(
                "div",
                { class: "steps" },
                part.rows.map((row) => stepNode(row, stable, part.part))
            );
        // one call that can no longer grow is its row alone, with no fold over it
        if (part.single) {
            return steps();
        }
        const key = foldKey(stable, part.part);
        const shown = isOpen(open, key, part.live);
        const { text, more, edits, time } = part.fold;
        const head = opener(
            "button",
            { class: "fold", "data-chat-fold": true, "data-chat-fold-open": String(shown) },
            key,
            part.live,
            part.live ? spinner() : null,
            h("span", { class: "fold-sentence", "data-fold-sentence": true }, text),
            more > 0 ? h("span", { class: "fold-more" }, `+${more}`) : null,
            edits
                ? h(
                      "span",
                      { class: "fold-counts", "data-fold-counts": true },
                      h("span", { class: "adds" }, `+${edits.adds}`),
                      " ",
                      h("span", { class: "dels" }, `−${edits.dels}`)
                  )
                : null,
            time ? h("span", { class: "fold-time", "data-fold-time": true }, `· ${time}`) : null,
            chevron()
        );
        return h("div", { class: "stretch", "data-chat-stretch": true }, head, shown ? steps() : null);
    }

    // ---- you, Arc's messages, markers ----

    function chunkDivider(chunk) {
        return chunk == null
            ? null
            : h(
                  "div",
                  { class: "divider", "data-chat-divider": "chunk", "data-chat-chunk": String(chunk.n) },
                  h("span", { class: "rule" }),
                  h("span", { class: "pill" }, h("span", { class: "pill-n" }, `Chunk ${chunk.n}`), chunk.label),
                  h("span", { class: "rule" })
              );
    }

    function outputNode(output, stable, props) {
        return h(
            "div",
            { class: "cmd-body", ...props },
            h("pre", { class: "cmd-output" }, output.text),
            output.hidden > 0 ? h("div", { class: "step-more" }, `${output.hidden} more lines`) : null
        );
    }

    // a command's card: its head (a button when it printed something) and the output under it once opened
    function commandCard(v, stable, head, props) {
        const key = cardKey(stable);
        const opens = v.output != null;
        const shown = opens && isOpen(open, key);
        const lines = opens ? v.output.text.split("\n").length + v.output.hidden : 0;
        const label = opens
            ? opener(
                  "button",
                  { class: "cmd-head opens" },
                  key,
                  false,
                  head,
                  h("span", { class: "cmd-lines" }, `${lines} lines`),
                  chevron()
              )
            : h("div", { class: "cmd-head" }, head);
        return h(
            "div",
            props,
            label,
            v.note ? h("div", { class: "cmd-note" }, v.note) : null,
            shown ? outputNode(v.output, stable, { "data-chat-bang-output": v.type === "bang" ? true : null }) : null
        );
    }

    function youBody(v, stable) {
        switch (v.type) {
            case "bubble":
                return [chunkDivider(v.chunk), h("div", { class: "bubble", "data-chat-user": true }, v.text)];
            case "arc":
                return [
                    chunkDivider(v.chunk),
                    h(
                        "div",
                        { class: "sent", "data-chat-sent": true, "data-chat-from": "cockpit" },
                        h("div", { class: "sent-head" }, h("span", { class: "sent-header" }, v.note))
                    ),
                ];
            case "bang":
                return commandCard(
                    v,
                    stable,
                    [
                        h("span", { class: "cmd-bang", "aria-label": "bash" }, "!"),
                        h("span", { class: "cmd-text" }, v.command),
                    ],
                    {
                        class: v.error ? "cmd bang failed" : "cmd bang",
                        "data-chat-command": "bang",
                        "data-chat-bang": true,
                    }
                );
            case "btw":
                return h(
                    "div",
                    { class: "cmd btw", "data-chat-command": "btw" },
                    h(
                        "div",
                        { class: "cmd-head" },
                        h(
                            "span",
                            { class: "cmd-chip" },
                            h("span", { class: "cmd-name" }, "/btw"),
                            h("span", { class: "cmd-args" }, v.question)
                        )
                    ),
                    v.answer != null
                        ? markdown(v.answer, { "data-chat-btw-answer": true })
                        : h("div", { class: "cmd-note" }, `No side answer${v.failure ? ` · ${v.failure}` : ""}`)
                );
            default: {
                const chip = h(
                    "span",
                    { class: "cmd-chip" },
                    v.isSkill ? h("span", { class: "cmd-skill", "aria-hidden": "true" }, "✦") : null,
                    h("span", { class: "cmd-name" }, `/${v.name}`),
                    v.args ? h("span", { class: "cmd-args" }, v.args) : null
                );
                const kind = v.terminal ? "terminal" : v.isSkill ? "skill" : "command";
                return commandCard(v, stable, chip, { class: "cmd", "data-chat-command": kind });
            }
        }
    }

    function sentNode(v) {
        return h(
            "div",
            { class: "sent", "data-chat-sent": true, "data-chat-from": v.from },
            h(
                "div",
                { class: "sent-head" },
                h("span", { class: "sent-header" }, v.header),
                v.tab ? h("span", { class: "sent-tab", "data-chat-sent-tab": true }, v.tab) : null,
                h("span", { class: "sent-from" }, v.from === "run" ? "from the run" : "from the cockpit")
            ),
            v.markdown != null
                ? markdown(v.markdown)
                : v.lines.length
                  ? h(
                        "div",
                        { class: "sent-lines" },
                        v.lines.map((line) => h("div", null, line))
                    )
                  : null
        );
    }

    function markerNode(v) {
        if (v.type === "notice") {
            return h(
                "div",
                { class: "task-row", "data-chat-notice": true, "data-status": v.status || null },
                h("span", { class: "task-label" }, "Task"),
                h("span", { class: "task-text" }, v.text),
                v.status ? h("span", { class: v.ok ? "task-word" : "task-word warn" }, v.status) : null
            );
        }
        return [
            h(
                "div",
                { class: `divider ${v.variant}`, "data-chat-divider": v.variant },
                h("span", { class: "rule" }),
                h("span", { class: "pill" }, v.text),
                h("span", { class: "rule" })
            ),
            v.detail ? h("div", { class: "divider-detail" }, v.detail) : null,
        ];
    }

    function agentParts(v, stable) {
        return v.parts.map((part) => {
            if (part.type === "prose") {
                return markdown(part.text, { "data-chat-reply": true });
            }
            if (part.type === "line") {
                return h("div", { class: "part-line", "data-chat-part": part.kind }, part.text);
            }
            return workNode(part, stable);
        });
    }

    /**
     * The node of one item: a wrapper that is the body's direct child, holding what the item draws. stable is its key
     * (chatstepsmodel.js stableKeys); mode is the tail's (tailMode), "" for any item but the last.
     */
    function itemNode(item, stable, mode) {
        const v = itemView(item, mode);
        const body =
            v.kind === "you"
                ? youBody(v, stable)
                : v.kind === "sent"
                  ? sentNode(v)
                  : v.kind === "agent"
                    ? agentParts(v, stable)
                    : markerNode(v);
        return h("div", { class: `ci ci-${v.kind}`, "data-chat-item": v.kind }, body);
    }

    return { itemNode };
}
