// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Your prompt, pinned to the top of a transcript once it has scrolled away (pinnedprompt.ts decides which), so a long
// turn's reply still says what it answers. A click scrolls back to the prompt. Shared by the live feed
// (narrationtimeline.tsx), the compact read (compacttranscript.tsx) and chat (chatconversation.tsx); each marks its
// prompts with data-user-prompt.
// The scroll back is smooth, so the reply visibly runs back up to the prompt it answers, unless motion is reduced.
// Given every prompt's text (prompts), the bar also lists them: a counter at its right ("10/12"), or a right-click
// anywhere on it, opens the list under the bar, and picking one scrolls to it the same way. The list is portalled, so
// the scroller's overflow does not clip it and its frost blurs the reply rather than the band.
// A pair's conversation (pairpane.tsx) uses it too, for the judges' and your messages: `tags` names who wrote each one,
// and `menuTitle` / `itemWord` say "Judge & you" and "message" where Chat says "Your prompts" and "prompt". In such a list
// each judge reply sits one level in, under your message before it (promptParents), and your message folds its replies
// away with the chevron at its start, or → and ← on its row. The list opens with only the group you are reading open.
// Given `roundRoots` (Chat's, for a paired agent), the band also shows the session's root while the pinned entry is in a
// judge session: a row over the pinned entry with ⚖ and the first line of the reply the session started from (what the
// judge judges), which scrolls to that reply, the row [data-chat-item=<key>] in root.
// `aside` is a slot of the caller's between the prompt and the counter: Chat's list of pinned messages (chatpinlist.tsx).
// A sticky row sticks below the scroller's top padding, which would leave a gap above the band that content scrolling
// past shows in. So the bar covers the padding itself: it reads its scroller's padding-top, lifts the row by that much
// and adds it to the band's top padding, and a scroller that holds it may have any top padding.

import { KeyCap } from "@/app/element/keycap";
import { springPop, springReveal, turnTransition } from "@/app/element/motiontokens";
import { usePartMotion } from "@/app/element/springbatch";
import { cn } from "@/util/util";
import {
    autoUpdate,
    flip,
    FloatingPortal,
    size as floatingSize,
    offset,
    shift,
    useDismiss,
    useFloating,
    useInteractions,
} from "@floating-ui/react";
import { ArrowUp, ArrowUpToLine, ChevronRight, ChevronsUpDown, Scale } from "lucide-react";
import { AnimatePresence, motion, MotionConfig, useIsPresent, useMotionValue, useReducedMotion } from "motion/react";
import {
    useEffect,
    useLayoutEffect,
    useRef,
    useState,
    type KeyboardEvent,
    type MouseEvent,
    type ReactNode,
    type RefObject,
} from "react";
import {
    atScrollEnd,
    initialOpenGroups,
    pinnedPromptIndex,
    pinnedPromptPush,
    PROMPT_JUMP_EVENT,
    PROMPT_MENU_MIN,
    promptChildCounts,
    promptCounter,
    promptMenuWidth,
    promptParents,
    stepPromptMenu,
    topTurnPromptIndex,
} from "./pinnedprompt";

const PROMPT_SELECTOR = "[data-user-prompt]";

// the list's height cap: about nine rows, then it scrolls inside
const PROMPT_MENU_MAX_H = 380;

// what the list and the band call their entries, unless told otherwise
const MENU_TITLE = "Your prompts";
const ITEM_WORD = "prompt";

// who wrote an entry, before its text in the band and the list (a pair's "Judge", "You")
function Tag({ tag }: { tag: string | undefined }) {
    return tag ? (
        <span
            data-prompt-tag
            className="flex-none rounded-[4px] border border-edge-mid px-[5px] text-[10.5px] leading-[16px] text-muted"
        >
            {tag}
        </span>
    ) : null;
}

/** While a pinned prompt shows: how far below the sticky line (the scroller's top padding) the band's bottom edge sits,
 *  so another sticky row (a code block's head, codeblock.tsx; an opened step, chatstepsview.tsx) sticks under the band,
 *  not behind it. Two bands are drawn while one leaves and the next arrives, so each reports its own and the lowest
 *  wins. Only those rows hold it (PINNED_ROWS), by one stylesheet rule per scroller (bandRuleFor). */
export const PINNED_PROMPT_HEIGHT_VAR = "--pinned-prompt-h";

// the rows that read PINNED_PROMPT_HEIGHT_VAR, by an attribute each carries
const PINNED_ROWS = ["[data-code-head]", "[data-chat-step]"];

const bandBottoms = new WeakMap<HTMLElement, Map<object, number>>();

// A scroller's band bottom is a rule on its PINNED_ROWS in a sheet of their own. Set on the scroller, the property was
// inherited by the whole transcript, and each change restyled every element of it: 9.7k elements, 70 ms, as a long Chat
// opened (2026-12-13), and again whenever the bands crossing over while it scrolls changed the lowest bottom. A rule's
// change restyles only the elements its selector ends on.
let bandSheet: CSSStyleSheet | null = null;
let bandScopes = 0;
const bandRules = new WeakMap<HTMLElement, CSSStyleRule>();

function bandRuleFor(scroller: HTMLElement): CSSStyleRule | null {
    const kept = bandRules.get(scroller);
    if (kept != null) {
        return kept;
    }
    if (bandSheet == null) {
        const el = document.createElement("style");
        el.setAttribute("data-pinned-band-rules", "");
        document.head.append(el);
        bandSheet = el.sheet;
    }
    if (bandSheet == null) {
        return null;
    }
    const scope = String(++bandScopes);
    scroller.setAttribute("data-pinned-scope", scope);
    const selector = PINNED_ROWS.map((row) => `[data-pinned-scope="${scope}"] ${row}`).join(", ");
    const at = bandSheet.insertRule(`${selector} {}`, bandSheet.cssRules.length);
    const rule = bandSheet.cssRules[at] as CSSStyleRule;
    bandRules.set(scroller, rule);
    return rule;
}

// the scroller's rule goes with its last band, so the sheet holds only the scrollers on screen
function dropBandRule(scroller: HTMLElement) {
    const rule = bandRules.get(scroller);
    bandRules.delete(scroller);
    scroller.removeAttribute("data-pinned-scope");
    if (rule == null || bandSheet == null) {
        return;
    }
    const at = Array.prototype.indexOf.call(bandSheet.cssRules, rule);
    if (at >= 0) {
        bandSheet.deleteRule(at);
    }
}

// records (bottom) or drops (null) one band's bottom edge, and writes the lowest only when it changes: this runs on
// every scroll frame
function reportBandBottom(scroller: HTMLElement, band: object, bottom: number | null) {
    let bands = bandBottoms.get(scroller);
    if (bands == null) {
        bands = new Map();
        bandBottoms.set(scroller, bands);
    }
    if (bottom == null) {
        bands.delete(band);
    } else {
        bands.set(band, bottom);
    }
    if (bands.size === 0) {
        dropBandRule(scroller);
        return;
    }
    const next = `${Math.max(0, Math.floor(Math.max(...bands.values())))}px`;
    const rule = bandRuleFor(scroller);
    if (rule != null && rule.style.getPropertyValue(PINNED_PROMPT_HEIGHT_VAR) !== next) {
        rule.style.setProperty(PINNED_PROMPT_HEIGHT_VAR, next);
    }
}

// the scroller found for an element, while it is still that element's ancestor: Chat asks on every render (its layout
// effects keep the reader's place), and each ask read a computed style per ancestor, which while a reply streams was
// 8.6 ms of every second (2026-11-30). Which ancestor scrolls is structure here, not something a class turns on later.
const scrollers = new WeakMap<HTMLElement, HTMLElement>();

/** The nearest ancestor of el that scrolls vertically, or null. */
export function scrollParent(el: HTMLElement | null): HTMLElement | null {
    if (el == null) {
        return null;
    }
    const known = scrollers.get(el);
    if (known != null && known.isConnected && known.contains(el)) {
        return known;
    }
    for (let p = el.parentElement; p != null; p = p.parentElement) {
        const oy = getComputedStyle(p).overflowY;
        if (oy === "auto" || oy === "scroll") {
            scrollers.set(el, p);
            return p;
        }
    }
    return null;
}

/** The index (among root's data-user-prompt elements, in order) of the prompt to pin, or -1. Follows the scroller root
 *  sits in, and root's own size, which changes as the transcript grows or a fold opens. mode "away" pins a prompt once
 *  it has scrolled out of view (pinnedPromptIndex); "away-not-end" also gives -1 while the scroller shows the end of the
 *  transcript (atScrollEnd), so the band gives the reading room back to the newest reply, back once the reader scrolls
 *  up, and the scroller's own size is followed then (a chat box that grows shrinks it); "always" keeps the top turn's
 *  prompt up wherever the reader is (topTurnPromptIndex): Chat's. `first` names the first prompt drawn, for a caller that
 *  draws prompts, or lets go of them, in front of the others. */
export function usePinnedPrompt(rootRef: RefObject<HTMLElement>, mode: PinMode = "away", first?: string): number {
    const hideAtEnd = mode === "away-not-end";
    const [index, setIndex] = useState(-1);
    const measureNow = useRef<(() => void) | null>(null);
    // prompts drawn or let go of in front move every index: measured before the paint, or the bar would show another
    // prompt's text (or none) until the next frame
    useLayoutEffect(() => measureNow.current?.(), [first]);
    useEffect(() => {
        const root = rootRef.current;
        const scroller = scrollParent(root);
        if (root == null || scroller == null) {
            return;
        }
        let frame = 0;
        const measure = () => {
            frame = 0;
            const base = scroller.getBoundingClientRect().top - scroller.scrollTop;
            const anchors = [...root.querySelectorAll<HTMLElement>(PROMPT_SELECTOR)].map((el) => {
                const r = el.getBoundingClientRect();
                return { top: r.top - base, bottom: r.bottom - base };
            });
            const end = hideAtEnd && atScrollEnd(scroller.scrollTop, scroller.scrollHeight, scroller.clientHeight);
            setIndex(
                end
                    ? -1
                    : mode === "always"
                      ? topTurnPromptIndex(anchors, scroller.scrollTop)
                      : pinnedPromptIndex(anchors, scroller.scrollTop)
            );
        };
        const schedule = () => {
            if (frame === 0) {
                frame = requestAnimationFrame(measure);
            }
        };
        measure();
        measureNow.current = measure;
        scroller.addEventListener("scroll", schedule, { passive: true });
        const ro = new ResizeObserver(schedule);
        ro.observe(root);
        if (hideAtEnd) {
            ro.observe(scroller);
        }
        return () => {
            measureNow.current = null;
            scroller.removeEventListener("scroll", schedule);
            ro.disconnect();
            if (frame !== 0) {
                cancelAnimationFrame(frame);
            }
        };
    }, [rootRef, mode]);
    return index;
}

export type PinMode = "away" | "away-not-end" | "always";

/** The top padding, in px, of the scroller root sits in while `on`, kept as it changes: the padding is a style a resize or
 *  a responsive class can change, and a change resizes the scroller's content box, which is what is observed. */
function useScrollerPaddingTop(rootRef: RefObject<HTMLElement>, on: boolean): number {
    const [pad, setPad] = useState(0);
    useLayoutEffect(() => {
        const scroller = on ? scrollParent(rootRef.current) : null;
        if (scroller == null) {
            setPad(0);
            return;
        }
        const read = () => setPad(parseFloat(getComputedStyle(scroller).paddingTop) || 0);
        read();
        const ro = new ResizeObserver(read);
        ro.observe(scroller);
        return () => ro.disconnect();
    }, [rootRef, on]);
    return pad;
}

// A text selection dragged up onto the pinned row ended on the row. The row is the conversation's first child, drawn
// over the reply at the top, so WebKit took its place in the DOM as the selection's end and selected every turn above
// that reply (select-none on the row does not help: WebKit then ends on the first selectable place after it). While a
// press that began outside the row is held, html carries data-text-drag and the row lets the pointer through to the
// reply under it (tailwindsetup.css). One set of listeners for every bar mounted.
const TEXT_DRAG = "data-text-drag";
let textDragUsers = 0;
let textDragOff: (() => void) | null = null;
function useTextDragPassThrough() {
    useEffect(() => {
        textDragUsers++;
        if (textDragUsers === 1) {
            const html = document.documentElement;
            const down = (e: PointerEvent) => {
                if (e.button === 0 && !(e.target instanceof Element && e.target.closest("[data-pinned-prompt]"))) {
                    html.setAttribute(TEXT_DRAG, "");
                }
            };
            const up = () => html.removeAttribute(TEXT_DRAG);
            document.addEventListener("pointerdown", down, true);
            window.addEventListener("pointerup", up, true);
            window.addEventListener("pointercancel", up, true);
            window.addEventListener("blur", up);
            textDragOff = () => {
                document.removeEventListener("pointerdown", down, true);
                window.removeEventListener("pointerup", up, true);
                window.removeEventListener("pointercancel", up, true);
                window.removeEventListener("blur", up);
                up();
            };
        }
        return () => {
            textDragUsers--;
            if (textDragUsers === 0) {
                textDragOff?.();
                textDragOff = null;
            }
        };
    }, []);
}

/** The pinned prompt: a zero-height sticky row, so showing it never moves the transcript under it. bg is the
 *  scroller's own background, which the row's band paints over what scrolls beneath it. className goes on the sticky
 *  row, for a parent that spaces its children (a flex gap) and so must cancel the gap the row would add. cardClassName
 *  goes on the card inside the band, for room beside it (a button in the corner): the band still spans the row, so
 *  nothing scrolling beneath shows in that room.
 *  The band pops in from the top edge as your prompt scrolls away and out as it comes back (springPop), and the next
 *  prompt shoves it up as it comes up under it, in step with the scroll (pinnedPromptPush): a band that blinked on and
 *  off over the bubble it stands for read as a jump. Each pinned prompt is its own row, keyed by its index (or by `name`,
 *  for a caller whose prompts are drawn and let go of in front, which moves every index), so one leaving and the next
 *  arriving cross over instead of the text swapping in place.
 *  prompts, when given, is every prompt's text in the order of root's data-user-prompt elements (text is prompts[index]);
 *  with PROMPT_MENU_MIN or more the bar offers the list of them. tags, when given, is who wrote each (tags[i] for
 *  prompts[i]); menuTitle and itemWord rename the list ("Your prompts") and an entry ("prompt"). roundRoots, when
 *  given, is for each entry the reply its judge session started from (null outside one). aside, when given, draws before
 *  the counter, and is told the corners to round when nothing stands after it. */
export function PinnedPromptBar({
    rootRef,
    index,
    name,
    text,
    prompts,
    tags,
    roundRoots,
    aside,
    menuTitle = MENU_TITLE,
    itemWord = ITEM_WORD,
    bg,
    className,
    cardClassName,
}: {
    rootRef: RefObject<HTMLElement>;
    index: number;
    name?: string;
    text: string | undefined;
    prompts?: readonly string[];
    tags?: readonly string[];
    roundRoots?: readonly (RoundRoot | null)[];
    aside?: (corners: string | undefined) => ReactNode;
    menuTitle?: string;
    itemWord?: string;
    bg: string;
    className?: string;
    cardClassName?: string;
}) {
    const shown = index >= 0 && text != null;
    const pad = useScrollerPaddingTop(rootRef, shown);
    // The row sticks below the scroller's top padding: `top` lifts it by the padding and the band's own top padding grows
    // by the same, so the band paints the gap above the card and the card stays where it was
    useTextDragPassThrough();
    return (
        <AnimatePresence initial={false}>
            {shown ? (
                <div
                    key={name ?? index}
                    data-pinned-prompt
                    className={cn("sticky top-0 z-10 h-0", className)}
                    style={pad > 0 ? { top: -pad } : undefined}
                >
                    <PinnedBand
                        rootRef={rootRef}
                        index={index}
                        text={text}
                        prompts={prompts}
                        tags={tags}
                        root={roundRoots?.[index] ?? null}
                        aside={aside}
                        menuTitle={menuTitle}
                        itemWord={itemWord}
                        bg={bg}
                        pad={pad}
                        cardClassName={cardClassName}
                    />
                </div>
            ) : null}
        </AnimatePresence>
    );
}

// root's index-th prompt, scrolled to the top of its scroller; a feed that sticks to its tail lets go first
function scrollToPrompt(root: HTMLElement | null, index: number, smooth: boolean) {
    const target = root?.querySelectorAll<HTMLElement>(PROMPT_SELECTOR)[index];
    if (root == null || target == null) {
        return;
    }
    root.dispatchEvent(new Event(PROMPT_JUMP_EVENT, { bubbles: true }));
    target.scrollIntoView({ block: "start", behavior: smooth ? "smooth" : "auto" });
}

/** The reply a judge session started from: its row's data-chat-item key, and its first line. */
export type RoundRoot = { key: string; text: string };

// root's row [data-chat-item=key] (a reply a judge round started from), scrolled up to `margin` px (as the screen draws
// them) below the scroller's top, so the band pinned over it then does not cover its first line. Placed by hand, in the
// screen's px turned into the scroller's: the page may run zoomed (cockpit.zoom), where a rect is drawn px and scrollTop
// is layout px.
function scrollToItem(root: HTMLElement | null, key: string, smooth: boolean, margin: number) {
    const target = root?.querySelector<HTMLElement>(`:scope > [data-chat-item="${CSS.escape(key)}"]`);
    const scroller = scrollParent(root);
    if (root == null || target == null || scroller == null) {
        return;
    }
    root.dispatchEvent(new Event(PROMPT_JUMP_EVENT, { bubbles: true }));
    const box = target.getBoundingClientRect();
    const zoom = target.offsetHeight > 0 && box.height > 0 ? box.height / target.offsetHeight : 1;
    const drawn = box.top - scroller.getBoundingClientRect().top - Math.max(0, margin);
    scroller.scrollTo({
        top: Math.max(0, Math.round(scroller.scrollTop + drawn / zoom)),
        behavior: smooth ? "smooth" : "auto",
    });
}

// the band of one pinned prompt: it follows the prompt after it (pinnedPromptPush) for as long as it is drawn, its
// exit included, so a band on its way out still moves with the scroll
function PinnedBand({
    rootRef,
    index,
    text,
    prompts,
    tags,
    root,
    aside,
    menuTitle,
    itemWord,
    bg,
    pad,
    cardClassName,
}: {
    rootRef: RefObject<HTMLElement>;
    index: number;
    text: string;
    prompts?: readonly string[];
    tags?: readonly string[];
    root: RoundRoot | null;
    aside?: (corners: string | undefined) => ReactNode;
    menuTitle: string;
    itemWord: string;
    bg: string;
    pad: number; // the scroller's top padding the band covers (useScrollerPaddingTop)
    cardClassName?: string;
}) {
    const reduce = useReducedMotion();
    // false once the band starts leaving: it fades out over what it stood above, so it no longer holds room for a sticky
    // row under it (a code block's head would stay a band's height down, over the lines it should show, until unmount)
    const present = useIsPresent();
    const bandRef = useRef<HTMLDivElement>(null);
    const push = useMotionValue(0);
    const menu = prompts != null && prompts.length >= PROMPT_MENU_MIN ? prompts : null;
    const [open, setOpen] = useState(false);
    // the list's levels: each judge reply under your message before it, and the groups unfolded, set afresh each time the
    // list opens (only the group of the entry you are reading)
    const parents = menu != null ? promptParents(menu.length, tags) : [];
    const [groupsOpen, setGroupsOpen] = useState<ReadonlySet<number>>(() => new Set());
    const [wasOpen, setWasOpen] = useState(false);
    if (open !== wasOpen) {
        setWasOpen(open);
        if (open) {
            setGroupsOpen(initialOpenGroups(parents, index));
        }
    }
    const setGroup = (i: number, on: boolean) =>
        setGroupsOpen((prev) => {
            if (prev.has(i) === on) {
                return prev;
            }
            const next = new Set(prev);
            if (on) {
                next.add(i);
            } else {
                next.delete(i);
            }
            return next;
        });
    // the list's floating box is mounted only from its opening until its exit has played: mounted, floating-ui's
    // autoUpdate placed it again at every scroll frame and rendered the band with the result, though nothing showed
    // (PinnedBand was the largest part of a Chat scroll's script, 2026-12-01)
    const [menuUp, setMenuUp] = useState(false);
    if (open && !menuUp) {
        setMenuUp(true);
    }
    const listRef = useRef<HTMLDivElement>(null);
    const counterRef = useRef<HTMLButtonElement>(null);
    // the list hangs under the whole card, its right edge on the card's, as wide as the card up to PROMPT_MENU_MAX_W
    const { refs, floatingStyles, context } = useFloating({
        open,
        onOpenChange: setOpen,
        placement: "bottom-end",
        strategy: "fixed",
        middleware: [
            offset(6),
            flip({ padding: 8 }),
            shift({ padding: 8 }),
            floatingSize({
                padding: 8,
                apply({ availableHeight, rects, elements }) {
                    elements.floating.style.setProperty(
                        "--prompt-menu-max-h",
                        `${Math.min(PROMPT_MENU_MAX_H, availableHeight)}px`
                    );
                    elements.floating.style.setProperty(
                        "--prompt-menu-w",
                        `${promptMenuWidth(rects.reference.width)}px`
                    );
                },
            }),
        ],
        whileElementsMounted: autoUpdate,
    });
    const { getFloatingProps } = useInteractions([useDismiss(context)]);
    // focus moves to the prompt you are reading, centred in the list, so the keys start from it and Escape closes the
    // list before anything under it
    useEffect(() => {
        if (!open) {
            return;
        }
        const frame = requestAnimationFrame(() => {
            const list = listRef.current;
            const row = list?.querySelector<HTMLButtonElement>(`[data-prompt-item="${index}"]`);
            if (list == null || row == null) {
                return;
            }
            list.scrollTop = row.offsetTop - list.clientHeight / 2 + row.offsetHeight / 2;
            row.focus({ preventScroll: true });
        });
        return () => cancelAnimationFrame(frame);
    }, [open]);
    useEffect(() => {
        const root = rootRef.current;
        const scroller = scrollParent(root);
        const band = bandRef.current;
        if (root == null || scroller == null || band == null) {
            return;
        }
        if (!present) {
            reportBandBottom(scroller, band, null);
            return;
        }
        let frame = 0;
        const measure = () => {
            frame = 0;
            const next = root.querySelectorAll<HTMLElement>(PROMPT_SELECTOR)[index + 1];
            const nextTop =
                next == null ? null : next.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
            const shove = pinnedPromptPush(nextTop, band.offsetHeight);
            push.set(shove);
            // the band's resting bottom, not the shoved one: the property is inherited by the whole transcript, and
            // writing it at each frame of a shove restyled all of it every frame (half a Chat scroll's style time). A
            // shove lasts the band's height of scroll, while the next prompt comes up, and what sticks under the band
            // then holds the band's height down for those few px.
            // 1px short of it: offsetHeight rounds the band's fractional height, up to a px over under page zoom, and a
            // head stuck that far below the band showed a device-px sliver of the lines scrolling past (2026-12-02,
            // WebKit at zoom 1.1). The head sits under the band (z-[5] < z-10), so tucking it 1px up shows nothing
            reportBandBottom(scroller, band, band.offsetHeight - pad - 1);
        };
        const schedule = () => {
            if (frame === 0) {
                frame = requestAnimationFrame(measure);
            }
        };
        measure();
        scroller.addEventListener("scroll", schedule, { passive: true });
        const ro = new ResizeObserver(schedule);
        ro.observe(root);
        ro.observe(band);
        return () => {
            scroller.removeEventListener("scroll", schedule);
            ro.disconnect();
            if (frame !== 0) {
                cancelAnimationFrame(frame);
            }
            reportBandBottom(scroller, band, null);
        };
    }, [rootRef, index, push, pad, present]);
    const jump = () => scrollToPrompt(rootRef.current, index, !reduce);
    // the root reply lands under the band that pins over it there: a one-row band (the ask before the root is outside the
    // session), as tall as this band's reach below the scroller's top less its root row, and a gap. The reach is the
    // band's at rest: the prompt after it may be shoving it up (push), which the next band will not be
    const rootRowRef = useRef<HTMLButtonElement>(null);
    const jumpToRoot = () => {
        const scroller = scrollParent(rootRef.current);
        const band = bandRef.current;
        if (root == null || scroller == null || band == null) {
            return;
        }
        const reach = band.getBoundingClientRect().bottom - scroller.getBoundingClientRect().top - push.get();
        const rootRow = rootRowRef.current?.getBoundingClientRect().height ?? 0;
        scrollToItem(rootRef.current, root.key, !reduce, reach - rootRow + 8);
    };
    const pick = (i: number) => {
        setOpen(false);
        scrollToPrompt(rootRef.current, i, !reduce);
    };
    // a right-click anywhere on the card opens the list, not the webview's own menu; nothing behind the bar takes it
    const onCardMenu = (e: MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setOpen(true);
    };
    const onListKey = (e: KeyboardEvent) => {
        // the list is portalled, but React still bubbles its keys to the pane, whose own Escape would act too
        if (e.key === "Escape") {
            e.stopPropagation();
            setOpen(false);
            counterRef.current?.focus({ preventScroll: true });
            return;
        }
        const rows = [...(listRef.current?.querySelectorAll<HTMLButtonElement>("[data-prompt-item]") ?? [])];
        const at = rows.indexOf(document.activeElement as HTMLButtonElement);
        // → unfolds the replies under your message, ← folds them, or from a reply goes back up to the message it sits under
        if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && at >= 0) {
            const i = Number(rows[at].dataset.promptItem);
            const hasChildren = parents.some((p) => p === i);
            e.preventDefault();
            if (e.key === "ArrowRight" && hasChildren) {
                setGroup(i, true);
            } else if (e.key === "ArrowLeft" && hasChildren && groupsOpen.has(i)) {
                setGroup(i, false);
            } else if (e.key === "ArrowLeft" && parents[i] >= 0) {
                rows.find((r) => Number(r.dataset.promptItem) === parents[i])?.focus();
            }
            return;
        }
        const next = stepPromptMenu(at, e.key, rows.length);
        if (next == null) {
            return;
        }
        e.preventDefault();
        rows[next].focus();
    };
    // with an earlier prompt above it, the bar reads as the top of a stack: one card's edge shows under it, never more.
    // y is the scroll's, not an entrance: the band arrives on opacity + scale like any card
    return (
        <motion.div
            ref={bandRef}
            variants={springPop}
            initial="initial"
            animate="animate"
            exit="exit"
            style={{
                y: push,
                transformOrigin: "top center",
                ...(pad > 0 ? { paddingTop: `calc(0.25rem + ${pad}px)` } : {}),
            }}
            className={cn("pb-2 pt-1", bg)}
        >
            <div className={cn("relative", cardClassName)}>
                {index > 0 ? (
                    <div
                        aria-hidden
                        className="absolute inset-x-2.5 -bottom-1 h-4 rounded-[8px] border border-edge-mid bg-surface"
                    />
                ) : null}
                {/* the scroller's ground under the card, so the card behind does not show through it. The card is
                    neutral, your message bubble's surface: an accent tint goes muddy over a coloured theme. It floats
                    over the reply scrolling beneath, so it takes the strong edge and the 1px micro-shadow of floating
                    chrome (DESIGN.md "Elevation & Depth"): with the mid edge it sank into the page in a small window */}
                <div className={cn("relative rounded-[8px]", bg)}>
                    <div
                        ref={refs.setReference}
                        data-prompt-card
                        onContextMenu={menu != null ? onCardMenu : undefined}
                        className="flex flex-col rounded-[8px] border border-edge-strong bg-surface-raised shadow-popover-line"
                    >
                        {/* the judge session's root over the entry: what the judge judges, a press away */}
                        {root != null ? (
                            <button
                                ref={rootRowRef}
                                type="button"
                                data-prompt-round-root={root.key}
                                onClick={jumpToRoot}
                                title="Back to the reply this judge session started from"
                                className="flex min-w-0 cursor-pointer items-center gap-2 rounded-t-[7px] border-b border-edge-mid px-3 py-[4px] text-left hover:bg-surface-hover"
                            >
                                <Scale size={12} strokeWidth={2} aria-hidden className="flex-none text-accent" />
                                <span className="min-w-0 flex-1 truncate text-[12px] text-secondary">{root.text}</span>
                                <ArrowUpToLine
                                    size={12}
                                    strokeWidth={2.2}
                                    aria-hidden
                                    className="flex-none text-muted"
                                />
                            </button>
                        ) : null}
                        <div className="flex min-w-0 items-stretch">
                            <button
                                type="button"
                                onClick={jump}
                                title={`Back to this ${itemWord}`}
                                className={cn(
                                    "flex min-w-0 flex-1 cursor-pointer items-center gap-2 px-3 py-[5px] text-left hover:bg-surface-hover",
                                    root != null ? "rounded-bl-[7px]" : "rounded-l-[7px]",
                                    menu == null &&
                                        aside == null &&
                                        (root != null ? "rounded-br-[7px]" : "rounded-r-[7px]")
                                )}
                            >
                                <Tag tag={tags?.[index]} />
                                <span className="min-w-0 flex-1 truncate text-[12.5px] text-primary">{text}</span>
                                <ArrowUp size={12} strokeWidth={2.2} aria-hidden className="flex-none text-muted" />
                            </button>
                            {aside?.(menu != null ? undefined : root != null ? "rounded-br-[7px]" : "rounded-r-[7px]")}
                            {menu != null ? (
                                <>
                                    <span aria-hidden className="my-[5px] w-px flex-none bg-edge-mid" />
                                    <button
                                        ref={counterRef}
                                        type="button"
                                        data-prompt-counter
                                        onClick={() => setOpen((o) => !o)}
                                        aria-haspopup="menu"
                                        aria-expanded={open}
                                        aria-label={`${menuTitle} (${index + 1} of ${menu.length})`}
                                        title={menuTitle}
                                        className={cn(
                                            "flex flex-none cursor-pointer items-center gap-1 pl-[9px] pr-2 text-[11.5px] tabular-nums text-muted hover:bg-surface-hover",
                                            root != null ? "rounded-br-[7px]" : "rounded-r-[7px]",
                                            open && "bg-surface-hover"
                                        )}
                                    >
                                        {promptCounter(index, menu.length)}
                                        <ChevronsUpDown size={12} strokeWidth={2} aria-hidden />
                                    </button>
                                </>
                            ) : null}
                        </div>
                    </div>
                </div>
            </div>
            {menu != null && menuUp ? (
                <FloatingPortal>
                    <div ref={refs.setFloating} style={floatingStyles} {...getFloatingProps()} className="z-[80]">
                        <MotionConfig reducedMotion="user">
                            <AnimatePresence onExitComplete={() => setMenuUp(false)}>
                                {open ? (
                                    <motion.div
                                        role="menu"
                                        aria-label={menuTitle}
                                        variants={springPop}
                                        initial="initial"
                                        animate="animate"
                                        exit="exit"
                                        style={{ transformOrigin: "top right" }}
                                        className="flex max-h-[var(--prompt-menu-max-h)] w-[var(--prompt-menu-w)] flex-col overflow-hidden rounded-[12px] border border-edge-mid frost shadow-popover-md"
                                    >
                                        <PromptMenuBody
                                            listRef={listRef}
                                            prompts={menu}
                                            tags={tags}
                                            parents={parents}
                                            groupsOpen={groupsOpen}
                                            onGroup={setGroup}
                                            title={menuTitle}
                                            itemWord={itemWord}
                                            index={index}
                                            onPick={pick}
                                            onKey={onListKey}
                                        />
                                    </motion.div>
                                ) : null}
                            </AnimatePresence>
                        </MotionConfig>
                    </div>
                </FloatingPortal>
            ) : null}
        </motion.div>
    );
}

// the list of your prompts in conversation order, the one you are reading marked; focus is the cursor, so the pointer
// moves it too and only one row is ever lifted. In a tagged list a judge reply sits one level in under your message
// before it, and that message's chevron folds them (the replies open and fold on the no-bounce spring)
function PromptMenuBody({
    listRef,
    prompts,
    tags,
    parents,
    groupsOpen,
    onGroup,
    title,
    itemWord,
    index,
    onPick,
    onKey,
}: {
    listRef: RefObject<HTMLDivElement>;
    prompts: readonly string[];
    tags?: readonly string[];
    parents: readonly number[];
    groupsOpen: ReadonlySet<number>;
    onGroup: (i: number, open: boolean) => void;
    title: string;
    itemWord: string;
    index: number;
    onPick: (i: number) => void;
    onKey: (e: KeyboardEvent) => void;
}) {
    const reveal = usePartMotion(springReveal);
    const counts = promptChildCounts(parents);
    const nested = counts.size > 0;
    // the top-level rows: a group's replies are drawn inside its fold, not as rows of their own
    const top = parents.flatMap((p, i) => (p < 0 ? [i] : []));
    const row = (i: number) => {
        const children = counts.get(i) ?? 0;
        const groupOpen = groupsOpen.has(i);
        // the row you are reading, or the folded message whose replies hold it
        const reading = i === index || (children > 0 && !groupOpen && parents[index] === i);
        return (
            <div key={i} className="flex h-[30px] w-full flex-none items-center">
                {nested ? (
                    parents[i] >= 0 ? (
                        <span aria-hidden className="w-[34px] flex-none" />
                    ) : children > 0 ? (
                        <button
                            type="button"
                            tabIndex={-1}
                            data-prompt-fold={groupOpen ? "open" : "folded"}
                            aria-expanded={groupOpen}
                            aria-label={groupOpen ? "Fold the judge's replies" : "Show the judge's replies"}
                            title={groupOpen ? "Fold the judge's replies" : "Show the judge's replies"}
                            onClick={() => onGroup(i, !groupOpen)}
                            className="flex size-[22px] flex-none cursor-pointer items-center justify-center rounded-[4px] border-0 bg-transparent p-0 text-muted hover:bg-surface-hover hover:text-primary"
                        >
                            <ChevronRight
                                size={12}
                                strokeWidth={2}
                                aria-hidden
                                style={turnTransition}
                                className={cn("transition-transform", groupOpen && "rotate-90")}
                            />
                        </button>
                    ) : (
                        <span aria-hidden className="w-[22px] flex-none" />
                    )
                ) : null}
                <button
                    type="button"
                    role="menuitem"
                    data-prompt-item={i}
                    data-prompt-level={parents[i] >= 0 ? 1 : 0}
                    aria-current={i === index || undefined}
                    aria-expanded={children > 0 ? groupOpen : undefined}
                    onClick={() => onPick(i)}
                    onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
                    className={cn(
                        "flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-[6px] px-2 text-left outline-none focus:bg-surface-hover",
                        i === index && "bg-surface-selected focus:bg-surface-selected"
                    )}
                >
                    <span className="w-[18px] flex-none text-right text-[11px] tabular-nums text-muted">{i + 1}</span>
                    <Tag tag={tags?.[i]} />
                    <span className="min-w-0 flex-1 truncate text-[12.5px] text-primary">{prompts[i]}</span>
                    {children > 0 && !groupOpen ? (
                        <span data-prompt-fold-count className="flex-none text-[11px] tabular-nums text-muted">
                            {children} judge
                        </span>
                    ) : null}
                    {reading ? <span className="flex-none text-[11px] text-muted">reading</span> : null}
                </button>
            </div>
        );
    };
    return (
        <>
            <div className="flex flex-none items-baseline justify-between px-3 pb-[5px] pt-[9px]">
                <span className="text-[11.5px] font-medium text-muted">{title}</span>
                <span className="text-[11px] tabular-nums text-muted">{prompts.length}</span>
            </div>
            {/* data-owns-keys: the list is portalled out of the pane's own key region, so without it the dispatcher
                read focus here as nowhere in particular and a surface binding could take Escape or an arrow first */}
            <div
                ref={listRef}
                data-prompt-list
                data-owns-keys
                onKeyDown={onKey}
                className="sc relative flex min-h-0 flex-col gap-px overflow-y-auto px-1 pb-1"
            >
                {top.map((i) =>
                    (counts.get(i) ?? 0) > 0 ? (
                        <div key={i} className="flex flex-none flex-col gap-px">
                            {row(i)}
                            <AnimatePresence initial={false}>
                                {groupsOpen.has(i) ? (
                                    <motion.div
                                        key="replies"
                                        data-prompt-group={i}
                                        {...reveal}
                                        className="flex flex-none flex-col gap-px overflow-hidden"
                                    >
                                        {parents.flatMap((p, c) => (p === i ? [row(c)] : []))}
                                    </motion.div>
                                ) : null}
                            </AnimatePresence>
                        </div>
                    ) : (
                        row(i)
                    )
                )}
            </div>
            <div className="flex flex-none items-center gap-3 border-t border-edge-mid px-3 py-1.5 text-[11px] text-muted">
                <span className="flex items-center gap-1">
                    <KeyCap chord="ArrowUp" variant="inline" />
                    <KeyCap chord="ArrowDown" variant="inline" />
                    move
                </span>
                <span className="flex items-center gap-1">
                    <KeyCap chord="Enter" variant="inline" />
                    go to {itemWord}
                </span>
                {nested ? (
                    <span className="flex items-center gap-1">
                        <KeyCap chord="ArrowLeft" variant="inline" />
                        <KeyCap chord="ArrowRight" variant="inline" />
                        fold
                    </span>
                ) : null}
                <span className="flex items-center gap-1">
                    <KeyCap chord="Esc" variant="inline" />
                    close
                </span>
            </div>
        </>
    );
}
