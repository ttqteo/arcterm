// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Clean Slate's three acts in the cockpit: the stop (the palette row and Mod+Shift+Backspace), which asks first with the
// stop's own counts; the report (the Needs you row opens it, and it opens on its own after a stop); and the Resume (the
// row's button and the report's foot). The words are cleanslate.ts's.

import { dismissToast, pushToast } from "@/app/cockpit/notificationstore";
import { modalsModel } from "@/app/store/modalmodel";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { loadAttention } from "@/app/view/agents/attentionstore";
import { fireAndForget } from "@/util/util";
import { cleanSlateConfirm, cleanSlateResumeText, cleanSlateStoppedText } from "./cleanslate";

// a stop waits out a run's merge and each agent's tree; a resume reopens every agent: the budget wsh gives them
export const CLEAN_SLATE_TIMEOUT_MS = 10 * 60 * 1000;

export const CLEAN_SLATE_REPORT_MODAL = "CleanSlateReportModal";

function errorText(e: unknown): string {
    return e instanceof Error ? e.message : String(e);
}

// set from the key press until the confirm is up, and while a stop runs: a second press in the count's round trip would
// stack a second confirm, and one during a stop would ask about what is already stopping
let starting = false;
let stopping = false;

/** The stop: its confirm, counted now, then the stop itself on Stop everything. */
export async function startCleanSlate(): Promise<void> {
    if (starting || stopping || modalsModel.isModalOpen(CLEAN_SLATE_REPORT_MODAL)) {
        return;
    }
    starting = true;
    let preview: CleanSlatePreviewData;
    try {
        preview = await RpcApi.CleanSlatePreviewCommand(TabRpcClient, {}, { timeout: 10_000 });
    } catch (e) {
        pushToast({ title: "Clean Slate could not count what runs", message: errorText(e), level: "error" });
        return;
    } finally {
        starting = false;
    }
    const c = cleanSlateConfirm(preview);
    modalsModel.pushModal("ConfirmModal", {
        title: c.title,
        message: c.message,
        confirmLabel: c.confirmLabel,
        destructive: true,
        onConfirm: () => fireAndForget(stopNow),
    });
}

async function stopNow(): Promise<void> {
    stopping = true;
    try {
        await stopAll();
    } finally {
        stopping = false;
    }
}

async function stopAll(): Promise<void> {
    // up while the stop runs (each agent's tree takes a moment to end), and taken down once it is over
    const stoppingId = pushToast({
        title: "Stopping every agent…",
        message: "Runs pause and agents go to sleep.",
        level: "info",
    });
    let d: CleanSlateData;
    try {
        d = await RpcApi.CleanSlateStopCommand(TabRpcClient, {}, { timeout: CLEAN_SLATE_TIMEOUT_MS });
    } catch (e) {
        pushToast({ title: "Clean Slate failed", message: errorText(e), level: "error" });
        return;
    } finally {
        dismissToast(stoppingId);
        fireAndForget(loadAttention);
    }
    pushToast({
        title: cleanSlateStoppedText(d),
        message: "Resume on its row in Needs you brings it all back.",
        level: "info",
    });
    openCleanSlateReport();
}

// set by the report while it plays its exit: an open pressed then brings that dialog back instead of being lost under a
// close already on its way (cleanslatereport.tsx)
let reviveClosing: (() => void) | null = null;

export function setReviveClosingReport(fn: (() => void) | null): void {
    reviveClosing = fn;
}

/** The report dialog, over whatever is open; a second open while it is up (a double click on the row) adds nothing, and
 *  one while it is closing keeps it. */
export function openCleanSlateReport(): void {
    if (modalsModel.isModalOpen(CLEAN_SLATE_REPORT_MODAL)) {
        reviveClosing?.();
        return;
    }
    modalsModel.pushModal(CLEAN_SLATE_REPORT_MODAL, {});
}

/**
 * The Resume. Resolves to what it said, ok false when something could not come back (the Clean Slate stays, holding
 * it) or the call failed; the attention list is reloaded so the row leaves, or recounts, now.
 */
export async function resumeCleanSlate(): Promise<{ ok: boolean; text: string }> {
    try {
        const d = await RpcApi.CleanSlateResumeCommand(TabRpcClient, { timeout: CLEAN_SLATE_TIMEOUT_MS });
        return cleanSlateResumeText(d);
    } catch (e) {
        return { ok: false, text: `Resume failed: ${errorText(e)}` };
    } finally {
        fireAndForget(loadAttention);
    }
}
