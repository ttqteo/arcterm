// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Study surface (boards Dashboard.dc.html and Words.dc.html; docs/superpowers/specs/2026-12-09-english-study-mode-design.md):
// how the English practice is going (Overview), the notebook with its review cards (Words), one long reply read one part
// at a time (Read; docs/superpowers/specs/2026-12-13-study-listen-slow-read-design.md) and the study tips with the
// person's own mistake table (Tips; docs/superpowers/specs/2026-12-09-study-tips-design.md), and the monthly level check
// (Test; docs/superpowers/specs/2026-12-10-study-five-features-design.md). The header's New study agent opens the English
// tutor, and the first-time tour is mounted here. The state of the toggle and the level is wavesrv's, read through
// studystore.ts; this surface unmounts on a switch, so what the person had open (the tab, the range, a search, a
// half-done review) lives in studysurfacestore.ts.

import { nextTab } from "@/app/view/agents/agentrailtabs";
import type { AgentsViewModel } from "@/app/view/agents/agents";
import { cn, fireAndForget } from "@/util/util";
import { useAtomValue } from "jotai";
import { GraduationCap } from "lucide-react";
import { useEffect, useRef, type KeyboardEvent } from "react";
import { startStudyAgent } from "./studyagent";
import { StudyOverviewView } from "./studyoverview";
import { READ_LINE, StudyReadView } from "./studyreadview";
import { startStudyFeed, studyStateAtom } from "./studystore";
import { openStudyTab, setStudyRange, studyRangeAtom, studyTabAtom, type StudyTab } from "./studysurfacestore";
import { StudyTestView, TEST_LINE } from "./studytestview";
import { StudyTipsView, TIPS_LINE } from "./studytipsview";
import { StudyTour } from "./studytourview";
import { headerLine, OVERVIEW_RANGES, wordsLine } from "./studywords";
import { StudyWordsView } from "./studywordsview";

const TABS: readonly StudyTab[] = ["overview", "words", "read", "tips", "test"];
const TAB_LABEL: Record<StudyTab, string> = {
    overview: "Overview",
    words: "Words",
    read: "Read",
    tips: "Tips",
    test: "Test",
};

const PILL =
    "flex h-[28px] cursor-pointer items-center rounded-full border-0 px-[11px] text-[12.5px] outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent";
const ON = "bg-surface-selected text-primary";
const OFF = "bg-transparent text-muted hover:bg-surface-hover hover:text-secondary";

export function StudySurface({ model }: { model: AgentsViewModel }) {
    // loaded before any Chat composer mounted: the header, the Words tab's due count and the rail's dot all read it
    useEffect(() => startStudyFeed(), []);
    const tab = useAtomValue(studyTabAtom);
    const range = useAtomValue(studyRangeAtom);
    const state = useAtomValue(studyStateAtom);
    const strip = useRef<HTMLDivElement>(null);
    const due = state?.due ?? 0;
    const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight" && e.key !== "Home" && e.key !== "End") {
            return;
        }
        e.preventDefault();
        e.stopPropagation();
        const next = nextTab([...TABS], tab, e.key);
        openStudyTab(next);
        requestAnimationFrame(() =>
            strip.current?.querySelector<HTMLElement>(`[data-study-tab-btn="${next}"]`)?.focus()
        );
    };
    return (
        <div
            data-study-surface
            data-study-tab={tab}
            className="flex h-full min-h-0 w-full flex-col bg-background text-primary"
        >
            <header className="flex flex-none flex-wrap items-center justify-between gap-x-[16px] gap-y-[8px] px-[36px] pb-[18px] pt-[28px]">
                <div className="flex min-w-0 flex-col gap-[2px]">
                    <h1 className="m-0 text-title font-medium">Study</h1>
                    <div data-study-header className="text-[12.5px] text-muted">
                        {tab === "overview"
                            ? headerLine(state)
                            : tab === "words"
                              ? wordsLine(state)
                              : tab === "read"
                                ? READ_LINE
                                : tab === "tips"
                                  ? TIPS_LINE
                                  : TEST_LINE}
                    </div>
                </div>
                <div className="flex items-center gap-[4px]">
                    <div
                        ref={strip}
                        role="tablist"
                        aria-label="Study"
                        data-owns-keys
                        onKeyDown={onKeyDown}
                        className="flex gap-[4px]"
                    >
                        <button
                            type="button"
                            role="tab"
                            data-study-tab-btn="overview"
                            aria-selected={tab === "overview"}
                            tabIndex={tab === "overview" ? 0 : -1}
                            onClick={() => openStudyTab("overview")}
                            className={cn(PILL, tab === "overview" ? ON : OFF)}
                        >
                            Overview
                        </button>
                        <button
                            type="button"
                            role="tab"
                            data-study-tab-btn="words"
                            aria-selected={tab === "words"}
                            tabIndex={tab === "words" ? 0 : -1}
                            onClick={() => openStudyTab("words")}
                            className={cn(PILL, tab === "words" ? ON : OFF)}
                        >
                            Words
                            {due > 0 ? (
                                <span data-study-due className="ml-[5px] text-accent tabular-nums">
                                    {due} due
                                </span>
                            ) : null}
                        </button>
                        <button
                            type="button"
                            role="tab"
                            data-study-tab-btn="read"
                            aria-selected={tab === "read"}
                            tabIndex={tab === "read" ? 0 : -1}
                            onClick={() => openStudyTab("read")}
                            className={cn(PILL, tab === "read" ? ON : OFF)}
                        >
                            Read
                        </button>
                        <button
                            type="button"
                            role="tab"
                            data-study-tab-btn="tips"
                            aria-selected={tab === "tips"}
                            tabIndex={tab === "tips" ? 0 : -1}
                            onClick={() => openStudyTab("tips")}
                            className={cn(PILL, tab === "tips" ? ON : OFF)}
                        >
                            Tips
                        </button>
                        <button
                            type="button"
                            role="tab"
                            data-study-tab-btn="test"
                            aria-selected={tab === "test"}
                            tabIndex={tab === "test" ? 0 : -1}
                            onClick={() => openStudyTab("test")}
                            className={cn(PILL, tab === "test" ? ON : OFF)}
                        >
                            Test
                        </button>
                    </div>
                    {tab === "overview" ? (
                        <>
                            <span aria-hidden className="mx-[6px] h-[18px] w-px bg-edge-mid" />
                            <div role="group" aria-label="Range" className="flex gap-[4px]">
                                {OVERVIEW_RANGES.map((r) => (
                                    <button
                                        key={r.weeks}
                                        type="button"
                                        data-study-range={r.weeks}
                                        aria-pressed={range === r.weeks}
                                        onClick={() => setStudyRange(r.weeks)}
                                        className={cn(PILL, range === r.weeks ? ON : OFF)}
                                    >
                                        {r.label}
                                    </button>
                                ))}
                            </div>
                        </>
                    ) : null}
                    <span aria-hidden className="mx-[6px] h-[18px] w-px bg-edge-mid" />
                    <button
                        type="button"
                        data-study-new-agent
                        onClick={() => fireAndForget(() => startStudyAgent(model))}
                        className={cn(PILL, OFF, "gap-[6px] border border-border")}
                    >
                        <GraduationCap size={14} strokeWidth={2} aria-hidden />
                        New study agent
                    </button>
                </div>
            </header>
            <div
                role="tabpanel"
                aria-label={TAB_LABEL[tab]}
                className={cn(
                    "flex min-h-0 flex-1 flex-col overflow-y-auto px-[36px] pb-[28px] [scrollbar-gutter:stable]",
                    // two columns on a wide window keep the card still and scroll the list inside its own column
                    tab === "words" && "lg:overflow-hidden"
                )}
            >
                {tab === "overview" ? (
                    <StudyOverviewView />
                ) : tab === "words" ? (
                    <StudyWordsView />
                ) : tab === "read" ? (
                    <StudyReadView />
                ) : tab === "tips" ? (
                    <StudyTipsView />
                ) : (
                    <StudyTestView />
                )}
            </div>
            <StudyTour />
        </div>
    );
}
