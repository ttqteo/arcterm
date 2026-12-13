// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Agent panel's Study tab (board Study.dc.html; docs/superpowers/specs/2026-12-09-english-study-mode-design.md): the
// daily typed interview practice (Today) and the words and slips English only has gathered (Notebook), on the rail's
// fixed 300px, with the Translate card (studytranslatecard.tsx) under the strip on both. Nothing here is the agent's:
// the practice and the notebook are the person's, read from wavesrv, so the tab is the same for every Claude agent.

import { nextTab } from "@/app/view/agents/agentrailtabs";
import type { AgentsViewModel } from "@/app/view/agents/agents";
import { scrollRoomAboveHologram } from "@/app/view/jarvis/hologrammodel";
import { hologramCornerPxAtom } from "@/app/view/jarvis/petstore";
import { cn } from "@/util/util";
import { useAtom, useAtomValue } from "jotai";
import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { StudyNotebookView } from "./studynotebookview";
import { studyRailSubAtom, type StudyRailSub } from "./studyrailstore";
import { startStudyFeed, studyStateAtom } from "./studystore";
import { studyTabDot } from "./studytoday";
import { StudyTodayView } from "./studytodayview";
import { StudyTranslateCard } from "./studytranslatecard";

/** Whether the Study tab wears its dot, and the read that keeps it right: the strip (and the folded rail's icon) mount
 *  this, whichever tab is on show, since the dot is the tab's reason to be looked at. `on` is false for an agent that has
 *  no Study tab, which then reads nothing. */
export function useStudyTabDot(on: boolean): boolean {
    useEffect(() => (on ? startStudyFeed() : undefined), [on]);
    const state = useAtomValue(studyStateAtom);
    return on && studyTabDot(state);
}

const SUBS: readonly StudyRailSub[] = ["today", "notebook"];

function SubTab({
    id,
    selected,
    dot,
    onSelect,
    children,
}: {
    id: StudyRailSub;
    selected: boolean;
    dot?: boolean;
    onSelect: (id: StudyRailSub) => void;
    children: ReactNode;
}) {
    return (
        <button
            type="button"
            role="tab"
            id={`study-sub-${id}`}
            data-study-sub={id}
            aria-selected={selected}
            aria-controls="study-sub-panel"
            tabIndex={selected ? 0 : -1}
            onClick={() => onSelect(id)}
            className={cn(
                "flex h-[28px] cursor-pointer items-center gap-[6px] rounded-full border-0 px-[10px] text-[12.5px] outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent",
                selected
                    ? "bg-surface-selected text-primary"
                    : "bg-transparent text-muted hover:bg-surface-hover hover:text-secondary"
            )}
        >
            {children}
            {dot ? <span aria-hidden data-study-sub-dot className="h-[6px] w-[6px] rounded-full bg-accent" /> : null}
        </button>
    );
}

export function StudyRail({ model }: { model: AgentsViewModel }) {
    // ref-counted with the strip's own: the pane works when it is the only one mounted
    useEffect(() => startStudyFeed(), []);
    const [sub, setSub] = useAtom(studyRailSubAtom);
    const dot = studyTabDot(useAtomValue(studyStateAtom));
    // Jarvis's corner hologram is a button over the window's bottom-right corner, which is the foot of this pane: the
    // pane keeps room under its last row so the row scrolls up clear of it, while the hologram is drawn
    const roomAboveHologram = scrollRoomAboveHologram(useAtomValue(hologramCornerPxAtom));
    const strip = useRef<HTMLDivElement>(null);
    const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight" && e.key !== "Home" && e.key !== "End") {
            return;
        }
        e.preventDefault();
        e.stopPropagation();
        const next = nextTab([...SUBS], sub, e.key);
        setSub(next);
        requestAnimationFrame(() => strip.current?.querySelector<HTMLElement>(`[data-study-sub="${next}"]`)?.focus());
    };
    return (
        <div data-rail-study className="flex min-h-0 flex-1 flex-col">
            <div
                ref={strip}
                role="tablist"
                aria-label="Study"
                data-owns-keys
                onKeyDown={onKeyDown}
                className="flex h-[40px] flex-none items-center gap-[4px] border-b border-edge-faint px-[8px]"
            >
                <SubTab id="today" selected={sub === "today"} dot={dot} onSelect={setSub}>
                    Today
                </SubTab>
                <SubTab id="notebook" selected={sub === "notebook"} onSelect={setSub}>
                    Notebook
                </SubTab>
            </div>
            {/* under the strip, so it is there on Today and Notebook alike */}
            <div className="flex-none border-b border-edge-faint px-[14px] py-[10px]">
                <StudyTranslateCard />
            </div>
            <div
                id="study-sub-panel"
                role="tabpanel"
                aria-labelledby={`study-sub-${sub}`}
                className="min-h-0 flex-1 overflow-y-auto p-[14px] [scrollbar-gutter:stable]"
                style={roomAboveHologram > 0 ? { paddingBottom: 14 + roomAboveHologram } : undefined}
            >
                {sub === "today" ? <StudyTodayView model={model} /> : <StudyNotebookView model={model} />}
            </div>
        </div>
    );
}
