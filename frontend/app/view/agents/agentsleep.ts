// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Agent sleep, the cockpit's side. An idle agent is put to sleep by wavesrv: its process ends and its RAM is freed, its
// row, its terminal output and its conversation stay. The server marks the block (agent:sleeping), and sleepingOf reads
// that into AgentVM.sleeping. Wake, or a message sent to the agent, relaunches it with --resume (AgentsWakeCommand).
// The pure helpers here are what the row, the card over the terminal and the Consumers panel word and decide from;
// wakeAgent, sleepWithConfirm and useViewingSync are the thin calls into the server.

import { pushToast } from "@/app/cockpit/notificationstore";
import { modalsModel } from "@/app/store/modalmodel";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { fireAndForget } from "@/util/util";
import { useAtomValue } from "jotai";
import { useEffect, useRef } from "react";
import { centerModeAtom, type CenterMode } from "./agentcenter";
import type { GridState } from "./agentgrid";
import type { AgentsViewModel } from "./agents";
import { formatAgeShort, type AgentVM } from "./agentsviewmodel";
import { ramLabel, SLEEPABLE_AGENTS } from "./consumers";
import { fallingAsleepOf, setFallingAsleep } from "./fallasleepstore";
import { agentGridAtom } from "./gridstore";
import { viewingIds } from "./unreadagents";
import { setWakeFailure, whileWaking } from "./wakingstore";

// the server holds a wake with a message until the resumed agent reports in, for up to 60 s; the call outlives that
const WAKE_TIMEOUT_MS = 70_000;
// the server waits up to 5 s for the process tree to die (3 s, then a kill and 2 s more): longer than an RPC default
const SLEEP_TIMEOUT_MS = 15_000;
// the server forgets what is on screen after a while, so a window that stopped pushing (a crash) pins nothing
const VIEWING_REFRESH_MS = 60_000;

/** Pure: the sleep keys of a block's meta as AgentVM.sleeping, or undefined for an awake agent (agent:sleeping absent,
 *  0, or not a time). A missing size counts as nothing freed; an empty failure reason as none. `asking` is the
 *  agent:sleepasking mark wavesrv writes with agent:sleeping when the agent was put to sleep while it waited on you (a
 *  question or a permission); it is read only as the boolean true, so a stale or odd value is no mark, and it never
 *  makes an awake block asleep. */
export function sleepingOf(meta: Record<string, unknown> | undefined | null): AgentVM["sleeping"] {
    const since = meta?.["agent:sleeping"];
    if (typeof since !== "number" || !(since > 0)) {
        return undefined;
    }
    const freed = meta?.["agent:sleepfreed"];
    const failed = meta?.["agent:wakefailed"];
    const crashed = meta?.["agent:crashed"];
    return {
        since,
        freedBytes: typeof freed === "number" && freed > 0 ? freed : 0,
        ...(typeof failed === "string" && failed !== "" ? { wakeFailed: failed } : {}),
        ...(meta?.["agent:sleepasking"] === true ? { asking: true } : {}),
        ...(typeof crashed === "number" ? { crashed } : {}),
    };
}

// the harnesses wavesrv can sleep: the ones that resume a conversation (agentsleep.Harnesses; codex cannot). Defined in
// consumers.ts, which stays pure; re-exported so the importers of this module keep working.
export { SLEEPABLE_AGENTS };

/** Pure: the title a block kept from its agent's last report (agent:title, pkg/blockcontroller/agenttitle.go), {} when
 *  none. The status lives in the server's memory, so an agent asleep or being restored has none of its own. */
function keptTitle(meta: Record<string, unknown> | undefined | null): { title?: string } {
    const title = meta?.["agent:title"];
    return typeof title === "string" && title.trim() !== "" ? { title: title.trim() } : {};
}

/** Pure: a block's agent status, filled from its meta while it sleeps. The status is the server's last agent:status
 *  event, which lives only in wavesrv's memory: a restart of arcterm leaves a sleeping agent none (nothing runs to
 *  report), and the bare idle its process published on exit names no transcript, which a reload is left with. Its
 *  block meta keeps both (wshserver's applySleepMeta reads the same), and an agent opened asleep has only that. An
 *  awake block, or one whose cmd cannot sleep, gets its status back unchanged. */
export function sleepingStatus(
    status: AgentStatusData | null | undefined,
    meta: Record<string, unknown> | undefined | null,
    oref: string
): AgentStatusData | null | undefined {
    const sleeping = sleepingOf(meta);
    const cmd = meta?.["cmd"];
    if (!sleeping || typeof cmd !== "string" || !SLEEPABLE_AGENTS.has(cmd)) {
        return status;
    }
    const transcript = meta?.["agent:transcriptpath"];
    const cwd = meta?.["cmd:cwd"];
    const fromMeta: AgentStatusData = {
        oref,
        state: "idle",
        agent: cmd,
        ts: sleeping.since,
        ...(typeof transcript === "string" && transcript !== "" ? { transcriptpath: transcript } : {}),
        ...(typeof cwd === "string" && cwd !== "" ? { cwd } : {}),
        ...keptTitle(meta),
    };
    if (!status?.state) {
        return fromMeta;
    }
    return {
        ...status,
        transcriptpath: status.transcriptpath || fromMeta.transcriptpath,
        cwd: status.cwd || fromMeta.cwd,
        title: status.title || fromMeta.title,
    };
}

/** Pure: the agent status the roster reads for a block. A held service's block (tool:service, pkg/services) has none:
 *  a program a service runs may start agents of its own (a dashboard calling `claude -p`), and their hooks report into
 *  the service's block, whose WAVETERM_BLOCKID they inherit. Read as an agent, the service would list twice in the
 *  sidebar, once as an agent and once as its service row. An agent the server's boot is bringing back
 *  (agent:restoring, pkg/blockcontroller/agentrestore.go) has no status until it reports, the status living in the
 *  server's memory: it reads as idle from its meta meanwhile, or the first load would drop it from the split it was a
 *  cell of and move focus off it. Every other block reads as sleepingStatus gives it. */
export function rosterStatus(
    status: AgentStatusData | null | undefined,
    meta: Record<string, unknown> | undefined | null,
    oref: string
): AgentStatusData | null | undefined {
    if (meta?.["tool:service"] === true) {
        return undefined;
    }
    const restoring = meta?.["agent:restoring"];
    const cmd = meta?.["cmd"];
    if (!status?.state && typeof restoring === "number" && restoring > 0 && typeof cmd === "string" && cmd !== "") {
        const transcript = meta?.["agent:transcriptpath"];
        const cwd = meta?.["cmd:cwd"];
        return {
            oref,
            state: "idle",
            agent: cmd,
            ts: restoring,
            ...(typeof transcript === "string" && transcript !== "" ? { transcriptpath: transcript } : {}),
            ...(typeof cwd === "string" && cwd !== "" ? { cwd } : {}),
            ...keptTitle(meta),
        };
    }
    return sleepingStatus(status, meta, oref);
}

/** An agent opened asleep: since is when its session last moved, so its row and card read its age, not when it was
 *  opened; transcriptPath is the session's, which no hook has reported yet. */
export interface AsleepLaunch {
    since: number;
    transcriptPath?: string;
}

/** Pure: the block meta that opens an agent asleep, laid over its launch meta. agent:sleeping keeps its process from
 *  starting (the mount's relaunch and the server's controller both refuse a sleeping block) until a Wake, which runs
 *  the resume command the launch meta already holds. A missing time counts as now: 0 would read as awake. */
export function asleepLaunchMeta(asleep: AsleepLaunch, now = Date.now()): Record<string, unknown> {
    const meta: Record<string, unknown> = { "agent:sleeping": asleep.since > 0 ? asleep.since : now };
    if (asleep.transcriptPath) {
        meta["agent:transcriptpath"] = asleep.transcriptPath;
    }
    return meta;
}

/** Pure: the age column of a sleeping agent, how long it has slept ("2h"; the moon at the row's head says it sleeps), "" for
 *  one that is awake. */
export function sleepingAge(vm: Pick<AgentVM, "sleeping">, now: number): string {
    return vm.sleeping ? formatAgeShort(Math.max(0, now - vm.sleeping.since)) : "";
}

/** Pure: the agents whose terminal is on screen, as a sorted list: the focused agent, and every cell of the grid when it
 *  is one of them (viewingIds). The server never sleeps these, whether or not arcterm's window has the focus: the agent
 *  left on screen while you read elsewhere is still awake when you come back (the unread badge, unlike this, counts an
 *  agent as seen only while the window has the focus). Sorted, so two pushes of the same view compare equal. */
export function viewingTabIds(
    onAgentSurface: boolean,
    center: CenterMode,
    focusId: string | undefined,
    grid: GridState
): string[] {
    return [...viewingIds(true, onAgentSurface, center, focusId, grid)].sort();
}

/** Pure: when an agent fell asleep, the time alone when it is today ("16:52"), with its day otherwise ("Nov 3 16:52"),
 *  as for an agent opened asleep from an older session. */
export function sleptAt(since: number, now = Date.now()): string {
    const d = new Date(since);
    const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
    if (d.toDateString() === new Date(now).toDateString()) {
        return time;
    }
    return `${d.toLocaleDateString([], { month: "short", day: "numeric" })} ${time}`;
}

/** Pure: the line that says a sleeping agent sleeps, `lead` ("Sleeping", "Asleep") then since when and what it freed:
 *  "Asleep since 16:52 · freed 503 MB"; the size is left out when nothing was measured. */
export function sleepingLine(lead: string, sleeping: NonNullable<AgentVM["sleeping"]>, now = Date.now()): string {
    if (sleeping.crashed != null) {
        return `Crashed at ${sleptAt(sleeping.since, now)} (exit ${exitCodeLabel(sleeping.crashed)}) · Wake resumes it`;
    }
    const freed = sleeping.freedBytes > 0 ? ` · freed ${ramLabel(sleeping.freedBytes)}` : "";
    return `${lead} since ${sleptAt(sleeping.since, now)}${freed}`;
}

/** Pure: an exit code as a person reads it: a Windows status code (0xC0000409, a process that failed fast, as one out of
 *  memory does) in hex, any other as it is. */
function exitCodeLabel(code: number): string {
    return code > 0xffff ? `0x${code.toString(16).toUpperCase()}` : String(code);
}

/** Pure: the toast after a sleep: "Put Lumen to sleep · freed 330 MB"; the size is left out when it was not measured. */
export function sleepToastText(name: string, freedBytes: number | undefined): string {
    return freedBytes ? `Put ${name} to sleep · freed ${ramLabel(freedBytes)}` : `Put ${name} to sleep`;
}

/** Pure: the toast when the Sleep compacts the agent first: the server sleeps it once the summary lands. */
export function compactingToastText(name: string): string {
    return `Compacting ${name} first · it sleeps once the summary lands`;
}

/** Pure: what the confirm says when background work runs under the agent: sleeping ends its process and so the work. */
export function backgroundConfirmText(name: string, labels: string[]): string {
    const one = labels.length === 1;
    const tasks = one ? "1 task" : `${labels.length} tasks`;
    return `${name} has ${tasks} still running: ${labels.join("; ")}. Sleeping ends the agent's process, which stops ${one ? "it" : "them"}; ${one ? "it does" : "they do"} not resume when the agent wakes.`;
}

/** Wake a sleeping agent: relaunch it with --resume (fresh: without, the Start fresh after a resume that failed). With a
 *  message, the server delivers it once the agent reports in. Resolves when the agent is back; rejects with the server's
 *  reason (the session file is gone, it did not report in within 60 s), which the caller shows. */
export async function wakeAgent(tabId: string, opts: { message?: string; fresh?: boolean } = {}): Promise<void> {
    setFallingAsleep(tabId, null);
    try {
        await whileWaking(tabId, () =>
            RpcApi.AgentsWakeCommand(
                TabRpcClient,
                { tab: tabId, message: opts.message, fresh: opts.fresh },
                { timeout: WAKE_TIMEOUT_MS }
            )
        );
    } catch (e) {
        // kept for the sleeping card, which shows it whichever place started the wake
        setWakeFailure(tabId, errorText(e));
        throw e;
    }
    setWakeFailure(tabId, null);
}

function errorText(e: unknown): string {
    return e instanceof Error ? e.message : String(e);
}

/** The error toast after a wake that threw: its title names the agent, its message is the server's reason. */
export function wakeErrorToast(name: string | undefined, e: unknown): void {
    pushToast({
        title: name ? `Couldn't wake ${name}` : "Couldn't wake the agent",
        message: errorText(e),
        level: "error",
    });
}

/** What a Sleep did: "slept" (the server ended the process), "compacting" (it compacts first and sleeps once the summary
 *  lands), "asked" (background work runs under the agent: nothing slept, a confirm opened in this window), "failed" (the
 *  server refused; toasted) or "busy" (the agent is already falling asleep: nothing sent). */
export type SleepOutcome = "slept" | "compacting" | "asked" | "failed" | "busy";

// The agent stays marked (fallasleepstore) from the press until the roster reads it asleep: through the call, and
// through the compaction the server may run first. A Sleep that did nothing (asked first, or failed) drops the mark.
async function sleepNow(agent: Pick<AgentVM, "id" | "name">, force: boolean): Promise<SleepOutcome> {
    if (fallingAsleepOf(agent.id, false) != null) {
        return "busy";
    }
    setFallingAsleep(agent.id, "sleeping");
    try {
        const rtn = await RpcApi.AgentsSleepCommand(
            TabRpcClient,
            { tab: agent.id, ...(force ? { force: true } : {}) },
            { timeout: SLEEP_TIMEOUT_MS }
        );
        if (!force && rtn?.background?.length) {
            setFallingAsleep(agent.id, null);
            // nothing slept: background work runs under it, which sleeping would stop
            modalsModel.pushModal("ConfirmModal", {
                title: "Sleep agent",
                message: backgroundConfirmText(agent.name, rtn.background),
                confirmLabel: "Sleep anyway",
                destructive: true,
                onConfirm: () => fireAndForget(() => sleepNow(agent, true)),
            });
            return "asked";
        }
        if (rtn?.compacting) {
            setFallingAsleep(agent.id, "compacting");
            pushToast({ title: compactingToastText(agent.name), message: "", level: "info" });
            return "compacting";
        }
        pushToast({ title: sleepToastText(agent.name, rtn?.freedbytes), message: "", level: "info" });
        return "slept";
    } catch (e) {
        setFallingAsleep(agent.id, null);
        pushToast({ title: `Couldn't put ${agent.name} to sleep`, message: errorText(e), level: "error" });
        return "failed";
    }
}

/** The one Sleep action (the row's menu, the Consumers panel, the Sidecar band): sleep the agent, or when background
 *  tasks run under it ask first and, once confirmed, sleep anyway. Toasts the result or the server's error; never
 *  rejects. Resolves to what happened (the callers that only act ignore it). */
export function sleepWithConfirm(agent: Pick<AgentVM, "id" | "name">): Promise<SleepOutcome> {
    return sleepNow(agent, false);
}

/** Tells the server which agents are on screen, so it never sleeps one the person is looking at: on every change of the
 *  view and once a minute. In the always-mounted shell, since the view changes on every surface. */
export function useViewingSync(model: AgentsViewModel): void {
    const focusId = useAtomValue(model.focusIdAtom);
    const surface = useAtomValue(model.surfaceAtom);
    const center = useAtomValue(centerModeAtom);
    const grid = useAtomValue(agentGridAtom);
    const ids = viewingTabIds(surface === "agent", center, focusId, grid);
    const latest = useRef(ids);
    latest.current = ids;
    const push = () => fireAndForget(() => RpcApi.AgentsSetViewingCommand(TabRpcClient, { tabids: latest.current }));
    const key = ids.join(",");
    useEffect(push, [key]);
    useEffect(() => {
        const timer = setInterval(push, VIEWING_REFRESH_MS);
        return () => clearInterval(timer);
    }, []);
}
