// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Cockpit surface's bar under the Office view, at every width: it teaches the office menu's key and shows the newest
// event, and in a wide window carries the footer's status at its right end (Cards has HintsBar there, cockpithelp.tsx).
// A narrow window has no footer (widewindow.ts); the keys all still work and Shift+? opens the cheat sheet. It is a
// Sprout ledge (data-pet-ledge) so the creature does not walk over "m menu"; with no bar, Sprout stands on the window's
// bottom edge.

import { FooterStatus } from "@/app/cockpit/footerstatus";
import { useWideWindow } from "@/app/cockpit/widewindow";
import { cn } from "@/util/util";
import { useAtomValue } from "jotai";
import type { AgentsViewModel } from "./agents";
import { formatAgeShort } from "./agentsviewmodel";
import type { FooterEvent } from "./cockpitevents";
import { RAIL_KIND } from "./cockpiteventsrail";
import { officeMenuOpenAtom } from "./officestore";

export interface OfficeBarProps {
    model: AgentsViewModel;
    event: FooterEvent | null;
    onMenu: () => void;
    onEvents: () => void;
}

// in Office the bar teaches one key, m, as a game shows START; the office menu lists the rest, and the chip lights
// while it is open (StartMenu). The newest event sits beside it, so the hidden Events rail still says that something
// happened
function OfficeLine({ model, event, onMenu, onEvents }: OfficeBarProps) {
    const now = useAtomValue(model.structuralNowAtom);
    const menuOpen = useAtomValue(officeMenuOpenAtom);
    const e = event?.event;
    const k = e ? RAIL_KIND[e.kind] : undefined;
    const more = event?.moreNew ?? 0;
    return (
        <>
            <button
                type="button"
                data-office-footer-menu=""
                aria-expanded={menuOpen}
                onClick={onMenu}
                title="Office menu (m)"
                className="flex h-[22px] shrink-0 cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-[11px] text-muted hover:text-primary"
            >
                <span
                    className={cn(
                        "rounded-[4px] px-1.5 py-0.5 font-mono",
                        menuOpen ? "bg-surface-selected text-primary" : "bg-pill text-secondary"
                    )}
                >
                    m
                </span>
                menu
            </button>
            {e && k ? (
                <button
                    type="button"
                    data-office-footer-event=""
                    onClick={onEvents}
                    title="Show the Events rail"
                    className="flex h-[22px] min-w-0 flex-1 cursor-pointer items-center gap-1.5 border-0 border-l border-solid border-edge-mid bg-transparent py-0 pl-3 pr-0 text-left text-[11px] text-muted hover:text-secondary"
                >
                    <k.icon size={12} aria-hidden className={cn("shrink-0", k.tone)} />
                    <span className="shrink-0 font-medium text-primary">{e.who}</span>
                    <span className="min-w-0 truncate">
                        {k.verb}
                        {e.text ? ` · ${e.text}` : ""}
                    </span>
                    <span className="shrink-0 tabular-nums">{formatAgeShort(now - e.ts)}</span>
                    {more > 0 ? <span className="shrink-0 text-ink-faint">· {more} more new</span> : null}
                </button>
            ) : null}
        </>
    );
}

export function OfficeBar(props: OfficeBarProps) {
    const wide = useWideWindow();
    return (
        <div
            data-office-bar=""
            data-pet-ledge
            className="flex shrink-0 items-center gap-4 border-t border-border bg-background px-[18px] py-1.5 text-[11px] text-muted"
        >
            {/* one line tall; a narrow window clips the newest event's text (it truncates) rather than growing the bar */}
            <div className="flex h-[22px] min-w-0 flex-1 items-center gap-x-4 overflow-hidden">
                <OfficeLine {...props} />
            </div>
            {wide ? <FooterStatus model={props.model} /> : null}
        </div>
    );
}
