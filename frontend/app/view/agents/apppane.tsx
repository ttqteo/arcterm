// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// A pinned app's page, shown on the Agent surface in place of its (still mounted, hidden) terminal: the page once it
// answers, a waiting card before. Its header is the terminal's (TerminalPaneHead: Page | Log, Back, Forward, Reload,
// Home, Open in browser, state line, Restart, Stop or Start). What it shows is appmodel.ts's; the state is appstore.ts's.
//
// The page is not drawn here but by AppFrames in the shell, over the slot AppPane leaves for it: a frame under
// display:none (the Agent surface off screen, the terminal stack under History) loses its scroll, and one unmounted
// loads afresh. So each open app's frame stays loaded where it was, invisible while out of sight, until its idle limit.
// The agents' localhost pages (pagepane.tsx) are drawn by AppFrames the same way, after the apps'.

import { globalStore } from "@/app/store/jotaiStore";
import { cn } from "@/util/util";
import { useAtomValue } from "jotai";
import { useEffect, useLayoutEffect, useRef, useState, type Ref } from "react";
import { appFrameName, appFrameRect, appShows, appWaitLine, keptAppFrames, type AppState } from "./appmodel";
import {
    appLoadingAtom,
    appSeenAtom,
    appSlotAtom,
    appStatesAtom,
    lastAppRect,
    setAppLoading,
    setAppSlot,
    setAppView,
    shownAppTab,
    type AppRect,
    type AppSlot,
} from "./appstore";
import { frameLoad, hasFrame, pageFrameKey, pageFrameName, pageHost, type Page } from "./pagemodel";
import { pagesAtom, trackPageAddress } from "./pagestore";
import { toolsStatusAtom } from "./toolsstore";

// how often a page out of sight is checked against the idle limit, so it goes about a minute after it left
const IDLE_CHECK_MS = 5_000;
// what a page's frame may do: no navigating the cockpit's own window (no allow-top-navigation)
const PAGE_SANDBOX = "allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads";

function useNow(on: boolean, everyMs: number): number {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        if (!on) {
            return;
        }
        const id = setInterval(() => setNow(Date.now()), everyMs);
        return () => clearInterval(id);
    }, [on, everyMs]);
    return now;
}

function sameRect(a: AppRect | null, b: AppRect | null): boolean {
    return (
        a === b ||
        (a != null && b != null && a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height)
    );
}

// The place the page takes: its rect on screen, null while it has none (display:none above it). Two surfaces can hold a
// slot for the same service (Agent's pane and the app surface), and the Agent one stays mounted under display:none: so
// an inactive one neither measures nor publishes, and one going away clears the atom only if it still holds its own slot.
export function AppSlotView({ tabId, active = true }: { tabId: string; active?: boolean }) {
    const ref = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        if (!active) {
            return;
        }
        const el = ref.current!;
        let mine: AppSlot | null = null;
        const measure = () => {
            const r = el.getBoundingClientRect();
            const rect =
                r.width > 0 && r.height > 0 ? { left: r.left, top: r.top, width: r.width, height: r.height } : null;
            if (mine == null || globalStore.get(appSlotAtom) !== mine || !sameRect(mine.rect, rect)) {
                mine = { tabId, rect };
                setAppSlot(mine);
            }
        };
        measure();
        const ro = new ResizeObserver(measure);
        ro.observe(el);
        window.addEventListener("resize", measure);
        return () => {
            ro.disconnect();
            window.removeEventListener("resize", measure);
            if (mine != null && globalStore.get(appSlotAtom) === mine) {
                setAppSlot(null);
            }
        };
    }, [tabId, active]);
    return <div ref={ref} data-app-slot={tabId} className="min-h-0 w-full flex-1" />;
}

export function AppPane({ tabId, state, active = true }: { tabId: string; state: AppState; active?: boolean }) {
    const name = useAtomValue(toolsStatusAtom)?.find((t) => t.id === state.toolId)?.name ?? state.toolId;
    const shows = appShows(state);
    const now = useNow(shows === "waiting", 1000);
    if (shows === "page") {
        return <AppSlotView tabId={tabId} active={active} />;
    }
    return (
        <div data-app-waiting={tabId} className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
            <div className="flex items-center gap-2 text-[14px] font-semibold text-primary">
                <span aria-hidden className="h-[8px] w-[8px] animate-pulse rounded-full bg-accent" />
                Starting {name}
            </div>
            <div className="text-[12.5px] tabular-nums text-muted">{appWaitLine(state, now)}</div>
            <button
                type="button"
                data-app-show-log
                onClick={() => setAppView(tabId, "log")}
                className="cursor-pointer border-0 bg-transparent p-0 text-[12px] text-accent-soft hover:text-accent"
            >
                Show the log
            </button>
        </div>
    );
}

// Every open app's and agent's page that is kept loaded (keptAppFrames): the one on screen over its slot, the rest
// invisible and off the window at the size they last showed (appFrameRect), so each keeps its page and its scroll. In
// the shell, mounted once.
export function AppFrames() {
    const states = useAtomValue(appStatesAtom);
    const pages = useAtomValue(pagesAtom);
    const slot = useAtomValue(appSlotAtom);
    const seen = useAtomValue(appSeenAtom);
    const loading = useAtomValue(appLoadingAtom);
    const tools = useAtomValue(toolsStatusAtom);
    const shown = shownAppTab(slot);
    const [now, setNow] = useState(() => Date.now());
    const kept = keptAppFrames(states, shown, seen, now);
    const pageStates = Object.fromEntries(
        Object.entries(pages).map(([id, p]) => [
            pageFrameKey(id),
            { phase: hasFrame(p.port) ? ("open" as const) : ("starting" as const) },
        ])
    );
    const keptPages = keptAppFrames(pageStates, shown, seen, now);
    const outOfSight = [...kept, ...keptPages].some((id) => id !== shown);
    // the idle limit is checked only while a page is out of sight
    useEffect(() => {
        if (!outOfSight) {
            return;
        }
        const id = setInterval(() => setNow(Date.now()), IDLE_CHECK_MS);
        return () => clearInterval(id);
    }, [outOfSight]);
    const rectOf = (key: string) => (key === shown ? slot!.rect! : lastAppRect(key));
    return (
        <>
            {kept.map((id) => {
                const s = states[id];
                return (
                    <AppFrame
                        // Home bumps reloads: a new frame loads the app's own url afresh
                        key={`${id}:${s.reloads}`}
                        frameKey={id}
                        name={appFrameName(id)}
                        url={s.url}
                        title={tools?.find((t) => t.id === s.toolId)?.name ?? s.toolId}
                        on={id === shown}
                        rect={rectOf(id)}
                    />
                );
            })}
            {Object.entries(pages)
                .filter(([id]) => keptPages.includes(pageFrameKey(id)))
                .map(([id, page]) => (
                    <PageFrame
                        // another host or port opened by us is another frame. Not keyed by the host: a link followed in
                        // the frame changes page.url's host too, and a new frame would load it twice and lose Back
                        key={`${pageFrameKey(id)}:${page.frame}`}
                        agentId={id}
                        page={page}
                        on={pageFrameKey(id) === shown}
                        rect={rectOf(pageFrameKey(id))}
                    />
                ))}
            {/* after every frame, so a bar coming or going never moves a frame in the DOM, which would reload it */}
            {shown != null && loading[shown] && (kept.includes(shown) || keptPages.includes(shown)) ? (
                <AppLoadingBar rect={slot!.rect!} />
            ) : null}
        </>
    );
}

// An agent's page. It loads the kept address when it mounts and again at each new `nav`; a tracked address changes
// `page.url` alone and never touches the frame.
function PageFrame({ agentId, page, on, rect }: { agentId: string; page: Page; on: boolean; rect: AppRect | null }) {
    const key = pageFrameKey(agentId);
    const frame = useRef<HTMLIFrameElement>(null);
    const [mounted, setMounted] = useState(() => ({ src: page.url, gen: 0 }));
    const loadedNav = useRef(page.nav);
    // the address before this render's: what the frame holds when a new nav arrives
    const held = useRef(page.url);
    useLayoutEffect(() => {
        if (page.nav === loadedNav.current) {
            return;
        }
        loadedNav.current = page.nav;
        const load = frameLoad(held.current, page.url);
        if (load !== "anchor") {
            setAppLoading(key, true);
        }
        if (load === "remount") {
            setMounted((m) => ({ src: page.url, gen: m.gen + 1 }));
        } else {
            frame.current!.src = page.url;
        }
    }, [page.nav]);
    useLayoutEffect(() => {
        held.current = page.url;
    }, [page.url]);
    return (
        <AppFrame
            key={mounted.gen}
            frameRef={frame}
            frameKey={key}
            name={pageFrameName(agentId)}
            url={mounted.src}
            title={`Page ${pageHost(page.url)}`}
            sandbox={PAGE_SANDBOX}
            on={on}
            rect={rect}
            onLoaded={() => void trackPageAddress(agentId)}
        />
    );
}

function AppFrame({
    frameRef,
    frameKey,
    name,
    url,
    title,
    sandbox,
    on,
    rect,
    onLoaded,
}: {
    frameRef?: Ref<HTMLIFrameElement>;
    frameKey: string;
    name: string;
    url: string;
    title: string;
    sandbox?: string;
    on: boolean;
    rect: AppRect | null;
    onLoaded?: () => void;
}) {
    // loading from the mount, before the frame can fire its load (a layout effect runs before any task does)
    useLayoutEffect(() => {
        setAppLoading(frameKey, true);
        return () => setAppLoading(frameKey, false);
    }, [frameKey]);
    return (
        <iframe
            ref={frameRef}
            data-app-frame={frameKey}
            data-app-frame-shown={on ? "true" : undefined}
            // beside a Chat a page on screen is the right panel's, which Chat spotlight fades and lights with it
            data-spot-region="panel"
            data-spot="panel"
            name={name}
            sandbox={sandbox}
            src={url}
            title={title}
            allow="clipboard-read; clipboard-write"
            aria-hidden={on ? undefined : true}
            tabIndex={on ? undefined : -1}
            style={appFrameRect(rect, on) ?? undefined}
            onLoad={() => {
                setAppLoading(frameKey, false);
                onLoaded?.();
            }}
            // a page with no background of its own reads as it does in a browser: on white, not on the
            // cockpit's dark. Out of sight it is invisible, not display:none, which would lose its scroll.
            className={cn("fixed border-0 bg-page-canvas", !on && "invisible")}
        />
    );
}

// A browser's loading line along the top of the page on screen, the page it had staying in view under it. Reduced
// motion keeps the faint track without the sweep.
function AppLoadingBar({ rect }: { rect: AppRect }) {
    return (
        <div
            data-app-loading
            data-spot="panel"
            aria-hidden
            style={{ left: rect.left, top: rect.top, width: rect.width }}
            className="pointer-events-none fixed h-[2px] overflow-hidden bg-accent/25"
        >
            <div className="h-full w-[26%] animate-[flowBar_1.9s_linear_infinite] bg-gradient-to-r from-transparent via-accent to-transparent motion-reduce:animate-none" />
        </div>
    );
}
