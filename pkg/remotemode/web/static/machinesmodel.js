// Pure logic of the person's other machines on the phone page, with no DOM, so machinesmodel.test.js can cover it. "" is
// the machine the page runs on; another one is named by its tailnet name, and answers the same API behind /api/m/<name>.

const OS_WORDS = { darwin: "Mac", windows: "Windows", linux: "Linux" };

// a machine that did not answer is asked again this often, or at once by Try again
export const DOWN_RETRY_MS = 60 * 1000;

/** Where a machine's API is. */
export const apiOf = (machine) => (machine ? `/api/m/${encodeURIComponent(machine)}` : "/api");

/** The hash of a page of a machine: an agent's chat, a past conversation, or its History (no id). */
export function hashOf(machine, kind, id = "") {
    const at = machine ? `m/${encodeURIComponent(machine)}/` : "";
    return `#${at}${kind}${id ? `/${encodeURIComponent(id)}` : ""}`;
}

/**
 * What each machine is called on the page, as a Map from its name ("" for the page's own): its system, with the name
 * beside it when two run the same, or the name alone while the system is not known.
 */
export function machineTitles(machines) {
    const self = machines?.self ?? {};
    const all = [
        { key: "", name: self.name, os: self.os },
        ...(machines?.others ?? []).map((m) => ({ ...m, key: m.name })),
    ];
    const titles = new Map();
    for (const m of all) {
        const word = OS_WORDS[m.os];
        const shared = all.filter((x) => x.os === m.os).length > 1;
        titles.set(m.key, !word ? m.name || "This computer" : shared && m.name ? `${word} (${m.name})` : word);
    }
    return titles;
}

/** A machine's list with its name on every agent and question, so a press knows where to go. */
export function tagList(list, machine) {
    const tag = (x) => ({ ...x, machine });
    const row = (r) => ({ ...r, agent: tag(r.agent), ...(r.question ? { question: tag(r.question) } : {}) });
    return {
        ...list,
        questions: (list.questions ?? []).map(tag),
        orphans: (list.orphans ?? []).map(tag),
        agents: (list.agents ?? []).map(tag),
        projects: (list.projects ?? []).map((g) => ({
            ...g,
            rows: (g.rows ?? []).map(row),
            asleep: (g.asleep ?? []).map(row),
        })),
    };
}

/** The machines' lists as one, for what counts across all of them (the header, which rows are still listed). */
export function mergeLists(lists) {
    const all = (key) => lists.flatMap((l) => l?.[key] ?? []);
    return {
        questions: all("questions"),
        orphans: all("orphans"),
        shown: all("shown"),
        agents: all("agents"),
        projects: all("projects"),
        runs: all("runs"),
    };
}

/** What the page says of a machine that did not answer: the reason, but for one that is simply not there. */
export function downText(status, body) {
    if (status === 502 && body?.error === "failed" && body.reason) {
        return `Not reachable: ${body.reason}${/[.!?]$/.test(body.reason) ? "" : "."}`;
    }
    return "Not reachable. It may be asleep, or arcterm is closed there.";
}

/**
 * Whether to ask a machine now: not while it is being asked, and one that is down only now and then. A press forces it,
 * since what is on its way may be older than the press.
 */
export function dueToAsk(m, now, force = false) {
    return force || (!m.loading && (!m.down || now - m.askedAt >= DOWN_RETRY_MS));
}
