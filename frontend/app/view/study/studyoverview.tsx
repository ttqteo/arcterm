// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Study surface's Overview tab (board Dashboard.dc.html; docs/superpowers/specs/2026-12-09-english-study-mode-design.md):
// the Monday recap, the four numbers of the week, the two charts (and the monthly test's chart under them once there is a
// result), the mistakes the person keeps making and the older recaps. Everything is wavesrv's (StudyOverviewCommand); this
// draws it. What each line says is studywords.ts.

import { MOTION, springFoldHeight } from "@/app/element/motiontokens";
import { usePartMotion } from "@/app/element/springbatch";
import { ContextMenuModel } from "@/app/store/contextmenu";
import { cn } from "@/util/util";
import { useAtomValue } from "jotai";
import { ArrowRight } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState, type MouseEvent } from "react";
import { LevelChart, MistakesChart, TestChart } from "./studycharts";
import { setEnglishOnly, setStudyLevel, STUDY_LEVELS, studyStateAtom } from "./studystore";
import {
    loadStudyOverview,
    startOverviewFeed,
    startReviewOf,
    studyOverviewAtom,
    studyOverviewErrorAtom,
    studyRangeAtom,
} from "./studysurfacestore";
import { mistakeLabel } from "./studytips";
import {
    isEmptyOverview,
    mistakeRows,
    monthDay,
    OVERVIEW_RANGES,
    overviewTiles,
    recapActions,
    recapMove,
    weekRange,
} from "./studywords";

const CARD = "rounded-[12px] border border-border px-[16px] py-[14px]";
const LABEL = "text-[11.5px] text-muted";
const LINK =
    "cursor-pointer rounded-[4px] border-0 bg-transparent p-0 text-[12px] text-accent outline-none hover:underline focus-visible:ring-2 focus-visible:ring-accent";

// how many rows each list shows: the rest is in the notebook and the log
const TOP_ROWS = 3;
const TABLE_ROWS = 8;
const PAST_ROWS = 12;

// the level menu: the four levels, the current one ticked. A manual change is just StudySet{level}.
function showLevelMenu(e: MouseEvent, current: string | null): void {
    ContextMenuModel.getInstance().showContextMenu(
        STUDY_LEVELS.map((level) => ({
            label: level,
            type: "checkbox" as const,
            checked: level === current,
            attrs: { "data-study-level": level },
            click: () => void setStudyLevel(level),
        })),
        e
    );
}

function Recap({ recap, words }: { recap: StudyRecap; words: string[] }) {
    const state = useAtomValue(studyStateAtom);
    const { keep, note } = recapActions(recap, state?.level ?? null);
    const range = weekRange(recap);
    const top = (recap.top ?? []).slice(0, TOP_ROWS);
    return (
        <section
            data-study-recap
            aria-label="This week's recap"
            className="flex flex-wrap gap-x-[28px] gap-y-[16px] rounded-[12px] border border-edge-mid bg-surface px-[18px] py-[16px]"
        >
            <div className="flex w-[260px] shrink-0 flex-col gap-[6px]">
                <div data-study-recap-label className={LABEL}>
                    Monday recap{range !== "" ? ` · week of ${range}` : ""}
                </div>
                <div data-study-recap-move className="flex items-baseline gap-[8px] text-[18px]">
                    {recap.oldlevel === recap.newlevel ? (
                        <span>Stayed {recap.newlevel}</span>
                    ) : (
                        <>
                            <span className="text-muted">{recap.oldlevel}</span>
                            <ArrowRight size={14} strokeWidth={2} className="self-center text-muted" aria-label="to" />
                            <span>{recap.newlevel}</span>
                        </>
                    )}
                </div>
                <div data-study-recap-reason className="text-[12.5px] leading-[1.5] text-secondary">
                    {recap.reason}
                </div>
                {note != null ? (
                    <div data-study-recap-note className="text-[12px] text-muted">
                        {note}
                    </div>
                ) : null}
                <div className="flex gap-[12px]">
                    {keep != null ? (
                        <button type="button" data-study-keep onClick={() => void setStudyLevel(keep)} className={LINK}>
                            Keep {keep}
                        </button>
                    ) : null}
                    <button
                        type="button"
                        data-study-change
                        onClick={(e) => showLevelMenu(e, state?.level ?? null)}
                        className={LINK}
                    >
                        Change level
                    </button>
                </div>
            </div>
            <div className="flex min-w-[200px] flex-1 flex-col gap-[8px]">
                <div className={LABEL}>Top mistakes this week</div>
                {top.length === 0 ? (
                    <div data-study-top-none className="text-[12.5px] text-muted">
                        No mistake came up twice.
                    </div>
                ) : (
                    top.map((m) => (
                        <div key={m.kind} data-study-top={m.kind} className="text-[12.5px] text-secondary">
                            {mistakeLabel(m.kind)}
                            <span className="text-muted">
                                {m.example ? ` · ${m.example}` : ""} · {m.week > 0 ? m.week : m.total}×
                            </span>
                        </div>
                    ))
                )}
            </div>
            <div className="flex w-[220px] shrink-0 flex-col gap-[8px]">
                <div className={LABEL}>{words.length > 0 ? `${words.length} words to keep` : "Words to keep"}</div>
                {words.length === 0 ? (
                    <div data-study-recap-nowords className="text-[12.5px] text-muted">
                        No words picked for this week.
                    </div>
                ) : (
                    <>
                        <div data-study-recap-words className="text-[12.5px] leading-[1.6] text-secondary">
                            {words.join(", ")}
                        </div>
                        <button
                            type="button"
                            data-study-review-these
                            onClick={() => startReviewOf(words)}
                            className="flex h-[28px] cursor-pointer items-center self-start rounded-[8px] border-0 bg-accent px-[12px] text-[12.5px] text-background outline-none hover:bg-accenthover focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 focus-visible:ring-offset-background"
                        >
                            Review these {words.length}
                        </button>
                    </>
                )}
            </div>
        </section>
    );
}

function Tiles({ ov }: { ov: StudyOverview }) {
    return (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-[12px]">
            {overviewTiles(ov).map((t) => (
                <div
                    key={t.key}
                    data-study-tile={t.key}
                    className="flex flex-col gap-[4px] rounded-[12px] border border-border px-[16px] py-[14px]"
                >
                    <span className={LABEL}>{t.label}</span>
                    <span data-study-tile-value className="text-[26px] tabular-nums">
                        {t.value}
                    </span>
                    <span data-study-tile-sub className="text-[12px] text-muted">
                        {t.sub}
                    </span>
                </div>
            ))}
        </div>
    );
}

function MistakesTable({ rows, column }: { rows: StudyMistakeCount[]; column: string }) {
    const shown = mistakeRows(rows, TABLE_ROWS);
    return (
        <section
            data-study-mistakes
            aria-label="Mistakes you repeat"
            className={cn(CARD, "flex min-w-0 flex-col gap-[10px]")}
        >
            <div className="text-[12.5px]">Mistakes you repeat</div>
            {shown.length === 0 ? (
                <div data-study-mistakes-none className="text-[12.5px] leading-[1.5] text-muted">
                    No mistake is logged yet. The ones you make twice show here, with how often.
                </div>
            ) : (
                <table className="w-full border-collapse text-[12.5px]">
                    <thead>
                        <tr className="text-left text-[11.5px] text-muted">
                            <th className="pb-[6px] font-normal">Mistake</th>
                            <th className="pb-[6px] text-right font-normal">This week</th>
                            <th data-study-mistakes-column className="pb-[6px] text-right font-normal">
                                {column}
                            </th>
                        </tr>
                    </thead>
                    <tbody className="text-secondary">
                        {shown.map((m) => (
                            <tr
                                key={m.kind}
                                data-study-mistake-row={m.kind}
                                className="border-t border-border align-top"
                            >
                                <td className="py-[7px] pr-[8px]">
                                    <span data-study-mistake-label>{mistakeLabel(m.kind)}</span>
                                    {m.example ? (
                                        <span className="block text-[11.5px] text-muted">{m.example}</span>
                                    ) : null}
                                </td>
                                <td data-study-mistake-week className="py-[7px] text-right tabular-nums">
                                    {m.week}
                                </td>
                                <td data-study-mistake-total className="py-[7px] text-right tabular-nums">
                                    {m.total}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            )}
        </section>
    );
}

// a past recap: its week and what it did to the level; a press shows why
function PastRow({ recap }: { recap: StudyRecap }) {
    const [open, setOpen] = useState(false);
    const fold = usePartMotion(springFoldHeight);
    return (
        <div data-study-past-row={recap.week} className="border-t border-border">
            <button
                type="button"
                aria-expanded={open}
                onClick={() => setOpen((v) => !v)}
                className="flex w-full cursor-pointer items-center justify-between gap-[8px] border-0 bg-transparent py-[7px] text-left text-[12.5px] text-secondary outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
            >
                <span>Week of {weekRange(recap) || monthDay(recap.from) || recap.week}</span>
                <span className="text-muted">{recapMove(recap)}</span>
            </button>
            <AnimatePresence initial={false}>
                {open && recap.reason ? (
                    <motion.div key="reason" {...fold}>
                        <div data-study-past-reason className="pb-[8px] text-[12px] leading-[1.5] text-muted">
                            {recap.reason}
                        </div>
                    </motion.div>
                ) : null}
            </AnimatePresence>
        </div>
    );
}

function PastRecaps({ ov }: { ov: StudyOverview }) {
    return (
        <section data-study-past aria-label="Past recaps" className={cn(CARD, "flex min-w-0 flex-col gap-[4px]")}>
            <div className="mb-[6px] flex justify-between gap-[8px] text-[12.5px]">
                <span>Past recaps</span>
                <span data-study-learned className="text-muted">
                    {ov.learned} words learned · {ov.due} due for review
                </span>
            </div>
            {ov.recaps.length === 0 ? (
                <div data-study-past-none className="text-[12.5px] leading-[1.5] text-muted">
                    Every Monday arcterm looks at your week and writes one of these.
                </div>
            ) : (
                ov.recaps.slice(0, PAST_ROWS).map((r) => <PastRow key={r.week} recap={r} />)
            )}
        </section>
    );
}

function EmptyOverview() {
    const state = useAtomValue(studyStateAtom);
    const on = state?.englishonly === true;
    return (
        <div
            data-study-overview-empty
            className="flex max-w-[520px] flex-col items-start gap-[10px] rounded-[12px] border border-border px-[18px] py-[16px]"
        >
            <div className="text-[14px]">Nothing to show yet</div>
            <div className="text-[12.5px] leading-[1.5] text-muted">
                {on
                    ? "English only is on. Your progress shows here once you have chatted a while: how much of what you write is English, the mistakes you repeat, and a recap every Monday."
                    : "Turn on English only in any chat. Your progress shows here once you have chatted a while: how much of what you write is English, the mistakes you repeat, and a recap every Monday."}
            </div>
            {on ? null : (
                <button
                    type="button"
                    data-study-turn-on
                    onClick={() => void setEnglishOnly(true)}
                    className="flex h-[28px] cursor-pointer items-center rounded-[8px] border-0 bg-accent px-[12px] text-[12.5px] text-background outline-none hover:bg-accenthover focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 focus-visible:ring-offset-background"
                >
                    Turn on English only
                </button>
            )}
        </div>
    );
}

// the monthly test's results, once there is one; as wide as one of the two charts above it, not the whole row
function TestResults({ tests }: { tests: StudyTestResult[] | undefined }) {
    if (tests == null || tests.length === 0) {
        return null;
    }
    return (
        <div data-study-test-chart className="max-w-[560px]">
            <TestChart tests={tests} />
        </div>
    );
}

export function StudyOverviewView() {
    useEffect(() => startOverviewFeed(), []);
    const ov = useAtomValue(studyOverviewAtom);
    const range = useAtomValue(studyRangeAtom);
    const error = useAtomValue(studyOverviewErrorAtom);
    if (ov == null) {
        // a read that failed with nothing yet on screen says so and offers the retry; later failures keep what is drawn
        return error != null ? (
            <div data-study-error role="alert" className="flex flex-col items-start gap-[8px] text-[12.5px] text-muted">
                <span className="break-words">Could not read your progress: {error}.</span>
                <button type="button" data-study-retry onClick={() => void loadStudyOverview()} className={LINK}>
                    Try again
                </button>
            </div>
        ) : (
            <div data-study-loading className="text-[12.5px] text-muted">
                Reading your progress…
            </div>
        );
    }
    if (isEmptyOverview(ov)) {
        // a first test taken before any chat still draws its chart
        return (
            <div className="flex flex-col gap-[22px]">
                <EmptyOverview />
                <TestResults tests={ov.tests} />
            </div>
        );
    }
    const column = OVERVIEW_RANGES.find((r) => r.weeks === range)?.column ?? "All time";
    return (
        <motion.div
            data-study-overview
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: MOTION.durMicro, ease: MOTION.easeFluid }}
            className="flex flex-col gap-[22px]"
        >
            {ov.recap != null ? <Recap recap={ov.recap} words={ov.recap.words ?? []} /> : null}
            <Tiles ov={ov} />
            <div className="grid grid-cols-[repeat(auto-fit,minmax(320px,1fr))] gap-[12px]">
                <MistakesChart weeks={ov.weeks} />
                <LevelChart weeks={ov.weeks} />
            </div>
            <TestResults tests={ov.tests} />
            <div className="grid grid-cols-[repeat(auto-fit,minmax(320px,1fr))] gap-[12px]">
                <MistakesTable rows={ov.mistakes} column={column} />
                <PastRecaps ov={ov} />
            </div>
        </motion.div>
    );
}
