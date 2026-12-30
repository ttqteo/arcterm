// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The file window's page (docs/superpowers/specs/2026-12-14-file-window-design.md): one file to read beside your work, in
// its Preview, Source or Diff, read again when it changes. A link followed inside it stays in this window, with Back and
// Forward; to edit, Open in Code goes back to the main window. It is built from the File tab's own pieces (the header, the
// Markdown core, the frames, the state block), but the page boots no cockpit and loads no Monaco, so everything it imports
// is walked by frontend/tauri/filewindowimports.test.ts: keep out of it anything that reaches the agents view.

import { ContextMenuHost } from "@/app/element/contextmenuhost";
import { fileLabel, fileRel, type FileRef } from "@/app/view/agents/agentrailtabs";
import { DeckFrame } from "@/app/view/agents/deckframe";
import { DocFindBar } from "@/app/view/agents/docfindbar";
import { OUTLINE_SELECTOR, OutlineRail } from "@/app/view/agents/docoutlineview";
import { DocxFrame } from "@/app/view/agents/docxframe";
import { openKey } from "@/app/view/agents/filescroll";
import { FileSkeleton, FileStateMessage } from "@/app/view/agents/filestatemessage";
import { inGitTree } from "@/app/view/agents/filetabdiffload";
import { afterReread, readPanelFile, type PanelFile } from "@/app/view/agents/filetabload";
import { frameToTop, HtmlFrame } from "@/app/view/agents/htmlframe";
import { ImageFrame } from "@/app/view/agents/imageframe";
import { panelLink } from "@/app/view/agents/mdcomments";
import { MdDocCore } from "@/app/view/agents/mddoccore";
import { PdfFrame } from "@/app/view/agents/pdfframe";
import { PptxFrame } from "@/app/view/agents/pptxframe";
import { useApplyCockpitTheme } from "@/app/view/agents/themestore";
import { isHtmlPath, isMarkdownPath } from "@/app/view/code/codeclassify";
import {
    FileCopyButton,
    FileCrumbs,
    FileMenuButton,
    HEAD_ICON_BTN,
    HEAD_ROW,
    ViewSwitch,
} from "@/app/view/code/fileheader";
import { isMarpDoc } from "@/app/view/code/marpdeck";
import { pathMenuItems } from "@/app/view/code/pathmenu";
import { isLedgerPath, ledgerRoot } from "@/app/view/research/ledgerpath";
import { LedgerView } from "@/app/view/research/ledgerview";
import { cn, fireAndForget } from "@/util/util";
import { emitTo } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { ChevronLeft, ChevronRight, FileCode2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { DiffView } from "./diffview";
import {
    diffSource,
    entryOfTarget,
    follow,
    goBack,
    goForward,
    linkEntry,
    needsGitProbe,
    openedEntry,
    setView,
    shownView,
    splitAbs,
    startHistory,
    windowViews,
    type FileEntry,
} from "./filewindowhistory";
import {
    FILE_WINDOW_OPEN_CODE_EVENT,
    type FileWindowOpenCode,
    type FileWindowTarget,
    type FileWindowView,
} from "./filewindowquery";
import { FileWindowTitleBar } from "./filewindowtitlebar";
import { SourceView } from "./sourceview";

// the File tab's pace: only the file's size and modtime are read until they change, and nothing while the window is hidden
const WATCH_POLL_MS = 1500;

function logFailure(what: string, err: unknown): void {
    console.error(`file window: ${what} failed`, err);
}

// The file on show, read once per open and then whenever it changes. `reread` counts the changes, for the Diff to read its
// base again (a commit made meanwhile shows).
function useFileState(ref: FileRef): { state: PanelFile; reread: number } {
    const [state, setState] = useState<PanelFile>({ kind: "loading" });
    const [reread, setReread] = useState(0);
    // the latest read, for the poll below, which outlives a render
    const stateRef = useRef(state);
    stateRef.current = state;
    useEffect(() => {
        let live = true;
        setState({ kind: "loading" });
        fireAndForget(async () => {
            const next = await readPanelFile(ref.abs);
            if (live && next != null) {
                setState(next);
            }
        });
        return () => {
            live = false;
        };
    }, [ref]);
    useEffect(() => {
        let live = true;
        let busy = false;
        const timer = setInterval(() => {
            if (busy || document.hidden || stateRef.current.kind === "loading") {
                return;
            }
            busy = true;
            fireAndForget(async () => {
                try {
                    const prev = stateRef.current;
                    const next = await readPanelFile(ref.abs, prev.kind === "text" ? prev.stamp : undefined);
                    if (!live || next == null) {
                        return;
                    }
                    const shown = afterReread(stateRef.current, next);
                    if (shown !== stateRef.current) {
                        setState(shown);
                        setReread((n) => n + 1);
                    }
                } finally {
                    busy = false;
                }
            });
        }, WATCH_POLL_MS);
        return () => {
            live = false;
            clearInterval(timer);
        };
    }, [ref]);
    return { state, reread };
}

// Whether the file's own folder is a git work tree, asked once per file that came with no base of its own (spec decision
// 4); null while that is not known, and for a file that has a base.
function useGitTree(entry: FileEntry): boolean | null {
    const abs = entry.ref.abs;
    const probe = needsGitProbe(entry);
    const [probed, setProbed] = useState<{ abs: string; inTree: boolean } | null>(null);
    useEffect(() => {
        if (!probe) {
            return;
        }
        let live = true;
        const { dir, name } = splitAbs(abs);
        fireAndForget(async () => {
            const inTree = await inGitTree(dir, name);
            if (live) {
                setProbed({ abs, inTree });
            }
        });
        return () => {
            live = false;
        };
    }, [abs, probe]);
    return probe && probed?.abs === abs ? probed.inTree : null;
}

// Ctrl/Cmd+F: the one find bar over a Preview, Source or Diff, holding a one-line selection; Esc closes it. The window
// listens as a whole, since focus is on the page's body until something is clicked.
function useFind(bodyRef: RefObject<HTMLDivElement | null>, findable: boolean, scope: string) {
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState("");
    const [focusKey, setFocusKey] = useState(0);
    // the bar finds in one file's one view: another file or view closes it
    useEffect(() => setOpen(false), [scope]);
    const scroller = () => bodyRef.current?.querySelector<HTMLElement>("[data-md-doc]") ?? null;
    const close = () => {
        setOpen(false);
        // the caret was in the bar, which is gone now
        scroller()?.focus({ preventScroll: true });
    };
    const now = useRef({ findable, open, close, scroller });
    now.current = { findable, open, close, scroller };
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            const { findable: can, open: showing, close: shut, scroller: doc } = now.current;
            if ((e.key === "f" || e.key === "F") && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) {
                if (!can) {
                    return;
                }
                e.preventDefault();
                const sel = window.getSelection();
                const picked = sel?.toString().trim() ?? "";
                if (picked !== "" && !picked.includes("\n") && doc()?.contains(sel?.anchorNode ?? null)) {
                    setQuery(picked);
                }
                setOpen(true);
                setFocusKey((k) => k + 1);
            } else if (e.key === "Escape" && showing) {
                e.preventDefault();
                shut();
            }
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, []);
    return { open: open && findable, query, setQuery, focusKey, close };
}

// the window's Wrap choice per path, on by default (spec decision 1); the Code surface's own (codewrap.ts) is not the
// window's to read, and imports that surface's store
function useWrap(abs: string): [boolean, () => void] {
    const [wraps, setWraps] = useState<Record<string, boolean>>({});
    const toggle = () => setWraps((w) => ({ ...w, [abs]: !(w[abs] ?? true) }));
    return [wraps[abs] ?? true, toggle];
}

export function FileWindowApp({ target, pinned, mac }: { target: FileWindowTarget; pinned: boolean; mac: boolean }) {
    useApplyCockpitTheme();
    const [history, setHistory] = useState(() => startHistory(entryOfTarget(target)));
    const entry = history.current;
    const ref = entry.ref;
    const abs = ref.abs;
    const markdown = isMarkdownPath(abs);
    const html = isHtmlPath(abs);
    const ledger = isLedgerPath(abs);
    const { state, reread } = useFileState(ref);
    const gitTree = useGitTree(entry);
    const diff = diffSource(entry, gitTree);
    const view = shownView(
        entry.view,
        abs,
        diff != null ? "yes" : needsGitProbe(entry) && gitTree == null ? "pending" : "no"
    );
    // a deck has its slides, a Word document its pages, and neither another view
    const views = state.kind === "pptx" || state.kind === "docx" ? [] : windowViews(abs, diff != null);
    const [wrap, toggleWrap] = useWrap(abs);
    const bodyRef = useRef<HTMLDivElement>(null);
    const docFrameRef = useRef<HTMLDivElement>(null);
    const { dir, name } = fileLabel(ref);
    const { name: fileName } = splitAbs(abs);
    const hasHistory = history.back.length > 0 || history.forward.length > 0;

    // a file deleted since the base still has a diff: everything removed
    const diffShown = view === "diff" && diff != null && (state.kind === "text" || state.kind === "missing");
    const text = state.kind === "text";
    // a Marp deck's Preview is its slides, in a frame the find bar cannot reach into
    const deck = view === "preview" && state.kind === "text" && isMarpDoc(abs, state.text);
    const findable = (view === "preview" && markdown && text && !deck) || (view === "source" && text) || diffShown;
    const find = useFind(bodyRef, findable, `${openKey(ref)}:${view}`);

    // the window's title tells two file windows apart in the taskbar and Alt+Tab (spec decision 14)
    useEffect(() => {
        const title = `${fileName} · arcterm${import.meta.env.DEV ? " (dev)" : ""}`;
        document.title = title;
        getCurrentWindow()
            .setTitle(title)
            .catch((err) => logFailure("setting the window's title", err));
    }, [fileName]);

    const openCode = () => {
        const payload: FileWindowOpenCode = { abs, root: ref.root, ...(ref.line != null ? { line: ref.line } : {}) };
        emitTo("main", FILE_WINDOW_OPEN_CODE_EVENT, payload).catch((err) =>
            logFailure("asking the main window to open the file in Code", err)
        );
    };
    const closeWindow = () => {
        getCurrentWindow()
            .close()
            .catch((err) => logFailure("closing", err));
    };
    // a link to a file opens it here, at Preview for a markdown or HTML file and at Source for any other (decision 16);
    // any other link is Markdown's own (the browser)
    const onLink = useCallback(
        (href: string) => {
            const t = panelLink(ref.abs, href);
            if (t == null) {
                return false;
            }
            // panelLink answers with "/": keep this file's separators
            const to = ref.abs.includes("\\") ? t.abs.replace(/\//g, "\\") : t.abs;
            setHistory((h) => follow(h, linkEntry(to, ref.root, t.line)));
            return true;
        },
        [ref.abs, ref.root]
    );

    // a file the ledger names opens in this window
    const openFromLedger = (to: string, line?: number) =>
        setHistory((h) => follow(h, openedEntry(to, ref.root ?? ledgerRoot(abs), line)));

    const topable =
        (text && view !== "diff" && !(ledger && view === "preview")) ||
        diffShown ||
        (html && view === "preview" && state.kind === "toolarge");
    const toTop = () => {
        const frame = bodyRef.current?.querySelector<HTMLIFrameElement>("iframe[data-file-html]");
        if (frame != null) {
            frameToTop(frame);
            return;
        }
        bodyRef.current?.querySelector<HTMLElement>("[data-md-doc]")?.scrollTo({ top: 0, behavior: "smooth" });
    };
    // the ⋯ menu: the path's copy items, then the toggles this view has (no Open in new window: this is one)
    const toggles: ContextMenuItem[] = [];
    if (diffShown || (text && view === "source")) {
        toggles.push({
            label: "Wrap long lines",
            type: "checkbox",
            checked: wrap,
            attrs: { "data-file-wrap": "" },
            click: toggleWrap,
        });
    }
    if (topable) {
        toggles.push({ label: "Back to the top", attrs: { "data-file-top": "" }, click: toTop });
    }
    const menuItems: ContextMenuItem[] = [
        ...pathMenuItems(abs, fileRel(ref)),
        ...(toggles.length > 0 ? [{ type: "separator" } satisfies ContextMenuItem, ...toggles] : []),
    ];

    let body;
    if (state.kind === "loading" || (view === "diff" && diff == null)) {
        body = <FileSkeleton />;
    } else if (diffShown && diff != null) {
        body = (
            <DiffView
                key={openKey(ref)}
                fileRef={ref}
                abs={abs}
                cwd={diff.cwd}
                rel={diff.rel}
                base={diff.base}
                end={diff.end}
                modified={state.kind === "text" ? state.text : ""}
                reread={reread}
                wrap={wrap}
            />
        );
    } else if (state.kind === "pdf") {
        body = <PdfFrame data-file-pdf={abs} path={abs} version={state.modtime} title={name} />;
    } else if (state.kind === "docx") {
        body = <DocxFrame data-file-docx={abs} path={abs} version={state.modtime} size={state.size} title={name} />;
    } else if (state.kind === "pptx") {
        body = <PptxFrame data-file-pptx={abs} path={abs} version={state.modtime} size={state.size} title={name} />;
    } else if (state.kind === "image") {
        body = <ImageFrame data-file-image={abs} path={abs} version={state.modtime} size={state.size} title={name} />;
    } else if (html && view === "preview" && (state.kind === "text" || state.kind === "toolarge")) {
        // the page from disk, not the text read here; one too big to read as text still streams
        body = (
            <HtmlFrame
                data-file-html={abs}
                path={abs}
                version={state.kind === "text" ? state.stamp : state.size}
                title={name}
            />
        );
    } else if (ledger && view === "preview" && state.kind === "text") {
        body = (
            <div data-file-ledger={abs} className="flex min-h-0 flex-1 flex-col">
                <LedgerView key={abs} root={ledgerRoot(abs)} onOpenFile={openFromLedger} />
            </div>
        );
    } else if (deck && state.kind === "text") {
        body = <DeckFrame data-file-html={abs} path={abs} text={state.text} title={name} />;
    } else if (state.kind === "text" && view === "preview") {
        // no onToggleTask: the window is read-only, so task boxes show and do not tick. One core per open, which centres
        // the opened line once and keeps the reader's place under this ref. The outline rail is the File tab's, on the
        // right edge, centred
        body = (
            <MdDocCore key={openKey(ref)} fileRef={ref} text={state.text} onLink={onLink} frameRef={docFrameRef} page>
                <OutlineRail
                    rootRef={docFrameRef}
                    selector={OUTLINE_SELECTOR.markdown}
                    textKey={state.text}
                    className="absolute right-2.5 top-1/2 z-10 max-h-[calc(100%-80px)] -translate-y-1/2"
                />
            </MdDocCore>
        );
    } else if (state.kind === "text") {
        body = <SourceView key={openKey(ref)} fileRef={ref} abs={abs} text={state.text} line={ref.line} wrap={wrap} />;
    } else {
        body = (
            <FileStateMessage
                state={state}
                abs={abs}
                dir={dir}
                name={name}
                close
                onClose={closeWindow}
                onOpenInCode={openCode}
            />
        );
    }

    return (
        <div
            data-file-window={abs}
            className="relative flex h-screen w-screen flex-col overflow-hidden bg-background font-sans text-primary"
        >
            <FileWindowTitleBar name={fileName} pinned={pinned} mac={mac} />
            <div className={HEAD_ROW}>
                {/* Back and Forward show once there is somewhere to go, as the File tab's do */}
                {hasHistory ? (
                    <>
                        <button
                            type="button"
                            data-file-back
                            aria-label="Back"
                            disabled={history.back.length === 0}
                            onClick={() => setHistory(goBack)}
                            className={HEAD_ICON_BTN}
                        >
                            <ChevronLeft size={14} aria-hidden />
                        </button>
                        <button
                            type="button"
                            data-file-forward
                            aria-label="Forward"
                            disabled={history.forward.length === 0}
                            onClick={() => setHistory(goForward)}
                            className={HEAD_ICON_BTN}
                        >
                            <ChevronRight size={14} aria-hidden />
                        </button>
                    </>
                ) : null}
                <FileCrumbs
                    dir={dir}
                    name={name}
                    abs={abs}
                    rel={fileRel(ref)}
                    maxDirs={2}
                    line={ref.line}
                    attrs={{ "data-file-head": "" }}
                />
                {views.length > 0 ? (
                    <ViewSwitch
                        choices={views.map((m) => ({
                            key: m,
                            attrs: { "data-file-view": m, "data-md-mode": m === "diff" ? undefined : m },
                        }))}
                        current={view}
                        ledger={ledger}
                        onPick={(m) => setHistory((h) => setView(h, m as FileWindowView))}
                    />
                ) : null}
                {state.kind === "text" ? <FileCopyButton key={abs} text={state.text} /> : null}
                <button
                    type="button"
                    data-file-open-code
                    aria-label="Open in Code"
                    title="Open in Code, to edit"
                    onClick={openCode}
                    className={HEAD_ICON_BTN}
                >
                    <FileCode2 size={14} aria-hidden />
                </button>
                <FileMenuButton items={menuItems} attrs={{ "data-file-menu": "" }} />
            </div>
            <div
                ref={bodyRef}
                data-file-window-body
                className={cn(
                    "relative flex min-h-0 flex-1 flex-col",
                    view === "preview" ? "bg-background" : "bg-surface-code"
                )}
            >
                {body}
                {find.open ? (
                    <DocFindBar
                        docRef={bodyRef}
                        query={find.query}
                        onQuery={find.setQuery}
                        textKey={state.kind === "text" ? state.text : ""}
                        focusKey={find.focusKey}
                        onClose={find.close}
                    />
                ) : null}
            </div>
            {/* the app's own menus (the ⋯ menu, a path's right-click) draw here: this page has no cockpit to host them */}
            <ContextMenuHost />
        </div>
    );
}
