// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// An HTML file on disk rendered as the page it is, in an iframe served from its own folder by wavesrv
// (HtmlPreviewServeCommand), so its relative images, styles and scripts load. One frame for the Code surface and
// the Agent panel's File tab.
//
// Where the page was scrolled is kept per file (codescroll.ts), so leaving it for another file or surface, or an
// agent rewriting it, reopens it where the reader was. The page is at wavesrv's origin, out of the app's reach, so
// the script htmlserve adds to it reports its scroll here and takes the kept one back once it has loaded.

import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import {
    PAGE_RESTORE,
    PAGE_TOP,
    keepScroll,
    keptScroll,
    pageScrollReport,
    scrollKey,
} from "@/app/view/code/codescroll";
import { getWebServerEndpoint } from "@/util/endpoints";
import { cn } from "@/util/util";
import { useEffect, useRef, useState } from "react";

// the served path never changes for a file while wavesrv runs, so each is asked for once
const served = new Map<string, Promise<string>>();

// the URL path wavesrv serves a file at (its token and the escaped file name), to put after getWebServerEndpoint();
// Chat's inline visual (chatvisualview.tsx) frames a page the same way
export function servedPath(path: string): Promise<string> {
    let p = served.get(path);
    if (p == null) {
        p = RpcApi.HtmlPreviewServeCommand(TabRpcClient, path);
        // a refusal (the file was deleted, then comes back) is asked again next time
        p.catch(() => served.delete(path));
        served.set(path, p);
    }
    return p;
}

// the app's color-scheme for a page's root (htmlserve.go bridgeScript): a frame whose scheme differs from the app's is
// drawn on an opaque canvas, never see-through
function schemeHash(): string {
    const scheme = getComputedStyle(document.documentElement).colorScheme.trim().split(/\s+/)[0];
    return scheme === "dark" || scheme === "light" ? `#arc-scheme=${scheme}` : "";
}

// back to the top of a frame's page, which only the page itself can scroll
export function frameToTop(frame: HTMLIFrameElement): void {
    if (frame.src !== "") {
        frame.contentWindow?.postMessage({ type: PAGE_TOP }, new URL(frame.src).origin);
    }
}

// `version` reloads the page when the file is rewritten at the same path; data-* attributes pass through so each
// caller keeps its own test hook. `feed` is for a page the app fills in (deckframe.tsx): the message is posted once the
// page has loaded and again each time it changes, and the page is drawn on the app's own background. `onPageMessage`
// hears every message the page posts.
export function HtmlFrame({
    path,
    version,
    title,
    feed,
    onPageMessage,
    ...data
}: {
    path: string;
    version?: number | string;
    title: string;
    feed?: object;
    onPageMessage?: (data: unknown) => void;
    [dataAttr: `data-${string}`]: string | boolean | undefined;
}) {
    const [src, setSrc] = useState<{ path: string; url: string } | null>(null);
    const [error, setError] = useState<string | null>(null);
    const frameRef = useRef<HTMLIFrameElement>(null);
    // a page's reports count only once its kept offset is back: one it scrolls to while loading (an #anchor) would
    // otherwise overwrite where the reader was. Only its first load takes the offset back, not a page in its folder
    // the reader follows a link to
    const restoredRef = useRef(false);
    // the frame stays invisible until its page has loaded: its canvas is white (a page with no background is drawn
    // on white), and a new frame (each file switch) would otherwise flash that white before the page paints
    const [loadedUrl, setLoadedUrl] = useState<string | null>(null);
    const key = scrollKey("html", path);
    const fed = feed != null;
    const url =
        src == null || src.path !== path
            ? null
            : version == null
              ? src.url
              : `${src.url}?v=${encodeURIComponent(String(version))}`;
    useEffect(() => {
        restoredRef.current = false;
    }, [url]);
    useEffect(() => {
        const onMessage = (e: MessageEvent) => {
            const frame = frameRef.current;
            if (frame == null || e.source !== frame.contentWindow) {
                return;
            }
            onPageMessage?.(e.data);
            if (!restoredRef.current) {
                return;
            }
            const y = pageScrollReport(e.data);
            if (y != null) {
                keepScroll(key, y);
            }
        };
        window.addEventListener("message", onMessage);
        return () => window.removeEventListener("message", onMessage);
    }, [key, onPageMessage]);
    useEffect(() => {
        if (feed != null && url != null && loadedUrl === url) {
            frameRef.current?.contentWindow?.postMessage(feed, new URL(url).origin);
        }
    }, [feed, url, loadedUrl]);
    useEffect(() => {
        let live = true;
        setError(null);
        servedPath(path).then(
            (p) => live && setSrc({ path, url: getWebServerEndpoint() + p + (fed ? schemeHash() : "") }),
            (e) => live && setError(String(e?.message ?? e))
        );
        return () => {
            live = false;
        };
    }, [path, fed]);
    if (error != null) {
        return (
            <div className="flex flex-1 items-center justify-center px-10 text-center text-[12px] text-muted">
                Could not preview this page: {error}
            </div>
        );
    }
    if (url == null) {
        return null;
    }
    return (
        <iframe
            {...data}
            ref={frameRef}
            key={url}
            title={title}
            src={url}
            onLoad={() => {
                setLoadedUrl(url);
                if (restoredRef.current) {
                    return;
                }
                restoredRef.current = true;
                const y = keptScroll(key);
                if (y != null && y > 0) {
                    frameRef.current?.contentWindow?.postMessage({ type: PAGE_RESTORE, y }, new URL(url).origin);
                }
            }}
            // the page runs its own scripts (a slide deck's navigation) at wavesrv's origin, never the app's, and
            // reaches nothing but its own folder: the token in its path is not the auth key
            sandbox="allow-scripts allow-same-origin"
            className={cn("min-h-0 w-full flex-1 border-0", !fed && "bg-page-canvas", loadedUrl !== url && "invisible")}
        />
    );
}
