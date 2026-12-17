// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { atoms } from "@/app/store/global";
import { globalStore } from "@/app/store/jotaiStore";
import { modalsModel } from "@/app/store/modalmodel";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { atom, useAtomValue, type PrimitiveAtom } from "jotai";
import { atomWithStorage } from "jotai/utils";
import { resolveTargetChannel } from "./channelderive";
import { channelsAtom, primeChannels } from "./channelsstore";

// The registered projects (name -> {path}), surfaced live from the full config.
export const projectsAtom = atom((get) => get(atoms.fullConfigAtom)?.projects ?? {});

// The switcher's display names (projects.json `label`), key -> label, for the projects that have one. The key stays the
// project's identity; only what a row shows changes.
export function projectLabelMap(
    registry: Record<string, ProjectKeywords> | null | undefined
): ReadonlyMap<string, string> {
    const out = new Map<string, string>();
    for (const [name, p] of Object.entries(registry ?? {})) {
        if (p?.label) {
            out.set(name, p.label);
        }
    }
    return out;
}

// What the Agent sidebar shows a folder by (agentsidebarmodel projectLabel).
export const projectLabelsAtom = atom((get) => projectLabelMap(get(projectsAtom)));

// The name every view shows a project by: its label, else its key ("" stays ""). The key stays what a view acts on.
export function labelOf(labels: ReadonlyMap<string, string> | undefined, name: string): string {
    return (name && labels?.get(name)) || name;
}

// labelOf for a component: re-renders when the person renames the project.
export function useProjectLabel(name: string): string {
    return labelOf(useAtomValue(projectLabelsAtom), name);
}

// One row per registered project that has a path: the single project list every picker shows. The registry
// is the source; a folder an agent happens to run in, or a leftover channel, is not a project until it is
// registered. wavesrv gives every registered project a channel (SyncProjectChannels), so `channel` is
// absent only until the channel snapshot catches up with a project registered moments ago.
// A–Z with case ignored, so "lingua" sits beside "Lingua" and not after every capital
const byText = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: "base" });

// `label` and `group` are the switcher's display fields (SetProjectDisplayCommand), present only when set: the name
// stays the project's key everywhere else.
export interface ProjectRow {
    name: string;
    path: string;
    channel?: Channel;
    label?: string;
    group?: string;
}

export function buildProjectList(
    registry: Record<string, ProjectKeywords> | null | undefined,
    channels: Channel[] | null | undefined
): ProjectRow[] {
    return Object.entries(registry ?? {})
        .filter(([, v]) => v?.path)
        .map(([name, v]) => {
            const row: ProjectRow = { name, path: v.path, channel: resolveTargetChannel(channels ?? [], v.path) };
            if (v.label) {
                row.label = v.label;
            }
            if (v.group) {
                row.group = v.group;
            }
            return row;
        })
        .sort((a, b) => a.name.localeCompare(b.name));
}

// The name a project is shown by: its label, else its key. "all" and unregistered names show as they are.
export function projectDisplayName(rows: ProjectRow[], name: string): string {
    return rows.find((r) => r.name === name)?.label || name;
}

// The groups in use, A–Z, for the edit form's suggestions.
export function knownGroups(rows: ProjectRow[]): string[] {
    return [...new Set(rows.map((r) => r.group).filter((g): g is string => !!g))].sort(byText);
}

// Sets a project's label and group together; "" clears one.
export async function setProjectDisplay(name: string, label: string, group: string): Promise<void> {
    await RpcApi.SetProjectDisplayCommand(TabRpcClient, { name, label, group });
}

export const projectListAtom = atom((get) => buildProjectList(get(projectsAtom), get(channelsAtom)));

// The rows whose channel has loaded, for the surfaces that act on a project's channel.
export function rowsWithChannel(rows: ProjectRow[]): (ProjectRow & { channel: Channel })[] {
    return rows.filter((r): r is ProjectRow & { channel: Channel } => r.channel != null);
}

// `label` is what the row shows (the key when no label is set); `group` is "" for an ungrouped project.
export interface SwitcherProject {
    name: string;
    label: string;
    group: string;
    askingCount: number;
    agentCount: number;
}

// The switcher's rows: every project, with the live roster's counts laid over it.
export function switcherProjects(
    rows: ProjectRow[],
    live: { name: string; askingCount: number; agentCount: number }[]
): SwitcherProject[] {
    const counts = new Map(live.map((p) => [p.name, p]));
    return rows.map((r) => ({
        name: r.name,
        label: r.label || r.name,
        group: r.group ?? "",
        askingCount: counts.get(r.name)?.askingCount ?? 0,
        agentCount: counts.get(r.name)?.agentCount ?? 0,
    }));
}

// One block of the switcher: a group heading with its projects, or (group "") one ungrouped project.
export interface SwitcherSection {
    group: string;
    projects: SwitcherProject[];
}

// Files the rows under their groups. Groups and ungrouped projects share one A–Z order (a group sorts by its name, a
// project by its label), and a group's projects are A–Z by label inside it.
export function groupSwitcherProjects(projects: SwitcherProject[]): SwitcherSection[] {
    const groups = new Map<string, SwitcherProject[]>();
    const sections: SwitcherSection[] = [];
    for (const p of projects) {
        if (!p.group) {
            sections.push({ group: "", projects: [p] });
            continue;
        }
        const list = groups.get(p.group) ?? [];
        list.push(p);
        groups.set(p.group, list);
    }
    for (const [group, list] of groups) {
        sections.push({ group, projects: list.sort((a, b) => byText(a.label, b.label)) });
    }
    const key = (s: SwitcherSection) => s.group || s.projects[0].label;
    return sections.sort((a, b) => byText(key(a), key(b)));
}

// A registration happened here, and wavesrv made the project's channel before answering; refresh the
// channel snapshot so the new row arrives with it.
export async function registerProject(name: string, path: string): Promise<void> {
    await RpcApi.CreateProjectCommand(TabRpcClient, { name, path });
    await primeChannels();
}

// Deregisters from projects.json; the registry atom refreshes and the row drops out. If the removed
// project was the active scope, fall back to "all".
export async function removeProject(model: { projectFilterAtom: PrimitiveAtom<string> }, name: string): Promise<void> {
    try {
        await RpcApi.DeleteProjectCommand(TabRpcClient, { name });
        if (globalStore.get(model.projectFilterAtom) === name) {
            globalStore.set(model.projectFilterAtom, "all");
        }
    } catch (e) {
        console.error("failed to remove project", e);
    }
}

// removeProject behind a confirm, for callers without the switcher's inline Remove? prompt (the palette)
export function confirmRemoveProject(model: { projectFilterAtom: PrimitiveAtom<string> }, name: string): void {
    modalsModel.pushModal("ConfirmModal", {
        title: "Remove project",
        message: `Remove "${name}" from your projects? Its files and runs are not touched.`,
        confirmLabel: "Remove",
        destructive: true,
        onConfirm: () => void removeProject(model, name),
    });
}

// bounds the list so projects removed long ago don't pile up in storage
export const RECENT_PROJECTS_CAP = 20;

// Projects most recently launched into or run in, newest first: the one meaning of "recent" every picker
// orders by. The key predates the New Run window sharing it, when only the agent launcher kept it.
export const recentProjectsAtom = atomWithStorage<string[]>("agent.launch.recentprojects", []);

// When each recent project was last launched into or run in (ms), which the New agent dialog reads to keep its chips to
// the projects in use. A project used before this was kept has no time: it counts as not used lately.
export const recentProjectTimesAtom = atomWithStorage<Record<string, number>>("agent.launch.recentprojecttimes", {});

export function noteRecentProject(name: string): void {
    globalStore.set(recentProjectsAtom, pushRecentProject(globalStore.get(recentProjectsAtom), name));
    globalStore.set(
        recentProjectTimesAtom,
        stampRecentProject(globalStore.get(recentProjectTimesAtom), name, Date.now())
    );
}

// Records the use and keeps the newest RECENT_PROJECTS_CAP times, as the recent list keeps its names.
export function stampRecentProject(times: Record<string, number>, name: string, now: number): Record<string, number> {
    const kept = Object.entries({ ...(times ?? {}), [name]: now })
        .sort((a, b) => b[1] - a[1])
        .slice(0, RECENT_PROJECTS_CAP);
    return Object.fromEntries(kept);
}

export function pushRecentProject(recent: string[], name: string): string[] {
    return [name, ...(recent ?? []).filter((n) => n !== name)].slice(0, RECENT_PROJECTS_CAP);
}

// Orders by recent use, so the head is a picker's default; never-used projects keep their order after.
export function recentFirst<T extends { name: string }>(candidates: T[], recent: string[]): T[] {
    const rank = (name: string) => {
        const i = (recent ?? []).indexOf(name);
        return i < 0 ? Infinity : i;
    };
    // two never-used ranks subtract to NaN; || 0 keeps them tied so the stable sort holds their order
    return [...candidates].sort((a, b) => rank(a.name) - rank(b.name) || 0);
}
