// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// When a board drawn small in an iframe (the Chat's Canvas card, the brainstorm rails) has drawn its page, so the tile
// shows its placeholder until then rather than an empty dark box. A .dc.html board is drawn by the design runtime
// (skills/design/support.js), which hides its template, loads React from a CDN and only then draws: its frame's load
// comes before that, so the tile waits for the runtime's __dc_booted message instead. Any other page has drawn when its
// frame loads. A .dc.html written without the runtime never says so, so a board that has loaded shows anyway after
// BOOT_GRACE_MS.

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

const BOOT_MESSAGE = "__dc_booted";
// how long a loaded .dc.html board may take to boot before the tile shows it as it is
const BOOT_GRACE_MS = 3000;

// true for a board the design runtime draws, which says so by message once it has
export function waitsForBoot(name: string): boolean {
    return name.toLowerCase().endsWith(".dc.html");
}

export function isBootMessage(data: unknown): boolean {
    return typeof data === "object" && data != null && (data as { type?: unknown }).type === BOOT_MESSAGE;
}

// the load the drawn state belongs to: a new src or a reload starts the wait again
export function loadKey(src: string | null, reloadKey: number): string | null {
    return src == null ? null : `${reloadKey}:${src}`;
}

export function useBoardDrawn(
    name: string,
    src: string | null,
    reloadKey = 0
): { frameRef: RefObject<HTMLIFrameElement | null>; drawn: boolean; onLoad: () => void } {
    const frameRef = useRef<HTMLIFrameElement>(null);
    const key = loadKey(src, reloadKey);
    // the load that has drawn, so a state left from the previous src never shows the new one as drawn
    const [drawnFor, setDrawnFor] = useState<string | null>(null);
    const boot = waitsForBoot(name);
    // the load event of a board that waits for its boot, so the grace starts from it
    const [loadedFor, setLoadedFor] = useState<string | null>(null);
    useEffect(() => {
        if (key == null || !boot) {
            return;
        }
        const onMessage = (e: MessageEvent) => {
            if (e.source != null && e.source === frameRef.current?.contentWindow && isBootMessage(e.data)) {
                setDrawnFor(key);
            }
        };
        window.addEventListener("message", onMessage);
        return () => window.removeEventListener("message", onMessage);
    }, [key, boot]);
    useEffect(() => {
        if (key == null || loadedFor !== key) {
            return;
        }
        const t = setTimeout(() => setDrawnFor(key), BOOT_GRACE_MS);
        return () => clearTimeout(t);
    }, [key, loadedFor]);
    const onLoad = useCallback(() => {
        if (key != null) {
            if (boot) {
                setLoadedFor(key);
            } else {
                setDrawnFor(key);
            }
        }
    }, [key, boot]);
    return { frameRef, drawn: key != null && drawnFor === key, onLoad };
}
