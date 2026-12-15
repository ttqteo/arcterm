// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Delete an ended session (docs/superpowers/specs/2026-10-07-session-delete-design.md): wavesrv moves a Claude
// session's transcript into ~/.arc/trash, where it is purged after 7 days. Whether a session offers it is the pure
// canDeleteSession; the confirm, the RPC and the archive reload are the rest of this file, shared by the sidebar row's
// menu, History's detail header and the command palette's session actions.

import { pushToast } from "@/app/cockpit/notificationstore";
import { modalsModel } from "@/app/store/modalmodel";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { fireAndForget } from "@/util/util";
import { dropFromProjectSessions } from "./projecthistorystore";
import { dropFromArchive, loadSessionsArchive, type LiveSession } from "./sessionsarchivestore";

export const DELETE_SESSION_LABEL = "Delete session";

const TASK_MAX = 80;

export type DeletableSession = Pick<LiveSession, "runtime" | "live" | "transcriptpath" | "task">;

// only an ended Claude session: pi and the other runtimes keep theirs, and a live one is still being written
export function canDeleteSession(s: Pick<LiveSession, "runtime" | "live" | "transcriptpath">): boolean {
    return s.runtime === "claude" && !s.live && s.transcriptpath !== "";
}

// the first prompt can run to paragraphs: one line, 80 characters
function taskLabel(task: string): string {
    const line = task.replace(/\s+/g, " ").trim();
    if (line === "") {
        return "(untitled session)";
    }
    return line.length > TASK_MAX ? `${line.slice(0, TASK_MAX).trimEnd()}…` : line;
}

export function deleteSessionMessage(task: string): string {
    return `Delete session '${taskLabel(task)}'? Its transcript moves to ~/.arc/trash and is purged after 7 days; the session will no longer be in claude --resume.`;
}

// An open agent's two ways out (agentactions.ts): Archive stops it and keeps its conversation in History, where the reopen
// chord brings it back; Delete stops it and moves its transcript to the trash, as Delete session does an ended one.
export const ARCHIVE_LABEL = "Archive";
export const DELETE_AGENT_LABEL = "Delete";

type DeletableAgent = { kind?: string; agent?: string; transcriptPath?: string; runId?: string };

// a Claude agent with a transcript, outside a run: only a Claude transcript goes to the trash, and a run's lead or worker
// shares its run with the others, so deleting one alone leaves the run half there
export function canDeleteAgent(vm: DeletableAgent): boolean {
    return vm.kind !== "terminal" && vm.agent === "claude" && (vm.transcriptPath ?? "") !== "" && vm.runId == null;
}

// what Archive's confirm says: a working agent loses its turn, and only a transcript can come back
export function archiveAgentMessage(
    vm: { name: string; state?: string; transcriptPath?: string },
    reopenKeys: string
): string {
    const keep = vm.transcriptPath
        ? `The conversation stays in History, and ${reopenKeys} reopens it.`
        : "It has no conversation to keep yet.";
    return vm.state === "working"
        ? `"${vm.name}" is working. Archiving stops its turn now. ${keep}`
        : `Archive "${vm.name}"? It stops the agent. ${keep}`;
}

// Archive (a menu, the close chord, a × button) asks only where the dialog tells something the reopen chord cannot undo:
// a working agent loses its turn, and a terminal's shell ends for good. Every other agent closes at once, and
// archivedToast says how to bring it back.
export function archiveAsks(vm: { kind?: string; state?: string }): boolean {
    return vm.kind === "terminal" || vm.state === "working";
}

export function archivedToast(
    vm: { name: string; transcriptPath?: string },
    reopenKeys: string
): { title: string; message: string } {
    return {
        title: `Archived "${vm.name}"`,
        message: vm.transcriptPath ? `${reopenKeys} reopens it.` : "",
    };
}

export function deleteAgentMessage(name: string): string {
    return `Stop "${name}" and delete its conversation? The transcript moves to ~/.arc/trash and is purged after 7 days. It leaves History and claude --resume.`;
}

// Move the session to the trash, take its row out now (the reload below re-reads only the first page, and the row may
// sit on an older one), then reload the archive. The server refuses a session that is still
// running (or a path that is not a Claude transcript) and says why; that message is shown as it came. onDeleted runs
// once it is gone, for a view that was reading it.
export async function deleteSession(session: DeletableSession, onDeleted?: () => void): Promise<void> {
    if (!canDeleteSession(session)) {
        return;
    }
    try {
        await RpcApi.DeleteAgentSessionCommand(TabRpcClient, { transcriptpath: session.transcriptpath });
    } catch (e) {
        pushToast({
            title: "Could not delete the session",
            message: e instanceof Error ? e.message : String(e),
            level: "error",
        });
        return;
    }
    onDeleted?.();
    dropFromArchive(session.transcriptpath);
    dropFromProjectSessions(session.transcriptpath);
    await loadSessionsArchive();
}

export function confirmDeleteSession(session: DeletableSession, onDeleted?: () => void): void {
    if (!canDeleteSession(session)) {
        return;
    }
    modalsModel.pushModal("ConfirmModal", {
        title: DELETE_SESSION_LABEL,
        message: deleteSessionMessage(session.task),
        confirmLabel: "Delete",
        destructive: true,
        onConfirm: () => fireAndForget(() => deleteSession(session, onDeleted)),
    });
}
