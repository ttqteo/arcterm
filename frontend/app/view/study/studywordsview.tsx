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
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { Check, Loader2, Plus, Search } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from "react";
import { addStudyWord, checkAddWord } from "./studyaddword";
import { startWordsFeed, studyWordsAtom } from "./studyrailstore";
import { studyStateAtom } from "./studystore";
import {
    endReviewRound,
    gradeWord,
    openStudyTab,
    revealAnswer,
    showCardVi,
    studyDailyFirstAtom,
    studyRevealedAtom,
    studyReviewBusyAtom,
    studyReviewDoneAtom,
    studyReviewErrorAtom,
    studyReviewOnlyAtom,
    studyViShownAtom,
    studyWordFilterAtom,
    studyWordQueryAtom,
} from "./studysurfacestore";
import { tipById, type Tip } from "./studytips";
import { dailyWords, notebookEmptyLine } from "./studytoday";
import {
    canSend,
    closeUseIt,
    sendUseIt,
    setUseItDraft,
    studyUseItAtom,
    useItFixRows,
    type UseItFixRow,
    type UseItState,
} from "./studyuseit";
import {
    boldWord,
    cardFront,
    cardMeaning,
    cardTip,
    comesBack,
    filterWords,
    gradeChoices,
    isDue,
    meaningLines,
    nextReviewLabel,
    reviewQueue,
    soonestDue,
    stageOf,
    strengthDots,
    viShown,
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
    // English first: the definition and its close word, the Vietnamese small under them; a word with no definition yet
    // shows its Vietnamese as before
    const meaning = meaningLines(w);
    return (
        <tr data-study-row={w.word} className="border-t border-border align-top">
            <td className="w-[210px] py-[9px] pr-[12px]">
                <div data-study-row-word className="break-words">
                    {w.word}
                    {tags.includes("looked up") ? (
                        <span data-study-looked-up className="text-[11px] text-muted">
                            {" "}
                            · looked up
                        </span>
                    ) : null}
                </div>
                {meaning.main !== "" ? (
                    <div
                        data-study-row-meaning
                        className={cn(
                            "break-words",
                            meaning.english ? "text-[12.5px] text-ink-mid" : "text-[12px] text-muted"
                        )}
                    >
                        {meaning.main}
                        {meaning.close !== "" ? (
                            <span data-study-row-syn className="text-muted">
                                {" "}
                                {meaning.close}
                            </span>
                        ) : null}
                    </div>
                ) : null}
                {meaning.small !== "" ? (
                    <div data-study-row-vi className="break-words text-[11.5px] text-muted">
                        {meaning.small}
                    </div>
                ) : null}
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

const FIELD =
    "h-[32px] min-w-0 rounded-[8px] border border-edge-mid bg-surface-raised px-[10px] text-[13px] text-primary outline-none placeholder:text-ink-faint focus:border-accent read-only:text-ink-mid";

// The + Add word box (spec 2026-12-10-study-five-features-design.md, decision 3): a word read outside arcterm, and the
// sentence it came from when the person has it. Enter in either field adds. wavesrv saves the word at once and fills its
// meaning in the background; addStudyWord says what happened in a toast. A text that is empty or has more than six words is
// refused here with the line under the box and no call. Both fields are text fields, so the study keys stand down while
// either has the cursor, as they do for the search box.
function AddWordBox() {
    const [word, setWord] = useState("");
    const [sentence, setSentence] = useState("");
    const [busy, setBusy] = useState(false);
    const [line, setLine] = useState("");
    const wordRef = useRef<HTMLInputElement>(null);
    const add = async () => {
        if (busy) {
            return;
        }
        const checked = checkAddWord(word);
        if (checked.error !== "") {
            setLine(checked.error);
            return;
        }
        setLine("");
        setBusy(true);
        try {
            const result = await addStudyWord({ word: checked.word, sentence, source: "hand" });
            // a word that is in (just added, or there already) clears the box for the next one; a failed add keeps what
            // was typed, so pressing Enter again tries it again
            if (result.outcome === "added" || result.outcome === "existed") {
                setWord("");
                setSentence("");
                wordRef.current?.focus();
            }
        } finally {
            setBusy(false);
        }
    };
    const onKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
        // a Vietnamese input method confirms a word with Enter: that is not an add
        if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            if (!e.repeat) {
                void add();
            }
        }
    };
    return (
        <section
            data-study-add
            data-study-add-state={busy ? "busy" : "idle"}
            aria-label="Add a word"
            className="flex flex-none flex-col gap-[6px]"
        >
            <div className="flex items-baseline gap-[8px] text-[12.5px]">
                <span data-study-add-title className="text-primary">
                    + Add word
                </span>
                <span className="text-[11.5px] text-muted">A word you read outside arcterm</span>
            </div>
            <div className="flex flex-wrap items-center gap-[8px]">
                <input
                    ref={wordRef}
                    type="text"
                    data-study-add-word
                    value={word}
                    readOnly={busy}
                    onChange={(e) => {
                        setWord(e.target.value);
                        setLine("");
                    }}
                    onKeyDown={onKeyDown}
                    placeholder="A word or a short phrase"
                    aria-label="Word to add"
                    className={cn(FIELD, "w-[190px] flex-none")}
                />
                <input
                    type="text"
                    data-study-add-sentence
                    value={sentence}
                    readOnly={busy}
                    onChange={(e) => setSentence(e.target.value)}
                    onKeyDown={onKeyDown}
                    placeholder="The sentence you read it in (optional)"
                    aria-label="Sentence the word came from"
                    className={cn(FIELD, "min-w-[200px] flex-1")}
                />
                <button
                    type="button"
                    data-study-add-submit
                    aria-keyshortcuts="Enter"
                    aria-disabled={busy}
                    disabled={busy}
                    onClick={() => void add()}
                    className={cn(
                        "flex h-[32px] flex-none cursor-pointer items-center gap-[6px] rounded-[8px] border border-edge-mid bg-transparent px-[12px] text-[12.5px] text-primary hover:bg-surface-hover disabled:cursor-default disabled:opacity-60",
                        FOCUS_BTN
                    )}
                >
                    {busy ? (
                        <>
                            <Loader2
                                size={12}
                                strokeWidth={2}
                                aria-hidden
                                className="animate-spin motion-reduce:animate-none"
                            />
                            <span data-study-add-busy>Adding</span>
                        </>
                    ) : (
                        <>
                            <Plus size={13} strokeWidth={2.2} aria-hidden />
                            Add
                        </>
                    )}
                </button>
            </div>
            {line !== "" ? (
                <div data-study-add-line role="alert" className="break-words text-[12.5px] text-error">
                    {line}
                </div>
            ) : null}
        </section>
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
            <AddWordBox />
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

// one Words tip as a line: its one-sentence summary and a `More` that opens Tips at it. `where` names the place, for the
// scenarios: the card's own line (D22), a fix's tip, or the use-it box's hint
function TipLine({ tip, where }: { tip: Tip; where: "card" | "fix" | "box" }) {
    return (
        <div
            data-study-tip-line={tip.id}
            data-study-tip-in={where}
            className="break-words text-[12px] leading-[1.5] text-ink-mid"
        >
            {tip.summary}{" "}
            <button
                type="button"
                data-study-tip-more
                onClick={() => openStudyTab("tips", tip.id)}
                className={cn(
                    "cursor-pointer rounded-[4px] border-0 bg-transparent p-0 text-[12px] text-accent hover:underline",
                    FOCUS_BTN
                )}
            >
                More
            </button>
        </div>
    );
}

// a fix of the sentence: wrong → right, the kind, and its tip as wavesrv's mode asks: a line under the fix (`full`), or a
// small `tip` button beside the kind that unfolds the same line (`chip`). Local to this card: Chat draws its own.
function FixRow({ row }: { row: UseItFixRow }) {
    const [open, setOpen] = useState(false);
    return (
        <div data-study-useit-fix className="flex flex-col gap-[3px] [overflow-wrap:anywhere]">
            <div>
                <span className="text-error line-through">{row.wrong}</span> <span className="text-muted">→</span>{" "}
                <span className="text-success">{row.right}</span>
                {row.label ? (
                    <span data-study-useit-fix-kind className="text-[11.5px] text-muted">
                        {" "}
                        · {row.label}
                    </span>
                ) : null}
                {row.mode === "chip" && row.tip != null ? (
                    <button
                        type="button"
                        data-study-useit-tip-chip
                        aria-expanded={open}
                        onClick={() => setOpen((o) => !o)}
                        className={cn(
                            "ml-[6px] cursor-pointer rounded-[4px] border-0 bg-transparent p-0 text-[11.5px] text-accent hover:underline",
                            FOCUS_BTN
                        )}
                    >
                        tip
                    </button>
                ) : null}
            </div>
            {row.why ? <div className="text-[12px] text-ink-mid">{row.why}</div> : null}
            {row.tip != null && (row.mode === "full" || open) ? <TipLine tip={row.tip} where="fix" /> : null}
        </div>
    );
}

// what the correction came back with: Better, Good, the fixes with their tips, and `You used it right` when it counts
function UseItResult({ result }: { result: CommandStudyUseItRtnData }) {
    const rows = useItFixRows(result.fixes);
    const used = result.used === true;
    const nothing = !result.better && !result.good && rows.length === 0 && !used;
    const label = "w-[46px] flex-none pt-px text-[11.5px] text-muted";
    return (
        <div data-study-useit-result className="flex flex-col gap-[8px] text-[13px] leading-[1.5]">
            {result.better ? (
                <div data-study-useit-better className="flex gap-[10px]">
                    <span className={label}>Better</span>
                    <span className="min-w-0 flex-1 text-primary [overflow-wrap:anywhere]">{result.better}</span>
                </div>
            ) : null}
            {result.good ? (
                <div data-study-useit-good className="flex gap-[10px]">
                    <span className="flex w-[46px] flex-none items-center gap-1 pt-px text-[11.5px] text-success">
                        <Check size={12} strokeWidth={2.4} aria-hidden />
                        Good
                    </span>
                    <span className="min-w-0 flex-1 text-primary [overflow-wrap:anywhere]">{result.good}</span>
                </div>
            ) : null}
            {rows.length > 0 ? (
                <div className="flex gap-[10px]">
                    <span className={label}>Fix</span>
                    <div className="flex min-w-0 flex-1 flex-col gap-[8px]">
                        {rows.map((row, i) => (
                            <FixRow key={i} row={row} />
                        ))}
                    </div>
                </div>
            ) : null}
            {used ? (
                <div data-study-useit-used className="flex items-center gap-[5px] text-[12.5px] text-success">
                    <Check size={13} strokeWidth={2.4} aria-hidden />
                    You used it right
                </div>
            ) : null}
            {nothing ? (
                <div data-study-useit-clean className="text-[12.5px] text-muted">
                    Nothing to fix.
                </div>
            ) : null}
        </div>
    );
}

// The step after a Good or an Easy (decision 12): a box for a sentence about your work, not focused, so Space still skips.
// W or a click puts the cursor in it, Enter sends, Esc leaves it; the correction opens under it, and Space or Enter then
// goes on, as the `Next card` button always does.
function UseItBox({ step, inputRef }: { step: UseItState; inputRef: RefObject<HTMLTextAreaElement | null> }) {
    const outer = useRef<HTMLDivElement>(null);
    const next = useRef<HTMLButtonElement>(null);
    const answer = usePartMotion(springFoldHeight);
    const failMotion = usePartMotion(springFoldHeight);
    const answered = step.result != null;
    const hint = tipById("words-own-sentence");
    // once the answer is in, the cursor goes to `Next card` (Enter and Space go on from there), unless the person has moved
    // to another field meanwhile
    useEffect(() => {
        if (!answered) {
            return;
        }
        const active = document.activeElement;
        if (active == null || active === document.body || outer.current?.contains(active)) {
            next.current?.focus();
        }
    }, [answered]);
    return (
        <motion.div
            ref={outer}
            data-study-useit
            data-study-useit-state={step.busy ? "busy" : answered ? "answered" : "open"}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: MOTION.durMicro, ease: MOTION.easeFluid }}
            className="flex flex-col gap-[8px]"
        >
            <label htmlFor="study-useit-input" className="text-[12.5px] text-primary">
                Use it in a sentence about your work
            </label>
            <textarea
                ref={inputRef}
                id="study-useit-input"
                data-study-useit-input
                rows={2}
                value={step.draft}
                readOnly={step.busy || answered}
                onChange={(e) => setUseItDraft(e.target.value)}
                onKeyDown={(e) => {
                    if (e.key === "Escape") {
                        e.preventDefault();
                        e.stopPropagation();
                        e.currentTarget.blur();
                        return;
                    }
                    // a Vietnamese input method confirms a word with Enter: that is not a send
                    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        if (!e.repeat) {
                            if (answered) {
                                closeUseIt();
                            } else {
                                void sendUseIt();
                            }
                        }
                        return;
                    }
                    if (e.key === " " && answered) {
                        e.preventDefault();
                        closeUseIt();
                    }
                }}
                placeholder="Write one sentence with this word"
                aria-label="Use it in a sentence about your work"
                className="min-h-[56px] resize-none rounded-[8px] border border-edge-mid bg-surface-raised px-[10px] py-[8px] text-[13px] leading-[1.5] text-primary outline-none placeholder:text-ink-faint focus:border-accent read-only:text-ink-mid"
            />
            <div className="flex items-start justify-between gap-[10px]">
                <div className="min-w-0 flex-1">{hint != null ? <TipLine tip={hint} where="box" /> : null}</div>
                {answered ? null : step.busy ? (
                    <div data-study-useit-busy className="flex flex-none items-center gap-[6px] text-[12px] text-muted">
                        <Loader2
                            size={12}
                            strokeWidth={2}
                            aria-hidden
                            className="animate-spin motion-reduce:animate-none"
                        />
                        Checking your English
                    </div>
                ) : (
                    <button
                        type="button"
                        data-study-useit-send
                        aria-keyshortcuts="Enter"
                        disabled={!canSend(step)}
                        onClick={() => void sendUseIt()}
                        className={cn(
                            "flex h-[28px] flex-none cursor-pointer items-center rounded-[8px] border border-edge-mid bg-transparent px-[12px] text-[12.5px] text-primary hover:bg-surface-hover disabled:cursor-default disabled:opacity-50",
                            FOCUS_BTN
                        )}
                    >
                        Check
                    </button>
                )}
            </div>
            <AnimatePresence initial={false}>
                {step.error != null ? (
                    <motion.div key="error" {...failMotion}>
                        <div data-study-useit-error role="alert" className="break-words text-[12.5px] text-error">
                            The sentence was not checked: {step.error}. It is kept: press Enter to try again.
                        </div>
                    </motion.div>
                ) : null}
                {step.result != null ? (
                    <motion.div key="result" {...answer}>
                        <UseItResult result={step.result} />
                    </motion.div>
                ) : null}
            </AnimatePresence>
            <button
                ref={next}
                type="button"
                data-study-useit-next
                onClick={closeUseIt}
                className={cn(
                    "flex h-[34px] cursor-pointer items-center justify-center rounded-[8px] border border-edge-mid bg-transparent text-[12.5px] text-primary hover:bg-surface-hover",
                    FOCUS_BTN
                )}
            >
                Next card
            </button>
        </motion.div>
    );
}

function Card({
    card,
    revealed,
    viOpen,
    busy,
    step,
    now,
    inputRef,
}: {
    card: StudyWordEntry;
    revealed: boolean;
    /** Whether the person opened this card's Vietnamese (a tap, or V). */
    viOpen: boolean;
    busy: boolean;
    /** The use-it step of this card (it was just graded Good or Easy), or null. */
    step: UseItState | null;
    now: number;
    inputRef: RefObject<HTMLTextAreaElement | null>;
}) {
    const front = cardFront(card);
    const choices = gradeChoices(card);
    const reveal = usePartMotion(springFoldHeight);
    const tip = cardTip(card.word);
    // English first: the definition is the hint, and the Vietnamese waits behind a tap on the answer. A word with no
    // definition yet hints with its Vietnamese, as the card always did.
    const meaning = cardMeaning(card);
    // a graded card still shows its answer: the word stays in the gap while the step is open
    const shown = revealed || step != null;
    return (
        <motion.div
            key={card.word}
            data-study-card={card.word}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: MOTION.durMicro, ease: MOTION.easeFluid }}
            className="flex flex-col gap-[14px] rounded-[12px] border border-edge-mid bg-surface px-[20px] py-[22px]"
        >
            <div data-study-card-caption className="text-[11.5px] text-muted">
                {step != null
                    ? `Saved. This word comes back ${comesBack(card, now)}.`
                    : front.kind === "gap"
                      ? "Fill the gap, then show the answer"
                      : "Say the word for this, then show the answer"}
            </div>
            {front.kind === "gap" ? (
                <div data-study-front className="break-words text-[16px] leading-[1.5] text-primary">
                    &quot;{front.before}
                    <span data-study-gap className="inline-block min-w-[70px] border-b border-accent align-baseline">
                        {shown ? <span className="px-[2px] text-accent">{card.word}</span> : "\u00a0"}
                    </span>
                    {front.after}&quot;
                </div>
            ) : (
                <div data-study-front className="break-words text-[16px] leading-[1.5] text-primary">
                    {meaning.hint || "A word from your notebook"}
                </div>
            )}
            {front.kind === "gap" && meaning.hint !== "" ? (
                <div data-study-hint className="break-words text-[12.5px] text-muted">
                    {meaning.hintIsVi ? "Gợi ý" : "Hint"}: {meaning.hint}
                </div>
            ) : null}
            <div className="h-px bg-border" />
            {shown ? null : (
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
                {shown ? (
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
                            {meaning.syn !== "" ? (
                                <div data-study-answer-syn className="break-words text-[12.5px] text-ink-mid">
                                    ≈ {meaning.syn}
                                </div>
                            ) : null}
                            {card.also ? (
                                <div data-study-also className="break-words text-[12.5px] text-ink-mid">
                                    Also heard: {card.also}
                                </div>
                            ) : null}
                            {meaning.vi === "" ? null : viOpen ? (
                                <div data-study-vi className="break-words text-[12.5px] text-ink-mid">
                                    {meaning.vi}
                                </div>
                            ) : (
                                <button
                                    type="button"
                                    data-study-vi-show
                                    aria-keyshortcuts="v"
                                    onClick={() => showCardVi(card.word)}
                                    className={cn(
                                        "cursor-pointer self-start rounded-[4px] border-0 bg-transparent p-0 text-[12px] text-accent hover:underline",
                                        FOCUS_BTN
                                    )}
                                >
                                    Show the Vietnamese
                                </button>
                            )}
                        </div>
                        {step != null ? (
                            <UseItBox step={step} inputRef={inputRef} />
                        ) : (
                            <>
                                <TipLine tip={tip} where="card" />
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
                            </>
                        )}
                    </motion.div>
                ) : null}
            </AnimatePresence>
            <div data-study-card-keys className="flex flex-wrap gap-x-[10px] text-[11.5px] text-ink-faint">
                {step != null ? (
                    <>
                        <span>W to write</span>
                        <span>Enter to send</span>
                        <span>Esc to leave the box</span>
                        <span>Space for the next card</span>
                    </>
                ) : (
                    <>
                        <span>1 2 3 4 to grade</span>
                        <span>Space to show</span>
                        {shown && meaning.vi !== "" && !viOpen ? <span>V for the Vietnamese</span> : null}
                    </>
                )}
            </div>
        </motion.div>
    );
}

function Done({ words, now, named }: { words: StudyWordEntry[]; now: number; named: boolean }) {
    const next = soonestDue(words, now);
    const dueNow = words.some((w) => isDue(w, now));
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
                      : words.some((w) => w.waiting === true)
                        ? "The rest wait for a day's list."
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
    const useIt = useAtomValue(studyUseItAtom);
    const dailyFirst = useAtomValue(studyDailyFirstAtom);
    const daily = useAtomValue(studyStateAtom)?.daily;
    const failMotion = usePartMotion(springFoldHeight);
    const inputRef = useRef<HTMLTextAreaElement>(null);
    // Learn them opens on the day's words (wavesrv's list, as Today draws it); every other way in has the plain order
    const first = useMemo(() => (dailyFirst ? dailyWords(daily).map((w) => w.word) : null), [dailyFirst, daily]);
    // the card whose use-it step is open stays on top, graded or not due any more, until the step closes
    const queue = useMemo(
        () => reviewQueue(words, now, only, new Set(done), useIt?.word ?? null, first),
        [words, now, only, done, useIt?.word, first]
    );
    const card = queue[0] ?? null;
    const step = useIt != null && card != null && card.word.toLowerCase() === useIt.word.toLowerCase() ? useIt : null;
    const revealed = card != null && revealedWord === card.word;
    const viWord = useAtomValue(studyViShownAtom);
    const setViWord = useSetAtom(studyViShownAtom);
    const viOpen = card != null && viShown(viWord, card.word);
    // the Vietnamese is out only while an answer shows: a card that comes back face down starts hidden again (the card
    // after it is another word, so it starts hidden by itself)
    const answerShowing = revealed || step != null;
    useEffect(() => {
        if (!answerShowing && viWord != null) {
            setViWord(null);
        }
    }, [answerShowing, viWord, setViWord]);
    // the keys are built once; what they act on is read from here at the press
    const live = useRef({ card, revealed, busy, step, viOpen });
    live.current = { card, revealed, busy, step, viOpen };
    const bindings = useMemo(
        () =>
            buildStudyBindings({
                reveal: () => {
                    const { card: c, revealed: r, step: s } = live.current;
                    if (s != null) {
                        // Space outside the box skips the step: the next card
                        closeUseIt();
                        return true;
                    }
                    if (c == null || r) {
                        return false;
                    }
                    revealAnswer(c.word);
                    return true;
                },
                grade: (digit) => {
                    const { card: c, revealed: r, busy: b, step: s } = live.current;
                    if (c == null || !r || b != null || s != null) {
                        return false;
                    }
                    void gradeWord(c.word, gradeChoices(c)[digit - 1].grade);
                    return true;
                },
                write: () => {
                    const { step: s } = live.current;
                    const el = inputRef.current;
                    if (s == null || s.result != null || el == null) {
                        return false;
                    }
                    el.focus();
                    return true;
                },
                // V shows the card's Vietnamese, which the answer keeps back. It passes with no card, with no answer
                // showing, with no Vietnamese to show (the word has none, or it is the hint already) and once it is out.
                vi: () => {
                    const { card: c, revealed: r, step: s, viOpen: open } = live.current;
                    if (c == null || !(r || s != null) || open || cardMeaning(c).vi === "") {
                        return false;
                    }
                    showCardVi(c.word);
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
                    {queue.length - (step != null ? 1 : 0)} left
                </span>
            </div>
            {card != null ? (
                <Card
                    card={card}
                    revealed={revealed}
                    viOpen={viOpen}
                    busy={busy != null}
                    step={step}
                    now={now}
                    inputRef={inputRef}
                />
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
