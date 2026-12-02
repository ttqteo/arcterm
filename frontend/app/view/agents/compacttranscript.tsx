// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// An old transcript read compactly, the way Antigravity shows a past conversation: your message in a box, the agent's
// prose as plain text, one "Worked for 24s" line for everything it did between two pieces of prose, and an
// "N files changed +a −d" bar for what that stretch edited. The grouping is compacttimeline.ts; the pieces that
// are the same as the live feed's (a tool line, a command chip, a compaction marker) are narrationtimeline.tsx's.
// Only the last RENDER_CAP items are in the DOM at first; reaching the top draws that many more, and once all are drawn
// it asks its caller for earlier entries. A reader at the bottom while items are appended is trimmed back to the last
// RENDER_CAP, so a long live session's DOM does not grow without a cap (compactwindow.ts holds the decisions).
// A jump to an item (scrollTo) leaves it just below the pinned prompt's band, not under it.

import { ContextMenuModel } from "@/app/store/contextmenu";
import { composerReveal } from "@/app/element/motiontokens";
import { cn } from "@/util/util";
import { Check, ChevronDown, ChevronRight, Copy, FileDiff, Link } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { burstRenderMode, conversationText, isNearBottom, type AgentEntry, type EditFile } from "./agentsviewmodel";
import { linkAt } from "./chatlink";
import {
    filesChangedLabel,
    groupCompact,
    toolCountLabel,
    workedFor,
    type CompactItem,
    type WorkItem,
} from "./compacttimeline";
import {
    drawnToReach,
    firstDrawn,
    grownDrawn,
    holdingItem,
    itemSpan,
    keyFor,
    topAction,
    trimmedAnchor,
    windowStart,
} from "./compactwindow";
import { splitAttachedImages } from "./launcherimages";
import { MarkdownMessage } from "./markdownmessage";
import {
    CommandChip,
    CompactionDivider,
    InterruptedDivider,
    PromptImages,
    PromptText,
    TaskNotificationRow,
    ToolDetailBody,
    ToolLine,
} from "./narrationtimeline";
import { PinnedPromptBar, scrollParent, usePinnedPrompt } from "./pinnedpromptbar";
import { firstItemBelow, keepTranscriptPlace, transcriptPlace } from "./transcriptplace";

// the top of the list counts as reached this far before it is in view, so the earlier items are drawn (or asked for) by
// the time the reader gets there
const REACH_TOP_PX = 200;

// an item jumped to is left this far below the pinned prompt's band (or the top of the view, with none). The band draws a
// frame after the scroll, and items drawn above the item can take the room it needs, so the place is checked again at
// these many ms and whenever the tree changes, until BAND_WATCH_MS passes or the reader scrolls themselves
const BAND_GAP_PX = 8;
// an item this far above the top of the view still counts as at it (rounding in the scroll that put it there)
const BAND_SLACK_PX = 2;
const BAND_SETTLE_MS = [0, 120, 320];
// the band can draw later than those timers on a long transcript (hundreds of items drawn)
const BAND_WATCH_MS = 1500;
const READER_INPUT = ["wheel", "keydown", "pointerdown"] as const;

/** Keeps the item with this key (its wrapper's data-compact-key) below the band of the pinned prompt: scrolls back until
 *  the item's top is BAND_GAP_PX under the band's bottom, measured from the band's own element. A check that finds it
 *  clear, or lower, does nothing, and neither does one that finds it above the top of the view: the view has moved on
 *  from it. Returns what stops it, which the reader's own wheel, key or click does too. */
function keepBelowBand(root: HTMLElement, scroller: HTMLElement, key: number): () => void {
    const check = () => {
        const el = root.querySelector<HTMLElement>(`:scope > [data-compact-key="${key}"]`);
        if (el == null) {
            return;
        }
        const top = scroller.getBoundingClientRect().top;
        const band = root.querySelector("[data-pinned-prompt] > div")?.getBoundingClientRect().bottom;
        const want = (band != null ? band - top : 0) + BAND_GAP_PX;
        const at = el.getBoundingClientRect().top - top;
        if (at >= -BAND_SLACK_PX && at < want) {
            scroller.scrollTop = Math.max(0, scroller.scrollTop - (want - at));
        }
    };
    const frame = requestAnimationFrame(check);
    const timers = BAND_SETTLE_MS.map((ms) => window.setTimeout(check, ms));
    const watch = new MutationObserver(check);
    watch.observe(root, { childList: true, subtree: true });
    let watchTimer = 0;
    const stop = () => {
        cancelAnimationFrame(frame);
        timers.forEach((t) => window.clearTimeout(t));
        window.clearTimeout(watchTimer);
        watch.disconnect();
        for (const type of READER_INPUT) {
            scroller.removeEventListener(type, stop);
        }
    };
    watchTimer = window.setTimeout(stop, BAND_WATCH_MS);
    for (const type of READER_INPUT) {
        scroller.addEventListener(type, stop, { passive: true });
    }
    check();
    return stop;
}

function Caret({ open }: { open: boolean }) {
    const Icon = open ? ChevronDown : ChevronRight;
    return <Icon size={12} strokeWidth={2.2} aria-hidden className="shrink-0" />;
}

// your message: a box, no label, long ones clamped, with what you pasted under it. `entry` is its entry index, on the
// element holding its text as data-find-entry: what a find in the transcript (sessionfindbar.tsx) paints its matches in
function UserMessage({
    text,
    images,
    entry,
    onContextMenu,
}: {
    text: string;
    images?: string[];
    entry: number;
    onContextMenu: (e: React.MouseEvent) => void;
}) {
    // a launch's attached images ride the prompt as paths; they show as pictures, not as the block that names them
    const said = splitAttachedImages(text);
    return (
        <div
            data-compact-user
            data-user-prompt
            onContextMenu={onContextMenu}
            className="relative mt-4 rounded-[8px] border border-accent/30 bg-accent/10 px-3 py-2"
        >
            {said.text ? (
                <div data-find-entry={entry} className="text-[13px] leading-[1.55] text-primary">
                    <PromptText text={said.text} />
                </div>
            ) : null}
            {images || said.paths.length > 0 ? <PromptImages images={images} paths={said.paths} /> : null}
        </div>
    );
}

// the agent's prose: plain text, with a copy button that shows on hover (the thumbs Antigravity has beside it have
// nothing to send to). `entry`: as UserMessage's
function AssistantMessage({
    text,
    entry,
    onContextMenu,
}: {
    text: string;
    entry: number;
    onContextMenu: (e: React.MouseEvent) => void;
}) {
    const [copied, setCopied] = useState(false);
    useEffect(() => {
        if (!copied) {
            return;
        }
        const t = window.setTimeout(() => setCopied(false), 1500);
        return () => window.clearTimeout(t);
    }, [copied]);
    return (
        <div data-compact-message onContextMenu={onContextMenu} className="group/msg mt-3">
            <div data-find-entry={entry} className="text-[13px] leading-[1.6] text-secondary">
                <MarkdownMessage text={text} />
            </div>
            <button
                type="button"
                aria-label={copied ? "Copied" : "Copy reply"}
                title={copied ? "Copied" : "Copy reply"}
                onClick={() => {
                    void navigator.clipboard.writeText(text);
                    setCopied(true);
                }}
                className="mt-1 flex h-6 w-6 cursor-pointer items-center justify-center rounded-[5px] text-ink-faint opacity-0 transition-opacity hover:bg-surface-hover hover:text-secondary focus-visible:opacity-100 group-hover/msg:opacity-100"
            >
                {copied ? <Check size={13} aria-hidden /> : <Copy size={13} aria-hidden />}
            </button>
        </div>
    );
}

// "Worked for 24s ›": everything the agent did between two pieces of prose, folded; opens to its tool lines
function WorkLine({
    work,
    open,
    closed,
    autoOpen,
    onToggle,
}: {
    work: WorkItem;
    open: boolean;
    // the user folded it while it was the live trailing line
    closed: boolean;
    autoOpen: boolean;
    onToggle: () => void;
}) {
    const mode = burstRenderMode({ userOpened: open, autoOpen, userClosed: closed });
    const shown = mode !== "collapsed";
    const lines = work.actions.map((action, k) => <ToolLine key={work.startIndex + k} action={action} />);
    return (
        <div className="mt-2">
            <button
                type="button"
                data-fold
                aria-expanded={shown}
                onClick={onToggle}
                className="flex cursor-pointer items-center gap-1 rounded-[6px] px-1 py-[3px] text-[12.5px] text-muted hover:text-secondary"
            >
                {workedFor(work.durationMs)}
                <Caret open={shown} />
                <span className="ml-1 text-[11px] tabular-nums text-ink-faint">{toolCountLabel(work.actions.length)}</span>
                {work.failed > 0 ? (
                    <span className="ml-1 text-[11px] tabular-nums text-error">{work.failed} failed</span>
                ) : null}
            </button>
            {/* "reveal" (opened by hand) grows in; "open" (the trailing run of a live session) renders plain so it never strobes */}
            {mode === "reveal" ? (
                <motion.div variants={composerReveal} initial="initial" animate="animate" className="overflow-hidden">
                    {lines}
                </motion.div>
            ) : mode === "open" ? (
                <Fragment>{lines}</Fragment>
            ) : null}
        </div>
    );
}

// "1 file changed +647 −6 ›  [Review]": what a stretch of work edited, opening to the diff; Review goes to the Diff
// surface for the project when the caller knows it
function FilesChangedBar({
    files,
    adds,
    dels,
    onReview,
}: {
    files: EditFile[];
    adds: number;
    dels: number;
    onReview?: () => void;
}) {
    const [open, setOpen] = useState(false);
    return (
        <div data-compact-files className="mt-2 overflow-hidden rounded-[8px] border border-edge-mid bg-surface">
            <div className="flex items-center gap-2 pr-2 hover:bg-surface-hover">
                <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setOpen((v) => !v)}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 px-3 py-[7px] text-left text-[12.5px]"
                >
                    <span className="text-secondary">{filesChangedLabel(files.length)}</span>
                    <span className="font-semibold tabular-nums text-diff-added">+{adds}</span>
                    <span className="font-semibold tabular-nums text-diff-removed">−{dels}</span>
                    <span className="flex text-muted">
                        <Caret open={open} />
                    </span>
                </button>
                {onReview ? (
                    <button
                        type="button"
                        data-compact-review
                        onClick={onReview}
                        className="flex flex-none cursor-pointer items-center gap-[5px] rounded-[6px] border border-edge-mid bg-surface-raised px-[9px] py-[3px] text-[12px] text-secondary hover:border-edge-strong hover:text-primary"
                    >
                        <FileDiff size={12} aria-hidden />
                        Review
                    </button>
                ) : null}
            </div>
            <AnimatePresence initial={false}>
                {open ? (
                    <motion.div
                        key="diff"
                        variants={composerReveal}
                        initial="initial"
                        animate="animate"
                        exit="exit"
                        className="overflow-hidden border-t border-edge-faint bg-surface-code"
                    >
                        <div className="max-h-[360px] overflow-auto">
                            <ToolDetailBody detail={{ kind: "edit", files }} variant="inline" />
                        </div>
                    </motion.div>
                ) : null}
            </AnimatePresence>
        </div>
    );
}

export function CompactTranscript({
    entries,
    active,
    onReview,
    className,
    onReachStart,
    keyOffset = 0,
    scrollTo,
    placeId,
    pinBg = "bg-background",
}: {
    entries: AgentEntry[];
    active?: boolean;
    // opens the changes in the Diff surface; without it the files bar has no Review button
    onReview?: () => void;
    className?: string;
    // every item is drawn and the top of the list is in view: the caller may load earlier entries. Called once per item
    // count, so a caller with nothing earlier to give is not asked again until the items change
    onReachStart?: () => void;
    // how many entries the caller has put in front of the first one it passed at the start: an item's key, and its fold,
    // are its entry index less this, so a load that prepends entries keeps every drawn item mounted and as it was
    keyOffset?: number;
    // on each new nonce, draws back to the item holding entry `index` (an index into `entries`) and scrolls it to the
    // top of the scroll container; an index no item holds does nothing
    scrollTo?: { index: number; nonce: number };
    // keeps where the reader is under this id (transcriptplace.ts) and opens there again: drawn back to that item, at
    // the same depth into it. A caller that sticks to the end checks transcriptPlace first and does not pin over it
    placeId?: string;
    // the scroller's own background, which the pinned prompt's band paints (a dialog's ground is not the page's)
    pinBg?: string;
}) {
    const [opened, setOpened] = useState<Set<number>>(new Set());
    // the live trailing work lines the reader folded by hand
    const [closed, setClosed] = useState<Set<number>>(new Set());
    const items = useMemo(() => groupCompact(entries), [entries]);
    const spans = useMemo(() => items.map((item) => itemSpan(item, keyOffset)), [items, keyOffset]);
    // the drawn window is remembered as the key of its first item (compactwindow.ts), set on the first render with items
    const [anchor, setAnchor] = useState<number | null>(null);
    const first = windowStart(spans, anchor);
    if (spans.length > 0 && anchor !== spans[first].start) {
        setAnchor(spans[first].start);
    }
    const visible = items.slice(first);
    const rootRef = useRef<HTMLDivElement>(null);
    const pinned = usePinnedPrompt(rootRef);
    const prompts = visible.flatMap((item) =>
        item.kind === "user" ? [splitAttachedImages(item.text).text || "Image"] : []
    );
    // usePinnedPrompt counts the prompts in the DOM a frame after the DOM changes, so right after items are drawn in
    // front its index still counts the old ones: the text is looked up in the list the index last changed against
    const [seen, setSeen] = useState({ pinned, prompts });
    if (seen.pinned !== pinned) {
        setSeen({ pinned, prompts });
    }
    const topRef = useRef<HTMLDivElement>(null);
    const live = useRef({ spans, first, onReachStart });
    const reachedAt = useRef<number | null>(null); // the item count onReachStart was last called at
    const heightBeforeGrow = useRef<{ top: number; height: number } | null>(null);
    const wanted = useRef<number | null>(null); // the key of the item scrollTo wants at the top, until it is there
    const wantedOffset = useRef(0); // how far below that item's top the view starts: a restored place's depth into it
    const wantedBelowBand = useRef(false); // the wanted item is a jump's, left below the pinned prompt's band; a restore's is not
    const stopBand = useRef<(() => void) | null>(null); // ends the watch that keeps a jump's item below the band
    const handledNonce = useRef<number | null>(null);
    const placedFor = useRef<string | undefined>(undefined); // the placeId whose kept place was looked up
    // whether the reader follows the end (is at the bottom), which decides if appended items trim the window. A reader
    // who follows lets go only by scrolling up: items appended push the end away without the reader having left it.
    const followsEnd = useRef(true);
    const lastEnd = useRef<number | null>(null); // the key past the last item's entries when the items last changed

    // the top of the list: draw earlier items while some are hidden, ask the caller for earlier ones once all are drawn.
    // Measured, not observed: after a draw-back the sentinel may stay in view and fire nothing new, so this also runs
    // whenever the items change
    const checkTop = useCallback(() => {
        const sentinel = topRef.current?.getBoundingClientRect();
        if (sentinel == null) {
            return;
        }
        const scroller = scrollParent(rootRef.current);
        const viewTop = scroller?.getBoundingClientRect().top ?? 0;
        const viewBottom = scroller?.getBoundingClientRect().bottom ?? window.innerHeight;
        const { spans: now, first: start, onReachStart: reach } = live.current;
        const action = topAction({
            topInView: sentinel.bottom >= viewTop - REACH_TOP_PX && sentinel.top <= viewBottom,
            first: start,
            itemCount: now.length,
            reachedAt: reachedAt.current,
        });
        if (action === "grow") {
            heightBeforeGrow.current = scroller ? { top: scroller.scrollTop, height: scroller.scrollHeight } : null;
            const drawn = grownDrawn(now.length, now.length - start);
            setAnchor(now[firstDrawn(now.length, drawn)].start);
        } else if (action === "reach") {
            reachedAt.current = now.length;
            reach?.();
        }
    }, []);

    useLayoutEffect(() => {
        live.current = { spans, first, onReachStart };
    });
    // items drawn in front push what the reader is looking at down by their height: scroll by it, so it stays put (the
    // browser's own scroll anchoring does not act at scrollTop 0)
    useLayoutEffect(() => {
        const before = heightBeforeGrow.current;
        heightBeforeGrow.current = null;
        const scroller = scrollParent(rootRef.current);
        if (before != null && scroller != null) {
            scroller.scrollTop = before.top + (scroller.scrollHeight - before.height);
        }
    }, [first]);
    useLayoutEffect(() => {
        if (scrollTo != null && handledNonce.current !== scrollTo.nonce) {
            handledNonce.current = scrollTo.nonce;
            const held = holdingItem(spans, keyFor(scrollTo.index, keyOffset));
            wanted.current = held < 0 ? null : spans[held].start;
            wantedOffset.current = 0;
            wantedBelowBand.current = true;
        }
        // opened again: back to where its reader left it, once per id
        if (placeId != null && placedFor.current !== placeId && spans.length > 0) {
            placedFor.current = placeId;
            const place = transcriptPlace(placeId);
            const held = place == null ? -1 : holdingItem(spans, place.key);
            if (held >= 0) {
                wanted.current = spans[held].start;
                wantedOffset.current = place.offset;
                wantedBelowBand.current = false;
            }
        }
        if (wanted.current == null) {
            return;
        }
        const at = holdingItem(spans, wanted.current);
        if (at < 0) {
            wanted.current = null;
            wantedOffset.current = 0;
        } else if (at < first) {
            // hidden: the window counts from the end, so it needs every item from this one on; this runs again once drawn
            setAnchor(spans[firstDrawn(spans.length, drawnToReach(spans.length, at))].start);
        } else {
            const key = wanted.current;
            wanted.current = null;
            const root = rootRef.current;
            const el = root?.querySelectorAll<HTMLElement>(":scope > [data-compact-item]")[at - first];
            const scroller = scrollParent(root);
            if (el != null && scroller != null) {
                scroller.scrollTop +=
                    el.getBoundingClientRect().top - scroller.getBoundingClientRect().top + wantedOffset.current;
                // the jump left the end (or did not): what the next append reads, before the scroll event says so
                followsEnd.current = isNearBottom(scroller);
                // a jump leaves the item just below the pinned prompt's band, which covers the top of the view; a restore
                // keeps the place it saved, band and all
                stopBand.current?.();
                stopBand.current = wantedBelowBand.current && root != null ? keepBelowBand(root, scroller, key) : null;
            }
            wantedOffset.current = 0;
            wantedBelowBand.current = false;
        }
    }, [scrollTo?.nonce, first, placeId, spans.length > 0]);
    // the watch that keeps a jump's item below the band ends with the transcript
    useEffect(() => () => stopBand.current?.(), []);
    // items appended at the end (the last item's keys moved on; a load that puts entries in front leaves them where they
    // were): a reader who follows the end has the window trimmed back to RENDER_CAP items (compactwindow.ts). Not while a
    // jump or a restore is still drawing back, whose window the reader asked for.
    const endKey = spans.length > 0 ? spans[spans.length - 1].end : null;
    useLayoutEffect(() => {
        const appended = lastEnd.current != null && endKey != null && endKey > lastEnd.current;
        lastEnd.current = endKey;
        if (!appended || wanted.current != null) {
            return;
        }
        const next = trimmedAnchor(spans, anchor, followsEnd.current);
        if (next !== anchor) {
            setAnchor(next);
        }
    }, [endKey]);
    // whether the reader follows the end: measured when the transcript opens (its view may start anywhere), then kept as
    // they scroll. Scrolling up lets go; being at the bottom takes hold again; content that grows under a reader who
    // follows does not let go, as the stuck tail of the view that holds it (sticktobottom.tsx) does not
    useEffect(() => {
        const scroller = scrollParent(rootRef.current);
        if (scroller == null) {
            return;
        }
        let lastTop = scroller.scrollTop;
        followsEnd.current = isNearBottom(scroller);
        const onScroll = () => {
            const top = scroller.scrollTop;
            followsEnd.current = isNearBottom(scroller) || (followsEnd.current && top >= lastTop);
            lastTop = top;
        };
        scroller.addEventListener("scroll", onScroll, { passive: true });
        return () => scroller.removeEventListener("scroll", onScroll);
    }, []);
    // keeps where the reader is, at most once a frame while they scroll: the item at the top of the view and how far
    // into it, or nothing once they are at the end. Not while a restore is still drawing back, nor while the view has
    // no size (its surface hidden). Unmounting drops a pending frame: by then the DOM is gone or shows the next id.
    useEffect(() => {
        const root = rootRef.current;
        const scroller = scrollParent(root);
        if (placeId == null || root == null || scroller == null) {
            return;
        }
        let frame = 0;
        const keep = () => {
            frame = 0;
            if (placedFor.current !== placeId || wanted.current != null || scroller.clientHeight === 0) {
                return;
            }
            if (isNearBottom(scroller)) {
                keepTranscriptPlace(placeId, null);
                return;
            }
            const drawn = root.querySelectorAll<HTMLElement>(":scope > [data-compact-item]");
            const viewTop = scroller.getBoundingClientRect().top;
            const at = firstItemBelow(drawn.length, (i) => drawn[i].getBoundingClientRect().bottom, viewTop);
            const span = live.current.spans[live.current.first + at];
            if (at >= drawn.length || span == null) {
                return;
            }
            keepTranscriptPlace(placeId, { key: span.start, offset: viewTop - drawn[at].getBoundingClientRect().top });
        };
        const onScroll = () => {
            if (frame === 0) {
                frame = requestAnimationFrame(keep);
            }
        };
        scroller.addEventListener("scroll", onScroll, { passive: true });
        return () => {
            scroller.removeEventListener("scroll", onScroll);
            cancelAnimationFrame(frame);
        };
    }, [placeId]);
    useEffect(() => {
        checkTop();
    }, [checkTop, first, items.length]);
    useEffect(() => {
        const scroller = scrollParent(rootRef.current);
        scroller?.addEventListener("scroll", checkTop, { passive: true });
        return () => scroller?.removeEventListener("scroll", checkTop);
    }, [checkTop]);

    const copyMenu = (text: string) => (e: React.MouseEvent) => {
        const link = linkAt(e.target);
        ContextMenuModel.getInstance().showContextMenu(
            [
                ...(link != null
                    ? [
                          {
                              label: "Copy link",
                              icon: <Link size={15} />,
                              click: () => void navigator.clipboard.writeText(link),
                          },
                      ]
                    : []),
                { label: "Copy text", icon: <Copy size={15} />, click: () => void navigator.clipboard.writeText(text) },
                {
                    label: "Copy conversation",
                    icon: <Copy size={15} />,
                    click: () => void navigator.clipboard.writeText(conversationText(entries)),
                },
            ],
            e
        );
    };
    // a fold is kept by its key, not its entry index, so it stays with its item when entries are put in front
    const flip = (prev: Set<number>, key: number) => {
        const next = new Set(prev);
        if (!next.delete(key)) {
            next.add(key);
        }
        return next;
    };
    const toggle = (key: number) => setOpened((prev) => flip(prev, key));
    const toggleClosed = (key: number) => setClosed((prev) => flip(prev, key));
    const drawItem = (item: CompactItem, idx: number): ReactNode => {
        switch (item.kind) {
            case "user":
                return (
                    <UserMessage
                        text={item.text}
                        images={item.images}
                        entry={item.index}
                        onContextMenu={copyMenu(item.text)}
                    />
                );
            case "message":
                return <AssistantMessage text={item.text} entry={item.index} onContextMenu={copyMenu(item.text)} />;
            case "work": {
                const key = keyFor(item.startIndex, keyOffset);
                // the live trailing line shows open, so a click on it folds it (kept apart; it stops counting once the
                // agent is done)
                const autoOpen = !!active && idx === visible.length - 1;
                return (
                    <>
                        <WorkLine
                            work={item}
                            open={opened.has(key)}
                            closed={closed.has(key)}
                            autoOpen={autoOpen}
                            onToggle={() => (autoOpen ? toggleClosed(key) : toggle(key))}
                        />
                        {item.files.length > 0 ? (
                            <FilesChangedBar files={item.files} adds={item.adds} dels={item.dels} onReview={onReview} />
                        ) : null}
                    </>
                );
            }
            case "command":
                return <CommandChip name={item.name} args={item.args} isSkill={item.isSkill} />;
            case "compaction":
                return (
                    <CompactionDivider
                        trigger={item.trigger}
                        preTokens={item.preTokens}
                        postTokens={item.postTokens}
                    />
                );
            case "notification":
                return <TaskNotificationRow summary={item.summary} status={item.status} result={item.result} />;
            case "interrupted":
                return <InterruptedDivider dropped={item.dropped} />;
            // the memory lint notice is Chat's card; Claude Code's own screen draws it as a dim row, and this view has no card
            case "memlint":
                return null;
        }
    };

    return (
        <div
            ref={rootRef}
            data-compact-transcript
            className={cn("relative mx-auto w-full max-w-[760px] pb-2 leading-relaxed", className)}
        >
            <PinnedPromptBar
                rootRef={rootRef}
                index={pinned}
                text={seen.prompts[pinned]}
                prompts={seen.prompts}
                bg={pinBg}
            />
            {/* the top of the list, for checkTop to measure; out of the flow so it adds no height */}
            <div ref={topRef} aria-hidden className="pointer-events-none absolute left-0 top-0 h-px w-full" />
            {/* one wrapper per item, keyed by its first entry's key: the scroll to an item and the marker for a compaction find it */}
            {visible.map((item, idx) => (
                <div
                    key={spans[first + idx].start}
                    data-compact-item
                    data-compact-key={spans[first + idx].start}
                    data-compact-compaction={item.kind === "compaction" ? "" : undefined}
                >
                    {drawItem(item, idx)}
                </div>
            ))}
        </div>
    );
}
