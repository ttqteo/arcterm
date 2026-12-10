// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Study surface's first-time tour (spec 2026-12-10-study-five-features-design.md, decision 6): a dim with the control a step
// names left lit, and a card beside it with Next, Back and Close. The steps and the first-open flag are studytour.ts; the box
// math is the Jarvis tour's (jarvistour.ts) and the lit controls are found by its jarvistouractions.ts. The Jarvis tour's own
// view (jarvis/jarvistourview.tsx) is left as it is, since its drawing carries two languages, a language switch and what each
// step opens first, none of which this tour has; only its model is shared.
//
// It shows itself on the surface's first mount while the flag is unset, and marks the flag as it shows, so closing it any way, or
// leaving the surface, never brings it back. Tips' Take the tour again starts it from step 1 (startStudyTour). The step on show
// is studyTourAtom; the dispatcher counts it as a modal, so the Words tab's keys and the tab strip's arrows stand down under it.
// Keys: → and Enter go on, ← goes back, Escape closes (buildStudyTourBindings).
// Markers for the scenarios: [data-study-tour-view] (center, spot or waiting), [data-study-tour-card] with data-study-tour-step,
// [data-study-tour-count], [data-study-tour-next], [data-study-tour-back], [data-study-tour-close], [data-study-tour-spot].

import { globalStore } from "@/app/store/jotaiStore";
import { buildStudyTourBindings } from "@/app/store/keybindings/bindings";
import { useKeybindings } from "@/app/store/keybindings/store";
import { stepView, type StepView } from "@/app/view/jarvis/jarvistour";
import { targetRects } from "@/app/view/jarvis/jarvistouractions";
import { fillKeys } from "@/util/keysym";
import { cn } from "@/util/util";
import { autoUpdate, flip, offset, shift, useFloating } from "@floating-ui/react";
import { useAtomValue } from "jotai";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type JSX } from "react";
import { createPortal } from "react-dom";
import {
    asJarvisStep,
    markStudyTourOffered,
    shouldOfferStudyTour,
    STUDY_TOUR_STEPS,
    STUDY_TOUR_UI,
    studyTourBack,
    studyTourCount,
    studyTourNext,
} from "./studytour";
import { endStudyTour, startStudyTour, studyTourAtom } from "./studytourstore";

// how often a shown step looks again for where its control is: the header reflows when the due count arrives, on a resize
// and under a scroll
const MEASURE_MS = 250;

const CARD_CLASS = "rounded-[12px] border border-edge-strong bg-modalbg p-4 shadow-popover";
const GHOST =
    "h-8 cursor-pointer rounded-[7px] border border-border bg-surface-raised px-3.5 text-[12.5px] font-semibold text-secondary hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-default disabled:opacity-40 disabled:hover:text-secondary";

function viewport() {
    return { width: window.innerWidth, height: window.innerHeight };
}

function sameView(a: StepView, b: StepView): boolean {
    return JSON.stringify(a) === JSON.stringify(b);
}

// A control that has the focus (an input being typed in, or a tab button of the strip, which owns its arrow keys) would take the
// tour's keys before the tour does, so the focus leaves it as a step shows.
function blurFocus() {
    const el = document.activeElement as HTMLElement | null;
    if (
        el != null &&
        (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.closest("[data-owns-keys]") != null)
    ) {
        el.blur();
    }
}

function storage(): Storage | null {
    try {
        return window.localStorage;
    } catch {
        return null;
    }
}

function TourLayer({ index }: { index: number }): JSX.Element {
    const total = STUDY_TOUR_STEPS.length;
    const at = Math.min(index, total - 1);
    const step = STUDY_TOUR_STEPS[at];
    const jarvisStep = useMemo(() => asJarvisStep(step), [step]);
    const last = at + 1 >= total;
    const [ready, setReady] = useState(false);
    const [view, setView] = useState<StepView>({ kind: "center" });

    const handlers = {
        // past the last step the tour is over
        next: () => globalStore.set(studyTourAtom, studyTourNext(at, total)),
        back: () => globalStore.set(studyTourAtom, studyTourBack(at)),
        close: () => endStudyTour(),
    };
    // the bindings are registered once; they reach the current render's step through this ref
    const handlersRef = useRef(handlers);
    handlersRef.current = handlers;
    const bindings = useMemo(
        () =>
            buildStudyTourBindings({
                next: () => handlersRef.current.next(),
                back: () => handlersRef.current.back(),
                close: () => handlersRef.current.close(),
            }),
        []
    );
    useKeybindings(bindings);

    // each step: measured before it paints, so the card never shows in the middle for a frame and then jumps to its control
    useLayoutEffect(() => {
        blurFocus();
        setView(stepView(jarvisStep, targetRects(jarvisStep), viewport()));
        setReady(true);
    }, [at]);

    // and again while it shows
    useEffect(() => {
        const measure = () => {
            const next = stepView(jarvisStep, targetRects(jarvisStep), viewport());
            setView((prev) => (sameView(prev, next) ? prev : next));
        };
        const id = setInterval(measure, MEASURE_MS);
        window.addEventListener("resize", measure);
        window.addEventListener("scroll", measure, true);
        return () => {
            clearInterval(id);
            window.removeEventListener("resize", measure);
            window.removeEventListener("scroll", measure, true);
        };
    }, [at]);

    const { refs, floatingStyles, isPositioned } = useFloating({
        strategy: "fixed",
        placement: "bottom",
        middleware: [offset(12), flip(), shift({ padding: 12 })],
        whileElementsMounted: autoUpdate,
    });
    const spot = ready && view.kind === "spot" ? view : null;
    const box = spot?.boxes[0];
    // the card sits beside the first lit box; set before paint, and hidden until the first position is worked out, so it never
    // shows in the window's corner for a frame
    useLayoutEffect(() => {
        refs.setPositionReference(
            box == null ? null : { getBoundingClientRect: () => new DOMRect(box.left, box.top, box.width, box.height) }
        );
    }, [box?.left, box?.top, box?.width, box?.height, box == null]);

    const stop = (e: { stopPropagation(): void }) => e.stopPropagation();

    // portaled: the dim covers the whole window, the rail and the app bar too, as the Jarvis tour's does
    return createPortal(
        <div
            data-study-tour-view={ready ? view.kind : "waiting"}
            className="fixed inset-0 z-[80]"
            onPointerDown={stop}
            onMouseDown={stop}
            onClick={stop}
        >
            {spot != null ? (
                <>
                    <svg aria-hidden className="pointer-events-none absolute inset-0 h-full w-full">
                        <defs>
                            {/* a mask is read by luminance, not drawn: white keeps the dim, black cuts a hole, so
                                these two fills are not theme colors */}
                            <mask id="study-tour-mask">
                                <rect width="100%" height="100%" fill="white" />
                                {spot.boxes.map((b, i) => (
                                    <rect
                                        key={i}
                                        x={b.left}
                                        y={b.top}
                                        width={b.width}
                                        height={b.height}
                                        rx={8}
                                        fill="black"
                                    />
                                ))}
                            </mask>
                        </defs>
                        <rect width="100%" height="100%" className="fill-black/55" mask="url(#study-tour-mask)" />
                    </svg>
                    {spot.boxes.map((b, i) => (
                        <div
                            key={i}
                            data-study-tour-spot
                            className="pointer-events-none absolute rounded-[8px] ring-2 ring-accent"
                            style={{ left: b.left, top: b.top, width: b.width, height: b.height }}
                        />
                    ))}
                </>
            ) : (
                <div className="absolute inset-0 bg-black/55" />
            )}
            {ready ? (
                <div
                    ref={spot != null ? refs.setFloating : undefined}
                    role="dialog"
                    aria-label={step.title}
                    data-study-tour-card
                    data-study-tour-step={step.id}
                    style={
                        spot != null
                            ? { ...floatingStyles, visibility: isPositioned ? undefined : "hidden" }
                            : undefined
                    }
                    className={cn(
                        "w-[340px]",
                        CARD_CLASS,
                        spot == null && "absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
                    )}
                >
                    <div data-study-tour-count className="mb-2 text-[11.5px] text-muted">
                        {studyTourCount(at, total)}
                    </div>
                    <h2 className="m-0 text-[14px] font-semibold text-ink-hi">{step.title}</h2>
                    <p className="mb-0 mt-1.5 text-[13px] leading-[1.5] text-ink-mid">{fillKeys(step.body)}</p>
                    <div className="mt-3.5 flex items-center justify-between gap-2">
                        <button
                            type="button"
                            data-study-tour-close
                            onClick={handlers.close}
                            className="cursor-pointer rounded-[6px] px-1 text-[12px] text-muted hover:text-ink-hi focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                        >
                            {STUDY_TOUR_UI.close}
                        </button>
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                data-study-tour-back
                                disabled={at === 0}
                                onClick={handlers.back}
                                className={GHOST}
                            >
                                {STUDY_TOUR_UI.back}
                            </button>
                            <button
                                type="button"
                                data-study-tour-next
                                onClick={handlers.next}
                                className="h-8 cursor-pointer rounded-[7px] bg-accent px-3.5 text-[12.5px] font-semibold text-background hover:bg-accenthover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                            >
                                {last ? STUDY_TOUR_UI.done : STUDY_TOUR_UI.next}
                            </button>
                        </div>
                    </div>
                </div>
            ) : null}
        </div>,
        document.body
    );
}

/** The tour itself: nothing while it is closed. Mounted once with the Study surface, so leaving the surface ends a tour. */
export function StudyTour(): JSX.Element | null {
    const index = useAtomValue(studyTourAtom);
    // asked once per mount, before anything marks the flag, so an effect that runs twice still starts the tour
    const [first] = useState(() => {
        const s = storage();
        return s != null && shouldOfferStudyTour(s);
    });
    useEffect(() => {
        if (first) {
            const s = storage();
            if (s != null) {
                markStudyTourOffered(s);
            }
            startStudyTour();
        }
        return () => endStudyTour();
    }, [first]);
    return index == null ? null : <TourLayer index={index} />;
}
