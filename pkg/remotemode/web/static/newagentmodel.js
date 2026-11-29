// Pure logic of the New agent sheet, with no DOM, so newagentmodel.test.js can cover it; phone.js draws from it.
// The wire shapes are GET /api/projects ({projects, models, quota}) and POST /api/agents/new
// ({tab, taken, reason} on 200, {error} or {error, reason} otherwise).

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** The longest goal arcterm takes, in UTF-8 bytes: it goes on the command line (jarvis.maxInlinePromptBytes). */
export const MAX_GOAL_BYTES = 16 * 1024;
/** Project rows shown before "Show N more". */
export const FOLDED_ROWS = 4;
/** After this many days a project's age reads as a date, not "N days ago". */
const AGE_DAYS_AS_WORDS = 7;

const isText = (v) => typeof v === "string";

/** The projects whose name contains the query, ignoring case and surrounding spaces, in the list's order. */
export function filterProjects(projects, query) {
    const list = projects ?? [];
    const q = (query ?? "").trim().toLowerCase();
    return q ? list.filter((p) => p.name.toLowerCase().includes(q)) : list;
}

/**
 * The project rows to draw and how many are folded away behind "Show N more". Folded, the first four show; a picked
 * project further down takes the fourth place (in list order), so the pick is never hidden.
 */
export function visibleProjects(list, pickedPath, expanded) {
    const all = list ?? [];
    if (expanded || all.length <= FOLDED_ROWS) {
        return { rows: all, more: 0 };
    }
    let rows = all.slice(0, FOLDED_ROWS);
    const picked = all.findIndex((p) => p.path === pickedPath);
    if (picked >= FOLDED_ROWS) {
        rows = [...all.slice(0, FOLDED_ROWS - 1), all[picked]];
    }
    return { rows, more: all.length - rows.length };
}

/** The pick to carry into `list`: the same project while it is there, else the first (newest), else "". */
export function keepPick(list, pickedPath) {
    const all = list ?? [];
    return all.some((p) => p.path === pickedPath) ? pickedPath : (all[0]?.path ?? "");
}

/** The model id arcterm saved for the project, only when the catalog lists it; "" means claude's own default. */
export function modelFor(project, models) {
    const id = project?.model ?? "";
    return id && (models ?? []).some((m) => m.id === id) ? id : "";
}

/** The line under the model buttons, naming the project's saved route; "" when it has none. */
export function modelCaption(project, models) {
    const id = modelFor(project, models);
    if (!id) {
        return "";
    }
    const label = models.find((m) => m.id === id)?.label ?? id;
    return `${project.name}'s saved route is ${label}.`;
}

// whole calendar days between two instants on the phone's own clock, so "yesterday" means the day before
function calendarDays(ts, now) {
    const a = new Date(ts);
    const b = new Date(now);
    const dayOf = (d) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
    return Math.round((dayOf(b) - dayOf(a)) / DAY);
}

/** A project's last-active time as "2 min ago", "3 hours ago", "yesterday", "3 days ago" or "Nov 2". */
export function projectAge(ts, now) {
    if (!Number.isFinite(ts) || ts <= 0) {
        return "";
    }
    const elapsed = now - ts;
    if (elapsed < MINUTE) {
        return "just now";
    }
    if (elapsed < HOUR) {
        return `${Math.floor(elapsed / MINUTE)} min ago`;
    }
    const days = calendarDays(ts, now);
    if (days <= 0) {
        const hours = Math.floor(elapsed / HOUR);
        return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
    }
    if (days === 1) {
        return "yesterday";
    }
    if (days < AGE_DAYS_AS_WORDS) {
        return `${days} days ago`;
    }
    const d = new Date(ts);
    const date = `${MONTHS[d.getMonth()]} ${d.getDate()}`;
    return d.getFullYear() === new Date(now).getFullYear() ? date : `${date}, ${d.getFullYear()}`;
}

/** Whether the goal is past what arcterm takes: MAX_GOAL_BYTES of UTF-8. */
export function goalTooLong(goal) {
    return new TextEncoder().encode(goal ?? "").length > MAX_GOAL_BYTES;
}

/**
 * Whether Start agent may be pressed: the project list is ready, a project is picked, the goal is not blank and fits,
 * nothing is in flight, and no agent was already created for this sheet (that one is opened, never doubled).
 */
export function canStart(sheet) {
    const goal = sheet.goal ?? "";
    return (
        sheet.kind === "ready" &&
        !!sheet.path &&
        goal.trim() !== "" &&
        !goalTooLong(goal) &&
        !sheet.starting &&
        !sheet.openTab
    );
}

const NOT_REACHABLE = "arcterm is not reachable. Try again.";
const LOGIN_EXPIRED = "The login expired. Reload the page, then try again.";
const CANNOT_START = "This arcterm cannot start agents from the phone.";
const STARTED_NOT_OPEN = "The agent started, but the phone could not open it yet";

const failed = (message) => ({ kind: "failed", tab: "", message });

/**
 * What POST /api/agents/new answered, as the sheet acts on it. `taken`: the phone has the agent, open its chat.
 * `open`: the agent exists but was not taken in time; offer Open this agent and never create a second. `failed`:
 * the sheet stays, the goal kept, with `message` as the reason. A null status is no answer, 0 a redirect to the login.
 */
export function startOutcome(status, body) {
    if (status == null) {
        return failed(NOT_REACHABLE);
    }
    if (status === 0) {
        return failed(LOGIN_EXPIRED);
    }
    if (status === 200) {
        const tab = isText(body?.tab) ? body.tab : "";
        if (!tab) {
            return failed("arcterm sent an answer this page did not understand. Try again.");
        }
        if (body.taken === true) {
            return { kind: "taken", tab, message: "" };
        }
        const reason = isText(body.reason) ? body.reason.trim() : "";
        return { kind: "open", tab, message: reason ? `${STARTED_NOT_OPEN}: ${reason}` : `${STARTED_NOT_OPEN}.` };
    }
    if (status === 501) {
        return failed(CANNOT_START);
    }
    const reason = isText(body?.reason) ? body.reason.trim() : "";
    if (reason) {
        return failed(reason);
    }
    const error = isText(body?.error) ? body.error.trim() : "";
    // a 500's error is the fixed word "not started": its reason is what says why
    return failed(error && status !== 500 ? error : `arcterm answered ${status}. Try again.`);
}

const NO_OPTIONS = { projects: [], models: [], quota: "" };

/**
 * What GET /api/projects answered, for the Project section: `ready` (draw the list), `empty` (no project yet) or
 * `failed` (the answer was not a 200 with the expected shape). `options` is the cleaned {projects, models, quota};
 * a project with no name or path and a model with no id are dropped.
 */
export function projectsState(status, body) {
    if (status !== 200 || !Array.isArray(body?.projects)) {
        return { kind: "failed", options: { ...NO_OPTIONS } };
    }
    const projects = body.projects
        .filter((p) => isText(p?.name) && p.name !== "" && isText(p.path) && p.path !== "")
        .map((p) => ({
            name: p.name,
            path: p.path,
            lastactive: Number.isFinite(p.lastactive) ? p.lastactive : 0,
            model: isText(p.model) ? p.model : "",
        }));
    const models = (Array.isArray(body.models) ? body.models : [])
        .filter((m) => isText(m?.id) && m.id !== "")
        .map((m) => ({ id: m.id, label: isText(m.label) && m.label !== "" ? m.label : m.id }));
    const quota = isText(body.quota) ? body.quota : "";
    return { kind: projects.length ? "ready" : "empty", options: { projects, models, quota } };
}
