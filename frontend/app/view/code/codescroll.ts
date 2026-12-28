// frontend/app/view/code/codescroll.ts
// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Pure: where a rendered document (a markdown, TeX or HTML Preview), a Diff or the side column's Source was scrolled to,
// so leaving the file or the surface and coming back lands where the reader left it. The main column's Source editor
// keeps its own through Monaco's view state (codeviewer.tsx); the rest unmount with the surface, so their offset is kept
// here, keyed by view mode and absolute path. An HTML page is out of the app's reach in its frame, so it reports its own scroll and takes
// a kept one back by message (htmlframe.tsx, pkg/htmlserve's scrollScript).

import { remember } from "./codeeditorcache";

const KEPT_SCROLLS = 50;

const scrolls = new Map<string, number>();

export function scrollKey(mode: string, abs: string): string {
    return `${mode}:${abs}`;
}

export function keepScroll(key: string, top: number): void {
    remember(scrolls, key, top, KEPT_SCROLLS);
}

export function keptScroll(key: string): number | null {
    return scrolls.get(key) ?? null;
}

// a document renders over a few frames (images, math, diagrams), so an offset is restored only once the document is
// tall enough to hold it; until then the caller tries again next frame
export function applyScroll(
    el: { scrollTop: number; scrollHeight: number; clientHeight: number },
    top: number
): boolean {
    if (el.scrollHeight - el.clientHeight < top) {
        return false;
    }
    el.scrollTop = top;
    return true;
}

// what trackEditorScroll needs of a Monaco editor
export interface ScrollEditor {
    setScrollTop(top: number): void;
    getLayoutInfo(): { height: number };
    onDidScrollChange(listener: (e: { scrollTop: number; scrollTopChanged: boolean }) => void): { dispose(): void };
}

// Opens a read-only editor where the last one under `key` was scrolled, and keeps its place from then on. `restore` puts
// it back again, for a text whose height changes after the mount (a diff, once it is computed).
export function trackEditorScroll(ed: ScrollEditor, key: string): { restore(): void; dispose(): void } {
    const top = keptScroll(key);
    const restore = () => {
        if (top != null) {
            ed.setScrollTop(top);
        }
    };
    // before the listener: a text still too short clamps the offset, which is not where the reader was
    restore();
    const scrolled = ed.onDidScrollChange((e) => {
        // a hidden editor lays out at no height and clamps to the top: not the reader's place either
        if (e.scrollTopChanged && ed.getLayoutInfo().height > 0) {
            keepScroll(key, e.scrollTop);
        }
    });
    return { restore, dispose: () => scrolled.dispose() };
}

// the messages pkg/htmlserve's scrollScript sends and takes
export const PAGE_SCROLL = "arc-html-scroll";
export const PAGE_RESTORE = "arc-html-restore";
export const PAGE_TOP = "arc-html-top";

// the offset an HTML preview reported, or null for any other message a page posts to its parent
export function pageScrollReport(data: unknown): number | null {
    if (typeof data !== "object" || data == null) {
        return null;
    }
    const { type, y } = data as { type?: unknown; y?: unknown };
    return type === PAGE_SCROLL && typeof y === "number" && Number.isFinite(y) && y >= 0 ? y : null;
}

export function clearKeptScrolls(): void {
    scrolls.clear();
}
