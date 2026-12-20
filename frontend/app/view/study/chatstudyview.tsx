// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// What English study mode draws in Chat (docs/superpowers/specs/2026-12-09-english-study-mode-design.md, board
// Chat.dc.html items 1-7 and Toggle.dc.html's thin line). Each is a row of its own beside the item it belongs to, as the
// judge's line is (chatjudgeline.tsx), never inside the item's cached element: the toggle line over a message, the
// correction box or the Reading card under a message of yours (right-aligned to its bubble). Listen is the exception: it
// is an icon in the row of buttons under a reply (chatconversation.tsx BubbleCopy, through ChatListenContext). What
// each draws is chatstudy.ts's noteDraw; the notes and the asks are chatstudystore.ts's.
//
// Motion: a row that arrives while Chat is open opens its height on the spring and fades in on the micro ease; one read
// back with the session (a remount, a reopened app) is drawn at once. `Checking your English` and the box that replaces
// it cross-fade, the row's height riding the spring between them (CardSlot), and a note that ends up drawing nothing
// closes the row the same way. Under reduced motion it all mounts at its end state.
// Study tips (docs/superpowers/specs/2026-12-09-study-tips-design.md, decisions 7 and 9) sit in the same rows: a Say row
// under Better, a tip line under a fix (a whole line, or a `tip` chip that unfolds it) and the Reading card's tip. `More`
// opens the Study surface's Tips tab at the tip through the router (openref.ts openTarget); with no cockpit model to land
// with (a Chat with no live agent) there is no `More`.
// Markers for the scenarios: [data-chat-study-mark] (the item it stands over), [data-chat-study-you] with data-state
// (checking, box or reading), [data-chat-study-checking], [data-chat-study-box], [data-chat-study-row] by label,
// [data-chat-study-say] (one phrase), [data-chat-study-fix] with [data-chat-study-tip] (data-mode full or chip, data-tip the
// tip id), [data-chat-study-tip-chip] (aria-expanded), [data-chat-study-tip-text] and [data-chat-study-more] (data-tip),
// [data-chat-study-reading], [data-chat-study-word], [data-chat-study-read-tip] with [data-chat-study-read-sentence] and
// [data-chat-study-bold] and the card's [data-chat-study-fold] (short or vi) with [data-chat-study-fold-text] once open,
// and [data-chat-study-listen] (data-state idle or playing, aria-label Listen or Stop, data-listen-owner its reading's
// owner) in the reply's own row of buttons: Listen reads the reply's text blocks aloud, and the block being read wears
// [data-study-speaking], on the reply as drawn now when Chat draws the conversation over mid-reading.

import { MOTION, springReveal, turnTransition } from "@/app/element/motiontokens";
import { pageHidden } from "@/app/element/pagehidden";
import { usePartMotion } from "@/app/element/springbatch";
import { openTarget } from "@/app/view/jarvis/openref";
import { cn, fireAndForget } from "@/util/util";
import { atom, useAtomValue } from "jotai";
import { Check, ChevronRight, Loader2, Square, Volume2 } from "lucide-react";
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from "motion/react";
import {
    createContext,
    memo,
    useContext,
    useMemo,
    useRef,
    useState,
    type MouseEvent,
    type ReactNode,
    type Ref,
} from "react";
import type { AgentsViewModel } from "../agents/agents";
import { CardSlot, FOCUS_RING } from "../agents/chatbrainstormparts";
import { replyBlocks } from "../agents/chatfocusreadview";
import { cannotSpeak, useSpeechVoices } from "../agents/translatespeech";
import type { BoxRow, FixTip, ReadTipDraw, StudyDraw } from "./chatstudy";
import type { ChatStudyDraw } from "./chatstudystore";
import { speechParts, tintTarget } from "./studylisten";
import { chatListenOnAtom, listeningAtom, REPLY_OWNER, startListening, stopListening } from "./studylistenstore";

// `More` on a tip: Tips, scrolled to and ringed at that tip, through the one router
function openTip(model: AgentsViewModel, tip: string): void {
    fireAndForget(() => openTarget(model, { kind: "study", tab: "tips", tip }));
}

/** how far under its message a row sits, whatever gap the column keeps between its rows */
const UNDER_MESSAGE = 8;

const LABEL = "flex-none pt-px text-[11.5px] text-muted";

/** The toggle line over the message it stands over (`English only on · Easy`), and the rows that go under a message of
 *  yours or a reply, for one item: arrays of rows for chatconversation.tsx to place before and after the item's own. `gap` is
 *  the gap of the column they sit in, which a row takes back to sit where it belongs. `itemKey` is the item's raw key, which
 *  the look-ups and the data attributes keep; `name` is its stableKey, which React names the row by, so it is the same
 *  element across a load in front (a raw key goes to another entry then). */
export function chatStudyBefore(study: ChatStudyDraw | null, itemKey: string, name: string, gap: number): ReactNode[] {
    const mark = study?.marks.get(itemKey);
    return mark == null
        ? []
        : [<StudyMark key={`study-mark:${name}`} itemKey={itemKey} label={mark.label} fresh={mark.fresh} gap={gap} />];
}

export function chatStudyAfter(
    study: ChatStudyDraw | null,
    itemKey: string,
    name: string,
    gap: number,
    model?: AgentsViewModel
): ReactNode[] {
    if (study == null) {
        return [];
    }
    const you = study.you.get(itemKey);
    if (you != null) {
        return [
            <StudyYou
                key={`study-you:${name}`}
                itemKey={itemKey}
                draw={you.draw}
                fresh={you.fresh}
                gap={gap}
                model={model}
            />,
        ];
    }
    return [];
}

/** The replies that get Listen in the row of buttons under them, and the session a reading is kept by; null while the
 *  Chat has no study replies or Settings → Appearance → Chat's Listen switch is off. It reaches the buttons through a
 *  context because an item's element is kept while the item is unchanged. */
export type ChatListen = { session: string; replies: ReadonlyMap<string, unknown> };
export const ChatListenContext = createContext<ChatListen | null>(null);

export function useChatListen(study: ChatStudyDraw | null): ChatListen | null {
    const on = useAtomValue(chatListenOnAtom);
    return useMemo(
        () => (on && study != null && study.reply.size > 0 ? { session: study.session, replies: study.reply } : null),
        [on, study]
    );
}

/** Listen in the row under a reply, when that reply is one of study's */
export function ListenSlot({ itemKey }: { itemKey: string }) {
    const listen = useContext(ChatListenContext);
    if (listen == null || !listen.replies.has(itemKey)) {
        return null;
    }
    return <ListenButton owner={`${REPLY_OWNER}${listen.session}:${itemKey}`} itemKey={itemKey} />;
}

/** One row's shell: it opens under its message on the spring and closes the same way, clipped only while it moves, so a
 *  copy button hanging under the bubble is never cut at rest. `margin` is where it sits relative to the column's gap. */
function StudyShell({
    opens,
    gap,
    margin,
    reduce,
    attrs,
    children,
}: {
    opens: boolean;
    gap: number;
    margin: number;
    reduce: boolean;
    attrs: Record<string, string>;
    children: ReactNode;
}) {
    const present = useIsPresent();
    const [settled, setSettled] = useState(!opens);
    const closed = { opacity: 0, height: 0, marginTop: -gap };
    const spring = reduce
        ? { duration: 0 }
        : {
              height: MOTION.spring,
              marginTop: MOTION.spring,
              opacity: { duration: MOTION.durMicro, ease: MOTION.easeFluid },
          };
    return (
        <motion.div
            initial={opens ? closed : false}
            animate={{ opacity: 1, height: "auto", marginTop: margin, transition: spring }}
            exit={{ ...closed, transition: spring }}
            onAnimationComplete={() => setSettled(true)}
            className={cn("min-w-0", settled && present ? undefined : "overflow-hidden")}
            {...attrs}
        >
            {children}
        </motion.div>
    );
}

/** one state's fade in and out, on the micro ease (at once under reduced motion) */
function stateFade(reduce: boolean) {
    const fade = reduce ? { duration: 0 } : { duration: MOTION.durMicro, ease: MOTION.easeFluid };
    return {
        initial: reduce ? false : { opacity: 0 },
        animate: { opacity: 1, transition: fade },
        exit: { opacity: 0, transition: fade },
    } as const;
}

// the thin line that marks where the toggle went on or off: a rule each side of the words
function StudyMark({ itemKey, label, fresh, gap }: { itemKey: string; label: string; fresh: boolean; gap: number }) {
    const reduce = useReducedMotion();
    return (
        <StudyShell
            opens={fresh && !pageHidden()}
            gap={gap}
            margin={0}
            reduce={!!reduce}
            attrs={{ "data-chat-study-mark": itemKey }}
        >
            <div className="flex items-center gap-[10px] text-[11.5px] text-muted">
                <span className="h-px flex-1 bg-edge-faint" />
                {label}
                <span className="h-px flex-1 bg-edge-faint" />
            </div>
        </StudyShell>
    );
}

// the note under a message of yours: `Checking your English` while it is made, then the box or the Reading card
const StudyYou = memo(function StudyYou({
    itemKey,
    draw,
    fresh,
    gap,
    model,
}: {
    itemKey: string;
    draw: StudyDraw | null;
    fresh: boolean;
    gap: number;
    model?: AgentsViewModel;
}) {
    const reduce = useReducedMotion() ?? false;
    // what `More` does; none without a model to land with
    const onMore = model != null ? (tip: string) => openTip(model, tip) : null;
    // a row that was not there (a note that drew nothing yet) and now is opens as an arriving one does
    const wasAbsent = useRef(false);
    if (draw == null) {
        wasAbsent.current = true;
    }
    return (
        <AnimatePresence>
            {draw != null ? (
                <StudyShell
                    key="row"
                    opens={(fresh || wasAbsent.current) && !pageHidden()}
                    gap={gap}
                    margin={UNDER_MESSAGE - gap}
                    reduce={reduce}
                    attrs={{ "data-chat-study-you": itemKey, "data-state": draw.kind }}
                >
                    <CardSlot swap={draw.kind}>
                        <div className="relative flex flex-col items-end">
                            <AnimatePresence mode="popLayout" initial={false}>
                                {draw.kind === "checking" ? (
                                    <Checking key="checking" reduce={reduce} />
                                ) : draw.kind === "box" ? (
                                    <CorrectionBox key="box" rows={draw.rows} reduce={reduce} onMore={onMore} />
                                ) : (
                                    <ReadingCard key="reading" draw={draw} reduce={reduce} onMore={onMore} />
                                )}
                            </AnimatePresence>
                        </div>
                    </CardSlot>
                </StudyShell>
            ) : null}
        </AnimatePresence>
    );
});

// `ref` is the element AnimatePresence pops out of flow while the state leaves, so it goes on the motion element
function Checking({ reduce, ref }: { reduce: boolean; ref?: Ref<HTMLDivElement> }) {
    const present = useIsPresent();
    return (
        <motion.div
            ref={ref}
            data-chat-study-checking=""
            {...stateFade(reduce)}
            aria-hidden={present ? undefined : true}
            className="flex items-center gap-[6px] pr-1 text-[12px] text-muted"
        >
            <Loader2
                size={12}
                strokeWidth={2}
                aria-hidden
                className="flex-none animate-spin motion-reduce:animate-none"
            />
            Checking your English
        </motion.div>
    );
}

// the frame of the box and the Reading card: right-aligned to the bubble, as wide as the board's 520px allows
const BOX =
    "flex w-[520px] max-w-[75%] flex-col gap-2 rounded-[12px] border border-edge-mid px-3 py-[10px] text-[13px] leading-[1.5]";

/** `More`, the link at the end of a tip's line: Tips at that tip. */
function MoreLink({ tip, onMore }: { tip: string; onMore: (tip: string) => void }) {
    return (
        <button
            type="button"
            data-chat-study-more=""
            data-tip={tip}
            onClick={() => onMore(tip)}
            className={cn(
                "inline-block cursor-pointer rounded-[4px] border-0 bg-transparent p-0 text-[12px] text-accent-soft hover:underline",
                FOCUS_RING
            )}
        >
            More
        </button>
    );
}

// the tip under a fix: the kind and the tip's one sentence as a line of its own, or, once the kind's tip has shown three
// times, the kind with a small `tip` chip that unfolds the same line in place. The unfold is local state, since it is a glance
function FixTipLine({ tip, onMore }: { tip: FixTip; onMore: ((tip: string) => void) | null }) {
    const [open, setOpen] = useState(false);
    const part = usePartMotion(springReveal);
    const kind = <span className="flex-none text-[11.5px] text-muted">{tip.kind}</span>;
    const text = (
        <span data-chat-study-tip-text="" className="min-w-0 text-[12px] leading-[1.5] text-ink-mid">
            {tip.summary}
            {onMore != null ? (
                <>
                    {" "}
                    <MoreLink tip={tip.id} onMore={onMore} />
                </>
            ) : null}
        </span>
    );
    if (!tip.chip) {
        return (
            <div
                data-chat-study-tip=""
                data-mode="full"
                data-tip={tip.id}
                className="mt-[2px] flex flex-wrap items-baseline gap-x-[8px]"
            >
                {kind}
                {text}
            </div>
        );
    }
    return (
        <div data-chat-study-tip="" data-mode="chip" data-tip={tip.id} className="mt-[2px] flex min-w-0 flex-col">
            <div className="flex items-center gap-[8px]">
                {kind}
                <button
                    type="button"
                    data-chat-study-tip-chip=""
                    aria-expanded={open}
                    onClick={() => setOpen(!open)}
                    className={cn(
                        "cursor-pointer rounded-full border px-2 py-px text-[11px] transition-colors duration-[140ms] motion-reduce:transition-none",
                        open
                            ? "border-edge-strong text-secondary"
                            : "border-edge-mid text-muted hover:border-edge-strong hover:text-secondary",
                        FOCUS_RING
                    )}
                >
                    tip
                </button>
            </div>
            <AnimatePresence initial={false}>
                {open ? (
                    <motion.div key="text" {...part} className="overflow-hidden">
                        <div className="pt-[2px]">{text}</div>
                    </motion.div>
                ) : null}
            </AnimatePresence>
        </div>
    );
}

function CorrectionBox({
    rows,
    reduce,
    onMore,
    ref,
}: {
    rows: BoxRow[];
    reduce: boolean;
    onMore: ((tip: string) => void) | null;
    ref?: Ref<HTMLDivElement>;
}) {
    const present = useIsPresent();
    return (
        <motion.div
            ref={ref}
            data-chat-study-box=""
            {...stateFade(reduce)}
            aria-hidden={present ? undefined : true}
            className={cn(BOX, !present && "pointer-events-none")}
        >
            {rows.map((row) => (
                <div key={row.label} data-chat-study-row={row.label} className="flex gap-[10px]">
                    {row.label === "Good" ? (
                        <span className="flex w-[46px] flex-none items-center gap-1 pt-px text-[11.5px] text-success">
                            <Check size={12} strokeWidth={2.4} aria-hidden />
                            Good
                        </span>
                    ) : (
                        <span className={cn(LABEL, "w-[46px]")}>{row.label}</span>
                    )}
                    {row.label === "Fix" ? (
                        <div className="flex min-w-0 flex-1 flex-col gap-[6px]">
                            {row.fixes.map((fix, i) => (
                                <div key={i} data-chat-study-fix="" className="[overflow-wrap:anywhere]">
                                    <span className="text-error line-through">{fix.wrong}</span>{" "}
                                    <span className="text-muted">→</span>{" "}
                                    <span className="text-success">{fix.right}</span>
                                    {fix.why != null ? <div className="text-[12px] text-ink-mid">{fix.why}</div> : null}
                                    {fix.tip != null ? <FixTipLine tip={fix.tip} onMore={onMore} /> : null}
                                </div>
                            ))}
                        </div>
                    ) : row.label === "Say" ? (
                        <div className="flex min-w-0 flex-1 flex-col gap-[2px]">
                            {row.says.map((say, i) => (
                                <div key={i} data-chat-study-say="" className="[overflow-wrap:anywhere]">
                                    <span className="text-secondary">“{say.vi}”</span>{" "}
                                    <span className="text-muted">→</span>{" "}
                                    <span className="text-primary">“{say.en}”</span>
                                </div>
                            ))}
                        </div>
                    ) : (
                        <span
                            className={cn(
                                "min-w-0 flex-1 [overflow-wrap:anywhere]",
                                row.label === "Also" ? "text-secondary" : "text-primary"
                            )}
                        >
                            {row.text}
                        </span>
                    )}
                </div>
            ))}
        </motion.div>
    );
}

// the card under a message that holds a long paste: what you typed around it, corrected; the words the paste taught, which
// the notebook already holds; and the paste's two summaries, folded
function ReadingCard({
    draw,
    reduce,
    onMore,
    ref,
}: {
    draw: Extract<StudyDraw, { kind: "reading" }>;
    reduce: boolean;
    onMore: ((tip: string) => void) | null;
    ref?: Ref<HTMLDivElement>;
}) {
    const present = useIsPresent();
    return (
        <motion.div
            ref={ref}
            data-chat-study-reading=""
            {...stateFade(reduce)}
            aria-hidden={present ? undefined : true}
            className={cn(BOX, !present && "pointer-events-none")}
        >
            {draw.own != null ? (
                <div className="flex gap-[10px]">
                    <span className={cn(LABEL, "w-[56px]")}>Reading</span>
                    <span className="min-w-0 flex-1 text-secondary [overflow-wrap:anywhere]">
                        Your message: <span className="text-primary">{draw.own}</span>
                    </span>
                </div>
            ) : null}
            {draw.words.length > 0 ? (
                <div className="flex gap-[10px]">
                    <span className={cn(LABEL, "w-[56px]")}>Words</span>
                    <span className="flex min-w-0 flex-1 flex-wrap items-center gap-[6px]">
                        {draw.words.map((word) => (
                            <span
                                key={word}
                                data-chat-study-word=""
                                title={word}
                                className="max-w-full truncate rounded-full border border-edge-mid px-2 py-px text-[12px] text-secondary"
                            >
                                {word}
                            </span>
                        ))}
                        <span className="text-[12px] text-muted">added to Notebook</span>
                    </span>
                </div>
            ) : null}
            {draw.tip != null ? <ReadingTip tip={draw.tip} onMore={onMore} /> : null}
            {draw.short != null ? <SummaryFold id="short" label="In short" text={draw.short} /> : null}
            {draw.vi != null ? <SummaryFold id="vi" label="Tóm tắt tiếng Việt" text={draw.vi} /> : null}
        </motion.div>
    );
}

// the Reading card's tip: the tip's one sentence and, for the long-sentence tip, the sentence of the paste it was found in
// with its subject and main verb in bold, so the tip is shown on the text just read
function ReadingTip({ tip, onMore }: { tip: ReadTipDraw; onMore: ((tip: string) => void) | null }) {
    return (
        <div data-chat-study-read-tip="" data-tip={tip.id} className="flex gap-[10px]">
            <span className={cn(LABEL, "w-[56px]")}>Tip</span>
            <div className="flex min-w-0 flex-1 flex-col gap-[4px]">
                <span className="text-[12px] leading-[1.5] text-ink-mid [overflow-wrap:anywhere]">
                    {tip.summary}
                    {onMore != null ? (
                        <>
                            {" "}
                            <MoreLink tip={tip.id} onMore={onMore} />
                        </>
                    ) : null}
                </span>
                {tip.sentence != null ? (
                    <span
                        data-chat-study-read-sentence=""
                        className="border-l-2 border-edge-mid pl-2 text-secondary [overflow-wrap:anywhere]"
                    >
                        {tip.sentence.map((part, i) =>
                            part.bold ? (
                                <strong key={i} data-chat-study-bold="" className="font-semibold text-primary">
                                    {part.text}
                                </strong>
                            ) : (
                                <span key={i}>{part.text}</span>
                            )
                        )}
                    </span>
                ) : null}
            </div>
        </div>
    );
}

// the attribute the block being read wears: tailwindsetup.css tints it
const SPEAKING = "data-study-speaking";

// the reply's item as Chat draws it now: the row with its key in the conversation `button` sits in
function replyItem(button: Element | null, itemKey: string): Element | null {
    return (
        button
            ?.closest("[data-chat-conversation]")
            ?.querySelector(`:scope > [data-chat-item="${CSS.escape(itemKey)}"]`) ?? null
    );
}

/** Listen (a speaker icon) in the row under a reply: reads its text blocks aloud one after another (studylistenstore.ts),
 *  the block being read tinted, and turns to Stop (a square) while this reply is the one being read; the row stays shown
 *  while it reads. One reply reads at a time in the whole app, so the state is the player's (`listeningAtom`), not this
 *  button's: another reply's Listen, or other speech, ends this reading and the button follows. Like Today's Listen it is
 *  aria-disabled rather than disabled when it cannot speak, so its title can say why. */
function ListenButton({ owner, itemKey }: { owner: string; itemKey: string }) {
    // a button re-renders only when its own reading starts or ends, not at every block of a reading
    const playingAtom = useMemo(() => atom((get) => get(listeningAtom)?.owner === owner), [owner]);
    const playing = useAtomValue(playingAtom);
    const reason = cannotSpeak(useSpeechVoices(), "en");
    const onPress = (e: MouseEvent<HTMLButtonElement>) => {
        if (reason != null) {
            return;
        }
        if (playing) {
            stopListening(owner);
            return;
        }
        // the blocks as the page draws them now: the reply's item is the row of the conversation this button is in
        const pressed = e.currentTarget;
        const item = replyItem(pressed, itemKey);
        if (item == null) {
            return;
        }
        const blocks = replyBlocks(item);
        const texts = blocks.map((b) => b.el.innerText);
        // speechParts tags each part with its block's index in this array, which is how the tint finds the element
        const parts = speechParts(blocks.map((b, i) => ({ kind: b.kind, text: texts[i] })));
        // the reply as drawn now, once Chat drew the conversation over mid-reading (a transcript read again, the agent
        // moved to another transcript path): found from the button pressed, or, gone with it, from this reading's button
        // as drawn now
        const refind = () => {
            const button = pressed.isConnected
                ? pressed
                : pressed.ownerDocument.querySelector(
                      `[data-chat-study-listen][data-listen-owner="${CSS.escape(owner)}"]`
                  );
            const now = replyItem(button, itemKey);
            return now != null ? replyBlocks(now).map((b) => b.el) : null;
        };
        let held: readonly HTMLElement[] = blocks.map((b) => b.el);
        let lit: HTMLElement | null = null;
        startListening(owner, parts, (block) => {
            // the tint leaves the block read before, wherever it is now
            lit?.removeAttribute(SPEAKING);
            lit = null;
            if (block == null) {
                return;
            }
            const target = tintTarget(held, block, texts, refind);
            held = target.held;
            lit = target.tint;
            lit?.setAttribute(SPEAKING, "");
        });
    };
    const Icon = playing ? Square : Volume2;
    const label = playing ? "Stop" : "Listen";
    return (
        <button
            type="button"
            data-chat-study-listen=""
            data-listen-owner={owner}
            data-state={playing ? "playing" : "idle"}
            aria-label={label}
            aria-pressed={playing}
            aria-disabled={reason != null}
            title={reason ?? label}
            onClick={onPress}
            className={cn(
                "cursor-pointer rounded p-1 text-[12px] hover:bg-hover hover:text-ink-mid aria-disabled:cursor-default aria-disabled:opacity-40 aria-disabled:hover:bg-transparent aria-disabled:hover:text-muted",
                playing ? "bg-hover text-ink-mid" : "text-muted"
            )}
        >
            <Icon size={12} strokeWidth={2} aria-hidden />
        </button>
    );
}

/** A `›` row of the Reading card that opens in place into its text on the spring; closed by default, and its open state
 *  local, since a fold is a glance. The brainstorm cards' Fold (chatbrainstormparts.tsx) draws a list of ✓ rows, so this
 *  is its twin for a paragraph. */
function SummaryFold({ id, label, text }: { id: string; label: string; text: string }) {
    const [open, setOpen] = useState(false);
    // reduced motion skips the spring: the text is there or gone at once
    const part = usePartMotion(springReveal);
    return (
        <div className="flex min-w-0 flex-col">
            <button
                type="button"
                data-chat-study-fold={id}
                aria-expanded={open}
                onClick={() => setOpen(!open)}
                className={cn(
                    "flex h-[26px] w-fit cursor-pointer items-center gap-[6px] rounded-[4px] border-0 bg-transparent p-0 text-[12.5px] transition-colors duration-[140ms] hover:text-secondary motion-reduce:transition-none",
                    open ? "text-secondary" : "text-muted",
                    FOCUS_RING
                )}
            >
                <ChevronRight
                    size={12}
                    strokeWidth={2}
                    aria-hidden
                    style={turnTransition}
                    className={cn("flex-none transition-transform motion-reduce:transition-none", open && "rotate-90")}
                />
                {label}
            </button>
            <AnimatePresence initial={false}>
                {open ? (
                    <motion.div key="text" {...part} className="overflow-hidden">
                        <div
                            data-chat-study-fold-text={id}
                            className="pb-1 pl-[18px] pt-[2px] text-[13px] leading-[1.55] text-secondary [overflow-wrap:anywhere]"
                        >
                            {text}
                        </div>
                    </motion.div>
                ) : null}
            </AnimatePresence>
        </div>
    );
}
