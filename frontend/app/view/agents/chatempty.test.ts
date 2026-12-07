// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import type { AgentVM } from "./agentsviewmodel";
import {
    chatEmptyError,
    chatEmptyPeek,
    chatEmptyView,
    EXITED_BEFORE_SESSION_ACTIVITY,
    exitedBeforeSession,
    harnessLabel,
    needsControllerStatus,
    PEEK_MAX_LINES,
    processEnded,
    relaunching,
    withExitedBeforeSession,
} from "./chatempty";

describe("chatEmptyError", () => {
    // the words wavesrv's getagenttranscript answers for a file not there (transcript.go's noTranscriptFile)
    const notWritten =
        "reading agent transcript: no transcript file yet at C:\\Users\\me\\.claude\\projects\\C--wt-28577415\\8bbe.jsonl: file does not exist";

    it("shows nothing for a transcript not written yet, whatever the phase", () => {
        expect(chatEmptyError(notWritten, "ready")).toBeNull();
        expect(chatEmptyError(notWritten, "starting")).toBeNull();
        expect(chatEmptyError(notWritten, "asleep")).toBeNull();
    });

    it("shows any other failure to read, except while the harness starts", () => {
        const denied = "reading agent transcript: read transcript: Access is denied.";
        expect(chatEmptyError(denied, "ready")).toBe(denied);
        expect(chatEmptyError(denied, "starting")).toBeNull();
        expect(chatEmptyError(null, "ready")).toBeNull();
    });
});

describe("chatEmptyView", () => {
    it("reads a working agent with no message as its harness starting, in its project", () => {
        expect(chatEmptyView({ agent: "claude", state: "working", project: "arcterm" })).toEqual({
            phase: "starting",
            title: "Starting Claude Code…",
            detail: "Setting up a new conversation in arcterm",
        });
    });

    it("names no harness or project it does not know", () => {
        expect(chatEmptyView({ state: "working" })).toEqual({
            phase: "starting",
            title: "Starting the agent…",
            detail: "Setting up a new conversation",
        });
    });

    it("reads an agent at its prompt as a new conversation with its facts and how to begin", () => {
        const v = chatEmptyView({ agent: "claude", state: "idle", project: "arcterm", model: "opus 5.5" });
        expect(v.phase).toBe("ready");
        expect(v.title).toBe("New conversation");
        expect(v.facts).toBe("opus 5.5 · arcterm");
        expect(v.hint).toMatch(/Type below/);
    });

    it("leaves the facts out when it knows none", () => {
        expect(chatEmptyView({ agent: "pi", state: "idle" }).facts).toBeUndefined();
    });

    it("reads a controller that refused to start as failed with its reason, whatever its state", () => {
        expect(chatEmptyView({ agent: "codex", state: "working", startError: "codex not found on PATH" })).toEqual({
            phase: "failed",
            title: "Codex did not start",
            detail: "codex not found on PATH",
        });
        expect(chatEmptyView({ state: "idle", startError: "boom" }).title).toBe("The agent did not start");
    });

    it("reads a sleeping agent as asleep, woken by the box", () => {
        const v = chatEmptyView({ agent: "claude", state: "idle", sleeping: { since: 1, freedBytes: 0 } });
        expect(v.phase).toBe("asleep");
        expect(v.title).toBe("No messages yet");
        expect(v.hint).toMatch(/wake/);
    });
});

describe("chatEmptyView, a process that ended before it started a session", () => {
    const done = (code: number, startts?: number, exitts?: number) => ({
        shellprocstatus: "done",
        shellprocexitcode: code,
        shellprocstartts: startts,
        shellprocexitts: exitts,
    });

    it("reads a non-zero exit with how long it ran, even while the roster still calls the agent working", () => {
        const v = chatEmptyView(
            { agent: "claude", state: "working", project: "arcterm" },
            { status: done(3, 10_000, 12_000), screen: ["boom"] }
        );
        expect(v).toEqual({
            phase: "exited",
            title: "Claude Code exited before it started a session",
            detail: "exit 3 · after 2s",
            peek: ["boom"],
            peekLabel: "last line",
            restart: "Restart Claude Code",
        });
    });

    it("reads exit 0 as an exit, with its time", () => {
        const v = chatEmptyView({ agent: "pi", state: "idle" }, { status: done(0, 1_000, 66_000), screen: [] });
        expect(v.phase).toBe("exited");
        expect(v.title).toBe("Pi exited before it started a session");
        expect(v.detail).toBe("exit 0 · after 1m 05s");
        expect(v.restart).toBe("Restart Pi");
    });

    it("leaves the time out when a stamp is missing", () => {
        expect(chatEmptyView({ agent: "claude", state: "idle" }, { status: done(2), screen: null }).detail).toBe(
            "exit 2"
        );
        expect(
            chatEmptyView({ agent: "claude", state: "idle" }, { status: done(2, 5_000, undefined), screen: null })
                .detail
        ).toBe("exit 2");
    });

    it("reads a start that made no process as failed to start, with no time", () => {
        // the controller's stand-in exit code, no start stamp, an exit stamp (pkg/blockcontroller failStart)
        const v = chatEmptyView(
            { agent: "claude", state: "working" },
            { status: done(-1, undefined, 9_000), screen: [] }
        );
        expect(v.phase).toBe("exited");
        expect(v.detail).toBe("failed to start");
    });

    it("reads a real exit of -1 (a signal) as an exit, since it has a start stamp", () => {
        const v = chatEmptyView({ agent: "claude", state: "idle" }, { status: done(-1, 1_000, 5_000), screen: [] });
        expect(v.detail).toBe("exit -1 · after 4s");
    });

    it("names no harness it does not know", () => {
        const v = chatEmptyView({ state: "idle" }, { status: done(1, 1_000, 2_000), screen: [] });
        expect(v.title).toBe("The agent exited before it started a session");
        expect(v.restart).toBe("Restart the agent");
    });

    it("reads a running status as starting while the roster calls the agent working", () => {
        const v = chatEmptyView(
            { agent: "claude", state: "working", project: "arcterm" },
            { status: { shellprocstatus: "running", shellprocexitcode: 0, shellprocstartts: 1_000 }, screen: [] }
        );
        expect(v.phase).toBe("starting");
        expect(v.peek).toBeUndefined();
        expect(v.restart).toBeUndefined();
    });

    it("keeps the view of an agent with no status as it was", () => {
        expect(chatEmptyView({ agent: "claude", state: "working" }, {}).phase).toBe("starting");
        expect(chatEmptyView({ agent: "claude", state: "idle" }, { status: undefined, screen: null }).phase).toBe(
            "ready"
        );
    });

    it("keeps a controller that refused to start as failed, and a sleeping agent as asleep, over an exit", () => {
        const status = done(1, 1_000, 2_000);
        expect(
            chatEmptyView({ agent: "claude", state: "idle", startError: "boom" }, { status, screen: [] }).phase
        ).toBe("failed");
        expect(
            chatEmptyView(
                { agent: "claude", state: "idle", sleeping: { since: 1, freedBytes: 0 } },
                { status, screen: [] }
            ).phase
        ).toBe("asleep");
    });

    it("reads a transcript that is not written as no error here too, and any other failure as one", () => {
        expect(chatEmptyError("no transcript file yet at C:\\x.jsonl: file does not exist", "exited")).toBeNull();
        expect(chatEmptyError("reading agent transcript: Access is denied.", "exited")).toBe(
            "reading agent transcript: Access is denied."
        );
    });
});

describe("exitedBeforeSession and processEnded", () => {
    const done = { shellprocstatus: "done", shellprocexitcode: 3, shellprocstartts: 1_000, shellprocexitts: 2_000 };
    const running = { shellprocstatus: "running", shellprocexitcode: 0, shellprocstartts: 1_000 };

    it("holds for an awake agent whose process ended and that reported no session", () => {
        expect(exitedBeforeSession({}, done)).toBe(true);
        expect(processEnded({}, done)).toBe(true);
    });

    it("is the exited phase's reading: whatever draws exited here, with no session, holds", () => {
        const agent = { agent: "claude", state: "working" as const, startError: undefined, sleeping: undefined };
        expect(chatEmptyView(agent, { status: done, screen: [] }).phase).toBe("exited");
        expect(exitedBeforeSession(agent, done)).toBe(true);
        expect(chatEmptyView(agent, { status: running, screen: [] }).phase).toBe("starting");
        expect(exitedBeforeSession(agent, running)).toBe(false);
    });

    it("does not hold for an agent that ended after its session started: it has a transcript path, and keeps the wake", () => {
        expect(exitedBeforeSession({ transcriptPath: "C:\\x\\s.jsonl" }, done)).toBe(false);
        expect(exitedBeforeSession({ transcriptPath: "" }, done)).toBe(true);
    });

    it("does not hold while the process runs, or with no status read", () => {
        expect(exitedBeforeSession({}, running)).toBe(false);
        expect(exitedBeforeSession({}, { shellprocstatus: "init", shellprocexitcode: 0 })).toBe(false);
        expect(exitedBeforeSession({}, undefined)).toBe(false);
        expect(exitedBeforeSession({}, null)).toBe(false);
    });

    it("leaves a controller that refused to start, and a sleeping agent, to their own states", () => {
        expect(exitedBeforeSession({ startError: "boom" }, done)).toBe(false);
        expect(exitedBeforeSession({ sleeping: { since: 1, freedBytes: 0 } }, done)).toBe(false);
    });

    // a terminal has no session to start, and its tab outlives its shell: a `done` status is just its shell ending
    it("never holds for a plain terminal, whatever its status says", () => {
        expect(exitedBeforeSession({ kind: "terminal" }, done)).toBe(false);
        expect(exitedBeforeSession({ kind: "terminal", transcriptPath: undefined }, done)).toBe(false);
        // the agent case is unchanged: an agent row, with its kind unset or named, still reads exited
        expect(exitedBeforeSession({ kind: undefined }, done)).toBe(true);
        expect(exitedBeforeSession({ kind: "agent" }, done)).toBe(true);
        expect(exitedBeforeSession({ kind: "background" }, done)).toBe(true);
    });
});

describe("withExitedBeforeSession", () => {
    const done = { shellprocstatus: "done", shellprocexitcode: 3, shellprocstartts: 1_000, shellprocexitts: 2_000 };
    const running = { shellprocstatus: "running", shellprocexitcode: 0, shellprocstartts: 1_000 };
    // a launch the roster still reads as working: the pending launch of an agent whose process already ended
    type Launch = Pick<
        AgentVM,
        | "state"
        | "activity"
        | "startError"
        | "sleeping"
        | "transcriptPath"
        | "idleSince"
        | "exitedBeforeSession"
        | "kind"
    >;
    const launch: Launch = { state: "working", startError: undefined, sleeping: undefined, transcriptPath: undefined };
    // the row wavesrv's exit event makes once the process ends (pkg/blockcontroller emitAgentIdleOnExit): idle, stamped with
    // the exit time, so the Cockpit would count it recently idle and hide its empty card for the idle grace
    const exitIdle: Launch = { ...launch, state: "idle", idleSince: 1_700_000_002_000 };

    it("reads an agent whose process ended before it reported a session as idle, with the reason on its row", () => {
        const out = withExitedBeforeSession(launch, done);
        expect(out).not.toBe(launch);
        expect(out.state).toBe("idle");
        expect(out.activity).toBe(EXITED_BEFORE_SESSION_ACTIVITY);
        // the input is left as it was
        expect(launch.state).toBe("working");
        expect("exitedBeforeSession" in launch).toBe(false);
    });

    // the mark is what notifyevents.ts and unreadagents.ts read: the overlay decides the reading, they do not decide it again
    it("marks the row it makes, whether it was a working launch or the exit event's idle row", () => {
        expect(withExitedBeforeSession(launch, done).exitedBeforeSession).toBe(true);
        expect(withExitedBeforeSession(exitIdle, done).exitedBeforeSession).toBe(true);
        expect(withExitedBeforeSession({ ...launch, state: "idle" as const }, done).exitedBeforeSession).toBe(true);
    });

    it("gives the same object back when the row already holds the mark (idle, no stamp, its line)", () => {
        const marked = withExitedBeforeSession(exitIdle, done);
        expect(marked.exitedBeforeSession).toBe(true);
        expect(withExitedBeforeSession(marked, done)).toBe(marked);
    });

    it("marks an idle row that has no stamp and its line already but no mark: that row is not yet the overlay's", () => {
        const parked = { ...launch, state: "idle" as const, activity: EXITED_BEFORE_SESSION_ACTIVITY };
        const out = withExitedBeforeSession(parked, done);
        expect(out).not.toBe(parked);
        expect(out.exitedBeforeSession).toBe(true);
        expect(out.activity).toBe(EXITED_BEFORE_SESSION_ACTIVITY);
        expect("idleSince" in out).toBe(false);
    });

    it("leaves a row with no such reading unmarked", () => {
        expect(withExitedBeforeSession(launch, running).exitedBeforeSession).toBeUndefined();
        expect(withExitedBeforeSession({ ...launch, transcriptPath: "C:\\x\\s.jsonl" }, done).exitedBeforeSession).toBe(
            undefined
        );
        expect(withExitedBeforeSession({ ...launch, startError: "boom" }, done).exitedBeforeSession).toBeUndefined();
        expect(withExitedBeforeSession(launch, undefined).exitedBeforeSession).toBeUndefined();
    });

    it("keeps a line the row already has", () => {
        expect(withExitedBeforeSession({ ...launch, activity: "own line" }, done).activity).toBe("own line");
        expect(withExitedBeforeSession({ ...launch, activity: "  " }, done).activity).toBe(
            EXITED_BEFORE_SESSION_ACTIVITY
        );
    });

    it("reads an asking agent as idle too: nothing that ended before its session can wait on an answer", () => {
        expect(withExitedBeforeSession({ ...launch, state: "asking" as const }, done).state).toBe("idle");
    });

    it("hands back the same object when the agent reported a session (a transcript path)", () => {
        const agent = { ...launch, transcriptPath: "C:\\x\\s.jsonl" };
        expect(withExitedBeforeSession(agent, done)).toBe(agent);
    });

    // no stamp is no grace: agentsviewmodel.ts isRecentlyIdle needs an idleSince inside the window, so a row without one
    // goes to the Idle list at once
    it("drops the idle stamp of a row the exit event made idle, so it skips the idle grace and parks in the Idle list", () => {
        const out = withExitedBeforeSession(exitIdle, done);
        expect(out).not.toBe(exitIdle);
        expect(out.state).toBe("idle");
        expect(out.idleSince).toBeUndefined();
        expect("idleSince" in out).toBe(false);
        expect(out.activity).toBe(EXITED_BEFORE_SESSION_ACTIVITY);
        // the input is left as it was
        expect(exitIdle.idleSince).toBe(1_700_000_002_000);
    });

    it("keeps a line an idle row already has, and still drops its stamp", () => {
        const out = withExitedBeforeSession({ ...exitIdle, activity: "own line" }, done);
        expect(out.activity).toBe("own line");
        expect(out.idleSince).toBeUndefined();
    });

    it("hands back the same object for an idle row that has no stamp, its line and the mark already (shareRoster reuses it)", () => {
        const parked = {
            ...launch,
            state: "idle" as const,
            activity: EXITED_BEFORE_SESSION_ACTIVITY,
            exitedBeforeSession: true as const,
        };
        expect(withExitedBeforeSession(parked, done)).toBe(parked);
        const own = { ...parked, activity: "own line" };
        expect(withExitedBeforeSession(own, done)).toBe(own);
        // what it returns is itself such a row: a second pass changes nothing
        const once = withExitedBeforeSession(exitIdle, done);
        expect(withExitedBeforeSession(once, done)).toBe(once);
    });

    it("adds the line to an idle row with no stamp and none of its own", () => {
        const out = withExitedBeforeSession({ ...launch, state: "idle" as const }, done);
        expect(out.state).toBe("idle");
        expect(out.activity).toBe(EXITED_BEFORE_SESSION_ACTIVITY);
    });

    it("keeps the idle stamp of an idle row that reported a session (a transcript path): its grace is real", () => {
        const agent = { ...exitIdle, transcriptPath: "C:\\x\\s.jsonl" };
        expect(withExitedBeforeSession(agent, done)).toBe(agent);
        expect(withExitedBeforeSession(agent, done).idleSince).toBe(1_700_000_002_000);
    });

    it("hands back the same object for a controller that refused to start and a sleeping agent, even with an idle stamp", () => {
        const refused = { ...exitIdle, startError: "boom" };
        expect(withExitedBeforeSession(refused, done)).toBe(refused);
        const asleep = { ...exitIdle, sleeping: { since: 1, freedBytes: 0 } };
        expect(withExitedBeforeSession(asleep, done)).toBe(asleep);
    });

    it("hands back the same object for an idle row while the process runs or starts, or with no status read", () => {
        expect(withExitedBeforeSession(exitIdle, running)).toBe(exitIdle);
        expect(withExitedBeforeSession(exitIdle, { shellprocstatus: "init", shellprocexitcode: 0 })).toBe(exitIdle);
        expect(withExitedBeforeSession(exitIdle, undefined)).toBe(exitIdle);
        expect(withExitedBeforeSession(exitIdle, null)).toBe(exitIdle);
    });

    it("hands back the same object while the process runs or starts, or when no status is read", () => {
        expect(withExitedBeforeSession(launch, running)).toBe(launch);
        const init = { shellprocstatus: "init", shellprocexitcode: 0 };
        expect(withExitedBeforeSession(launch, init)).toBe(launch);
        expect(withExitedBeforeSession(launch, undefined)).toBe(launch);
        expect(withExitedBeforeSession(launch, null)).toBe(launch);
    });

    it("agrees with exitedBeforeSession on the agent it returns: it still reads exited, so a send takes that branch", () => {
        const out = withExitedBeforeSession(launch, done);
        expect(exitedBeforeSession(out, done)).toBe(true);
        expect(chatEmptyView({ agent: "claude", ...out }, { status: done, screen: [] }).phase).toBe("exited");
    });

    it("hands a plain terminal back unchanged: its shell ending is no launch that died", () => {
        const terminal = { ...launch, state: "idle" as const, kind: "terminal" as const };
        expect(withExitedBeforeSession(terminal, done)).toBe(terminal);
        const stamped = { ...terminal, idleSince: 1_700_000_002_000 };
        expect(withExitedBeforeSession(stamped, done)).toBe(stamped);
        const working = { ...launch, kind: "terminal" as const };
        expect(withExitedBeforeSession(working, done)).toBe(working);
    });
});

describe("needsControllerStatus", () => {
    // the roster row a reload leaves for an agent that exited before its session: wavesrv's retained exit event, idle and
    // stamped, with no transcript path
    const row: Pick<AgentVM, "state" | "blockId" | "transcriptPath" | "startError" | "sleeping" | "kind"> = {
        state: "idle",
        blockId: "b1",
    };
    const status = { shellprocstatus: "running", shellprocexitcode: 0, shellprocstartts: 1_000 };

    it("holds for an idle agent with a block, no transcript path, no start error, awake, and no status read", () => {
        expect(needsControllerStatus(row, undefined)).toBe(true);
        expect(needsControllerStatus(row, null)).toBe(true);
    });

    it("does not hold once the store has a status, whatever it says", () => {
        expect(needsControllerStatus(row, status)).toBe(false);
        expect(needsControllerStatus(row, { shellprocstatus: "done", shellprocexitcode: 1 })).toBe(false);
        expect(needsControllerStatus(row, { shellprocstatus: "init", shellprocexitcode: 0 })).toBe(false);
    });

    it("does not hold for an agent that is not idle", () => {
        expect(needsControllerStatus({ ...row, state: "working" }, undefined)).toBe(false);
        expect(needsControllerStatus({ ...row, state: "asking" }, undefined)).toBe(false);
    });

    it("does not hold for an agent with no block", () => {
        expect(needsControllerStatus({ ...row, blockId: undefined }, undefined)).toBe(false);
        expect(needsControllerStatus({ ...row, blockId: "" }, undefined)).toBe(false);
    });

    it("does not hold for an agent that reported a session (a transcript path)", () => {
        expect(needsControllerStatus({ ...row, transcriptPath: "C:\\x\\s.jsonl" }, undefined)).toBe(false);
    });

    it("does not hold for a controller that refused to start", () => {
        expect(needsControllerStatus({ ...row, startError: "boom" }, undefined)).toBe(false);
    });

    it("does not hold for a sleeping agent", () => {
        expect(needsControllerStatus({ ...row, sleeping: { since: 1, freedBytes: 0 } }, undefined)).toBe(false);
    });

    // a terminal has a block, reads idle and has no transcript path, yet no session to start: a read of its controller
    // would only cost a round trip per terminal
    it("does not hold for a plain terminal, though it holds every other condition", () => {
        expect(needsControllerStatus({ ...row, kind: "terminal" }, undefined)).toBe(false);
        expect(needsControllerStatus({ ...row, kind: "terminal" }, null)).toBe(false);
        expect(needsControllerStatus({ ...row, kind: "agent" }, undefined)).toBe(true);
        expect(needsControllerStatus({ ...row, kind: "background" }, undefined)).toBe(true);
    });
});

describe("relaunching", () => {
    // the row Restart leaves while the relaunch boots: the exit event's idle, stamped with the exit time
    type Row = Pick<AgentVM, "state" | "startError" | "sleeping" | "transcriptPath" | "idleSince">;
    const idle: Row = { state: "idle", idleSince: 10_000 };
    const init = { shellprocstatus: "init", shellprocexitcode: 0 };
    const runningAt = (ts: number) => ({ shellprocstatus: "running", shellprocexitcode: 0, shellprocstartts: ts });
    const done = { shellprocstatus: "done", shellprocexitcode: 1, shellprocstartts: 1_000, shellprocexitts: 2_000 };

    it("holds for an idle row with no session while the controller is initializing", () => {
        expect(relaunching(idle, init)).toBe(true);
    });

    it("holds when the process started after the row went idle", () => {
        expect(relaunching(idle, runningAt(10_001))).toBe(true);
        expect(relaunching(idle, runningAt(60_000))).toBe(true);
    });

    it("does not hold when the process started before, or at the moment, the row went idle: that idle is the harness's own", () => {
        expect(relaunching(idle, runningAt(9_999))).toBe(false);
        expect(relaunching(idle, runningAt(10_000))).toBe(false);
    });

    it("does not hold for a running status with no start stamp", () => {
        expect(relaunching(idle, { shellprocstatus: "running", shellprocexitcode: 0 })).toBe(false);
    });

    it("does not hold for an idle row with no stamp: there is nothing to compare a start with", () => {
        expect(relaunching({ state: "idle" }, runningAt(60_000))).toBe(false);
        expect(relaunching({ state: "idle" }, init)).toBe(false);
    });

    it("does not hold for a row that reported a session (a transcript path)", () => {
        expect(relaunching({ ...idle, transcriptPath: "C:\\x\\s.jsonl" }, init)).toBe(false);
        expect(relaunching({ ...idle, transcriptPath: "C:\\x\\s.jsonl" }, runningAt(60_000))).toBe(false);
    });

    it("does not hold for a row that is not idle", () => {
        expect(relaunching({ ...idle, state: "working" }, init)).toBe(false);
        expect(relaunching({ ...idle, state: "asking" }, runningAt(60_000))).toBe(false);
    });

    it("does not hold for a controller that refused to start, or a sleeping agent", () => {
        expect(relaunching({ ...idle, startError: "boom" }, init)).toBe(false);
        expect(relaunching({ ...idle, sleeping: { since: 1, freedBytes: 0 } }, init)).toBe(false);
    });

    it("does not hold for a process that ended, or with no status read", () => {
        expect(relaunching(idle, done)).toBe(false);
        expect(relaunching(idle, undefined)).toBe(false);
        expect(relaunching(idle, null)).toBe(false);
    });
});

describe("chatEmptyView, a Restart that boots", () => {
    const harness = { agent: "claude", project: "arcterm" };
    const idle = { ...harness, state: "idle" as const, idleSince: 10_000 };
    const init = { shellprocstatus: "init", shellprocexitcode: 0 };
    const runningAt = (ts: number) => ({ shellprocstatus: "running", shellprocexitcode: 0, shellprocstartts: ts });
    const done = { shellprocstatus: "done", shellprocexitcode: 1, shellprocstartts: 1_000, shellprocexitts: 2_000 };

    it("reads an idle row with no session as starting while the controller initializes", () => {
        expect(chatEmptyView(idle, { status: init, screen: [] })).toEqual({
            phase: "starting",
            title: "Starting Claude Code…",
            detail: "Setting up a new conversation in arcterm",
        });
    });

    it("reads a running process started after the row's idle as starting", () => {
        expect(chatEmptyView(idle, { status: runningAt(10_500), screen: [] }).phase).toBe("starting");
    });

    it("reads a running process started before the row's idle as ready: the harness idle at its prompt", () => {
        const v = chatEmptyView({ ...idle, model: "opus 5.5" }, { status: runningAt(9_000), screen: [] });
        expect(v.phase).toBe("ready");
        expect(v.title).toBe("New conversation");
        expect(v.facts).toBe("opus 5.5 · arcterm");
    });

    it("reads ready with a transcript path, whatever the status says", () => {
        const withPath = { ...idle, transcriptPath: "C:\\x\\s.jsonl" };
        expect(chatEmptyView(withPath, { status: init, screen: [] }).phase).toBe("ready");
        expect(chatEmptyView(withPath, { status: runningAt(60_000), screen: [] }).phase).toBe("ready");
    });

    it("reads ready with no idle stamp and a running status", () => {
        const { idleSince: _stamp, ...unstamped } = idle;
        expect(chatEmptyView(unstamped, { status: runningAt(60_000), screen: [] }).phase).toBe("ready");
    });

    it("still reads exited for a status of done", () => {
        const v = chatEmptyView(idle, { status: done, screen: ["boom"] });
        expect(v.phase).toBe("exited");
        expect(v.title).toBe("Claude Code exited before it started a session");
    });

    it("keeps a refused start as failed and a sleeping agent as asleep over a boot", () => {
        expect(chatEmptyView({ ...idle, startError: "boom" }, { status: init, screen: [] }).phase).toBe("failed");
        expect(
            chatEmptyView({ ...idle, sleeping: { since: 1, freedBytes: 0 } }, { status: init, screen: [] }).phase
        ).toBe("asleep");
    });

    it("reads ready with no status read, as it did", () => {
        expect(chatEmptyView(idle, { status: undefined, screen: null }).phase).toBe("ready");
        expect(chatEmptyView(idle).phase).toBe("ready");
    });
});

describe("harnessLabel", () => {
    it("names the harness as Chat's empty area does, and the agent when it knows none", () => {
        expect(harnessLabel("claude")).toBe("Claude Code");
        expect(harnessLabel("pi")).toBe("Pi");
        expect(harnessLabel(undefined)).toBe("the agent");
        expect(harnessLabel("nonesuch")).toBe("the agent");
    });
});

describe("chatEmptyPeek", () => {
    it("drops trailing blank rows and the controller's own exit lines", () => {
        expect(
            chatEmptyPeek([
                "hello from the harness",
                "[command exited (exit code 3)]",
                "",
                "process finished with exit code = 3",
                "   ",
                "",
            ])
        ).toEqual(["hello from the harness"]);
        expect(chatEmptyPeek(["a", "[shell terminated]", ""])).toEqual(["a"]);
    });

    it("keeps the reason a start failed with, which the controller writes as its own line", () => {
        expect(chatEmptyPeek(["[failed to start: file not found]", "", ""])).toEqual([
            "[failed to start: file not found]",
        ]);
    });

    it("keeps the last 6 rows", () => {
        const rows = ["1", "2", "3", "4", "5", "6", "7", "8", "", ""];
        expect(PEEK_MAX_LINES).toBe(6);
        expect(chatEmptyPeek(rows)).toEqual(["3", "4", "5", "6", "7", "8"]);
    });

    it("keeps blank rows between the lines and a banner among them is dropped only at the end", () => {
        expect(chatEmptyPeek(["a", "", "b", "process finished with exit code = 1"])).toEqual(["a", "", "b"]);
        expect(chatEmptyPeek(["process finished with exit code = 1", "b"])).toEqual([
            "process finished with exit code = 1",
            "b",
        ]);
    });

    it("is empty for no screen or an all-blank one", () => {
        expect(chatEmptyPeek(null)).toEqual([]);
        expect(chatEmptyPeek(undefined)).toEqual([]);
        expect(chatEmptyPeek(["", "  ", ""])).toEqual([]);
    });

    it("labels one line or a count of them", () => {
        const one = chatEmptyView(
            { agent: "claude", state: "idle" },
            { status: { shellprocstatus: "done", shellprocexitcode: 1 }, screen: ["x", ""] }
        );
        expect(one.peekLabel).toBe("last line");
        const three = chatEmptyView(
            { agent: "claude", state: "idle" },
            { status: { shellprocstatus: "done", shellprocexitcode: 1 }, screen: ["x", "y", "z", ""] }
        );
        expect(three.peekLabel).toBe("last 3 lines");
        const none = chatEmptyView(
            { agent: "claude", state: "idle" },
            { status: { shellprocstatus: "done", shellprocexitcode: 1 }, screen: [] }
        );
        expect(none.peek).toEqual([]);
        expect(none.peekLabel).toBeUndefined();
    });
});
