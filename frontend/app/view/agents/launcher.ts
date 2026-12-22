// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Pure view-model logic for the New launcher, the one dialog that starts an agent, a terminal, a run or a tool
// (docs/superpowers/specs/2026-10-08-new-launcher-design.md, docs/superpowers/specs/2026-10-13-terminals-and-tools-design.md,
// docs/superpowers/specs/2026-12-01-new-agent-slim-design.md): the Start rows and their Alt digits, the words the dialog
// shows for a pick, the project chips and their filter, and what a key does where focus is. No React, no Wave runtime
// imports.

import { councilProjectKey, type CouncilView } from "./councilmodel";
import { isRuntimeOffered, runtimeLaunchLabel, type Runtime } from "./launch";
import { SHAPE_CARDS, type RunShape } from "./runconfig";

// Which part of the Start list is picked, and which door opened the dialog: a door picks its own part.
export type LauncherKind = "agent" | "run" | "tool" | "council";
export type StartRowId = Runtime | RunShape | "tool" | "council";

export interface StartRow {
    id: StartRowId;
    kind: LauncherKind;
    name: string;
    // a run row's shape description, the Tool row's examples and the Council row's line; agent rows have none
    desc: string | null;
    key: string;
}

const AGENT_ROWS: { id: Runtime; name: string }[] = [
    { id: "claude", name: "Claude Code" },
    { id: "codex", name: "Codex" },
    { id: "opencode", name: "OpenCode" },
    { id: "pi", name: "Pi" },
    { id: "agy", name: "Antigravity" },
    { id: "terminal", name: "Terminal" },
];

const RUN_ROWS: { id: RunShape; name: string }[] = [
    { id: "quick", name: "Quick run" },
    { id: "orchestrator", name: "Orchestrate" },
];

// The one Tool row: it picks a tool from a list of its own, so there is a single row however many tools there are
const TOOL_ROW: Omit<StartRow, "key"> = { id: "tool", kind: "tool", name: "Tool", desc: "lazygit, yazi, btop…" };

// The Council row opens a council's Setup in the picked project, where it is written and started: the one place to start
// a council by hand besides the palette's New council… (a council costs several million tokens, so no key starts one)
const COUNCIL_ROW: Omit<StartRow, "key"> = {
    id: "council",
    kind: "council",
    name: "Council",
    desc: "a panel of models reviews or brainstorms",
};

// An uninstalled runtime stays hidden, so the digits follow the visible rows (spec D2). The Tool and Council rows are
// last, so they never move another row's digit. With every runtime installed there are ten rows: the tenth (Council)
// has no digit and is picked with the arrows or a click.
export function startRows(harnesses: { runtime: string; installed?: boolean }[]): StartRow[] {
    const agents: Omit<StartRow, "key">[] = AGENT_ROWS.filter((r) => isRuntimeOffered(r.id, harnesses)).map((r) => ({
        id: r.id,
        kind: "agent",
        name: r.name,
        desc: null,
    }));
    const runs: Omit<StartRow, "key">[] = RUN_ROWS.map((r) => ({
        id: r.id,
        kind: "run",
        name: r.name,
        desc: SHAPE_CARDS.find((c) => c.id === r.id)?.desc ?? null,
    }));
    return [...agents, ...runs, TOOL_ROW, COUNCIL_ROW].map((r, i) => ({ ...r, key: digitKey(i) }));
}

function digitKey(i: number): string {
    return i < 9 ? String(i + 1) : "";
}

// The agent row on show: the remembered runtime while it is still offered, else the first agent row.
export function agentRuntime(rows: StartRow[], remembered: Runtime | null): Runtime {
    const offered = rows.filter((r) => r.kind === "agent").map((r) => r.id as Runtime);
    if (remembered != null && offered.includes(remembered)) {
        return remembered;
    }
    return offered[0] ?? "terminal";
}

export function selectedRowId(kind: LauncherKind, runtime: Runtime, shape: RunShape): StartRowId {
    return kind === "tool" || kind === "council" ? kind : kind === "run" ? shape : runtime;
}

export function launcherTitle(kind: LauncherKind): string {
    return kind === "tool"
        ? "Open a tool"
        : kind === "run"
          ? "New run"
          : kind === "council"
            ? "New council"
            : "New agent";
}

// The primary button. A tool names the one picked ("Open lazygit"); it has no session to resume.
export function primaryLabel(kind: LauncherKind, runtime: Runtime, resuming = false, toolName = ""): string {
    if (kind === "tool") {
        return toolName ? `Open ${toolName}` : "Open a tool";
    }
    if (kind === "run") {
        return "Start run";
    }
    if (kind === "council") {
        return "Set up council";
    }
    return resuming ? "Resume agent" : runtimeLaunchLabel(runtime);
}

export interface FooterInput {
    kind: LauncherKind;
    shape: RunShape;
    // null is auto: the lead (or a plan file) sets the width
    parallelism: number | null;
    // for a tool, the folder it opens in (toolFolder)
    project: { name: string; path: string } | null;
    // "on main", "worktree on main-agent", or "" while the branch is unknown
    branchNote: string;
    // a run's launchBlocker or a tool's toolBlocker; always null for an agent
    blocker: string | null;
    // the Claude account a claude launch runs on (launchAccountName); "" or left out names none
    account?: string;
}

export interface FooterLine {
    lead: string;
    strong: string;
    tail: string;
    blocked: boolean;
}

// The footer's one line: what is missing when something is, else what the launch will do. An agent's names only the
// Claude account, new session or resumed alike: the columns above already show the project and the session.
export function footerLine(input: FooterInput): FooterLine {
    if (input.project == null) {
        return { lead: "Pick a project", strong: "", tail: "", blocked: true };
    }
    if (input.blocker != null) {
        return { lead: input.blocker, strong: "", tail: "", blocked: true };
    }
    if (input.kind === "agent") {
        return { lead: input.account ? `Claude: ${input.account}` : "", strong: "", tail: "", blocked: false };
    }
    if (input.kind === "tool") {
        return {
            lead: "Opens in ",
            strong: input.project.path,
            tail: input.branchNote ? ` · ${input.branchNote}` : "",
            blocked: false,
        };
    }
    if (input.kind === "council") {
        return { lead: "Sets up a council in ", strong: input.project.name, tail: "", blocked: false };
    }
    if (input.shape === "quick") {
        return { lead: "Quick run in ", strong: input.project.name, tail: "", blocked: false };
    }
    return {
        lead: `Orchestrator × ${input.parallelism ?? "auto"} in `,
        strong: input.project.name,
        tail: "",
        blocked: false,
    };
}

// The line above the card's button row (spec section 5): the one thing the launch has to say, since the button row has
// no room beside the model label. `kind` names which, for the scenarios and for the card's `data-launcher-footer`. A busy
// machine is not here: its short words stand in the button row, beside the button (launchercard.tsx).
export interface StatusLine {
    tone: "error" | "warning";
    kind: "error" | "ram";
    text: string;
    title?: string;
}

// The first of: an error; the low-memory line. null when there is none, so the card draws no line.
export function statusLine(input: { error: string | null; ram: string | null }): StatusLine | null {
    if (input.error) {
        return { tone: "error", kind: "error", text: input.error };
    }
    if (input.ram) {
        return { tone: "warning", kind: "ram", text: input.ram };
    }
    return null;
}

// The Project chips show at most the nine projects a digit picks, last used first: more would wrap past three rows. The
// rest are a search away (the "+N more" chip, or /).
export const CHIP_PROJECTS = 9;

// A project is in use, and keeps its chip, when it was launched into within this window, holds an awake agent, is the
// pick, or is one of the CHIP_FLOOR last used: the floor keeps the dialog from opening bare after a week away.
export const CHIP_RECENT_MS = 7 * 24 * 60 * 60 * 1000;
export const CHIP_FLOOR = 3;

export interface ChipUse {
    times: Record<string, number>; // last use per project name, ms
    live: ReadonlyMap<string, number>; // awake agents per project name
    now: number;
}

// The chips on show and how many the search holds besides. A filter shows every match. With none, the projects in use
// (above), last used first, up to nine, plus the picked project when it is older than those (a search picked it, or the
// Agent surface's focus did), so the pick is always on screen; that chip has no digit. Without `use` every project
// counts as in use.
export function projectChips<T extends { name: string }>(
    visible: T[],
    picked: string,
    filter: string,
    use?: ChipUse
): { shown: T[]; more: number } {
    if (filter.trim() !== "") {
        return { shown: visible, more: 0 };
    }
    const inUse = (p: T, i: number) =>
        use == null ||
        i < CHIP_FLOOR ||
        p.name === picked ||
        (use.live.get(p.name) ?? 0) > 0 ||
        use.now - (use.times[p.name] ?? -Infinity) <= CHIP_RECENT_MS;
    const candidates = visible.filter(inUse);
    const shown = candidates.slice(0, CHIP_PROJECTS);
    const older = candidates.slice(CHIP_PROJECTS).find((p) => p.name === picked);
    if (older != null) {
        shown.push(older);
    }
    return { shown, more: visible.length - shown.length };
}

// How many awake agents each project holds, for the count on its chip: one project name per agent.
export function liveCounts(projects: readonly string[]): Map<string, number> {
    const counts = new Map<string, number>();
    for (const name of projects) {
        if (name !== "") {
            counts.set(name, (counts.get(name) ?? 0) + 1);
        }
    }
    return counts;
}

// A project matches by its key or by the label its chip shows.
export function filterProjects<T extends { name: string; label?: string }>(rows: T[], query: string): T[] {
    const q = query.trim().toLowerCase();
    return q === ""
        ? rows
        : rows.filter((r) => r.name.toLowerCase().includes(q) || (r.label ?? "").toLowerCase().includes(q));
}

// The project a filter leaves selected: the current one while it still matches, else the first match. With no match
// the selection stays, so clearing the filter finds it where it was.
export function projectAfterFilter(matches: { name: string }[], current: string): string {
    if (matches.some((m) => m.name === current)) {
        return current;
    }
    return matches[0]?.name ?? current;
}

// The picked project, else the first in recent-first order; null only when no project is registered.
export function selectedProject<T extends { name: string }>(rows: T[], picked: string): T | null {
    return rows.find((r) => r.name === picked) ?? rows[0] ?? null;
}

// The project a New opened without one of its own starts on, from what the cockpit shows: the project whose Overview is
// in the centre (`overviewProject`, "" when the centre shows none), else the one the app bar's project switcher narrows
// the cockpit to (`filterProject`, "" for All projects), else the focused agent's or terminal's, the first of them that
// is a registered project. Clicking a folder opens its Overview without moving the focus, and the switcher hides agents
// without moving it either, so the focused agent may well sit in another project. null leaves the dialog's own pick (the
// last made in it, else the latest launch).
export function focusLaunchProject(
    focusedProject: string,
    projectNames: readonly string[],
    overviewProject = "",
    filterProject = ""
): string | null {
    for (const name of [overviewProject, filterProject, focusedProject]) {
        if (name !== "" && projectNames.includes(name)) {
            return name;
        }
    }
    return null;
}

// The project a council in the centre is about, as focusLaunchProject's `overviewProject`: Setup's project while Setup
// shows, else the shown council's, by the name of the registered row whose root it is; "" when none is.
export function councilCentreProject(
    view: CouncilView,
    setupProject: string | null,
    councilProject: string | null | undefined,
    rows: readonly { name: string; path: string }[]
): string {
    const path = view === "setup" ? setupProject : councilProject;
    if (!path) {
        return "";
    }
    const key = councilProjectKey(path);
    return rows.find((r) => r.path !== "" && councilProjectKey(r.path) === key)?.name ?? "";
}

// No folder: the Project column's last row, which starts an agent, a terminal or a tool outside any project, in an empty
// folder of its own (~/.arc/no-folder, which wavesrv creates and marks trusted for Claude Code: jarvis.EnsureNoFolder).
// It replaced Home, the home folder, where Claude Code asked to be trusted on every launch. It is a pick key, not a
// registered project, and never the default: selectedProject only falls back to registered rows, so a launch lands
// there only when it was picked. HOME_NAME stays the project name its tabs are filed under, which the tree and the
// office key on; NO_FOLDER_LABEL is what the row reads.
export const HOME_PICK = "~";
export const HOME_NAME = "Home";
export const NO_FOLDER_LABEL = "No folder";

// Only an agent row that is safe outside a project starts there, and only once the No folder path is known. A tool is a
// plain terminal, so it is safe anywhere: No folder is offered to every tool.
export function homeOffered(kind: LauncherKind, runtime: Runtime, noFolderPath: string): boolean {
    if (kind === "tool") {
        return noFolderPath !== "";
    }
    return kind === "agent" && (runtime === "claude" || runtime === "terminal") && noFolderPath !== "";
}

// The tool on show: the remembered one while it is still listed, else the first; null only for an empty list.
export function pickedTool<T extends { id: string }>(tools: T[], remembered: string | null): T | null {
    return tools.find((t) => t.id === remembered) ?? tools[0] ?? null;
}

// The folder a picked tool opens in: a pinned app's own folder (its dir) whatever is picked, Home for a tool that lives
// there (its "opens in"), else the picked project, which is No folder when No folder was picked. An agent's own folder is not on
// offer here: nothing is in focus to name one.
export function toolFolder(
    tool: Pick<ToolStatus, "opensin" | "dir"> | null,
    picked: { name: string; path: string } | null,
    homePath: string
): { name: string; path: string } | null {
    const dir = tool?.dir?.trim();
    if (dir) {
        const name =
            dir
                .replace(/[\\/]+$/, "")
                .split(/[\\/]/)
                .pop() || dir;
        return { name, path: dir };
    }
    if (tool?.opensin === "home") {
        return homePath !== "" ? { name: HOME_NAME, path: homePath } : null;
    }
    return picked;
}

// The word at the right of a Tool list row: the tool's category, or what is missing. "Yours" is arctools.CategoryYours.
export function toolRowNote(tool: Pick<ToolStatus, "category" | "found">): string {
    if (tool.found) {
        return tool.category;
    }
    return tool.category === "Yours" ? "not on PATH" : "not installed";
}

// What stops a tool from opening: its list not read yet (or not readable), then a command that is not on PATH, which
// would only print "command not found" in a terminal (toolsmodel openToolRefusal says the same in the pickers).
export function toolBlocker(
    tool: Pick<ToolStatus, "name" | "found"> | null,
    load: "loading" | "error" | "ready"
): string | null {
    if (tool == null) {
        return load === "error"
            ? "Could not read the tool list"
            : load === "loading"
              ? "Reading the tool list…"
              : "No tool to open";
    }
    return tool.found ? null : `${tool.name} is not on PATH`;
}

// The About card's second line: where the tool runs from here, and for one that is not on PATH where to put that right.
// A pinned app runs in its own folder, so the project column picks nothing for it.
export function toolAboutLine(tool: Pick<ToolStatus, "opensin" | "found" | "dir" | "url">, atHome: boolean): string {
    let where = "Runs in the project's root.";
    if (tool.dir?.trim()) {
        where = tool.url
            ? "Runs in its own folder, whatever project is picked, and shows its page once it answers."
            : "Runs in its own folder, whatever project is picked.";
    } else if (tool.opensin === "home") {
        where = "Runs in your home folder.";
    } else if (atHome) {
        where = "Runs in No folder, an empty folder of its own.";
    } else if (tool.opensin !== "root") {
        where = `${where} To open it in an agent's worktree, use Tool on that agent.`;
    }
    return tool.found ? where : `${where} Not found on PATH: Setup → Tools can install it or fix its command.`;
}

// The Project column's pick keys, top to bottom: the filtered projects, then No folder while it is offered and its name
// matches the filter. Digits and arrows walk this list.
export function projectColumnPicks(visible: { name: string }[], homeShown: boolean, query: string): string[] {
    const q = query.trim().toLowerCase();
    const home = homeShown && (q === "" || NO_FOLDER_LABEL.toLowerCase().includes(q));
    return [...visible.map((p) => p.name), ...(home ? [HOME_PICK] : [])];
}

// Arrow movement over a column. It wraps: a list this short has no scrollbar to say an end was reached.
export function stepIndex(count: number, current: number, delta: 1 | -1): number {
    if (count === 0) {
        return -1;
    }
    if (current < 0) {
        return delta > 0 ? 0 : count - 1;
    }
    return (current + delta + count) % count;
}

export interface LauncherDraft {
    task: string;
    goal: string;
    planPath: string;
    prototype: string;
    // how many attachments sit in the Task box
    attachments: number;
}

// Whether an open says "draft restored" (spec "Open, close and draft"): a close kept a task, a goal, a plan path, a
// prototype or an image, whichever pick the dialog opens on. Clear empties all five.
export function draftShown(draft: LauncherDraft): boolean {
    return (
        [draft.task, draft.goal, draft.planPath, draft.prototype].some((v) => v.trim() !== "") || draft.attachments > 0
    );
}

// "project" is the project chips. "resume" is the resume step's session list: it takes its own digits and arrows
// (launcherresumelist), so only Enter and a letter are the dialog's. "tools" is the Tool list (launchertoolfields),
// picked by letters. "task" is the pick's Task or Goal box at the top, where the dialog opens; any other textarea is
// "textarea".
export type FocusZone = "project" | "tools" | "resume" | "task" | "textarea" | "input" | "other";

// What an Escape can close before the dialog, innermost first.
export type LauncherInner = "flags" | "add" | "branches" | "model" | "filter";

export interface LauncherKeyCtx {
    zone: FocusZone;
    startCount: number;
    // the project chips a digit picks, Home not counted: Home is 0, so a project added never moves its digit
    projectCount: number;
    // Home is offered and matches the filter
    homeShown: boolean;
    // the pick's own list: an agent's sessions (the resume step's), or the Tool list at the card's left, which → from the
    // projects steps into; null when there is none (a run, a terminal, an agent in Home)
    third: "resume" | "tools" | null;
    // the tools in the Tool list; 0 while no Tool is picked
    toolCount: number;
    filter: string;
    // shown on screen, not just set: a branch list with no branches draws nothing
    flagMenuOpen: boolean;
    // the card's `+` menu; the flag list stands beside it, so it closes after that
    addMenuOpen?: boolean;
    branchListOpen: boolean;
    // the card's Claude model menu, open (its digits 1 to `modelCount` pick a model, and it stays open); and whether there
    // is one (a claude launch): Alt+M steps its pick
    modelMenuOpen?: boolean;
    modelCount?: number;
    modelOffered?: boolean;
    // a session row of the Resume list is picked, not New session: only a session has a transcript to read
    resumePicked: boolean;
    // the resume step shows (launcherpeek.ts): the picked Claude session read beside the list, in place of the columns
    stepShown?: boolean;
    // the Project column's search box is open: Escape closes it, with its filter, before it closes the dialog
    projectSearchOpen?: boolean;
    // the agent has past sessions here: Alt+R, or ↑ in the empty Task box, opens the resume step on the latest
    resumeOffered?: boolean;
    // the Task box holds no text: ↑ there has no line to go to, so it opens the resume step
    taskEmpty?: boolean;
    // the pick has a Task box (an agent that takes one) or a Goal box (a run started from a goal)
    textField: boolean;
}

export interface LauncherKeyIn {
    key: string;
    shift: boolean;
    // Cmd, Ctrl or Alt held
    mod: boolean;
    // Alt (Option) alone of the three, with the digit its physical key is: on a Mac, Option+1 types "¡", so the digit
    // comes from the key's code, not from `key`
    altDigit?: number;
    // an IME is composing: its Enter commits the composition and launches nothing
    composing?: boolean;
    // the paste shortcut: Ctrl+V, Cmd+V on a Mac, or Shift+Insert
    paste?: boolean;
    // Alt (Option) alone of the three, with ←
    altLeft?: boolean;
    // Alt (Option) alone of the three, with R (read from the key's code: Option+R types "®" on a Mac)
    altR?: boolean;
    // Alt (Option) alone of the three, with M (read from the key's code: Option+M types "µ" on a Mac)
    altM?: boolean;
}

export type LauncherKeyAction =
    | { kind: "none" }
    | { kind: "pick-start"; index: number }
    | { kind: "pick-project"; index: number }
    | { kind: "pick-home" }
    | { kind: "pick-tool"; index: number }
    | { kind: "move"; column: "project" | "tools"; delta: 1 | -1 }
    | { kind: "column"; to: "project" | "third" }
    | { kind: "filter"; next: string }
    | { kind: "search-project" }
    | { kind: "write" }
    | { kind: "launch" }
    | { kind: "resume-step" }
    | { kind: "cycle-model" }
    | { kind: "pick-model"; index: number }
    | { kind: "back" }
    | { kind: "dismiss-inner"; what: LauncherInner }
    | { kind: "close" };

const NONE: LauncherKeyAction = { kind: "none" };
const WRITE: LauncherKeyAction = { kind: "write" };

// What a key does where focus is (spec "Keyboard"). "none" leaves the key to the browser and to ModalShell, which owns
// Mod+Enter (submit). Tab never gets here: the dialog's focus trap takes it first.
export function launcherKey(ctx: LauncherKeyCtx, k: LauncherKeyIn): LauncherKeyAction {
    const { zone } = ctx;
    // a key an IME is composing with (its Enter commits, its Escape cancels) belongs to the IME
    if (k.composing) {
        return NONE;
    }
    // Escape closes the innermost open thing, wherever focus is: the flag list and the `+` menu can be open
    // while focus sits in the Task box
    if (k.key === "Escape") {
        if (ctx.flagMenuOpen) {
            return { kind: "dismiss-inner", what: "flags" };
        }
        if (ctx.addMenuOpen) {
            return { kind: "dismiss-inner", what: "add" };
        }
        if (ctx.branchListOpen) {
            return { kind: "dismiss-inner", what: "branches" };
        }
        // the account is a submenu of the model menu: one Escape shuts both
        if (ctx.modelMenuOpen) {
            return { kind: "dismiss-inner", what: "model" };
        }
        // the filter clears, and its box closes, when focus leaves the Project column, so either means focus is there
        return ctx.filter !== "" || ctx.projectSearchOpen
            ? { kind: "dismiss-inner", what: "filter" }
            : { kind: "close" };
    }
    // a paste outside a text field goes to the Task or Goal box: focus moves there and the browser's paste lands in it,
    // images included. A text field takes its own paste.
    if (k.paste) {
        return ctx.textField && zone !== "task" && zone !== "textarea" && zone !== "input" ? WRITE : NONE;
    }
    // the footer's Back: the resume step back to the columns from anywhere in the dialog, the Task box included
    if (k.altLeft) {
        return ctx.stepShown ? { kind: "back" } : NONE;
    }
    // Alt+R opens the resume step on the latest session, from anywhere but a field that types its own Alt letters
    if (k.altR) {
        return ctx.resumeOffered && !ctx.stepShown && zone !== "textarea" && zone !== "input"
            ? { kind: "resume-step" }
            : NONE;
    }
    // Alt+M cycles a claude launch's model, in the resume step too; not from a field that types its own Alt letters
    if (k.altM) {
        return ctx.modelOffered && zone !== "textarea" && zone !== "input" ? { kind: "cycle-model" } : NONE;
    }
    // the open model menu's digits pick one of its models, as the chat footer's menu does (not the project they pick
    // with it shut); not from a field that types them
    if (ctx.modelMenuOpen && !k.mod && /^[1-9]$/.test(k.key) && zone !== "textarea" && zone !== "input") {
        const index = Number(k.key) - 1;
        return index < (ctx.modelCount ?? 0) ? { kind: "pick-model", index } : NONE;
    }
    // Alt+1–9 picks a Start row: the agent chips under the Task box, then the footer's Quick run, Orchestrate, Tool and
    // Council. Not from a one-line field or a textarea, where Option+digit types a character on a Mac.
    if (k.altDigit != null) {
        if (zone === "textarea" || zone === "input") {
            return NONE;
        }
        const index = k.altDigit - 1;
        return index >= 0 && index < ctx.startCount ? { kind: "pick-start", index } : NONE;
    }
    // The Task (or Goal) box is where the dialog opens: Enter launches and Shift+Enter is its newline, as in a chat box.
    // The project is a Tab away, in its chips.
    // ↑ in the empty Task box goes back in time, as a shell's history does: the resume step on the latest session.
    // With text in the box ↑ is the cursor's.
    if (zone === "task") {
        if (k.key === "ArrowUp" && !k.shift && !k.mod) {
            return ctx.taskEmpty && ctx.resumeOffered && !ctx.stepShown ? { kind: "resume-step" } : NONE;
        }
        return k.key === "Enter" && !k.shift && !k.mod ? { kind: "launch" } : NONE;
    }
    if (k.mod) {
        return NONE;
    }
    if (k.key === "Enter") {
        if (zone !== "project" && zone !== "tools" && zone !== "resume" && zone !== "input") {
            return NONE;
        }
        // resuming a session starts the agent and reloads its whole context; the resume step reads the session beside
        // the list already, so a Shift+Enter there does nothing rather than resume
        return k.shift && ctx.resumePicked ? NONE : { kind: "launch" };
    }
    // the Tool list is lettered, not numbered: a letter picks the nth tool and ↑↓ walk it; → steps back to the projects
    if (zone === "tools") {
        if (k.key === "ArrowRight") {
            return { kind: "column", to: "project" };
        }
        if (/^[a-z]$/i.test(k.key)) {
            const index = k.key.toLowerCase().charCodeAt(0) - "a".charCodeAt(0);
            return index < ctx.toolCount ? { kind: "pick-tool", index } : NONE;
        }
        return k.key === "ArrowDown" || k.key === "ArrowUp"
            ? { kind: "move", column: "tools", delta: k.key === "ArrowDown" ? 1 : -1 }
            : NONE;
    }
    if (zone === "resume") {
        return ctx.textField && startsTask(k.key) ? WRITE : NONE;
    }
    if (zone !== "project") {
        return NONE;
    }
    if (k.key === "0") {
        return ctx.homeShown ? { kind: "pick-home" } : NONE;
    }
    if (/^[1-9]$/.test(k.key)) {
        const index = Number(k.key) - 1;
        return index < ctx.projectCount ? { kind: "pick-project", index } : NONE;
    }
    // the projects are a list down the dialog's right: ↑ ↓ walk them. With Tool picked ← steps over to the tool list at the
    // card's left, and → there comes back; with anything else picked ← does nothing here. → goes into the picked project's
    // past sessions (the resume step, the row's › button) while the agent has some there; ← from the sessions comes back.
    if (k.key === "ArrowUp" || k.key === "ArrowDown") {
        return { kind: "move", column: "project", delta: k.key === "ArrowDown" ? 1 : -1 };
    }
    if (k.key === "ArrowLeft") {
        return ctx.third === "tools" ? { kind: "column", to: "third" } : NONE;
    }
    if (k.key === "ArrowRight") {
        return ctx.resumeOffered && !ctx.stepShown ? { kind: "resume-step" } : NONE;
    }
    // / opens the projects' search box, whether or not there is a Task box: it is no letter of a task
    if (k.key === "/") {
        return { kind: "search-project" };
    }
    if (k.key === "Backspace") {
        return ctx.filter === "" ? NONE : { kind: "filter", next: ctx.filter.slice(0, -1) };
    }
    // with a Task or Goal box, a letter here starts the task too; with none (a terminal, a tool, a council, a run from a
    // plan file), letters filter the projects
    if (ctx.textField) {
        return startsTask(k.key) ? WRITE : NONE;
    }
    if (k.key.length === 1 && !/[0-9]/.test(k.key)) {
        return { kind: "filter", next: ctx.filter + k.key };
    }
    return NONE;
}

// A letter in the project chips or the session list starts the task: the dialog moves focus to the Task or Goal box and
// lets the key land there, so a Telex or IME key that follows edits it. A space, a named key ("Process", "Dead") and a
// digit are not letters: the digits pick rows.
function startsTask(key: string): boolean {
    return key.length === 1 && !/[0-9 ]/.test(key);
}
