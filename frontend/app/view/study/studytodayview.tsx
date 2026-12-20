// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Study tab's Today sub-tab (board Study.dc.html): the nudge to turn English only back on, the tip of the day, the
// day's three steps, the question being asked with its box and Check, and after a check the fixes, the shorter version to
// read aloud and Next; then the day's ten new words and the English hours (docs/superpowers/specs/2026-12-09-study-tips-design.md,
// decisions 11, 14 and 20). The rules (which item is current, what the summary says, how the hours read) are studytoday.ts;
// the reads, the Check call and the hours write are studyrailstore.ts.

import { MOTION } from "@/app/element/motiontokens";
import { globalStore } from "@/app/store/jotaiStore";
import type { AgentsViewModel } from "@/app/view/agents/agents";
import { cannotSpeak, speak, stopSpeaking, useSpeechVoices } from "@/app/view/agents/translatespeech";
import { openAddress, openTarget } from "@/app/view/jarvis/openref";
import { formatChordString } from "@/util/keysym";
import { cn } from "@/util/util";
import { useAtomValue } from "jotai";
import { Check, Volume2 } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useState, type KeyboardEvent } from "react";
import { StudyFixList } from "./studyfixlist";
import {
    checkStudyToday,
    leaveCheckedItem,
    pickStudyNotesDir,
    saveStudyHours,
    startTodayFeed,
    startWordsFeed,
    studyTodayAtom,
    studyTodayBusyAtom,
    studyTodayDraftsAtom,
    studyTodayErrorAtom,
    studyTodayPickAtom,
    studyWordsAtom,
} from "./studyrailstore";
import { startReadFeed, studyReadAtom } from "./studyreadstore";
import { StudyReportCard } from "./studyreportcard";
import { setEnglishOnly, snoozeStudyNudge, studyStateAtom } from "./studystore";
import { dailyTip, type Tip } from "./studytips";
import {
    canCheck,
    dailyHeading,
    dailyMeaning,
    dailyWords,
    dayOptions,
    doneSummary,
    draftKey,
    hoursLabel,
    hoursValid,
    hoursValue,
    nextButtonLabel,
    nudgeLine,
    parseHours,
    readCard,
    steps,
    timeLabel,
    timeOptions,
    todayView,
    type DailyRow,
    type Step,
} from "./studytoday";

const PRIMARY =
    "flex h-[28px] shrink-0 cursor-pointer items-center rounded-[8px] border-0 bg-accent px-[12px] text-[12.5px] text-background outline-none hover:bg-accenthover focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 focus-visible:ring-offset-surface aria-disabled:cursor-default aria-disabled:opacity-50 aria-disabled:hover:bg-accent";
const GHOST =
    "flex h-[26px] shrink-0 cursor-pointer items-center gap-[6px] rounded-full border border-edge-mid bg-transparent px-[10px] text-[12px] text-secondary outline-none hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-accent aria-disabled:cursor-default aria-disabled:opacity-50 aria-disabled:hover:bg-transparent";
const LABEL = "text-[11px] text-muted";
const SELECT =
    "min-w-0 cursor-pointer rounded-[7px] border border-edge-mid bg-surface px-[6px] py-[3px] text-[12px] text-secondary outline-none hover:border-edge-strong focus-visible:ring-2 focus-visible:ring-accent";
const LINK =
    "cursor-pointer rounded-[4px] border-0 bg-transparent p-0 text-[12px] text-accent outline-none hover:underline focus-visible:ring-2 focus-visible:ring-accent";

// a block that arrives (the first read, a result in place of the box) fades in on the micro tween: it is a swap in one
// place, not a change of shape, so no spring
const FADE = {
    initial: { opacity: 0 },
    animate: { opacity: 1 },
    transition: { duration: MOTION.durMicro, ease: MOTION.easeFluid },
} as const;

export function StudyTodayView({ model }: { model: AgentsViewModel }) {
    useEffect(() => startTodayFeed(), []);
    // the tip of the day prefers the kind of slip repeated most this week, which the notebook's mistakes count
    useEffect(() => startWordsFeed(), []);
    const today = useAtomValue(studyTodayAtom);
    const notebook = useAtomValue(studyWordsAtom);
    const state = useAtomValue(studyStateAtom);
    const pick = useAtomValue(studyTodayPickAtom);
    const items = today?.items ?? [];
    const view = todayView(items, today != null && pick?.date === today.date ? pick.index : null);
    const notesDir = today?.notesdir || state?.notesdir || "";
    // drawn once both reads are in, so a tip for the person's own slip does not replace the catalogue's after a frame
    const tip = today != null && notebook != null ? dailyTip(today.date, notebook.mistakes) : null;
    const daily = dailyWords(state?.daily);
    return (
        <div data-study-today className="flex flex-col gap-[14px]">
            {state?.nudge ? <Nudge offDays={state.offdays} /> : null}
            {/* the day's report (studyreportcard.tsx), from 17:30 until the next one */}
            <StudyReportCard report={state?.report} model={model} />
            {tip != null ? (
                <motion.div key={tip.id} {...FADE}>
                    <TipLine
                        tip={tip}
                        onOpen={() => void openTarget(model, { kind: "study", tab: "tips", tip: tip.id })}
                    />
                </motion.div>
            ) : null}
            {today == null ? (
                <div data-study-loading className="text-[12px] text-muted">
                    Reading today's questions…
                </div>
            ) : view.kind === "none" ? (
                <div data-study-none className="text-[12.5px] leading-[1.5] text-muted">
                    No questions for today yet.
                </div>
            ) : view.kind === "done" ? (
                <motion.div key="done" {...FADE}>
                    <DoneBox text={doneSummary(items, today.summary)} />
                </motion.div>
            ) : (
                <>
                    <Steps list={steps(items, view)} />
                    {view.kind === "ask" ? (
                        <motion.div key={`ask${view.index}`} {...FADE}>
                            <Ask date={today.date} index={view.index} item={items[view.index]} />
                        </motion.div>
                    ) : (
                        <motion.div key={`result${view.index}`} {...FADE}>
                            <Result
                                item={items[view.index]}
                                nextLabel={nextButtonLabel(items, view)}
                                summary={view.next == null ? doneSummary(items, today.summary) : null}
                            />
                        </motion.div>
                    )}
                </>
            )}
            <SlowReadCard model={model} />
            {daily.length > 0 ? (
                <motion.div key="daily" {...FADE}>
                    <WordsOfDay
                        rows={daily}
                        onLearn={() => void openTarget(model, { kind: "study", tab: "words", dailyFirst: true })}
                    />
                </motion.div>
            ) : null}
            {today != null && notesDir === "" ? (
                <button
                    type="button"
                    data-study-pick-notes
                    onClick={() => void pickStudyNotesDir()}
                    title="Questions for the STAR and technical items come from the notes in this folder"
                    className={cn(LINK, "self-start")}
                >
                    Pick your interview notes folder
                </button>
            ) : null}
            {state != null ? <EnglishHours hours={state.hours} /> : null}
        </div>
    );
}

// The tip of the day (decision 11): one line above the questions, and a click opens that tip on the Study surface's Tips tab
function TipLine({ tip, onOpen }: { tip: Tip; onOpen: () => void }) {
    return (
        <button
            type="button"
            data-study-tip={tip.id}
            title="Open this tip on the Study surface"
            onClick={onOpen}
            className="group flex w-full cursor-pointer flex-col gap-[2px] rounded-[8px] border-0 bg-transparent p-0 text-left outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 focus-visible:ring-offset-surface"
        >
            <span data-study-tip-title className={LABEL}>
                Tip of the day · {tip.title}
            </span>
            <span
                data-study-tip-text
                className="break-words text-[12.5px] leading-[1.45] text-secondary group-hover:text-primary"
            >
                {tip.summary}
            </span>
        </button>
    );
}

// The slow read (spec 2026-12-13-study-listen-slow-read-design.md, decision 2), between the questions and the words: one
// muted line while the day has no text, a head, a title and Read it while one waits, and once it is checked the result's
// first line with See it. Both buttons open the Read tab. Nothing is drawn until the read has been got, so a card does not
// flash a line it then replaces.
function SlowReadCard({ model }: { model: AgentsViewModel }) {
    useEffect(() => startReadFeed(), []);
    const read = useAtomValue(studyReadAtom);
    // the day the card is on is the read's own: wavesrv names it by the same clock that picked the text
    const card = readCard(read, read?.date ?? "");
    if (card.kind === "hidden") {
        return null;
    }
    const open = () => void openAddress(model, "study:read");
    return (
        <motion.div key={card.kind} {...FADE}>
            <section
                data-study-read-card
                data-kind={card.kind}
                aria-label="Slow read"
                className="flex flex-col gap-[6px]"
            >
                {card.kind === "none" ? (
                    <div className="text-[12.5px] leading-[1.5] text-muted">
                        Slow read: a long English reply from your agents becomes your next read.
                    </div>
                ) : card.kind === "ready" ? (
                    <>
                        <span data-study-read-head className={LABEL}>
                            {card.head}
                        </span>
                        <span data-study-read-title className="break-words text-[12.5px] leading-[1.45] text-secondary">
                            {card.title}
                        </span>
                        <button type="button" data-study-read-open onClick={open} className={cn(PRIMARY, "self-start")}>
                            Read it
                        </button>
                    </>
                ) : (
                    <>
                        <span data-study-read-line className="break-words text-[12.5px] leading-[1.45] text-secondary">
                            {card.line}
                        </span>
                        <button type="button" data-study-read-open onClick={open} className={cn(GHOST, "self-start")}>
                            See it
                        </button>
                    </>
                )}
            </section>
        </motion.div>
    );
}

// The day's ten new words (decision 20), each with its meaning and a check once graded; Learn them opens the Words review
function WordsOfDay({ rows, onLearn }: { rows: DailyRow[]; onLearn: () => void }) {
    const left = rows.some((w) => !w.done);
    return (
        <section data-study-daily aria-label="Words of the day" className="flex flex-col gap-[8px]">
            <div data-study-daily-heading className="text-[11.5px] text-muted">
                {dailyHeading(rows)}
            </div>
            <ul className="m-0 flex list-none flex-col gap-[6px] p-0">
                {rows.map((w) => {
                    // the definition after the word and the Vietnamese small under it; no definition yet, the Vietnamese
                    // after the word as before
                    const meaning = dailyMeaning(w);
                    return (
                        <li
                            key={w.word}
                            data-study-daily-word={w.word}
                            data-study-daily-done={w.done ? "true" : "false"}
                            className="flex items-start gap-[8px] text-[12.5px] leading-[1.4]"
                        >
                            {w.done ? (
                                <Check
                                    size={13}
                                    strokeWidth={2.4}
                                    aria-label="Done"
                                    className="mt-[2px] shrink-0 text-success"
                                />
                            ) : (
                                <span
                                    aria-hidden
                                    className="mt-[2px] box-border h-[13px] w-[13px] shrink-0 rounded-full border-[1.5px] border-edge-strong"
                                />
                            )}
                            <span className={cn("min-w-0 break-words", w.done ? "text-secondary" : "text-primary")}>
                                {w.word}
                                {meaning.main !== "" ? (
                                    <span data-study-daily-meaning className="text-muted">
                                        {" "}
                                        · {meaning.main}
                                    </span>
                                ) : null}
                                {meaning.small !== "" ? (
                                    <span data-study-daily-vi className="block text-[11.5px] leading-[1.4] text-muted">
                                        {meaning.small}
                                    </span>
                                ) : null}
                            </span>
                        </li>
                    );
                })}
            </ul>
            {left ? (
                <button
                    type="button"
                    data-study-learn
                    title="Review the words on the Study surface"
                    onClick={onLearn}
                    className={cn(PRIMARY, "self-start")}
                >
                    Learn them
                </button>
            ) : null}
        </section>
    );
}

// The hours English only turns on and off by itself (decision 14), beside the notes folder: a row, and Change opens the editor
function EnglishHours({ hours }: { hours: string | undefined }) {
    const [editing, setEditing] = useState(false);
    const back = () => {
        setEditing(false);
        // the editor's controls are gone: the keyboard lands on the button that opened it
        requestAnimationFrame(() => document.querySelector<HTMLElement>("[data-study-hours-change]")?.focus());
    };
    return editing ? (
        <motion.div key="hours-editor" {...FADE}>
            <HoursEditor hours={hours} onDone={back} />
        </motion.div>
    ) : (
        <motion.div key="hours-row" {...FADE}>
            <div
                data-study-hours
                title="English only turns on and off by itself on these days and between these times"
                className="flex flex-wrap items-baseline gap-x-[6px] text-[12px]"
            >
                <span className="text-muted">English hours:</span>
                <span data-study-hours-value className="text-secondary">
                    {hoursLabel(hours)}
                </span>
                <span aria-hidden className="text-muted">
                    ·
                </span>
                <button type="button" data-study-hours-change onClick={() => setEditing(true)} className={LINK}>
                    Change
                </button>
            </div>
        </motion.div>
    );
}

function HoursEditor({ hours, onDone }: { hours: string | undefined; onDone: () => void }) {
    // the options come from the setting as it was opened, so one set by hand stays on offer while it is edited
    const [initial] = useState(() => parseHours(hours));
    const [days, setDays] = useState(initial.days);
    const [from, setFrom] = useState(initial.from);
    const [to, setTo] = useState(initial.to);
    const [off, setOff] = useState(initial.off);
    const [saving, setSaving] = useState(false);
    const valid = hoursValid(from, to, off);
    const save = async () => {
        if (!valid || saving) {
            return;
        }
        setSaving(true);
        const saved = await saveStudyHours(hoursValue(days, from, to, off));
        setSaving(false);
        if (saved) {
            onDone();
        }
    };
    const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
        if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            onDone();
        }
    };
    return (
        // data-owns-keys: a letter or an arrow typed in a select is the select's, not a surface's
        <div
            data-study-hours-editor
            data-owns-keys
            role="group"
            aria-label="English hours"
            onKeyDown={onKeyDown}
            className="flex flex-col gap-[8px] rounded-[10px] border border-edge-mid bg-surface-raised p-[10px]"
        >
            <div className="text-[12px] text-secondary">English only turns on and off by itself in these hours.</div>
            <div className={cn("flex flex-col gap-[6px]", off && "opacity-50")}>
                <select
                    data-study-hours-days
                    aria-label="Days"
                    value={days}
                    disabled={off}
                    autoFocus
                    onChange={(e) => setDays(e.target.value)}
                    className={SELECT}
                >
                    {dayOptions(initial.days).map((d) => (
                        <option key={d.id} value={d.id}>
                            {d.label}
                        </option>
                    ))}
                </select>
                <div className="flex items-center gap-[6px]">
                    <select
                        data-study-hours-from
                        aria-label="From"
                        value={from}
                        disabled={off}
                        onChange={(e) => setFrom(Number(e.target.value))}
                        className={cn(SELECT, "flex-1")}
                    >
                        {timeOptions("from", initial.from).map((m) => (
                            <option key={m} value={m}>
                                {timeLabel(m)}
                            </option>
                        ))}
                    </select>
                    <span aria-hidden className="text-muted">
                        –
                    </span>
                    <select
                        data-study-hours-to
                        aria-label="To"
                        value={to}
                        disabled={off}
                        onChange={(e) => setTo(Number(e.target.value))}
                        className={cn(SELECT, "flex-1")}
                    >
                        {timeOptions("to", initial.to).map((m) => (
                            <option key={m} value={m}>
                                {timeLabel(m)}
                            </option>
                        ))}
                    </select>
                </div>
            </div>
            <div className="flex items-center justify-between text-[12px] text-secondary">
                Off
                {/* the switch of the Settings page, drawn here: settingsui builds a table from navrail's items as it loads, and
                    the rail is imported from deeper in the same graph */}
                <button
                    type="button"
                    role="switch"
                    data-study-hours-off
                    aria-checked={off}
                    aria-label="Turn the English hours off"
                    onClick={() => setOff((v) => !v)}
                    className={cn(
                        "relative h-[18px] w-8 shrink-0 cursor-pointer rounded-full border-0 p-0 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent",
                        off ? "bg-accent" : "bg-edge-strong"
                    )}
                >
                    <span
                        aria-hidden
                        className={cn(
                            "absolute top-0.5 h-3.5 w-3.5 rounded-full transition-all",
                            off ? "left-4 bg-background" : "left-0.5 bg-ink-mid"
                        )}
                    />
                </button>
            </div>
            {!valid ? (
                <div data-study-hours-error role="alert" className="text-[11.5px] text-error-soft">
                    The hours have to end after they start.
                </div>
            ) : null}
            <div className="flex gap-[6px]">
                <button
                    type="button"
                    data-study-hours-save
                    aria-disabled={!valid || saving}
                    aria-busy={saving}
                    onClick={() => void save()}
                    className={PRIMARY}
                >
                    {saving ? "Saving…" : "Save"}
                </button>
                <button
                    type="button"
                    data-study-hours-cancel
                    onClick={onDone}
                    className={cn(GHOST, "h-[28px] rounded-[8px]")}
                >
                    Cancel
                </button>
            </div>
        </div>
    );
}

// English only has been off for more than 3 days: the invitation back, and a week's quiet if it is not wanted
function Nudge({ offDays }: { offDays: number }) {
    return (
        <div
            data-study-nudge
            className="flex flex-col gap-[8px] rounded-[10px] border border-edge-mid bg-surface-raised p-[10px]"
        >
            <div className="text-[12.5px] leading-[1.45] text-secondary">
                {nudgeLine(offDays)} A few minutes a day keeps it from slipping.
            </div>
            <div className="flex gap-[6px]">
                <button type="button" data-study-nudge-on onClick={() => void setEnglishOnly(true)} className={PRIMARY}>
                    Turn it back on
                </button>
                <button
                    type="button"
                    data-study-nudge-snooze
                    onClick={() => void snoozeStudyNudge()}
                    className={cn(GHOST, "h-[28px] rounded-[8px]")}
                >
                    Not this week
                </button>
            </div>
        </div>
    );
}

function Steps({ list }: { list: Step[] }) {
    return (
        <ol data-study-steps aria-label="Today's practice" className="m-0 flex list-none flex-col gap-[6px] p-0">
            {list.map((s) => (
                <li
                    key={s.kind}
                    data-study-step={s.kind}
                    data-study-step-state={s.state}
                    aria-current={s.state === "current" ? "step" : undefined}
                    className="flex items-center gap-[8px] text-[12.5px]"
                >
                    {s.state === "done" ? (
                        <Check size={13} strokeWidth={2.4} aria-label="Done" className="shrink-0 text-success" />
                    ) : (
                        <span
                            aria-hidden
                            className={cn(
                                "box-border h-[13px] w-[13px] shrink-0 rounded-full border-[1.5px]",
                                s.state === "current" ? "border-[2px] border-accent" : "border-edge-strong"
                            )}
                        />
                    )}
                    <span
                        className={cn(
                            "min-w-0",
                            s.state === "current"
                                ? "font-medium text-primary"
                                : s.state === "done"
                                  ? "text-secondary"
                                  : "text-muted"
                        )}
                    >
                        {s.label}
                    </span>
                </li>
            ))}
        </ol>
    );
}

function Ask({ date, index, item }: { date: string; index: number; item: StudyTodayItem }) {
    const drafts = useAtomValue(studyTodayDraftsAtom);
    const busy = useAtomValue(studyTodayBusyAtom);
    const error = useAtomValue(studyTodayErrorAtom);
    const key = draftKey(date, index);
    const draft = drafts[key] ?? "";
    const checking = busy === index;
    const ready = canCheck(draft, busy != null);
    const check = () => {
        if (ready) {
            void checkStudyToday(index, draft);
        }
    };
    const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
        if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            check();
        }
    };
    return (
        <div data-study-ask={index} className="flex flex-col gap-[12px]">
            <div className="flex flex-col gap-[4px]">
                <div data-study-question className="break-words text-[14px] leading-[1.45] text-primary">
                    {item.question}
                </div>
                {item.file ? (
                    <div
                        data-study-from
                        title={item.heading ? `${item.file} › ${item.heading}` : item.file}
                        className="truncate text-[11.5px] text-muted"
                    >
                        from {item.file}
                    </div>
                ) : null}
            </div>
            <label className={cn("flex flex-col gap-[6px]", LABEL)}>
                Your answer
                <textarea
                    data-study-answer
                    rows={5}
                    value={draft}
                    disabled={checking}
                    placeholder="Type your answer in English"
                    onChange={(e) => globalStore.set(studyTodayDraftsAtom, (d) => ({ ...d, [key]: e.target.value }))}
                    onKeyDown={onKeyDown}
                    className="box-border block w-full resize-none rounded-[10px] border border-edge-mid bg-surface-raised px-[10px] py-[8px] text-[13px] leading-[1.5] text-primary outline-none [scrollbar-width:thin] placeholder:text-muted focus-visible:border-accent/60 disabled:cursor-default disabled:opacity-60"
                />
            </label>
            {error != null ? (
                <div
                    data-study-error
                    role="alert"
                    title={error}
                    className="rounded-[8px] border border-error/40 bg-error/10 px-[9px] py-[6px] text-[11.5px] leading-[16px] text-error-soft"
                >
                    Could not check your answer. Try again.
                </div>
            ) : null}
            <button
                type="button"
                data-study-check
                aria-disabled={!ready}
                aria-busy={checking}
                title={`Check (${formatChordString("Mod:Enter")})`}
                onClick={check}
                className={cn(PRIMARY, "self-end")}
            >
                {checking ? "Checking…" : "Check"}
            </button>
        </div>
    );
}

function Result({
    item,
    nextLabel,
    summary,
}: {
    item: StudyTodayItem;
    nextLabel: string | null;
    summary: string | null;
}) {
    const fixes = item.fixes ?? [];
    return (
        <div data-study-result className="flex flex-col gap-[10px]">
            {item.answer ? (
                <div
                    data-study-your-answer
                    className="max-w-[92%] self-end break-words rounded-[14px] bg-surface-raised px-[11px] py-[8px] text-[13px] leading-[1.5] text-secondary"
                >
                    {item.answer}
                </div>
            ) : null}
            <div className="flex flex-col gap-[8px] rounded-[12px] border border-edge-mid p-[10px] text-[12.5px] leading-[1.5]">
                <StudyFixList fixes={fixes} />
                {item.readaloud ? (
                    <div data-study-aloud className="flex flex-col gap-[2px]">
                        <span className={LABEL}>Read this aloud</span>
                        <span data-study-aloud-text className="break-words text-primary">
                            "{item.readaloud}"
                        </span>
                    </div>
                ) : null}
                {item.readaloud || nextLabel != null ? (
                    <div className="flex flex-wrap gap-[6px]">
                        {item.readaloud ? <Listen text={item.readaloud} /> : null}
                        {nextLabel != null ? (
                            <button
                                type="button"
                                data-study-next
                                onClick={leaveCheckedItem}
                                className={cn(PRIMARY, "h-[26px] rounded-full px-[10px] text-[12px]")}
                            >
                                {nextLabel}
                            </button>
                        ) : null}
                    </div>
                ) : null}
            </div>
            {summary != null ? <DoneBox text={summary} /> : null}
        </div>
    );
}

// Listen reads the shorter version in the voice Quick translate uses. Not `disabled` when it cannot speak: a disabled
// button shows no tooltip, and the reason is what the person needs
function Listen({ text }: { text: string }) {
    const voices = useSpeechVoices();
    const why = cannotSpeak(voices, "en");
    // leaving the item (Next, another tab) cuts the voice off
    useEffect(() => () => stopSpeaking(), []);
    return (
        <button
            type="button"
            data-study-listen
            aria-disabled={why != null}
            title={why ?? "Read it aloud"}
            onClick={() => {
                if (why == null) {
                    speak(text, "en");
                }
            }}
            className={GHOST}
        >
            <Volume2 size={12} strokeWidth={2} aria-hidden />
            Listen
        </button>
    );
}

function DoneBox({ text }: { text: string | null }) {
    return (
        <div
            data-study-done
            className="rounded-[12px] border border-edge-mid bg-surface-raised p-[14px] text-[13px] leading-[1.5] text-secondary"
        >
            {text ?? "Done for today."} <span className="text-muted">Back tomorrow with three new questions.</span>
        </div>
    );
}
