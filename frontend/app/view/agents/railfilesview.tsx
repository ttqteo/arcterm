// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Agent panel's Files view (docs/superpowers/specs/2026-12-14-rail-files-split-design.md): the open files as a row of
// tabs, the file under it with its header across the panel, and the worktree tree in a 250px strip on the right, from the
// header's bottom to the panel's bottom (canvas boards Files.dc.html and FilesEmpty.dc.html). With no file open the left
// side is the empty state and the tree is on the right all the same. A board's panel draws it too, once a file is open
// (`agent` null there). The tree strip is laid over room FileTab keeps free (its `inset`) instead of sitting inside FileTab:
// in there the tree's Esc would close the file, its Ctrl+F would open the file's find and its names would be part of
// [data-rail-file]'s text. The strip's width and that inset are one motion value on MOTION.spring, so the two edges never
// part; the strip's content keeps its 250px while it slides.

import { FileIcon } from "@/app/element/fileicon";
import { MOTION } from "@/app/element/motiontokens";
import { ContextMenuModel } from "@/app/store/contextmenu";
import { buildRailFilesBindings } from "@/app/store/keybindings/bindings";
import { useKeybindings } from "@/app/store/keybindings/store";
import type { Binding } from "@/app/store/keybindings/types";
import { HEAD_ICON_BTN, HEAD_ROW_PX } from "@/app/view/code/fileheader";
import { pathMenuItems } from "@/app/view/code/pathmenu";
import { formatChordString } from "@/util/keysym";
import { cn } from "@/util/util";
import { useAtomValue } from "jotai";
import { Folder, PanelRight, X } from "lucide-react";
import { animate, motion, useMotionValue, type MotionValue } from "motion/react";
import { useEffect, useMemo, useReducer, useRef, type KeyboardEvent } from "react";
import { useSideScroll } from "./agentrailpanel";
import { closeRailFile, keepRailFile, railFilesTreeAtom, selectRailFile, toggleRailFilesTree } from "./agentrailstore";
import {
    activeFile,
    fileRel,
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

// A width is neither a transform nor a layout animation, so MotionConfig's reducedMotion does not drop it: asked when the
// tree shows or hides, not at mount, so a setting changed while arcterm runs counts too
const reducedMotionNow = () =>
    typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

// The tree strip's width: RAIL_FILES_TREE_PX while the tree shows, 0 while it is hidden, sliding between them on
// MOTION.spring (at once under reduced motion). It starts at its target, so a view that mounts with the tree shown, or
// hidden, plays nothing. `present`: the strip is in the page, which it is while shown and while it slides out, so it
// unmounts only once it has gone; hidden, its tree has no focus to keep and no effects to run.
function useTreeSlide(shown: boolean): { width: MotionValue<number>; present: boolean } {
    const width = useMotionValue(shown ? RAIL_FILES_TREE_PX : 0);
    const [, settled] = useReducer((n: number) => n + 1, 0);
    useEffect(() => {
        const target = shown ? RAIL_FILES_TREE_PX : 0;
        if (width.get() === target) {
            return;
        }
        if (reducedMotionNow()) {
            width.set(target);
            settled();
            return;
        }
        // a run that finishes draws the view once more, which is what lets a strip that has slid out go
        const run = animate(width, target, { ...MOTION.spring, onComplete: settled });
        return () => run.stop();
    }, [shown, width]);
    return { width, present: shown || width.get() > 0.5 };
}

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
    const slide = useTreeSlide(mode === "shown");
    // the chord is registered only while a file shows beside a tree that has room: the button's own enabled state
    const bindings = useMemo(buildRailFilesBindings, []);
    useKeybindings(toggle != null && !toggle.disabled ? bindings : NO_BINDINGS);

    return (
        <div data-rail-files data-rail-files-tree={mode} className="flex min-h-0 flex-1 flex-col">
            {fileOpen ? <OpenFilesRow owner={owner} panel={panel} /> : null}
            <div className="relative flex min-h-0 flex-1 flex-col">
                {fileOpen ? (
                    <FileTab
                        model={model}
                        owner={owner}
                        agent={agent}
                        file={open}
                        cwd={cwd}
                        inset={slide.width}
                        headEnd={toggle != null ? <TreeToggle toggle={toggle} /> : undefined}
                    />
                ) : (
                    <FilesEmpty inset={slide.width} />
                )}
                {treeCwd != null && slide.present ? (
                    // from the file header's bottom to the panel's bottom; with no file open there is no header, so the top
                    <motion.nav
                        aria-label="File tree"
                        data-rail-files-tree-strip
                        style={{ width: slide.width, top: fileOpen ? HEAD_ROW_PX : 0 }}
                        className="absolute bottom-0 right-0 overflow-hidden"
                    >
                        <div
                            style={{ width: RAIL_FILES_TREE_PX }}
                            className="flex h-full flex-col border-l border-border"
                        >
                            {/* keyed by owner and cwd: the pane's reload bookkeeping (railtreepane.tsx) belongs to one of each */}
                            <RailTreePane
                                key={`${owner}:${treeCwd}`}
                                model={model}
                                owner={owner}
                                cwd={treeCwd}
                                agentState={agentState}
                            />
                        </div>
                    </motion.nav>
                ) : null}
            </div>
        </div>
    );
}

// No file open: the Files view keeps its width, and the tree is beside this
function FilesEmpty({ inset }: { inset: MotionValue<number> }) {
    return (
        <motion.div
            data-rail-files-empty
            style={{ marginRight: inset }}
            className="flex min-h-0 flex-1 flex-col items-center justify-center gap-1.5 px-4 text-center"
        >
            <Folder size={22} strokeWidth={1.6} aria-hidden className="text-muted" />
            <div className="text-[13px] font-semibold text-primary">Open files appear here</div>
            <div className="text-[12.5px] text-muted">Pick a file in the tree.</div>
        </motion.div>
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

// The open files as tabs, one row full width above the file's header. Overflow scrolls sideways under the fade
// (useSideScroll), and the file on show stays in sight. ←/→/Home/End move between the files while the row has focus.
function OpenFilesRow({ owner, panel }: { owner: string; panel: PanelState }) {
    const ref = useRef<HTMLDivElement>(null);
    const fade = useSideScroll(ref);
    const tabs = panel.files.flatMap((tab) => (tab.current == null ? [] : [{ tab, file: tab.current }]));
    const current = panel.files[panel.active]?.id;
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
        <div
            ref={ref}
            role="tablist"
            aria-label="Open files"
            // data-owns-keys: the row's arrows reach it before the surface's (dispatcher.ts ownsKeys)
            data-owns-keys
            onKeyDown={onKeyDown}
            style={fade ? { maskImage: fade, WebkitMaskImage: fade } : undefined}
            className="flex h-9 shrink-0 items-center gap-0.5 overflow-x-auto border-b border-border px-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
            {tabs.map(({ tab, file }) => (
                <OpenFileTab key={tab.id} owner={owner} tab={tab} file={file} on={tab.id === current} />
            ))}
        </div>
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
