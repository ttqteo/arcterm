// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// An experiment's part of the paper check: the sentences that rest on it, those reported beside the text they were held
// against. Which and in what order is papercheckmodel.ts's. A file window loads this, so it imports nothing of the
// cockpit.

import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { fireAndForget } from "@/util/util";
import { Check, ChevronRight, TriangleAlert } from "lucide-react";
import { useState } from "react";
import type { OpenLedgerFile } from "./ledgerpath";
import { againstLabel, sentencesFor, type ListedSentence } from "./papercheckmodel";

const BTN =
    "h-[26px] flex-none cursor-pointer rounded-[8px] border border-edge-mid bg-surface-raised px-[11px] text-[12.5px] font-medium text-secondary hover:border-edge-strong hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

export type PaperSentencesProps = {
    ledger: ResearchLedger;
    /** the experiment whose sentences these are */
    experimentId: string;
    onOpenFile: OpenLedgerFile;
    /** reads the ledger again at once, after an Ignore */
    refresh: () => void;
};

/** the papers' sentences that rest on one experiment */
export function PaperSentences({ ledger, experimentId, onOpenFile, refresh }: PaperSentencesProps) {
    const [unfolded, setUnfolded] = useState(false);
    // why an Ignore did nothing, by paper and sentence key
    const [failed, setFailed] = useState<Record<string, string>>({});
    if (ledger.papers.length === 0) {
        return null;
    }
    const { shown, ignored } = sentencesFor(ledger.papers, experimentId);
    const checked = ledger.papers.some((p) => p.result != null);
    const several = ledger.papers.length > 1;

    const setIgnored = async (id: string, { paper, sentence }: ListedSentence, ignore: boolean) => {
        setFailed(({ [id]: _, ...rest }) => rest);
        try {
            await RpcApi.ResearchIgnoreCommand(TabRpcClient, {
                root: ledger.root,
                paper: paper.path,
                key: sentence.key,
                ignore,
            });
        } catch (e) {
            const why = e instanceof Error ? e.message : String(e);
            setFailed((held) => ({ ...held, [id]: why }));
        }
        refresh();
    };

    const card = (item: ListedSentence) => {
        const { paper, sentence } = item;
        const id = `${ledger.root}\n${paper.path}\n${sentence.key}`;
        const kind = sentence.fine ? "fine" : "reported";
        return (
            <li
                key={id}
                data-paper-sentence={sentence.key}
                data-paper-sentence-kind={kind}
                className="flex flex-col gap-[7px] rounded-[8px] border border-edge-mid bg-surface-raised px-3 py-[11px]"
            >
                <div className="flex items-start gap-[6px]">
                    {sentence.fine ? (
                        <Check size={13} aria-label="Fine" className="mt-[3px] flex-none text-success" />
                    ) : null}
                    <span className="min-w-0 break-words text-[13px] leading-normal text-primary">
                        {sentence.quote}
                    </span>
                </div>
                {several ? <span className="truncate text-[12px] text-muted">{paper.path}</span> : null}
                {sentence.fine ? null : (
                    <>
                        <div className="flex items-start gap-[6px]">
                            <TriangleAlert size={13} aria-hidden className="mt-[2px] flex-none text-warning" />
                            <span className="min-w-0 break-words text-[12.5px] leading-[1.4] text-warning-soft">
                                {sentence.missing}
                            </span>
                        </div>
                        <div className="flex flex-col gap-[2px] border-l-2 border-edge-strong pl-[10px]">
                            <span className="text-[12px] text-muted">{againstLabel(sentence)}</span>
                            {sentence.against ? (
                                <span className="max-h-[160px] overflow-y-auto whitespace-pre-wrap break-words text-[12.5px] leading-[1.45] text-secondary">
                                    {sentence.against}
                                </span>
                            ) : null}
                        </div>
                        <div className="flex flex-wrap gap-[7px]">
                            <button
                                type="button"
                                data-paper-sentence-open
                                onClick={() => onOpenFile(paper.abs, sentence.line)}
                                className={BTN}
                            >
                                Open in paper
                            </button>
                            <button
                                type="button"
                                data-paper-sentence-ignore
                                onClick={() => fireAndForget(() => setIgnored(id, item, !sentence.ignored))}
                                className={BTN}
                            >
                                {sentence.ignored ? "Stop ignoring" : "Ignore"}
                            </button>
                        </div>
                    </>
                )}
                {failed[id] ? (
                    <span data-paper-sentence-error role="alert" className="break-words text-[12px] text-error-soft">
                        {sentence.ignored ? "Could not stop ignoring: " : "Could not ignore: "}
                        {failed[id]}
                    </span>
                ) : null}
            </li>
        );
    };

    const empty = !checked
        ? "The paper was not checked."
        : shown.length === 0 && ignored.length === 0
          ? "No sentence of the last check rests on it."
          : null;

    return (
        <section className="flex flex-col gap-[9px]">
            <h3 className="text-[13px] font-semibold text-primary">Sentences in the paper that rest on it</h3>
            {empty ? <p className="text-[12.5px] text-muted">{empty}</p> : null}
            {shown.length > 0 ? <ul className="flex flex-col gap-[9px]">{shown.map(card)}</ul> : null}
            {ignored.length > 0 ? (
                <>
                    <button
                        type="button"
                        data-paper-ignored-toggle
                        aria-expanded={unfolded}
                        onClick={() => setUnfolded(!unfolded)}
                        className="flex cursor-pointer items-center gap-1 self-start rounded-[6px] text-[12px] text-muted hover:text-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                        <ChevronRight size={12} aria-hidden className={unfolded ? "rotate-90" : ""} />
                        {ignored.length} ignored
                    </button>
                    {unfolded ? <ul className="flex flex-col gap-[9px]">{ignored.map(card)}</ul> : null}
                </>
            ) : null}
        </section>
    );
}
