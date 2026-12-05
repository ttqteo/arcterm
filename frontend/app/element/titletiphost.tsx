// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// The app's hover tooltip, for every element that carries a `title`. The browser's own title tooltip waits
// about a second and draws an OS chip; this one shows as the pointer arrives, in the app's colors, with a
// trailing shortcut split out (titletip.ts). Mounted once in the always-mounted shell, so no call site
// changes: a `title` is still how a control names itself.
//
// While an element is hovered its `title` is lifted into data-arc-title so the native tooltip cannot also
// fire, and it goes back when the pointer leaves. Putting it back matters: React only writes an attribute
// when its prop changes, so a title removed for good would never return. If React rewrites the title
// while it is lifted, the observer lifts the new text.
//
// An embedded page (iframe, embed, object) raises none: its title names it for a screen reader.
//
// Timing: every tip shows the moment the pointer arrives, a detail as much as a control's name.
//
// Placement: below the element, beside it in the nav rail, or whatever the nearest data-tip-placement says.
//
// Layout (titletip.ts layoutTitle): a blank line in a title makes what comes before it a heading and the rest its
// detail under a rule, quieter; a detail line with a tab is a key and a one-line value in two columns, so a list of
// ports and commands lines up instead of wrapping a path across the chip.
//
// Reveal: once placed, the chip fades and scales in from the side facing its anchor (motiontokens.tooltipReveal,
// 90 ms). Each anchor gets its own reveal, keyed by the element, so moving to another control replays it while new
// text on the same control (a chip whose title updates as you hover) does not. It leaves at once.

import { cn } from "@/util/util";
import { autoUpdate, computePosition, flip, offset, shift, type Placement } from "@floating-ui/react";
import { MotionConfig, motion } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { tooltipReveal } from "./motiontokens";
import { isFrameTag, keyDismissesTip, layoutTitle, tooltipOrigin, type TipLine } from "./titletip";
import { TOOLTIP_SURFACE } from "./tooltip";

const STASH = "data-arc-title";

interface Tip {
    anchor: HTMLElement;
    text: string;
    placement: Placement;
}

const anchorKeys = new WeakMap<HTMLElement, number>();
let lastAnchorKey = 0;

function anchorKey(el: HTMLElement): number {
    let key = anchorKeys.get(el);
    if (key == null) {
        key = ++lastAnchorKey;
        anchorKeys.set(el, key);
    }
    return key;
}

function placementFor(el: HTMLElement): Placement {
    const explicit = el.closest("[data-tip-placement]")?.getAttribute("data-tip-placement");
    if (explicit) {
        return explicit as Placement;
    }
    return el.closest("nav") != null ? "right" : "bottom";
}

export function TitleTipHost() {
    const [tip, setTip] = useState<Tip | null>(null);
    // the anchor whose chip has been placed, and the origin its reveal grows from
    const [revealed, setRevealed] = useState<{ anchor: HTMLElement; origin: string } | null>(null);
    const tipRef = useRef<HTMLDivElement>(null);
    const currentRef = useRef<HTMLElement | null>(null);
    const observerRef = useRef<MutationObserver | null>(null);

    useEffect(() => {
        const release = () => {
            const el = currentRef.current;
            currentRef.current = null;
            observerRef.current?.disconnect();
            observerRef.current = null;
            if (el != null) {
                const text = el.getAttribute(STASH);
                el.removeAttribute(STASH);
                if (text != null && !el.hasAttribute("title")) {
                    el.setAttribute("title", text);
                }
            }
            setTip(null);
        };
        const lift = (el: HTMLElement) => {
            const text = el.getAttribute("title") ?? "";
            el.removeAttribute("title");
            el.setAttribute(STASH, text);
            return text;
        };
        const onOver = (e: PointerEvent) => {
            const target = e.target instanceof Element ? e.target : null;
            // a frame raises no tip, neither its own title nor one from around it (titletip.ts isFrameTag)
            if (target != null && isFrameTag(target.tagName)) {
                release();
                return;
            }
            const el = target?.closest<HTMLElement>(`[title], [${STASH}]`) ?? null;
            if (el === currentRef.current) {
                return;
            }
            release();
            if (el == null || !(el instanceof HTMLElement)) {
                return;
            }
            const text = el.hasAttribute("title") ? lift(el) : (el.getAttribute(STASH) ?? "");
            if (text.trim() === "") {
                return;
            }
            currentRef.current = el;
            const observer = new MutationObserver(() => {
                if (el.hasAttribute("title")) {
                    const next = lift(el);
                    setTip((t) => (t?.anchor === el ? { ...t, text: next } : t));
                }
            });
            observer.observe(el, { attributes: true, attributeFilter: ["title"] });
            observerRef.current = observer;
            setTip({ anchor: el, text, placement: placementFor(el) });
        };
        const onOut = (e: PointerEvent) => {
            const el = currentRef.current;
            const to = e.relatedTarget instanceof Node ? e.relatedTarget : null;
            if (el != null && (to == null || !el.contains(to))) {
                release();
            }
        };
        // a press, a real key or a scroll means the hint has done its job. A modifier alone does not (titletip.ts),
        // and neither does the window losing focus: a screenshot tool (⌘⇧5, CleanShot) takes focus to capture the
        // screen, so a tip dropped on blur was never in the shot. Back in the window, the next pointer move
        // releases a tip the pointer has left.
        const dismiss = () => {
            setTip(null);
        };
        const onKey = (e: KeyboardEvent) => {
            if (keyDismissesTip(e.key)) {
                dismiss();
            }
        };
        document.addEventListener("pointerover", onOver, true);
        document.addEventListener("pointerout", onOut, true);
        document.addEventListener("pointerdown", dismiss, true);
        document.addEventListener("keydown", onKey, true);
        document.addEventListener("scroll", dismiss, true);
        return () => {
            document.removeEventListener("pointerover", onOver, true);
            document.removeEventListener("pointerout", onOut, true);
            document.removeEventListener("pointerdown", dismiss, true);
            document.removeEventListener("keydown", onKey, true);
            document.removeEventListener("scroll", dismiss, true);
            release();
        };
    }, []);

    useLayoutEffect(() => {
        const floating = tipRef.current;
        if (tip == null || floating == null) {
            return;
        }
        const place = () =>
            void computePosition(tip.anchor, floating, {
                strategy: "fixed",
                placement: tip.placement,
                middleware: [offset(6), flip(), shift({ padding: 8 })],
            }).then(({ x, y, placement }) => {
                floating.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
                floating.style.visibility = "visible";
                setRevealed((r) =>
                    r?.anchor === tip.anchor ? r : { anchor: tip.anchor, origin: tooltipOrigin(placement) }
                );
            });
        // the anchor can leave the DOM under the pointer (a click that re-renders), which fires no pointerout
        const stop = autoUpdate(tip.anchor, floating, () => {
            if (!tip.anchor.isConnected) {
                setTip(null);
                return;
            }
            place();
        });
        return stop;
    }, [tip]);

    if (tip == null) {
        return null;
    }
    const { label, keys, detail } = layoutTitle(tip.text);
    const shown = revealed?.anchor === tip.anchor ? revealed : null;
    return (
        <div
            ref={tipRef}
            role="tooltip"
            data-title-tip
            style={{ position: "fixed", left: 0, top: 0, visibility: "hidden" }}
            className="pointer-events-none z-[1000] max-w-[360px]"
        >
            <MotionConfig reducedMotion="user">
                <motion.div
                    key={anchorKey(tip.anchor)}
                    variants={tooltipReveal}
                    initial="initial"
                    animate={shown != null ? "animate" : "initial"}
                    style={{ transformOrigin: shown?.origin }}
                    className={TOOLTIP_SURFACE}
                >
                    <div className="flex items-baseline gap-2.5">
                        {/* a path has no space to wrap at: it breaks anywhere rather than run out of the chip */}
                        <span
                            className={cn(
                                "min-w-0 whitespace-pre-line [overflow-wrap:anywhere]",
                                detail.length > 0 && "font-medium"
                            )}
                        >
                            {label}
                        </span>
                        {keys ? (
                            <span className="ml-auto flex-none whitespace-nowrap text-[11.5px] text-muted">{keys}</span>
                        ) : null}
                    </div>
                    {detail.length > 0 ? <TipDetail lines={detail} /> : null}
                </motion.div>
            </MotionConfig>
        </div>
    );
}

// The detail under a heading: runs of key/value lines share one grid so their columns line up, the value cut to one
// line; a plain line wraps.
function TipDetail({ lines }: { lines: TipLine[] }) {
    const groups: TipLine[][] = [];
    for (const line of lines) {
        const last = groups[groups.length - 1];
        if (last != null && line.kind === "pair" && last[0].kind === "pair") {
            last.push(line);
        } else {
            groups.push([line]);
        }
    }
    return (
        <>
            <div aria-hidden className="-mx-2.5 my-1.5 h-px bg-edge-mid" />
            <div className="flex flex-col gap-[3px] text-[11.5px] text-secondary">
                {groups.map((group, i) =>
                    group[0].kind === "pair" ? (
                        <div key={i} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2.5 gap-y-[3px]">
                            {group.map((line, j) =>
                                line.kind === "pair" ? (
                                    <div key={j} className="contents">
                                        <span className="whitespace-nowrap tabular-nums text-primary">{line.key}</span>
                                        <span className="truncate">{line.value}</span>
                                    </div>
                                ) : null
                            )}
                        </div>
                    ) : (
                        <span key={i} className="whitespace-pre-line [overflow-wrap:anywhere]">
                            {group[0].kind === "text" ? group[0].text : null}
                        </span>
                    )
                )}
            </div>
        </>
    );
}
