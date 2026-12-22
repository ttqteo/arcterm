// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The New launcher's state (docs/superpowers/specs/2026-10-08-new-launcher-design.md, "Open, close and draft"). The
// dialog renders its body only while open, so what a close must keep lives here: the pick, the project and everything
// typed. In memory only, as New agent's state was: a draft outlives a close and a surface switch, not an app restart.

import { globalStore } from "@/app/store/jotaiStore";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { prefillToLaunch, type NewRunPrefill, type RunHandback } from "@/app/view/jarvis/newrun";
import { atom, type PrimitiveAtom } from "jotai";
import { clearDraftAttachments, draftAttachments } from "./composerattachments";
import type { Runtime } from "./launch";
import { draftShown, type LauncherKind } from "./launcher";
import type { LaunchEffort, LaunchModel } from "./launchermodel";
import { appendPage, RESUME_PAGE, resumeScopeKey } from "./launcherresume";
import {
    applySuggestion,
    failChecking,
    pickChoice,
    startChecking,
    toggleTick,
    WHEN_START,
    type WhenChoice,
    type WhenState,
} from "./launcherwhen";
import { pickGoalStart, pickPlanStart, pickRunShape, planPathAtom, startPickedAtom } from "./runconfigstore";

export const launcherKindAtom = atom<LauncherKind>("agent") as PrimitiveAtom<LauncherKind>;
// the agent row; null until the first open defaults it from the harness preference
export const launcherRuntimeAtom = atom<Runtime | null>(null) as PrimitiveAtom<Runtime | null>;
// the Tool row's pick, by tool id; null until one is picked (launcher.ts pickedTool falls back to the first listed)
export const launcherToolAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;
// "" means the first project in recent-first order
export const launcherProjectAtom = atom("") as PrimitiveAtom<string>;
export const launcherTaskAtom = atom("") as PrimitiveAtom<string>;
export const launcherGoalAtom = atom("") as PrimitiveAtom<string>;
// a canvas's board, from Build this…; it only rides an orchestrator run
export const launcherPrototypeAtom = atom("") as PrimitiveAtom<string>;
// The spec the goal builds (absolute), from a brainstorm's Approve: it names the files the When row compares with the
// live runs', and the run keeps it. Cleared with the draft.
export const launcherSpecPathAtom = atom("") as PrimitiveAtom<string>;
// The brainstorm waiting for this run (its tab and brainstorm.json), kept on the queue entry when the start is queued so
// wavesrv can tell it the run's id. Cleared with the draft.
export const launcherBrainstormAtom = atom<RunQueueBrainstorm | null>(null) as PrimitiveAtom<RunQueueBrainstorm | null>;
// The To review chunks this start works (the sheet's Start a run with K items), as (effort, chunk) pairs: both start paths
// send them, and wavesrv flips them to pending once the run has started. They belong to the open the prefill came with, so
// every open drops them, a prefill's arrive when it is applied, and Clear and a launch drop them with the goal that named
// them; a close keeps them with that goal.
const NO_CHUNKS: RunEffortRef[] = [];
export const launcherChunksAtom = atom<RunEffortRef[]>(NO_CHUNKS) as PrimitiveAtom<RunEffortRef[]>;
// The one line the run launcher shows about what its prefill left out (New run on a saved design whose board is gone), under
// the run's fields. A prefill sets it (empty when it has none), and it goes with the draft: a close keeps it with the goal
// it belongs to, Clear and a launch drop it.
export const launcherPrefillNoteAtom = atom("") as PrimitiveAtom<string>;
// The run launcher's When row: Run now, After run… or Queue, with Jarvis's suggestion (launcherwhen.ts). It lasts as the
// draft does, so a pick survives a close; a launch ends it.
export const launcherWhenAtom = atom<WhenState>(WHEN_START) as PrimitiveAtom<WhenState>;
// a hand-edited command per runtime; a runtime with no entry runs its default
export const launcherCommandAtom = atom<Partial<Record<Runtime, string>>>({}) as PrimitiveAtom<
    Partial<Record<Runtime, string>>
>;
export const launcherWorktreeAtom = atom(false) as PrimitiveAtom<boolean>;
// null follows the project's checked-out branch
export const launcherBranchAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;
// The agent card's popovers: the `+` menu, the flag list beside it (drawn only while the menu is open) and the branch list.
// They live here, not in the fields' state, so the dialog's one key handler can close the open one on Escape wherever focus
// is.
export const launcherAddMenuAtom = atom(false) as PrimitiveAtom<boolean>;
export const launcherFlagMenuAtom = atom(false) as PrimitiveAtom<boolean>;
export const launcherBranchListAtom = atom(false) as PrimitiveAtom<boolean>;
// the `+` menu shut, and the flag list beside it: the next opening starts with the list shut
export function closeAddMenu(): void {
    globalStore.set(launcherAddMenuAtom, false);
    globalStore.set(launcherFlagMenuAtom, false);
}
// The Claude account picked for this launch, in the model menu's Account submenu (DEFAULT_ACCOUNT_PICK or an account id);
// null follows the project's account, else the active one (claudeaccount.ts pickedLaunchAccount).
export const launcherAccountAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;
// The card's Claude model menu (the account is a submenu of it), and the model and effort picked for this launch
// (launchermodel.ts): a real model id and level, "default" for no pick. Unlike the draft, the picks never outlive the open:
// each open starts on no pick, which shows what settings.json (a resume's session) says.
export const launcherModelMenuAtom = atom(false) as PrimitiveAtom<boolean>;
export const launcherModelAtom = atom<LaunchModel>("default") as PrimitiveAtom<LaunchModel>;
export const launcherEffortAtom = atom<LaunchEffort>("default") as PrimitiveAtom<LaunchEffort>;
// What ~/.claude/settings.json says about the model and the effort (GetClaudeSettingsCommand), which the model label is
// worded from. Empty strings and an empty map when it says none or the read failed. effortLevel and each modelEfforts
// value are one of low, medium, high, xhigh: the levels Claude Code saves.
export interface ClaudeSettings {
    model: string; // what a launch with no --model runs on
    effortLevel: string; // the top-level effort
    modelEfforts: Record<string, string>; // the effort each model saved, by model id as written in the file
}
const NO_SETTINGS: ClaudeSettings = { model: "", effortLevel: "", modelEfforts: {} };
// Re-read each time a model picker mounts or opens, so an edit to settings.json shows at the next look.
export const claudeSettingsAtom = atom<ClaudeSettings>(NO_SETTINGS) as PrimitiveAtom<ClaudeSettings>;
// DEV only, from window.__setClaudeSettings: a scenario pins what the file says, so its words do not depend on the
// machine's own ~/.claude/settings.json. null while no pin is held.
let pinnedSettings: ClaudeSettings | null = null;

export function pinClaudeSettings(s: ClaudeSettings | null): void {
    pinnedSettings = s;
    if (s != null) {
        globalStore.set(claudeSettingsAtom, s);
    }
}

export async function loadClaudeSettings(): Promise<void> {
    if (pinnedSettings != null) {
        return;
    }
    try {
        const r = await RpcApi.GetClaudeSettingsCommand(TabRpcClient);
        if (pinnedSettings != null) {
            return; // a pin landed while the read was out
        }
        globalStore.set(claudeSettingsAtom, {
            model: r?.model ?? "",
            effortLevel: r?.effortlevel ?? "",
            modelEfforts: r?.modelefforts ?? {},
        });
    } catch (e) {
        // the label falls back to a bare Default, which is still true: no --model is added either way
        console.error("reading settings.json failed", e);
        if (pinnedSettings == null) {
            globalStore.set(claudeSettingsAtom, NO_SETTINGS);
        }
    }
}

declare global {
    interface Window {
        __setClaudeSettings?: (s: ClaudeSettings | null) => void;
    }
}

if (import.meta.env.DEV && typeof window !== "undefined") {
    window.__setClaudeSettings = pinClaudeSettings;
}
// the recent sessions the agent half offers to resume; null until this open's load lands
export const launcherSessionsAtom = atom<SessionInfo[] | null>(null) as PrimitiveAtom<SessionInfo[] | null>;
// The Resume list's paging: the scope (launcherresume.ts resumeScopeKey) the list was last loaded for, the cursor of
// the next older page ("" once there is none), and whether a request is in flight.
export const launcherPageAtom = atom({ key: "", cursor: "", loading: false }) as PrimitiveAtom<{
    key: string;
    cursor: string;
    loading: boolean;
}>;
// the session to resume, by id; honored only while it is among the choices (launcherresume.ts pickedResume)
export const launcherResumeAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;
// The Task box's attachments are a chip draft under this key (composerattachments.ts attachmentDraftsAtom), so a close
// keeps them as it keeps the text, and the launch and the hold read them from outside the box.
export const LAUNCHER_DRAFT = "launcher";
// The Session column's search box: whether it is open and what it holds. It lives here, not in the list, because picking
// a Claude session draws the list again inside the resume step and the box must come along with its query. It ends with
// the dialog, and with a switch of agent or project, which are the scope of the search.
export const launcherSessionSearchAtom = atom({ open: false, query: "" }) as PrimitiveAtom<{
    open: boolean;
    query: string;
}>;
// A session picked from a search answer that none of the loaded pages holds, so the dialog can still find it to resume
// (launcherresume.ts pickedResume). It lasts as the pick does.
export const launcherSearchedAtom = atom<SessionInfo | null>(null) as PrimitiveAtom<SessionInfo | null>;
// The parked launch (parkedstore.ts) the draft was filled from, so a start or a park from it settles that entry and adds
// none. It lasts as the draft does: a close and a reopen are still that entry; a Clear or a launch ends it.
export const launcherParkedIdAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;
// this open showed a draft a close had kept
export const launcherRestoredAtom = atom(false) as PrimitiveAtom<boolean>;
export const launcherBusyAtom = atom(false) as PrimitiveAtom<boolean>;
// what the next open fills in, read by the dialog once the project list is in
export const launcherPrefillAtom = atom<NewRunPrefill | null>(null) as PrimitiveAtom<NewRunPrefill | null>;
// What the prefill's caller (a brainstorm's Approve) wants told of the run the dialog starts (the prefill's handback).
// The prefill itself is cleared when the dialog takes it, so this is kept from then until the dialog starts the run
// (takeLauncherHandback) or closes.
export const launcherHandbackAtom = atom<RunHandback | null>(null) as PrimitiveAtom<RunHandback | null>;
// The project this open names for itself (a project Overview's New agent and Run); null on every other open. The dialog
// starts on it, and the focused row's project does not take its place (launchermodal.tsx), as a prefill's does not.
export const launcherOwnProjectAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;

export type LauncherModel = { launcherAtom: PrimitiveAtom<LauncherKind | null> };

export function openSessionSearch(): void {
    globalStore.set(launcherSessionSearchAtom, (box) => (box.open ? box : { open: true, query: "" }));
}

export function setSessionSearchQuery(query: string): void {
    globalStore.set(launcherSessionSearchAtom, { open: true, query });
}

export function closeSessionSearch(): void {
    globalStore.set(launcherSessionSearchAtom, { open: false, query: "" });
}

function keptDraft() {
    return {
        task: globalStore.get(launcherTaskAtom),
        goal: globalStore.get(launcherGoalAtom),
        planPath: globalStore.get(planPathAtom),
        prototype: globalStore.get(launcherPrototypeAtom),
        attachments: draftAttachments(LAUNCHER_DRAFT).length,
    };
}

// A resume pick outlives a close only this long: enough to reopen after a stray click outside, short enough that a
// later New is not a resume the person forgot they picked. One click picks it again; typed text is kept.
export const RESUME_PICK_KEEP_MS = 30 * 1000;
let closedAt: number | null = null;

// Every way in. A door picks its own half of the Start list; the agent row and the run shape inside it stay as the
// last open left them. A prefill always opens on the run half. A `project` is the registered project the open picks for
// itself, which the focused agent's project does not override.
export function openLauncher(
    model: LauncherModel,
    door: LauncherKind,
    prefill?: NewRunPrefill,
    project?: string
): void {
    if (closedAt != null && Date.now() - closedAt > RESUME_PICK_KEEP_MS) {
        globalStore.set(launcherResumeAtom, null);
    }
    closedAt = null;
    globalStore.set(launcherModelAtom, "default");
    globalStore.set(launcherEffortAtom, "default");
    const kind: LauncherKind = prefill != null ? "run" : door;
    globalStore.set(launcherKindAtom, kind);
    globalStore.set(launcherRestoredAtom, prefill == null && draftShown(keptDraft()));
    globalStore.set(launcherPrefillAtom, prefill ?? null);
    // a later New never inherits ticked chunks: a prefill's own are set when the dialog applies it
    globalStore.set(launcherChunksAtom, NO_CHUNKS);
    // the dialog takes a new prefill's handback when it applies it; an earlier open's is no longer this one's
    globalStore.set(launcherHandbackAtom, null);
    globalStore.set(launcherOwnProjectAtom, project ?? null);
    if (project != null) {
        pickLauncherProject(project, globalStore.get(launcherProjectAtom));
    }
    globalStore.set(model.launcherAtom, door);
}

// The agent half, prefilled: a council direction's Work on (docs/superpowers/specs/2026-11-05-jarvis-revamp-design.md,
// decision 8). It opens on the agent kind with `project` picked (the registered project's name; undefined leaves the
// pick as it was) and the Task box holding `task`, which replaces whatever a close kept there. It never spawns: the
// person picks harness and model and starts it in the dialog. openLauncher's prefill is a run's, so this is its own way.
export function openAgentLauncher(model: LauncherModel, input: { project?: string; task: string }): void {
    openLauncher(model, "agent", undefined, input.project);
    globalStore.set(launcherTaskAtom, input.task);
    // the Task box is this open's own text, not a draft a close kept
    globalStore.set(launcherRestoredAtom, false);
}

// The app bar's one New button: no door of its own, so it opens on whichever half the last open left picked.
export function reopenLauncher(model: LauncherModel): void {
    openLauncher(model, globalStore.get(launcherKindAtom));
}

// Every way out keeps the draft; that is what lets a click outside close the dialog. An open popover is not draft, the
// resume pick is kept only for RESUME_PICK_KEEP_MS, and a prefill's handback goes: the next New is no caller's run.
export function closeLauncher(model: LauncherModel): void {
    closedAt = Date.now();
    closeSessionSearch();
    closeAddMenu();
    globalStore.set(launcherBranchListAtom, false);
    globalStore.set(launcherModelMenuAtom, false);
    globalStore.set(launcherHandbackAtom, null);
    globalStore.set(model.launcherAtom, null);
}

// The header's Clear: what a close kept goes; the pick, the project and the commands stay. The plan path is set
// directly, not through setPlanPath, which would mark the run config as touched by hand.
export function clearLauncherDraft(): void {
    globalStore.set(launcherTaskAtom, "");
    globalStore.set(launcherGoalAtom, "");
    globalStore.set(planPathAtom, "");
    // the path a prefill picked is gone with the rest of the draft: nothing keeps the start against a reset any more
    globalStore.set(startPickedAtom, false);
    globalStore.set(launcherPrototypeAtom, "");
    globalStore.set(launcherSpecPathAtom, "");
    globalStore.set(launcherBrainstormAtom, null);
    globalStore.set(launcherChunksAtom, NO_CHUNKS);
    globalStore.set(launcherPrefillNoteAtom, "");
    globalStore.set(launcherWorktreeAtom, false);
    globalStore.set(launcherBranchAtom, null);
    globalStore.set(launcherResumeAtom, null);
    globalStore.set(launcherSearchedAtom, null);
    globalStore.set(launcherAccountAtom, null);
    clearDraftAttachments(LAUNCHER_DRAFT);
    globalStore.set(launcherParkedIdAtom, null);
    globalStore.set(launcherRestoredAtom, false);
}

// A launch consumed the draft. Hand-edited commands go with it, and so does the When pick (Clear leaves it, as it leaves
// the shape: it empties text); the pick, the project and the flags stay.
export function endLauncherDraft(): void {
    clearLauncherDraft();
    globalStore.set(launcherCommandAtom, {});
    globalStore.set(launcherWhenAtom, WHEN_START);
}

// The When row's suggestion, asked of wavesrv (RunStartSuggestCommand). The answer of a call that is no longer the newest
// is dropped: the goal, the plan, the project or the spec moved on, and an older call can land after a newer one.
let checkSeq = 0;

function errorText(e: unknown): string {
    return e instanceof Error ? e.message : String(e);
}

/** The inputs changed and the next check waits out its pause: the row reads Checking… at once, and an answer still on its
 *  way, which is for the old inputs, is dropped. */
export function markRunStartChecking(): void {
    checkSeq++;
    globalStore.set(launcherWhenAtom, startChecking);
}

/** Asks for the suggestion and applies it unless the person has already picked a choice by hand (launcherwhen.ts). Never
 *  throws and never holds the Start button: a failed call reads Couldn't check: … and leaves Run now. */
export async function checkRunStart(input: CommandRunStartSuggestData): Promise<void> {
    const seq = ++checkSeq;
    globalStore.set(launcherWhenAtom, startChecking);
    try {
        const suggestion = await RpcApi.RunStartSuggestCommand(TabRpcClient, input);
        if (seq === checkSeq) {
            globalStore.set(launcherWhenAtom, (state) => applySuggestion(state, suggestion));
        }
    } catch (e) {
        if (seq !== checkSeq) {
            return;
        }
        console.warn("launcher: the run start suggestion failed", e);
        globalStore.set(launcherWhenAtom, (state) => failChecking(state, errorText(e)));
    }
}

export function pickWhen(choice: WhenChoice): void {
    globalStore.set(launcherWhenAtom, (state) => pickChoice(state, choice));
}

export function tickWhen(runId: string): void {
    globalStore.set(launcherWhenAtom, (state) => toggleTick(state, runId));
}

// A different project re-defaults the worktree branch to that project's checked-out one: a branch typed for one repo
// means nothing in another. `current` is the project on show, which "" in the atom also names.
export function pickLauncherProject(name: string, current: string): void {
    if (name === current) {
        return;
    }
    globalStore.set(launcherProjectAtom, name);
    globalStore.set(launcherBranchAtom, null);
    // another project may run on an account of its own: the footer starts on it again
    globalStore.set(launcherAccountAtom, null);
    // a session belongs to one project: coming back to this one starts on "New session"
    globalStore.set(launcherResumeAtom, null);
    // the search is scoped to the project
    closeSessionSearch();
}

// Another runtime offers other sessions, so the resume pick goes with the switch. The runtime already on show keeps it.
export function pickLauncherRuntime(runtime: Runtime): void {
    if (runtime === globalStore.get(launcherRuntimeAtom)) {
        return;
    }
    globalStore.set(launcherRuntimeAtom, runtime);
    globalStore.set(launcherResumeAtom, null);
    // the search is scoped to the agent
    closeSessionSearch();
}

// The last tool picked is remembered for the next open, as the agent row is.
export function pickLauncherTool(id: string): void {
    globalStore.set(launcherToolAtom, id);
}

// What the Resume list is loaded for. A load answered after another load began is not this list's, so each answer is
// checked against these before it lands.
let pageScope = { runtime: "" as Runtime | "", projectPath: "" };
let loadSeq = 0;

// The first page of one runtime's sessions in one project, replacing the list: a scan of transcripts on disk is read
// once per open and per switch, and a stale list offers a session that has moved on.
export async function loadLauncherSessions(runtime: Runtime, projectPath: string): Promise<void> {
    const key = resumeScopeKey(runtime, projectPath);
    const seq = ++loadSeq;
    pageScope = { runtime, projectPath };
    if (key === "") {
        globalStore.set(launcherPageAtom, { key, cursor: "", loading: false });
        return;
    }
    globalStore.set(launcherPageAtom, { key, cursor: "", loading: true });
    try {
        const rtn = await RpcApi.GetRecentSessionsCommand(TabRpcClient, {
            runtime,
            projectpath: projectPath,
            limit: RESUME_PAGE,
        });
        if (seq !== loadSeq) {
            return;
        }
        globalStore.set(launcherSessionsAtom, rtn.sessions ?? []);
        globalStore.set(launcherPageAtom, { key, cursor: rtn.nextcursor ?? "", loading: false });
    } catch {
        // a failed scan offers no resume, never breaks the dialog
        if (seq === loadSeq) {
            globalStore.set(launcherSessionsAtom, []);
            globalStore.set(launcherPageAtom, { key, cursor: "", loading: false });
        }
    }
}

// The next older page, appended. One request at a time; nothing once the cursor is "".
export async function loadMoreLauncherSessions(): Promise<void> {
    const page = globalStore.get(launcherPageAtom);
    if (page.loading || page.cursor === "" || page.key === "") {
        return;
    }
    const seq = loadSeq;
    globalStore.set(launcherPageAtom, { ...page, loading: true });
    try {
        const rtn = await RpcApi.GetRecentSessionsCommand(TabRpcClient, {
            runtime: pageScope.runtime,
            projectpath: pageScope.projectPath,
            limit: RESUME_PAGE,
            cursor: page.cursor,
        });
        if (seq !== loadSeq) {
            return;
        }
        globalStore.set(launcherSessionsAtom, (prev) => appendPage(prev ?? [], rtn.sessions ?? []));
        globalStore.set(launcherPageAtom, { key: page.key, cursor: rtn.nextcursor ?? "", loading: false });
    } catch {
        // an error ends the loading: a retry on every scroll would loop
        if (seq === loadSeq) {
            globalStore.set(launcherPageAtom, { key: page.key, cursor: "", loading: false });
        }
    }
}

// A prefill waits for the project list: read too early, its project would not be found and would be dropped for good.
export function applyLauncherPrefill(projectNames: string[]): boolean {
    const prefill = globalStore.get(launcherPrefillAtom);
    if (prefill == null || projectNames.length === 0) {
        return false;
    }
    globalStore.set(launcherPrefillAtom, null);
    globalStore.set(launcherHandbackAtom, prefill.handback ?? null);
    const p = prefillToLaunch(prefill, projectNames);
    if (p.picked != null) {
        pickLauncherProject(p.picked, globalStore.get(launcherProjectAtom));
    }
    // A prefill (a brainstorm's Approve, a canvas's Build this…) is a door, like the dialog's Orchestrate row: it must
    // not mark the run config touched by hand, or the project's saved profile (Approvals, workers, width) never fills
    // the dialog. pickRunShape keeps its shape over the profile's, and pickPlanStart a plan start, for the same reason.
    pickRunShape(p.shape);
    // a plan start fills the plan field and, like the shape, outlives the dialog's own project reset and the profile arriving
    // (runconfigstore.ts startPickedAtom); a prefill that starts from a goal drops an earlier prefill's plan start
    if (p.start === "plan") {
        pickPlanStart(p.planPath ?? "");
    } else {
        pickGoalStart();
    }
    globalStore.set(launcherGoalAtom, p.goal);
    globalStore.set(launcherPrototypeAtom, p.prototype);
    globalStore.set(launcherSpecPathAtom, p.specPath ?? "");
    globalStore.set(launcherBrainstormAtom, p.brainstorm ?? null);
    globalStore.set(launcherChunksAtom, p.chunks ?? NO_CHUNKS);
    globalStore.set(launcherPrefillNoteAtom, p.note ?? "");
    // a new run is no earlier draft's pick: the row asks again for its own (its inputs have just changed)
    globalStore.set(launcherWhenAtom, WHEN_START);
    return true;
}

// The prefill's handback, once, when the dialog starts the run it was for: a later start from the same dialog is no one's.
export function takeLauncherHandback(): RunHandback | null {
    const handback = globalStore.get(launcherHandbackAtom);
    globalStore.set(launcherHandbackAtom, null);
    return handback;
}

// The handback without taking it: a queued start that fails stays in the dialog, so the next try still has it.
export function peekLauncherHandback(): RunHandback | null {
    return globalStore.get(launcherHandbackAtom);
}

// One launch at a time: a held Enter repeats the keydown, and each would start another agent.
export function beginLauncherLaunch(): boolean {
    if (globalStore.get(launcherBusyAtom)) {
        return false;
    }
    globalStore.set(launcherBusyAtom, true);
    return true;
}

export function endLauncherLaunch(): void {
    globalStore.set(launcherBusyAtom, false);
}
