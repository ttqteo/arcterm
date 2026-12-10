// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The day's English report on the Study rail's Today tab (canvas study-daily-report, studyreport.ts): the day's numbers,
// its two most common mistakes with their Vietnamese tip, the new words, haiku's note for tomorrow and the words due
// tomorrow. It shows from 17:30 until the next report replaces it (wavesrv keeps it a week at most). The note comes a few
// seconds after the numbers; a failed note keeps the numbers and offers Try again.

import { MOTION } from "@/app/element/motiontokens";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import type { AgentsViewModel } from "@/app/view/agents/agents";
import { openAddress } from "@/app/view/jarvis/openref";
import { fireAndForget } from "@/util/util";
import { motion } from "motion/react";
import { useState } from "react";
import { plural, reportView, type ReportView } from "./studyreport";

const LABEL = "text-[11.5px] text-muted";
const LINK =
    "cursor-pointer rounded-[4px] border-0 bg-transparent p-0 text-[12px] text-accent outline-none hover:underline focus-visible:ring-2 focus-visible:ring-accent";
// the note swaps in for its waiting line on the micro tween
const FADE = {
    initial: { opacity: 0 },
    animate: { opacity: 1 },
    transition: { duration: MOTION.durMicro, ease: MOTION.easeFluid },
};

function Stat({ n, label }: { n: number; label: string }) {
    return (
        <div className="flex min-w-0 flex-col gap-[1px] rounded-[7px] bg-background px-[8px] py-[6px]">
            <span className="text-[16px] font-semibold tabular-nums text-primary">{n}</span>
            <span className="truncate text-[11px] text-muted">{label}</span>
        </div>
    );
}

function Note({ view }: { view: ReportView }) {
    const [retrying, setRetrying] = useState(false);
    if (view.note != null) {
        return (
            <motion.div
                key="note"
                {...FADE}
                data-study-report-note
                className="text-[12.5px] leading-[1.5] text-primary"
            >
                {view.note}
            </motion.div>
        );
    }
    if (view.noteState === "pending" || retrying) {
        return (
            <div data-study-report-note-pending className="flex items-center gap-[6px] text-[12px] text-muted">
                <span aria-hidden className="h-[6px] w-[6px] flex-none rounded-full bg-working" />
                Writing your note for tomorrow…
            </div>
        );
    }
    return (
        <div data-study-report-note-failed className="flex items-center gap-[8px] text-[12px] text-error-soft">
            <span className="min-w-0 flex-1">The note for tomorrow could not be written.</span>
            <button
                type="button"
                className={LINK}
                onClick={() => {
                    setRetrying(true);
                    fireAndForget(async () => {
                        try {
                            await RpcApi.StudyReportRetryCommand(TabRpcClient);
                        } catch (e) {
                            console.warn("[study] writing the report's note again:", e);
                        } finally {
                            // the state read that follows draws the note, the waiting line or the failure again
                            setRetrying(false);
                        }
                    });
                }}
            >
                Try again
            </button>
        </div>
    );
}

export function StudyReportCard({ report, model }: { report: StudyReport | undefined; model: AgentsViewModel }) {
    const view = reportView(report);
    if (view == null) {
        return null;
    }
    return (
        <section
            data-study-report
            aria-label="Today's English report"
            className="flex flex-col gap-[10px] rounded-[10px] border border-edge-mid bg-surface-raised p-[10px]"
        >
            <div className="flex items-baseline gap-[6px]">
                <span className="flex-1 text-[13px] font-semibold text-primary">Today's English</span>
                <span className="text-[11.5px] text-muted">{view.when}</span>
            </div>
            <div className="grid grid-cols-3 gap-[6px]">
                <Stat n={view.messages} label={view.messages === 1 ? "message" : "messages"} />
                <Stat n={view.mistakes} label={view.mistakes === 1 ? "mistake" : "mistakes"} />
                <Stat n={view.newWords} label={view.newWords === 1 ? "new word" : "new words"} />
            </div>
            {view.top.length > 0 ? (
                <div className="flex flex-col gap-[6px]">
                    <div className={LABEL}>Most common today</div>
                    {view.top.map((m) => (
                        <div key={m.kind} data-study-report-mistake className="flex flex-col gap-[2px] leading-[1.4]">
                            <div className="text-[12.5px]">
                                <span className="text-primary">{m.label}</span>
                                <span className="text-muted"> · {m.count}×</span>
                            </div>
                            {m.tip != null ? <div className="text-[11.5px] text-muted">{m.tip}</div> : null}
                        </div>
                    ))}
                </div>
            ) : null}
            {view.words.length > 0 ? (
                <div className="flex flex-col gap-[4px]">
                    <div className={LABEL}>New words</div>
                    <div data-study-report-words className="break-words text-[12.5px] leading-[1.45] text-secondary">
                        {view.words.join(", ")}
                    </div>
                </div>
            ) : null}
            <div className="flex flex-col gap-[4px] border-t border-edge-mid pt-[8px]">
                <div className={LABEL}>For tomorrow</div>
                <Note view={view} />
            </div>
            <div className="flex items-center gap-[10px] text-[12px]">
                <span className="min-w-0 flex-1 text-muted">
                    {plural(view.dueTomorrow, "word", "words")} to review tomorrow
                </span>
                <button
                    type="button"
                    className={LINK}
                    onClick={() => fireAndForget(() => openAddress(model, "study:overview"))}
                >
                    Open Overview
                </button>
            </div>
        </section>
    );
}
