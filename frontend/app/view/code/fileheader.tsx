// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The parts of a file's header row, shared by Code's path bar (codepathbar.tsx) and the Agent panel's File tab
// (filetab.tsx), so the two read the same: the path as a breadcrumb whose file name copies the path, the views as an
// icon switch, and a ⋯ menu for the copy items and the toggles. Only state (unsaved, Live, the line) and the next step
// (Open in Code) stay out on the row; the ⋯ rows show each toggle's state and its key.

import { useCopyFeedback } from "@/app/element/copyfeedback";
import { CrossFade } from "@/app/element/crossfade";
import { useMenuButton } from "@/app/element/usemenubutton";
import { ContextMenuModel } from "@/app/store/contextmenu";
import { cn } from "@/util/util";
import { Check, Code, Copy, Ellipsis, Eye, FileDiff, FileText, X, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { fileCrumbs } from "./filecrumbs";
import { pathMenuItems } from "./pathmenu";

type DataAttrs = Record<`data-${string}`, string | undefined>;

// the row both headers sit in, one height for both
export const HEAD_ROW = "flex h-9 shrink-0 items-center gap-1.5 border-b border-border px-2.5";
// its height in px (h-9, the border inside it): where a pane laid under the header starts (the Files view's tree strip,
// railfilesview.tsx). Keep it equal to HEAD_ROW's height class.
export const HEAD_ROW_PX = 36;
export const HEAD_ICON_BTN =
    "flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[6px] border-0 bg-transparent text-muted hover:bg-surface-hover hover:text-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-default disabled:text-edge-strong disabled:hover:bg-transparent";
const COPIED_MS = 1200;

// `dir`/`name`: the path as the header names it ("a/b/" and "c.ts"). `rel`: the path relative to its folder, for the
// right-click menu's Copy relative path, null outside one. `maxDirs`: the folders shown before the head folds to "…".
// `onDir`: a folder crumb's click (Code shows it in Files); absent, the folders are plain text.
export function FileCrumbs(p: {
    dir: string;
    name: string;
    abs: string;
    rel: string | null;
    maxDirs: number;
    line?: number | null;
    dirty?: boolean;
    onDir?: (path: string) => void;
    attrs?: DataAttrs;
}) {
    const { dir, name, abs, rel, maxDirs, line, dirty, onDir, attrs } = p;
    const [copied, setCopied] = useState(false);
    const { folded, dirs } = fileCrumbs(dir, maxDirs);
    const sep = (
        <span aria-hidden className="flex-none text-ink-faint">
            /
        </span>
    );
    return (
        <div className="flex min-w-0 flex-1 items-center gap-0.5 text-[12px]">
            {folded != null ? (
                <>
                    <span title={folded} className="flex-none px-0.5 text-muted">
                        …
                    </span>
                    {sep}
                </>
            ) : null}
            {dirs.map((d) => (
                <span key={d.path} className="flex min-w-[3ch] shrink-[4] items-center gap-0.5">
                    {onDir != null ? (
                        <button
                            type="button"
                            title={`Show ${d.path} in Files`}
                            onClick={() => onDir(d.path)}
                            className="min-w-0 cursor-pointer truncate rounded-[4px] border-0 bg-transparent px-1 py-[2px] text-muted hover:bg-surface-hover hover:text-secondary"
                        >
                            {d.label}
                        </button>
                    ) : (
                        <span className="min-w-0 truncate px-0.5 text-muted">{d.label}</span>
                    )}
                    {sep}
                </span>
            ))}
            {/* the file name is the copy button: a click copies the absolute path, a right-click offers the rest */}
            <button
                type="button"
                {...attrs}
                aria-label={copied ? "Copied" : `Copy path: ${abs}`}
                title={copied ? "Copied" : `${abs}\nClick to copy`}
                onClick={() => {
                    void navigator.clipboard?.writeText(abs);
                    setCopied(true);
                    window.setTimeout(() => setCopied(false), COPIED_MS);
                }}
                onContextMenu={(ev) => ContextMenuModel.getInstance().showContextMenu(pathMenuItems(abs, rel), ev)}
                className="flex min-w-[6ch] shrink cursor-pointer items-center gap-1 rounded-[4px] border-0 bg-transparent px-1 py-[2px] text-left hover:bg-surface-hover"
            >
                <span className="min-w-0 truncate font-medium text-ink-hi">
                    {name}
                    {line != null ? <span className="font-normal text-muted">:{line}</span> : null}
                </span>
                {copied ? <Check size={12} strokeWidth={2} aria-hidden className="flex-none text-accent-soft" /> : null}
            </button>
            {dirty ? (
                <span
                    aria-label="Unsaved edits"
                    title="Unsaved edits"
                    className="size-[6px] flex-none rounded-full bg-accent-soft"
                />
            ) : null}
        </div>
    );
}

const VIEW_ICON: Record<string, LucideIcon> = { preview: Eye, source: Code, diff: FileDiff, pdf: FileText };
const VIEW_LABEL: Record<string, string> = { preview: "Preview", source: "Source", diff: "Diff", pdf: "PDF" };

export type ViewChoice = { key: string; disabled?: boolean; title?: string; attrs: DataAttrs };

// the views a file offers, as icons: the name is the tooltip and the label. A ledger's are in words, its Preview being
// "Ledger", in the same frame.
export function ViewSwitch({
    choices,
    current,
    onPick,
    ledger,
}: {
    choices: ViewChoice[];
    current: string;
    onPick: (key: string) => void;
    ledger?: boolean;
}) {
    return (
        <div
            role="group"
            aria-label="View"
            className="flex flex-none items-center gap-0.5 rounded-[6px] border border-border p-[2px]"
        >
            {choices.map((c) => {
                const Icon = VIEW_ICON[c.key] ?? Code;
                const label = ledger && c.key === "preview" ? "Ledger" : (VIEW_LABEL[c.key] ?? c.key);
                return (
                    <button
                        key={c.key}
                        type="button"
                        {...c.attrs}
                        aria-label={label}
                        aria-pressed={c.key === current}
                        disabled={c.disabled}
                        title={c.title ?? label}
                        onClick={() => onPick(c.key)}
                        className={cn(
                            "flex h-[22px] cursor-pointer items-center justify-center rounded-[4px] border-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-default disabled:opacity-40",
                            ledger ? "px-2 text-[11px]" : "w-[26px]",
                            c.key === current
                                ? "bg-accent/10 text-accent-soft"
                                : "bg-transparent text-muted hover:text-primary"
                        )}
                    >
                        {ledger ? label : <Icon size={13} strokeWidth={1.9} aria-hidden />}
                    </button>
                );
            })}
        </div>
    );
}

// Copies the file's whole text (a Markdown file's source, whichever view shows), with a ✓ once it is copied
export function FileCopyButton({ text }: { text: string }) {
    const { state, copy } = useCopyFeedback();
    const Glyph = state === "copied" ? Check : state === "failed" ? X : Copy;
    const label = state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : "Copy the file's content";
    return (
        <button
            type="button"
            data-file-copy={state}
            aria-label={label}
            title={label}
            onClick={() => copy(text)}
            className={HEAD_ICON_BTN}
        >
            <CrossFade swapKey={state}>
                <Glyph
                    size={14}
                    aria-hidden
                    className={cn(state === "copied" && "text-success", state === "failed" && "text-error")}
                />
            </CrossFade>
        </button>
    );
}

// the ⋯ button: the app's menu under it, with `items` as they are when it opens
export function FileMenuButton({ items, attrs }: { items: ContextMenuItem[]; attrs: DataAttrs }) {
    const { open, onClick } = useMenuButton(items);
    return (
        <button
            type="button"
            {...attrs}
            aria-haspopup="menu"
            aria-expanded={open}
            aria-label="More"
            title="More"
            onClick={onClick}
            className={cn(HEAD_ICON_BTN, open && "bg-surface-hover text-primary")}
        >
            <Ellipsis size={15} strokeWidth={1.8} aria-hidden />
        </button>
    );
}
