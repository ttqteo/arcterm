// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Agent panel's Files view (docs/superpowers/specs/2026-12-14-rail-files-split-design.md): the open files as a row of
// tabs, the file under it with its header across the panel, and the worktree tree in a 250px strip on the right, from the
// header's bottom to the panel's bottom (canvas boards Files.dc.html and FilesEmpty.dc.html). With no file open the left
// side is the empty state and the tree is on the right all the same. A board's panel draws it too, once a file is open
// (`agent` null there). The tree strip is laid over room FileTab keeps free (its `inset`) instead of sitting inside FileTab:
// in there the tree's Esc would close the file, its Ctrl+F would open the file's find and its names would be part of
// [data-rail-file]'s text. The tree shows and hides at once, with no slide: a toggle the person presses to get room back
// should give it the same frame.

import { PanelErrorBoundary } from "@/app/element/errorboundary";
import { FileIcon } from "@/app/element/fileicon";
import { PopoverReveal } from "@/app/element/popoverreveal";
import { ContextMenuModel } from "@/app/store/contextmenu";
import { buildRailFilesBindings } from "@/app/store/keybindings/bindings";
import { useKeybindings } from "@/app/store/keybindings/store";
import type { Binding } from "@/app/store/keybindings/types";
import { HEAD_ICON_BTN, HEAD_ROW_PX } from "@/app/view/code/fileheader";
import { pathMenuItems } from "@/app/view/code/pathmenu";
import { formatChordString } from "@/util/keysym";
import { cn } from "@/util/util";
import {
    autoUpdate,
    flip,
    FloatingFocusManager,
    FloatingPortal,
    offset,
    shift,
    useClick,
    useDismiss,
    useFloating,
    useInteractions,
} from "@floating-ui/react";
import { useAtomValue } from "jotai";
import { ChevronDown, Folder, PanelRight, X } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useSideScroll } from "./agentrailpanel";
import { closeRailFile, keepRailFile, railFilesTreeAtom, selectRailFile, toggleRailFilesTree } from "./agentrailstore";
import {
    activeFile,
    fileRel,
    fileTabFolder,
    fileTabLabel,
    nextTab,
    RAIL_FILES_TREE_PX,
    type FileRef,
    type FileTab as OpenTab,
    type PanelState,
} from "./agentrailtabs";
import type { AgentsViewModel } from "./agents";
import type { AgentVM } from "./agentsviewmodel";
import { FileTab } from "./filetab";
import { filesTreeMode, filesTreeToggle, type FilesTreeToggle } from "./railfilesmode";
import { RailTreePane } from "./railtreepane";

// the Hide file tree key; the binding itself is buildRailFilesBindings' (bindings.ts)
const TREE_CHORD = "Ctrl:Shift:y";
const NO_BINDINGS: Binding[] = [];

// `owner`: the panel's key (railowner.ts). `agent`: the agent the panel is, null for a board's. `treeCwd`: the folder the
// tree lists, null when the owner has nothing to list (a subagent's interior): files alone then, with no tree and no Hide
// file tree button. `cwd`: the folder FileTab's pins and quotes are relative to. `agentState`: RailTreePane's signal to
// read the tree again. `width`: the panel's width now, which says whether the tree has room beside a file.
export function RailFilesView({
    model,
    owner,
    agent,
    panel,
    treeCwd,
    cwd,
    agentState,
    width,
}: {
    model: AgentsViewModel;
    owner: string;
    agent: AgentVM | null;
    panel: PanelState;
    treeCwd: string | null;
    cwd: string | null;
    agentState: string | null | undefined;
    width: number;
}) {
    const open = activeFile(panel);
    const fileOpen = open != null && open.current != null;
    const on = useAtomValue(railFilesTreeAtom);
    const hasTree = treeCwd != null;
    const mode = filesTreeMode({ hasTree, fileOpen, on, width });
    const toggle = filesTreeToggle({ hasTree, fileOpen, on, width }, formatChordString(TREE_CHORD));
    // hidden, the strip is out of the page: its tree has no focus to keep and no effects to run
    const shown = treeCwd != null && mode === "shown";
    const inset = shown ? RAIL_FILES_TREE_PX : 0;
    // the chord is registered only while a file shows beside a tree that has room: the button's own enabled state
    const bindings = useMemo(buildRailFilesBindings, []);
    useKeybindings(toggle != null && !toggle.disabled ? bindings : NO_BINDINGS);

    return (
        <div data-rail-files data-rail-files-tree={mode} className="flex min-h-0 flex-1 flex-col">
            {fileOpen ? <OpenFilesRow owner={owner} panel={panel} /> : null}
            <div className="relative flex min-h-0 flex-1 flex-col">
                {fileOpen ? (
                    <PanelErrorBoundary name="File" resetKey={`${open.id}:${open.current?.abs}`}>
                        <FileTab
                            model={model}
                            owner={owner}
                            agent={agent}
                            file={open}
                            cwd={cwd}
                            inset={inset}
                            headEnd={toggle != null ? <TreeToggle toggle={toggle} /> : undefined}
                        />
                    </PanelErrorBoundary>
                ) : (
                    <FilesEmpty inset={inset} />
                )}
                {shown ? (
                    // from the file header's bottom to the panel's bottom; with no file open there is no header, so the top
                    <nav
                        aria-label="File tree"
                        data-rail-files-tree-strip
                        style={{ width: RAIL_FILES_TREE_PX, top: fileOpen ? HEAD_ROW_PX : 0 }}
                        className="absolute bottom-0 right-0 flex flex-col border-l border-border"
                    >
                        {/* keyed by owner and cwd: the pane's reload bookkeeping (railtreepane.tsx) belongs to one of each */}
                        <RailTreePane
                            key={`${owner}:${treeCwd}`}
                            model={model}
                            owner={owner}
                            cwd={treeCwd}
                            agentState={agentState}
                            sendTo={
                                agent?.blockId != null
                                    ? { blockId: agent.blockId, agent: agent.kind !== "terminal" }
                                    : null
                            }
                        />
                    </nav>
                ) : null}
            </div>
        </div>
    );
}

// No file open: the Files view keeps its width, and the tree is beside this
function FilesEmpty({ inset }: { inset: number }) {
    return (
        <div
            data-rail-files-empty
            style={{ marginRight: inset }}
            className="flex min-h-0 flex-1 flex-col items-center justify-center gap-1.5 px-4 text-center"
        >
            <Folder size={22} strokeWidth={1.6} aria-hidden className="text-muted" />
            <div className="text-[13px] font-semibold text-primary">Open files appear here</div>
            <div className="text-[12.5px] text-muted">Pick a file in the tree.</div>
        </div>
    );
}

// Hide file tree, at the file header's right end: pressed while the tree shows. Disabled, with its reason, when the panel is
// too narrow for the tree (it is hidden then, and the shared switch stays as it was)
function TreeToggle({ toggle }: { toggle: FilesTreeToggle }) {
    return (
        <button
            type="button"
            data-rail-files-tree-toggle
            aria-pressed={toggle.shown}
            aria-label={toggle.label}
            title={toggle.title}
            disabled={toggle.disabled}
            onClick={() => toggleRailFilesTree()}
            className={cn(HEAD_ICON_BTN, toggle.shown && "bg-surface-selected text-primary")}
        >
            <PanelRight size={15} strokeWidth={1.8} aria-hidden />
        </button>
    );
}

const TAB_ON = "bg-surface-selected text-primary";
const TAB_OFF = "text-muted hover:bg-surface-hover hover:text-secondary";

type OpenEntry = { tab: OpenTab; file: FileRef };

// The open files as tabs, one row full width above the file's header. Overflow scrolls sideways under the fade
// (useSideScroll), and the file on show stays in sight. ←/→/Home/End move between the files while the row has focus.
// While the tabs do not all fit, a ⌄ at the row's end lists every open file (OpenFilesMenu), as the Ask tab's side chats
// do (railasktabs.tsx).
function OpenFilesRow({ owner, panel }: { owner: string; panel: PanelState }) {
    const ref = useRef<HTMLDivElement>(null);
    const fade = useSideScroll(ref);
    const tabs: OpenEntry[] = panel.files.flatMap((tab) => (tab.current == null ? [] : [{ tab, file: tab.current }]));
    const current = panel.files[panel.active]?.id;
    // whether the tabs are wider than the row: after each render (a tab opened, closed or renamed) and when the row is
    // resized. The ⌄ takes its room from the row, so a row that fits without it never gets it.
    const [overflows, setOverflows] = useState(false);
    const measure = () => {
        const el = ref.current;
        if (el != null) {
            setOverflows(el.scrollWidth > el.clientWidth + 1);
        }
    };
    useLayoutEffect(measure);
    useEffect(() => {
        const el = ref.current;
        if (el == null) {
            return;
        }
        const ro = new ResizeObserver(measure);
        ro.observe(el);
        return () => ro.disconnect();
    }, []);
    // Only the row scrolls: scrollIntoView would also scroll the panel's clipping boxes while it slides open.
    useEffect(() => {
        const row = ref.current;
        const button = row?.querySelector<HTMLElement>(`[data-rail-file-tab="${current}"]`);
        if (row == null || button?.parentElement == null) {
            return;
        }
        const tab = button.parentElement.getBoundingClientRect();
        const box = row.getBoundingClientRect();
        if (tab.left < box.left) {
            row.scrollLeft -= box.left - tab.left;
        } else if (tab.right > box.right) {
            row.scrollLeft += tab.right - box.right;
        }
    }, [current, tabs.length]);
    const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight" && e.key !== "Home" && e.key !== "End") {
            return;
        }
        e.preventDefault();
        e.stopPropagation();
        if (current == null || tabs.length === 0) {
            return;
        }
        const next = nextTab(
            tabs.map((t) => t.tab.id),
            current,
            e.key
        );
        selectRailFile(owner, next);
        requestAnimationFrame(() =>
            ref.current?.querySelector<HTMLElement>(`[data-rail-file-tab="${next}"]`)?.focus({ preventScroll: true })
        );
    };
    return (
        <div data-rail-files-row className="flex h-9 shrink-0 items-center border-b border-border">
            <div
                ref={ref}
                role="tablist"
                aria-label="Open files"
                // data-owns-keys: the row's arrows reach it before the surface's (dispatcher.ts ownsKeys)
                data-owns-keys
                onKeyDown={onKeyDown}
                style={fade ? { maskImage: fade, WebkitMaskImage: fade } : undefined}
                className="flex h-full min-w-0 flex-1 items-center gap-0.5 overflow-x-auto px-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
                {tabs.map(({ tab, file }) => (
                    <OpenFileTab key={tab.id} owner={owner} tab={tab} file={file} on={tab.id === current} />
                ))}
            </div>
            {overflows ? <OpenFilesMenu owner={owner} tabs={tabs} current={current} /> : null}
        </div>
    );
}

// the menu's panel and rows, as the app's context menu draws them (contextmenu.tsx PANEL and ITEM)
const MENU_PANEL =
    "min-w-[220px] max-w-[min(360px,calc(100vw-16px))] rounded-[8px] border border-edge-strong frost p-1 shadow-popover-md";
const MENU_ROW = "group flex items-center gap-1 rounded-md pr-1 text-[12.5px]";
const MENU_ROW_SEL = '[data-rail-files-menu-row] > [role="menuitemradio"]';

// The ⌄ at the open files' row's end, there while the tabs do not all fit, and the list it opens: every open file in the
// row's order, its icon, its name (in italics while it is the preview tab) and its folder under it, the one on show
// marked. A click shows a file and closes the list; the × (or a middle click, or Delete on the focused row) closes the
// file and keeps the list open, so several can go in a row. ↑/↓/Home/End move between the rows; Esc closes the list and
// gives the focus back to the ⌄.
function OpenFilesMenu({ owner, tabs, current }: { owner: string; tabs: OpenEntry[]; current: number | undefined }) {
    const [open, setOpen] = useState(false);
    const { refs, floatingStyles, context, placement } = useFloating({
        open,
        onOpenChange: setOpen,
        placement: "bottom-end",
        middleware: [offset(4), flip(), shift({ padding: 8 })],
        whileElementsMounted: autoUpdate,
    });
    const { getReferenceProps, getFloatingProps } = useInteractions([useClick(context), useDismiss(context)]);
    const onRow = useRef<HTMLButtonElement>(null);
    const rows = () => Array.from(refs.floating.current?.querySelectorAll<HTMLElement>(MENU_ROW_SEL) ?? []);
    const close = (id: number) => {
        // the focus moves to the row that takes this one's place before it unmounts, else it would fall to <body>
        const all = rows();
        const at = all.findIndex((r) => r.parentElement?.getAttribute("data-rail-files-menu-row") === String(id));
        const had = at >= 0 && all[at].parentElement?.contains(document.activeElement);
        closeRailFile(owner, id);
        if (had) {
            requestAnimationFrame(() => {
                const left = rows();
                left[Math.min(at, left.length - 1)]?.focus();
            });
        }
    };
    const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
        const all = rows();
        const at = all.findIndex((r) => r.parentElement?.contains(document.activeElement));
        if (e.key === "Delete" && at >= 0) {
            e.preventDefault();
            close(tabs[at].tab.id);
            return;
        }
        const to =
            e.key === "ArrowDown"
                ? (at + 1) % all.length
                : e.key === "ArrowUp"
                  ? (at - 1 + all.length) % all.length
                  : e.key === "Home"
                    ? 0
                    : e.key === "End"
                      ? all.length - 1
                      : -1;
        if (to >= 0 && all.length > 0) {
            e.preventDefault();
            e.stopPropagation();
            all[to].focus();
        }
    };
    return (
        <>
            <button
                type="button"
                ref={refs.setReference}
                data-rail-files-all
                title="All open files"
                aria-label="All open files"
                aria-haspopup="menu"
                aria-expanded={open}
                {...getReferenceProps()}
                className={cn(
                    "mr-1.5 flex h-[26px] w-[26px] shrink-0 cursor-pointer items-center justify-center rounded-[6px] border-0 bg-transparent outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent",
                    open ? TAB_ON : TAB_OFF
                )}
            >
                <ChevronDown size={15} strokeWidth={1.8} aria-hidden />
            </button>
            {open ? (
                <FloatingPortal>
                    <FloatingFocusManager context={context} initialFocus={onRow} modal={false}>
                        <div
                            ref={refs.setFloating}
                            role="menu"
                            aria-label="Open files"
                            data-rail-files-menu
                            // its arrows and Delete are its own, not the surface's (dispatcher.ts ownsKeys)
                            data-owns-keys
                            style={floatingStyles}
                            className="z-[1000] outline-none"
                            {...getFloatingProps({ onKeyDown })}
                        >
                            <PopoverReveal
                                open
                                origin={placement.startsWith("top") ? "bottom right" : "top right"}
                                className={MENU_PANEL}
                            >
                                {tabs.map(({ tab, file }) => {
                                    const on = tab.id === current;
                                    const label = fileTabLabel(file);
                                    const folder = fileTabFolder(file);
                                    return (
                                        <div
                                            key={tab.id}
                                            data-rail-files-menu-row={tab.id}
                                            onMouseDown={(e) => e.button === 1 && e.preventDefault()}
                                            onAuxClick={(e) => {
                                                if (e.button === 1) {
                                                    e.preventDefault();
                                                    close(tab.id);
                                                }
                                            }}
                                            className={cn(
                                                MENU_ROW,
                                                on
                                                    ? "bg-surface-selected text-primary"
                                                    : "text-secondary hover:bg-surface-hover hover:text-primary"
                                            )}
                                        >
                                            <button
                                                type="button"
                                                role="menuitemradio"
                                                aria-checked={on}
                                                ref={on ? onRow : undefined}
                                                title={file.abs}
                                                onClick={() => {
                                                    selectRailFile(owner, tab.id);
                                                    setOpen(false);
                                                }}
                                                className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-md border-0 bg-transparent py-1.5 pl-2.5 text-left text-inherit outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                                            >
                                                <FileIcon path={file.abs} size={15} />
                                                <span className="flex min-w-0 flex-col">
                                                    <span className={cn("truncate", tab.preview && "italic")}>
                                                        {label}
                                                    </span>
                                                    {folder != null ? (
                                                        <span className="truncate text-[11px] leading-[1.3] text-muted">
                                                            {folder}
                                                        </span>
                                                    ) : null}
                                                </span>
                                            </button>
                                            <button
                                                type="button"
                                                aria-label={`Close ${label}`}
                                                data-rail-files-menu-close={label}
                                                tabIndex={-1}
                                                onClick={() => close(tab.id)}
                                                className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-[4px] border-0 bg-transparent text-muted outline-none hover:bg-pill hover:text-primary"
                                            >
                                                <X size={12} strokeWidth={2} aria-hidden />
                                            </button>
                                        </div>
                                    );
                                })}
                            </PopoverReveal>
                        </div>
                    </FloatingFocusManager>
                </FloatingPortal>
            ) : null}
        </>
    );
}

// One open file's tab: its icon and name (in italics while it is the preview tab, which the next click in the tree
// replaces), and a close ×. A click shows it, a double click keeps a preview tab, a middle click closes it, a right click
// gives the path's menu. The × shows on the tab on show and on one that is hovered or focused.
function OpenFileTab({ owner, tab, file, on }: { owner: string; tab: OpenTab; file: FileRef; on: boolean }) {
    const label = fileTabLabel(file);
    return (
        // the mousedown keeps Windows' autoscroll from starting on a middle click
        <div
            onMouseDown={(e) => e.button === 1 && e.preventDefault()}
            onAuxClick={(e) => {
                if (e.button === 1) {
                    e.preventDefault();
                    closeRailFile(owner, tab.id);
                }
            }}
            onContextMenu={(e) =>
                ContextMenuModel.getInstance().showContextMenu(pathMenuItems(file.abs, fileRel(file)), e)
            }
            className={cn(
                "group flex h-[26px] max-w-[260px] shrink-0 items-center rounded-[6px]",
                on ? TAB_ON : TAB_OFF
            )}
        >
            <button
                type="button"
                role="tab"
                aria-selected={on}
                tabIndex={on ? 0 : -1}
                data-rail-file-tab={tab.id}
                data-preview={tab.preview ? "" : undefined}
                title={file.abs}
                onClick={() => selectRailFile(owner, tab.id)}
                onDoubleClick={() => {
                    if (tab.preview) {
                        keepRailFile(owner, tab.id);
                    }
                }}
                className="flex min-w-0 cursor-pointer items-center gap-1.5 rounded-[6px] border-0 bg-transparent py-0 pl-2 pr-1 text-[12px] text-inherit outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
            >
                <FileIcon path={file.abs} size={14} />
                <span className={cn("min-w-0 truncate", tab.preview && "italic")}>{label}</span>
            </button>
            <button
                type="button"
                aria-label={`Close ${label}`}
                data-rail-file-close={label}
                tabIndex={on ? 0 : -1}
                onClick={() => closeRailFile(owner, tab.id)}
                className={cn(
                    "mr-1 flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded-[4px] border-0 bg-transparent text-muted outline-none hover:bg-pill hover:text-primary focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-accent",
                    on ? "opacity-100" : "opacity-0 group-hover:opacity-100"
                )}
            >
                <X size={11} strokeWidth={2} aria-hidden />
            </button>
        </div>
    );
}
