// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The slides of a .pptx on disk, stacked in one scroll (docs/superpowers/specs/2026-12-28-pptx-view-design.md). One
// view for the File tab, the file window, Code and Code's side column. The deck is read and drawn by pptxdeck.ts; the
// positions, zoom and retries are pptxmodel.ts; where the reader left each deck is pptxplace.ts.

import { getApi } from "@/app/store/global";
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { FileSkeleton } from "./filestatemessage";
import { formatSize } from "./filetabload";
import { OfficeBar, OfficeFailure, useOfficeFile, useWheelZoom, type OfficeReader } from "./officeview";
import { DeckError, failureLine, loadDeck, type Deck, type DeckFailure, type DrawnSlide } from "./pptxdeck";
import {
    deckLayout,
    placeAfterRedraw,
    placeOf,
    scrollFor,
    slideAt,
    slidesNear,
    type DeckLayout,
    type Place,
} from "./pptxmodel";
import { keepDeckPlace, keptDeckPlace } from "./pptxplace";

const MISSING_LINE = "Something on this slide is missing here. Press Open for the full slide.";

type PptxFrameProps = {
    path: string;
    version: number;
    size: number;
    title: string;
    // data-* attributes pass through to the root, so each caller keeps its own test hook
    [dataAttr: `data-${string}`]: string | boolean | undefined;
};

// keyed by path: another file starts over, and its predecessor's load, slides and timers go with it
export function PptxFrame(props: PptxFrameProps) {
    return <DeckFile key={props.path} {...props} />;
}

const DECK_READER: OfficeReader<Deck, DeckFailure> = {
    kind: "pptx",
    load: loadDeck,
    failureOf: (err) => (err instanceof DeckError ? err.failure : "unreadable"),
    retries: (failure) => failure !== "toolarge",
};

function DeckFile({ path, version, size, title, ...data }: PptxFrameProps) {
    const { deck, failure, stale } = useOfficeFile(DECK_READER, path, version, size);
    return (
        <div
            {...data}
            data-deck={path}
            data-deck-state={deck != null ? "shown" : failure != null ? "failed" : "loading"}
            className="flex min-h-0 w-full flex-1 flex-col"
        >
            {deck != null ? (
                <DeckPages deck={deck} path={path} title={title} stale={stale} />
            ) : failure != null ? (
                <OfficeFailure
                    hook="deck"
                    title={`PowerPoint deck, ${formatSize(size)}`}
                    reason={failure}
                    line={failureLine(failure, size)}
                    path={path}
                />
            ) : (
                <FileSkeleton />
            )}
        </div>
    );
}

// the bar and the scroll of slides; it stays mounted while one deck replaces another, which keeps zoom and place
function DeckPages({ deck, path, title, stale }: { deck: Deck; path: string; title: string; stale: boolean }) {
    const scrollRef = useRef<HTMLDivElement>(null);
    // where the reader left this deck, on the mount that opens it again
    const [kept] = useState(() => keptDeckPlace(path));
    const [zoom, setZoom] = useState(kept.zoom);
    const [pane, setPane] = useState({ width: 0, height: 0 });
    const [top, setTop] = useState(0);
    // bumped when a hidden pane shows again: the browser may have lost its scroll
    const [placeTick, setPlaceTick] = useState(0);
    // the point in the middle of the pane, which a zoom, a resize and a new deck keep there
    const placeRef = useRef<Place>(kept.place);
    const layout = useMemo(
        () => deckLayout({ count: deck.count, slideW: deck.width, slideH: deck.height, paneW: pane.width, zoom }),
        [deck, pane.width, zoom]
    );

    useLayoutEffect(() => {
        const el = scrollRef.current!;
        let hidden = false;
        const measure = () => {
            const width = el.clientWidth;
            const height = el.clientHeight;
            // a hidden pane measures nothing: what was drawn and where the reader was both stand
            if (width === 0 || height === 0) {
                hidden = true;
                return;
            }
            setPane((p) => (p.width === width && p.height === height ? p : { width, height }));
            if (hidden) {
                hidden = false;
                setPlaceTick((n) => n + 1);
            }
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(el);
        return () => observer.disconnect();
    }, []);

    useLayoutEffect(() => {
        const el = scrollRef.current!;
        // a first open has no place to keep, and stays at the top
        if (layout.width === 0 || (placeRef.current.slide === 0 && placeRef.current.at === 0)) {
            return;
        }
        el.scrollTop = scrollFor(layout, placeAfterRedraw(placeRef.current, layout.count), pane.height);
        setTop(el.scrollTop);
    }, [layout, pane.height, placeTick]);

    const onScroll = () => {
        const el = scrollRef.current!;
        // a scroll the browser makes while a resize is not yet laid out would name the wrong place
        if (el.clientWidth !== pane.width || el.clientHeight !== pane.height) {
            return;
        }
        setTop(el.scrollTop);
        placeRef.current = el.scrollTop === 0 ? { slide: 0, at: 0 } : placeOf(layout, el.scrollTop, pane.height);
        keepDeckPlace(path, { place: placeRef.current, zoom });
    };

    // a zoom at the top of the deck scrolls nothing
    useEffect(() => keepDeckPlace(path, { place: placeRef.current, zoom }), [path, zoom]);

    useWheelZoom(scrollRef, setZoom);

    // a drawn slide holds these for its life, so they stay one object and read the latest layout through the ref
    const jumpRef = useRef<(index: number) => void>(() => {});
    jumpRef.current = (index) => {
        scrollRef.current!.scrollTop = scrollFor(layout, { slide: index, at: 0.5 }, pane.height);
    };
    const links = useMemo(
        () => ({
            url: (href: string) => getApi().openExternal(href),
            slide: (index: number) => jumpRef.current(index),
        }),
        []
    );

    const near = slidesNear(layout, top, pane.height);
    const scale = layout.width / deck.width;

    return (
        <>
            <OfficeBar hook="deck" path={path} zoom={zoom} setZoom={setZoom} resetTitle="Fit the width" stale={stale}>
                <span data-deck-count className="shrink-0 text-[11.5px] tabular-nums text-secondary">
                    {slideAt(layout, top, pane.height) + 1} / {deck.count}
                </span>
            </OfficeBar>
            {/* the gutter is always there, so a scrollbar coming and going does not move the fit */}
            <div
                ref={scrollRef}
                data-deck-scroll
                tabIndex={0}
                aria-label={title}
                onScroll={onScroll}
                className="min-h-0 flex-1 overflow-auto [overflow-anchor:none] [scrollbar-gutter:stable] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
            >
                <div
                    className="relative mx-auto overflow-hidden"
                    style={{ width: layout.width, height: layout.count * layout.step }}
                >
                    {Array.from({ length: deck.count }, (_, i) => (
                        <SlideBox
                            key={i}
                            deck={deck}
                            index={i}
                            near={i >= near.from && i <= near.to}
                            layout={layout}
                            scale={scale}
                            links={links}
                        />
                    ))}
                </div>
            </div>
        </>
    );
}

type Drawn = { hidden: boolean; missing: boolean } | "failed" | null;

// one slide's box and the line under it; the slide is in it only while it is near the pane
const SlideBox = memo(function SlideBox({
    deck,
    index,
    near,
    layout,
    scale,
    links,
}: {
    deck: Deck;
    index: number;
    near: boolean;
    layout: DeckLayout;
    scale: number;
    links: Parameters<Deck["draw"]>[1];
}) {
    const hostRef = useRef<HTMLDivElement>(null);
    const [drawn, setDrawn] = useState<Drawn>(null);
    // a layout effect: a new deck's slides are in the frame that takes the old ones out
    useLayoutEffect(() => {
        if (!near) {
            return;
        }
        let slide: DrawnSlide;
        try {
            slide = deck.draw(index, links);
        } catch (err) {
            console.warn(`pptx: slide ${index + 1} cannot be drawn`, err);
            setDrawn("failed");
            return () => setDrawn(null);
        }
        let live = true;
        // in the document before the next frame, or a chart on it never draws
        hostRef.current!.appendChild(slide.element);
        setDrawn({ hidden: slide.hidden, missing: false });
        slide.missing.then(
            (missing) => {
                if (live) {
                    setDrawn({ hidden: slide.hidden, missing });
                }
            },
            (err) => {
                console.warn(`pptx: slide ${index + 1} did not finish drawing`, err);
                if (live) {
                    setDrawn({ hidden: slide.hidden, missing: true });
                }
            }
        );
        return () => {
            live = false;
            slide.dispose();
            slide.element.remove();
            setDrawn(null);
        };
    }, [deck, index, near, links]);

    const shown = drawn != null && drawn !== "failed" ? drawn : null;
    return (
        <div
            data-deck-slide={index + 1}
            data-deck-drawn={shown != null ? "" : undefined}
            className="absolute left-0"
            style={{ top: index * layout.step, width: layout.width, height: layout.step }}
        >
            <div className="relative overflow-hidden bg-surface" style={{ height: layout.height }}>
                <div
                    ref={hostRef}
                    className="absolute left-0 top-0 origin-top-left"
                    style={{ width: deck.width, height: deck.height, transform: `scale(${scale})` }}
                />
                {drawn === "failed" ? (
                    <div
                        data-deck-slide-error
                        className="flex h-full items-center justify-center px-4 text-center text-[12px] text-ink-mid"
                    >
                        This slide cannot be drawn. Press Open for the full slide.
                    </div>
                ) : null}
            </div>
            {/* as tall as the gap under each slide, so a line that comes late moves nothing */}
            <div className="flex h-8 items-center gap-3 overflow-hidden whitespace-nowrap px-1 text-[11px] text-muted">
                {shown?.hidden ? (
                    <span data-deck-hidden className="shrink-0">
                        Hidden slide
                    </span>
                ) : null}
                {shown?.missing ? (
                    <span data-deck-missing title={MISSING_LINE} className="min-w-0 truncate text-warning-soft">
                        {MISSING_LINE}
                    </span>
                ) : null}
            </div>
        </div>
    );
});
