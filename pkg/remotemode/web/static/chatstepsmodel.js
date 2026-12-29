// Pure logic of how the phone's chat draws the desk's Chat items (chatItemsFor in projectors.js): the key each item
// keeps as pages come and go, what each item draws as plain data (itemView), the signature that says when its node
// must be drawn again, and which folds and cards are open. No DOM, so chatstepsmodel.test.js covers it; chatsteps.js
// draws from it.
//
// An item's view is built from the desk's own model: stepRows folds a run of calls on one file into one row, stepOf
// words a call, stepSummary and stretchTime word a stretch. Edits, reads and searches stay one line (no diff, no file
// contents), a command opens to its output, and the parts the phone has no card for are one line each.

import { duration } from "./chatmodel.js";
import { foldOf, stepRows, stepSummary, stretchTime } from "./projectors.js";

/** The most lines of a command's output the phone draws when it opens; the rest is a count. */
export const OUTPUT_LINES = 40;

const SENT_TAB_CHARS = 8;
const WORKING = "working";
const PERMISSION = "permission";

// ---- keys -----------------------------------------------------------------------------------------------------

// "you:3.ran0" is kind "you", entry 3 and the rest ".ran0"
const DESK_KEY = /^(\w+):(\d+)(.*)$/;

// Two 32-bit hashes of the text (FNV-1a, and a multiply-xorshift one), 64 bits in base 36: a short stand-in for a long
// string. A clash of two keys is told apart by stableKeys; a clash of two signatures of one item is one in 2^64.
function hash(text) {
    let a = 0x811c9dc5;
    let b = 0x9747b28c;
    for (let i = 0; i < text.length; i++) {
        const c = text.charCodeAt(i);
        a = Math.imul(a ^ c, 0x01000193) >>> 0;
        b = Math.imul(b ^ c, 0x5bd1e995) >>> 0;
        b ^= b >>> 15;
    }
    return a.toString(36) + b.toString(36);
}

// what an entry holds that does not change as the transcript grows
function fingerprint(e) {
    switch (e.kind) {
        case "action":
            return [e.verb, e.target, e.path ?? "", e.startedAt ?? 0];
        case "command":
            return [e.name, e.args ?? ""];
        case "compaction":
            return [e.trigger ?? "", e.preTokens ?? 0, e.postTokens ?? 0];
        case "notification":
            return [e.summary, e.status ?? ""];
        case "interrupted":
            return [e.dropped ?? ""];
        case "message":
        case "user":
            return [e.text];
        default:
            return [];
    }
}

// the id a record carries: its uuid (a prompt, a reply), else the tool-use id the entry names (a subagent call, the
// notice of its end), else a hash of what it holds
function recordId(entry) {
    if (typeof entry.uuid === "string" && entry.uuid !== "") {
        return entry.uuid;
    }
    const toolUseId = entry.subagent?.toolUseId ?? entry.toolUseId;
    if (typeof toolUseId === "string" && toolUseId !== "") {
        return `t-${toolUseId}`;
    }
    return `s-${hash(JSON.stringify([entry.kind, ...fingerprint(entry)]))}`;
}

/**
 * A key for each item that does not depend on where the item sits. The desk's item keys are `kind:entryIndex`, which
 * shift when an older page lands in front or the cap trims the oldest lines; this one names the item's first entry by
 * its record uuid, else its tool-use id, else a hash of its content. What follows the index in the desk's key (the
 * `.ran0` of a `!` command that ran asleep) stays, so it and the message it rode do not share a key. An identical
 * item further down gets `#2`, `#3`, so two never share open state.
 */
export function stableKeys(items, entries) {
    const seen = new Map();
    return items.map((item) => {
        const m = DESK_KEY.exec(item.key);
        const entry = m ? entries?.[Number(m[2])] : undefined;
        const base = `${m ? m[1] : item.kind}:${entry ? recordId(entry) : item.key}${m ? m[3] : ""}`;
        const n = (seen.get(base) ?? 0) + 1;
        seen.set(base, n);
        return n === 1 ? base : `${base}#${n}`;
    });
}

// ---- what is open ---------------------------------------------------------------------------------------------

/** The key of the fold of part `part` of an item. */
export const foldKey = (stable, part) => `${stable}#${part}`;
/** The key of the step row that starts at `start` in the stretch that is part `part` of an item. */
export const stepKey = (stable, part, start) => `${stable}#${part}.${start}`;
/** The key of an item's one card (the `!` command's output). */
export const cardKey = (stable) => `${stable}#card`;

/** Whether a fold, step or card is open: what the reader toggled, else `fallback`. `open` is a Map of key to boolean. */
export function isOpen(open, key, fallback = false) {
    return open.has(key) ? open.get(key) : fallback;
}

// ---- the tail of the chat -------------------------------------------------------------------------------------

/**
 * What the agent's state does to the last item: "live" while the agent works and the turn ends in a stretch of
 * tools (the stretch is open and its last call, with no result yet, runs), "permission" while it waits on approval
 * of that last call (the card shows the call in full, so the stretch leaves it out), else "".
 */
export function tailMode(items, state) {
    if (state !== WORKING && state !== PERMISSION) {
        return "";
    }
    const part = items[items.length - 1]?.parts?.at(-1);
    if (part?.kind !== "work") {
        return "";
    }
    if (state === WORKING) {
        return "live";
    }
    return part.work.actions.at(-1)?.outcome == null ? PERMISSION : "";
}

/** The call still running in a live tail: the last one, with no result yet; else null. */
export function liveAction(items, mode) {
    if (mode !== "live") {
        return null;
    }
    const action = items[items.length - 1]?.parts?.at(-1)?.work?.actions?.at(-1);
    return action != null && action.outcome == null ? action : null;
}

// ---- views ----------------------------------------------------------------------------------------------------

/** "860", "9.9k", "148k", "1.3M": a token count as the desk reads it. */
export function shortCount(n) {
    if (n >= 1_000_000) {
        return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
    }
    if (n >= 10_000) {
        return `${Math.round(n / 1_000)}k`;
    }
    if (n >= 1_000) {
        return `${(n / 1_000).toFixed(1).replace(/\.0$/, "")}k`;
    }
    return String(n);
}

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const chosen = (question) => (question?.picked ?? []).join(", ") || question?.typed || "";
const shortTab = (tab) => String(tab ?? "").slice(0, SENT_TAB_CHARS);

/**
 * One line for an agent part that has no card on the phone, naming its kind and what it holds, or null for a part
 * that draws nothing (a question still waiting, which the ask card under the chat answers).
 */
export function partLine(part) {
    const text = lineText(part);
    return text == null ? null : { kind: part.kind, text };
}

function lineText(part) {
    switch (part.kind) {
        case "verdict": {
            const v = part.verdict;
            const n = v.findings?.length ?? 0;
            return `${v.kind === "plan" ? "Plan" : "Code"} review · ${v.pass ? "passed" : n > 0 ? plural(n, "finding") : "did not pass"}`;
        }
        case "handoff":
            return `Handoff · ${chosen(part.question) || "waiting for your choice"}`;
        case "runstart":
            return part.anchor.kind === "started"
                ? `Started run ${part.anchor.runId}`
                : `Queued run ${part.anchor.entryId}`;
        case "councilstart": {
            const a = part.anchor;
            if (a.kind === "notrun") {
                return `Council not run · ${a.reason}`;
            }
            return `${a.kind === "started" ? "Started" : "Queued"} council ${a.councilId}`;
        }
        case "boarddraw":
            return `Drawing board ${part.board}`;
        case "agentsend": {
            const { tab, failed } = part.send;
            return failed ? `Send to agent ${shortTab(tab)} failed · ${failed}` : `Sent to agent ${shortTab(tab)}`;
        }
        case "agentanswer":
            return `Answer from agent ${shortTab(part.answer.tab)}`;
        case "docreview":
            return `Doc review · ${chosen(part.question) || "waiting for you"}`;
        case "ask": {
            if (!part.ended) {
                return null;
            }
            const q = part.questions[0];
            return `Asked · ${q?.header || q?.question || "a question"} · ${chosen(q) || "no answer"}`;
        }
        default:
            return null;
    }
}

// output cut to a screenful: the text, and how many lines were left out; null for none
function cut(text) {
    const t = (text ?? "").trimEnd();
    if (t.trim() === "") {
        return null;
    }
    const lines = t.split("\n");
    return lines.length > OUTPUT_LINES
        ? { text: lines.slice(0, OUTPUT_LINES).join("\n"), hidden: lines.length - OUTPUT_LINES }
        : { text: t, hidden: 0 };
}

const outputOf = (shell) => cut([shell?.output, shell?.error].filter((s) => s?.trim()).join("\n"));

const baseName = (path) => path.split(/[\\/]/).pop() || path;

// what a step's chips name: a file by its name, the rest as written
function targetOf(step) {
    const text = step.chips.map((c) => (c.kind === "file" ? baseName(c.path) : c.text)).join(", ");
    return step.more > 0 ? `${text} +${step.more}` : text;
}

const ROW_KIND = {
    ran: "command",
    spawned: "subagent",
    edited: "edit",
    wrote: "edit",
    read: "read",
    grep: "search",
    glob: "search",
    webfetch: "search",
    websearch: "search",
};

function kindOf(action) {
    if (action.verb === "spawned" && action.subagent != null) {
        return "subagent";
    }
    return (
        ROW_KIND[action.verb] ??
        (action.detail?.kind === "bash" ? "command" : action.detail?.kind === "edit" ? "edit" : "other")
    );
}

// a row's mark: failed or blocked, passed, still waiting on a result (only in the live stretch), or settled: the desk's
// rule for a call with no outcome in a stretch that no longer grows (a pi read or grep has none, a call an interrupt
// cut off has none), which is neither running nor passed
function markOf(actions, live) {
    if (actions.some((a) => a.outcome === "fail" || a.outcome === "blocked")) {
        return "fail";
    }
    if (actions.every((a) => a.outcome === "ok")) {
        return "ok";
    }
    return live ? "pending" : "settled";
}

// one line of a stretch: the desk's step (stepOf, or foldOf for a run of calls on one file), plus what the phone
// adds to it: a command's output (the only thing that opens), a subagent's type and description
function rowView({ start, actions }, live) {
    const first = actions[0];
    const fold = foldOf(actions, live);
    const { step } = fold;
    const kind = kindOf(first);
    const detail = first.detail;
    const total = actions.reduce((n, a) => n + (a.durationMs ?? 0), 0);
    let tail = null;
    if (!step.running) {
        if (fold.edits != null) {
            tail = { kind: "edits", adds: fold.edits.adds, dels: fold.edits.dels };
        } else if (kind !== "subagent" && (step.meta ?? "") !== "") {
            tail = { kind: "text", text: step.meta };
        } else if (kind !== "subagent" && total > 0) {
            tail = { kind: "text", text: duration(total) };
        }
    }
    const opens = kind === "command" && actions.length === 1 && detail?.kind === "bash";
    const command =
        opens && detail.command?.trim() && detail.command.trim() !== step.chips[0]?.text ? detail.command : null;
    const flying = step.running ? actions.find((a) => a.outcome == null) : null;
    return {
        start,
        count: actions.length,
        kind,
        verb: step.verb,
        target: targetOf(step),
        // a command's own text is code; a file's name, a description and the rest are words
        code: step.chips[0]?.kind === "command",
        // the desk brightens what a row names, and keeps a description and a command one shade down
        soft: step.chips[0]?.kind === "command" || step.chips[0]?.kind === "description",
        mark: markOf(actions, live),
        running: step.running,
        startedAt: flying?.startedAt ?? null,
        tail,
        output: opens ? cut(detail.output) : null,
        command: opens ? command : null,
        subagent:
            kind === "subagent"
                ? { type: first.subagent.subagentType ?? "", description: first.subagent.description ?? "" }
                : null,
    };
}

// a stretch of tools: the desk's folded line (stepSummary, stretchTime) over one row per step. `live`: the agent works
// and this is the turn's last stretch; `leftOut`: its last call is the one the permission card shows.
function workView(work, { live, leftOut }) {
    const actions = leftOut ? work.actions.slice(0, -1) : work.actions;
    if (actions.length === 0) {
        return null;
    }
    const summary = stepSummary(actions, live);
    const ms = leftOut ? actions.reduce((n, a) => n + (a.durationMs ?? 0), 0) : work.durationMs;
    return {
        type: "work",
        live,
        // one call that can no longer grow is its row alone, as the desk draws it
        single: actions.length === 1 && !live,
        fold: {
            text: summary.text,
            more: summary.running ? summary.more : 0,
            edits: summary.running ? null : summary.edits,
            time: ms > 0 ? stretchTime(ms, summary.running) : "",
        },
        rows: stepRows(actions).map((row) => rowView(row, live)),
    };
}

function agentView(item, mode) {
    const last = item.parts.length - 1;
    const parts = [];
    item.parts.forEach((part, p) => {
        if (part.kind === "prose") {
            parts.push({ type: "prose", text: part.text });
        } else if (part.kind === "work") {
            const tail = p === last;
            const view = workView(part.work, { live: tail && mode === "live", leftOut: tail && mode === PERMISSION });
            if (view != null) {
                // the part's place in the item keys its fold, so a part left out does not move the others
                parts.push({ ...view, part: p });
            }
        } else {
            const line = partLine(part);
            if (line != null) {
                parts.push({ type: "line", ...line });
            }
        }
    });
    return { kind: "agent", parts };
}

const btwQuestion = (command) => command.replace(/^\/btw\s*/, "");

function youView(item) {
    if (item.text != null) {
        const chunk = item.chunk ?? null;
        if (item.switchNote && chunk != null) {
            return { kind: "you", type: "arc", chunk, note: `Moved to chunk ${chunk.n} · sent by arcterm` };
        }
        return { kind: "you", type: "bubble", text: item.text, chunk };
    }
    const command = item.command;
    if (item.btw != null) {
        return {
            kind: "you",
            type: "btw",
            question: btwQuestion(command),
            answer: "answer" in item.btw ? item.btw.answer : null,
            failure: "failure" in item.btw ? item.btw.failure : null,
        };
    }
    if (command.startsWith("! ")) {
        return {
            kind: "you",
            type: "bang",
            command: command.slice(2),
            output: outputOf(item.shell),
            error: (item.shell?.error ?? "") !== "",
            note: item.asleep ?? item.lost ?? null,
        };
    }
    const slash = item.slash ?? { name: command.replace(/^\//, ""), args: "", isSkill: false };
    return {
        kind: "you",
        type: "command",
        name: slash.name,
        args: slash.args,
        isSkill: slash.isSkill,
        terminal: item.terminal === true,
        // a panel Claude Code drew on its own screen printed nothing the phone could show
        output: item.terminal === true ? null : outputOf(item.shell),
    };
}

// a message arcterm typed: who sent it, its fields as lines, or its markdown; a pair's relay as one line per message
function relayLines(relay) {
    if (relay.kind === "relay") {
        return relay.messages.map((m) => `${m.name || m.from}: ${(m.text || m.raw || "").split("\n")[0]}`);
    }
    if (relay.kind === "judgeBrief") {
        return [`Judge brief for ${relay.workerName}`];
    }
    return relay.commands ?? [];
}

function sentView(item) {
    return {
        kind: "sent",
        from: item.from,
        header: item.header,
        lines: item.relay != null ? relayLines(item.relay) : (item.lines ?? []),
        markdown: item.markdown ?? null,
        tab: item.tabId != null ? shortTab(item.tabId) : null,
    };
}

function markerView(marker) {
    switch (marker.kind) {
        case "compaction": {
            const tokens =
                marker.preTokens != null && marker.postTokens != null
                    ? `${shortCount(marker.preTokens)} → ${shortCount(marker.postTokens)} tokens`
                    : "";
            const text = ["Compacted", tokens, marker.trigger].filter(Boolean).join(" · ");
            return { kind: "marker", type: "divider", variant: "compaction", text };
        }
        case "interrupted": {
            const notSent = marker.dropped != null;
            return {
                kind: "marker",
                type: "divider",
                variant: "interrupted",
                text: notSent ? "Not sent" : "Interrupted",
                ...(notSent && marker.dropped !== "" ? { detail: marker.dropped } : {}),
            };
        }
        case "notification": {
            const status = marker.status ?? "";
            return {
                kind: "marker",
                type: "notice",
                text: (marker.summary ?? "").split("\n")[0] || "Subagent finished",
                status,
                ok: status === "" || status === "completed",
            };
        }
        default:
            // a marker kind this page does not draw
            return { kind: "marker", type: "none" };
    }
}

function build(item, mode) {
    switch (item.kind) {
        case "you":
            return youView(item);
        case "sent":
            return sentView(item);
        case "agent":
            return agentView(item, mode);
        default:
            return markerView(item.item);
    }
}

// the views and the hash of each, by item then mode: an item is projected again only when the lines change, so a
// draw that only toggles a fold reads them back
const built = new WeakMap();

function viewOf(item, mode) {
    let byMode = built.get(item);
    if (byMode == null) {
        byMode = new Map();
        built.set(item, byMode);
    }
    let entry = byMode.get(mode);
    if (entry == null) {
        const view = build(item, mode);
        entry = { view, hash: hash(JSON.stringify(view)) };
        byMode.set(mode, entry);
    }
    return entry;
}

/**
 * What an item draws, as plain data. `mode` is the tail's (tailMode) and applies to the last item only.
 */
export function itemView(item, mode = "") {
    return viewOf(item, mode).view;
}

/** Whether a view draws nothing: a marker this page does not draw, or an item whose only content the permission card holds. */
export function isBlank(view) {
    return (view.kind === "marker" && view.type === "none") || (view.kind === "agent" && view.parts.length === 0);
}

// the open state of everything in a view that opens, as one string, defaults included
function openBits(view, stable, open) {
    const bits = [];
    if (view.kind === "you" && view.output != null) {
        // a `!` command's, or a slash command's, printed output
        bits.push(isOpen(open, cardKey(stable)) ? 1 : 0);
    } else if (view.kind === "agent") {
        for (const part of view.parts) {
            if (part.type !== "work") {
                continue;
            }
            if (!part.single) {
                bits.push(isOpen(open, foldKey(stable, part.part), part.live) ? 1 : 0);
            }
            for (const row of part.rows) {
                if (row.output != null) {
                    bits.push(isOpen(open, stepKey(stable, part.part, row.start)) ? 1 : 0);
                }
            }
        }
    }
    return bits.join("");
}

/**
 * What decides whether an item's node is drawn again: a hash of everything its view holds, which of its folds and
 * cards are open, and the tail's mode. Two draws of an item with an equal signature leave its node alone.
 */
export function itemSignature(item, stable, mode, open) {
    const { view, hash: held } = viewOf(item, mode);
    return `${held}|${openBits(view, stable, open)}|${mode}`;
}
