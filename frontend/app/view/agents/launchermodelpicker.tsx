// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The New agent dialog's Model menu, on the title row of a claude launch: the chat footer's model menu (chatfooter.tsx
// ModelChip) for a launch. Default (no flag, Claude Code decides), the four current models (1–4 pick one while it is
// open, Alt+M steps through them shut), then Effort and More models as submenus opening to its left. A pick is for this
// launch only (launchermodel.ts) and never changes the default in ~/.claude/settings.json.
//
// The dialog clips what overflows it (ModalShell's overflow-hidden), and a short one would cut the menu off, so the
// panels are portaled to the body, fixed under the button (ModalShell lets a popover portaled out of its panel take its
// own Escape, and closes only on a press on its scrim). A panel taller than the window's room below scrolls. The main
// panel and the submenus are siblings in one box, as the chat footer has them, so each frosts what is behind.

import { PopoverReveal } from "@/app/element/popoverreveal";
import { globalStore } from "@/app/store/jotaiStore";
import { cn } from "@/util/util";
import { Check, ChevronDown, ChevronRight } from "lucide-react";
import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { EffortRows, MENU_CAPTION, menuRow } from "./chatfooter";
import { MODEL_CHOICES, MORE_MODEL_CHOICES } from "./chatfootermodel";
import { launchEffortLabel, launchModelLabel, type LaunchEffort, type LaunchModel } from "./launchermodel";
import { launcherEffortAtom, launcherModelAtom, launcherModelMenuAtom } from "./launcherstore";

type Sub = "effort" | "more";

const PANEL = "rounded-[10px] border border-edge-mid frost p-[6px] shadow-popover overflow-y-auto";
// beside the main panel's left edge, tops level
const SUBMENU = cn("absolute right-[calc(100%+5px)] top-0 z-10", PANEL);
// the gap between the button and the menu, and the room kept under the menu's bottom
const GAP = 4;
const WINDOW_PAD = 8;

export function pickLaunchModel(id: LaunchModel): void {
    globalStore.set(launcherModelAtom, id);
    globalStore.set(launcherModelMenuAtom, false);
}

// one model row: its name (and a note), and at the right the check when it is picked, else its number key
function ModelRow({
    id,
    label,
    note,
    on,
    digit,
    onHover,
}: {
    id: LaunchModel;
    label: string;
    note?: string;
    on: boolean;
    digit?: number;
    onHover?: () => void;
}) {
    return (
        <button
            type="button"
            role="menuitemradio"
            aria-checked={on}
            tabIndex={-1}
            data-launcher-model-item={id}
            onPointerEnter={onHover}
            onClick={() => pickLaunchModel(id)}
            className={menuRow(on)}
        >
            <span className="min-w-0 flex-1 truncate text-left">{label}</span>
            {note ? <span className="flex-none text-[11.5px] text-muted">{note}</span> : null}
            <span className="flex w-[14px] flex-none justify-center text-[12px] tabular-nums text-ink-faint">
                {on ? <Check size={13} aria-hidden className="text-primary" /> : digit}
            </span>
        </button>
    );
}

// a row that opens a submenu: its name, the pick in use at the right, and a chevron; hover or a press opens it
function SubmenuRow({
    name,
    label,
    value,
    sub,
    setSub,
}: {
    name: Sub;
    label: string;
    value: string;
    sub: Sub | null;
    setSub: (s: Sub | null) => void;
}) {
    const on = sub === name;
    return (
        <button
            type="button"
            role="menuitem"
            aria-haspopup="menu"
            aria-expanded={on}
            tabIndex={-1}
            data-launcher-opens-sub={name}
            onPointerEnter={() => setSub(name)}
            onClick={() => setSub(on ? null : name)}
            className={menuRow(on)}
        >
            <span className="min-w-0 flex-1 truncate text-left">{label}</span>
            {value !== "" ? <span className="flex-none text-[12px] text-muted">{value}</span> : null}
            <ChevronRight size={13} aria-hidden className="flex-none text-muted" />
        </button>
    );
}

export function LaunchModelPicker({
    current,
    effort,
    chord,
    open,
}: {
    current: LaunchModel;
    effort: LaunchEffort;
    chord: string;
    open: boolean;
}) {
    const setOpen = (v: boolean) => globalStore.set(launcherModelMenuAtom, v);
    const [sub, setSub] = useState<Sub | null>(null);
    // where the box stands: under the button, right edges level, and the room below it
    const [at, setAt] = useState<{ top: number; right: number; room: number } | null>(null);
    const trigger = useRef<HTMLButtonElement>(null);
    const box = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        if (!open) {
            setSub(null);
            return;
        }
        const r = trigger.current?.getBoundingClientRect();
        if (r == null) {
            return;
        }
        const top = r.bottom + GAP;
        setAt({ top, right: window.innerWidth - r.right, room: Math.max(0, window.innerHeight - top - WINDOW_PAD) });
    }, [open]);
    const fit: CSSProperties | undefined = at == null ? undefined : { maxHeight: at.room };
    const more = MORE_MODEL_CHOICES.find((c) => c.id === current);
    const effortLabel = launchEffortLabel(effort);
    const pickEffort = (level: LaunchEffort | "auto") => {
        globalStore.set(launcherEffortAtom, level === "auto" ? "default" : level);
        setOpen(false);
    };
    return (
        <div
            className="relative shrink-0"
            onBlur={(e) => {
                // the portaled panels are outside this box in the DOM, though their blur bubbles here
                const to = e.relatedTarget as Node | null;
                if (!e.currentTarget.contains(to) && !box.current?.contains(to)) {
                    setOpen(false);
                }
            }}
        >
            <button
                ref={trigger}
                type="button"
                tabIndex={-1}
                data-launcher-model={current}
                data-launcher-effort={effort}
                aria-haspopup="menu"
                aria-expanded={open}
                title={`Run this agent on another model or effort, this launch only (${chord})`}
                onClick={() => setOpen(!open)}
                className={cn(
                    "flex cursor-pointer items-center gap-1 rounded-[6px] px-1.5 py-[3px] text-[12px]",
                    open ? "bg-accentbg text-accent-soft" : "text-muted hover:bg-surface-hover hover:text-primary"
                )}
            >
                <span>Model: {launchModelLabel(current)}</span>
                {effortLabel !== "" ? <span className="text-ink-faint">{effortLabel}</span> : null}
                <span className="font-mono text-[10px] text-ink-faint">{chord}</span>
                <ChevronDown size={12} strokeWidth={2} className="shrink-0" />
            </button>
            {/* it reveals from the button's corner (DESIGN.md Motion); Alt+M changes the pick without it */}
            {createPortal(
                <div
                    ref={box}
                    data-launcher-model-box
                    className="fixed z-[80] w-[248px]"
                    style={at == null ? { visibility: "hidden" } : { top: at.top, right: at.right }}
                >
                    <PopoverReveal open={open} origin="top right" className={PANEL} style={fit}>
                        <div role="menu" aria-label="Model" data-launcher-model-menu>
                            <div className={MENU_CAPTION}>Model</div>
                            <ModelRow
                                id="default"
                                label="Default"
                                note="Claude Code decides"
                                on={current === "default"}
                                onHover={() => setSub(null)}
                            />
                            {MODEL_CHOICES.map((c, i) => (
                                <ModelRow
                                    key={c.id}
                                    id={c.id}
                                    label={c.label}
                                    on={c.id === current}
                                    digit={i + 1}
                                    onHover={() => setSub(null)}
                                />
                            ))}
                            <div className="mx-2 my-[5px] h-px bg-edge-mid" />
                            <SubmenuRow name="effort" label="Effort" value={effortLabel} sub={sub} setSub={setSub} />
                            <SubmenuRow
                                name="more"
                                label="More models"
                                value={more?.label ?? ""}
                                sub={sub}
                                setSub={setSub}
                            />
                        </div>
                    </PopoverReveal>
                    <PopoverReveal
                        open={open && sub === "effort"}
                        origin="top right"
                        className={cn(SUBMENU, "w-[260px]")}
                        style={fit}
                    >
                        <div role="menu" aria-label="Effort" data-launcher-submenu="effort">
                            <EffortRows
                                effort={effort === "default" ? null : effort}
                                onPick={pickEffort}
                                autoOn={effort === "default"}
                                foot="Adds --effort to this launch"
                            />
                        </div>
                    </PopoverReveal>
                    <PopoverReveal
                        open={open && sub === "more"}
                        origin="top right"
                        className={cn(SUBMENU, "w-[200px]")}
                        style={fit}
                    >
                        <div role="menu" aria-label="More models" data-launcher-submenu="more">
                            <div className={MENU_CAPTION}>More models</div>
                            {MORE_MODEL_CHOICES.map((c) => (
                                <ModelRow key={c.id} id={c.id} label={c.label} on={c.id === current} />
                            ))}
                        </div>
                    </PopoverReveal>
                </div>,
                document.body
            )}
        </div>
    );
}
