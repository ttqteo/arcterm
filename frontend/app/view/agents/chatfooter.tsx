// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The line under the chat box (chat-compact-composer/Main.dc.html). At its left, the git branch and the session's total
// tokens ("main · 1.6M tokens", footerLeft); the rest is right-aligned plain text: the agent's model and effort
// in one control, as Claude Desktop has them
// ("Opus 5.5 High"; its menu lists the current models, a pick types `/model <id>`, then Effort, Claude Code's levels
// drawn as a five-bar meter, a pick typing `/effort <level>`, and More models, the earlier ones, as submenus),
// Claude Code's permission mode (a menu of the modes; a pick presses Shift+Tab until Claude Code's footer names that
// mode) and, at the right, how full the context is as a small ring with its percent, a button that opens the context popover
// (chatcontextpopover.tsx: what fills the context, Compact). English study mode's toggle leads the
// group (study/studytogglechip.tsx: a Claude agent the person chats with, never a run's). The mode is read off the terminal
// that stays mounted under the chat (tuiscreen.ts). A dialog or a menu covers Claude Code's footer for a while: the
// poll keeps the last mode seen, and until one is read the mode is not drawn. Asleep, the model is a muted label (a
// wake takes no model), the ring is dimmed and there is no mode. Each menu opens upward, right-aligned to its control
// (the line sits at the box's right), and a submenu opens to the menu's left. The parts fold and crossfade in place when the
// agent sleeps or wakes (the one ChatComposer lives through both), so the caller wraps this in a MotionConfig.

import { pushToast } from "@/app/cockpit/notificationstore";
import { easeFluidCss, foldX, microFade, MOTION, popoverReveal } from "@/app/element/motiontokens";
import { PopoverReveal } from "@/app/element/popoverreveal";
import { usePartMotion } from "@/app/element/springbatch";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { StudyToggleChip, useStudyToggleView } from "@/app/view/study/studytogglechip";
import { readTermLines } from "@/app/view/term/termpaste";
import { formatChordString } from "@/util/keysym";
import { cn, fireAndForget, stringToBase64 } from "@/util/util";
import { autoUpdate, offset, shift, useFloating } from "@floating-ui/react";
import { useAtomValue } from "jotai";
import { Check, ChevronRight, GitBranch, ShieldAlert } from "lucide-react";
import { AnimatePresence, motion, MotionConfig } from "motion/react";
import {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
    type FocusEvent,
    type KeyboardEvent,
    type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { useAccountBadge } from "./agentaccountstore";
import { contextLevel, contextNote, contextTokens } from "./agentrailmodel";
import { liveBranches } from "./agentsidebarmodel";
import { submitToAgent } from "./agentsubmit";
import type { AgentVM } from "./agentsviewmodel";
import { ChatContextPopover } from "./chatcontextpopover";
import {
    chipEffort,
    currentModelId,
    EFFORT_CHOICES,
    effortChoice,
    effortCommand,
    footerLeft,
    MODE_CHOICES,
    modeChipShown,
    MODEL_CHOICES,
    modeLabel,
    modelChipLabel,
    modelCommand,
    modeStep,
    MORE_MODEL_CHOICES,
    reportedEffort,
    ringDash,
} from "./chatfootermodel";
import { useFallingAsleep } from "./fallasleepstore";
import { liveTokensAtom } from "./livetokensstore";
import { safeguardNote } from "./safeguardmark";
import { sessionsArchiveAtom } from "./sessionsarchivestore";
import { tuiEffort, tuiMode, type ClaudeMode, type EffortLevel } from "./tuiscreen";

// the bottom rows of the screen hold the footer, even under a notice or the effort line
const SCREEN_ROWS = 12;
const POLL_MS = 1000;
// between a Shift+Tab and the read that looks for the redraw
const AFTER_PRESS_MS = 250;
const SHIFT_TAB = "\x1b[Z";

// the ring's circle: r 14 in a 36 box, so its circumference is 2π·14
const RING_CIRC = 88;

// usePartMotion lives in element/springbatch.ts, shared with the other surfaces; Chat's importers still reach it here
export { usePartMotion };

/**
 * A composer part folding in or out of a row of siblings (foldX): the attach button, the mode chip, the "Asleep" word.
 * It clips only while it moves, so a menu opening from the part is not cut off by its box. Render it inside an
 * AnimatePresence, under a MotionConfig.
 */
export function Fold({ children, className }: { children: ReactNode; className?: string }) {
    const [moving, setMoving] = useState(false);
    const part = usePartMotion(foldX);
    return (
        <motion.span
            {...part}
            onAnimationStart={() => setMoving(true)}
            onAnimationComplete={() => setMoving(false)}
            className={cn("flex flex-none", moving && "overflow-hidden", className)}
        >
            {children}
        </motion.span>
    );
}

// The last mode Claude Code's footer named and the last effort its effort line named, read on mount and each second
// while the page is visible; `read` reads now and answers the mode that read found (null when no footer shows). A read
// that finds no footer leaves the mode as it was, and one with no effort line the effort (the line shows only for a
// while after a change, so a pick sets the effort at once with `setEffort`).
function useTuiMode(blockId: string | undefined): {
    mode: ClaudeMode | null;
    effort: EffortLevel | null;
    setEffort: (e: EffortLevel | null) => void;
    read: () => ClaudeMode | null;
} {
    const [mode, setMode] = useState<ClaudeMode | null>(null);
    const [effort, setEffort] = useState<EffortLevel | null>(null);
    const read = useCallback((): ClaudeMode | null => {
        if (blockId == null) {
            return null;
        }
        const lines = readTermLines(blockId, SCREEN_ROWS);
        const next = lines == null ? null : tuiMode(lines);
        if (next != null) {
            setMode(next);
        }
        const seenEffort = lines == null ? null : tuiEffort(lines);
        if (seenEffort != null) {
            setEffort(seenEffort);
        }
        return next;
    }, [blockId]);
    useEffect(() => {
        setMode(null);
        setEffort(null);
        read();
        const poll = setInterval(() => {
            if (document.visibilityState === "visible") {
                read();
            }
        }, POLL_MS);
        return () => clearInterval(poll);
    }, [read]);
    return { mode, effort, setEffort, read };
}

// One chip's menu: its open state, the closes (a press outside, Escape, Tab out) and ↑ / ↓ between its rows. A menu
// can hold submenus: a row with `data-opens-sub="<name>"` opens the panel marked `data-submenu="<name>"` (on hover, a
// press, Enter or →), one at a time; ← or Escape folds it back to its row. ↑ / ↓ move within the panel in use. The
// wrapper the caller renders takes `root`, `onKeyDown` and `onBlur`.
function useChipMenu() {
    const [open, setOpenState] = useState(false);
    const [sub, setSub] = useState<string | null>(null);
    // a submenu opened from the keyboard takes focus; one opened by hover leaves it where the pointer left it
    const focusSub = useRef(false);
    // `root` holds the chip, `panel` the menu: it is drawn into the body (ChipMenu), so it is not inside `root`
    const root = useRef<HTMLDivElement | null>(null);
    const panel = useRef<HTMLDivElement | null>(null);
    const inside = (node: Node | null) =>
        node != null && (root.current?.contains(node) === true || panel.current?.contains(node) === true);
    const setOpen = (next: boolean) => {
        setOpenState(next);
        if (!next) {
            setSub(null);
        }
    };
    const rows = (level: string | null) =>
        Array.from(panel.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? []).filter(
            (r) => (r.closest("[data-submenu]")?.getAttribute("data-submenu") ?? null) === level
        );
    // true when a row took the focus
    const landOn = (level: string | null): boolean => {
        const all = rows(level);
        const row = all.find((r) => r.getAttribute("aria-checked") === "true") ?? all[0];
        row?.focus();
        return row != null;
    };
    useEffect(() => {
        if (!open) {
            return;
        }
        const onDown = (e: PointerEvent) => {
            if (!inside(e.target as Node)) {
                setOpen(false);
            }
        };
        document.addEventListener("pointerdown", onDown, true);
        // The Agent surface stays mounted under display:none while another one shows, and the menu, in the body, would
        // stay over that surface: the chip losing its box closes it.
        const gone = new ResizeObserver(() => {
            if (root.current != null && root.current.getClientRects().length === 0) {
                setOpen(false);
            }
        });
        if (root.current != null) {
            gone.observe(root.current);
        }
        // the keyboard lands on the row in use, so ↑ / ↓ and Enter work at once; a dialog (the context popover) has no
        // rows, so the focus goes to the dialog itself, and Tab walks its buttons from there
        if (!landOn(null)) {
            panel.current?.querySelector<HTMLElement>('[role="dialog"]')?.focus({ preventScroll: true });
        }
        return () => {
            document.removeEventListener("pointerdown", onDown, true);
            gone.disconnect();
        };
    }, [open]);
    useEffect(() => {
        if (sub != null && focusSub.current) {
            focusSub.current = false;
            landOn(sub);
        }
    }, [sub]);
    const openSub = (name: string | null, focus: boolean) => {
        // focus inside the panel that is leaving would fall to the body and take the menu's keys with it
        const from = (document.activeElement as HTMLElement | null)
            ?.closest("[data-submenu]")
            ?.getAttribute("data-submenu");
        if (from != null && from !== name) {
            panel.current?.querySelector<HTMLElement>(`[data-opens-sub="${from}"]`)?.focus();
        }
        focusSub.current = focus && name != null;
        setSub(name);
    };
    const foldSub = () => {
        const from = sub;
        setSub(null);
        panel.current?.querySelector<HTMLElement>(`[data-opens-sub="${from}"]`)?.focus();
    };
    // the menu's rows unmount with it, and focus would fall to the body: it goes back to the chip
    const close = (refocus: boolean) => {
        setOpen(false);
        if (refocus) {
            root.current?.querySelector<HTMLElement>("[data-chip-trigger]")?.focus();
        }
    };
    const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
        if (!open) {
            return;
        }
        if (e.key === "Escape" || (e.key === "ArrowLeft" && sub != null)) {
            e.preventDefault();
            e.stopPropagation();
            if (sub != null) {
                foldSub();
            } else {
                close(true);
            }
            return;
        }
        if (e.key === "ArrowRight") {
            const opens = (document.activeElement as HTMLElement | null)?.getAttribute("data-opens-sub");
            if (opens != null) {
                e.preventDefault();
                e.stopPropagation();
                openSub(opens, true);
            }
            return;
        }
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            const all = rows(sub);
            if (all.length === 0) {
                return;
            }
            e.preventDefault();
            e.stopPropagation();
            const at = all.indexOf(document.activeElement as HTMLElement);
            const step = e.key === "ArrowDown" ? 1 : -1;
            all[at < 0 ? (step > 0 ? 0 : all.length - 1) : (at + step + all.length) % all.length].focus();
        }
    };
    const onBlur = (e: FocusEvent<HTMLElement>) => {
        // Tab out of the menu closes it; a move between the chip and its rows does not
        if (open && e.relatedTarget != null && !inside(e.relatedTarget as Node)) {
            setOpen(false);
        }
    };
    return { open, setOpen, sub, openSub, close, root, panel, onKeyDown, onBlur };
}
type ChipMenuState = ReturnType<typeof useChipMenu>;

// the board's plain text: no pill or edge, the words bright, a faint ground on hover and while the menu is open
const CHIP =
    "flex h-[22px] max-w-[200px] cursor-pointer items-center gap-1 rounded-[6px] px-1 text-[12.5px] text-primary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none";
const chipTone = (open: boolean) => (open ? "bg-surface-hover" : "hover:bg-surface-hover");
// A chip's menu is two layers: the box the menu stands in (8px above its chip, right-aligned to it, no fill of its own),
// holding the main panel (MENU, frosted) and the submenus' panels (SUBMENU, frosted too) side by side. A submenu inside the
// main panel would sit in a backdrop root (the panel's own backdrop-filter, and its reveal's fade) and blur only what that
// paints, so each panel is a sibling and frosts what is behind it. The box is drawn into the body and placed against the
// chip (floating-ui): a bubble's 400px window and a narrow grid cell clip what overflows them, and a submenu, which opens
// to the menu's left, was cut off at their edge.
const MENU = "rounded-[10px] border border-edge-mid frost p-[6px] shadow-popover";
export const MENU_CAPTION = "px-2 pb-[6px] pt-1 text-[11.5px] text-muted";
const MENU_FOOT = "px-2 pb-0.5 pt-1.5 text-[11.5px] text-ink-faint";
export const menuRow = (on: boolean) =>
    cn(
        "flex w-full cursor-pointer items-center gap-2 rounded-[6px] px-2 py-[6px] text-[13px] text-primary transition-colors hover:bg-surface-hover focus-visible:bg-surface-hover focus-visible:outline-none motion-reduce:transition-none",
        on && "bg-surface-selected"
    );

// A submenu's panel, beside its menu's left edge with their bottoms level (the menus sit at the box's right, so there is
// room on the left). It is placed against the menu's box, which has the main panel's border box: 5px past the left edge
// and 6px below the bottom edge.
const SUBMENU =
    "absolute bottom-[-6px] right-[calc(100%+5px)] z-10 rounded-[10px] border border-edge-mid frost p-[6px] shadow-popover";

// a chip with a menu opening upward from it; `onKey` sees a key first while the menu is open and answers whether it used it;
// `submenus` are the panels of its submenus, drawn beside the main panel (see MENU). `role` is "menu" (rows that take ↑ / ↓)
// or "dialog" (a popover of its own content, as the context ring's: the focus lands on the panel); `panelClass` adjusts the
// frosted panel (the dialog's padding).
function ChipMenu({
    menuLabel,
    width,
    chip,
    menu,
    submenus,
    onKey,
    role = "menu",
    panelClass,
}: {
    menuLabel: string;
    width: string;
    chip: (m: ChipMenuState) => ReactNode;
    menu: (m: ChipMenuState) => ReactNode;
    submenus?: (m: ChipMenuState) => ReactNode;
    onKey?: (e: KeyboardEvent<HTMLElement>, m: ChipMenuState) => boolean;
    role?: "menu" | "dialog";
    panelClass?: string;
}) {
    const m = useChipMenu();
    const { refs, floatingStyles } = useFloating({
        open: m.open,
        placement: "top-end",
        strategy: "fixed",
        middleware: [offset(8), shift({ padding: 8 })],
        whileElementsMounted: autoUpdate,
    });
    const setRoot = useCallback(
        (el: HTMLDivElement | null) => {
            m.root.current = el;
            refs.setReference(el);
        },
        [m.root, refs]
    );
    const setPanel = useCallback(
        (el: HTMLDivElement | null) => {
            m.panel.current = el;
            refs.setFloating(el);
        },
        [m.panel, refs]
    );
    return (
        // data-owns-keys while open, here and on the menu: Escape closes the menu (useChipMenu) and nothing else. The key
        // dispatcher runs on window capture, ahead of this handler, so without it the Agent surface's own Escape
        // (agent:back) also fires and leaves for the Cockpit (dispatcher.ts ownsKeys). Closed, focus on the chip keeps
        // that Escape. The menu's keys and blurs reach this element through the portal (React's tree, not the DOM's).
        <div
            ref={setRoot}
            data-owns-keys={m.open ? "" : undefined}
            onKeyDown={(e) => {
                if (m.open && onKey?.(e, m)) {
                    e.preventDefault();
                    e.stopPropagation();
                    return;
                }
                m.onKeyDown(e);
            }}
            onBlur={m.onBlur}
            className="relative flex-none"
        >
            {chip(m)}
            <MotionConfig reducedMotion="user">
                <AnimatePresence>
                    {m.open ? (
                        <BodyPortal key="menu">
                            <div ref={setPanel} data-owns-keys="" style={floatingStyles} className={cn("z-50", width)}>
                                <motion.div
                                    variants={popoverReveal}
                                    initial="initial"
                                    animate="animate"
                                    exit="exit"
                                    style={{ transformOrigin: "bottom right" }}
                                    // a dialog is the frosted panel itself (its box is the popover's), a menu's list sits inside it
                                    {...(role === "dialog" ? { role, "aria-label": menuLabel, tabIndex: -1 } : {})}
                                    className={cn(MENU, role === "dialog" && "outline-none", panelClass)}
                                >
                                    {role === "dialog" ? (
                                        menu(m)
                                    ) : (
                                        <div role={role} aria-label={menuLabel}>
                                            {menu(m)}
                                        </div>
                                    )}
                                </motion.div>
                                {submenus?.(m)}
                            </div>
                        </BodyPortal>
                    ) : null}
                </AnimatePresence>
            </MotionConfig>
        </div>
    );
}

// A component, so AnimatePresence (which keeps only elements) can hold the portal through the menu's exit
function BodyPortal({ children }: { children: ReactNode }) {
    return createPortal(children, document.body);
}

// A main-menu row that opens a submenu: its name, the value in use at the right, and a chevron. Hovering it, pressing it,
// Enter or → opens the panel; a press from the keyboard (detail 0) also moves focus into it.
function SubmenuRow({ name, label, value, m }: { name: string; label: string; value: string; m: ChipMenuState }) {
    const on = m.sub === name;
    return (
        <button
            type="button"
            role="menuitem"
            aria-haspopup="menu"
            aria-expanded={on}
            tabIndex={-1}
            data-opens-sub={name}
            onPointerEnter={() => m.openSub(name, false)}
            onClick={(e) => m.openSub(name, e.detail === 0)}
            className={menuRow(on)}
        >
            <span className="min-w-0 flex-1 truncate text-left">{label}</span>
            {value !== "" ? <span className="flex-none text-[12px] text-muted">{value}</span> : null}
            <ChevronRight size={13} aria-hidden className="flex-none text-muted" />
        </button>
    );
}

// one model row: its name, and at the right the check when it is in use, else its number key (main list only)
function ModelRow({
    id,
    label,
    choice,
    on,
    digit,
    onPick,
    m,
}: {
    id: string;
    label: string;
    choice: string;
    on: boolean;
    digit?: number;
    onPick: (id: string) => void;
    m: ChipMenuState;
}) {
    return (
        <button
            type="button"
            role="menuitemradio"
            aria-checked={on}
            tabIndex={-1}
            data-chat-model-choice={choice}
            // the pointer back on a plain row folds an open submenu, as a native menu does
            onPointerEnter={m.sub != null && digit != null ? () => m.openSub(null, false) : undefined}
            onClick={() => onPick(id)}
            className={menuRow(on)}
        >
            <span className="min-w-0 flex-1 truncate text-left">{label}</span>
            <span className="flex w-[14px] flex-none justify-center text-[12px] tabular-nums text-ink-faint">
                {on ? <Check size={13} aria-hidden className="text-primary" /> : digit}
            </span>
        </button>
    );
}

// The model chip, with the effort folded into it as Claude Desktop has them: the chip reads "Opus 5.5 High", and its
// menu lists the four current models (1–4 pick one while it is open), then Effort and More models as submenus.
function ModelChip({
    agent,
    effort,
    onPickEffort,
}: {
    agent: AgentVM;
    effort: EffortLevel | null;
    onPickEffort: (level: EffortLevel | "auto", m: ChipMenuState) => void;
}) {
    const current = currentModelId(agent.model);
    const olderLabel = MORE_MODEL_CHOICES.find((c) => c.id === current)?.label ?? "";
    const pick = (id: string, m: ChipMenuState) => {
        const blockid = agent.blockId;
        m.close(true);
        if (blockid == null) {
            return;
        }
        fireAndForget(() => submitToAgent(blockid, modelCommand(id)));
    };
    return (
        <ChipMenu
            menuLabel="Model"
            width="w-[232px]"
            onKey={(e, m) => {
                const n = Number(e.key);
                if (m.sub != null || e.ctrlKey || e.metaKey || e.altKey || !Number.isInteger(n)) {
                    return false;
                }
                const c = MODEL_CHOICES[n - 1];
                if (c == null) {
                    return false;
                }
                pick(c.id, m);
                return true;
            }}
            chip={(m) => (
                <button
                    type="button"
                    data-chip-trigger
                    data-chat-model
                    data-chat-effort={effort ?? ""}
                    aria-haspopup="menu"
                    aria-expanded={m.open}
                    data-chat-safeguard={agent.safeguard != null ? "" : undefined}
                    title={
                        agent.safeguard != null
                            ? `${safeguardNote(agent.safeguard)}\nModel and effort (sends /model, /effort)`
                            : "Model and effort (sends /model, /effort)"
                    }
                    onClick={() => m.setOpen(!m.open)}
                    className={cn(CHIP, "max-w-[240px]", chipTone(m.open))}
                >
                    {agent.safeguard != null ? (
                        <ShieldAlert size={12} strokeWidth={2} aria-hidden className="flex-none" />
                    ) : null}
                    <span className="min-w-0 truncate">{modelChipLabel(agent.model)}</span>
                    {effort != null ? (
                        <span className="flex-none whitespace-nowrap text-muted">{effortChoice(effort).label}</span>
                    ) : null}
                </button>
            )}
            menu={(m) => (
                <>
                    <div className={MENU_CAPTION}>Model</div>
                    {MODEL_CHOICES.map((c, i) => (
                        <ModelRow
                            key={c.id}
                            id={c.id}
                            label={c.label}
                            choice={c.alias}
                            on={c.id === current}
                            digit={i + 1}
                            onPick={(id) => pick(id, m)}
                            m={m}
                        />
                    ))}
                    <div className="mx-2 my-[5px] h-px bg-edge-mid" />
                    <SubmenuRow
                        name="effort"
                        label="Effort"
                        value={effort == null ? "" : effortChoice(effort).label}
                        m={m}
                    />
                    <SubmenuRow name="more" label="More models" value={olderLabel} m={m} />
                </>
            )}
            submenus={(m) => (
                <>
                    <PopoverReveal open={m.sub === "effort"} origin="bottom right" className={cn(SUBMENU, "w-[260px]")}>
                        <div role="menu" aria-label="Effort" data-submenu="effort">
                            <EffortRows effort={effort} onPick={(level) => onPickEffort(level, m)} />
                        </div>
                    </PopoverReveal>
                    <PopoverReveal open={m.sub === "more"} origin="bottom right" className={cn(SUBMENU, "w-[200px]")}>
                        <div role="menu" aria-label="More models" data-submenu="more">
                            <div className={MENU_CAPTION}>More models</div>
                            {MORE_MODEL_CHOICES.map((c) => (
                                <ModelRow
                                    key={c.id}
                                    id={c.id}
                                    label={c.label}
                                    choice={c.id}
                                    on={c.id === current}
                                    onPick={(id) => pick(id, m)}
                                    m={m}
                                />
                            ))}
                        </div>
                    </PopoverReveal>
                </>
            )}
        />
    );
}

// Five bars rising left to right, the first `filled` in the accent: an effort level at a glance (0 = none)
function EffortMeter({ filled }: { filled: number }) {
    return (
        <svg width={17} height={13} viewBox="0 0 17 13" aria-hidden className="flex-none">
            {[0, 1, 2, 3, 4].map((i) => {
                const bar = 4 + i * 2.25;
                return (
                    <rect
                        key={i}
                        x={i * 3.5}
                        y={13 - bar}
                        width={2.4}
                        height={bar}
                        rx={0.8}
                        className={i < filled ? "fill-accent" : "fill-edge-strong"}
                    />
                );
            })}
        </svg>
    );
}

// The Effort submenu's rows: Claude Code's five levels, each with its meter and a note, then Auto (the New agent dialog
// checks it when its pick adds no --effort, `autoOn`), and `foot`, what a pick does.
export function EffortRows({
    effort,
    onPick,
    autoOn = false,
    foot = "Sends /effort to Claude Code",
}: {
    effort: EffortLevel | null;
    onPick: (level: EffortLevel | "auto") => void;
    autoOn?: boolean;
    foot?: string;
}) {
    return (
        <>
            <div className={MENU_CAPTION}>Effort</div>
            {EFFORT_CHOICES.map((c, i) => (
                <button
                    key={c.level}
                    type="button"
                    role="menuitemradio"
                    aria-checked={c.level === effort}
                    tabIndex={-1}
                    data-chat-effort-choice={c.level}
                    onClick={() => onPick(c.level)}
                    className={menuRow(c.level === effort)}
                >
                    <span className="flex h-[26px] w-[26px] flex-none items-center justify-center rounded-[7px] bg-accent/10">
                        <EffortMeter filled={i + 1} />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col text-left">
                        <span className="truncate">{c.label}</span>
                        <span className="truncate text-[11.5px] text-muted">{c.note}</span>
                    </span>
                    <span className="flex w-[14px] flex-none justify-center">
                        {c.level === effort ? <Check size={13} aria-hidden /> : null}
                    </span>
                </button>
            ))}
            <button
                type="button"
                role="menuitemradio"
                aria-checked={autoOn}
                tabIndex={-1}
                data-chat-effort-choice="auto"
                onClick={() => onPick("auto")}
                className={menuRow(autoOn)}
            >
                <span className="flex h-[26px] w-[26px] flex-none items-center justify-center rounded-[7px] bg-surface-hover">
                    <EffortMeter filled={0} />
                </span>
                <span className="flex min-w-0 flex-1 flex-col text-left">
                    <span className="truncate">Auto</span>
                    <span className="truncate text-[11.5px] text-muted">The model's own default</span>
                </span>
                <span className="flex w-[14px] flex-none justify-center">
                    {autoOn ? <Check size={13} aria-hidden /> : null}
                </span>
            </button>
            <div className={MENU_FOOT}>{foot}</div>
        </>
    );
}

function ModeChip({ mode, onPick }: { mode: ClaudeMode; onPick: (target: ClaudeMode, m: ChipMenuState) => void }) {
    return (
        <ChipMenu
            menuLabel="Permission mode"
            width="w-[280px]"
            chip={(m) => (
                <button
                    type="button"
                    data-chip-trigger
                    data-chat-mode={mode}
                    aria-haspopup="menu"
                    aria-expanded={m.open}
                    title={`Permission mode (${formatChordString("Shift:Tab")} cycles it)`}
                    onClick={() => m.setOpen(!m.open)}
                    className={cn(CHIP, "whitespace-nowrap", chipTone(m.open))}
                >
                    <span>{modeLabel(mode)}</span>
                </button>
            )}
            menu={(m) => (
                <>
                    <div className={MENU_CAPTION}>Permission mode</div>
                    {MODE_CHOICES.map((c) => (
                        <button
                            key={c.mode}
                            type="button"
                            role="menuitemradio"
                            aria-checked={c.mode === mode}
                            tabIndex={-1}
                            data-chat-mode-choice={c.mode}
                            onClick={() => onPick(c.mode, m)}
                            className={menuRow(c.mode === mode)}
                        >
                            <span className="flex min-w-0 flex-1 flex-col items-start gap-px">
                                <span>{modeLabel(c.mode)}</span>
                                <span className="text-[11.5px] text-muted">{c.note}</span>
                            </span>
                            <span className="flex w-[14px] flex-none justify-center">
                                {c.mode === mode ? <Check size={13} aria-hidden /> : null}
                            </span>
                        </button>
                    ))}
                    <div className={MENU_FOOT}>Shift+Tab in the terminal cycles them too</div>
                </>
            )}
        />
    );
}

// The context as a ring with its percent. Asleep (`dim`) the value is drawn in the muted tone, turning over on the
// macro duration as the board's context colour does.
// the ring's color by context level, as the details rail's gauge: the worse of how full the window is and how many
// tokens every turn re-reads (agentrailmodel.ts contextLevel)
const RING_STROKE: Record<"ok" | "warn" | "hot", string> = {
    ok: "stroke-secondary",
    warn: "stroke-warning",
    hot: "stroke-error",
};
const RING_TEXT: Record<"ok" | "warn" | "hot", string> = {
    ok: "text-muted",
    warn: "text-warning",
    hot: "text-error",
};

// The ring is the button of the context popover (chatcontextpopover.tsx): a click opens what fills the context, over the
// composer, closed by Escape, a press outside or Tab out (ChipMenu). Asleep the ring is dimmed and the popover opens all the
// same, its figures the last turn's. Compact sends /compact after closing it, as the model menu's picks send theirs.
function ContextChip({
    agent,
    pct,
    asleep,
    dozing,
}: {
    agent: AgentVM;
    pct: number;
    asleep: boolean;
    dozing: boolean;
}) {
    if (ringDash(pct, RING_CIRC) == null) {
        return null;
    }
    return (
        <ChipMenu
            menuLabel="Context"
            role="dialog"
            width="w-[360px]"
            // padding as the board has it; a tall popover (every group open) scrolls rather than run off a short window
            panelClass="max-h-[calc(100vh-96px)] overflow-y-auto px-[14px] pb-[10px] pt-[12px]"
            chip={(m) => <ContextRing pct={pct} max={agent.usage?.contextmax} dim={asleep} m={m} />}
            menu={(m) => (
                <ChatContextPopover
                    agent={agent}
                    pct={pct}
                    asleep={asleep}
                    dozing={dozing}
                    onCompact={() => {
                        const blockid = agent.blockId;
                        m.close(true);
                        if (blockid == null) {
                            return;
                        }
                        fireAndForget(() => submitToAgent(blockid, "/compact"));
                    }}
                />
            )}
        />
    );
}

function ContextRing({ pct, max, dim, m }: { pct: number; max?: number; dim: boolean; m: ChipMenuState }) {
    const dash = ringDash(pct, RING_CIRC);
    if (dash == null) {
        return null;
    }
    const rounded = Math.round(pct);
    const level = contextLevel(pct, max);
    const tokens = contextTokens(pct, max);
    const note = contextNote(pct, max);
    // past the warn line the tokens show beside the percent: on a 1M window 25% reads calm while each turn re-reads 250k
    const showTokens = !dim && level !== "ok" && tokens != null;
    return (
        // the padding and the negative margin leave the ring's own box where the plain ring sat: the hover fill reaches 6px
        // past it each side, as the other chips' does
        <button
            type="button"
            data-chip-trigger
            data-chat-context={rounded}
            data-chat-context-level={level}
            aria-haspopup="dialog"
            aria-expanded={m.open}
            title={`Context ${rounded}%${tokens ? ` (${tokens} tokens)` : ""}${note ? ` · ${note}` : ""}`}
            onClick={() => m.setOpen(!m.open)}
            className={cn(
                "-mx-[6px] flex h-[22px] flex-none cursor-pointer items-center gap-[5px] rounded-[6px] px-[6px] text-[12.5px] tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none",
                chipTone(m.open),
                dim ? "text-muted" : RING_TEXT[level]
            )}
        >
            <svg width="14" height="14" viewBox="0 0 36 36" aria-hidden>
                <circle cx="18" cy="18" r="14" fill="none" strokeWidth="5" className="stroke-edge-strong" />
                <circle
                    cx="18"
                    cy="18"
                    r="14"
                    fill="none"
                    strokeWidth="5"
                    strokeDasharray={`${dash} ${RING_CIRC}`}
                    transform="rotate(-90 18 18)"
                    style={{ transitionDuration: `${MOTION.durMacro}s`, transitionTimingFunction: easeFluidCss }}
                    className={cn(
                        "transition-[stroke] motion-reduce:transition-none",
                        dim ? "stroke-muted" : RING_STROKE[level]
                    )}
                />
            </svg>
            <span>{showTokens ? `${rounded}% · ${tokens}` : `${rounded}%`}</span>
        </button>
    );
}

export function ChatFooter({
    agent,
    compact,
}: {
    agent: AgentVM;
    /** leave out the account and the branch and total at the left (a bubble's narrow window) */
    compact?: boolean;
}) {
    const asleep = agent.sleeping != null;
    const { mode, effort: seenEffort, setEffort, read } = useTuiMode(asleep ? undefined : agent.blockId);
    // the effort the hooks report inside each turn: a new report replaces what the screen showed or a pick set
    const reported = reportedEffort(agent.effort);
    useEffect(() => {
        if (reported != null) {
            setEffort(null);
        }
    }, [reported, setEffort]);
    const effort = chipEffort(seenEffort, reported);
    const pickEffort = (level: EffortLevel | "auto", m: ChipMenuState) => {
        m.close(true);
        const blockid = agent.blockId;
        if (blockid == null || asleep) {
            return;
        }
        setEffort(level === "auto" ? null : level);
        fireAndForget(() => submitToAgent(blockid, effortCommand(level)));
    };
    const swap = usePartMotion(microFade);
    // a mode pick's loop: a newer pick, a sleep, another block and an unmount each end the one running
    const run = useRef(0);
    useEffect(
        () => () => {
            run.current++;
        },
        [asleep, agent.blockId]
    );
    const pickMode = (target: ClaudeMode, m: ChipMenuState) => {
        m.close(true);
        const blockid = agent.blockId;
        if (blockid == null || asleep) {
            return;
        }
        const mine = ++run.current;
        fireAndForget(async () => {
            const seen: (ClaudeMode | null)[] = [];
            let presses = 0;
            let reads = 0;
            const look = () => {
                reads++;
                seen.push(read());
            };
            look();
            for (;;) {
                if (mine !== run.current) {
                    return;
                }
                const step = modeStep(seen, target, presses, reads);
                if (step === "done") {
                    return;
                }
                if (step === "no-footer") {
                    // a dialog or a menu covers the mode line, and a Shift+Tab into it would answer the dialog
                    pushToast({
                        title: "Claude Code's mode line is covered: answer what it shows, then pick again",
                        message: "",
                        level: "warn",
                    });
                    return;
                }
                if (step === "give-up") {
                    pushToast({
                        title: `Claude Code did not offer ${modeLabel(target)} in this session`,
                        message: "",
                        level: "warn",
                    });
                    return;
                }
                if (step === "press") {
                    await RpcApi.ControllerInputCommand(TabRpcClient, {
                        blockid,
                        inputdata64: stringToBase64(SHIFT_TAB),
                    });
                    presses++;
                }
                await new Promise((resolve) => setTimeout(resolve, AFTER_PRESS_MS));
                if (mine !== run.current) {
                    return;
                }
                look();
            }
        });
    };
    // a compaction no reply has followed yet is already in agent.usage (usageAfterCompaction, liveagents.ts)
    const pct = agent.usage?.contextpct;
    const hasModel = agent.model != null && agent.model !== "";
    // the Claude account it runs on, left of the model (agentaccountbadge.ts)
    const badge = useAccountBadge(agent.id);
    const account = compact ? null : badge;
    const accountPart = usePartMotion(foldX);
    // The branch and the session's total tokens at the line's left. The roster hands out a new agent object on every
    // status event, so the memo keys on what liveBranches reads of it (its id and transcript), not on the object.
    const archive = useAtomValue(sessionsArchiveAtom);
    const branch = useMemo(
        () => liveBranches(archive, [agent]).get(agent.id),
        [archive, agent.id, agent.transcriptPath]
    );
    const total = useAtomValue(liveTokensAtom).get(agent.id);
    // asleep or falling asleep, the line's left holds the moon and its words (chatcomposer.tsx): branch and total wait
    const dozing = useFallingAsleep(agent.id, asleep) != null;
    const left = footerLeft({ branch, total, quiet: asleep || dozing, compact: compact === true });
    const leftPart = usePartMotion(foldX);
    // null for an agent study mode does not reach, and until wavesrv has answered once
    const studyView = useStudyToggleView(agent);
    return (
        // no box of its own: its parts sit in the wrapping line under the box (chatcomposer.tsx), beside the asleep words.
        // The model, mode and context are one group that never shrinks: when it does not fit beside the words it takes a
        // second line, at the right, rather than run past the Chat's edge (in a bubble's window the words are cut instead).
        <div data-chat-footer className="contents">
            {/* The branch and the total: a basis of 0, so the line never wraps for the sake of the branch, and a grow of
            1000 capped at its own width (max-w-max), so it takes what it needs first and the account gets the rest. It
            never shrinks below min-content, which is the icon, the dot and the total: inside, a grid, not a flex row,
            since a nowrap child of a flex row adds its whole text to the part's min-content and the group would wrap
            before the branch truncated. A minmax(0, max-content) column adds nothing to it and still grows to the full
            name when there is room. With no branch it is the total alone.
            A branch cut to a letter or two says nothing, so it goes whole: the row wraps and shows its first line only,
            the branch asks for 96px (or its own width, if less), and where that does not fit beside the total it falls
            to the line nobody sees. The row runs right to left, so the total is the part that keeps the first line; the
            empty span stands in for it when there is none. */}
            <AnimatePresence initial={false}>
                {left != null ? (
                    <motion.span
                        key="left"
                        {...leftPart}
                        data-chat-footer-left
                        className="flex-[1000_1_0%] max-w-max min-w-min text-[12.5px]"
                    >
                        <span className="flex h-[22px] flex-row-reverse flex-wrap justify-end overflow-hidden">
                            {left.total != null ? (
                                <span
                                    data-chat-total
                                    title={left.total.title}
                                    className="flex h-[22px] items-center whitespace-nowrap text-muted"
                                >
                                    {left.total.text}
                                </span>
                            ) : (
                                <span aria-hidden className="w-0" />
                            )}
                            {left.branch != null ? (
                                <span
                                    className={cn(
                                        "grid h-[22px] max-w-max flex-[1_1_96px] items-center gap-x-1.5",
                                        left.total != null
                                            ? "grid-cols-[auto_minmax(0,max-content)_auto] pr-1.5"
                                            : "grid-cols-[auto_minmax(0,max-content)]"
                                    )}
                                >
                                    <GitBranch
                                        size={12}
                                        strokeWidth={2}
                                        aria-hidden
                                        data-chat-branch-icon
                                        className="-mr-px flex-none text-muted"
                                    />
                                    <span
                                        data-chat-branch
                                        title={`Git branch\n\n${left.branch}`}
                                        className="min-w-0 truncate text-secondary"
                                    >
                                        {left.branch}
                                    </span>
                                    {left.total != null ? (
                                        <span aria-hidden data-chat-dot className="text-ink-faint">
                                            ·
                                        </span>
                                    ) : null}
                                </span>
                            ) : null}
                        </span>
                    </motion.span>
                ) : null}
            </AnimatePresence>
            {/* it takes the line's free width, its words at the right beside the model; with a basis of 0 it never
            pushes the group to a second line, and is cut to nothing first when the line is full. The cap is on the
            words, not on this box: a capped box left the rest of the free width between it and the group, so the
            account floated mid-line instead of beside the model */}
            <AnimatePresence initial={false}>
                {account ? (
                    <motion.span
                        key="account"
                        {...accountPart}
                        className="flex min-w-0 flex-[1_1000_0%] justify-end overflow-hidden"
                    >
                        <span
                            data-chat-account
                            title={account.title}
                            className="flex h-[22px] min-w-0 max-w-[220px] items-center text-[12.5px] text-muted"
                        >
                            <span className="truncate">{account.text}</span>
                        </span>
                    </motion.span>
                ) : null}
            </AnimatePresence>
            {/* ml-auto keeps it at the right on whichever line it lands; in a line narrower than the group, its own
            parts wrap */}
            <div
                data-chat-footer-group=""
                className="ml-auto flex max-w-full flex-none flex-wrap items-center justify-end gap-x-3.5 gap-y-1"
            >
                {/* the group is right-aligned, so the toggle folding in on the first read moves nothing to its right; it
                stays put through on and off (one button), only its fill and words change */}
                <AnimatePresence initial={false}>
                    {studyView != null ? (
                        <Fold key="study">
                            <StudyToggleChip view={studyView} />
                        </Fold>
                    ) : null}
                </AnimatePresence>
                {/* the model chip and the label trade places in one grid cell, so the crossfade stays in place */}
                <div className="grid flex-none items-center">
                    <AnimatePresence initial={false}>
                        {asleep ? (
                            hasModel ? (
                                <motion.span
                                    key="label"
                                    {...swap}
                                    data-chat-model-label
                                    title="The model it ran on"
                                    className="col-start-1 row-start-1 flex h-[22px] max-w-[200px] items-center px-1 text-[12.5px] text-muted"
                                >
                                    <span className="truncate">{agent.model}</span>
                                </motion.span>
                            ) : null
                        ) : (
                            <motion.div key="chip" {...swap} className="col-start-1 row-start-1">
                                <ModelChip agent={agent} effort={effort} onPickEffort={pickEffort} />
                            </motion.div>
                        )}
                    </AnimatePresence>
                </div>
                <AnimatePresence initial={false}>
                    {!asleep && mode != null && modeChipShown(mode) ? (
                        <Fold key="mode">
                            <ModeChip mode={mode} onPick={pickMode} />
                        </Fold>
                    ) : null}
                </AnimatePresence>
                {pct != null ? <ContextChip agent={agent} pct={pct} asleep={asleep} dozing={dozing} /> : null}
            </div>
        </div>
    );
}
