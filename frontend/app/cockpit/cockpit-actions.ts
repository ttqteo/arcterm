// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
import { pushToast } from "@/app/cockpit/notificationstore";
import { atoms } from "@/app/store/global-atoms";
import { globalStore } from "@/app/store/jotaiStore";
import { BlockService, WorkspaceService } from "@/app/store/services";
import * as WOS from "@/app/store/wos";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { showTerminal } from "@/app/view/agents/agentcenter";
import { AgentsViewModel } from "@/app/view/agents/agents";
import {
    asleepLaunchMeta,
    SLEEPABLE_AGENTS,
    sleepingOf,
    wakeAgent,
    wakeErrorToast,
    type AsleepLaunch,
} from "@/app/view/agents/agentsleep";
import { submitToAgent } from "@/app/view/agents/agentsubmit";
import {
    backgroundAttachCommand,
    launchTitle,
    type AgentVM,
    type PendingLaunch,
} from "@/app/view/agents/agentsviewmodel";
import { backgroundAgentsAtom } from "@/app/view/agents/backgroundagentsstore";
import { SESSION_BRAINSTORM } from "@/app/view/agents/brainstormstore";
import { pendsAsBubble } from "@/app/view/agents/chatpending";
import { addPending } from "@/app/view/agents/chatpendingstore";
import { closeAnswered, isClosing } from "@/app/view/agents/closingstore";
import { buildLaunchMeta, runtimeCreatesAgentPanel, type Runtime } from "@/app/view/agents/launch";
import { launchTitlesAtom } from "@/app/view/agents/launchtitles";
import { archivedSession, nextToReopen, recentlyClosedAtom, sessionById } from "@/app/view/agents/recentlyclosed";
import {
    loadSessionsArchive,
    sessionHolder,
    sessionsArchiveAtom,
    storedSessionHolders,
    type StoredAgentBlock,
} from "@/app/view/agents/sessionsarchivestore";
import { reopenLaunchOpts } from "@/app/view/agents/sessionsruns";

export interface LaunchAgentOpts {
    runtime: Runtime;
    startupCommand: string;
    startupArgs?: string[]; // exact argv (pi resume path); forwarded verbatim when present
    task: string;
    extraArgs?: string[]; // argv after the task (codex --image); forwarded to buildLaunchMeta
    projectPath: string;
    projectName: string; // labels the roster row + carries project scope
    branch?: string;
    resumePath?: string; // pi transcript path; preflighted before any worktree/tab is created
    // the transcript of the session this launch resumes: when a tab already holds it, awake or asleep, the launch goes
    // to that tab instead of opening a second one (goToHolder)
    resumeOf?: string;
    // a Chat fork: the transcript it resumes (session:forkof), which Chat shows until the fork's own file is written,
    // and when it was made (session:forkedat)
    forkOf?: string;
    forkedAt?: number;
    label?: string; // the session's name in the roster (session:label), e.g. the initiative it works on
    effortORef?: string; // the initiative it works on (session:effort), "effort:<oid>"
    // the brainstorm.json it carries on (session:brainstorm): attached up front, since the agent's hook reveals the pane
    // only when its own write creates the file, and a resumed brainstorm's file already exists (resumeLaunch)
    brainstormFile?: string;
    // open asleep: the tab is made with its resume command and marked asleep, so it shows the session's transcript and
    // starts on Wake or a message (asleepLaunchMeta). Its process never starts here.
    asleep?: AsleepLaunch;
    toolId?: string; // a terminal opened from the tool library (block meta tool:id); startupCommand is its command line
    // false leaves the launch in the background and the person where they are: a tool opened into the panel under the
    // agent, a judge launched for a pair (pairlaunch.ts), or an agent the New dialog starts with a task (launchfocus.ts).
    // Its pane mounts hidden and starts there (panemounts.ts). Every other launch, a plain terminal's too, takes the
    // Agent surface's focus (see below).
    focus?: boolean;
    // block meta for the Claude account the New dialog picked for this launch (claudeaccount.ts accountLaunchMeta)
    accountMeta?: Record<string, string>;
    // environment the launched process gets on top of the block's own (block meta cmd:env), e.g. a judge's
    // CLAUDE_CODE_ENTRYPOINT (pairlaunch.ts JUDGE_ENV)
    env?: Record<string, string>;
}

// A new tab and the id of the term block it opens with, for the caller to configure with SetMeta before the block
// renders. Used for every launch, and by an install, which starts its own block (toolsstore.ts installTool).
export async function createTermTab(tabName: string): Promise<{ tabId: string; blockId: string }> {
    const ws = globalStore.get(atoms.workspace);
    if (ws?.oid == null) {
        throw new Error("no active workspace");
    }
    const tabId = await WorkspaceService.CreateTab(ws.oid, tabName, false);
    const tab = globalStore.get(WOS.getWaveObjectAtom<Tab>(WOS.makeORef("tab", tabId)));
    const blockId = tab?.blockids?.[0];
    if (blockId == null) {
        throw new Error("new tab has no block");
    }
    return { tabId, blockId };
}

// Launch a runtime as its OWN session tab. Agent runtimes get a pending roster row; terminals only
// open in the Agent surface's centre. We do NOT setActiveTab — the cockpit stays on the
// Agents tab; the agent's process starts when its terminal mounts in the focus pane. The new tab's
// default term block is reconfigured via SetMeta before it renders, so meta is honored at controller
// start (the backend starts controllers lazily on the first terminal-view resync).
export async function launchAgent(model: AgentsViewModel, opts: LaunchAgentOpts): Promise<string> {
    const holder =
        sessionHolder(globalStore.get(model.agentsAtom), opts.resumeOf) ?? (await storedHolder(model, opts.resumeOf));
    if (holder) {
        await goToHolder(model, holder, opts.task.trim());
        return holder.id;
    }
    // Pi --session creates a session when the path is missing; a stale archived entry must never reach
    // that behavior, so a resumePath that no longer exists on disk aborts before anything is created.
    if (opts.resumePath) {
        try {
            await RpcApi.FileInfoCommand(TabRpcClient, { info: { path: opts.resumePath } });
        } catch {
            throw new Error(`Pi session no longer exists: ${opts.resumePath}`);
        }
    }
    const isTerminal = opts.runtime === "terminal";
    let cwd = opts.projectPath;
    if (!isTerminal && opts.branch?.trim()) {
        const rtn = await RpcApi.CreateWorktreeCommand(TabRpcClient, {
            projectpath: opts.projectPath,
            branch: opts.branch.trim(),
        });
        cwd = rtn.worktreepath;
    }
    // A terminal needs a cmd:cwd so the session sidebar detects it as a term session (buildLaunchMeta
    // only sets cmd:cwd when cwd is truthy); "~" falls back to the home dir on the backend.
    if (isTerminal && !cwd) {
        cwd = "~";
    }
    const { tabId, blockId } = await createTermTab(opts.projectName);
    const blockORef = WOS.makeORef("block", blockId);
    await RpcApi.SetMetaCommand(TabRpcClient, {
        oref: blockORef,
        meta: {
            ...buildLaunchMeta({
                runtime: opts.runtime,
                startupCommand: opts.startupCommand,
                startupArgs: opts.startupArgs,
                task: opts.task,
                extraArgs: opts.extraArgs,
                cwd,
                toolId: opts.toolId,
            }),
            ...(opts.asleep ? asleepLaunchMeta(opts.asleep) : {}),
            ...opts.accountMeta,
            ...(opts.env ? { "cmd:env": opts.env } : {}),
        },
    });
    // Refresh the frontend's cached block object. getWaveObjectAtom does a one-time fetch and does
    // NOT subscribe, so the session sidebar's read of this block stays pinned to the pre-SetMeta
    // shell meta — leaving it without cmd:cwd, so the tab never enters the agent roster (the agent
    // renders as a bare terminal and the cockpit panel stays empty). Reload so the roster sees cmd.
    await WOS.reloadWaveObject(blockORef);
    // steering and skills are launch-time, for every runtime: a harness must never start against
    // a stale region. fire-and-forget — a sync failure must not block the launch, but it must be seen.
    void RpcApi.AgentSyncApplyCommand(TabRpcClient, { dryrun: false }).catch((e) =>
        pushToast({
            level: "warn",
            title: "Instructions not synced",
            message: `Harness sync failed: ${e instanceof Error ? e.message : String(e)}. Setup → Instructions has Sync now.`,
        })
    );
    const agentPanel = runtimeCreatesAgentPanel(opts.runtime);
    const tabMeta: MetaType = agentPanel
        ? { "session:agent": opts.runtime, "session:project": opts.projectName }
        : { "session:project": opts.projectName };
    if (opts.label) {
        tabMeta["session:label"] = opts.label;
    }
    if (opts.effortORef) {
        tabMeta["session:effort"] = opts.effortORef;
    }
    if (opts.brainstormFile) {
        tabMeta[SESSION_BRAINSTORM] = opts.brainstormFile;
    }
    if (opts.forkOf) {
        tabMeta["session:forkof"] = opts.forkOf;
    }
    if (opts.forkedAt) {
        tabMeta["session:forkedat"] = opts.forkedAt;
    }
    await RpcApi.SetMetaCommand(TabRpcClient, { oref: WOS.makeORef("tab", tabId), meta: tabMeta });
    // an agent opened asleep is on the roster at once (sleepingStatus): it never reports in, so no pending row waits on it
    if (agentPanel && !opts.asleep) {
        // a resume's conversation is on disk already: its booting row reads it, so Chat shows it while the harness loads
        const resumedTranscript = opts.resumeOf || opts.resumePath || opts.forkOf;
        const first = opts.task.trim();
        const pending: PendingLaunch = {
            tabId,
            blockId,
            name: opts.label || launchTitle(opts.task) || opts.projectName,
            project: opts.projectName,
            ts: Date.now(),
            runtime: opts.runtime,
            ...(resumedTranscript ? { transcriptPath: resumedTranscript } : {}),
            // a resume with no message only loads and waits at its prompt: it reads resuming until it reports idle
            ...(resumedTranscript && !first ? { resuming: true } : {}),
        };
        globalStore.set(model.pendingLaunchesAtom, [...globalStore.get(model.pendingLaunchesAtom), pending]);
        // a new session keeps that name once its row reports in, until its own title arrives (a resume has its title)
        const fromTask = launchTitle(opts.task);
        if (fromTask && !opts.label && !resumedTranscript) {
            globalStore.set(launchTitlesAtom, { ...globalStore.get(launchTitlesAtom), [tabId]: fromTask });
        }
        // the task it starts on is its first message: Chat shows it as yours while the harness starts, until the
        // transcript holds it (a /command is a command row there, never a bubble)
        if (first && pendsAsBubble(first)) {
            // nothing runs yet for it to queue behind: it reads Starting…, then Sending…
            addPending(tabId, first, [], false);
        }
    }
    // A launch foregrounds into the Agent surface, to show what was asked for: an agent, and a plain terminal too, a
    // peer of the agents in its project's folder that takes the centre as they do. One launched with focus: false (a
    // tool opened into the panel, a pair's judge, a New agent with a task) leaves the user where they are: a pane that
    // opens after the first load mounts at once, hidden, and starts its process there.
    if (opts.focus !== false) {
        globalStore.set(model.focusIdAtom, tabId);
        globalStore.set(model.surfaceAtom, "agent");
        // a resumed session opens its new tab over the transcript it was resumed from
        showTerminal();
        // and its terminal takes the keyboard: from the Agent surface itself nothing else moves focus there (the
        // arrival hand-off only runs on a surface switch), and the New agent dialog's restore lands on the old
        // cell's hidden xterm or the button that opened it. Not one opened asleep: it has no process to type into.
        if (!opts.asleep) {
            globalStore.set(model.typingFollowsAtom, tabId);
        }
    }
    return tabId;
}

// starting: its process runs but it has not reported in yet (a resume can take a minute or two to draw anything)
type Holder = Pick<AgentVM, "id" | "name" | "blockId" | "sleeping"> & { starting?: boolean };

// every block of the workspace's tabs that the store has loaded, with its meta
function storedBlocks(): StoredAgentBlock[] {
    const out: StoredAgentBlock[] = [];
    for (const tabId of globalStore.get(atoms.workspace)?.tabids ?? []) {
        const tab = WOS.getObjectValue<Tab>(WOS.makeORef("tab", tabId));
        for (const blockId of tab?.blockids ?? []) {
            const meta = WOS.getObjectValue<Block>(WOS.makeORef("block", blockId))?.meta;
            if (meta != null) {
                out.push({ tabId, name: tab.name ?? "", blockId, meta });
            }
        }
    }
    return out;
}

// The holder the roster does not list yet: after a restart the server brings an agent back on its session, and it is on
// the roster only once it reports in. Its block's meta says which session it resumes; it holds that session while it
// sleeps, or while its process runs (one that exited holds nothing, and the resume opens a tab as before).
async function storedHolder(model: AgentsViewModel, transcriptPath: string | undefined): Promise<Holder | undefined> {
    for (const b of storedSessionHolders(storedBlocks(), transcriptPath)) {
        // its close is still running (closingstore.ts): the session is free once that is done, and not before
        if (isClosing(b.tabId)) {
            await closeAnswered(b.tabId);
            if (WOS.getObjectValue<Tab>(WOS.makeORef("tab", b.tabId)) == null) {
                continue;
            }
        }
        const sleeping = sleepingOf(b.meta);
        if (!sleeping) {
            const status = await BlockService.GetControllerStatus(b.blockId).catch((): null => null);
            if (status?.shellprocstatus !== "running") {
                continue;
            }
        }
        const name = globalStore.get(model.agentsAtom).find((a) => a.id === b.tabId)?.name || b.name;
        return { id: b.tabId, name, blockId: b.blockId, sleeping, starting: !sleeping };
    }
    return undefined;
}

// A resume of a session a tab already holds: two tabs on it would run two processes writing one transcript, so the
// launch takes that tab's focus instead, as a new agent's would. A message given with it wakes a sleeping agent with
// it, or is typed into an awake one, as the agent's composer sends it. A failed wake toasts, as everywhere else.
async function goToHolder(model: AgentsViewModel, holder: Holder, message: string): Promise<void> {
    globalStore.set(model.focusIdAtom, holder.id);
    globalStore.set(model.surfaceAtom, "agent");
    showTerminal();
    if (!holder.sleeping) {
        globalStore.set(model.typingFollowsAtom, holder.id);
    }
    // a tab still starting shows an empty terminal: say it is on its way, or "already open" reads as a failed resume
    pushToast(
        holder.starting
            ? {
                  title: `${holder.name} is still starting`,
                  message: "Its conversation is loading in the tab the first resume opened. It can take a minute.",
                  level: "info",
              }
            : {
                  title: `${holder.name} is already open`,
                  message: "Went to its tab rather than open the conversation a second time.",
                  level: "info",
              }
    );
    if (message === "") {
        return;
    }
    if (holder.sleeping) {
        try {
            await wakeAgent(holder.id, { message });
        } catch (e) {
            wakeErrorToast(holder.name, e);
        }
    } else if (holder.blockId) {
        await submitToAgent(holder.blockId, message);
    }
}

// Attach = open a background agent inside a fresh Wave terminal block with `claude attach <short id>`
// (backgroundAttachCommand). The daemon keeps running the session, so its listed state moves on to done; a
// `claude --resume` of a session the daemon no longer runs started it outside the daemon instead, and the
// listing stayed frozen at "needs input". The tab only holds the attach client, and closing it stops the
// session (WorkspaceService.CloseTab -> bgagents.Stop, which reads the attach key). The session's hooks report
// into the attached tab (agentobserve/hosted.go), and the session-id dedup collapses the background-lane entry
// into the now-live agent. An entry with no short id falls back to `claude --resume`.
export async function attachBackgroundAgent(
    model: AgentsViewModel,
    bg: { sessionId: string; cwd: string; project: string }
): Promise<void> {
    await launchAgent(model, {
        runtime: "claude",
        startupCommand: backgroundAttachCommand(globalStore.get(backgroundAgentsAtom), bg.sessionId),
        task: "",
        projectPath: bg.cwd,
        projectName: bg.project || "background",
    });
}

// Reopen the agent closed last (Mod+Shift+T, as a browser reopens a closed tab): its conversation in a new tab, asleep
// when its harness can sleep, so it costs nothing until a Wake or a message; a harness that cannot (codex) resumes awake.
// The resume command comes from the sessions archive (reopenSession).
export async function reopenClosedAgent(model: AgentsViewModel): Promise<void> {
    const { entry, rest } = nextToReopen(globalStore.get(recentlyClosedAtom), globalStore.get(model.agentsAtom));
    globalStore.set(recentlyClosedAtom, rest);
    if (entry == null) {
        pushToast({ title: "No closed agent to reopen", message: "", level: "info" });
        return;
    }
    await reopenSession(model, entry.transcriptPath, entry.name, entry.closedAt);
}

// Open the session with this id (or a unique prefix of it) again, as reopenSession does: asleep when its harness can
// sleep, in the tab that already holds it when one does. Gives the tab, or why it could not, for `wsh ui reveal
// session:<id>`, whose caller then hands the tab a message with `wsh agents send`, which wakes it.
export async function reopenSessionById(
    model: AgentsViewModel,
    id: string
): Promise<{ tabId: string; title: string } | { error: string }> {
    await loadSessionsArchive();
    let found = sessionById(globalStore.get(sessionsArchiveAtom), id);
    if ("error" in found) {
        // older than the archive's first page (a note keeps its conversation for good): asked for by its whole id. A
        // prefix matches nothing there, so its error stays the archive's
        const rtn = await RpcApi.GetSessionsActivityCommand(TabRpcClient, { ids: [id] }).catch((): null => null);
        const older = sessionById(rtn?.sessions ?? null, id);
        if (!("error" in older)) {
            found = older;
        }
    }
    if ("error" in found) {
        return found;
    }
    const session = found.session;
    const title = session.task?.trim() || session.id;
    if (!session.resumecommand) {
        return { error: `"${title}" can't be resumed` };
    }
    const tabId = await launchAgent(model, reopenLaunchOpts(session, SLEEPABLE_AGENTS.has(session.runtime)));
    return { tabId, title };
}

// Open the session whose transcript is transcriptPath again in a tab of its own: asleep when its harness can sleep, so it
// costs nothing until a Wake or a message; a harness that cannot (codex) resumes awake; a tab that already holds it is
// gone to (resumeOf). The resume command comes from the sessions archive as it is held, since a session's never changes: a
// scan of the disk takes 0.4 s and up, and is waited for only when the archive does not know the session yet. `name` words
// the toast when it cannot (empty: the session's own title); `endedAt` is when its tab closed, if the caller knows, which
// the held archive may not. Mod+Shift+T and a closed council chat seat (its name, avatar or chip) both open a session
// this way.
export async function reopenSession(
    model: AgentsViewModel,
    transcriptPath: string,
    name = "",
    endedAt = 0
): Promise<void> {
    const find = () => {
        const s = archivedSession(globalStore.get(sessionsArchiveAtom), transcriptPath);
        return s?.resumecommand ? { ...s, lastactivets: Math.max(s.lastactivets, endedAt) } : s;
    };
    let session = find();
    if (!session?.resumecommand) {
        await loadSessionsArchive();
        session = find();
    }
    const what = name || session?.task?.trim() || "the session";
    if (!session?.resumecommand) {
        pushToast({
            title: `Couldn't reopen ${what}`,
            message: "Its conversation is no longer in Conversation History.",
            level: "error",
        });
        return;
    }
    try {
        await launchAgent(model, reopenLaunchOpts(session, SLEEPABLE_AGENTS.has(session.runtime)));
    } catch (e) {
        pushToast({
            title: `Couldn't reopen ${what}`,
            message: e instanceof Error ? e.message : String(e),
            level: "error",
        });
    }
}
