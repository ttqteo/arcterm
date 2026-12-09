// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Study tab's Today sub-tab (board Study.dc.html): the nudge to turn English only back on, the day's three steps, the
// question being asked with its box and Check, and after a check the fixes, the shorter version to read aloud and Next.
// The rules (which item is current, what the summary says) are studytoday.ts; the reads and the Check call are
// studyrailstore.ts.

import { MOTION } from "@/app/element/motiontokens";
import { globalStore } from "@/app/store/jotaiStore";
import { cannotSpeak, speak, stopSpeaking, useSpeechVoices } from "@/app/view/agents/translatespeech";
import { formatChordString } from "@/util/keysym";
import { cn } from "@/util/util";
import { useAtomValue } from "jotai";
import { Check, Volume2 } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, type KeyboardEvent } from "react";
import {
    checkStudyToday,
    leaveCheckedItem,
    pickStudyNotesDir,
    startTodayFeed,
    studyTodayAtom,
    studyTodayBusyAtom,
    studyTodayDraftsAtom,
    studyTodayErrorAtom,
    studyTodayPickAtom,
} from "./studyrailstore";
import { setEnglishOnly, snoozeStudyNudge, studyStateAtom } from "./studystore";
import { canCheck, doneSummary, draftKey, nextButtonLabel, nudgeLine, steps, todayView, type Step } from "./studytoday";

const PRIMARY =
    "flex h-[28px] shrink-0 cursor-pointer items-center rounded-[8px] border-0 bg-accent px-[12px] text-[12.5px] text-background outline-none hover:bg-accenthover focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 focus-visible:ring-offset-surface aria-disabled:cursor-default aria-disabled:opacity-50 aria-disabled:hover:bg-accent";
const GHOST =
    "flex h-[26px] shrink-0 cursor-pointer items-center gap-[6px] rounded-full border border-edge-mid bg-transparent px-[10px] text-[12px] text-secondary outline-none hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-accent aria-disabled:cursor-default aria-disabled:opacity-50 aria-disabled:hover:bg-transparent";
const LABEL = "text-[11px] text-muted";

// a block that arrives (the first read, a result in place of the box) fades in on the micro tween: it is a swap in one
// place, not a change of shape, so no spring
const FADE = {
    initial: { opacity: 0 },
    animate: { opacity: 1 },
    transition: { duration: MOTION.durMicro, ease: MOTION.easeFluid },
} as const;

export function StudyTodayView() {
    useEffect(() => startTodayFeed(), []);
    const today = useAtomValue(studyTodayAtom);
    const state = useAtomValue(studyStateAtom);
    const pick = useAtomValue(studyTodayPickAtom);
    const items = today?.items ?? [];
    const view = todayView(items, today != null && pick?.date === today.date ? pick.index : null);
    const notesDir = today?.notesdir || state?.notesdir || "";
    return (
        <div data-study-today className="flex flex-col gap-[14px]">
            {state?.nudge ? <Nudge offDays={state.offdays} /> : null}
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
            {today != null && notesDir === "" ? (
                <button
                    type="button"
                    data-study-pick-notes
                    onClick={() => void pickStudyNotesDir()}
                    title="Questions for the STAR and technical items come from the notes in this folder"
                    className="cursor-pointer self-start rounded-[4px] border-0 bg-transparent p-0 text-[12px] text-accent outline-none hover:underline focus-visible:ring-2 focus-visible:ring-accent"
                >
                    Pick your interview notes folder
                </button>
            ) : null}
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
                {fixes.length > 0 ? (
                    <div data-study-fixes className="flex flex-col gap-[2px]">
                        <span className={LABEL}>Fix</span>
                        {fixes.map((f, i) => (
                            <div key={`${f.wrong}>${f.right}:${i}`} data-study-fix className="break-words">
                                <span data-study-wrong className="text-error line-through">
                                    {f.wrong}
                                </span>{" "}
                                <span aria-hidden className="text-muted">
                                    →
                                </span>{" "}
                                <span data-study-right className="text-success">
                                    {f.right}
                                </span>
                                {f.why ? (
                                    <span data-study-why className="text-secondary">
                                        {" "}
                                        · {f.why}
                                    </span>
                                ) : null}
                            </div>
                        ))}
                    </div>
                ) : (
                    <div data-study-nofix className="text-secondary">
                        Nothing to fix.
                    </div>
                )}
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
