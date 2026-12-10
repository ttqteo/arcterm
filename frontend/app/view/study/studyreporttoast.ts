// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The toast of the day's English report (canvas study-daily-report): when wavesrv makes the report at 17:30 it publishes
// study:changed with the part "report", and the cockpit toasts it once, on any surface, with Open, which shows the Study
// tab of the agent in focus (or the Study surface's Overview with none). Set up once by the cockpit root, so it does not
// hang on a Study tab being mounted. A report made while no page listened (wavesrv's first tick at launch comes before
// the page) is toasted by the read at setup, when it is still recent (studyreport.ts shouldToast).

import { pushToast } from "@/app/cockpit/notificationstore";
import { globalStore } from "@/app/store/jotaiStore";
import { waveEventSubscribeSingle } from "@/app/store/wps";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { selectRailTab } from "@/app/view/agents/agentrailstore";
import { RAIL_HAS_NONE } from "@/app/view/agents/agentrailtabs";
import type { AgentsViewModel } from "@/app/view/agents/agents";
import { railVisibleAtom } from "@/app/view/agents/railstore";
import { openAddress } from "@/app/view/jarvis/openref";
import { fireAndForget } from "@/util/util";
import { REPORT_TOASTED_KEY, shouldToast, toastTitle } from "./studyreport";

function toastedDay(): string | null {
    try {
        return localStorage.getItem(REPORT_TOASTED_KEY);
    } catch {
        return null;
    }
}

function markToasted(day: string): void {
    try {
        localStorage.setItem(REPORT_TOASTED_KEY, day);
    } catch {
        // storage unavailable: the toast may show again at the next launch within the half hour
    }
}

// Open: the agent in focus with its rail on the Study tab, where the card is; with no agent in focus, the Study surface
function openReport(model: AgentsViewModel): void {
    const focus = globalStore.get(model.focusIdAtom);
    if (focus == null || focus === "") {
        fireAndForget(() => openAddress(model, "study:overview"));
        return;
    }
    globalStore.set(model.surfaceAtom, "agent");
    selectRailTab(focus, "study", { ...RAIL_HAS_NONE, study: true });
    globalStore.set(railVisibleAtom, true);
}

async function checkReport(model: AgentsViewModel): Promise<void> {
    let report: StudyReport | undefined;
    try {
        report = (await RpcApi.StudyStateCommand(TabRpcClient))?.report;
    } catch (e) {
        console.warn("[study] reading the day's report:", e);
        return;
    }
    if (report == null || !shouldToast(report, toastedDay(), Date.now())) {
        return;
    }
    markToasted(report.day);
    pushToast({
        title: toastTitle(report),
        message: "The report is on the Study tab.",
        level: "info",
        ttlMs: 12_000,
        action: { label: "Open", run: () => openReport(model) },
    });
}

/** Toasts each new day's report once; returns the teardown. */
export function setupStudyReportToasts(model: AgentsViewModel): () => void {
    const stop = waveEventSubscribeSingle({
        eventType: "study:changed",
        handler: (event) => {
            if (event.data?.part === "report") {
                fireAndForget(() => checkReport(model));
            }
        },
    });
    fireAndForget(() => checkReport(model));
    return stop;
}
