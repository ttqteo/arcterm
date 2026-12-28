// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Where the reader left each file the Agent panel's File tab or a file window holds, per view (a pixel offset), and the file line they
// were on, so switching agents, tabs or Back and Forward comes back to it instead of the top, and switching between
// Diff and Source opens the other view at the same line. Keyed by the FileRef itself: a fresh open of the same file is
// a new ref and starts where its link points, and a ref dropped from the panel takes its places with it.

import type { FileRef, FileView } from "./agentrailtabs";

const places = new WeakMap<FileRef, Partial<Record<FileView, number>>>();

export function savedScroll(ref: FileRef, view: FileView): number | undefined {
    return places.get(ref)?.[view];
}

export function saveScroll(ref: FileRef, view: FileView, top: number): void {
    places.set(ref, { ...places.get(ref), [view]: top });
}

// For a view that is a plain scroller with all its lines drawn (the file window's Source and Diff): puts it back where
// this open of the file was left, and says whether there was such a place
export function restorePlace(el: { scrollTop: number }, ref: FileRef, view: FileView): boolean {
    const top = savedScroll(ref, view);
    if (top == null) {
        return false;
    }
    el.scrollTop = top;
    return true;
}

export function keepPlace(el: { scrollTop: number; clientHeight: number }, ref: FileRef, view: FileView): void {
    // a hidden scroller has no height and clamps to the top: not the reader's place
    if (el.clientHeight > 0) {
        saveScroll(ref, view, el.scrollTop);
    }
}

// The file line at the top of the view the reader scrolled last, and which view that was. A line of the working copy,
// the text Source shows; the Diff reads it off its new side. A view mounting after another view scrolled opens at
// that line, since a pixel of one view is not a pixel of the other (the Diff has removed lines and folds).
const tops = new WeakMap<FileRef, { view: FileView; line: number }>();

export function saveTopLine(ref: FileRef, view: FileView, line: number): void {
    tops.set(ref, { view, line });
}

export type StartPlace = { kind: "top"; top: number } | { kind: "line"; line: number };

export function startPlace(ref: FileRef, view: FileView): StartPlace | undefined {
    const t = tops.get(ref);
    if (t != null && t.view !== view) {
        return { kind: "line", line: t.line };
    }
    const top = savedScroll(ref, view);
    return top == null ? undefined : { kind: "top", top };
}

// A drawn row of a view that is not a code editor (the rendered markdown Diff): where it starts in the scroller's
// content, and the file line it starts at. Sorted by top.
export interface LineMark {
    top: number;
    line: number;
}

export function lineAt(marks: LineMark[], scrollTop: number): number | undefined {
    let line = marks[0]?.line;
    for (const m of marks) {
        if (m.top > scrollTop + 1) {
            break;
        }
        line = m.line;
    }
    return line;
}

export function topFor(marks: LineMark[], line: number): number {
    let top = 0;
    for (const m of marks) {
        if (m.line > line) {
            break;
        }
        top = m.top;
    }
    return top;
}

// One number per open: following the same file:line link again is a new ref, so a view keyed on this remounts and goes
// back to the line, where a key of the path and line would match the old one and leave the reader where they scrolled.
const opens = new WeakMap<FileRef, number>();
let lastOpen = 0;

export function openKey(ref: FileRef): number {
    let n = opens.get(ref);
    if (n == null) {
        n = ++lastOpen;
        opens.set(ref, n);
    }
    return n;
}
