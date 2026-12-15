// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { pushToast } from "@/app/cockpit/notificationstore";
import { atoms } from "@/app/store/global-atoms";
import { globalStore } from "@/app/store/jotaiStore";
import { modalsModel } from "@/app/store/modalmodel";
import { formatChordString } from "@/util/keysym";
import { fireAndForget } from "@/util/util";
import type { AgentsViewModel } from "./agents";
import { projectCloseMessage, type ProjectClose } from "./agentsidebarmodel";
import { sendToAgent } from "./agentsubmit";
import type { AgentVM } from "./agentsviewmodel";
import type { ConfirmHow } from "./closelog";
import { closeTabLogged, logClose } from "./closetab";
import { dismissKey, toggleInSet } from "./cockpitsurfacemodel";
import {
    closedPickedToast,
    closePickedConfirm,
    closePickedLabel,
    type ClosePick,
    type CloseRunPick,
} from "./consumers";
import { startedRunTabIds } from "./donesuggest";
import { noteClosed } from "./recentlyclosed";
import { leadRunTabIds } from "./runlineage";
import { hideStartedRuns } from "./runoriginstore";
import {
    ARCHIVE_LABEL,
    archiveAgentMessage,
    archiveAsks,
    archivedToast,
    canDeleteAgent,
    DELETE_AGENT_LABEL,
    deleteAgentMessage,
    deleteSession,
} from "./sessiondelete";
import { isWaking } from "./wakingstore";

// The close-agent chord (bindings.ts), as a terminal app closes its tab: Windows Terminal's Ctrl+Shift+W on Windows,
// where Ctrl+W is the shell's delete-word, and the same shape on a Mac, ⌘⇧W.
export function closeAgentChord(): string {
    return "Mod:Shift:w";
}

// a tab being closed: its transcript, when it has one, is what the reopen stack keeps; its state and runtime pick the
// confirm's words and whether it can be deleted
type ClosingVM = Pick<AgentVM, "id" | "name" | "kind"> &
    Partial<Pick<AgentVM, "transcriptPath" | "state" | "agent" | "runId" | "task">>;

// the reopen chord (bindings.ts reopen-agent) that brings an archived agent back
const REOPEN_CHORD = "Mod:Shift:t";

function closeTabs(workspaceId: string, tabIds: string[], why: string): void {
    fireAndForget(async () => {
        for (const id of tabIds) {
            await closeTabLogged(workspaceId, id, why);
        }
    });
}

// Close a whole session (its id is the tabId). Shows the same confirm modal as the header Close
// button, then CloseTab -> wcore.DeleteTab tears down the block and reassigns the active tab.
// Takes the VM rather than loose id/name strings so the prompt can never name one session while
// closing another — and so a plain terminal, which has no agent to stop, gets its own wording. A closed agent with a
// conversation goes on the reopen stack (recentlyclosed.ts, Mod+Shift+T); a closed run puts back only its lead.
// Given the model, a lead whose run still holds other tabs is offered its whole run: closing the lead
// alone leaves those tabs under a lead-less run row, which read as a close that did nothing. A session that started
// runs which landed is offered the sessions those runs still hold, the same way: its ✓ is where they are closed from.
// `from` names the route that asked (a key, a button, a menu): it goes into the `[close]` lines (closelog.ts), with how
// the dialog was accepted, so a close nobody remembers can be traced. A plain agent that is not working closes without
// the dialog, from every route (archiveAsks), and a toast says how to reopen it; its [close] line reads "(no dialog)".
// The run choices above still ask, since they are a choice and not a check.
export function confirmCloseSession(
    vm: ClosingVM,
    model?: Pick<AgentsViewModel, "lineageAtom" | "agentsAtom">,
    from = ""
) {
    const ws = globalStore.get(atoms.workspace);
    // not while a wake relaunches it: the close would kill the process the wake waits on (every route lands here, the
    // chord and the row menus included)
    if (ws?.oid == null || isWaking(vm.id)) {
        return;
    }
    const runTabIds =
        model && leadRunTabIds(globalStore.get(model.lineageAtom), globalStore.get(model.agentsAtom), vm.id);
    logClose({ kind: "ask", tabId: vm.id, name: vm.name, from });
    const confirmed = (how: ConfirmHow | undefined, what: string) => {
        logClose({ kind: "confirm", tabId: vm.id, name: vm.name, from: what ? `${from} ${what}` : from, how });
    };
    if (runTabIds) {
        const others = runTabIds.length - 1;
        modalsModel.pushModal("ConfirmModal", {
            title: "Archive lead",
            message: `"${vm.name}" leads a run with ${others === 1 ? "1 other open session" : `${others} other open sessions`}. Archive the whole run, or only the lead and leave its workers running? Their conversations stay in History.`,
            confirmLabel: "Archive run",
            altLabel: "Archive lead only",
            onConfirm: (how: ConfirmHow) => {
                confirmed(how, "(run)");
                noteClosed([vm]);
                closeTabs(ws.oid, runTabIds, `close run from ${from || "?"}`);
            },
            onAlt: () => {
                confirmed(undefined, "(lead only)");
                noteClosed([vm]);
                closeTabs(ws.oid, [vm.id], `close lead from ${from || "?"}`);
            },
        });
        return;
    }
    const startedTabIds = model
        ? startedRunTabIds(globalStore.get(model.lineageAtom), globalStore.get(model.agentsAtom), vm.id)
        : [];
    if (startedTabIds.length > 0) {
        const n = startedTabIds.length;
        modalsModel.pushModal("ConfirmModal", {
            title: "Archive agent and run",
            message: `"${vm.name}" started a run that landed and still holds ${n === 1 ? "1 open session" : `${n} open sessions`}. Archive them with it, or only this agent? Their conversations stay in History.`,
            confirmLabel: "Archive all",
            altLabel: "Archive agent only",
            onConfirm: (how: ConfirmHow) => {
                confirmed(how, "(with run)");
                noteClosed([vm]);
                closeTabs(ws.oid, [vm.id, ...startedTabIds], `close with run from ${from || "?"}`);
            },
            onAlt: () => {
                confirmed(undefined, "(agent only)");
                noteClosed([vm]);
                closeTabs(ws.oid, [vm.id], `close from ${from || "?"}`);
            },
        });
        return;
    }
    const isTerminal = vm.kind === "terminal";
    if (!archiveAsks(vm)) {
        logClose({ kind: "confirm", tabId: vm.id, name: vm.name, from: `${from} (no dialog)` });
        noteClosed([vm]);
        fireAndForget(() => closeTabLogged(ws.oid, vm.id, `close from ${from || "?"}`));
        pushToast({ ...archivedToast(vm, formatChordString(REOPEN_CHORD)), level: "info", check: true });
        return;
    }
    modalsModel.pushModal("ConfirmModal", {
        title: isTerminal ? "Close terminal" : "Archive agent",
        message: isTerminal
            ? `Close the terminal "${vm.name}"? This ends its shell and can't be undone.`
            : archiveAgentMessage(vm, formatChordString(REOPEN_CHORD)),
        confirmLabel: isTerminal ? "Close terminal" : ARCHIVE_LABEL,
        // Archive can be undone (the reopen chord, History): the dialog takes the plain tone, a closed shell the danger one
        destructive: isTerminal,
        onConfirm: (how: ConfirmHow) => {
            confirmed(how, "");
            noteClosed([vm]);
            fireAndForget(() => closeTabLogged(ws.oid, vm.id, `close from ${from || "?"}`));
        },
    });
}

// Delete an open Claude agent: close its tab, then move its transcript to the trash as Delete session does an ended one
// (the server refuses a transcript an open tab still holds, so the close goes first). It skips the reopen stack: there is
// nothing left to reopen. Only for what canDeleteAgent allows, which leaves a run's lead and workers to Archive.
export function confirmDeleteAgent(vm: ClosingVM, from = "") {
    const ws = globalStore.get(atoms.workspace);
    if (ws?.oid == null || isWaking(vm.id) || !canDeleteAgent(vm)) {
        return;
    }
    const transcriptpath = vm.transcriptPath ?? "";
    logClose({ kind: "ask", tabId: vm.id, name: vm.name, from: `${from} (delete)` });
    modalsModel.pushModal("ConfirmModal", {
        title: "Delete agent",
        message: deleteAgentMessage(vm.name),
        confirmLabel: DELETE_AGENT_LABEL,
        destructive: true,
        onConfirm: (how: ConfirmHow) => {
            logClose({ kind: "confirm", tabId: vm.id, name: vm.name, from: `${from} (delete)`, how });
            fireAndForget(async () => {
                await closeTabLogged(ws.oid, vm.id, `delete from ${from || "?"}`);
                await deleteSession({ runtime: "claude", live: false, transcriptpath, task: vm.task ?? vm.name });
            });
        },
    });
}

// Close every tab a run still holds. A run whose lead was closed stays in the roster for as long as any of its
// task tabs does, and those hide under its folds, so the run row is the one place to clear them from.
export function confirmCloseRun(title: string, tabIds: string[]) {
    const ws = globalStore.get(atoms.workspace);
    if (ws?.oid == null || tabIds.length === 0) {
        return;
    }
    const sessions = tabIds.length === 1 ? "its 1 open session" : `its ${tabIds.length} open sessions`;
    modalsModel.pushModal("ConfirmModal", {
        title: "Archive run",
        message: `Archive "${title}" and ${sessions}? This stops those agents. Their conversations stay in History.`,
        confirmLabel: "Archive run",
        destructive: false,
        onConfirm: () => closeTabs(ws.oid, tabIds, "close run (run row)"),
    });
}

// Close a whole project folder (its menu's Close project…): every agent and terminal in it (projectClose), after a
// confirm that says how many and how many are at work. They go on the reopen stack, as a closed agent does, so its
// conversations stay in Conversations; the folder's councils and services stay.
export function confirmCloseProject(project: string, close: ProjectClose): void {
    const message = projectCloseMessage(project, close);
    if (message === "") {
        return;
    }
    modalsModel.pushModal("ConfirmModal", {
        title: "Close project",
        message,
        confirmLabel: "Close project",
        destructive: true,
        onConfirm: () => closeSessions([...close.agents, ...close.terminals], `close project ${project}`),
    });
}

// Close several sessions at once, with no confirm of its own: the caller asked (the Consumers panel's ticked rows).
// They go on the reopen stack too, the first given on top.
export function closeSessions(vms: ClosingVM[], why: string): void {
    const ws = globalStore.get(atoms.workspace);
    if (ws?.oid == null || vms.length === 0) {
        return;
    }
    noteClosed(vms);
    closeTabs(
        ws.oid,
        vms.map((vm) => vm.id),
        why
    );
}

// Close several sessions one after another, with no confirm: Review the sidebar's Close N (reviewstore.ts). Each goes
// through closeTabLogged in turn and a failure does not stop the next. Only the sessions that closed go on the reopen
// stack (the first given on top, as closeSessions puts them), so a conversation whose tab is still open is never offered
// back. Resolves to the error message of each session that failed, by its id; an empty map means every close went through.
export async function closeSessionsEach(vms: ClosingVM[], why: string): Promise<Map<string, string>> {
    const errors = new Map<string, string>();
    const ws = globalStore.get(atoms.workspace);
    const closed: ClosingVM[] = [];
    for (const vm of vms) {
        if (ws?.oid == null) {
            errors.set(vm.id, "No workspace is open.");
            continue;
        }
        try {
            await closeTabLogged(ws.oid, vm.id, why);
            closed.push(vm);
        } catch (err) {
            errors.set(vm.id, err instanceof Error ? err.message : String(err));
        }
    }
    if (closed.length > 0) {
        noteClosed(closed);
    }
    return errors;
}

type ClosingRows = (ClosePick & { vm: ClosingVM })[];

// Close on several agents at once (the Resource Manager's ticked rows, the Agent tree's picked rows), and on whole runs
// (the picked rows of run agents, the run chip's finished runs): every session of each run in `runs` closes with it. At
// once when no session is working and every run is finished, else after a confirm naming the working sessions and the
// runs still going; its button reads `label` (closePickedLabel by default). A toast says what closed, the closed runs
// leave their session's run chip, and `done` runs after (to clear the selection). Their conversations stay under
// Conversations to resume.
export function confirmCloseAgents(
    rows: ClosingRows,
    from: string,
    done?: () => void,
    more: { runs?: readonly (CloseRunPick & { runId: string; sessions: ClosingRows })[]; label?: string } = {}
): void {
    const runs = more.runs ?? [];
    const vms = [...rows, ...runs.flatMap((r) => r.sessions)]
        .map((r) => r.vm)
        .filter((vm, i, all) => all.findIndex((x) => x.id === vm.id) === i);
    if (vms.length === 0) {
        return;
    }
    const closeNow = () => {
        closeSessions(vms, from);
        hideStartedRuns(runs.map((r) => r.runId));
        done?.();
        pushToast({ title: closedPickedToast(rows, runs), message: "", level: "info" });
    };
    const ask = closePickedConfirm(rows, runs);
    if (ask == null) {
        closeNow();
        return;
    }
    modalsModel.pushModal("ConfirmModal", {
        title: runs.length > 0 ? "Archive runs" : "Archive agents",
        message: ask,
        confirmLabel: more.label ?? closePickedLabel(rows, runs),
        destructive: false,
        onConfirm: closeNow,
    });
}

// NUDGE_INPUT is what the rail's Resume types: a quiet agent picks it up as a new turn
export const NUDGE_INPUT = "continue\r";

// driveAgent types into an agent's terminal; a card without a terminal block has nothing to drive. A line ending in "\r"
// (NUDGE_INPUT, "/compact\r") is submitted with its Enter as a write of its own (agentsubmit.ts sendToAgent)
export function driveAgent(blockId: string | undefined, data: string): void {
    if (!blockId) {
        return;
    }
    fireAndForget(() => sendToAgent(blockId, data));
}

// interruptAgent cancels the current turn: Esc typed into the terminal, as the composer would
export function interruptAgent(blockId: string | undefined): void {
    driveAgent(blockId, "\x1b");
}

export function toggleAgentBackground(model: Pick<AgentsViewModel, "backgroundedIdsAtom">, id: string): void {
    globalStore.set(model.backgroundedIdsAtom, toggleInSet(globalStore.get(model.backgroundedIdsAtom), id));
}

export function dismissAgent(
    model: Pick<AgentsViewModel, "dismissedAtom">,
    agent: Pick<AgentVM, "id" | "idleSince">
): void {
    globalStore.set(model.dismissedAtom, new Set(globalStore.get(model.dismissedAtom)).add(dismissKey(agent)));
}
