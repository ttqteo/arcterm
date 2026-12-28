// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Records where a rendered preview (markdown, TeX) is scrolled and puts it back on the next mount (codescroll.ts). One
// wrapper for Code's main column and its side column, which keep their places under keys of their own.

import { useEffect, useRef, type ReactNode } from "react";
import { applyScroll, keepScroll, keptScroll } from "./codescroll";

// the element a preview scrolls: the markdown document's scroller (element/markdown.tsx) or the TeX preview's root
const PREVIEW_SCROLLER = "[data-markdown-scroll], [data-tex-preview]";
const RESTORE_FRAMES = 30; // about half a second for the document to reach its height

export function KeptScroll({ id, children }: { id: string; children: ReactNode }) {
    const ref = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const target = keptScroll(id);
        if (target == null || target <= 0) {
            return;
        }
        let frames = 0;
        let raf = 0;
        const step = () => {
            const el = ref.current?.querySelector<HTMLElement>(PREVIEW_SCROLLER);
            if (el != null && applyScroll(el, target)) {
                return;
            }
            if (++frames < RESTORE_FRAMES) {
                raf = requestAnimationFrame(step);
            } else if (el != null) {
                el.scrollTop = target; // as far as the document now goes
            }
        };
        raf = requestAnimationFrame(step);
        // the reader scrolling first wins over a restore still waiting for the document to grow
        const stop = () => cancelAnimationFrame(raf);
        const host = ref.current;
        host?.addEventListener("wheel", stop, { once: true, passive: true });
        host?.addEventListener("pointerdown", stop, { once: true });
        host?.addEventListener("keydown", stop, { once: true });
        return () => {
            stop();
            host?.removeEventListener("wheel", stop);
            host?.removeEventListener("pointerdown", stop);
            host?.removeEventListener("keydown", stop);
        };
    }, [id]);
    return (
        <div
            ref={ref}
            className="h-full min-h-0"
            // scroll does not bubble; the capture phase sees the inner scroller's
            onScrollCapture={(e) => {
                const el = e.target as HTMLElement;
                if (el.matches?.(PREVIEW_SCROLLER)) {
                    keepScroll(id, el.scrollTop);
                }
            }}
        >
            {children}
        </div>
    );
}
