// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The file window's title bar (docs/superpowers/specs/2026-12-14-file-window-design.md "The window's top"): the window has no
// frame of its own, so the page draws the file name to drag by, the Keep window on top pin, and minimize, maximize and
// close. A native Mac frame keeps its traffic lights (the host's `frame=mac`): the bar leaves them room and draws no
// buttons of its own. Like Sidecar's bar it may import only the Tauri window API: the page boots no cockpit.

import { cn } from "@/util/util";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Pin } from "lucide-react";
import { useRef, useState } from "react";

// the room the traffic lights take at the bar's left, as the main window's app bar leaves it
const MAC_LIGHTS_ROOM = "pl-[92px]";
const WINDOW_BTN = "flex h-full w-11 cursor-pointer items-center justify-center text-secondary hover:bg-surface-hover";

function windowAction(what: string, run: () => Promise<void>): () => void {
    return () => {
        run().catch((err) => console.error(`file window: ${what} failed`, err));
    };
}

// the Keep window on top pin: the host keeps each window's pin (file_window_pin), so a press shows only once the host has
// taken it, and a refusal leaves the state as it was
function usePin(initial: boolean): [boolean, () => void] {
    const [pinned, setPinned] = useState(initial);
    const held = useRef(initial);
    const toggle = () => {
        const next = !held.current;
        invoke("file_window_pin", { pinned: next })
            .then(() => {
                held.current = next;
                setPinned(next);
            })
            .catch((err) => console.error("file window: setting Keep window on top failed", err));
    };
    return [pinned, toggle];
}

export function FileWindowTitleBar({
    name,
    pinned: openedPinned,
    mac,
}: {
    name: string;
    pinned: boolean;
    mac: boolean;
}) {
    const [pinned, togglePin] = usePin(openedPinned);
    const win = getCurrentWindow();
    return (
        <div
            data-file-window-titlebar
            // "deep": the whole bar drags, the buttons opt out; the host's capability makes a double click maximize
            data-tauri-drag-region="deep"
            className={cn(
                "flex h-[38px] shrink-0 select-none items-center gap-2 border-b border-border bg-surface",
                mac ? `${MAC_LIGHTS_ROOM} pr-2` : "pl-3.5"
            )}
        >
            <span data-file-window-name className="min-w-0 flex-1 truncate text-[13px] font-medium text-secondary">
                {name}
            </span>
            <button
                type="button"
                data-file-window-pin
                aria-pressed={pinned}
                aria-label="Keep window on top"
                title={pinned ? "Keep window on top (on)" : "Keep window on top"}
                tabIndex={-1}
                onMouseDown={(e) => e.preventDefault()}
                onClick={togglePin}
                className={cn(
                    "flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[6px] border-0",
                    pinned
                        ? "bg-surface-selected text-primary"
                        : "bg-transparent text-muted hover:bg-surface-hover hover:text-secondary"
                )}
            >
                <Pin size={14} strokeWidth={1.8} aria-hidden />
            </button>
            {mac ? null : (
                <div className="flex h-full shrink-0 items-center">
                    <button
                        type="button"
                        data-file-window-min
                        aria-label="Minimize"
                        tabIndex={-1}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={windowAction("minimizing", () => win.minimize())}
                        className={WINDOW_BTN}
                    >
                        &#x2013;
                    </button>
                    {/* no is-maximized in the capability: one glyph, one name */}
                    <button
                        type="button"
                        data-file-window-max
                        aria-label="Maximize or restore"
                        tabIndex={-1}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={windowAction("toggling maximize", () => win.toggleMaximize())}
                        className={WINDOW_BTN}
                    >
                        &#x25A1;
                    </button>
                    <button
                        type="button"
                        data-file-window-close
                        aria-label="Close"
                        tabIndex={-1}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={windowAction("closing", () => win.close())}
                        className="flex h-full w-11 cursor-pointer items-center justify-center text-secondary hover:bg-error hover:text-white"
                    >
                        &#x2715;
                    </button>
                </div>
            )}
        </div>
    );
}
