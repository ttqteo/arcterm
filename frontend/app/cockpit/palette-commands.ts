// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Projects the live keybinding registry into command-palette rows, so the registry is the single
// source of truth for what the cockpit can do and what it is called — and every row can show the chord
// that runs it. Before this module the palette hand-wrote eleven commands, duplicating a slice of the
// registry's labels and showing no chords at all.

import type { Binding, KeyContext, SurfaceKey } from "@/app/store/keybindings/types";
import { formatAge } from "@/app/view/agents/agentsviewmodel";
import { openBrainstormLine, resumeLaunch } from "@/app/view/agents/brainstormmodel";
import type { ProjectBrainstorm } from "@/app/view/agents/brainstormpoller";
import { composeStartupCommand, runtimeStartupCommand, type Runtime } from "@/app/view/agents/launch";
import { THEMES } from "@/app/view/agents/themes";
import type { DrillId } from "./palette-scope";

export interface CommandItem {
    key: string; // binding id, or "cmd:<slug>" for a chordless extra
    title: string;
    keys?: string; // chord descriptor for formatChord; absent for chordless extras
    meta?: string; // a short note the row shows beside its title (About arcterm's version); a drill's own meta wins
    group: string;
    destructive?: boolean; // see Binding.destructive
    drill?: DrillId; // opens a picker instead of running
    run: () => void | boolean; // false = the binding did not act (its target is absent)
}

// Binding guards are written against the posture of someone looking at a surface. While the palette is
// open the live context has modalOpen: true and editable: true (its search input holds focus), so
// evaluating guards against it would reject nearly everything worth listing. Applicability is judged
// against the context that exists one frame after the palette closes.
export function postCloseContext(surface: SurfaceKey): KeyContext {
    return { surface, editable: false, modalOpen: false, leader: null };
}

// Prefer the chord a user types deliberately: a leader sequence ("g u") over a modifier chord
// ("Ctrl:Tab") over a bare posture key ("j"), so a row never advertises the key you press without
// thinking when a memorable one exists for the same action.
function chordRank(keys: string): number {
    if (keys.includes(" ")) {
        return 0;
    }
    if (keys.includes(":")) {
        return 1;
    }
    return 2;
}

export function buildCommandItems(bindings: Binding[], ctx: KeyContext): CommandItem[] {
    const byLabel = new Map<string, Binding>();
    for (const b of bindings) {
        if (b.paletteHidden) {
            continue;
        }
        if (b.when != null && !b.when(ctx)) {
            continue;
        }
        const prev = byLabel.get(b.label);
        if (prev == null || chordRank(b.keys) < chordRank(prev.keys)) {
            byLabel.set(b.label, b);
        }
    }
    return [...byLabel.values()].map((b) => ({
        key: b.id,
        title: b.label,
        keys: b.keys,
        group: b.group,
        ...(b.destructive ? { destructive: true } : {}),
        run: () => b.run(ctx),
    }));
}

// The registry's "Go to" bindings are the surfaces; they are their own scope, not commands.
export const GOTO_GROUP = "Go to";

export interface ExtraDeps {
    openNewProject: () => void;
    // starts the study agent, the English tutor in No folder (study/studyagent.ts)
    newStudyAgent: () => void;
    openToolPicker: () => void;
    reloadWindow: () => void;
    // Jarvis is hidden for a while (pethide.ts): only then is there a Show Jarvis row
    jarvisHidden: boolean;
    showJarvis: () => void;
    // the Consumers panel, the Jobs popover and the Servers popover: a narrow app bar has no chip of its own for
    // any of them (the 5h meter opens Consumers, and the warning chip shows only while something warns)
    openUsage: () => void;
    openJobs: () => void;
    openServers: () => void;
    // the app's version without its "v", null while it is unknown (versioninfo.ts UNKNOWN_VERSION)
    version: string | null;
    // What's new, which is where the version tag took you from the footer
    openAbout: () => void;
}

// The cockpit actions that have no chord to derive from. A drill opens a picker rather than
// acting, so there is one "Switch theme…" row instead of one row per theme. Reload the window has no chord on
// purpose: Ctrl+R and F5 reload a pinned app's page, or redraw, never the whole cockpit (pagekeys.rs). Show Jarvis brings
// a hidden Jarvis back before its time, and is listed only while it is hidden. Usage & RAM, Jobs and Servers open the
// panels the app bar shows no chip for while nothing is wrong. About arcterm is where the version is in a
// narrow window, which has no footer.
export function buildExtraItems(deps: ExtraDeps): CommandItem[] {
    return [
        ...(deps.jarvisHidden
            ? [{ key: "cmd:show-jarvis", title: "Show Jarvis", group: "Global", run: deps.showJarvis }]
            : []),
        { key: "cmd:new-project", title: "New project", group: "Global", run: deps.openNewProject },
        { key: "cmd:new-study-agent", title: "New study agent", group: "Global", run: deps.newStudyAgent },
        { key: "cmd:open-tool", title: "Open a tool…", group: "Global", run: deps.openToolPicker },
        { key: "cmd:reload-window", title: "Reload the window", group: "Global", run: deps.reloadWindow },
        { key: "cmd:usage-ram", title: "Usage & RAM", group: "Global", run: deps.openUsage },
        { key: "cmd:jobs", title: "Jobs", group: "Global", run: deps.openJobs },
        { key: "cmd:servers", title: "Servers", group: "Global", run: deps.openServers },
        { key: "cmd:theme", title: "Switch theme…", group: "Appearance", drill: "theme", run: () => {} },
        {
            key: "cmd:resume-brainstorm",
            title: "Resume brainstorm…",
            group: "Global",
            drill: "brainstorm",
            run: () => {},
        },
        {
            key: "cmd:about",
            title: "About arcterm",
            group: "Help",
            ...(deps.version != null ? { meta: `v${deps.version}` } : {}),
            run: deps.openAbout,
        },
    ];
}

export type StartId = "run" | "agent" | "initiative" | "council" | "scan";

export interface StartDef {
    id: StartId;
    title: string;
    meta?: string;
    verb?: string; // what Enter does; absent, "Open"
    echo: string;
    binding?: string; // the registry binding this row stands in for; a row that stands in for none has none
}

// The Start group: opening a creation window is a row on every surface, not a surface-local key. Each row
// stands in for a registry binding, which Commands leaves out so one action is not listed twice; a Global
// binding lends the row its chord, a surface-local one works only there so lends none.
export const START_DEFS: StartDef[] = [
    {
        id: "run",
        title: "New run…",
        meta: "goal or plan file, workers, models",
        echo: "Opens the New dialog on a run",
        binding: "jarvis:new-run",
    },
    { id: "agent", title: "New agent…", echo: "Opens the New dialog on an agent", binding: "new-agent" },
    {
        id: "initiative",
        title: "New initiative…",
        echo: "Opens the new initiative form",
        binding: "jarvis:new-initiative",
    },
    { id: "council", title: "New council…", echo: "Opens a new council", binding: "new-council" },
];

export const START_BINDINGS = new Set(START_DEFS.flatMap((d) => d.binding ?? []));

// A scan reads one project's runs, so with no home project there is nothing to start it in. The row stands in for
// no binding: it is started from here only.
export function startDefs(homeProject: string | null): StartDef[] {
    if (!homeProject) {
        return START_DEFS;
    }
    return [
        ...START_DEFS,
        {
            id: "scan",
            title: "Scan workflow",
            meta: `#${homeProject}`,
            verb: "Start",
            echo: "Starts a scan and opens its agent",
        },
    ];
}

// the registry group holding a surface's own bindings
const SURFACE_GROUP: Partial<Record<SurfaceKey, string>> = {
    cockpit: "Cockpit",
    jarvis: "Jarvis",
    agent: "Agent",
    library: "Library",
    code: "Code",
    files: "Diff",
};

const GROUP_ORDER = ["Global", "Navigation", "Appearance", "Help"];

// Commands with nothing typed: the current surface's own group first, labelled as such, then the
// fixed groups, then anything else the registry grows, alphabetically, so a new group is never lost.
export function commandGroups<T extends { group: string }>(
    items: T[],
    surface: SurfaceKey
): { key: string; label: string; items: T[] }[] {
    const own = SURFACE_GROUP[surface];
    const present = [...new Set(items.map((it) => it.group))];
    const fixed = [...(own != null ? [own] : []), ...GROUP_ORDER.filter((g) => g !== own)];
    const rest = present.filter((g) => !fixed.includes(g)).sort();
    return [...fixed, ...rest]
        .map((g) => ({
            key: `cmd-group:${g}`,
            label: g === own ? `${g} · this surface` : g,
            items: items.filter((it) => it.group === g),
        }))
        .filter((g) => g.items.length > 0);
}

// One row of the Resume brainstorm picker: the text it shows, and the brainstorm it resumes or dismisses. The component
// adds what runs, since that reads the stores.
export interface BrainstormItem {
    key: string;
    title: string;
    search: string;
    meta: string;
    sub: string;
    echo: string;
    brainstorm: ProjectBrainstorm;
}

// In the order given (newest first, as the list reads them). Age comes first in the meta: its column truncates, and a
// long project name is what should be cut. The open question is the second line, which has the room.
export function buildBrainstormItems(list: ProjectBrainstorm[], now: number): BrainstormItem[] {
    return list.map((b) => ({
        key: `brainstorm:${b.path}`,
        title: b.title,
        search: `${b.title} ${b.project}`,
        meta: `${formatAge(now - b.modifiedMs)} · #${b.project}`,
        sub: openBrainstormLine(b),
        echo: `Starts an agent in #${b.project} on “${b.title}”`,
        brainstorm: b,
    }));
}

// What Enter on a brainstorm row launches: the runtime on the resume prompt in the brainstorm's project itself (never a
// worktree, so no branch), with the runtime's remembered flags and the brainstorm's file attached to the new tab.
export function brainstormLaunchOpts(
    b: Pick<ProjectBrainstorm, "path" | "project" | "projectPath">,
    runtime: Runtime,
    flags: Record<string, boolean>
) {
    return {
        runtime,
        startupCommand: composeStartupCommand(runtimeStartupCommand(runtime), runtime, flags),
        projectName: b.project,
        ...resumeLaunch(b.path, b.projectPath),
    };
}

export interface ThemeItem {
    key: string;
    id: string;
    title: string;
    swatch: string[]; // the theme's own colors, so a row previews what it applies
    current: boolean;
}

export function buildThemeItems(activeId: string): ThemeItem[] {
    return THEMES.map((t) => ({
        key: `theme:${t.id}`,
        id: t.id,
        title: t.name,
        swatch: [t.palette.bg, t.palette.surfaceRaised, t.palette.accent, t.palette.success],
        current: t.id === activeId,
    }));
}
