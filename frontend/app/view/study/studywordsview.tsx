// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Study surface's Words tab (board Words.dc.html; docs/superpowers/specs/2026-12-09-english-study-mode-design.md): the
// whole notebook with a search and filters, and beside it the review card: the sentence the word came from with a gap,
// the answer on Space, a grade on 1 to 4. wavesrv schedules (StudyReviewCommand); the cards, the filters and what each
// line says are studywords.ts, the round's state studysurfacestore.ts. The keys are active while this tab is mounted.

import { MOTION, springFoldHeight } from "@/app/element/motiontokens";
import { usePartMotion } from "@/app/element/springbatch";
import { buildStudyBindings } from "@/app/store/keybindings/bindings";
import { useKeybindings } from "@/app/store/keybindings/store";
import { cn } from "@/util/util";
import { useAtom, useAtomValue } from "jotai";
import { Search } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { startWordsFeed, studyWordsAtom } from "./studyrailstore";
import { studyStateAtom } from "./studystore";
import {
    endReviewRound,
    gradeWord,
    revealAnswer,
    studyRevealedAtom,
    studyReviewBusyAtom,
    studyReviewDoneAtom,
    studyReviewErrorAtom,
    studyReviewOnlyAtom,
    studyWordFilterAtom,
    studyWordQueryAtom,
} from "./studysurfacestore";
import { notebookEmptyLine } from "./studytoday";
import {
    boldWord,
    cardFront,
    comesBack,
    filterWords,
    gradeChoices,
    nextReviewLabel,
    reviewQueue,
    soonestDue,
    stageOf,
    strengthDots,
    WORD_FILTERS,
} from "./studywords";

// a notebook can grow past what a table should draw at once: the first rows, and a button for the rest
const SHOWN_ROWS = 150;
// the clock only matters to the minute (a word an Again sent ten minutes out comes due while the tab is open)
const TICK_MS = 30_000;

const PILL =
    "flex h-[28px] cursor-pointer items-center rounded-full border-0 px-[11px] text-[12.5px] outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent";
const FOCUS_BTN =
    "outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 focus-visible:ring-offset-background";

function Strength({ w }: { w: StudyWordEntry }) {
    const dots = strengthDots(w);
    const known = stageOf(w) === "known";
    return (
        <div
            data-study-strength={dots}
            role="img"
            aria-label={known ? "Known" : dots === 0 ? "New" : `Strength ${dots} of 4`}
            className="flex gap-[3px]"
        >
            {[0, 1, 2, 3].map((i) => (
                <span
                    key={i}
                    className={cn(
                        "h-[6px] w-[14px] rounded-[3px]",
                        i < dots ? (known ? "bg-success" : "bg-accent") : "bg-edge-mid"
                    )}
                />
            ))}
        </div>
    );
}

function Sentence({ w }: { w: StudyWordEntry }) {
    if (!w.sentence) {
        return null;
    }
    const split = boldWord(w.sentence, w.word);
    return (
        <>
            &quot;
            {split == null ? (
                w.sentence
            ) : (
                <>
                    {split.before}
                    <span className="text-primary">{split.hit}</span>
                    {split.after}
                </>
            )}
            &quot;
        </>
    );
}

function Row({ w, now }: { w: StudyWordEntry; now: number }) {
    const next = nextReviewLabel(w, now);
    const tags = w.tags ?? [];
    return (
        <tr data-study-row={w.word} className="border-t border-border align-top">
            <td className="w-[170px] py-[9px] pr-[12px]">
                <div data-study-row-word className="break-words">
                    {w.word}
                    {tags.includes("looked up") ? (
                        <span data-study-looked-up className="text-[11px] text-muted">
                            {" "}
                            · looked up
                        </span>
                    ) : null}
                </div>
                {w.vi ? <div className="break-words text-[12px] text-muted">{w.vi}</div> : null}
            </td>
            <td data-study-row-sentence className="break-words py-[9px] pr-[12px] text-[12.5px] text-ink-mid">
                <Sentence w={w} />
                {tags.includes("you wrote it") ? <span className="text-muted"> · you wrote it</span> : null}
            </td>
            <td className="w-[90px] py-[9px] pr-[12px] pt-[12px]">
                <Strength w={w} />
            </td>
            <td
                data-study-next
                className={cn("py-[9px] text-right text-[12.5px]", next.due ? "text-accent" : "text-muted")}
            >
                {next.text}
            </td>
        </tr>
    );
}

function WordList({ words, now, emptyLine }: { words: StudyWordEntry[]; now: number; emptyLine: string }) {
    const [filter, setFilter] = useAtom(studyWordFilterAtom);
    const [query, setQuery] = useAtom(studyWordQueryAtom);
    const [all, setAll] = useState(false);
    const rows = useMemo(() => filterWords(words, filter, query, now), [words, filter, query, now]);
    const shown = all ? rows : rows.slice(0, SHOWN_ROWS);
    return (
        <section data-study-list aria-label="Word list" className="flex min-h-0 min-w-0 flex-col gap-[12px]">
            <div className="flex flex-none flex-wrap items-center gap-[8px]">
                <label className="flex h-[32px] min-w-[160px] flex-1 items-center gap-[8px] rounded-[8px] border border-edge-mid bg-surface-raised px-[10px] text-[13px] text-ink-faint focus-within:border-accent">
                    <Search size={14} strokeWidth={2} aria-hidden />
                    <input
                        type="text"
                        data-study-search
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder="Search words or meanings"
                        aria-label="Search words"
                        className="min-w-0 flex-1 border-0 bg-transparent p-0 text-primary outline-none placeholder:text-ink-faint"
                    />
                </label>
                <div role="group" aria-label="Filter by status" className="flex gap-[4px]">
                    {WORD_FILTERS.map((f) => (
                        <button
                            key={f.key}
                            type="button"
                            data-study-filter={f.key}
                            aria-pressed={filter === f.key}
                            onClick={() => setFilter(f.key)}
                            className={cn(
                                PILL,
                                filter === f.key
                                    ? "bg-surface-selected text-primary"
                                    : "bg-transparent text-muted hover:bg-surface-hover hover:text-secondary"
                            )}
                        >
                            {f.label}
                        </button>
                    ))}
                </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]">
                {words.length === 0 ? (
                    <div data-study-words-empty className="text-[13px] leading-[1.5] text-muted">
                        {emptyLine}
                    </div>
                ) : rows.length === 0 ? (
                    <div data-study-words-none className="text-[13px] text-muted">
                        No word matches. Clear the search or pick All.
                    </div>
                ) : (
                    <table className="w-full border-collapse text-[13px]">
                        <thead>
                            <tr className="text-left text-[11.5px] text-muted">
                                <th className="pb-[8px] font-normal">Word</th>
                                <th className="pb-[8px] font-normal">From your chats</th>
                                <th className="pb-[8px] font-normal">Strength</th>
                                <th className="pb-[8px] text-right font-normal">Next review</th>
                            </tr>
                        </thead>
                        <tbody>
                            {shown.map((w) => (
                                <Row key={w.word} w={w} now={now} />
                            ))}
                        </tbody>
                    </table>
                )}
                {rows.length > shown.length ? (
                    <button
                        type="button"
                        data-study-more
                        onClick={() => setAll(true)}
                        className={cn(
                            "mt-[8px] cursor-pointer rounded-[4px] border-0 bg-transparent p-0 text-[12px] text-accent hover:underline",
                            FOCUS_BTN
                        )}
                    >
                        Show the other {rows.length - shown.length}
                    </button>
                ) : null}
                <div className="mt-[12px] text-[12px] leading-[1.5] text-ink-faint">
                    Strength rises each time you recall a word, falls when you miss it; reviews space out as it rises. A
                    word you use right in your own messages counts as a recall.
                </div>
            </div>
        </section>
    );
}

function Card({ card, revealed, busy }: { card: StudyWordEntry; revealed: boolean; busy: boolean }) {
    const front = cardFront(card);
    const choices = gradeChoices(card);
    const reveal = usePartMotion(springFoldHeight);
    return (
        <motion.div
            key={card.word}
            data-study-card={card.word}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: MOTION.durMicro, ease: MOTION.easeFluid }}
            className="flex flex-col gap-[14px] rounded-[12px] border border-edge-mid bg-surface px-[20px] py-[22px]"
        >
            <div className="text-[11.5px] text-muted">
                {front.kind === "gap"
                    ? "Fill the gap, then show the answer"
                    : "Say the word for this, then show the answer"}
            </div>
            {front.kind === "gap" ? (
                <div data-study-front className="break-words text-[16px] leading-[1.5] text-primary">
                    &quot;{front.before}
                    <span data-study-gap className="inline-block min-w-[70px] border-b border-accent align-baseline">
                        {revealed ? <span className="px-[2px] text-accent">{card.word}</span> : "\u00a0"}
                    </span>
                    {front.after}&quot;
                </div>
            ) : (
                <div data-study-front className="break-words text-[16px] leading-[1.5] text-primary">
                    {card.vi || "A word from your notebook"}
                </div>
            )}
            {front.kind === "gap" && card.vi ? (
                <div data-study-hint className="break-words text-[12.5px] text-muted">
                    Gợi ý: {card.vi}
                </div>
            ) : null}
            <div className="h-px bg-border" />
            {revealed ? null : (
                <button
                    type="button"
                    data-study-show
                    onClick={() => revealAnswer(card.word)}
                    className={cn(
                        "flex h-[34px] cursor-pointer items-center justify-center rounded-[8px] border border-edge-mid bg-transparent text-[12.5px] text-primary hover:bg-surface-hover",
                        FOCUS_BTN
                    )}
                >
                    Show answer
                </button>
            )}
            {/* the answer and the grades open together under the sentence, the card growing with them; a card that
                arrives already showing its answer (back from another tab) is drawn open, not folded out */}
            <AnimatePresence initial={false}>
                {revealed ? (
                    <motion.div key="answer" {...reveal} className="flex flex-col gap-[14px]">
                        <div data-study-answer className="flex flex-col gap-[4px]">
                            <div className="break-words text-[18px]">
                                <span data-study-answer-word>{card.word}</span>
                                {card.ipa || card.pos ? (
                                    <span data-study-answer-meta className="text-[12.5px] text-muted">
                                        {" "}
                                        {[card.ipa ? `/${card.ipa.replace(/^\/|\/$/g, "")}/` : "", card.pos]
                                            .filter(Boolean)
                                            .join(" · ")}
                                    </span>
                                ) : null}
                            </div>
                            {card.also ? (
                                <div data-study-also className="break-words text-[12.5px] text-ink-mid">
                                    Also heard: {card.also}
                                </div>
                            ) : null}
                        </div>
                        <div className="grid grid-cols-4 gap-[6px]">
                            {choices.map((g) => (
                                <button
                                    key={g.grade}
                                    type="button"
                                    data-study-grade={g.grade}
                                    aria-keyshortcuts={String(g.digit)}
                                    aria-disabled={busy}
                                    disabled={busy}
                                    onClick={() => void gradeWord(card.word, g.grade)}
                                    className={cn(
                                        "flex cursor-pointer flex-col items-center gap-[2px] rounded-[8px] py-[8px] text-[12.5px] disabled:cursor-default disabled:opacity-60",
                                        g.grade === "good"
                                            ? "border-0 bg-accent text-background hover:bg-accenthover"
                                            : "border border-edge-mid bg-transparent text-primary hover:bg-surface-hover",
                                        FOCUS_BTN
                                    )}
                                >
                                    {g.label}
                                    <span
                                        data-study-grade-interval
                                        className={cn(
                                            "text-[11px]",
                                            g.grade === "good" ? "text-background/70" : "text-muted"
                                        )}
                                    >
                                        {g.interval}
                                    </span>
                                </button>
                            ))}
                        </div>
                    </motion.div>
                ) : null}
            </AnimatePresence>
            <div className="flex gap-[10px] text-[11.5px] text-ink-faint">
                <span>1 2 3 4 to grade</span>
                <span>Space to show</span>
            </div>
        </motion.div>
    );
}

function Done({ words, now, named }: { words: StudyWordEntry[]; now: number; named: boolean }) {
    const next = soonestDue(words, now);
    const dueNow = words.some((w) => w.due <= now);
    return (
        <motion.div
            data-study-done
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: MOTION.durMicro, ease: MOTION.easeFluid }}
            className="flex flex-col gap-[8px] rounded-[12px] border border-edge-mid bg-surface px-[20px] py-[22px]"
        >
            <div className="text-[16px]">
                {words.length === 0 ? "No cards yet" : named ? "That was the round" : "No cards left"}
            </div>
            <div className="text-[12.5px] leading-[1.5] text-muted">
                {words.length === 0
                    ? "Words you meet in replies and pastes become cards here."
                    : next != null
                      ? `The next one is ${comesBack(next, now)}.`
                      : "Every word in the notebook has been reviewed."}
            </div>
            {named && dueNow ? (
                <button
                    type="button"
                    data-study-back-to-due
                    onClick={endReviewRound}
                    className={cn(
                        "cursor-pointer self-start rounded-[4px] border-0 bg-transparent p-0 text-[12.5px] text-accent hover:underline",
                        FOCUS_BTN
                    )}
                >
                    Review what is due
                </button>
            ) : null}
        </motion.div>
    );
}

function ReviewPane({ words, now }: { words: StudyWordEntry[]; now: number }) {
    const only = useAtomValue(studyReviewOnlyAtom);
    const done = useAtomValue(studyReviewDoneAtom);
    const revealedWord = useAtomValue(studyRevealedAtom);
    const busy = useAtomValue(studyReviewBusyAtom);
    const error = useAtomValue(studyReviewErrorAtom);
    const failMotion = usePartMotion(springFoldHeight);
    const queue = useMemo(() => reviewQueue(words, now, only, new Set(done)), [words, now, only, done]);
    const card = queue[0] ?? null;
    const revealed = card != null && revealedWord === card.word;
    // the keys are built once; what they act on is read from here at the press
    const live = useRef({ card, revealed, busy });
    live.current = { card, revealed, busy };
    const bindings = useMemo(
        () =>
            buildStudyBindings({
                reveal: () => {
                    const { card: c, revealed: r } = live.current;
                    if (c == null || r) {
                        return false;
                    }
                    revealAnswer(c.word);
                    return true;
                },
                grade: (digit) => {
                    const { card: c, revealed: r, busy: b } = live.current;
                    if (c == null || !r || b != null) {
                        return false;
                    }
                    void gradeWord(c.word, gradeChoices(c)[digit - 1].grade);
                    return true;
                },
            }),
        []
    );
    useKeybindings(bindings);
    return (
        <section data-study-review-pane aria-label="Review" className="flex min-w-0 flex-col gap-[12px]">
            <div className="flex justify-between text-[12.5px]">
                <span>Review</span>
                <span data-study-left className="tabular-nums text-muted">
                    {queue.length} left
                </span>
            </div>
            {card != null ? (
                <Card card={card} revealed={revealed} busy={busy != null} />
            ) : (
                <Done words={words} now={now} named={only != null} />
            )}
            <AnimatePresence initial={false}>
                {error != null ? (
                    <motion.div key="error" {...failMotion}>
                        <div data-study-review-error role="alert" className="break-words text-[12.5px] text-error">
                            The grade did not save: {error}. Press it again.
                        </div>
                    </motion.div>
                ) : null}
            </AnimatePresence>
            <div className="text-[12px] leading-[1.5] text-muted">
                Thẻ lấy chính câu agent đã viết cho bạn, nên bạn ôn từ trong ngữ cảnh công việc thật, không phải câu ví
                dụ từ điển.
            </div>
        </section>
    );
}

export function StudyWordsView() {
    useEffect(() => startWordsFeed(), []);
    const notebook = useAtomValue(studyWordsAtom);
    const state = useAtomValue(studyStateAtom);
    const words = notebook?.words;
    // read again at each change of the notebook and at each tick: a word comes due by the clock, not by an event
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        setNow(Date.now());
        const id = setInterval(() => setNow(Date.now()), TICK_MS);
        return () => clearInterval(id);
    }, [words]);
    if (words == null) {
        return (
            <div data-study-loading className="text-[12.5px] text-muted">
                Reading your notebook…
            </div>
        );
    }
    return (
        // one column on a narrow window, the whole tab scrolling (the surface's panel); two on a wide one, the list scrolling
        // inside its column and the card staying put
        <motion.div
            data-study-words
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: MOTION.durMicro, ease: MOTION.easeFluid }}
            className="grid min-h-0 flex-1 grid-cols-1 gap-[20px] lg:grid-cols-[minmax(0,1fr)_380px] lg:grid-rows-[minmax(0,1fr)]"
        >
            <WordList words={words} now={now} emptyLine={notebookEmptyLine(state?.englishonly === true)} />
            <div className="min-h-0 lg:overflow-y-auto lg:[scrollbar-gutter:stable]">
                <ReviewPane words={words} now={now} />
            </div>
        </motion.div>
    );
}
