// frontend/app/view/agents/railstore.ts
// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Cockpit rail state: the agent details-rail toggle + the channels context-rail toggle (both
// global, persisted) plus a thin git load for the agent rail (branch + changed-file list, no
// per-file diff). Mirrors filesstore.ts but lighter — the rail shows the list, not the diff.
// cwd resolution is shared via agentcwdresolve.ts.

import { globalStore } from "@/app/store/jotaiStore";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { atom, type Atom, type PrimitiveAtom, type SetStateAction } from "jotai";
import { atomWithStorage } from "jotai/utils";
import { showTerminal } from "./agentcenter";
import { readAgentChanges } from "./agentchanges";
import { resolveCwd } from "./agentcwdresolve";
import { readFinishedRow, type FinishedRange, type FinishedRead } from "./agentdiffnav";
import type { ShellEdits } from "./agentedits";
import { agentMemory } from "./agentmemory";
import { linkedWorktree } from "./agentrailmodel";
import { ensureSessionStart } from "./agentsessionstore";
import type { AgentState, AgentVM } from "./agentsviewmodel";
import { parseGitChanges, type GitChanges } from "./gitstatus";
import { navRailLabelsAtom } from "./navrailstore";
import { navRailNarrow } from "./navrailwidth";
import { railNarrow } from "./railnarrow";
import { isFinishedRowId } from "./runlineage";
import { recentTabsAtom } from "./tabswitcherstore";
import { DOCK_DEFAULT_PX, dockHostId } from "./terminaldock";

export interface RailGitState {
    cwd: string | null;
    branch: string;
    isRepo: boolean;
    changes: GitChanges | null;
    // the linked worktree the agent works in, as linkedWorktree names it; unset in the main checkout
    worktree?: string;
    // the commit changes is measured from; "" is HEAD, or, for a Claude agent, no edit of its own yet. A Claude agent's
    // list is its own edits, so this is the base of its edits (the synthetic commit whose parent is the session start's,
    // so `ref..HEAD` still lists the session's commits); any other agent's is the session start's
    ref?: string;
    // a Claude agent's edits end at this synthetic commit, so its patch is ref..end alone; "" or unset, the list runs
    // from ref to the working tree
    end?: string;
    // what a Claude agent's shell calls may have changed beside that list
    shell?: ShellEdits;
    // the whole branch's changes, from where it left the default branch; unset on the default branch itself, or when
    // no default branch resolves
    branchDiff?: BranchDiff;
    // a finished row's list (agentdiffnav.ts finishedRowRange): the commit its lane landed as (ref..end), or the commit
    // Final verified; or why the list is only the files its run sealed. rowId is the row it was read for, so a render
    // between a switch and its read does not draw another row's
    finished?: { rowId: string; range: FinishedRange };
    // why the git read failed (its message): set only on the state a throw leaves, whose isRepo is false without the
    // folder being known not to be a repository
    failure?: string;
}

export interface BranchDiff {
    base: string; // the default branch it is measured against, e.g. "main"
    ref: string; // the merge base the changes are measured from
    // null until the Branch view is chosen: the rail reads only the base while it shows the session's list. Listed
    // without line counts, which take far longer on a large branch: railbranchcounts.ts reads those
    changes: GitChanges | null;
}

// which changes the rail's Files changed lists: this session's, or everything on the agent's branch. One choice for
// every agent, kept across launches
export type RailChangesRange = "session" | "branch";

export const railChangesRangeAtom = atomWithStorage<RailChangesRange>("agent.rail.changesRange", "session", undefined, {
    getOnInit: true,
}) as PrimitiveAtom<RailChangesRange>;

// First persisted FE pref in frontend/app: the rail is global and on by default (localStorage key
// "agent.rail.visible"). A stored value, on or off, wins over the default: it was off by default until 2026-10, so a
// stored "false" is a choice, and a profile that never toggled it just gets the new default. getOnInit reads the
// stored value when the atom is created, so a user who closed the rail does not see it open for the render before
// storage arrives.
export const DEFAULT_RAIL_VISIBLE = true;

export const railWideVisibleAtom = atomWithStorage("agent.rail.visible", DEFAULT_RAIL_VISIBLE, undefined, {
    getOnInit: true,
}) as PrimitiveAtom<boolean>;

// The choice for a window too narrow for Chat and the rail side by side (railnarrow.ts): folded until the person opens
// it there, and then kept, so someone who always works in a small window opens it once.
export const railNarrowVisibleAtom = atomWithStorage("agent.rail.narrowVisible", false, undefined, {
    getOnInit: true,
}) as PrimitiveAtom<boolean>;

export const windowWidthAtom = atom(typeof window === "undefined" ? 0 : (window.innerWidth ?? 0));
if (typeof window !== "undefined") {
    window.addEventListener?.("resize", () => globalStore.set(windowWidthAtom, window.innerWidth));
}

export const railNarrowAtom = atom((get) => {
    const width = get(windowWidthAtom);
    return railNarrow(width, navRailNarrow(get(navRailLabelsAtom), width) ? 56 : 78);
});

// Whether the rail is open now: the choice for the window's width, and a write changes that one alone. So the rail folds
// by itself as the window narrows and comes back as it widens.
export const railVisibleAtom: PrimitiveAtom<boolean> = atom(
    (get) => get(get(railNarrowAtom) ? railNarrowVisibleAtom : railWideVisibleAtom),
    (get, set, next: SetStateAction<boolean>) =>
        set(get(railNarrowAtom) ? railNarrowVisibleAtom : railWideVisibleAtom, next)
);

// Terminal-fullscreen toggle for the Agent surface: when on, the AgentTree (and the rail) are
// hidden so the focused agent's live terminal fills the surface. Session-scoped UI, not persisted.
export const terminalFullscreenAtom = atom(false);

// The plain terminal docked under the agent stack (terminaldock.ts), or null with the dock closed. Session-scoped:
// "Move to the panel" (moveToDock) fills it, and the surface empties it when that terminal closes or is chosen.
export const dockedTerminalAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;

// the dock folded to its 32 px strip (the terminal's name, a running dot and its latest output line); one choice for
// every terminal, kept across launches
export const terminalDockFoldedAtom = atomWithStorage("agent.terminalDock.folded", false, undefined, {
    getOnInit: true,
}) as PrimitiveAtom<boolean>;

// What moveToDock and undock need of AgentsViewModel; spelled out so they can be tested without one.
interface DockModel {
    focusIdAtom: PrimitiveAtom<string | undefined>;
    agentsAtom: Atom<ReadonlyArray<{ id: string; blockId?: string }>>;
}

// "Move to the panel": the terminal goes under the agent that was in view before it, which takes the centre back, and
// the panel opens to show it. False (and nothing moves) when there is no agent to dock it under.
export function moveToDock(model: DockModel, id: string): boolean {
    const host = dockHostId(globalStore.get(recentTabsAtom), globalStore.get(model.agentsAtom), id);
    if (host == null) {
        return false;
    }
    globalStore.set(dockedTerminalAtom, id);
    globalStore.set(terminalDockFoldedAtom, false);
    globalStore.set(model.focusIdAtom, host);
    showTerminal();
    return true;
}

// The panel empties and the shown agent stays in focus: the first half of "Open in split" on the panel (the second is
// openInSplit, which gives the terminal a cell beside that agent). A terminal that is not the docked one is left alone.
// The terminal is not a cell while it is docked (the surface prunes it from the grid), so this runs before openInSplit.
export function undock(_model: DockModel, id: string): void {
    if (globalStore.get(dockedTerminalAtom) !== id) {
        return;
    }
    globalStore.set(dockedTerminalAtom, null);
    globalStore.set(terminalDockMaxAtom, false);
}

// The dock's height as last dragged, in px; clampDockHeight bounds it against the column when it is drawn.
export const terminalDockHeightAtom = atomWithStorage("agent.terminalDock.height", DOCK_DEFAULT_PX, undefined, {
    getOnInit: true,
}) as PrimitiveAtom<number>;

// the docked terminal maximized over the agent stack: it takes the whole grid, the agents' panes hidden under it.
// Session-scoped; closing the dock or emptying it turns it off.
export const terminalDockMaxAtom = atom(false);

// the height while the dock's edge is being dragged, committed to terminalDockHeightAtom on release
export const terminalDockDragAtom = atom<number | null>(null) as PrimitiveAtom<number | null>;

// whether the rail's Session section shows its token usage's per-class and per-model breakdown. Not persisted;
// global so it holds while the surface unmounts.
export const usageBreakdownAtom = atom(false);

// the focused agent's git state; null while a first view of an agent reads
export const railStateAtom = atom<RailGitState | null>(null) as PrimitiveAtom<RailGitState | null>;

// each agent's last git state, so a switch back to it shows the list at once while it is read again. A failure is not
// kept: that agent reads as on a first view
const railMemory = agentMemory<RailGitState>();

function showRailState(id: string, state: RailGitState): void {
    if (state.failure == null) {
        railMemory.set(id, state);
    } else {
        railMemory.delete(id);
    }
    globalStore.set(railStateAtom, state);
}

// each agent's resolved cwd, kept across focus changes: railStateAtom is empty on a first view and fills only after its
// git reads, so the panel's Files tab reads the cwd here instead, and an agent left on Files comes back on Files at once
// rather than through Overview
export const railCwdsAtom = atom<Record<string, string>>({}) as PrimitiveAtom<Record<string, string>>;

function setRailCwd(id: string, cwd: string | null): void {
    const cwds = globalStore.get(railCwdsAtom);
    if ((cwds[id] ?? null) === cwd) {
        return;
    }
    const next = { ...cwds };
    if (cwd == null) {
        delete next[id];
    } else {
        next[id] = cwd;
    }
    globalStore.set(railCwdsAtom, next);
}

// guards against a stale focus's load overwriting a newer one (same pattern as filesstore.ts)
const current = { id: "" };

const EMPTY: RailGitState = { cwd: null, branch: "", isRepo: false, changes: null };

// The rail reads git when an agent is focused, and again when it stops working: the turn just ended is what changed the
// worktree (a commit, a rename half done and then finished). Without it, the list stood as it was read at focus until the
// next switch: a move caught mid-way showed every file deleted long after its commit.
export function rereadsOnState(prev: AgentState | undefined, next: AgentState): boolean {
    return prev === "working" && next !== "working";
}

// above the server's 30 s for a branch's list: a large branch's takes 9 s from a cold disk, past the 5 s rpc default
const BRANCH_LIST_RPC_TIMEOUT_MS = 35_000;

// silent: a re-read of the agent already shown keeps its list on screen until the new one lands, rather than a skeleton.
// A switch to an agent read before shows its remembered state the same way; only a first view shows the skeleton.
// The agent's runtime (`agent`) picks the list: a Claude agent's own edits, any other's checkout since its session began.
export async function loadRailForAgent(
    agent: Pick<AgentVM, "id" | "transcriptPath" | "blockId" | "agent">,
    opts?: { silent?: boolean }
): Promise<void> {
    const { id, transcriptPath, blockId } = agent;
    current.id = id;
    if (!opts?.silent) {
        globalStore.set(railStateAtom, railMemory.get(id) ?? null);
    }

    // a done task's worker and an ended verifier have no worktree to read: their list is a commit's (finishedRowRange)
    const [cwd, startTs, finished] = await Promise.all([
        resolveCwd(transcriptPath, blockId),
        ensureSessionStart(transcriptPath),
        isFinishedRowId(id) ? readFinishedRow(id).catch(() => undefined) : undefined,
    ]);
    setRailCwd(id, cwd || null);
    if (current.id !== id) {
        return;
    }
    if (finished != null) {
        const state = await finishedRailState(id, finished);
        if (current.id === id) {
            showRailState(id, state);
        }
        return;
    }
    if (!cwd) {
        showRailState(id, EMPTY);
        return;
    }
    try {
        // the same list as the card pill and the Diff tab: a Claude agent's own edits, any other's changed files vs the
        // session-start commit (a null ts degrades to the live working-tree-vs-HEAD diff)
        // the worktree list only names the worktree, so a failure there leaves the line out rather than the rail
        // the branch view is extra: a failure there leaves the session's list standing. Its list is read only while
        // Branch is chosen; Session reads just its base, to offer it (a branch off an old base lists thousands of files)
        const listBranch = globalStore.get(railChangesRangeAtom) === "branch";
        const [{ ch, end, shell }, wts, br] = await Promise.all([
            readAgentChanges(cwd, { transcriptPath, runtime: agent.agent }, startTs),
            RpcApi.GitListWorktreesCommand(TabRpcClient, { cwd }).catch(() => null),
            RpcApi.GitChangesCommand(
                TabRpcClient,
                { cwd, branchbase: true, baseonly: !listBranch, listonly: true },
                { timeout: BRANCH_LIST_RPC_TIMEOUT_MS }
            ).catch(() => null),
        ]);
        if (current.id !== id) {
            return;
        }
        const changes = ch.isrepo ? parseGitChanges(ch.statusz, ch.numstat) : null;
        const worktree = ch.isrepo ? linkedWorktree(cwd, wts?.worktrees ?? []) : undefined;
        showRailState(id, {
            cwd,
            branch: ch.branch,
            isRepo: ch.isrepo,
            changes,
            worktree,
            ref: ch.ref ?? "",
            end,
            shell,
            branchDiff: ch.isrepo ? branchDiffOf(br, listBranch) : undefined,
        });
    } catch (e) {
        if (current.id === id) {
            showRailState(id, { ...EMPTY, cwd, failure: e instanceof Error ? e.message : String(e) });
        }
    }
}

// A finished row's state: its commit's changes, read at the checkout root; a commit that cannot be read is the sealed
// files' too, which the row's own run recorded (the rail draws them from the ended worker), so a failed read is no
// error state here.
async function finishedRailState(id: string, read: FinishedRead): Promise<RailGitState> {
    const sealed = (range: FinishedRange): RailGitState => ({
        ...EMPTY,
        isRepo: true,
        finished: { rowId: id, range },
    });
    const { list, range } = read;
    if (list == null || (range.kind !== "commit" && range.kind !== "verified")) {
        return sealed(range);
    }
    try {
        const ch = await RpcApi.GitChangesCommand(TabRpcClient, { cwd: list.cwd, ref: list.base, end: list.end });
        if (!ch.isrepo) {
            throw new Error("not a git repository");
        }
        return {
            cwd: list.cwd,
            branch: ch.branch,
            isRepo: true,
            changes: parseGitChanges(ch.statusz, ch.numstat),
            ref: list.base,
            end: list.end,
            finished: { rowId: id, range },
        };
    } catch (e) {
        console.warn("reading the changes of", list.base, "..", list.end, "for a finished row", e);
        return sealed(
            range.kind === "commit"
                ? { kind: "sealed", runId: range.runId, taskId: range.taskId, why: "gone", commit: range.commit }
                : { kind: "none" }
        );
    }
}

// a branch read is a branch view only when it found a base and the branch is not that base itself. listed: the read
// listed the branch's changes (Branch chosen); a base-only read leaves them null
export function branchDiffOf(br: CommandGitChangesRtnData | null, listed: boolean): BranchDiff | undefined {
    if (br == null || !br.isrepo || !br.basebranch || !br.ref) {
        return undefined;
    }
    if (br.basebranch.replace(/^origin\//, "") === br.branch) {
        return undefined;
    }
    return { base: br.basebranch, ref: br.ref, changes: listed ? parseGitChanges(br.statusz, br.numstat) : null };
}
