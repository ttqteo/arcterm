// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Study tab's Notebook sub-tab (board Study.dc.html): the review button, the newest words with the sentence each came
// from, and the mistakes the person keeps making. The Study surface's Words tab holds the whole notebook and the cards;
// this is the rail's window on it. What each row says is studytoday.ts.

import { MOTION } from "@/app/element/motiontokens";
import type { AgentsViewModel } from "@/app/view/agents/agents";
import { openAddress } from "@/app/view/jarvis/openref";
import { cn } from "@/util/util";
import { useAtomValue } from "jotai";
import { motion } from "motion/react";
import { useEffect } from "react";
import { startWordsFeed, studyWordsAtom } from "./studyrailstore";
import { studyStateAtom } from "./studystore";
import { mistakeLabel } from "./studytips";
import { lookedUp, notebookEmptyLine, notebookRows, repeatedMistakes, reviewLabel, wordMeta } from "./studytoday";

// the rail's window: past this the notebook is read on the Study surface
const WORD_ROWS = 20;
const MISTAKE_ROWS = 5;

const HEAD = "text-[11.5px] text-muted";

export function StudyNotebookView({ model }: { model: AgentsViewModel }) {
    useEffect(() => startWordsFeed(), []);
    const notebook = useAtomValue(studyWordsAtom);
    const state = useAtomValue(studyStateAtom);
    const openWords = () => void openAddress(model, "study:words");
    if (notebook == null) {
        return (
            <div data-study-loading className="text-[12px] text-muted">
                Reading your notebook…
            </div>
        );
    }
    const { rows, more } = notebookRows(notebook.words, WORD_ROWS);
    const repeats = repeatedMistakes(notebook.mistakes, MISTAKE_ROWS);
    if (notebook.words.length === 0 && repeats.length === 0) {
        return (
            <div data-study-notebook-empty className="text-[13px] leading-[1.5] text-muted">
                {notebookEmptyLine(state?.englishonly === true)}
            </div>
        );
    }
    const review = reviewLabel(state?.due ?? 0);
    return (
        <motion.div
            data-study-notebook
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: MOTION.durMicro, ease: MOTION.easeFluid }}
            className="flex flex-col gap-[16px]"
        >
            {notebook.words.length > 0 ? (
                <button
                    type="button"
                    data-study-review
                    data-study-due={state?.due ?? 0}
                    title="Open the notebook's cards on the Study surface"
                    onClick={openWords}
                    className={cn(
                        "flex h-[32px] w-full cursor-pointer items-center justify-center rounded-[8px] text-[12.5px] outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 focus-visible:ring-offset-surface",
                        review.due
                            ? "border-0 bg-accent text-background hover:bg-accenthover"
                            : "border border-edge-mid bg-transparent text-secondary hover:bg-surface-hover"
                    )}
                >
                    {review.text}
                </button>
            ) : null}
            {rows.length > 0 ? (
                <section data-study-words className="flex flex-col gap-[10px]" aria-label="Words">
                    <div className={HEAD}>Words</div>
                    <ul className="m-0 flex list-none flex-col gap-[10px] p-0">
                        {rows.map((w) => {
                            const meta = wordMeta(w);
                            return (
                                <li key={w.word} data-study-word={w.word} className="flex flex-col gap-[2px]">
                                    <div className="break-words text-[13px]">
                                        <span className="text-primary">{w.word}</span>
                                        {meta !== "" ? <span className="text-muted"> {meta}</span> : null}
                                        {lookedUp(w) ? (
                                            <span data-study-looked-up className="text-[11px] text-muted">
                                                {" "}
                                                · you looked up
                                            </span>
                                        ) : null}
                                    </div>
                                    {w.sentence ? (
                                        <div className="break-words text-[12px] italic leading-[1.45] text-secondary">
                                            "{w.sentence}"
                                        </div>
                                    ) : null}
                                </li>
                            );
                        })}
                    </ul>
                    {more > 0 ? (
                        <button
                            type="button"
                            data-study-all
                            onClick={openWords}
                            className="cursor-pointer self-start rounded-[4px] border-0 bg-transparent p-0 text-[12px] text-accent outline-none hover:underline focus-visible:ring-2 focus-visible:ring-accent"
                        >
                            {more} more on the Study surface
                        </button>
                    ) : null}
                </section>
            ) : null}
            {repeats.length > 0 ? (
                <section data-study-mistakes className="flex flex-col gap-[8px]" aria-label="Mistakes you repeat">
                    <div className={HEAD}>Mistakes you repeat</div>
                    <ul className="m-0 flex list-none flex-col gap-[8px] p-0">
                        {repeats.map((m) => (
                            <li
                                key={m.kind}
                                data-study-mistake={m.kind}
                                className="flex justify-between gap-[8px] text-[12.5px]"
                            >
                                <span className="min-w-0 break-words text-secondary">
                                    {mistakeLabel(m.kind)}
                                    {m.example ? (
                                        <span className="block text-[11.5px] text-muted">{m.example}</span>
                                    ) : null}
                                </span>
                                <span className="shrink-0 tabular-nums text-muted">{m.total}×</span>
                            </li>
                        ))}
                    </ul>
                </section>
            ) : null}
        </motion.div>
    );
}
