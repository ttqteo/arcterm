// Pure logic of the agent menu and the History screen, with no DOM, so managemodel.test.js can cover it.

import { failReason, formatAge } from "./model.js";

/** The menu's lines for an agent: Sleep for one awake, Wake for one asleep. `asks`: it opens a step of its own first. */
export function menuItems(agent) {
    const asleep = agent?.state === "asleep";
    return [
        { key: "rename", label: "Rename", hint: "Changes the name on the computer too", asks: true },
        asleep
            ? { key: "wake", label: "Wake", busy: "Waking…", hint: "Resumes the session where it stopped" }
            : { key: "sleep", label: "Sleep", busy: "Putting to sleep…", hint: "Frees its memory; a message wakes it" },
        { key: "close", label: "Close", hint: "Closes its tab on the computer", asks: true, danger: true },
    ];
}

/** Why an act of the menu, or opening a past conversation, did not go through. */
export function manageNotice(status, body) {
    const said = (body?.reason ?? "").trim();
    if (status === 410) {
        return "Not done: it is no longer on this computer.";
    }
    const reason = failReason(status, status === 409 ? said : "");
    return `Not done: ${reason}${/[.!?]$/.test(reason) ? "" : "."}`;
}

/**
 * The tab, or past conversation, a hash names: {kind: "agent", tab}, {kind: "session", id}, {kind: "history"} or null,
 * with the machine it is on when that is another one than the page's (machinesmodel.js hashOf writes them).
 */
export function routeOf(hash) {
    const m = /^#(?:m\/([^/]+)\/)?(?:(history)|(agent|session)\/(.+))$/.exec(hash ?? "");
    if (!m) {
        return null;
    }
    try {
        const on = m[1] ? { machine: decodeURIComponent(m[1]) } : {};
        if (m[2]) {
            return { kind: "history", ...on };
        }
        const id = decodeURIComponent(m[4]);
        return m[3] === "agent" ? { kind: "agent", tab: id, ...on } : { kind: "session", id, ...on };
    } catch {
        return null;
    }
}

const DAY = 24 * 3600 * 1000;

/** The heading a conversation is listed under, by the day it was last used: Today, Yesterday, This week or Earlier. */
export function dayGroup(ts, now) {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    const days = Math.ceil((start.getTime() - ts) / DAY);
    if (days <= 0) {
        return "Today";
    }
    return days === 1 ? "Yesterday" : days < 7 ? "This week" : "Earlier";
}

/** The rows under their day headings, in the order they came. */
export function groupByDay(rows, now) {
    const groups = [];
    for (const row of rows) {
        const title = dayGroup(row.lastactive, now);
        if (groups.at(-1)?.title !== title) {
            groups.push({ title, rows: [] });
        }
        groups.at(-1).rows.push(row);
    }
    return groups;
}

/** The rows held with a page added: a conversation that moved up between two pages is listed once. */
export function addPage(rows, page) {
    const seen = new Set(rows.map((r) => r.id));
    return rows.concat((page?.sessions ?? []).filter((r) => r?.id && !seen.has(r.id)));
}

/** A conversation's line: its project and how long ago it was used, or that an agent has it open. */
export function sessionMeta(row, now) {
    const when = row.tab ? "open now" : row.lastactive > 0 ? `${formatAge(now - row.lastactive)} ago` : "";
    return [row.project, when].filter(Boolean).join(" · ");
}
