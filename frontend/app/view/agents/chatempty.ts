// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// What Chat shows while a conversation holds no message yet (chatpane.tsx's ChatEmpty). A new session spends a few
// seconds starting its harness before it takes a message: that reads as the harness starting, with the project it
// starts in, not as "No messages yet" over a separate "Working…" line. Once it waits at its prompt it reads as a new
// conversation with its facts and how to begin; a controller that refused to start reads as that, with its reason; a
// process that ended before it reported a session (the block is kept for this, pkg/blockcontroller keptBeforeSession)
// reads as exited, with its exit, the last lines the terminal printed and a Restart.

import type { AgentVM } from "./agentsviewmodel";
import { fmtDuration } from "./runcompletion";
import { runtimeMeta } from "./runtimemeta";

export type ChatEmptyPhase = "starting" | "ready" | "asleep" | "failed" | "exited";

export interface ChatEmptyView {
    phase: ChatEmptyPhase;
    title: string;
    // one line under the title: where it starts, why it failed, or how it exited
    detail?: string;
    // the session's facts on one line (model · project), only once it is up
    facts?: string;
    // how to begin, only when the box below takes a message
    hint?: string;
    // exited only: the last rows the terminal printed (none when it printed nothing), what to call them, and the
    // restart button's words
    peek?: string[];
    peekLabel?: string;
    restart?: string;
}

/** What the agent's block says about its process: the controller's status (agentcontrollerstore.ts) and the terminal's
 * screen rows (readTermLines, null with no terminal mounted). */
export interface ChatEmptyProc {
    status?: Pick<
        BlockControllerRuntimeStatus,
        "shellprocstatus" | "shellprocexitcode" | "shellprocstartts" | "shellprocexitts"
    >;
    screen?: readonly string[] | null;
}

export const PEEK_MAX_LINES = 6;

// pkg/blockcontroller's Status_Done, and startFailedExitCode: the exit code a launch that made no process ends with
const PROC_DONE = "done";
const START_FAILED_EXIT_CODE = -1;

// the exit lines the cmd and shell controllers write after the process's own output (shellcontroller.go): noise in a peek
// at what the process printed. The reason a start failed ("[failed to start: …]") is not among them: it is the point.
const EXIT_BANNERS = [
    /^process finished with exit code = -?\d+$/,
    /^\[command exited\b.*\]$/,
    /^\[shell terminated\b.*\]$/,
];

const isBlank = (row: string) => row.trim() === "";
const isBanner = (row: string) => EXIT_BANNERS.some((re) => re.test(row.trim()));

/** Pure: the rows a process printed before it ended, for a peek: the screen with its trailing blank rows and the
 * controller's own exit lines dropped, the last PEEK_MAX_LINES of what is left. */
export function chatEmptyPeek(screen: readonly string[] | null | undefined): string[] {
    const rows = [...(screen ?? [])];
    while (rows.length > 0 && (isBlank(rows[rows.length - 1]) || isBanner(rows[rows.length - 1]))) {
        rows.pop();
    }
    return rows.slice(-PEEK_MAX_LINES);
}

/** Pure: whether the agent's process ended while the agent is awake and did not fail to start: the reading that makes
 * Chat's empty area draw the exited phase (chatEmptyView), and that ChatEmpty reads the terminal's last rows on. */
export function processEnded(
    agent: Pick<AgentVM, "startError" | "sleeping">,
    status: ChatEmptyProc["status"] | null | undefined
): boolean {
    return !agent.startError && agent.sleeping == null && status?.shellprocstatus === PROC_DONE;
}

/** Pure: whether the agent's process ended before it ever reported a session: the exited phase of Chat's empty area
 * (processEnded), and no transcript path, which the harness's first hook reports (pkg/blockcontroller keptBeforeSession
 * reads the same). A send to it reaches no process, and wavesrv's roster does not list it, so a wake cannot bring it
 * back: Chat gives the text back and points at Restart (chatpending.ts exitedFailure). An agent that ended after its
 * session started has a transcript path and keeps the wake. */
export function exitedBeforeSession(
    agent: Pick<AgentVM, "startError" | "sleeping" | "transcriptPath">,
    status: ChatEmptyProc["status"] | null | undefined
): boolean {
    return processEnded(agent, status) && !agent.transcriptPath;
}

// the Idle row's line for an agent that ended before its session, when the row has none of its own
export const EXITED_BEFORE_SESSION_ACTIVITY = "Exited before it started a session";

/** Pure: an agent whose process ended before it reported a session reads idle in the roster at once, with no idle stamp,
 * as a controller that refused to start does (agentsviewmodel.ts withStartError), never as the working launch it was. It
 * has no session and nothing to show on the Cockpit's grid (cardHasContent). Two rows reach here, and both would vanish
 * from the Cockpit: the pending launch that still reads working (on no list at all), and the row wavesrv's exit event
 * makes once the process ends (pkg/blockcontroller emitAgentIdleOnExit: idle, stamped with the exit time), which the
 * Cockpit counts recently idle (splitRecentlyIdle, the idle grace) and so hides for the grace, its card empty. Idle with
 * no stamp, it lands in the Idle list whose row carries a composer: a message sent from there takes the
 * exited-before-session branch (exitedBeforeSession, useAgentSend) and its toast offers Restart. The row says why when it
 * has no line of its own. The same object back when the agent holds no such reading (a transcript path, a start error,
 * asleep, running or starting, or no status read), and when it already reads idle with no stamp and its line, so
 * shareRoster keeps reusing it. It reads the status like exitedBeforeSession does, so the agent it returns still reads
 * exited. This file takes AgentVM as a type only, so the roster's overlays (agents.tsx) can import it. */
export function withExitedBeforeSession<
    T extends Pick<AgentVM, "state" | "activity" | "startError" | "sleeping" | "transcriptPath" | "idleSince">,
>(agent: T, status: ChatEmptyProc["status"] | null | undefined): T {
    if (!exitedBeforeSession(agent, status)) {
        return agent;
    }
    const activity = agent.activity?.trim() ? agent.activity : EXITED_BEFORE_SESSION_ACTIVITY;
    if (agent.state === "idle" && agent.idleSince == null && activity === agent.activity) {
        return agent;
    }
    // the stamp goes: a row with none is no recently idle row (isRecentlyIdle), so it skips the grace
    const { idleSince: _stamp, ...rest } = agent;
    return { ...rest, state: "idle", activity } as T;
}

/** Pure: how Chat names the agent's harness ("Claude Code"), or "the agent" when its runtime is none it knows. */
export function harnessLabel(agent: string | undefined): string {
    const rt = runtimeMeta(agent);
    return rt.id === "unknown" ? "the agent" : rt.label;
}

/** Pure: the empty conversation's state, title and lines for an agent with no message in its transcript. `proc` is what
 * its block says about its process: a process that ended reads as exited (over a roster that still says the agent
 * works: it never reported a session), a running one as the roster's state says. */
export function chatEmptyView(
    agent: Pick<AgentVM, "agent" | "state" | "project" | "model" | "startError" | "sleeping">,
    proc?: ChatEmptyProc
): ChatEmptyView {
    const harness = harnessLabel(agent.agent);
    const project = agent.project?.trim() || undefined;
    if (agent.startError) {
        return {
            phase: "failed",
            title: `${capitalize(harness)} did not start`,
            detail: agent.startError,
        };
    }
    if (agent.sleeping != null) {
        return {
            phase: "asleep",
            title: "No messages yet",
            detail: "Asleep",
            hint: "Send a message below to wake it.",
        };
    }
    if (proc?.status != null && processEnded(agent, proc.status)) {
        const peek = chatEmptyPeek(proc.screen);
        return {
            phase: "exited",
            title: `${capitalize(harness)} exited before it started a session`,
            detail: exitDetail(proc.status),
            peek,
            ...(peek.length > 0 ? { peekLabel: peek.length === 1 ? "last line" : `last ${peek.length} lines` } : {}),
            restart: `Restart ${harness}`,
        };
    }
    if (agent.state === "working") {
        return {
            phase: "starting",
            title: `Starting ${harness}…`,
            detail: project ? `Setting up a new conversation in ${project}` : "Setting up a new conversation",
        };
    }
    const facts = [agent.model?.trim(), project].filter((s): s is string => !!s).join(" · ");
    return {
        phase: "ready",
        title: "New conversation",
        facts: facts || undefined,
        hint: "Type below to start · @ mentions a file · / runs a command",
    };
}

// "exit 3 · after 2s", or "failed to start" for a launch that made no process: the stand-in exit code with no start stamp
// (a real exit of -1, which a process a signal ended also reads as, has its start stamp)
function exitDetail(status: NonNullable<ChatEmptyProc["status"]>): string {
    const code = status.shellprocexitcode ?? 0;
    const start = status.shellprocstartts;
    const end = status.shellprocexitts;
    if (code === START_FAILED_EXIT_CODE && !start) {
        return "failed to start";
    }
    return start && end ? `exit ${code} · after ${fmtDuration(end - start)}` : `exit ${code}`;
}

// The words wavesrv starts a read's error with when the transcript file is not there (transcript.go's noTranscriptFile).
// A session's path is known before its file is: Claude Code writes the file at its first message, and a run's lead or
// worker has its path from launch, minutes before (a run's Setup), so a read in that time is the normal start.
export const NO_TRANSCRIPT_FILE = "no transcript file yet at";

/** Pure: the read error the empty conversation shows, or null. A transcript not written yet is no error, in any phase,
 * and a harness that is starting says so itself. */
export function chatEmptyError(error: string | null, phase: ChatEmptyPhase): string | null {
    if (error == null || phase === "starting" || error.includes(NO_TRANSCRIPT_FILE)) {
        return null;
    }
    return error;
}

function capitalize(s: string): string {
    return s.charAt(0).toUpperCase() + s.slice(1);
}
