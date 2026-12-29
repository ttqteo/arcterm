// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// A Marp deck (marpdeck.ts isMarpDoc) previewed as its slides, one under the other. The app draws them from the text it
// holds, an unsaved draft included, and hands them to a page wavesrv serves at the deck's folder (pkg/htmlserve deck.go),
// where the images beside the file load and no script of a slide runs. One frame for the Code surface, the Agent
// panel's File tab and the file window.

import { getApi, openLink } from "@/app/store/global";
import { DECK_FEED, deckLink } from "@/app/view/code/marpdeck";
import type { DrawnDeck } from "@/app/view/code/marprender";
import { fireAndForget } from "@/util/util";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { HtmlFrame } from "./htmlframe";

// a deck on screen waits for a pause in the typing before it is drawn again: Marp reads the whole text each time
const REDRAW_MS = 200;

type Drawn = { path: string; feed: DrawnDeck & { type: typeof DECK_FEED } } | { path: string; error: string };

// from the app's API, not the zoom atom: a file window never fills `atoms`
const onZoom = (changed: () => void) => getApi().onZoomFactorChange(changed);
const appZoom = () => getApi().getZoomFactor();

function onPageMessage(data: unknown): void {
    const href = deckLink(data);
    if (href != null) {
        fireAndForget(() => openLink(href));
    }
}

export function DeckFrame({
    path,
    text,
    title,
    ...data
}: {
    path: string;
    text: string;
    title: string;
    [dataAttr: `data-${string}`]: string | boolean | undefined;
}) {
    const [drawn, setDrawn] = useState<Drawn | null>(null);
    const shownPath = useRef<string | null>(null);
    // the page cannot read the webview's zoom, and on a Mac its slides are sized by it (deck.go deckScript)
    const zoom = useSyncExternalStore(onZoom, appZoom);
    const feed = useMemo(() => (drawn != null && "feed" in drawn ? { ...drawn.feed, zoom } : undefined), [drawn, zoom]);
    useEffect(() => {
        let live = true;
        const draw = async () => {
            try {
                const { renderDeck } = await import("@/app/view/code/marprender");
                if (live) {
                    setDrawn({ path, feed: { type: DECK_FEED, ...renderDeck(text) } });
                    shownPath.current = path;
                }
            } catch (e) {
                if (live) {
                    setDrawn({ path, error: String(e instanceof Error ? e.message : e) });
                }
            }
        };
        const timer = window.setTimeout(() => fireAndForget(draw), shownPath.current === path ? REDRAW_MS : 0);
        return () => {
            live = false;
            window.clearTimeout(timer);
        };
    }, [path, text]);
    if (drawn == null || drawn.path !== path) {
        return null;
    }
    if ("error" in drawn) {
        return (
            <div className="flex flex-1 items-center justify-center px-10 text-center text-[12px] text-muted">
                Could not draw these slides: {drawn.error}
            </div>
        );
    }
    // keyed by file: the decks of one folder share a page address, so without it the frame would not see a new one load
    return (
        <HtmlFrame key={path} {...data} data-deck path={path} title={title} feed={feed} onPageMessage={onPageMessage} />
    );
}
