// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The New agent dialog's Model menu, on the title row of a claude launch: the chat footer's model menu (chatfooter.tsx
// ModelChip) for a launch. Default (no flag: the model ~/.claude/settings.json names, which the button and the row show,
// else Claude Code decides), the four current models (1–4 pick one while it is
// open, Alt+M steps through them shut), then Effort and More models as submenus opening to its left. A pick is for this
// launch only (launchermodel.ts) and never changes the default in ~/.claude/settings.json.
//
// A board's draft chat window (chatbubbledraftview.tsx) has it too, on the row under its composer: it passes its own
// pick and handlers (the draft's pick is the draft's, never the dialog's) and opens the menu upward, from the window's
// foot.
//
// The dialog clips what overflows it (ModalShell's overflow-hidden), and a short one would cut the menu off, so the
// panels are portaled to the body, fixed under the button (ModalShell lets a popover portaled out of its panel take its
// own Escape, and closes only on a press on its scrim). A panel taller than the window's room below scrolls. The main
// panel and the submenus are siblings in one box, as the chat footer has them, so each frosts what is behind.

import { PopoverReveal } from "@/app/element/popoverreveal";
import { globalStore } from "@/app/store/jotaiStore";
import { cn } from "@/util/util";
import { useAtomValue } from "jotai";
import { Check, ChevronDown, ChevronRight } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { EffortRows, MENU_CAPTION, menuRow } from "./chatfooter";
import { MODEL_CHOICES, MORE_MODEL_CHOICES } from "./chatfootermodel";
import {
    defaultModelNote,
    launchEffortLabel,
    launchModelLabel,
    type LaunchEffort,
    type LaunchModel,
} from "./launchermodel";
import {
    claudeSettingsModelAtom,
    launcherEffortAtom,
    launcherModelAtom,
    launcherModelMenuAtom,
    loadClaudeSettingsModel,
} from "./launcherstore";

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
    onPick,
}: {
    id: LaunchModel;
    label: string;
    note?: string;
    on: boolean;
    digit?: number;
    onHover?: () => void;
    onPick: (id: LaunchModel) => void;
}) {
    return (
        <button
            type="button"
            role="menuitemradio"
            aria-checked={on}
            tabIndex={-1}
            data-launcher-model-item={id}
            onPointerEnter={onHover}
            onClick={() => onPick(id)}
            className={menuRow(on)}
        >
            {note ? (
                <>
                    {/* the label keeps its width and a long note (a raw model id) truncates */}
                    <span className="flex-1 whitespace-nowrap text-left">{label}</span>
                    <span title={note} className="min-w-0 truncate text-[11.5px] text-muted">
                        {note}
                    </span>
                </>
            ) : (
                <span className="min-w-0 flex-1 truncate text-left">{label}</span>
            )}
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

// the New agent dialog's own: its pick and its menu are the launcher's atoms
const setDialogMenu = (v: boolean) => globalStore.set(launcherModelMenuAtom, v);
const setDialogEffort = (level: LaunchEffort) => globalStore.set(launcherEffortAtom, level);

export function LaunchModelPicker({
    current,
    effort,
    chord,
    chordDrawn = true,
    open,
    onModel = pickLaunchModel,
    onEffort = setDialogEffort,
    onOpenChange = setDialogMenu,
    above = false,
}: {
    current: LaunchModel;
    effort: LaunchEffort;
    // the key that steps the pick, drawn in the button; left out, none is drawn
    chord?: string;
    // false where the row is short of room: only the button's title names the key
    chordDrawn?: boolean;
    open: boolean;
    // a model picked (it closes the menu itself), an effort picked, the menu opened or shut
    onModel?: (id: LaunchModel) => void;
    onEffort?: (level: LaunchEffort) => void;
    onOpenChange?: (open: boolean) => void;
    // the menu opens over the button instead of under it, for a button at the foot of a window
    above?: boolean;
}) {
    const setOpen = onOpenChange;
    const [sub, setSub] = useState<Sub | null>(null);
    // where the box stands: under the button (over it, `above`), right edges level, and the room on that side
    const [at, setAt] = useState<{ top?: number; bottom?: number; right: number; room: number } | null>(null);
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
        const right = window.innerWidth - r.right;
        if (above) {
            const bottom = window.innerHeight - r.top + GAP;
            setAt({ bottom, right, room: Math.max(0, r.top - GAP - WINDOW_PAD) });
            return;
        }
        const top = r.bottom + GAP;
        setAt({ top, right, room: Math.max(0, window.innerHeight - top - WINDOW_PAD) });
    }, [open, above]);
    // Default's model is re-read at mount (each dialog open) and each menu open, so a settings.json edit shows
    const settingsModel = useAtomValue(claudeSettingsModelAtom);
    useEffect(() => {
        void loadClaudeSettingsModel();
    }, []);
    useEffect(() => {
        if (open) {
            void loadClaudeSettingsModel();
        }
    }, [open]);
    const fit: CSSProperties | undefined = at == null ? undefined : { maxHeight: at.room };
    const more = MORE_MODEL_CHOICES.find((c) => c.id === current);
    const effortLabel = launchEffortLabel(effort);
    const pickEffort = (level: LaunchEffort | "auto") => {
        onEffort(level === "auto" ? "default" : level);
        setOpen(false);
    };
    const pickModel = (id: LaunchModel) => {
        onModel(id);
        setOpen(false);
    };
    // the submenus stand beside the main panel, tops level (bottoms level when the menu opens upward)
    const submenu = above ? cn(SUBMENU, "bottom-0 top-auto") : SUBMENU;
    const origin = above ? "bottom right" : "top right";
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
                title={`Run this agent on another model or effort, this launch only${chord ? ` (${chord})` : ""}`}
                onClick={() => setOpen(!open)}
                className={cn(
                    "flex cursor-pointer items-center gap-1 rounded-[6px] px-1.5 py-[3px] text-[12px]",
                    open ? "bg-accentbg text-accent-soft" : "text-muted hover:bg-surface-hover hover:text-primary"
                )}
            >
                {/* a long raw id from settings.json truncates rather than pushing the title row's other parts out */}
                <span
                    className="max-w-[240px] truncate"
                    title={current === "default" ? defaultModelNote(settingsModel) : undefined}
                >
                    Model: {launchModelLabel(current, settingsModel)}
                </span>
                {effortLabel !== "" ? <span className="text-ink-faint">{effortLabel}</span> : null}
                {chord && chordDrawn ? <span className="font-mono text-[10px] text-ink-faint">{chord}</span> : null}
                <ChevronDown size={12} strokeWidth={2} className="shrink-0" />
            </button>
            {/* it reveals from the button's corner (DESIGN.md Motion); Alt+M changes the pick without it */}
            {createPortal(
                <div
                    ref={box}
                    data-launcher-model-box
                    className="fixed z-[80] w-[248px]"
                    style={at == null ? { visibility: "hidden" } : { top: at.top, bottom: at.bottom, right: at.right }}
                >
                    <PopoverReveal open={open} origin={origin} className={PANEL} style={fit}>
                        <div role="menu" aria-label="Model" data-launcher-model-menu>
                            <div className={MENU_CAPTION}>Model</div>
                            <ModelRow
                                id="default"
                                label="Default"
                                note={defaultModelNote(settingsModel)}
                                on={current === "default"}
                                onHover={() => setSub(null)}
                                onPick={pickModel}
                            />
                            {MODEL_CHOICES.map((c, i) => (
                                <ModelRow
                                    key={c.id}
                                    id={c.id}
                                    label={c.label}
                                    on={c.id === current}
                                    digit={i + 1}
                                    onHover={() => setSub(null)}
                                    onPick={pickModel}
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
                        origin={origin}
                        className={cn(submenu, "w-[260px]")}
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
                        origin={origin}
                        className={cn(submenu, "w-[200px]")}
                        style={fit}
                    >
                        <div role="menu" aria-label="More models" data-launcher-submenu="more">
                            <div className={MENU_CAPTION}>More models</div>
                            {MORE_MODEL_CHOICES.map((c) => (
                                <ModelRow
                                    key={c.id}
                                    id={c.id}
                                    label={c.label}
                                    on={c.id === current}
                                    onPick={pickModel}
                                />
                            ))}
                        </div>
                    </PopoverReveal>
                </div>,
                document.body
            )}
        </div>
    );
}
