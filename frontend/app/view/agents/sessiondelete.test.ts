// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { beforeEach, describe, expect, it, vi } from "vitest";

const deleteAgentSessionCommand = vi.fn();
const loadSessionsArchive = vi.fn();
const dropFromArchive = vi.fn();
const pushModal = vi.fn();
const pushToast = vi.fn();

vi.mock("@/app/store/wshclientapi", () => ({
    RpcApi: { DeleteAgentSessionCommand: (...args: any[]) => deleteAgentSessionCommand(...args) },
}));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: { id: "client" } }));
vi.mock("@/app/store/modalmodel", () => ({ modalsModel: { pushModal: (...args: any[]) => pushModal(...args) } }));
vi.mock("@/app/cockpit/notificationstore", () => ({ pushToast: (...args: any[]) => pushToast(...args) }));
vi.mock("./sessionsarchivestore", () => ({
    loadSessionsArchive: (...args: any[]) => loadSessionsArchive(...args),
    dropFromArchive: (...args: any[]) => dropFromArchive(...args),
}));

import {
    archiveAgentMessage,
    archiveAsks,
    archivedToast,
    canDeleteAgent,
    canDeleteSession,
    confirmDeleteSession,
    DELETE_SESSION_LABEL,
    deleteAgentMessage,
    deleteSession,
    deleteSessionMessage,
    type DeletableSession,
} from "./sessiondelete";

const session = (over: Partial<DeletableSession> = {}): DeletableSession => ({
    runtime: "claude",
    live: false,
    transcriptpath: "/home/u/.claude/projects/p/abc.jsonl",
    task: "fix the build",
    ...over,
});

beforeEach(() => {
    deleteAgentSessionCommand.mockReset();
    loadSessionsArchive.mockReset();
    dropFromArchive.mockReset();
    pushModal.mockReset();
    pushToast.mockReset();
});

describe("canDeleteSession", () => {
    it("is true for an ended Claude session", () => {
        expect(canDeleteSession(session())).toBe(true);
    });
    it("is false for a session that is live", () => {
        expect(canDeleteSession(session({ live: true }))).toBe(false);
    });
    it("is false for pi and every other runtime", () => {
        expect(canDeleteSession(session({ runtime: "pi" }))).toBe(false);
        expect(canDeleteSession(session({ runtime: "codex" }))).toBe(false);
        expect(canDeleteSession(session({ runtime: "opencode" }))).toBe(false);
    });
    it("is false when there is no transcript to move", () => {
        expect(canDeleteSession(session({ transcriptpath: "" }))).toBe(false);
    });
});

describe("canDeleteAgent", () => {
    const vm = { agent: "claude", transcriptPath: "/home/u/.claude/projects/p/abc.jsonl" };
    it("is true for an open Claude agent with a transcript", () => {
        expect(canDeleteAgent(vm)).toBe(true);
        expect(canDeleteAgent({ ...vm, kind: "background" })).toBe(true);
    });
    it("is false for a terminal, another runtime, or no transcript yet", () => {
        expect(canDeleteAgent({ ...vm, kind: "terminal" })).toBe(false);
        expect(canDeleteAgent({ ...vm, agent: "pi" })).toBe(false);
        expect(canDeleteAgent({ ...vm, agent: undefined })).toBe(false);
        expect(canDeleteAgent({ ...vm, transcriptPath: "" })).toBe(false);
        expect(canDeleteAgent({ agent: "claude" })).toBe(false);
    });
    it("is false for a run's lead or worker", () => {
        expect(canDeleteAgent({ ...vm, runId: "run-1" })).toBe(false);
    });
});

describe("archiveAgentMessage", () => {
    it("says a working agent loses its turn, and how to reopen it", () => {
        expect(
            archiveAgentMessage({ name: "fix-build", state: "working", transcriptPath: "/t.jsonl" }, "Ctrl+Shift+T")
        ).toBe(
            '"fix-build" is working. Archiving stops its turn now. The conversation stays in History, and Ctrl+Shift+T reopens it.'
        );
    });
    it("asks plainly for an idle agent, and promises nothing without a transcript", () => {
        expect(archiveAgentMessage({ name: "a", state: "idle", transcriptPath: "/t.jsonl" }, "K")).toBe(
            'Archive "a"? It stops the agent. The conversation stays in History, and K reopens it.'
        );
        expect(archiveAgentMessage({ name: "a", state: "idle" }, "K")).toBe(
            'Archive "a"? It stops the agent. It has no conversation to keep yet.'
        );
    });
});

describe("archiveAsks", () => {
    it("asks for a working agent and for a terminal", () => {
        expect(archiveAsks({ state: "working" })).toBe(true);
        expect(archiveAsks({ kind: "terminal", state: "idle" })).toBe(true);
    });
    it("does not ask for an agent that is not working", () => {
        expect(archiveAsks({ state: "idle" })).toBe(false);
        expect(archiveAsks({ state: "ask" })).toBe(false);
        expect(archiveAsks({ kind: "background" })).toBe(false);
    });
});

describe("archivedToast", () => {
    it("names the agent and the reopen keys when there is a conversation to reopen", () => {
        expect(archivedToast({ name: "fix-build", transcriptPath: "/t.jsonl" }, "Ctrl+Shift+T")).toEqual({
            title: 'Archived "fix-build"',
            message: "Ctrl+Shift+T reopens it.",
        });
    });
    it("promises no reopen without a transcript", () => {
        expect(archivedToast({ name: "a" }, "K")).toEqual({ title: 'Archived "a"', message: "" });
    });
});

describe("deleteAgentMessage", () => {
    it("says it stops the agent and where the transcript goes", () => {
        expect(deleteAgentMessage("fix-build")).toBe(
            'Stop "fix-build" and delete its conversation? The transcript moves to ~/.arc/trash and is purged after 7 days. It leaves History and claude --resume.'
        );
    });
});

describe("deleteSessionMessage", () => {
    it("names the session and says where it goes and for how long", () => {
        expect(deleteSessionMessage("fix the build")).toBe(
            "Delete session 'fix the build'? Its transcript moves to ~/.arc/trash and is purged after 7 days; the session will no longer be in claude --resume."
        );
    });
    it("names an untitled session, and keeps a long or multi-line prompt to one line", () => {
        expect(deleteSessionMessage("")).toContain("'(untitled session)'");
        const msg = deleteSessionMessage(`first line\n\n  second   line ${"x".repeat(200)}`);
        expect(msg).toContain("'first line second line ");
        expect(msg).toContain("…'?");
        expect(msg).not.toContain("\n");
        expect(msg.length).toBeLessThan(300);
    });
});

describe("confirmDeleteSession", () => {
    it("opens a destructive ConfirmModal and deletes nothing until it is confirmed", () => {
        confirmDeleteSession(session());
        expect(pushModal).toHaveBeenCalledTimes(1);
        const [name, props] = pushModal.mock.calls[0];
        expect(name).toBe("ConfirmModal");
        expect(props.title).toBe(DELETE_SESSION_LABEL);
        expect(props.message).toBe(deleteSessionMessage("fix the build"));
        expect(props.destructive).toBe(true);
        expect(deleteAgentSessionCommand).not.toHaveBeenCalled();
    });
    it("deletes the transcript and reloads the archive on confirm", async () => {
        deleteAgentSessionCommand.mockResolvedValue(undefined);
        const onDeleted = vi.fn();
        confirmDeleteSession(session(), onDeleted);
        pushModal.mock.calls[0][1].onConfirm();
        await vi.waitFor(() => expect(onDeleted).toHaveBeenCalled());
        expect(deleteAgentSessionCommand).toHaveBeenCalledWith(
            { id: "client" },
            { transcriptpath: "/home/u/.claude/projects/p/abc.jsonl" }
        );
        expect(loadSessionsArchive).toHaveBeenCalledTimes(1);
    });
});

describe("deleteSession", () => {
    it("shows the server's refusal and leaves the archive alone", async () => {
        deleteAgentSessionCommand.mockRejectedValue(new Error("that session is still running: stop it first"));
        const onDeleted = vi.fn();
        await deleteSession(session(), onDeleted);
        expect(pushToast).toHaveBeenCalledTimes(1);
        const toast = pushToast.mock.calls[0][0];
        expect(toast.level).toBe("error");
        expect(toast.message).toBe("that session is still running: stop it first");
        expect(loadSessionsArchive).not.toHaveBeenCalled();
        expect(onDeleted).not.toHaveBeenCalled();
    });
    it("takes the row out before the reload, which re-reads only page 1 and would leave a row from an older page", async () => {
        deleteAgentSessionCommand.mockResolvedValue(undefined);
        const order: string[] = [];
        dropFromArchive.mockImplementation(() => order.push("drop"));
        loadSessionsArchive.mockImplementation(async () => order.push("reload"));
        await deleteSession(session());
        expect(dropFromArchive).toHaveBeenCalledWith("/home/u/.claude/projects/p/abc.jsonl");
        expect(order).toEqual(["drop", "reload"]);
    });
    it("keeps the row when the server refuses", async () => {
        deleteAgentSessionCommand.mockRejectedValue(new Error("nope"));
        await deleteSession(session());
        expect(dropFromArchive).not.toHaveBeenCalled();
    });
    it("does not call the server for a session it should not delete", async () => {
        await deleteSession(session({ runtime: "pi" }));
        expect(deleteAgentSessionCommand).not.toHaveBeenCalled();
    });
});
