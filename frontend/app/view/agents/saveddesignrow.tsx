// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The row an Approve card folds into once Save for later kept the design (docs/superpowers/specs/2026-12-17-save-to-initiative-design.md,
// board Around.dc.html, second block): "Saved for later · <initiative>" and Open, which shows the chunk on its initiative.
// In Chat it stands in the card slot as a ✓ row; in the Brainstorm pane it stands in place of the approve bar. Which
// initiative it names is read from the chunk (saveddesign.ts savedForBrainstorm), so Move to… changes it.

import { openInitiativeChunk } from "@/app/view/jarvis/initiativesheetstore";
import { openAddress } from "@/app/view/jarvis/openref";
import { cn, fireAndForget } from "@/util/util";
import { Check } from "lucide-react";
import type { AgentsViewModel } from "./agents";
import { DoneRow, FOCUS_RING, SMALL_BTN } from "./chatbrainstormparts";
import { handoffSavedLine } from "./handoffsave";
import type { SavedMark } from "./saveddesign";
import { SWAP_BTN } from "./swapbar";

// shows the chunk on its initiative: the initiative first (the Brief, its sheet), then the chunk in it
function openSaved(model: AgentsViewModel, saved: SavedMark): void {
    fireAndForget(async () => {
        await openAddress(model, saved.oref);
        openInitiativeChunk(saved.oref, saved.label);
    });
}

/** The saved row. `pane` draws it as the Brainstorm pane's bar (in place of Keep talking and Approve), else as Chat's ✓ row.
 *  Both hold `[data-design-saved="<effort oref>"]` with `[data-design-saved-open]` in it. */
export function SavedDesignRow({ model, saved, pane }: { model: AgentsViewModel; saved: SavedMark; pane?: boolean }) {
    const line = handoffSavedLine(saved.title);
    const title = `Open “${saved.label}” in ${saved.title}`;
    if (pane) {
        return (
            <div
                data-brainstorm-saved-bar
                data-design-saved={saved.oref}
                className="flex flex-none items-center gap-[10px] border-t border-border bg-surface px-[22px] py-[12px]"
            >
                <Check size={14} strokeWidth={2.2} className="flex-none text-muted" aria-hidden />
                <span
                    data-design-saved-line
                    className="min-w-0 truncate text-[13px] font-medium text-primary"
                    title={line}
                >
                    {line}
                </span>
                <span className="min-w-0 flex-1" />
                <button
                    type="button"
                    data-design-saved-open
                    title={title}
                    onClick={() => openSaved(model, saved)}
                    className={cn(SWAP_BTN, FOCUS_RING)}
                >
                    Open
                </button>
            </div>
        );
    }
    return (
        <DoneRow
            kind="saved"
            head={line}
            extra={{ "data-design-saved": saved.oref }}
            action={
                <button
                    type="button"
                    data-design-saved-open
                    title={title}
                    onClick={() => openSaved(model, saved)}
                    className={cn(SMALL_BTN, FOCUS_RING)}
                >
                    Open
                </button>
            }
        />
    );
}
