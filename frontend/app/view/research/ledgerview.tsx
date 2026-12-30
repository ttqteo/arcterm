// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// A project's experiment ledger. It draws what ledgermodel.ts decides; a file window loads it, so nothing here may
// reach the cockpit, Monaco or xterm.

import { Skeleton, SkeletonLine } from "@/app/element/skeleton";
import { useState } from "react";
import { LedgerDetail } from "./ledgerdetail";
import { LedgerList, Troubles, WarningLine } from "./ledgerlist";
import { resolveSelection, rowsOf, viewState, type Selection } from "./ledgermodel";
import type { OpenLedgerFile } from "./ledgerpath";
import { PaperCheckStrip } from "./papercheck";
import { useResearchLedger } from "./useledger";

export type LedgerViewProps = {
    /** the folder holding .arc */
    root: string;
    onOpenFile: OpenLedgerFile;
};

const BUTTON =
    "h-[28px] cursor-pointer rounded-[8px] border border-edge-mid bg-surface-raised px-[11px] text-[12.5px] font-medium text-secondary hover:border-edge-strong hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

function Loading() {
    return (
        <div className="flex min-h-0 flex-1 gap-[18px] p-[18px]" aria-label="Reading the ledger">
            <div className="flex w-[160px] flex-none flex-col gap-[14px] @max-[560px]:hidden">
                {[0, 1, 2, 3].map((i) => (
                    <Skeleton key={i} className="h-[44px]" />
                ))}
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-[14px]">
                <SkeletonLine className="h-[18px] w-3/4" />
                <SkeletonLine className="w-1/2" />
                <Skeleton className="h-[120px]" />
                <SkeletonLine className="w-5/6" />
                <SkeletonLine className="w-2/3" />
            </div>
        </div>
    );
}

function Message({ title, children }: { title: string; children?: React.ReactNode }) {
    return (
        <div className="flex min-h-0 flex-1 flex-col items-start gap-[10px] overflow-y-auto p-[18px]">
            <span className="text-[14px] font-semibold">{title}</span>
            {children}
        </div>
    );
}

function Ledger({ root, onOpenFile }: LedgerViewProps) {
    const { ledger, error, refresh } = useResearchLedger(root);
    const [held, setHeld] = useState<Selection | null>(null);
    const state = viewState(ledger, error);
    const rows = state === "shown" ? rowsOf(ledger.experiments) : [];
    const keys = rows.map((r) => r.key);
    const selection = resolveSelection(keys, held);
    // kept while there are no rows, so a file that comes back comes back on the same experiment
    if (selection && (selection.id !== held?.id || selection.index !== held.index)) {
        setHeld(selection);
    }
    const select = (id: string) => {
        if (keys.includes(id)) {
            setHeld({ id, index: keys.indexOf(id) });
        }
    };
    const openLedger = (line?: number) => onOpenFile(ledger.file, line);

    return (
        <div
            data-ledger={root}
            data-ledger-state={state}
            className="@container flex h-full min-h-0 w-full min-w-0 flex-col bg-background text-[13px] text-foreground [overflow-wrap:anywhere]"
        >
            {ledger && error && (
                <div className="flex-none border-b border-border px-[18px] py-[8px]">
                    <WarningLine data-ledger-read-error="">
                        Could not read the ledger again: {error}. This is the last read.
                    </WarningLine>
                </div>
            )}
            {state === "loading" && <Loading />}
            {state === "failed" && (
                <Message title="Could not read the ledger">
                    <WarningLine data-ledger-read-error="">{error}</WarningLine>
                    <span className="text-muted">Trying again.</span>
                </Message>
            )}
            {state === "gone" && <Message title="The ledger file no longer exists" />}
            {state === "broken" && (
                <Message title="The ledger does not parse">
                    <div data-ledger-error className="font-mono text-[12px] leading-[1.5] text-error-soft">
                        {ledger.errorline ? `Line ${ledger.errorline}: ` : ""}
                        {ledger.error}
                    </div>
                    <button type="button" className={BUTTON} onClick={() => openLedger(ledger.errorline || 1)}>
                        {ledger.errorline ? `Open the file at line ${ledger.errorline}` : "Open the file"}
                    </button>
                </Message>
            )}
            {state === "empty" && (
                <Message title="No experiments yet">
                    <span className="leading-[1.5] text-secondary">
                        Add one under <code className="font-mono text-[12px]">experiments:</code> in{" "}
                        <code className="font-mono text-[12px]">.arc/research.yaml</code>, with an id, a title and a
                        question, or ask an agent to.
                    </span>
                    <button type="button" className={BUTTON} onClick={() => openLedger(1)}>
                        Open the file
                    </button>
                    <Troubles gaps={ledger.gaps} problems={ledger.problems} />
                </Message>
            )}
            {state === "shown" && selection && (
                <>
                    <PaperCheckStrip ledger={ledger} onOpenFile={onOpenFile} refresh={refresh} />
                    <div className="flex min-h-0 flex-1 @max-[560px]:flex-col @max-[560px]:overflow-y-auto">
                        <LedgerList
                            rows={rows}
                            gaps={ledger.gaps}
                            problems={ledger.problems}
                            selected={selection.id}
                            onSelect={setHeld}
                        />
                        <div
                            key={selection.id}
                            className="min-w-0 flex-1 overflow-y-auto @max-[560px]:flex-none @max-[560px]:overflow-visible"
                        >
                            <LedgerDetail
                                ledger={ledger}
                                experiment={rows[selection.index].experiment}
                                onOpenFile={onOpenFile}
                                refresh={refresh}
                                onSelect={select}
                            />
                        </div>
                    </div>
                </>
            )}
        </div>
    );
}

/** a project's experiment ledger; another root starts over */
export function LedgerView(props: LedgerViewProps) {
    return <Ledger key={props.root} {...props} />;
}
