// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Overview's Research card: the project's experiment ledger in a line (how many experiments, what the last paper
// check reported) and the way into it. A project without the ledger file has no card.

import { openFileInCode } from "@/app/cockpit/openfilestore";
import { ledgerAbs } from "@/app/view/research/ledgerpath";
import { dayMonth } from "@/app/view/research/ledgertime";
import { ReportedChip } from "@/app/view/research/papercheck";
import { reportedTotal, staleSince } from "@/app/view/research/papercheckmodel";
import { useResearchLedger } from "@/app/view/research/useledger";
import { fireAndForget } from "@/util/util";
import { FlaskConical } from "lucide-react";
import type { AgentsViewModel } from "./agents";

export function ResearchCard({ model, project, path }: { model: AgentsViewModel; project: string; path: string }) {
    const { ledger, error } = useResearchLedger(path);
    // nothing until the first answer, so a project without a ledger never has room kept for one
    if (ledger?.missing || (ledger == null && error == null)) {
        return null;
    }
    const broken = ledger?.error
        ? `The ledger does not parse${ledger.errorline ? ` (line ${ledger.errorline})` : ""}: ${ledger.error}`
        : null;
    const trouble = broken ?? (error ? `Could not read the ledger: ${error}` : null);
    const sound = ledger != null && !ledger.error ? ledger : null;
    const count = sound ? reportedTotal(sound.papers) : 0;
    // said only of a whole answer: a paper never checked is not one with nothing to report
    const allChecked = sound != null && sound.papers.length > 0 && sound.papers.every((p) => p.result != null);
    const since = sound ? staleSince(sound.papers) : null;

    return (
        <section
            data-research-card={project}
            aria-label="Research"
            className="flex flex-col gap-[9px] rounded-[8px] border border-edge-mid bg-surface-raised px-4 py-[13px]"
        >
            <div className="flex items-center gap-2">
                <FlaskConical size={15} aria-hidden className="flex-none text-secondary" />
                <h2 className="text-[14px] font-semibold text-primary">Research</h2>
                <span className="flex-1" />
                <button
                    type="button"
                    data-research-card-open
                    onClick={() => fireAndForget(() => openFileInCode(model, ledger?.file ?? ledgerAbs(path)))}
                    className="h-[26px] flex-none cursor-pointer rounded-[8px] border border-edge-mid bg-surface px-[11px] text-[12.5px] font-medium text-secondary hover:border-edge-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                    Open the ledger
                </button>
            </div>
            {trouble ? (
                <p data-research-card-error className="break-words text-[12.5px] text-error-soft">
                    {trouble}
                </p>
            ) : null}
            {sound ? (
                <div className="flex flex-wrap items-center gap-x-[14px] gap-y-1">
                    <span data-research-card-count className="text-[13px] tabular-nums text-secondary">
                        {sound.experiments.length} {sound.experiments.length === 1 ? "experiment" : "experiments"}
                    </span>
                    {count > 0 ? (
                        <span data-research-card-reported>
                            <ReportedChip count={count} />
                        </span>
                    ) : allChecked ? (
                        <span data-research-card-reported className="text-[12.5px] text-secondary">
                            No sentence was reported
                        </span>
                    ) : null}
                    {since != null ? (
                        <span data-research-card-stale className="text-[12.5px] tabular-nums text-warning-soft">
                            Out of date since {dayMonth(since)}
                        </span>
                    ) : null}
                </div>
            ) : null}
        </section>
    );
}
