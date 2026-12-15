// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// A pinned app's icon on the nav rail, and the picker its menu's Change icon… opens (railapps.ts holds the model,
// railappsstore.ts the choices and the favicons). The picker hangs to the right of the rail item: eighteen glyphs, the
// page's favicon, the name's first letter, and the default window icon. While it is open it holds the keyboard
// (data-owns-keys): the arrows move, Enter or Space picks, and Escape or a press outside closes it and gives the focus
// back to the rail item.

import { PopoverReveal } from "@/app/element/popoverreveal";
import { globalStore } from "@/app/store/jotaiStore";
import { cn } from "@/util/util";
import { useAtomValue } from "jotai";
import {
    AppWindow,
    BookOpen,
    Bot,
    Calendar,
    ChartColumn,
    Check,
    Code,
    Database,
    FlaskConical,
    Gamepad2,
    Globe,
    Image,
    LayoutDashboard,
    Mail,
    Music,
    Server,
    ShoppingCart,
    Sparkles,
    SquareTerminal,
    Wallet,
    type LucideIcon,
} from "lucide-react";
import { useEffect, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import {
    parseRailIconKey,
    RAIL_GLYPH_LABELS,
    RAIL_GLYPHS,
    RAIL_PICKER_W,
    railFaviconRow,
    railIconDrawn,
    railIconKey,
    railLetter,
    railPageUp,
    railPickerPlace,
    type RailGlyph,
    type RailIcon,
} from "./railapps";
import {
    railFaviconReadAtom,
    railFaviconsAtom,
    railIconPickerAtom,
    railIconsAtom,
    readRailFavicon,
    setRailIcon,
} from "./railappsstore";

const GLYPH_ICON: Record<RailGlyph, LucideIcon> = {
    chart: ChartColumn,
    book: BookOpen,
    database: Database,
    globe: Globe,
    terminal: SquareTerminal,
    bot: Bot,
    dashboard: LayoutDashboard,
    flask: FlaskConical,
    mail: Mail,
    music: Music,
    cart: ShoppingCart,
    calendar: Calendar,
    image: Image,
    game: Gamepad2,
    code: Code,
    server: Server,
    sparkles: Sparkles,
    wallet: Wallet,
};

const GRID_COLS = 6;

// the letter icon: the name's first letter in a rounded square the size of a glyph
function LetterIcon({ letter, size }: { letter: string; size: number }) {
    return (
        <span
            aria-hidden
            style={{ width: size, height: size, fontSize: Math.round(size * 0.62) }}
            className="grid place-items-center rounded-[4px] border-[1.5px] border-current font-bold leading-none"
        >
            {letter}
        </span>
    );
}

function FaviconImg({ src, size }: { src: string; size: number }) {
    return (
        <img
            src={src}
            alt=""
            draggable={false}
            style={{ width: size, height: size }}
            className="rounded-[3px] object-contain"
        />
    );
}

// What a pinned app's rail item draws, and the favicon's read: an app whose icon is its favicon reads it once a session
// while its page answers (again when the page moves), so a new favicon shows up without opening the picker.
export function RailAppIcon({ s, size = 16 }: { s: ServiceStatus; size?: number }) {
    const icons = useAtomValue(railIconsAtom);
    const favicons = useAtomValue(railFaviconsAtom);
    const icon = parseRailIconKey(icons[s.id]);
    const drawn = railIconDrawn(icon, s.name, favicons[s.id]);
    const wantsFavicon = icon.kind === "favicon";
    const up = railPageUp(s);
    useEffect(() => {
        if (wantsFavicon && up) {
            void readRailFavicon(s);
        }
    }, [wantsFavicon, up, s.url]);
    const key = railIconKey(icon);
    switch (drawn.kind) {
        case "glyph": {
            const G = GLYPH_ICON[drawn.glyph];
            return (
                <span data-nav-app-icon={key} className="flex">
                    <G size={size} strokeWidth={1.8} />
                </span>
            );
        }
        case "favicon":
            return (
                <span data-nav-app-icon={key} className="flex">
                    <FaviconImg src={drawn.src} size={size} />
                </span>
            );
        case "letter":
            return (
                <span data-nav-app-icon={key} className="flex">
                    <LetterIcon letter={drawn.letter} size={size} />
                </span>
            );
        default:
            // a favicon not read yet draws the window icon, but keeps its key so a check can tell the choice held
            return (
                <span data-nav-app-icon={key} className="flex">
                    <AppWindow size={size} strokeWidth={1.8} />
                </span>
            );
    }
}

// Opens the picker for the rail item `id`, beside it.
export function openRailIconPicker(id: string): void {
    const item = document.querySelector(`[data-nav-app="${CSS.escape(id)}"]`);
    if (!item) {
        return;
    }
    const r = item.getBoundingClientRect();
    const railRight = item.closest("nav")?.getBoundingClientRect().right ?? r.right + 8;
    globalStore.set(railIconPickerAtom, { id, ...railPickerPlace({ top: r.top }, railRight, window.innerHeight) });
}

function closePicker(id: string, refocus: boolean): void {
    globalStore.set(railIconPickerAtom, null);
    if (refocus) {
        document.querySelector<HTMLElement>(`[data-nav-app="${CSS.escape(id)}"]`)?.focus();
    }
}

function OptionRow({
    optionKey,
    selected,
    disabled,
    preview,
    label,
    line,
    onPick,
}: {
    optionKey: string;
    selected: boolean;
    disabled?: boolean;
    preview: ReactNode;
    label: string;
    line?: string;
    onPick: () => void;
}) {
    return (
        <button
            type="button"
            data-rail-icon-option={optionKey}
            aria-pressed={selected}
            disabled={disabled}
            onClick={onPick}
            className={cn(
                "flex w-full cursor-pointer items-center gap-2.5 rounded-[6px] px-2 py-[6px] text-left text-[12.5px] text-ink-hi hover:bg-surface-hover focus-visible:bg-surface-hover focus-visible:outline-none disabled:cursor-default disabled:hover:bg-transparent",
                selected && "bg-surface-selected hover:bg-surface-selected"
            )}
        >
            <span className={cn("flex w-[18px] flex-none justify-center text-ink-mid", disabled && "opacity-50")}>
                {preview}
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
                <span className={cn(disabled && "text-muted")}>{label}</span>
                {line ? <span className="truncate text-[11px] text-muted">{line}</span> : null}
            </span>
            {selected ? <Check size={13} strokeWidth={2.2} aria-hidden className="flex-none text-accent" /> : null}
        </button>
    );
}

// The one picker, drawn by the nav rail and driven by railIconPickerAtom. Rendered always, so its close plays.
export function RailIconPicker({ services }: { services: ServiceStatus[] | null }) {
    const state = useAtomValue(railIconPickerAtom);
    const icons = useAtomValue(railIconsAtom);
    const favicons = useAtomValue(railFaviconsAtom);
    const reads = useAtomValue(railFaviconReadAtom);
    const panel = useRef<HTMLDivElement>(null);
    // the last pin the picker was for, so its close draws the same rows while it fades
    const last = useRef<{ s: ServiceStatus; left: number; top: number; origin: string } | null>(null);
    const s = state ? (services?.find((x) => x.id === state.id) ?? null) : null;
    if (state && s) {
        last.current = { s, left: state.left, top: state.top, origin: state.origin };
    }
    const open = state != null && s != null;
    const shown = last.current;

    // on open: read the favicon afresh (a page may have changed it), and put the focus on the current choice
    useEffect(() => {
        if (open && s) {
            void readRailFavicon(s, true);
        }
    }, [open, s?.id]);
    useLayoutEffect(() => {
        if (!open) {
            return;
        }
        const root = panel.current;
        const target =
            root?.querySelector<HTMLElement>('[data-rail-icon-option][aria-pressed="true"]:not(:disabled)') ??
            root?.querySelector<HTMLElement>("[data-rail-icon-option]:not(:disabled)");
        target?.focus();
    }, [open, state?.id]);
    // the pin went away while the picker was open (unpinned, its tool removed): nothing to pick for
    useEffect(() => {
        if (state && services != null && s == null) {
            globalStore.set(railIconPickerAtom, null);
        }
    }, [state, services, s]);

    if (shown == null) {
        return null;
    }
    const svc = shown.s;
    const current = parseRailIconKey(icons[svc.id]);
    const currentKey = railIconKey(current);
    const pick = (icon: RailIcon) => {
        setRailIcon(svc.id, icon);
        closePicker(svc.id, true);
    };
    const fav = railFaviconRow(svc, favicons[svc.id], reads[svc.id]);

    const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
        if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            closePicker(svc.id, true);
            return;
        }
        const step =
            e.key === "ArrowRight"
                ? 1
                : e.key === "ArrowLeft"
                  ? -1
                  : e.key === "ArrowDown"
                    ? GRID_COLS
                    : e.key === "ArrowUp"
                      ? -GRID_COLS
                      : 0;
        if (step === 0) {
            return;
        }
        e.preventDefault();
        e.stopPropagation();
        const all = [...(panel.current?.querySelectorAll<HTMLElement>("[data-rail-icon-option]:not(:disabled)") ?? [])];
        const at = all.indexOf(document.activeElement as HTMLElement);
        const glyphs = all.filter((b) => b.hasAttribute("data-rail-icon-glyph")).length;
        // up and down move a row in the grid, one row among the option rows under it
        const by = Math.abs(step) === GRID_COLS && (at >= glyphs || at + step >= glyphs) ? Math.sign(step) : step;
        const next = at < 0 ? 0 : Math.max(0, Math.min(all.length - 1, at + by));
        all[next]?.focus();
    };

    return (
        <>
            {open ? (
                <div
                    data-rail-icon-backdrop
                    className="fixed inset-0 z-[59]"
                    onMouseDown={() => closePicker(svc.id, false)}
                    onContextMenu={(e) => {
                        // a portal's events still bubble up the React tree, to the rail's own menu
                        e.preventDefault();
                        e.stopPropagation();
                        closePicker(svc.id, false);
                    }}
                />
            ) : null}
            <PopoverReveal
                open={open}
                origin={shown.origin}
                style={{ left: shown.left, top: shown.top, width: RAIL_PICKER_W }}
                className="fixed z-[60] rounded-[12px] border border-edge-mid frost p-1.5 shadow-popover"
            >
                <div
                    ref={panel}
                    role="dialog"
                    aria-label={`Icon for ${svc.name}`}
                    data-rail-icon-picker={svc.id}
                    data-owns-keys
                    onKeyDown={onKeyDown}
                    onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                    }}
                >
                    <div className="truncate px-2 pb-1.5 pt-1 text-[12px] font-semibold text-ink-hi" title={svc.name}>
                        Icon for {svc.name}
                    </div>
                    <div className="grid grid-cols-6 gap-0.5 px-0.5" role="group" aria-label="Icons">
                        {RAIL_GLYPHS.map((g) => {
                            const G = GLYPH_ICON[g];
                            const key = railIconKey({ kind: "glyph", glyph: g });
                            const selected = key === currentKey;
                            return (
                                <button
                                    key={g}
                                    type="button"
                                    data-rail-icon-option={key}
                                    data-rail-icon-glyph={g}
                                    aria-pressed={selected}
                                    aria-label={RAIL_GLYPH_LABELS[g]}
                                    title={RAIL_GLYPH_LABELS[g]}
                                    onClick={() => pick({ kind: "glyph", glyph: g })}
                                    className={cn(
                                        "grid h-[34px] cursor-pointer place-items-center rounded-[6px] text-ink-mid hover:bg-surface-hover hover:text-ink-hi focus-visible:bg-surface-hover focus-visible:text-ink-hi focus-visible:outline-none",
                                        selected && "bg-surface-selected text-accent-soft hover:bg-surface-selected"
                                    )}
                                >
                                    <G size={16} strokeWidth={1.8} aria-hidden />
                                </button>
                            );
                        })}
                    </div>
                    <div className="mx-1 my-1.5 h-px bg-edge-mid" />
                    <OptionRow
                        optionKey="favicon"
                        selected={currentKey === "favicon"}
                        disabled={!fav.pickable}
                        preview={
                            fav.src ? (
                                <FaviconImg src={fav.src} size={15} />
                            ) : (
                                <Globe size={15} strokeWidth={1.8} aria-hidden />
                            )
                        }
                        label="Page favicon"
                        line={fav.line}
                        onPick={() => pick({ kind: "favicon" })}
                    />
                    <OptionRow
                        optionKey="letter"
                        selected={currentKey === "letter"}
                        preview={<LetterIcon letter={railLetter(svc.name)} size={15} />}
                        label="First letter"
                        onPick={() => pick({ kind: "letter" })}
                    />
                    <OptionRow
                        optionKey="default"
                        selected={currentKey === "default"}
                        preview={<AppWindow size={15} strokeWidth={1.8} aria-hidden />}
                        label="Default icon"
                        onPick={() => pick({ kind: "default" })}
                    />
                </div>
            </PopoverReveal>
        </>
    );
}
