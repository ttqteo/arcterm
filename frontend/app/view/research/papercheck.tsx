// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The strip over the ledger: one line per paper with the state of its check and the buttons that start and stop it. What
// it says is papercheckmodel.ts's. A file window loads this, so it imports nothing of the cockpit.

import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { cn, fireAndForget } from "@/util/util";
import { TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import type { OpenLedgerFile } from "./ledgerpath";
import { dayMonthTime } from "./ledgertime";
import { accentPaper, checkState, isStale, notes, outOfDate, overclaims, reportedTotal } from "./papercheckmodel";

// a start reads the ledger again, following every pointer, before it answers
const START_TIMEOUT_MS = 60_000;

const BTN =
    "h-[28px] flex-none cursor-pointer rounded-[8px] border px-[11px] text-[12.5px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-default disabled:opacity-40";
const ACCENT_BTN = "border-transparent bg-accent text-background hover:bg-accenthover";
const PLAIN_BTN = "border-edge-mid bg-surface-raised text-secondary hover:border-edge-strong hover:bg-surface-hover";

export function ReportedChip({ count }: { count: number }) {
    return (
        <span className="inline-flex h-5 flex-none items-center gap-1 rounded-full bg-askingbg px-[7px] text-[11.5px] tabular-nums text-warning-soft">
            <TriangleAlert size={11} aria-hidden />
            {overclaims(count)}
        </span>
    );
}

// the clock in ms, re-read each second while `active`
function useSecondsClock(active: boolean): number {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        if (!active) {
            return;
        }
        setNow(Date.now());
        const t = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(t);
    }, [active]);
    return now;
}

export type PaperCheckStripProps = {
    ledger: ResearchLedger;
    onOpenFile: OpenLedgerFile;
    /** reads the ledger again at once, after a check is started or stopped */
    refresh: () => void;
};

/** each paper's check: its state, and the buttons that start and stop it */
export function PaperCheckStrip({ ledger, refresh }: PaperCheckStripProps) {
    // why the last press on a paper did nothing, by root and paper
    const [refused, setRefused] = useState<Record<string, string>>({});
    // the papers whose press has not been answered yet, by the same key
    const [pressed, setPressed] = useState<Record<string, boolean>>({});
    const now = useSecondsClock(ledger.papers.some((p) => p.running));
    if (ledger.papers.length === 0) {
        return null;
    }
    const accent = accentPaper(ledger.papers);

    const press = async (
        paper: string,
        command: "ResearchCheckStartCommand" | "ResearchCheckStopCommand",
        prefix: string
    ) => {
        const id = `${ledger.root}\n${paper}`;
        setRefused(({ [id]: _, ...rest }) => rest);
        setPressed((held) => ({ ...held, [id]: true }));
        try {
            await RpcApi[command](TabRpcClient, { root: ledger.root, paper }, { timeout: START_TIMEOUT_MS });
        } catch (e) {
            const why = e instanceof Error ? e.message : String(e);
            setRefused((held) => ({ ...held, [id]: prefix + why }));
        }
        setPressed(({ [id]: _, ...rest }) => rest);
        refresh();
    };

    return (
        // at most half of the view, so the list and the detail keep the rest however many papers are listed
        <div className="flex max-h-[50%] min-h-0 flex-none flex-col divide-y divide-border overflow-y-auto border-b border-border [&>*]:flex-none">
            {ledger.papers.map((paper) => {
                const state = checkState(paper);
                const result = paper.result;
                const count = reportedTotal([paper]);
                const id = `${ledger.root}\n${paper.path}`;
                const why = refused[id];
                const beside = result ? notes(result) : [];
                return (
                    <div
                        key={paper.path}
                        data-paper-check={paper.path}
                        data-paper-check-state={state}
                        data-paper-check-stale={result && isStale(paper) ? "" : undefined}
                        className="flex min-h-[44px] flex-col justify-center gap-1 px-[18px] py-2"
                    >
                        <div className="flex items-start gap-[10px] @max-[480px]:flex-col">
                            {/* the words wrap in here, so the button beside them never moves */}
                            <div className="flex min-h-[28px] min-w-0 flex-1 flex-wrap content-center items-center gap-x-[10px] gap-y-1 @max-[480px]:w-full @max-[480px]:flex-none">
                                <span className="flex-none text-[13px] font-semibold text-primary">Paper check</span>
                                {ledger.papers.length > 1 ? (
                                    <span title={paper.abs} className="min-w-0 truncate text-[12.5px] text-secondary">
                                        {paper.path}
                                    </span>
                                ) : null}
                                {result ? (
                                    count > 0 ? (
                                        <ReportedChip count={count} />
                                    ) : (
                                        <span className="text-[12.5px] text-secondary">No sentence was reported</span>
                                    )
                                ) : null}
                                {result && !isStale(paper) ? (
                                    <span className="text-[12px] tabular-nums text-muted">
                                        Checked {dayMonthTime(result.endts)}
                                    </span>
                                ) : null}
                                {result && isStale(paper) ? (
                                    <span className="min-w-0 break-words text-[12.5px] text-warning-soft">
                                        {outOfDate(result)}
                                    </span>
                                ) : null}
                                {state === "checking" ? (
                                    <span role="status" className="text-[12.5px] tabular-nums text-muted">
                                        Checking the paper,{" "}
                                        {Math.max(0, Math.floor((now - (paper.startts ?? now)) / 1000))} s
                                    </span>
                                ) : null}
                                {state === "failed" ? (
                                    <span className="min-w-0 break-words text-[12.5px] text-error-soft">
                                        The check failed{paper.lasterror ? `: ${paper.lasterror}` : ""}
                                    </span>
                                ) : null}
                                {state === "stopped" ? (
                                    <span className="text-[12.5px] text-muted">The check was stopped</span>
                                ) : null}
                                {state === "unavailable" ? (
                                    <span className="min-w-0 break-words text-[12.5px] text-error-soft">
                                        {paper.error}
                                    </span>
                                ) : null}
                            </div>
                            {state === "checking" ? (
                                <button
                                    type="button"
                                    data-paper-check-stop
                                    disabled={pressed[id]}
                                    onClick={() =>
                                        fireAndForget(() =>
                                            press(paper.path, "ResearchCheckStopCommand", "Could not stop: ")
                                        )
                                    }
                                    className={cn(BTN, PLAIN_BTN)}
                                >
                                    Stop
                                </button>
                            ) : state === "unavailable" ? null : (
                                <button
                                    type="button"
                                    data-paper-check-run
                                    disabled={pressed[id]}
                                    onClick={() =>
                                        fireAndForget(() => press(paper.path, "ResearchCheckStartCommand", ""))
                                    }
                                    className={cn(BTN, paper.path === accent ? ACCENT_BTN : PLAIN_BTN)}
                                >
                                    {result ? "Check the paper again" : "Check the paper"}
                                </button>
                            )}
                        </div>
                        {beside.map((line) => (
                            <span key={line} data-paper-check-note className="break-words text-[12px] text-muted">
                                {line}
                            </span>
                        ))}
                        {why ? (
                            <span
                                data-paper-check-refused
                                role="alert"
                                className="break-words text-[12px] text-error-soft"
                            >
                                {why}
                            </span>
                        ) : null}
                    </div>
                );
            })}
        </div>
    );
}
