// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The app bar's Review button, beside the project / list-mode split button and on the Agent surface only (app-bar.tsx; spec
// "Starting it", D2). It opens Review the sidebar (reviewpage.tsx). While the page shows it is pressed, and pressing it
// again closes the page as Cancel does. While a review waits behind an agent the person opened from a row or from the
// sidebar it reads Back to review, and pressing it brings the page back with its picks. Below 1200px the words go (the bar has
// no room: HINT_FIT in app-bar.tsx) and the icon alone stays; the title and the screen reader still name it.

import { cn } from "@/util/util";
import { useAtomValue } from "jotai";
import { SquareCheckBig } from "lucide-react";
import { centerModeAtom } from "./agentcenter";
import type { AgentsViewModel } from "./agents";
import { cancelReview, openReview, reviewSessionAtom } from "./reviewstore";

export function ReviewButton({ model }: { model: AgentsViewModel }) {
    const session = useAtomValue(reviewSessionAtom);
    const centre = useAtomValue(centerModeAtom);
    const shown = session != null && centre === "review";
    const label = session != null && !shown ? "Back to review" : "Review";
    return (
        <button
            type="button"
            data-review-button
            aria-pressed={shown}
            title={
                shown
                    ? "Close the review"
                    : session != null
                      ? "Back to the review of the sidebar, with your picks"
                      : "Review the sidebar: archive or keep each agent"
            }
            onClick={() => (shown ? cancelReview() : openReview(model))}
            className={cn(
                "flex h-[26px] flex-none cursor-pointer items-center gap-[6px] whitespace-nowrap rounded-[7px] border border-edge-mid px-2 text-[12.5px] font-medium hover:bg-surface-hover hover:text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-accent",
                shown ? "bg-surface-selected text-primary" : "bg-surface-raised text-secondary"
            )}
        >
            <SquareCheckBig size={13} strokeWidth={1.9} aria-hidden className="flex-none" />
            <span className="max-[1199px]:sr-only">{label}</span>
        </button>
    );
}
