// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Serves the cockpit UI API (wsh ui) on the fixed "cockpit" route. Workers each run in their own tab and the
// frontend otherwise listens only on its boot tab's route, so a stable address is what lets any of them reach
// the one cockpit window. The decisions live in uiapi.ts; this file reads atoms and acts.

import { pushToast } from "@/app/cockpit/notificationstore";
import { buildCommandItems, postCloseContext, type CommandItem } from "@/app/cockpit/palette-commands";
import { atoms } from "@/app/store/global-atoms";
import { globalStore } from "@/app/store/jotaiStore";
import { deriveKeyContext, lastKeyActivityTs } from "@/app/store/keybindings/dispatcher";
import { bindingsAtom } from "@/app/store/keybindings/store";
import { modalsModel } from "@/app/store/modalmodel";
import { RpcResponseHelper, WshClient } from "@/app/store/wshclient";
import { RpcApi } from "@/app/store/wshclientapi";
import { DefaultRouter, TabRpcClient } from "@/app/store/wshrpcutil";
import type { AgentsViewModel } from "@/app/view/agents/agents";
import { dismissBrainstorm, getBrainstorm } from "@/app/view/agents/brainstormstore";
import { getCanvas } from "@/app/view/agents/canvasstore";
import { closeTabLogged, logClose } from "@/app/view/agents/closetab";
import { noteClosed } from "@/app/view/agents/recentlyclosed";
import { isWaking } from "@/app/view/agents/wakingstore";
import { boardBubblesAtom, stageShownAtom } from "@/app/view/boards/boardbubblesstore";
import { openBoardsAtom } from "@/app/view/boards/boardentries";
import { boardOnScreen, boardViewOf } from "@/app/view/boards/boardinview";
import { boardDrawingsAtom, boardSelectedAtom } from "@/app/view/boards/boardstore";
import { briefPeekRecordAtom } from "@/app/view/jarvis/jarvisstore";
import { activeRunIdAtom, activeSubjectAtom } from "@/app/view/jarvis/jarvissubjectstore";
import { openAddress } from "@/app/view/jarvis/openref";
import { showLibrary, showLibraryCouncils } from "@/app/view/library/librarystore";
import { fillKeys } from "@/util/keysym";
import { fireAndForget } from "@/util/util";
import {
    AWAITING_CONFIRMATION,
    brainstormCloseVerdict,
    BUSY_ERROR,
    callerName,
    CLOSE_SELF_DELAY_MS,
    closeSelfText,
    COCKPIT_ROUTE_ID,
    isBusy,
    parseSurfaceAddress,
    resolveAction,
    revealError,
    revealLeavesTrail,
    revealWaitsForUser,
    selectionFor,
    surfaceRevealAction,
    toUiActions,
    waitUntilIdle,
    type SelectionSnapshot,
} from "./uiapi";

// a reveal's failure belongs to the worker that asked, not in a toast at the user
const reportNothing = () => {};

class CockpitUiClient extends WshClient {
    model: AgentsViewModel;

    constructor(model: AgentsViewModel) {
        super(COCKPIT_ROUTE_ID);
        this.model = model;
    }

    async handle_uistate(_rh: RpcResponseHelper): Promise<UiState> {
        const surface = globalStore.get(this.model.surfaceAtom);
        const modalOpen = deriveKeyContext().modalOpen;
        return {
            surface,
            busy: isBusy(Date.now(), lastKeyActivityTs(), modalOpen),
            modalopen: modalOpen,
            selection: selectionFor(surface, this.snapshot()),
            actions: toUiActions(this.actions()),
        };
    }

    async handle_uireveal(rh: RpcResponseHelper, data: CommandUiRevealData): Promise<string> {
        if (revealWaitsForUser(data.address, data.callerblockid)) {
            await this.waitForUser();
        }
        const surfaceTarget = parseSurfaceAddress(data.address);
        if (surfaceTarget != null) {
            if ("error" in surfaceTarget) {
                throw new Error(surfaceTarget.error);
            }
            const action = surfaceRevealAction(surfaceTarget);
            if (action.kind === "councils") {
                showLibraryCouncils(this.model);
            } else if (action.kind === "library") {
                showLibrary(this.model, action.tab);
            } else {
                globalStore.set(this.model.surfaceAtom, action.surface);
            }
            this.trail(data.callerblockid, data.address);
            return "";
        }
        // an empty cwd (Getwd failed) still names the caller, so a canvas reveal says where to run it from
        const caller = data.callerblockid ? { blockId: data.callerblockid, cwd: data.callercwd ?? "" } : undefined;
        // read before the landing attaches it
        const leavesTrail = revealLeavesTrail(data.address, this.attachedTopics(data.callerblockid));
        const result = await openAddress(
            this.model,
            data.address,
            { anchor: data.anchor || undefined, caller },
            reportNothing
        );
        // narrowed with `in`: the tsconfig is not strict, so the `ok` literal does not discriminate the union
        if ("reason" in result) {
            throw new Error(revealError(data.address, result.reason, result.message));
        }
        if (leavesTrail) {
            this.trail(data.callerblockid, data.address);
        }
        return result.notice ?? "";
    }

    async handle_uiinvoke(rh: RpcResponseHelper, data: CommandUiInvokeData): Promise<string> {
        await this.waitForUser();
        const resolved = resolveAction(this.actions(), data.actionid, globalStore.get(this.model.surfaceAtom));
        if ("error" in resolved) {
            throw new Error(resolved.error);
        }
        const item = resolved.item;
        if (item.destructive) {
            this.confirmFor(data.callerblockid, item);
            return AWAITING_CONFIRMATION;
        }
        const modalsBefore = globalStore.get(modalsModel.modalsAtom).length;
        if (item.run() === false) {
            throw new Error(`"${data.actionid}" did nothing here`);
        }
        // the action asked for confirmation itself (code:delete); its modal is the user's trail
        if (globalStore.get(modalsModel.modalsAtom).length > modalsBefore) {
            return AWAITING_CONFIRMATION;
        }
        this.trail(data.callerblockid, item.title);
        return "";
    }

    // `wsh brainstorm close`: the agent was told to stop the brainstorm, so its pane, tab and Chat card go. The agent asked,
    // so no line goes back to it; a judge still weighing is stopped, or its options would land on no question
    async handle_uibrainstormclose(rh: RpcResponseHelper, data: CommandUiBrainstormCloseData): Promise<string> {
        const agent = this.roster().find((a) => a.blockId != null && a.blockId === data.callerblockid);
        if (agent == null) {
            throw new Error("Run wsh brainstorm close from the agent's terminal");
        }
        const verdict = brainstormCloseVerdict(getBrainstorm(agent.id), data.file);
        if (verdict.kind === "error") {
            throw new Error(verdict.message);
        }
        if (verdict.kind === "none") {
            return verdict.message;
        }
        try {
            await RpcApi.BrainstormJudgeStopCommand(TabRpcClient, { blockid: data.callerblockid });
        } catch (e) {
            console.warn("brainstorm close: stopping the judge failed", agent.id, e);
        }
        await dismissBrainstorm(agent.id);
        this.trail(data.callerblockid, `closed the brainstorm ${verdict.topic}`);
        return verdict.message;
    }

    // `wsh agents close --self`, and Claude's EndConversation through its hook: the agent's own tab closes as the person's
    // Close would (the [close] log line, the reopen stack, its judges), with no dialog, since the person told the agent
    // to close or the agent ended the chat. The answer goes back first; the close follows CLOSE_SELF_DELAY_MS later, as
    // it ends the very process waiting on the answer.
    async handle_uiagentcloseself(rh: RpcResponseHelper, data: CommandUiAgentCloseSelfData): Promise<string> {
        const agent = this.roster().find((a) => a.blockId != null && a.blockId === data.callerblockid);
        if (agent == null) {
            throw new Error("Run wsh agents close --self from the agent's own terminal");
        }
        const ws = globalStore.get(atoms.workspace);
        if (ws?.oid == null) {
            throw new Error("the cockpit has no workspace open");
        }
        if (isWaking(agent.id)) {
            throw new Error("this agent is being woken; close it once it is up");
        }
        const text = closeSelfText(agent.name, data.via);
        logClose({ kind: "ask", tabId: agent.id, name: agent.name, from: `agent ${data.via}` });
        noteClosed([agent]);
        pushToast({ title: fillKeys(text.toast), message: "", level: "info" });
        setTimeout(
            () => fireAndForget(() => closeTabLogged(ws.oid, agent.id, `closed itself (${data.via})`)),
            CLOSE_SELF_DELAY_MS
        );
        return text.reply;
    }

    // `wsh board view`, which the arc mod runs as the person sends a prompt: the board on screen beside the caller's chat
    // and the drawing in view. It only reads, so it neither waits for the person nor shows a toast.
    async handle_uiboardview(_rh: RpcResponseHelper, data: CommandUiBoardViewData): Promise<UiBoardView> {
        const agent = this.roster().find((a) => a.blockId != null && a.blockId === data.callerblockid);
        if (agent == null || globalStore.get(this.model.surfaceAtom) !== "agent") {
            return {};
        }
        const board = boardOnScreen(
            agent.id,
            globalStore.get(stageShownAtom(this.model)),
            globalStore.get(boardBubblesAtom),
            globalStore.get(openBoardsAtom)
        );
        if (board == null) {
            return {};
        }
        return boardViewOf(
            board,
            globalStore.get(boardDrawingsAtom(board.boardId)),
            globalStore.get(boardSelectedAtom(board.boardId))
        );
    }

    private async waitForUser(): Promise<void> {
        const idle = await waitUntilIdle({
            now: Date.now,
            lastKeyTs: lastKeyActivityTs,
            modalOpen: () => deriveKeyContext().modalOpen,
            sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
        });
        if (!idle) {
            throw new Error(BUSY_ERROR);
        }
    }

    // the palette's own catalog, judged against the context one frame after a palette would close
    private actions(): CommandItem[] {
        const ctx = postCloseContext(globalStore.get(this.model.surfaceAtom));
        return buildCommandItems(globalStore.get(bindingsAtom), ctx);
    }

    private snapshot(): SelectionSnapshot {
        return {
            focusId: globalStore.get(this.model.focusIdAtom),
            subject: globalStore.get(activeSubjectAtom),
            activeRunIds: globalStore.get(activeRunIdAtom),
            peekRecordId: globalStore.get(briefPeekRecordAtom),
        };
    }

    private confirmFor(blockId: string | undefined, item: CommandItem): void {
        modalsModel.pushModal("ConfirmModal", {
            title: `${this.caller(blockId)} wants to: ${item.title}`,
            message: "An agent asked to run this cockpit action. It can't be undone.",
            confirmLabel: item.title,
            destructive: true,
            onConfirm: () => item.run(),
        });
    }

    private roster() {
        return [...globalStore.get(this.model.agentsAtom), ...globalStore.get(this.model.terminalsAtom)];
    }

    private caller(blockId: string | undefined): string {
        return callerName(this.roster(), blockId);
    }

    private attachedTopics(blockId: string | undefined): { canvas?: string; brainstorm?: string } {
        const agent = blockId ? this.roster().find((a) => a.blockId === blockId) : undefined;
        return agent != null ? { canvas: getCanvas(agent.id)?.topic, brainstorm: getBrainstorm(agent.id)?.topic } : {};
    }

    // a worker moving the view is never unexplained
    private trail(blockId: string | undefined, what: string): void {
        pushToast({ title: `${this.caller(blockId)}: ${what}`, message: "", level: "info" });
    }
}

// returns the unregister, for the effect that owns the cockpit's lifetime
export function setupUiClient(model: AgentsViewModel): () => void {
    DefaultRouter.registerRoute(COCKPIT_ROUTE_ID, new CockpitUiClient(model));
    return () => DefaultRouter.unregisterRoute(COCKPIT_ROUTE_ID);
}
