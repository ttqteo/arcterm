// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Agent panel's File tab: one file, read-only, at a line (docs/superpowers/specs/2026-10-06-agent-rail-tabs-design.md).
// A markdown file renders as a document that takes comments (docs/superpowers/specs/2026-10-06-md-comments-design.md);
// Source is the Monaco view. A file opened from Files changed also has Diff, against the base that list is measured from.
// Editing is the Code surface's job, one click away; the one edit here is ticking a task box in a markdown Preview.
// A selection in Preview or Source quotes into the agent's chat box under its file and lines (chatquote.ts).
// A board's panel (railowner.ts) has no agent: its file tab is read-only toward agents, with no quote, no comments and no
// way to an agent's Diff.

import { SkeletonLine } from "@/app/element/skeleton";
import { ContextMenuModel } from "@/app/store/contextmenu";
import { getApi } from "@/app/store/global";
import { globalStore } from "@/app/store/jotaiStore";
import { isHtmlPath, isMarkdownPath, languageForPath } from "@/app/view/code/codeclassify";
import { isPinned } from "@/app/view/code/codepins";
import { codePinsAtom } from "@/app/view/code/codepinsstore";
import { toggleCodePinIn } from "@/app/view/code/codestore";
import { toggleWrap, useWrap } from "@/app/view/code/codewrap";
import { pathMenuItems } from "@/app/view/code/pathmenu";
import { PLATFORM, PlatformMacOS } from "@/util/platformutil";
import { cn, fireAndForget } from "@/util/util";
import { useAtom, useAtomValue } from "jotai";
import { ArrowUpToLine, Check, ChevronLeft, ChevronRight, FileCode2, GitCompare, Pin, WrapText } from "lucide-react";
import type * as MonacoTypes from "monaco-editor";
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { agentDiffScope, openDiff } from "./agentdiffnav";
import {
    closeRailFile,
    openRefInCode,
    railDiffOnAtom,
    railFileBack,
    railFileForward,
    railMdModeAtom,
} from "./agentrailstore";
import {
    currentFileView,
    fileLabel,
    filePinTarget,
    fileRel,
    fileViews,
    quotePath,
    type FileHistory,
} from "./agentrailtabs";
import type { AgentsViewModel } from "./agents";
import type { AgentVM } from "./agentsviewmodel";
import { hasChatBox } from "./chatinsert";
import { quoteFileInChat } from "./chatquote";
import { DocFindBar } from "./docfindbar";
import { openKey, savedScroll, saveScroll } from "./filescroll";
import { FileTabDiff } from "./filetabdiff";
import { afterReread, canOpenInOsApp, formatSize, readPanelFile, type PanelFile } from "./filetabload";
import { frameToTop, HtmlFrame } from "./htmlframe";
import { ImageFrame } from "./imageframe";
import { LiveOutput } from "./liveoutput";
import { cancelBox, mdCommentAtom } from "./mdcommentstore";
import { MdCommentTray } from "./mdcommenttray";
import { MdDoc } from "./mddoc";
import { PdfFrame } from "./pdfframe";

const MonacoCodeEditor = lazy(() => import("@/app/monaco/monaco-react").then((m) => ({ default: m.MonacoCodeEditor })));

const OPTIONS: MonacoTypes.editor.IEditorOptions = {
    fontSize: 12,
    fontFamily: "var(--font-mono)",
    fontLigatures: true,
    minimap: { enabled: false },
    scrollBeyondLastLine: false,
    folding: false,
    lineNumbersMinChars: 3,
    renderLineHighlight: "none",
    scrollbar: { useShadows: false, verticalScrollbarSize: 5, horizontalScrollbarSize: 5 },
};
const LIVE_POLL_MS = 1000;
const WATCH_POLL_MS = 1500;
const COPIED_MS = 1200;
// the line a link named: a grey fill (selection is grey, DESIGN.md) and an accent mark in the gutter
const HIT_LINE = "bg-surface-hover";
const HIT_MARK = "border-l-2 border-accent";
const ICON_BTN =
    "flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-[6px] border-0 bg-transparent text-muted hover:bg-surface-hover hover:text-secondary disabled:cursor-default disabled:text-edge-strong disabled:hover:bg-transparent";
// an icon toggle that is on (Wrap, Pin): the accent, as a labelled toggle's border and text are
const ICON_ON = "text-accent-soft hover:text-accent-soft";
const BTN =
    "flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-[6px] border border-edge-mid bg-transparent px-2 text-[11.5px] font-medium text-secondary hover:border-edge-strong";

// Source's "Quote in chat" (Alt+Q, and the right-click menu): the selection into the agent's chat box under its file and
// lines, while the agent has a chat box and the selection holds text. The chat box comes and goes with the agent's cell
// (Chat or Terminal), so whether it has one is read again whenever the editor is pressed, focused or selected in.
// `to`: the agent and the path the quote names, read when it runs.
function addQuoteAction(
    editor: MonacoTypes.editor.IStandaloneCodeEditor,
    monacoApi: typeof MonacoTypes,
    to: () => { agentId: string; path: string } | null
): MonacoTypes.IDisposable[] {
    const hasBox = () => {
        const t = to();
        return t != null && hasChatBox(t.agentId);
    };
    const canQuote = editor.createContextKey<boolean>("arcFileHasChatBox", hasBox());
    const sync = () => canQuote.set(hasBox());
    return [
        editor.onMouseDown(sync),
        editor.onDidFocusEditorText(sync),
        editor.onDidChangeCursorSelection(sync),
        editor.addAction({
            id: "arc.file.quoteInChat",
            label: "Quote in chat",
            keybindings: [monacoApi.KeyMod.Alt | monacoApi.KeyCode.KeyQ],
            precondition: "editorHasSelection && arcFileHasChatBox",
            contextMenuGroupId: "9_cutcopypaste",
            contextMenuOrder: 0.5,
            run: (ed) => {
                const t = to();
                const model = ed.getModel();
                const sel = ed.getSelection();
                if (t == null || model == null || sel == null || sel.isEmpty()) {
                    return;
                }
                // whole lines selected down to the next line's start end on the line before it
                const end =
                    sel.endColumn === 1 && sel.endLineNumber > sel.startLineNumber
                        ? sel.endLineNumber - 1
                        : sel.endLineNumber;
                const from = { path: t.path, startLine: sel.startLineNumber, endLine: end };
                if (quoteFileInChat(t.agentId, model.getValueInRange(sel), from)) {
                    ed.setSelection(monacoApi.Selection.fromPositions(sel.getEndPosition()));
                }
            },
        }),
    ];
}

// `owner`: the panel's key (railowner.ts), whose file tabs these are. `agent`: the agent the panel is, null for a board's.
// `cwd`: the agent's folder, or the board project's root, whose pins (Code's, codepins.ts) the Pin toggle sets, as the
// Files tab beside it lists them
export function FileTab({
    model,
    owner,
    agent,
    file,
    cwd,
}: {
    model: AgentsViewModel;
    owner: string;
    agent: AgentVM | null;
    file: FileHistory;
    cwd: string | null;
}) {
    const ref = file.current;
    const [state, setState] = useState<PanelFile>({ kind: "loading" });
    const [mdMode, setMdMode] = useAtom(railMdModeAtom);
    const [diffOn, setDiffOn] = useAtom(railDiffOnAtom);
    const drafts = useAtomValue(mdCommentAtom(owner));
    const pins = useAtomValue(codePinsAtom);
    const [following, setFollowing] = useState(!!ref?.live);
    const [copied, setCopied] = useState(false);
    const followingRef = useRef(following);
    followingRef.current = following;
    const stampRef = useRef<string | undefined>(undefined);
    stampRef.current = state.kind === "text" ? state.stamp : undefined;
    const editorRef = useRef<MonacoTypes.editor.IStandaloneCodeEditor | null>(null);
    const diffEditorRef = useRef<MonacoTypes.editor.IStandaloneCodeEditor | null>(null);
    // Mod+F in a markdown Preview; the query stays for the next one. findKey asks the open bar for the caret again.
    const [findOpen, setFindOpen] = useState(false);
    const [findQuery, setFindQuery] = useState("");
    const [findKey, setFindKey] = useState(0);
    // the ref open now: reopening the file on screen keeps its editor, whose scroll is then that open's to keep
    const refNow = useRef(ref);
    refNow.current = ref;
    // whose chat box Source's Quote goes into, and the folder its path is relative to: read when it runs, as the
    // editor (and its action) outlives a render
    const quoteTo = useRef({ agentId: agent?.id ?? null, cwd });
    quoteTo.current = { agentId: agent?.id ?? null, cwd };
    const stickRef = useRef(true); // the view sits at the end, so new output keeps it there
    const bodyRef = useRef<HTMLDivElement>(null);
    const wrap = useWrap(ref?.abs ?? "");
    const options = useMemo(() => ({ ...OPTIONS, wordWrap: wrap ? ("on" as const) : ("off" as const) }), [wrap]);
    useEffect(() => {
        if (ref == null) {
            return;
        }
        let live = true;
        setState({ kind: "loading" });
        setFollowing(!!ref.live);
        stickRef.current = true;
        fireAndForget(async () => {
            const next = await readPanelFile(ref.abs);
            if (live && next != null) {
                setState(next);
            }
        });
        return () => {
            live = false;
        };
    }, [ref?.abs, ref?.reread]);
    // read the file again in place when it changes (only its size and modtime are read until it does): Live output
    // each second while followed, any other file a little slower, and nothing while the window is hidden
    useEffect(() => {
        if (ref == null || (ref.live && !following)) {
            return;
        }
        let live = true;
        let busy = false;
        const timer = setInterval(
            () => {
                if (busy || document.hidden) {
                    return;
                }
                busy = true;
                fireAndForget(async () => {
                    try {
                        const next = await readPanelFile(ref.abs, stampRef.current);
                        if (live && next != null) {
                            setState((prev) => afterReread(prev, next));
                        }
                    } finally {
                        busy = false;
                    }
                });
            },
            ref.live ? LIVE_POLL_MS : WATCH_POLL_MS
        );
        return () => {
            live = false;
            clearInterval(timer);
        };
    }, [ref?.abs, ref?.live, following]);
    // the bar finds in one file's Preview: another file or view closes it
    useEffect(() => setFindOpen(false), [ref?.abs, mdMode, diffOn]);
    if (ref == null) {
        return null;
    }
    const markdown = isMarkdownPath(ref.abs);
    const html = isHtmlPath(ref.abs);
    const diff = ref.diff;
    // a web page has a Preview too, and shares markdown's choice between Preview and Source
    const views = fileViews(markdown || html, diff != null);
    const view = currentFileView(markdown || html, diff != null, mdMode, diffOn);
    const preview = view === "preview";
    // a file deleted since the base still has a diff: everything removed
    const diffable = view === "diff" && (state.kind === "text" || state.kind === "missing");
    const { dir, name } = fileLabel(ref);
    const history = file.back.length > 0 || file.forward.length > 0;
    const pin = filePinTarget(ref, cwd);
    const pinned = pin != null && isPinned(pins, pin.folder, pin.rel);
    const openCode = () => fireAndForget(() => openRefInCode(model, ref));
    const openWholeDiff = (rel?: string) => {
        if (agent == null) {
            return;
        }
        globalStore.set(model.focusIdAtom, agent.id);
        openDiff(model, agentDiffScope(agent.id, agent.name, agent.agent), rel);
    };
    // Live output draws in its program's colours, not in Monaco (liveoutput.tsx)
    const liveText = !!ref.live && !preview && !diffable && state.kind === "text";
    const findable = (markdown && preview && state.kind === "text") || liveText;
    const finding = findOpen && findable;
    const mdDoc = () => bodyRef.current?.querySelector<HTMLElement>("[data-md-doc]") ?? null;
    // a Preview's Top button: Source and Diff have Monaco's Ctrl+Home
    const topable = preview && (state.kind === "text" || (html && state.kind === "toolarge"));
    const toTop = () => {
        const frame = bodyRef.current?.querySelector<HTMLIFrameElement>("iframe[data-file-html]");
        if (frame != null) {
            frameToTop(frame);
            return;
        }
        mdDoc()?.scrollTo({ top: 0, behavior: "smooth" });
    };
    const closeFind = () => {
        setFindOpen(false);
        // the caret was in the bar, which is gone now
        mdDoc()?.focus({ preventScroll: true });
    };
    // Mod+F: the find bar over a Preview, holding the words selected in it; in Source and Diff, Monaco's own find,
    // which the editor opens by itself when it has the caret
    const openFind = (e: KeyboardEvent<HTMLDivElement>) => {
        if (findable) {
            e.preventDefault();
            e.stopPropagation();
            const sel = window.getSelection();
            const picked = sel?.toString().trim() ?? "";
            if (picked !== "" && !picked.includes("\n") && mdDoc()?.contains(sel?.anchorNode ?? null)) {
                setFindQuery(picked);
            }
            setFindOpen(true);
            setFindKey((k) => k + 1);
            return;
        }
        const editor = view === "diff" ? diffEditorRef.current : editorRef.current;
        if (editor == null || (e.target instanceof Element && e.target.closest(".monaco-editor") != null)) {
            return;
        }
        e.preventDefault();
        e.stopPropagation();
        editor.focus();
        void editor.getAction("actions.find")?.run();
    };
    const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
        if (e.key === "Escape") {
            e.stopPropagation();
            if (preview && drafts.box?.file === ref.abs) {
                cancelBox(owner);
                // focus may have been on the box's own buttons, which are gone now
                e.currentTarget.querySelector<HTMLElement>("[data-md-doc]")?.focus({ preventScroll: true });
                return;
            }
            if (finding) {
                closeFind();
                return;
            }
            closeRailFile(owner);
            return;
        }
        if ((e.key === "f" || e.key === "F") && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) {
            openFind(e);
            return;
        }
        // Ctrl+Enter sends from anywhere in the tab but a comment box, which takes it to add the comment. Not every
        // textarea: in WKWebView Monaco takes its input in one, and the Source view must still send.
        if (
            e.key === "Enter" &&
            (e.ctrlKey || e.metaKey) &&
            !(e.target instanceof Element && e.target.closest("[data-md-box]") != null)
        ) {
            const send = e.currentTarget.querySelector<HTMLButtonElement>("[data-md-send]");
            if (send != null && !send.disabled) {
                e.preventDefault();
                e.stopPropagation();
                send.click();
            }
        }
    };

    let body: ReactNode;
    if (state.kind === "loading") {
        body = (
            <div aria-hidden="true" className="flex flex-col gap-2.5 px-3.5 py-3">
                {["w-[46%]", "w-[80%]", "w-[64%]", "w-[72%]", "w-[58%]"].map((w, i) => (
                    <SkeletonLine key={i} className={cn("h-[10px]", w)} />
                ))}
            </div>
        );
    } else if (diffable && diff != null && (diff.cwd ?? ref.root) != null) {
        body = (
            <FileTabDiff
                fileRef={ref}
                abs={ref.abs}
                cwd={(diff.cwd ?? ref.root)!}
                rel={diff.rel}
                base={diff.base}
                end={diff.end}
                modified={state.kind === "text" ? state.text : ""}
                reread={ref.reread}
                wrap={wrap}
                editorRef={diffEditorRef}
            />
        );
    } else if (state.kind === "pdf") {
        body = <PdfFrame data-file-pdf={ref.abs} path={ref.abs} version={state.modtime} title={name} />;
    } else if (state.kind === "image") {
        body = (
            <ImageFrame
                data-file-image={ref.abs}
                path={ref.abs}
                version={state.modtime}
                size={state.size}
                title={name}
            />
        );
    } else if (html && preview && (state.kind === "text" || state.kind === "toolarge")) {
        // the page from disk, not the text read here; one too big to read as text still streams
        body = (
            <HtmlFrame
                data-file-html={ref.abs}
                path={ref.abs}
                version={state.kind === "text" ? state.stamp : state.size}
                title={name}
            />
        );
    } else if (state.kind === "text" && preview) {
        // re-read in place, as Live does: no skeleton, the scroll stays. Not against the stamp: a flipped box keeps
        // the size, and a write in the same modtime tick would read as unchanged
        const reread = () =>
            fireAndForget(async () => {
                const next = await readPanelFile(ref.abs);
                if (next != null) {
                    setState(next);
                }
            });
        body = (
            <MdDoc
                model={model}
                owner={owner}
                agent={agent}
                fileRef={ref}
                cwd={cwd}
                text={state.text}
                onFileChanged={reread}
            />
        );
    } else if (liveText && state.kind === "text") {
        body = <LiveOutput fileRef={ref} text={state.text} wrap={wrap} following={following} stickRef={stickRef} />;
    } else if (state.kind === "text") {
        const line = ref.line;
        body = (
            <Suspense fallback={null}>
                <MonacoCodeEditor
                    // a link to a line remounts on each open, so following it again goes back to the line; the file
                    // opened without one keeps its editor and the reader's place
                    key={line == null ? ref.abs : `${ref.abs}:${openKey(ref)}`}
                    // "file/" keeps these models apart from the Code and Diff surfaces'; the extension stays last so
                    // Monaco still picks the language
                    path={`file/${ref.abs}`}
                    text={state.text}
                    language={languageForPath(ref.abs)}
                    readonly
                    options={options}
                    onMount={(editor, monacoApi) => {
                        editorRef.current = editor;
                        const toEnd = () => editor.revealLine(editor.getModel()?.getLineCount() ?? 1);
                        // back where the reader left it, unless it follows the output to its end
                        const place = followingRef.current ? undefined : savedScroll(ref, view);
                        // scrolled by the reader (not by the text growing): stuck when it ends at the bottom
                        const scrolled = editor.onDidScrollChange((e) => {
                            if (e.scrollTopChanged) {
                                const height = editor.getLayoutInfo().height;
                                stickRef.current = e.scrollTop + height >= e.scrollHeight - 24;
                                // a hidden editor lays out at no height and clamps to the top: not the reader's place
                                if (height > 0 && refNow.current != null) {
                                    saveScroll(refNow.current, view, e.scrollTop);
                                }
                            }
                        });
                        const grew = editor.onDidChangeModelContent(() => {
                            if (followingRef.current && stickRef.current) {
                                toEnd();
                            }
                        });
                        // a board's panel has no chat to quote into: no Quote in chat at all, not a dead one
                        const quote =
                            quoteTo.current.agentId == null
                                ? []
                                : addQuoteAction(editor, monacoApi, () => {
                                      const { agentId: to, cwd: folder } = quoteTo.current;
                                      const shown = refNow.current;
                                      return shown == null || to == null
                                          ? null
                                          : { agentId: to, path: quotePath(shown, folder) };
                                  });
                        const unmount = () => {
                            scrolled.dispose();
                            grew.dispose();
                            quote.forEach((d) => d.dispose());
                            editorRef.current = null;
                        };
                        if (place != null) {
                            editor.setScrollTop(place);
                        }
                        if (line == null) {
                            if (followingRef.current) {
                                toEnd();
                            }
                            return unmount;
                        }
                        if (place == null) {
                            editor.revealLineInCenter(line);
                            editor.setPosition({ lineNumber: line, column: 1 });
                        }
                        const hit = editor.createDecorationsCollection([
                            {
                                range: new monacoApi.Range(line, 1, line, 1),
                                options: {
                                    isWholeLine: true,
                                    className: HIT_LINE,
                                    linesDecorationsClassName: HIT_MARK,
                                },
                            },
                        ]);
                        return () => {
                            hit.clear();
                            unmount();
                        };
                    }}
                />
            </Suspense>
        );
    } else {
        // a deck, a sheet or a media file the panel cannot show opens in the OS's default app instead
        const osOpen = (state.kind === "binary" || state.kind === "toolarge") && canOpenInOsApp(ref.abs);
        const msg =
            state.kind === "missing"
                ? { title: "This file no longer exists", body: `${dir}${name} was deleted or moved.`, close: true }
                : state.kind === "error"
                  ? { title: "Cannot read this file", body: state.message, close: !!ref.live }
                  : {
                        title: `${state.kind === "binary" ? "Binary file" : "Large file"}, ${formatSize(state.size)}`,
                        body: osOpen
                            ? "The panel shows text files up to 2 MB, PDFs and images. Open it in its own app."
                            : "The panel shows text files up to 2 MB.",
                        close: !!ref.live,
                    };
        body = (
            <div className="flex h-full flex-col items-center justify-center gap-2 px-10 text-center">
                <div className="text-[13px] font-semibold text-ink-hi">{msg.title}</div>
                <div className="text-[12px] leading-[1.5] text-ink-mid">{msg.body}</div>
                <div className="mt-1.5 flex gap-2">
                    {osOpen ? (
                        <>
                            <button
                                type="button"
                                data-file-os-open={ref.abs}
                                onClick={() => getApi().openPath(ref.abs)}
                                className={BTN}
                            >
                                Open
                            </button>
                            <button type="button" onClick={() => getApi().revealPath(ref.abs)} className={BTN}>
                                {PLATFORM === PlatformMacOS ? "Show in Finder" : "Show in Explorer"}
                            </button>
                        </>
                    ) : (
                        <button
                            type="button"
                            onClick={msg.close ? () => closeRailFile(owner) : openCode}
                            className={BTN}
                        >
                            {msg.close ? "Close" : "Open in Code"}
                        </button>
                    )}
                </div>
            </div>
        );
    }

    return (
        // data-owns-keys: the panel's own keys (Esc here) reach it before the surface's (dispatcher.ts ownsKeys)
        <div data-rail-file={ref.abs} data-owns-keys onKeyDown={onKeyDown} className="flex min-h-0 flex-1 flex-col">
            <div className="flex h-10 shrink-0 items-center gap-1.5 border-b border-border px-2.5">
                {/* Back and Forward show once there is somewhere to go, so a first file's header is not two dead arrows */}
                {history ? (
                    <>
                        <button
                            type="button"
                            aria-label="Back"
                            disabled={file.back.length === 0}
                            onClick={() => railFileBack(owner)}
                            className={ICON_BTN}
                        >
                            <ChevronLeft size={14} aria-hidden />
                        </button>
                        <button
                            type="button"
                            aria-label="Forward"
                            disabled={file.forward.length === 0}
                            onClick={() => railFileForward(owner)}
                            className={ICON_BTN}
                        >
                            <ChevronRight size={14} aria-hidden />
                        </button>
                    </>
                ) : null}
                {/* the path is the copy button: a click copies the absolute path. It hugs the path, as in Code's
                    path bar, so the empty strip up to the controls neither fills grey nor raises the path's tip */}
                <div className="flex min-w-0 flex-1">
                    <button
                        type="button"
                        data-file-head
                        aria-label={copied ? "Copied" : `Copy path: ${ref.abs}`}
                        title={copied ? "Copied" : `${ref.abs}\nClick to copy`}
                        onClick={() => {
                            void navigator.clipboard?.writeText(ref.abs);
                            setCopied(true);
                            window.setTimeout(() => setCopied(false), COPIED_MS);
                        }}
                        onContextMenu={(ev) =>
                            ContextMenuModel.getInstance().showContextMenu(pathMenuItems(ref.abs, fileRel(ref)), ev)
                        }
                        className="flex min-w-0 cursor-pointer items-center gap-1 rounded-[4px] border-0 bg-transparent px-1 py-[2px] text-left text-[11.5px] hover:bg-surface-hover"
                    >
                        <span className="min-w-0 truncate">
                            <span className="text-muted">{dir}</span>
                            <span className="text-ink-hi">{name}</span>
                            {ref.line != null ? <span className="text-muted">:{ref.line}</span> : null}
                        </span>
                        {copied ? (
                            <Check size={12} strokeWidth={2} aria-hidden className="flex-none text-accent-soft" />
                        ) : null}
                    </button>
                </div>
                {views.length > 0 ? (
                    <div
                        role="group"
                        aria-label="View"
                        className="flex flex-none items-center gap-0.5 rounded-[6px] border border-border p-[2px]"
                    >
                        {views.map((m) => (
                            <button
                                key={m}
                                type="button"
                                data-file-view={m}
                                data-md-mode={m === "diff" ? undefined : m}
                                aria-pressed={view === m}
                                onClick={() => {
                                    setDiffOn(m === "diff");
                                    if (m !== "diff" && (markdown || html)) {
                                        setMdMode(m);
                                    }
                                }}
                                className={cn(
                                    "cursor-pointer rounded-[4px] border-0 px-2 py-[2px] text-[11px] capitalize",
                                    view === m
                                        ? "bg-accent/10 text-accent-soft"
                                        : "bg-transparent text-muted hover:text-primary"
                                )}
                            >
                                {m}
                            </button>
                        ))}
                    </div>
                ) : null}
                {topable ? (
                    <button
                        type="button"
                        data-file-top
                        aria-label="Back to the top"
                        title="Back to the top"
                        onClick={toTop}
                        className={ICON_BTN}
                    >
                        <ArrowUpToLine size={13} aria-hidden />
                    </button>
                ) : null}
                {diffable || (state.kind === "text" && !preview) ? (
                    <button
                        type="button"
                        data-file-wrap
                        aria-pressed={wrap}
                        aria-label="Wrap long lines"
                        title={wrap ? "Stop wrapping long lines" : "Wrap long lines"}
                        onClick={() => toggleWrap(ref.abs)}
                        className={cn(ICON_BTN, wrap && ICON_ON)}
                    >
                        <WrapText size={13} aria-hidden />
                    </button>
                ) : null}
                {ref.live ? (
                    <button
                        type="button"
                        data-file-live
                        aria-pressed={following}
                        title={following ? "Stop following the output" : "Follow the output as it grows"}
                        onClick={() => {
                            if (!following) {
                                stickRef.current = true;
                                const editor = editorRef.current;
                                editor?.revealLine(editor.getModel()?.getLineCount() ?? 1);
                            }
                            setFollowing(!following);
                        }}
                        className={cn(BTN, following && "border-accent/40 text-accent-soft hover:border-accent/60")}
                    >
                        <span
                            aria-hidden
                            className={cn("h-1.5 w-1.5 rounded-full", following ? "pulse-dot bg-working" : "bg-muted")}
                        />
                        Live
                    </button>
                ) : null}
                {pin != null ? (
                    <button
                        type="button"
                        data-file-pin
                        aria-pressed={pinned}
                        aria-label="Pin"
                        title={pinned ? "Unpin this file" : "Pin this file to the top of Files, here and in Code"}
                        onClick={() => toggleCodePinIn(pin.folder, pin.rel)}
                        className={cn(ICON_BTN, pinned && ICON_ON)}
                    >
                        <Pin size={13} fill={pinned ? "currentColor" : "none"} aria-hidden />
                    </button>
                ) : null}
                {diff != null && agent != null ? (
                    <button
                        type="button"
                        data-file-open-diff
                        aria-label="Open in Diff"
                        title="Open in Diff, with the agent's other changes"
                        // a path relative to its own folder is no path the Diff surface knows: it opens on the whole
                        onClick={() => openWholeDiff(diff.cwd == null ? diff.rel : undefined)}
                        className={ICON_BTN}
                    >
                        <GitCompare size={13} aria-hidden />
                    </button>
                ) : null}
                {ref.live ? null : (
                    <button
                        type="button"
                        data-file-open-code
                        aria-label="Open in Code"
                        title="Open in Code, to edit"
                        onClick={openCode}
                        className={ICON_BTN}
                    >
                        <FileCode2 size={13} aria-hidden />
                    </button>
                )}
            </div>
            <div
                ref={bodyRef}
                className={cn("relative flex min-h-0 flex-1 flex-col", preview ? "bg-background" : "bg-surface-code")}
            >
                {body}
                {finding ? (
                    <DocFindBar
                        docRef={bodyRef}
                        query={findQuery}
                        onQuery={setFindQuery}
                        textKey={state.kind === "text" ? state.text : ""}
                        focusKey={findKey}
                        onClose={closeFind}
                    />
                ) : null}
            </div>
            {agent != null &&
            (markdown || drafts.comments.length > 0 || drafts.lastSend != null || drafts.box != null) ? (
                <MdCommentTray model={model} agent={agent} shownAbs={ref.abs} />
            ) : null}
        </div>
    );
}
