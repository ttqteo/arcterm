// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// The toolbar over a drawn diagram (Expand, Copy image), and the buttons the full-size viewer shares with it. Its own
// file so a Markdown view that draws a diagram loads these and not the viewer (mermaidviewer.tsx, a modal loaded on
// Expand): the viewer's ModalShell reaches the whole cockpit. Keep modals and views out of this file's imports
// (frontend/tauri/importgraph.test.ts walks them).

import { cn } from "@/util/util";
import { Camera, Check, Maximize2, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { COPY_HOLD_MS } from "./copyfeedback";
import { copyDiagramImage } from "./mermaidimage";

const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-accent";

type CopyState = "idle" | "busy" | "copied" | "failed";

// Copy image's outcome, held a moment like every copy control; a click while one is pending or showing is ignored
export function useDiagramCopy(): { state: CopyState; copy: (svg: SVGSVGElement | null) => void } {
    const [state, setState] = useState<CopyState>("idle");
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const busy = useRef(false);
    useEffect(() => () => (timer.current != null ? clearTimeout(timer.current) : undefined), []);
    const copy = useCallback((svg: SVGSVGElement | null) => {
        if (busy.current || svg == null) {
            return;
        }
        busy.current = true;
        setState("busy");
        copyDiagramImage(svg)
            .then(
                () => setState("copied"),
                (e) => {
                    console.warn("copy diagram image failed", e);
                    setState("failed");
                }
            )
            .finally(() => {
                timer.current = setTimeout(() => {
                    busy.current = false;
                    setState("idle");
                }, COPY_HOLD_MS);
            });
    }, []);
    return { state, copy };
}

function copyLabel(state: CopyState): string {
    return state === "copied" ? "Copied" : state === "failed" ? "Couldn't copy" : "Copy image";
}

export function ToolButton({
    label,
    onClick,
    children,
    tone,
}: {
    label: string;
    onClick: () => void;
    children: ReactNode;
    tone?: "ok" | "bad";
}) {
    return (
        <button
            type="button"
            aria-label={label}
            title={label}
            onClick={(e) => {
                e.stopPropagation();
                onClick();
            }}
            className={cn(
                "flex size-[26px] flex-none cursor-pointer items-center justify-center rounded-[6px] text-muted hover:bg-surface-hover hover:text-secondary",
                tone === "ok" && "text-success hover:text-success",
                tone === "bad" && "text-error hover:text-error",
                FOCUS_RING
            )}
        >
            {children}
        </button>
    );
}

export function CopyImageButton({ getSvg }: { getSvg: () => SVGSVGElement | null }) {
    const { state, copy } = useDiagramCopy();
    return (
        <ToolButton
            label={copyLabel(state)}
            onClick={() => copy(getSvg())}
            tone={state === "copied" ? "ok" : state === "failed" ? "bad" : undefined}
        >
            {state === "copied" ? (
                <Check size={14} aria-hidden />
            ) : state === "failed" ? (
                <X size={14} aria-hidden />
            ) : (
                <Camera size={14} aria-hidden />
            )}
        </ToolButton>
    );
}

// the toolbar over a diagram in the chat; it shows while the pointer is over the diagram or a button has focus
export function DiagramToolbar({ onExpand, getSvg }: { onExpand: () => void; getSvg: () => SVGSVGElement | null }) {
    return (
        <div
            data-mermaid-toolbar=""
            className="absolute right-[6px] top-[6px] flex gap-[2px] rounded-[8px] border border-edge-mid bg-surface-raised p-[2px] opacity-0 shadow-popover transition-opacity group-hover/diagram:opacity-100 focus-within:opacity-100"
        >
            <ToolButton label="Expand" onClick={onExpand}>
                <Maximize2 size={14} aria-hidden />
            </ToolButton>
            <CopyImageButton getSvg={getSvg} />
        </div>
    );
}
