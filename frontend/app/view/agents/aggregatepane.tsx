// frontend/app/view/agents/aggregatepane.tsx
// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// The bottom half of the Log tab while the comparison's aggregate row is selected: what head introduces relative to
// base, anchored at their merge base. When a *commit* row is selected
// instead, the surface renders the shipped CommitPane — a compare commit row is a HistoryRow, so no
// adapter is needed.

import { cn } from "@/util/util";
import { Loader2 } from "lucide-react";
import { ChangedFileList, ReviewProgress, TreeModeToggle } from "./changedfilelist";
import type { ChangesStatus } from "./changesstatus";
import { formSentence } from "./comparerows";
import type { CompareForm } from "./diffcontent";
import { filesListLabel } from "./fileslistlabel";
import type { GitChanges } from "./gitstatus";
import type { ReviewSubject } from "./reviewmarks";

export function AggregatePane({
    base,
    head,
    form,
    mergeBase = "",
    changes,
    listStatus,
    selectedFile,
    onSelectFile,
    review,
}: {
    base: string;
    head: string;
    form: CompareForm;
    mergeBase?: string;
    changes: GitChanges | null;
    // the aggregate's read: while it loads or after it failed the totals are not the comparison's, so none show
    listStatus: ChangesStatus;
    selectedFile: string | null;
    onSelectFile: (path: string) => void;
    review: ReviewSubject | null;
}) {
    const label = filesListLabel(listStatus, changes, "comparison");
    return (
        <div className="flex min-h-0 flex-1 flex-col">
            {/* The refs and the range form are the compare bar's now (diffpanel.tsx); this pane says what the form
                asks, so the file list under it is never read as the other question. */}
            <div className="flex-none border-b border-edge-faint px-[12px] pb-[8px] pt-[8px]">
                <p className="text-[11px] leading-[1.45] text-muted">{formSentence(form, base, head, mergeBase)}</p>
                <div className="mt-[8px] flex items-center gap-[8px]">
                    <span
                        role={listStatus === "loading" ? "status" : undefined}
                        className={cn(
                            "flex items-center gap-[7px] text-[11px] tabular-nums text-ink-mid",
                            listStatus !== "loading" && "font-semibold"
                        )}
                    >
                        {listStatus === "loading" ? <Loader2 size={12} className="animate-spin" /> : null}
                        {label.text}
                    </span>
                    {label.counts ? (
                        <>
                            <span className="text-[11px] font-semibold tabular-nums text-diff-added">
                                +{changes?.adds ?? 0}
                            </span>
                            <span className="text-[11px] font-semibold tabular-nums text-diff-removed">
                                −{changes?.dels ?? 0}
                            </span>
                        </>
                    ) : null}
                    <div className="flex-1" />
                    <TreeModeToggle />
                </div>
                <ReviewProgress review={review} changes={changes} />
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-[6px] pb-[12px] pt-[6px]">
                <ChangedFileList
                    changes={changes}
                    selectedFile={selectedFile}
                    onSelectFile={onSelectFile}
                    review={review}
                />
            </div>
        </div>
    );
}
