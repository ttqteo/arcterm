// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// What the slide view (pptxframe.tsx) and the Word view (docxframe.tsx) share on screen: the load with its retries, the
// bar with zoom and Open, and the block that says why a file cannot be drawn. `hook` ("deck", "doc") names their data-*
// attributes.

import { getApi } from "@/app/store/global";
import { HEAD_ICON_BTN, HEAD_ROW } from "@/app/view/code/fileheader";
import { cn } from "@/util/util";
import { ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { FILE_BTN, OsAppButtons } from "./filestatemessage";
import { deckReducer, stepZoom, wheelZoom, type DeckEvent, type DeckView } from "./pptxmodel";

const RETRY_MS = 1000;
const STALE_LINE = "The file on disk cannot be read. This is the version before it.";

export type OfficeReader<D, F> = {
    /** names the file's kind in the log */
    kind: string;
    load(p: { path: string; version: number; size: number; signal: AbortSignal }): Promise<D>;
    failureOf(err: unknown): F;
    /** false when the same file would fail the same way: only the next change can bring it up */
    retries(failure: F): boolean;
};

// Loads the file, and again when it changes on disk. The one on screen stays until the next one has parsed. `reader` is
// a constant of its module.
export function useOfficeFile<D extends { close(): void }, F>(
    reader: OfficeReader<D, F>,
    path: string,
    version: number,
    size: number
): DeckView<D, F> {
    const [view, setView] = useState<DeckView<D, F>>({ deck: null, failure: null, stale: false, triesLeft: 0 });
    // the latest state, for the load below to read what its own failure left
    const viewRef = useRef(view);
    useEffect(() => {
        const abort = new AbortController();
        let timer: number | undefined;
        const send = (e: DeckEvent<D, F>) => {
            viewRef.current = deckReducer(viewRef.current, e);
            setView(viewRef.current);
        };
        const load = async () => {
            try {
                const deck = await reader.load({ path, version, size, signal: abort.signal });
                if (abort.signal.aborted) {
                    deck.close();
                    return;
                }
                send({ type: "parsed", deck });
            } catch (err) {
                if (abort.signal.aborted) {
                    return;
                }
                const failure = reader.failureOf(err);
                console.warn(`${reader.kind}: loading ${path} failed`, (err as { cause?: unknown })?.cause ?? err);
                send({ type: "failed", failure, retry: reader.retries(failure) });
                if (viewRef.current.triesLeft > 0) {
                    timer = window.setTimeout(load, RETRY_MS);
                }
            }
        };
        send({ type: "changed" });
        void load();
        return () => {
            abort.abort();
            window.clearTimeout(timer);
        };
    }, [reader, path, version, size]);
    // a file that is replaced, or whose view goes, drops what it holds
    const deck = view.deck;
    useEffect(() => () => deck?.close(), [deck]);
    return view;
}

export function OfficeFailure(p: { hook: string; title: string; reason: string; line: string; path: string }) {
    return (
        <div
            data-file-state={p.hook}
            {...{ [`data-${p.hook}-reason`]: p.reason }}
            className="flex h-full flex-col items-center justify-center gap-2 px-10 text-center"
        >
            <div className="text-[13px] font-semibold text-ink-hi">{p.title}</div>
            <div className="text-[12px] leading-[1.5] text-ink-mid">{p.line}</div>
            <div className="mt-1.5 flex gap-2">
                <OsAppButtons abs={p.path} />
            </div>
        </div>
    );
}

// Ctrl or Cmd + wheel zooms
export function useWheelZoom(ref: RefObject<HTMLElement | null>, setZoom: (next: (zoom: number) => number) => void) {
    useEffect(() => {
        const el = ref.current!;
        // not React's onWheel, which is passive and cannot stop the webview's own zoom
        const onWheel = (e: WheelEvent) => {
            if (e.ctrlKey || e.metaKey) {
                e.preventDefault();
                setZoom((z) => wheelZoom(z, e.deltaY));
            }
        };
        el.addEventListener("wheel", onWheel, { passive: false });
        return () => el.removeEventListener("wheel", onWheel);
    }, [ref, setZoom]);
}

export function OfficeBar(p: {
    hook: string;
    path: string;
    zoom: number;
    setZoom: (next: (zoom: number) => number) => void;
    /** the percent button's title: what 100% is */
    resetTitle: string;
    stale: boolean;
    /** a line for when the file on screen is up to date */
    note?: string | null;
    children?: ReactNode;
}) {
    const { hook, path, zoom, setZoom } = p;
    const data = (name: string) => ({ [`data-${hook}-${name}`]: "" });
    const line = p.stale ? STALE_LINE : p.note;
    return (
        <div {...data("bar")} className={HEAD_ROW}>
            {p.children}
            <span className="min-w-0 flex-1 truncate text-[11px] text-warning-soft">
                {line != null ? (
                    <span {...data(p.stale ? "stale" : "note")} title={line}>
                        {line}
                    </span>
                ) : null}
            </span>
            <button
                type="button"
                {...data("zoom-out")}
                aria-label="Zoom out"
                title="Zoom out"
                onClick={() => setZoom((z) => stepZoom(z, -1))}
                className={HEAD_ICON_BTN}
            >
                <ZoomOut size={14} aria-hidden />
            </button>
            <button
                type="button"
                {...data("zoom")}
                title={p.resetTitle}
                onClick={() => setZoom(() => 100)}
                className={cn(HEAD_ICON_BTN, "w-11 text-[11.5px] tabular-nums")}
            >
                {Math.round(zoom)}%
            </button>
            <button
                type="button"
                {...data("zoom-in")}
                aria-label="Zoom in"
                title="Zoom in"
                onClick={() => setZoom((z) => stepZoom(z, 1))}
                className={HEAD_ICON_BTN}
            >
                <ZoomIn size={14} aria-hidden />
            </button>
            <button type="button" data-file-os-open={path} onClick={() => getApi().openPath(path)} className={FILE_BTN}>
                Open
            </button>
        </div>
    );
}
