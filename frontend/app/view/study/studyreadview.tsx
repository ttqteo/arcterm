// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Study surface's Read tab (docs/superpowers/specs/2026-12-13-study-listen-slow-read-design.md, decision 2): one long
// reply of the person's own agents, read one part at a time. The parts above the current one stay in a quieter tone and the
// parts after it are not drawn (a muted line counts them), so the eye cannot run ahead. Past the last part comes the
// summary step: one or two sentences on what it was about, checked by one haiku call (studyreadstore.ts checkStudyRead).
// The result replaces the text; Read it again brings the whole text back with the result kept.
//
// The place in the text, the summary and the check live in atoms (studyreadstore.ts): this surface unmounts on a switch.
// Listen reads the part on show through Study's one player (studylistenstore.ts), which keeps playing when the tab or the
// surface is left (decision 1); only Next and Back, which move the text away from the voice, stop it.

import { MOTION } from "@/app/element/motiontokens";
import { globalStore } from "@/app/store/jotaiStore";
import { buildStudyReadBindings } from "@/app/store/keybindings/bindings";
import { useKeybindings } from "@/app/store/keybindings/store";
import { sentenceAround } from "@/app/view/agents/chatwordadd";
import { MarkdownMessage } from "@/app/view/agents/markdownmessage";
import { cannotSpeak, useSpeechVoices } from "@/app/view/agents/translatespeech";
import { formatChordString } from "@/util/keysym";
import { cn } from "@/util/util";
import { useAtomValue } from "jotai";
import { Square, Volume2 } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useMemo, useRef, type KeyboardEvent, type RefObject } from "react";
import { addStudyWord, checkAddWord } from "./studyaddword";
import { StudyFixList } from "./studyfixlist";
import { speechParts } from "./studylisten";
import { listeningAtom, startListening, stopListening } from "./studylistenstore";
import { aheadLine, blockKind, canCheckRead, gotLine, readHeader, readStage } from "./studyread";
import {
    checkStudyRead,
    loadStudyRead,
    startReadFeed,
    studyReadAgainAtom,
    studyReadAtAtom,
    studyReadAtom,
    studyReadBusyAtom,
    studyReadCheckErrorAtom,
    studyReadDraftAtom,
    studyReadLoadErrorAtom,
} from "./studyreadstore";

export const READ_LINE = "One long reply a day, read to the end";

const PRIMARY =
    "flex h-[28px] shrink-0 cursor-pointer items-center rounded-[8px] border-0 bg-accent px-[12px] text-[12.5px] text-background outline-none hover:bg-accenthover focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 focus-visible:ring-offset-surface aria-disabled:cursor-default aria-disabled:opacity-50 aria-disabled:hover:bg-accent";
const GHOST =
    "flex h-[28px] shrink-0 cursor-pointer items-center gap-[6px] rounded-[8px] border border-edge-mid bg-transparent px-[10px] text-[12.5px] text-secondary outline-none hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-accent aria-disabled:cursor-default aria-disabled:opacity-50 aria-disabled:hover:bg-transparent";
const LINK =
    "cursor-pointer rounded-[4px] border-0 bg-transparent p-0 text-[12px] text-accent outline-none hover:underline focus-visible:ring-2 focus-visible:ring-accent";

// a block or a card that arrives (the next part, the summary box, the result) fades in on the micro tween: it is a swap
// in one place, not a change of shape, so no spring
const FADE = {
    initial: { opacity: 0 },
    animate: { opacity: 1 },
    transition: { duration: MOTION.durMicro, ease: MOTION.easeFluid },
} as const;

// the elements a word's sentence is read in: the paragraph, list item, heading, quote or cell it sits in
const SENTENCE_BLOCKS = "p,li,blockquote,h1,h2,h3,h4,h5,h6,td,th,pre";

/** The word the selection holds inside `root` and the sentence around it, or null when the selection is empty or lies
 *  outside the text. The sentence is read in the text of the block the selection starts in, as Chat's Add to words does
 *  (chatquotemenu.tsx), and the selection may run on into another block. */
function pickedWord(root: HTMLElement): { word: string; sentence: string } | null {
    const sel = window.getSelection();
    if (sel == null || sel.isCollapsed || sel.rangeCount === 0) {
        return null;
    }
    const range = sel.getRangeAt(0);
    if (!root.contains(range.commonAncestorContainer)) {
        return null;
    }
    const word = sel.toString();
    if (word.trim() === "") {
        return null;
    }
    const node = range.startContainer;
    const from = node instanceof Element ? node : node.parentElement;
    // the text means the parts drawn on the page: a selection starting in the header or in a result is not a word of it
    const part = from?.closest<HTMLElement>("[data-study-read-block]") ?? null;
    if (part == null || !root.contains(part)) {
        return null;
    }
    const near = from?.closest<HTMLElement>(SENTENCE_BLOCKS);
    const block = near != null && part.contains(near) ? near : part;
    const text = block.textContent ?? "";
    // the offset of a point in the block's text: the length of the text from the block's start up to it
    const offsetOf = (container: Node, at: number) => {
        const r = document.createRange();
        r.selectNodeContents(block);
        r.setEnd(container, at);
        return r.toString().length;
    };
    const start = offsetOf(range.startContainer, range.startOffset);
    const end = block.contains(range.endContainer) ? offsetOf(range.endContainer, range.endOffset) : text.length;
    return { word, sentence: sentenceAround(text, start, end) };
}

export function StudyReadView() {
    useEffect(() => startReadFeed(), []);
    const read = useAtomValue(studyReadAtom);
    const loadError = useAtomValue(studyReadLoadErrorAtom);
    const ats = useAtomValue(studyReadAtAtom);
    const agains = useAtomValue(studyReadAgainAtom);
    const listening = useAtomValue(listeningAtom);
    const voices = useSpeechVoices();
    const date = read?.date ?? "";
    const owner = `read:${date}`;
    const blocks = read?.blocks ?? [];
    const again = agains[date] === true;
    const stage = readStage(read, ats[date] ?? 0, again);
    const reading = stage.kind === "reading" ? stage : null;
    // Read it again shows the whole text: the place is one past the last part
    const whole = reading != null && reading.at >= blocks.length;
    const current = reading != null && !whole ? reading.at : null;
    const playing = listening?.owner === owner;
    const silent = cannotSpeak(voices, "en");
    const speakable = current != null && blockKind(blocks[current]) === "text";
    const root = useRef<HTMLDivElement>(null);
    const currentRef = useRef<HTMLDivElement>(null);
    const boxRef = useRef<HTMLTextAreaElement>(null);

    // the keys are built once; what they act on is read at the press, the place from its atoms (two presses before a render
    // each move one part, not both from the same one) and the voice from here
    const silentNow = useRef(silent);
    silentNow.current = silent;
    const here = (): { read: StudyRead; owner: string; current: number | null; summary: boolean } | null => {
        const r = globalStore.get(studyReadAtom);
        if (r == null) {
            return null;
        }
        const s = readStage(
            r,
            globalStore.get(studyReadAtAtom)[r.date] ?? 0,
            globalStore.get(studyReadAgainAtom)[r.date] === true
        );
        const at = s.kind === "reading" && s.at < (r.blocks?.length ?? 0) ? s.at : null;
        return { read: r, owner: `read:${r.date}`, current: at, summary: s.kind === "summary" };
    };
    const goTo = (h: { read: StudyRead; owner: string }, to: number) => {
        // the voice is on the part being left
        stopListening(h.owner);
        globalStore.set(studyReadAtAtom, (m) => ({ ...m, [h.read.date]: to }));
    };
    const next = (): boolean => {
        const h = here();
        if (h?.current == null) {
            return false;
        }
        goTo(h, h.current + 1);
        return true;
    };
    const back = (): boolean => {
        const h = here();
        if (h == null) {
            return false;
        }
        if (h.current != null && h.current > 0) {
            goTo(h, h.current - 1);
            return true;
        }
        const n = h.read.blocks?.length ?? 0;
        if (h.summary && n > 0) {
            goTo(h, n - 1);
            return true;
        }
        return false;
    };
    const listen = (): boolean => {
        const h = here();
        const part = h?.current != null ? (h.read.blocks?.[h.current] ?? "") : "";
        if (h?.current == null || silentNow.current != null || blockKind(part) !== "text") {
            return false;
        }
        if (globalStore.get(listeningAtom)?.owner === h.owner) {
            stopListening(h.owner);
            return true;
        }
        // the rendered text of the part on show (a link is its text, an image none), not its Markdown
        const el = currentRef.current?.querySelector<HTMLElement>("[data-study-read-block]");
        const text = el?.innerText.trim() ? el.innerText : part;
        startListening(h.owner, speechParts([{ kind: "text", text }]), () => {});
        return true;
    };
    const addWord = (): boolean => {
        if (root.current == null) {
            return false;
        }
        const picked = pickedWord(root.current);
        if (picked == null) {
            return false;
        }
        // a selection that is no word or short phrase is refused with a toast and keeps its selection, to be shortened
        const taken = checkAddWord(picked.word).error === "";
        void addStudyWord({ word: picked.word, sentence: picked.sentence, source: "read" });
        if (taken) {
            window.getSelection()?.removeAllRanges();
        }
        return true;
    };
    const bindings = useMemo(() => buildStudyReadBindings({ next, back, listen, addWord }), []);
    useKeybindings(bindings);

    // the part that comes on show is brought into view; the summary step takes the typing
    const place = current ?? (stage.kind === "summary" ? blocks.length : -1);
    useEffect(() => {
        if (stage.kind === "summary") {
            const id = requestAnimationFrame(() => boxRef.current?.focus());
            return () => cancelAnimationFrame(id);
        }
        currentRef.current?.scrollIntoView({ block: "nearest" });
    }, [place, stage.kind]);

    if (read == null) {
        // a read that failed with nothing yet on screen says so and offers the retry
        return loadError != null ? (
            <div
                data-study-read-failed
                role="alert"
                className="flex flex-col items-start gap-[8px] text-[12.5px] text-muted"
            >
                <span className="break-words">Could not get today's read: {loadError}.</span>
                <button type="button" data-study-read-retry onClick={() => void loadStudyRead()} className={LINK}>
                    Try again
                </button>
            </div>
        ) : (
            <div data-study-read-loading className="text-[12.5px] text-muted">
                Getting today's read…
            </div>
        );
    }
    if (stage.kind === "none") {
        return (
            <div data-study-read-none className="text-[12.5px] text-muted">
                Nothing to read yet. A long English reply from your agents becomes your next read.
            </div>
        );
    }
    const header = readHeader(read, read.date);
    const checked = read.done === true;
    return (
        // the first read, or the one that replaces "Getting today's read…", fades in: a swap in one place, not a change of shape
        <motion.div
            ref={root}
            {...FADE}
            data-study-read
            data-stage={stage.kind}
            data-again={whole && checked ? "true" : undefined}
            className="mx-auto flex w-full min-w-0 max-w-[640px] flex-col gap-[18px] pb-[24px]"
        >
            <div className="flex min-w-0 flex-col gap-[2px]">
                <div data-study-read-title className="break-words text-[13px] font-medium text-secondary">
                    {header.title}
                </div>
                <div data-study-read-meta className="text-[12px] text-muted">
                    {header.meta}
                </div>
            </div>
            {stage.kind === "result" ? (
                <motion.div key="result" {...FADE}>
                    <Result
                        read={read}
                        onAgain={() => globalStore.set(studyReadAgainAtom, (m) => ({ ...m, [date]: true }))}
                    />
                </motion.div>
            ) : null}
            {whole && checked ? (
                // Read it again: the result stays where it was, the whole text is drawn under it
                <motion.div key="kept" {...FADE}>
                    <Result read={read} onAgain={null} />
                </motion.div>
            ) : null}
            {reading != null ? (
                <div className="flex flex-col gap-[14px]">
                    {blocks.map((b, i) => {
                        if (!whole && i > reading.at) {
                            return null;
                        }
                        const state = whole ? "all" : i < reading.at ? "done" : "current";
                        const text = (
                            <div
                                data-study-read-block={i}
                                data-state={state}
                                className={cn(
                                    "border-l-2 pl-[12px] text-[15px] leading-[1.7]",
                                    state === "current" ? "border-accent" : "border-transparent",
                                    state === "done" ? "text-secondary" : "text-primary"
                                )}
                            >
                                <MarkdownMessage text={b} />
                            </div>
                        );
                        return state === "current" ? (
                            <motion.div key={i} ref={currentRef} {...FADE} className="flex flex-col gap-[14px]">
                                {text}
                                <div className="flex flex-wrap items-center gap-[8px] pl-[14px]">
                                    <button
                                        type="button"
                                        data-study-read-next
                                        title="Next (Enter, Space or J)"
                                        onClick={next}
                                        className={PRIMARY}
                                    >
                                        Next
                                    </button>
                                    <button
                                        type="button"
                                        data-study-read-back
                                        aria-disabled={reading.at === 0}
                                        title="Back (K)"
                                        onClick={back}
                                        className={GHOST}
                                    >
                                        Back
                                    </button>
                                    <button
                                        type="button"
                                        data-study-read-listen
                                        aria-pressed={playing}
                                        aria-disabled={silent != null || !speakable}
                                        title={
                                            silent ??
                                            (speakable
                                                ? "Read this part aloud (L)"
                                                : "Nothing in this part to read aloud")
                                        }
                                        onClick={listen}
                                        className={GHOST}
                                    >
                                        {playing ? (
                                            <Square size={12} strokeWidth={2} aria-hidden />
                                        ) : (
                                            <Volume2 size={12} strokeWidth={2} aria-hidden />
                                        )}
                                        {playing ? "Stop" : "Listen"}
                                    </button>
                                </div>
                            </motion.div>
                        ) : (
                            <div key={i}>{text}</div>
                        );
                    })}
                    {reading.ahead > 0 ? (
                        <div data-study-read-ahead className="pl-[14px] text-[12px] text-muted">
                            {aheadLine(reading.ahead)}
                        </div>
                    ) : null}
                </div>
            ) : null}
            {stage.kind === "summary" || (whole && checked) ? (
                <motion.div key="summary" {...FADE}>
                    <Summary date={date} boxRef={boxRef} back={stage.kind === "summary" ? back : null} />
                </motion.div>
            ) : null}
        </motion.div>
    );
}

// The summary step: one or two sentences on what the text was about, and Check. Ctrl+Enter (⌘+Enter on a Mac) checks from
// the box, as Today's answer box does. Under 3 words Check stays off with no line; over 60 it says why.
function Summary({
    date,
    boxRef,
    back,
}: {
    date: string;
    boxRef: RefObject<HTMLTextAreaElement | null>;
    back: (() => boolean) | null;
}) {
    const drafts = useAtomValue(studyReadDraftAtom);
    const busyDate = useAtomValue(studyReadBusyAtom);
    const error = useAtomValue(studyReadCheckErrorAtom);
    const draft = drafts[date] ?? "";
    const busy = busyDate != null;
    const checking = busyDate === date;
    const { ok, why } = canCheckRead(draft);
    const ready = ok && !busy;
    const check = () => {
        if (ready) {
            void checkStudyRead(date, draft.trim());
        }
    };
    const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
        if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            check();
        }
    };
    return (
        <div data-study-read-summary className="flex flex-col gap-[8px]">
            <label className="flex flex-col gap-[8px] text-[14px] leading-[1.45] text-primary">
                In one or two sentences: what was this about?
                <textarea
                    ref={boxRef}
                    data-study-read-answer
                    rows={4}
                    value={draft}
                    disabled={checking}
                    onChange={(e) => globalStore.set(studyReadDraftAtom, (m) => ({ ...m, [date]: e.target.value }))}
                    onKeyDown={onKeyDown}
                    className="box-border block w-full resize-none rounded-[10px] border border-edge-mid bg-surface-raised px-[10px] py-[8px] text-[13px] leading-[1.5] text-primary outline-none [scrollbar-width:thin] placeholder:text-muted focus-visible:border-accent/60 disabled:cursor-default disabled:opacity-60"
                />
            </label>
            {/* the slot is held, so Check does not jump when the 61st word brings the line */}
            <div className="min-h-[16px]">
                {why != null ? (
                    <motion.div
                        key="refusal"
                        {...FADE}
                        data-study-read-refusal
                        role="alert"
                        className="text-[11.5px] leading-[16px] text-warning"
                    >
                        {why}
                    </motion.div>
                ) : null}
            </div>
            {error != null && !checking ? (
                <motion.div
                    key="error"
                    {...FADE}
                    data-study-read-error
                    role="alert"
                    title={error}
                    className="rounded-[8px] border border-error/40 bg-error/10 px-[9px] py-[6px] text-[11.5px] leading-[16px] text-error-soft"
                >
                    The check failed. Try again.
                </motion.div>
            ) : null}
            <div className="flex items-center gap-[8px]">
                <button
                    type="button"
                    data-study-read-check
                    aria-disabled={!ready}
                    aria-busy={checking}
                    title={`Check (${formatChordString("Mod:Enter")})`}
                    onClick={check}
                    className={PRIMARY}
                >
                    Check
                </button>
                {back != null ? (
                    <button type="button" data-study-read-back onClick={back} className={GHOST}>
                        Back
                    </button>
                ) : null}
                {checking ? (
                    <span data-study-read-busy className="text-[12.5px] text-muted">
                        Checking…
                    </span>
                ) : null}
            </div>
        </div>
    );
}

// The result of a check: how much of the main point the summary named, the main point, what the summary left out (for
// part and none) and the fixes to its English. Read it again shows the text once more; the result is kept while it does.
function Result({ read, onAgain }: { read: StudyRead; onAgain: (() => void) | null }) {
    return (
        <div data-study-read-result data-got={read.got} className="flex flex-col gap-[10px]">
            <div className="text-[15px] font-medium text-primary">{gotLine(read.got ?? "")}</div>
            <div className="flex flex-col gap-[2px] text-[13px] leading-[1.5]">
                <span className="text-[11px] text-muted">The main point:</span>
                <span data-study-read-main className="break-words text-primary">
                    {read.main}
                </span>
            </div>
            {read.missed ? (
                <div data-study-read-missed className="break-words text-[12.5px] leading-[1.5] text-secondary">
                    {read.missed}
                </div>
            ) : null}
            <div className="flex flex-col gap-[8px] rounded-[12px] border border-edge-mid p-[10px] text-[12.5px] leading-[1.5]">
                <StudyFixList fixes={read.fixes ?? []} />
            </div>
            {onAgain != null ? (
                <button type="button" data-study-read-again onClick={onAgain} className={cn(GHOST, "self-start")}>
                    Read it again
                </button>
            ) : null}
        </div>
    );
}
