// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Settings → Claude account model: which running agents a switch offers to restart, and the last
// known quota a row shows for each account. Switching itself is a settings write (claude:activeaccount);
// wavesrv applies it to its own environment, so anything spawned afterwards runs on the new account. A
// running agent only moves when it is respawned: restartOnAccount resumes its session in the same block.
// See docs/superpowers/specs/2026-10-07-claude-account-switch-design.md.

import * as WOS from "@/app/store/wos";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { formatAgeShort, type AgentState, type AgentVM } from "./agentsviewmodel";
import { resumeArgsForClaude, sessionIdFromTranscript } from "./launch";
import { normalizeEmail, savedWindows, type ClaudeIdentity, type SavedSnapshot } from "./ratelimitstore";
import { agentProject, NO_LINEAGE, type Lineage } from "./runlineage";

export interface RestartCandidate {
    tabId: string;
    blockId: string;
    name: string;
    sessionId: string;
    checked: boolean;
    state: AgentState;
    project?: string; // the folder the dialog files it under: a run's agents take their lead's project
    run?: { id: string; title: string }; // the orchestrator run it leads or works for (keyed by the lead's run id)
    role?: string; // its part in that run: "lead", a task id, or a stage role
}

// Claude agents a switch to `newActive` can move: ones with a block to respawn and a session to resume,
// not already on that account. Background agents have no block and keep the old account until they end;
// terminals are not agents. A sleeping agent is left out: it has no process to move, its wake starts it on the active
// account, and a forced restart would run it with its sleep mark still set. Only idle ones start checked — a restart
// cuts a working turn short and drops an asking agent's pending question. `lineage` files each one under its project
// and run.
export function restartCandidates(
    agents: AgentVM[],
    newActive: string,
    lineage: Lineage = NO_LINEAGE
): RestartCandidate[] {
    const out: RestartCandidate[] = [];
    for (const a of agents) {
        if ((a.agent || "claude") !== "claude" || (a.kind != null && a.kind !== "agent") || a.sleeping != null) {
            continue;
        }
        const sessionId = sessionIdFromTranscript(a.transcriptPath);
        if (!a.blockId || !sessionId || (a.usage?.account || "") === newActive) {
            continue;
        }
        const c: RestartCandidate = {
            tabId: a.id,
            blockId: a.blockId,
            name: a.name,
            sessionId,
            checked: a.state === "idle",
            state: a.state,
        };
        const project = agentProject(lineage, agents, a);
        if (project) {
            c.project = project;
        }
        const role = lineage.roles[a.id];
        const runId = role == null ? undefined : role.kind === "lead" ? role.runId : role.leadRunId;
        const info = runId ? lineage.runs[runId] : undefined;
        if (role != null && info != null) {
            c.run = { id: info.runId, title: info.title || info.runId.slice(0, 8) };
            c.role = role.kind === "lead" ? "lead" : role.kind === "worker" ? role.taskId : role.stageRole;
        }
        out.push(c);
    }
    return out;
}

export interface RestartRunGroup {
    id: string;
    title: string;
    items: RestartCandidate[]; // its lead first, then the rest in the order given
}

export interface RestartProjectGroup {
    project: string; // "" for agents with no project
    agents: RestartCandidate[]; // the ones that work for no run
    runs: RestartRunGroup[];
}

// The restart dialog's tree: a folder per project (by name, the no-project one last), holding its plain agents and
// then a section per run. A run's agents sit in their lead's project, so a run never splits across two folders.
export function groupRestartCandidates(candidates: RestartCandidate[]): RestartProjectGroup[] {
    const groups = new Map<string, RestartProjectGroup>();
    for (const c of candidates) {
        const project = c.project ?? "";
        let g = groups.get(project);
        if (g == null) {
            g = { project, agents: [], runs: [] };
            groups.set(project, g);
        }
        const of = c.run;
        if (of == null) {
            g.agents.push(c);
            continue;
        }
        let run = g.runs.find((r) => r.id === of.id);
        if (run == null) {
            run = { id: of.id, title: of.title, items: [] };
            g.runs.push(run);
        }
        if (c.role === "lead") {
            run.items.unshift(c);
        } else {
            run.items.push(c);
        }
    }
    return [...groups.values()].sort(
        (a, b) => Number(a.project === "") - Number(b.project === "") || a.project.localeCompare(b.project)
    );
}

export type CheckState = "all" | "some" | "none";

// What a group's checkbox shows for the `ids` under it: rows already resumed are left out, as they can no longer be
// picked; "none" when nothing is left.
export function groupCheckState(
    ids: readonly string[],
    checked: Readonly<Record<string, boolean>>,
    done: Readonly<Record<string, boolean>>
): CheckState {
    const open = ids.filter((id) => !done[id]);
    const n = open.filter((id) => checked[id]).length;
    return n === 0 ? "none" : n === open.length ? "all" : "some";
}

// A group's checkbox clicked: a group with every open row checked clears them, anything else checks them all.
// Resumed rows keep their value.
export function toggleGroup(
    ids: readonly string[],
    checked: Readonly<Record<string, boolean>>,
    done: Readonly<Record<string, boolean>>
): Record<string, boolean> {
    const value = groupCheckState(ids, checked, done) !== "all";
    const next = { ...checked };
    for (const id of ids) {
        if (!done[id]) {
            next[id] = value;
        }
    }
    return next;
}

export interface RowQuota {
    fivehourpct?: number;
    weekpct?: number;
    capturedAt: number;
}

// The account's last snapshot, with a window that has rolled over since reading 0; null when no agent
// on it has reported yet. `key` is the account's claudeQuotaKey, so a token account tied to the email of
// an account that was once the /login one shows that account's snapshot.
export function rowQuota(saved: Record<string, SavedSnapshot>, key: string, now: number): RowQuota | null {
    const s = saved[key];
    if (s == null) {
        return null;
    }
    const { fivehour, week } = savedWindows(s, now);
    return { fivehourpct: fivehour.pct, weekpct: week.pct, capturedAt: s.capturedAt };
}

// The name the person gave the /login account with this email, "" when it has none.
export function loginAccountAlias(identity: ClaudeIdentity, email: string = identity.loginEmail): string {
    return identity.loginNames?.[normalizeEmail(email)] ?? "";
}

// The Default account's name: the one the person gave it, else its /login email, else "Claude login". `sessionEmail`
// is the /login account a session started on, when that may differ from the current one.
export function defaultAccountName(identity: ClaudeIdentity, sessionEmail?: string): string {
    const email = sessionEmail?.trim() || identity.loginEmail.trim();
    return loginAccountAlias(identity, email) || email || "Claude login";
}

// The account a new claude launch runs on, for the New dialog's footer: the active token account's label, else
// Default's name. "" while /login is the only account (no account holds a token), so nothing is shown.
// `activeId` is activeClaudeAccountAtom ("" for Default).
export function launchAccountName(activeId: string, identity: ClaudeIdentity): string {
    if (!identity.accounts.some((a) => !a.notoken)) {
        return "";
    }
    const account = identity.accounts.find((a) => a.id === activeId);
    return account != null ? account.label : defaultAccountName(identity);
}

// The New dialog's pick of Default for one launch (claudeaccount.DefaultPick in Go); account ids start with "a".
export const DEFAULT_ACCOUNT_PICK = "login";

// The block meta key a launch's account pick rides on, read by wavesrv at spawn (blockcontroller MetaKey_ClaudeAccount).
export const CLAUDE_ACCOUNT_META = "agent:claudeaccount";

export interface AccountChoice {
    pick: string; // DEFAULT_ACCOUNT_PICK or an account id
    id: string; // the account it runs on, "" for Default
    label: string;
}

// The accounts the New dialog's footer offers a claude launch: Default, then each account that still holds its token.
// Empty while /login is the only account, so there is nothing to pick.
export function launchAccountChoices(identity: ClaudeIdentity): AccountChoice[] {
    const own = identity.accounts.filter((a) => !a.notoken);
    if (own.length === 0) {
        return [];
    }
    return [
        { pick: DEFAULT_ACCOUNT_PICK, id: "", label: defaultAccountName(identity) },
        ...own.map((a) => ({ pick: a.id, id: a.id, label: a.label })),
    ];
}

// The account id ("" for Default) a launch runs on: the dialog's pick while it is still on offer, else `fallbackId`
// (the project's account or the active one, projectLaunchAccount).
export function pickedLaunchAccount(pick: string | null, choices: AccountChoice[], fallbackId: string): string {
    const choice = pick == null ? undefined : choices.find((c) => c.pick === pick);
    return choice != null ? choice.id : fallbackId;
}

// The meta a launch writes for its account: the pick only when it moves the launch off what it would run on anyway,
// so an agent on the usual account stays free to follow a later switch.
export function accountLaunchMeta(accountId: string, fallbackId: string): Record<string, string> {
    if (accountId === fallbackId) {
        return {};
    }
    return { [CLAUDE_ACCOUNT_META]: accountId === "" ? DEFAULT_ACCOUNT_PICK : accountId };
}

// The meta a held agent starts with: the pick it was held with (ParkedLaunch.account, accountLaunchMeta's value), so
// Start now runs it on the account the dialog showed; none leaves it on its usual account.
export function heldAccountMeta(pick: string | undefined): Record<string, string> {
    return pick ? { [CLAUDE_ACCOUNT_META]: pick } : {};
}

// The account a project is tied to (ProjectKeywords.claudeaccount): "" for the /login account (DEFAULT_ACCOUNT_PICK),
// an account id while that account is still on this machine with its token, null when the project follows the active
// account (untied, or tied to an account that is gone).
export function projectOwnAccount(
    projectAccount: string | undefined,
    accounts: { id: string; notoken?: boolean }[]
): string | null {
    const own = projectAccount ?? "";
    if (own === DEFAULT_ACCOUNT_PICK) {
        return "";
    }
    if (own !== "" && accounts.some((a) => a.id === own && !a.notoken)) {
        return own;
    }
    return null;
}

// The account a launch into a project runs on: the project's own account (projectOwnAccount), else the active one.
// wavesrv makes the same choice at spawn time (claudeaccount.ProjectLaunchEnv).
export function projectLaunchAccount(
    activeId: string,
    projectAccount: string | undefined,
    accounts: { id: string; notoken?: boolean }[]
): string {
    return projectOwnAccount(projectAccount, accounts) ?? activeId;
}

// The projects that run on an account of their own, by name: a switch of the active account does not move their
// agents, so its restart dialog leaves them out.
export function projectsWithOwnAccount(
    projects: Record<string, ProjectKeywords> | null | undefined,
    accounts: { id: string; notoken?: boolean }[]
): Set<string> {
    const out = new Set<string>();
    for (const [name, p] of Object.entries(projects ?? {})) {
        if (projectOwnAccount(p?.claudeaccount, accounts) != null) {
            out.add(name);
        }
    }
    return out;
}

// A window at or past this is about to run out.
export const QUOTA_WARN_PCT = 90;

function pctText(pct: number | undefined): string {
    return pct == null ? "—" : `${Math.round(pct)}%`;
}

// A row's quota line, and whether either window is at QUOTA_WARN_PCT or more.
export function quotaLine(q: RowQuota | null, now: number): { text: string; warn: boolean } {
    if (q == null) {
        return { text: "Not used yet", warn: false };
    }
    return {
        text: `5h ${pctText(q.fivehourpct)} · week ${pctText(q.weekpct)} · ${formatAgeShort(now - q.capturedAt)} ago`,
        warn: (q.fivehourpct ?? 0) >= QUOTA_WARN_PCT || (q.weekpct ?? 0) >= QUOTA_WARN_PCT,
    };
}

// The Add account dialog's steps: sign-in (the live `claude setup-token`), paste, then naming the account.
export type AddStep =
    | { kind: "signin" }
    | { kind: "paste"; busy: boolean; error: string | null }
    | { kind: "name"; account: ClaudeAccountData }
    | { kind: "error"; message: string };

export type AddAction =
    | { type: "init" }
    | { type: "paste" }
    | { type: "back" }
    | { type: "saving" }
    | { type: "refused"; message: string }
    | { type: "added"; account: ClaudeAccountData }
    | { type: "failed"; message: string };

export function addAccountStep(s: AddStep | undefined, a: AddAction): AddStep {
    switch (a.type) {
        case "init":
        case "back":
            return { kind: "signin" };
        case "paste":
            return { kind: "paste", busy: false, error: null };
        case "saving":
            return s?.kind === "paste" ? { ...s, busy: true, error: null } : (s ?? { kind: "signin" });
        case "refused":
            return { kind: "paste", busy: false, error: a.message };
        case "added":
            return { kind: "name", account: a.account };
        case "failed":
            return { kind: "error", message: a.message };
    }
}

// The emails to offer when tying a token account to one: the /login account's, and every account whose
// snapshot arcterm has saved (the ones it has seen). Sorted, no duplicates.
export function knownClaudeEmails(saved: Record<string, SavedSnapshot>, identity: ClaudeIdentity): string[] {
    const emails = new Set<string>();
    const login = normalizeEmail(identity.loginEmail);
    if (login) {
        emails.add(login);
    }
    for (const key of Object.keys(saved)) {
        const email = key.startsWith("claude:") ? key.slice("claude:".length) : "";
        if (email.includes("@")) {
            emails.add(email);
        }
    }
    return [...emails].sort();
}

// The first turn of an agent a switch resumed mid-turn, as the boot's restoreNudge (agentrestore.go) is after a
// restart: without it the resumed agent waits at its prompt for someone to type "continue".
export const ACCOUNT_SWITCH_NUDGE =
    "The Claude account was switched while you were working, and your process was restarted on the new account. Check the working tree and your last steps, then carry on where you left off. If you were waiting on the person, for a permission or an answer, ask again.";

// The nudge a resume owes an agent: one cut off mid-turn, by its state or its block's agent:inturn mark (which a
// turn a usage limit ended keeps, as no Stop reports it); none for one whose turn was over.
export function accountSwitchNudge(state: AgentState, inTurn: boolean): string | undefined {
    return state !== "idle" || inTurn ? ACCOUNT_SWITCH_NUDGE : undefined;
}

// The block meta a restart writes: the resume args and the account pick. With no `account` the restart follows the
// active account, so an account picked at the agent's launch goes (a null deletes the key). With one (the id, "" for
// Default) the agent is pinned to that account, whatever is active, the way a launch's own pick is.
export function restartMeta(sessionId: string, baseArgs: string[], account?: string): Record<string, unknown> {
    return {
        "cmd:args": resumeArgsForClaude(sessionId, baseArgs),
        [CLAUDE_ACCOUNT_META]: account == null ? null : account === "" ? DEFAULT_ACCOUNT_PICK : account,
    };
}

// Respawn the agent's block as `claude --resume <session>`, the same sequence as
// TermViewModel.forceRestartController. The new process starts from wavesrv's current environment, so
// it runs on whichever account is active now, unless `account` names one (the Chat usage strip moves one agent to the
// account it picked, even before wavesrv has applied the setting).
export async function restartOnAccount(c: RestartCandidate, account?: string): Promise<void> {
    const oref = WOS.makeORef("block", c.blockId);
    const block = WOS.getObjectValue<Block>(oref) ?? (await WOS.reloadWaveObject<Block>(oref));
    if (block == null) {
        throw new Error("block not found");
    }
    // read before the destroy: the old process's exit clears the mark
    const nudge = accountSwitchNudge(c.state, block.meta?.["agent:inturn"] === true);
    const baseArgs = (block.meta?.["agent:baseargs"] as string[] | undefined) ?? [];
    const meta = restartMeta(c.sessionId, baseArgs, account);
    await RpcApi.SetMetaCommand(TabRpcClient, { oref, meta });
    await RpcApi.ControllerDestroyCommand(TabRpcClient, c.blockId);
    await RpcApi.ControllerResyncCommand(TabRpcClient, {
        tabid: c.tabId,
        blockid: c.blockId,
        forcerestart: true,
        rtopts: block.runtimeopts,
        nudge,
    });
}
