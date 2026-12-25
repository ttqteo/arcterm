// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The New agent dialog's model label and its menu, for a claude launch (docs/superpowers/specs/2026-12-17-new-agent-task-card-
// design.md, section 4): `Opus 5.5 High ⌄`, the model in primary text and the effort in muted. The words come from
// launchermodel.ts: with no pick, the model ~/.claude/settings.json names (a resume's session model) and the effort Claude
// Code would give it; the word "Default" is gone.
//
// The menu, top to bottom: the model rows (1–4 pick one while it is open, Alt+M steps through them shut), More models (a
// submenu opening to its left) and the effort as one row of small buttons. A pick never closes the menu: the check and the
// label change at once; Esc, a press outside, focus leaving or the label closes it. A pick is for this launch only and never
// changes ~/.claude/settings.json.
//
// The account has a label of its own beside it (LaunchAccountPicker, below), so switching it is one press and the account
// a launch runs on is always in view.
//
// A board's draft chat window (chatbubbledraftview.tsx) has it too, on the row under its composer: it passes its own pick and
// handlers (the draft's pick is the draft's, never the dialog's), and opens the menu upward, from the window's foot.
//
// The dialog clips what overflows it (ModalShell's overflow-hidden), and a short one would cut the menu off, so the
// panels are portaled to the body, fixed under the button, or over it when the room below is short (dropplace.ts)
// (ModalShell lets a popover portaled out of its panel take its own Escape, and closes only on a press on its scrim). A
// panel taller than its room scrolls. The main panel and the submenus are siblings in one box, as the chat footer has
// them, so each frosts what is behind.

import { PopoverReveal } from "@/app/element/popoverreveal";
import { globalStore } from "@/app/store/jotaiStore";
import { cn } from "@/util/util";
import { useAtomValue } from "jotai";
import { Check, ChevronDown, ChevronRight, UserRound } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { MENU_CAPTION, menuRow } from "./chatfooter";
import type { AccountChoice } from "./claudeaccount";
import { dropPlace, placeAbove, type DropPlace } from "./dropplace";
import { CardPopover } from "./launchercard";
import {
    effortChoices,
    launchLabel,
    modelRows,
    moreModelRows,
    type LaunchBasis,
    type LaunchEffort,
    type LaunchModel,
    type ModelRowModel,
} from "./launchermodel";
import {
    claudeSettingsAtom,
    launcherEffortAtom,
    launcherModelAtom,
    launcherModelMenuAtom,
    loadClaudeSettings,
} from "./launcherstore";

type Sub = "more";

// The Claude accounts a launch can run on, for the account label (claudeaccount.ts launchAccountChoices): the one it runs
// on, the active one, the project's own, and the word for the one it runs on.
export interface LaunchAccounts {
    choices: AccountChoice[];
    current: string;
    active: string;
    projectOwn: string | null;
    label: string;
    onPick: (pick: string) => void;
}

const PANEL = "rounded-[10px] border border-edge-mid frost p-[6px] shadow-popover overflow-y-auto";
// beside the main panel's left edge, tops level
const SUBMENU = cn("absolute right-[calc(100%+5px)] top-0 z-10", PANEL);
// the room under the button the menu needs whole, at its tallest: a caption and five models, More models, the effort row
const MENU_ROOM = 320;

// A model picked. It never closes the menu: the keys 1–4, which the dialog sends through here, keep it open too.
export function pickLaunchModel(id: LaunchModel): void {
    globalStore.set(launcherModelAtom, id);
}

// the rule between the menu's parts
function Rule() {
    return <div className="mx-2 my-[5px] h-px bg-edge-mid" />;
}

// one model row: its name and a note, and at the right the check when it is picked, else its number key
function ModelRow({
    row,
    onHover,
    onPick,
}: {
    row: ModelRowModel;
    onHover?: () => void;
    onPick: (id: LaunchModel) => void;
}) {
    const { id, label, note, on, digit } = row;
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
                    {/* the label keeps its width and a long note truncates */}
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
            {value !== "" ? (
                <span className="min-w-0 max-w-[150px] truncate text-[11.5px] text-muted">{value}</span>
            ) : null}
            <ChevronRight size={13} aria-hidden className="flex-none text-muted" />
        </button>
    );
}

// the New agent dialog's own: its pick and its menu are the launcher's atoms
const setDialogMenu = (v: boolean) => globalStore.set(launcherModelMenuAtom, v);
const setDialogEffort = (level: LaunchEffort) => globalStore.set(launcherEffortAtom, level);

// where the checked model's own words come from, for the label's title
function sourceWords(current: LaunchModel, checkedNote: string | undefined): string {
    if (current !== "default") {
        return "For this launch only";
    }
    if (checkedNote === "this session") {
        return "The model this session ran on";
    }
    return checkedNote === "settings.json" ? "From settings.json" : "Claude Code picks the model";
}

export function LaunchModelPicker({
    current,
    effort,
    session,
    chord,
    open,
    onModel = pickLaunchModel,
    onEffort = setDialogEffort,
    onOpenChange = setDialogMenu,
    above = false,
}: {
    // what was picked: a model id, "default" for none
    current: LaunchModel;
    effort: LaunchEffort;
    // a resume's session model (SessionInfo.model, "" when it names none): with no pick it is the model the label shows.
    // Left out for a new launch.
    session?: string;
    // the key that steps the pick, named in the label's title; left out, none is
    chord?: string;
    open: boolean;
    // a model or an effort picked (the menu stays open), the menu opened or shut
    onModel?: (id: LaunchModel) => void;
    onEffort?: (level: LaunchEffort) => void;
    onOpenChange?: (open: boolean) => void;
    // the menu always opens over the button, for a button at the foot of a window; left out, it does so only when the room
    // under the button is short
    above?: boolean;
}) {
    const setOpen = onOpenChange;
    const [sub, setSub] = useState<Sub | null>(null);
    // where the box stands: under the button or over it, right edges level, and the room on that side
    const [at, setAt] = useState<(DropPlace & { right: number }) | null>(null);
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
        const place = above ? placeAbove(r, window.innerHeight) : dropPlace(r, window.innerHeight, MENU_ROOM);
        setAt({ ...place, right: window.innerWidth - r.right });
    }, [open, above]);
    // What settings.json names is re-read at mount (each dialog open) and each menu open, so an edit shows.
    const settings = useAtomValue(claudeSettingsAtom);
    useEffect(() => {
        void loadClaudeSettings();
    }, []);
    useEffect(() => {
        if (open) {
            void loadClaudeSettings();
        }
    }, [open]);
    const basis: LaunchBasis = { settings, session };
    const fit: CSSProperties | undefined = at == null ? undefined : { maxHeight: at.room };
    const label = launchLabel(current, effort, basis);
    const rows = modelRows(current, basis);
    const more = moreModelRows(current, basis);
    const efforts = effortChoices(current, effort, basis);
    // the More models row names the pick it holds, unless the first row already is that model
    const moreValue = more.find((r) => r.on && !rows.some((x) => x.id === r.id))?.label ?? "";
    // the submenus stand beside the main panel, tops level (bottoms level when the menu opens upward)
    const up = at?.up ?? above;
    const submenu = up ? cn(SUBMENU, "bottom-0 top-auto") : SUBMENU;
    const origin = up ? "bottom right" : "top right";
    const title = sourceWords(current, rows.find((r) => r.on)?.note);
    return (
        <div
            // the name and the effort keep their width; an account label before it gives way first, down to its icons (44px)
            className="relative min-w-0 max-w-full shrink-0 not-first:max-w-[calc(100%-44px)]"
            onBlur={(e) => {
                // the portaled panels are outside this box in the DOM, though their blur bubbles here
                const to = e.relatedTarget as Node | null;
                if (!e.currentTarget.contains(to) && !box.current?.contains(to)) {
                    setOpen(false);
                }
            }}
            onKeyDown={(e) => {
                // an Escape on the label or in the menu shuts the menu and leaves the dialog or window under it open
                if (e.key === "Escape" && open) {
                    e.stopPropagation();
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
                title={`${title}${chord ? ` (${chord})` : ""}`}
                onClick={() => setOpen(!open)}
                className={cn(
                    "flex max-w-full cursor-pointer items-center gap-1 rounded-[6px] px-1.5 py-[3px] text-[12px] text-muted hover:bg-surface-hover",
                    open && "bg-surface-hover"
                )}
            >
                {/* a long raw id from settings.json truncates rather than pushing the row's other parts out */}
                <span data-launcher-model-name className="min-w-0 max-w-[240px] truncate text-primary">
                    {label.model}
                </span>
                {label.effort !== "" ? (
                    <span data-launcher-effort-name className="flex-none whitespace-nowrap">
                        {label.effort}
                    </span>
                ) : null}
                <ChevronDown size={12} strokeWidth={2} className="shrink-0" />
            </button>
            {/* it reveals from the button's corner (DESIGN.md Motion); Alt+M and a pick change the label without it */}
            {createPortal(
                <div
                    ref={box}
                    data-launcher-model-box
                    className="fixed z-[80] w-[300px]"
                    data-launcher-model-side={up ? "above" : "below"}
                    style={
                        at == null
                            ? { visibility: "hidden" }
                            : {
                                  top: at.up ? undefined : at.offset,
                                  bottom: at.up ? at.offset : undefined,
                                  right: at.right,
                              }
                    }
                >
                    <PopoverReveal open={open} origin={origin} className={PANEL} style={fit}>
                        <div role="menu" aria-label="Model" data-launcher-model-menu>
                            <div className={MENU_CAPTION}>Model</div>
                            {rows.map((r) => (
                                <ModelRow key={r.id} row={r} onHover={() => setSub(null)} onPick={onModel} />
                            ))}
                            <SubmenuRow name="more" label="More models" value={moreValue} sub={sub} setSub={setSub} />
                            {efforts.length > 0 ? (
                                <>
                                    <Rule />
                                    <div className={MENU_CAPTION} onPointerEnter={() => setSub(null)}>
                                        Effort
                                    </div>
                                    <div
                                        role="radiogroup"
                                        aria-label="Effort"
                                        data-launcher-effort-row
                                        onPointerEnter={() => setSub(null)}
                                        className="flex gap-[2px] px-[2px] pb-[2px]"
                                    >
                                        {efforts.map((c) => (
                                            <button
                                                key={c.level}
                                                type="button"
                                                role="radio"
                                                aria-checked={c.on}
                                                tabIndex={-1}
                                                title={c.title}
                                                data-launcher-effort-item={c.level}
                                                onClick={() => onEffort(c.level)}
                                                className={cn(
                                                    "h-[26px] flex-1 cursor-pointer whitespace-nowrap rounded-[6px] text-[12px] transition-colors hover:bg-surface-hover hover:text-primary motion-reduce:transition-none",
                                                    c.on
                                                        ? "bg-surface-selected font-semibold text-primary"
                                                        : "text-muted"
                                                )}
                                            >
                                                {c.label}
                                            </button>
                                        ))}
                                    </div>
                                </>
                            ) : null}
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
                            {more.map((r) => (
                                <ModelRow key={r.id} row={r} onPick={onModel} />
                            ))}
                        </div>
                    </PopoverReveal>
                </div>,
                document.body
            )}
        </div>
    );
}

// The account a claude launch runs on, beside the model label: `👤 work ⌄`. A press opens the accounts in a list under it
// (over it when the room below is short); a pick closes it and is for this launch only. Drawn only when there is more than
// one account to pick from: with one, there is nothing to switch.
export function LaunchAccountPicker({ accounts }: { accounts: LaunchAccounts }) {
    const [open, setOpen] = useState(false);
    const trigger = useRef<HTMLButtonElement>(null);
    if (accounts.choices.length < 2) {
        return null;
    }
    const close = () => setOpen(false);
    return (
        <div
            // whole while the row has room; short of it, it shrinks before the model label does, to its icons (44px)
            className="relative min-w-[44px] shrink"
            onKeyDown={(e) => {
                // an Escape on the label shuts the list and leaves the dialog under it open
                if (e.key === "Escape" && open) {
                    e.stopPropagation();
                    close();
                }
            }}
        >
            <button
                ref={trigger}
                type="button"
                tabIndex={-1}
                data-launcher-account={accounts.current}
                aria-haspopup="menu"
                aria-expanded={open}
                title={`Runs on ${accounts.label}: press to switch account for this launch`}
                onClick={() => setOpen(!open)}
                className={cn(
                    "flex max-w-full cursor-pointer items-center gap-1 rounded-[6px] px-1.5 py-[3px] text-[12px] text-muted hover:bg-surface-hover",
                    open && "bg-surface-hover"
                )}
            >
                <UserRound size={12} strokeWidth={2} aria-hidden className="shrink-0" />
                <span data-launcher-account-name className="min-w-0 truncate text-primary">
                    {accounts.label}
                </span>
                <ChevronDown size={12} strokeWidth={2} className="shrink-0" />
            </button>
            <CardPopover open={open} anchorRef={trigger} width={240} onClose={close} label="Account" name="account">
                <div role="menu" aria-label="Account" data-launcher-submenu="account">
                    <div className={MENU_CAPTION}>Account</div>
                    {accounts.choices.map((c) => {
                        const on = c.id === accounts.current;
                        const note =
                            c.id === accounts.projectOwn ? "project" : c.id === accounts.active ? "active" : "";
                        return (
                            <button
                                key={c.pick}
                                type="button"
                                role="menuitemradio"
                                aria-checked={on}
                                tabIndex={-1}
                                data-launcher-account-item={c.pick}
                                onClick={() => {
                                    accounts.onPick(c.pick);
                                    close();
                                }}
                                className={menuRow(on)}
                            >
                                <span className="min-w-0 flex-1 truncate text-left">{c.label}</span>
                                {note ? <span className="flex-none text-[11.5px] text-muted">{note}</span> : null}
                                <span className="flex w-[14px] flex-none justify-center">
                                    {on ? <Check size={13} aria-hidden className="text-primary" /> : null}
                                </span>
                            </button>
                        );
                    })}
                </div>
            </CardPopover>
        </div>
    );
}
