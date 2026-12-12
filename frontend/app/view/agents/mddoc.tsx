// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The File tab's Preview of a markdown file and the gestures that comment on it
// (docs/superpowers/specs/2026-10-06-md-comments-design.md): a selection's floating Comment (or c), the gutter + with
// Shift+click for a range, and an image's Comment. It reads the rendered blocks' line stamps (rehype-srclines.ts),
// measures them for the marks and buttons, and hosts cards through MdDocContext; which lines a gesture means and
// which block a card hangs after is mdcomments.ts. Beside Comment, Quote (or q) puts the selection into the agent's chat
// box under its file and lines (chatquote.ts quoteFileInChat), while the agent has a chat box. A board's panel
// (railowner.ts) is no agent's: its document reads, links and ticks task boxes, and takes no comment or quote.

import { Markdown } from "@/app/element/markdown";
import { globalStore } from "@/app/store/jotaiStore";
import { splitFrontmatter } from "@/app/view/code/codefrontmatter";
import { FrontmatterCard } from "@/app/view/code/frontmattercard";
import { formatChordString } from "@/util/keysym";
import { cn, fireAndForget } from "@/util/util";
import { useAtomValue } from "jotai";
import { MessageSquarePlus, Plus, TextQuote } from "lucide-react";
import {
    useCallback,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
    type KeyboardEvent,
    type MouseEvent,
} from "react";
import { openFileInPanel, openRefInCode, railMdModeAtom } from "./agentrailstore";
import { quotePath, type FileRef } from "./agentrailtabs";
import type { AgentsViewModel } from "./agents";
import type { AgentVM } from "./agentsviewmodel";
import { chatFocusReadSizeAtom, DOC_READER_PREFIX, docFocusReadOnAtom, setDocFocusReadOn } from "./chatfocusreadstore";
import { FOCUS_LINE_CLASS, FOCUS_LINE_TITLE, useFocusRead } from "./chatfocusreadview";
import { hasChatBox } from "./chatinsert";
import { quoteFileInChat } from "./chatquote";
import { OUTLINE_SELECTOR, OutlineRail } from "./docoutlineview";
import { savedScroll, saveScroll } from "./filescroll";
import { toggleTaskInFile } from "./filetabload";
import { FocusReadPill } from "./focusreadpill";
import { CardSlot, MdDocContext, type MdDocCtx } from "./mdcommentcards";
import {
    blockForLine,
    blockKind,
    bodyOffset,
    cardNumbers,
    coveredIndexes,
    hostIndex,
    imageTarget,
    orderMdComments,
    panelLink,
    plusTarget,
    selectionTarget,
    type MdBlock,
    type MdComment,
    type MdTarget,
} from "./mdcomments";
import { mdCommentAtom, openBox, setBoxRange } from "./mdcommentstore";

// the text column's left inset: room for the gutter +
const GUTTER = 30;
const FLOAT_BTN_BASE =
    "flex cursor-pointer items-center gap-[6px] whitespace-nowrap rounded-[7px] border-0 bg-accent px-[10px] py-[5px] text-[12.5px] font-semibold leading-[1.2] text-background shadow-popover-sm hover:bg-accenthover";
const FLOAT_BTN = "absolute z-10 " + FLOAT_BTN_BASE;
const KBD = "rounded-[4px] bg-background/20 px-[5px] font-mono text-[10.5px]";
// the floating Comment button's height (FLOAT_BTN's padding and line), to set it above the selection
const SEL_BTN_H = 26;

interface Overlay {
    top: number;
    height: number;
    lines: string;
}

function lineOf(el: Element): { start: number; end: number } {
    return { start: Number(el.getAttribute("data-src-start")), end: Number(el.getAttribute("data-src-end")) };
}

function toBlock(el: Element): MdBlock {
    const src = el.getAttribute("data-md-src");
    return { kind: blockKind(el.tagName), ...lineOf(el), ...(src != null ? { src } : {}) };
}

// Shows the agent's open comment box with the caret in it (spec item 11): `shownAbs` is the file the File tab shows.
// The box renders in Preview only, so Preview is switched on. In another file, or out of Source, the box's Preview
// mounts and its textarea takes the caret as it renders (autoFocus); here and already in Preview, it is focused now.
export function revealMdBox(model: AgentsViewModel, agentId: string, shownAbs: string | null): void {
    const box = globalStore.get(mdCommentAtom(agentId)).box;
    if (box == null) {
        return;
    }
    const wasPreview = globalStore.get(railMdModeAtom) === "preview";
    globalStore.set(railMdModeAtom, "preview");
    if (box.file !== shownAbs) {
        openFileInPanel(model, agentId, { abs: box.file, root: box.root, line: box.startLine }, true);
    } else if (wasPreview) {
        document.querySelector<HTMLTextAreaElement>("[data-rail-file] [data-md-box] textarea")?.focus();
    }
}

export function MdDoc({
    model,
    owner,
    agent,
    fileRef,
    cwd,
    text,
    onFileChanged,
}: {
    model: AgentsViewModel;
    // the panel's key (railowner.ts): its comments, its reader and the panel a followed link opens in
    owner: string;
    // the agent the panel is; null for a board's, whose document takes no comment and quotes into no chat
    agent: AgentVM | null;
    fileRef: FileRef;
    // the agent's folder: a quote names the file relative to it (agentrailtabs.ts quotePath)
    cwd: string | null;
    text: string;
    // a task box was ticked here and the file written: read it again
    onFileChanged?: () => void;
}) {
    const talks = agent != null;
    const state = useAtomValue(mdCommentAtom(owner));
    const frameRef = useRef<HTMLDivElement>(null);
    const scrollRef = useRef<HTMLDivElement>(null);
    const contentRef = useRef<HTMLDivElement>(null);
    // Focus read over this document: its reader is this panel's view of this file, so two tabs of one file stay apart
    const focusRead = useAtomValue(docFocusReadOnAtom);
    const focusReadSize = useAtomValue(chatFocusReadSizeAtom);
    const focusTickRef = useRef<HTMLDivElement>(null);
    const readerId = `${DOC_READER_PREFIX}${owner}:${fileRef.abs}`;
    useFocusRead(readerId, scrollRef, focusTickRef, focusRead, false, focusReadSize, false, "doc");
    const doc = useMemo(() => splitFrontmatter(text), [text]);
    const offset = useMemo(() => bodyOffset(text, doc.body), [text, doc]);
    const fileLines = useMemo(() => text.split(/\r?\n/), [text]);
    // memoized: Markdown is memo'd, and a new header element would re-render the whole document
    const header = useMemo(() => (doc.fields.length > 0 ? <FrontmatterCard fields={doc.fields} /> : null), [doc]);
    const resolveOpts = useMemo(
        () => ({ connName: "local", baseDir: fileRef.abs.replace(/[\\/][^\\/]*$/, "") }),
        [fileRef.abs]
    );
    const [els, setEls] = useState<Element[]>([]);
    const blocks = useMemo(() => els.map(toBlock), [els]);
    const [hover, setHover] = useState<{ index: number; top: number } | null>(null);
    const [hoverImg, setHoverImg] = useState<number | null>(null);
    // `text`: exactly what was selected, for a quote; `quotable`: the agent has a chat box to take it
    const [sel, setSel] = useState<{
        target: MdTarget;
        text: string;
        quotable: boolean;
        top: number;
        left: number;
    } | null>(null);
    const [geo, setGeo] = useState<{
        marks: (Overlay & { kind: string })[];
        bars: Overlay[];
        images: { index: number; top: number; right: number }[];
    }>({ marks: [], bars: [], images: [] });

    const fileComments = useMemo(
        () => orderMdComments(state.comments.filter((c) => c.file === fileRef.abs)),
        [state.comments, fileRef.abs]
    );
    const box = state.box?.file === fileRef.abs ? state.box : undefined;
    const line = fileRef.line;
    const hitIndex = line != null ? blockForLine(blocks, line) : -1;

    // the stamped blocks in document order; again whenever the rendered DOM changes (an image resolves late), but not
    // for our own cards and buttons
    useLayoutEffect(() => {
        const root = contentRef.current;
        if (root == null) {
            return;
        }
        let raf = 0;
        const collect = () => {
            raf = 0;
            const next = [...root.querySelectorAll("[data-src-start]")];
            setEls((prev) => (prev.length === next.length && prev.every((e, i) => e === next[i]) ? prev : next));
        };
        collect();
        const mo = new MutationObserver((records) => {
            if (records.every((r) => (r.target as Element).closest?.("[data-md-slot],[data-md-overlay]") != null)) {
                return;
            }
            if (raf === 0) {
                raf = requestAnimationFrame(collect);
            }
        });
        mo.observe(root, { childList: true, subtree: true });
        return () => {
            mo.disconnect();
            cancelAnimationFrame(raf);
        };
    }, [text]);

    // back where the reader left this file, tried again as the document fills in (images, diagrams) until it lands or
    // the reader scrolls; a saved place wins over the line the file was opened at
    const pending = useRef(savedScroll(fileRef, "preview"));
    const restoredTo = useRef<number | null>(null);
    useLayoutEffect(() => {
        const el = scrollRef.current;
        const place = pending.current;
        if (el == null || place == null) {
            return;
        }
        el.scrollTop = place;
        restoredTo.current = el.scrollTop;
        if (Math.abs(el.scrollTop - place) < 1) {
            pending.current = undefined;
        }
    }, [els]);
    const onScroll = () => {
        const el = scrollRef.current;
        if (el == null) {
            return;
        }
        if (pending.current != null) {
            if (el.scrollTop === restoredTo.current) {
                return;
            }
            pending.current = undefined;
        }
        // a hidden document has no height and clamps to the top: not the reader's place
        if (el.clientHeight > 0) {
            saveScroll(fileRef, "preview", el.scrollTop);
        }
    };

    // opened at a line: centre its block once per open, not on every later DOM change. Per open, not per file and line:
    // following the same link again is a new ref (openFile) and goes back to the line the reader scrolled away from.
    const scrolledTo = useRef<FileRef | null>(pending.current != null ? fileRef : null);
    useLayoutEffect(() => {
        if (line == null || hitIndex < 0 || scrolledTo.current === fileRef) {
            return;
        }
        els[hitIndex]?.scrollIntoView({ block: "center" });
        scrolledTo.current = fileRef;
    }, [hitIndex, els, fileRef, line]);

    // the marks (the :line block, the open box's blocks), each comment's gutter bar, and each image's top-right corner
    // for its Comment button, in content coordinates
    useLayoutEffect(() => {
        const root = contentRef.current;
        if (root == null) {
            return;
        }
        const measure = () => {
            const base = root.getBoundingClientRect();
            const span = (idxs: number[], lines: string): Overlay | null => {
                const rects = idxs.filter((i) => i >= 0 && els[i] != null).map((i) => els[i].getBoundingClientRect());
                if (rects.length === 0) {
                    return null;
                }
                const top = Math.min(...rects.map((r) => r.top)) - base.top;
                const bottom = Math.max(...rects.map((r) => r.bottom)) - base.top;
                return { top, height: bottom - top, lines };
            };
            const covered = (c: { startLine: number; endLine: number; image?: string }) =>
                c.image != null ? [hostIndex(blocks, c)] : coveredIndexes(blocks, c.startLine, c.endLine);
            const marks: (Overlay & { kind: string })[] = [];
            const hit = hitIndex >= 0 ? span([hitIndex], `${blocks[hitIndex].start}-${blocks[hitIndex].end}`) : null;
            if (hit != null) {
                marks.push({ ...hit, kind: "hit" });
            }
            const target = box != null ? span(covered(box), `${box.startLine}-${box.endLine}`) : null;
            if (target != null) {
                marks.push({ ...target, kind: "target" });
            }
            const bars = fileComments
                .map((c) => span(covered(c), `${c.startLine}-${c.endLine}`))
                .filter((o): o is Overlay => o != null);
            const images = blocks.flatMap((b, index) => {
                if (b.kind !== "img") {
                    return [];
                }
                const r = els[index].getBoundingClientRect();
                return [{ index, top: r.top - base.top + 10, right: base.right - r.right + 10 }];
            });
            setGeo({ marks, bars, images });
        };
        measure();
        const ro = new ResizeObserver(measure);
        ro.observe(root);
        return () => ro.disconnect();
    }, [els, blocks, hitIndex, box, fileComments]);

    // the selection's target (mdcomments.ts selectionTarget, from the body's blocks it touches) and where its Comment
    // button floats. A selection inside a card or the box (copying your own note) is not one.
    useEffect(() => {
        if (!talks) {
            return;
        }
        const update = () => {
            const s = window.getSelection();
            const root = contentRef.current;
            if (s == null || s.isCollapsed || s.rangeCount === 0 || root == null) {
                setSel(null);
                return;
            }
            const range = s.getRangeAt(0);
            const common = range.commonAncestorContainer;
            const commonEl = common instanceof Element ? common : common.parentElement;
            if (!range.intersectsNode(root) || commonEl?.closest("[data-md-slot],[data-md-overlay]") != null) {
                setSel(null);
                return;
            }
            const touched = els.flatMap((el, i) => (range.intersectsNode(el) ? [i] : []));
            const selected = s.toString();
            const target = selectionTarget(blocks, touched, selected);
            if (target == null) {
                setSel(null);
                return;
            }
            // above the selection's first line, at its start (top-left); under its last line when the document has
            // no room above
            const r = range.getBoundingClientRect();
            const first = Array.from(range.getClientRects()).find((x) => x.width > 0) ?? r;
            const base = root.getBoundingClientRect();
            const above = first.top - base.top - SEL_BTN_H - 6;
            const quotable = hasChatBox(owner);
            setSel({
                target,
                text: selected,
                quotable,
                top: above >= 0 ? above : r.bottom - base.top + 6,
                left: Math.min(Math.max(first.left - base.left, 8), base.width - (quotable ? 240 : 150)),
            });
        };
        document.addEventListener("selectionchange", update);
        return () => document.removeEventListener("selectionchange", update);
    }, [els, blocks, owner, talks]);

    // a box that holds text was kept: the caret goes to it, in its own file when that is not this one
    const focusBox = useCallback(() => revealMdBox(model, owner, fileRef.abs), [model, owner, fileRef.abs]);
    const done = useCallback(() => scrollRef.current?.focus({ preventScroll: true }), []);
    const opened = (r: "opened" | "kept") => {
        if (r === "kept") {
            focusBox();
        }
    };
    const at = { file: fileRef.abs, root: fileRef.root };

    const commentSelection = () => {
        if (sel == null) {
            return;
        }
        opened(openBox(owner, { ...at, ...sel.target }));
        window.getSelection()?.removeAllRanges();
        setSel(null);
    };

    // the lines are the touched blocks' span (half a paragraph names the paragraph), the text exactly what was selected
    const quoteSelection = () => {
        if (sel == null || !sel.quotable) {
            return;
        }
        const from = { path: quotePath(fileRef, cwd), startLine: sel.target.startLine, endLine: sel.target.endLine };
        if (quoteFileInChat(owner, sel.text, from)) {
            window.getSelection()?.removeAllRanges();
            setSel(null);
        }
    };

    const plus = (index: number, shift: boolean) => {
        const from = state.box?.file === fileRef.abs ? state.box.anchor : undefined;
        const p = plusTarget(blocks, index, fileLines, shift, from);
        if (p == null) {
            return;
        }
        if (p.extend) {
            setBoxRange(owner, p.target.startLine, p.target.endLine, p.target.quote);
        } else {
            opened(openBox(owner, { ...at, ...p.target }));
        }
    };

    const commentImage = (index: number) => {
        const target = imageTarget(blocks, index);
        if (target != null) {
            opened(openBox(owner, { ...at, ...target }));
        }
    };

    // the block under the pointer's row, probed at the text column so the gutter + stays reachable; between blocks
    // or over a button the last one stays
    const onMove = (e: MouseEvent<HTMLDivElement>) => {
        const root = contentRef.current;
        if (root == null) {
            return;
        }
        const base = root.getBoundingClientRect();
        const probe = document.elementFromPoint(Math.max(e.clientX, base.left + GUTTER + 2), e.clientY);
        if (probe == null || probe.closest("[data-md-slot],[data-md-overlay]") != null) {
            return;
        }
        const el = probe.closest("[data-src-start]");
        const index = el != null && root.contains(el) ? els.indexOf(el) : -1;
        if (index < 0) {
            return;
        }
        if (el.tagName === "IMG") {
            setHoverImg(index);
            setHover(null);
        } else {
            setHover({ index, top: el.getBoundingClientRect().top - base.top + 2 });
            setHoverImg(null);
        }
    };

    const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
        if (e.ctrlKey || e.metaKey || e.altKey || sel == null || e.target instanceof HTMLTextAreaElement) {
            return;
        }
        if (e.key === "c") {
            e.preventDefault();
            e.stopPropagation();
            commentSelection();
        } else if (e.key === "q" && sel.quotable) {
            e.preventDefault();
            e.stopPropagation();
            quoteSelection();
        }
    };

    const onClickLink = useCallback(
        (href: string) => {
            const t = panelLink(fileRef.abs, href);
            if (t == null) {
                return false;
            }
            // panelLink answers with "/": keep this file's separators, so a comment's file matches however it opens
            const abs = fileRef.abs.includes("\\") ? t.abs.replace(/\//g, "\\") : t.abs;
            const ref: FileRef = { abs, root: fileRef.root, ...(t.line != null ? { line: t.line } : {}) };
            if (t.markdown) {
                openFileInPanel(model, owner, ref, true);
            } else {
                fireAndForget(() => openRefInCode(model, ref));
            }
            return true;
        },
        [fileRef.abs, fileRef.root, model, owner]
    );

    const blockAfter = useCallback((tag: string) => <CardSlot inside={tag === "li"} />, []);

    // stable for the memo'd Markdown; a box whose line changed on disk since this read only re-reads the file
    const changedRef = useRef(onFileChanged);
    changedRef.current = onFileChanged;
    const onToggleTask = useCallback(
        (line: number) =>
            fireAndForget(async () => {
                await toggleTaskInFile(fileRef.abs, line, fileLines[line - 1] ?? "");
                changedRef.current?.();
            }),
        [fileRef.abs, fileLines]
    );

    const hosts = useMemo(() => {
        const m = new Map<Element, MdComment[]>();
        for (const c of fileComments) {
            const el = els[hostIndex(blocks, c)];
            if (el != null) {
                m.set(el, [...(m.get(el) ?? []), c]);
            }
        }
        return m;
    }, [fileComments, blocks, els]);
    const boxHost = box != null ? (els[hostIndex(blocks, box)] ?? null) : null;
    const numbers = useMemo(() => cardNumbers(state.comments), [state.comments]);
    const ctx = useMemo<MdDocCtx>(
        () => ({ agentId: owner, hosts, box, boxHost, numbers, focusBox, done }),
        [owner, hosts, box, boxHost, numbers, focusBox, done]
    );

    return (
        <div ref={frameRef} className="relative flex min-h-0 flex-1 flex-col">
            <div
                ref={scrollRef}
                tabIndex={-1}
                data-md-doc
                onKeyDown={onKeyDown}
                onScroll={onScroll}
                className="min-h-0 flex-1 overflow-y-auto bg-background outline-none focus:ring-1 focus:ring-inset focus:ring-accent/40"
            >
                <div
                    ref={contentRef}
                    onMouseMove={onMove}
                    onMouseLeave={() => {
                        setHover(null);
                        setHoverImg(null);
                    }}
                    // pr-9 always: the right lane holds the Focus read pill, and the outline rail when there is one
                    className="relative pb-10 pr-9 pt-4"
                    style={{ paddingLeft: GUTTER }}
                >
                    <div data-md-overlay aria-hidden className="pointer-events-none absolute inset-0">
                        {geo.marks.map((m) => (
                            <div
                                key={m.kind}
                                data-md-mark={m.kind}
                                data-lines={m.lines}
                                className="absolute left-5 right-8 rounded-r-[4px] bg-surface-hover"
                                style={{ top: m.top - 4, height: m.height + 8 }}
                            >
                                <div className="absolute inset-y-0 left-0 w-0.5 bg-accent" />
                            </div>
                        ))}
                        {geo.bars.map((b, i) => (
                            <div
                                key={i}
                                data-md-bar
                                data-lines={b.lines}
                                className="absolute left-5 w-0.5 rounded-[1px] bg-edge-strong"
                                style={{ top: b.top + 2, height: Math.max(b.height - 4, 4) }}
                            />
                        ))}
                    </div>
                    {/* positioned, and after the overlay, so the text paints over the marks' fill; focus read walks
                        its blocks (data-md-doc-body) */}
                    <div data-md-doc-body className="relative">
                        <MdDocContext.Provider value={ctx}>
                            <Markdown
                                text={doc.body}
                                header={header}
                                scrollable={false}
                                className="markdown-doc markdown-rail"
                                contentClassName="p-0"
                                fontSizeOverride={14}
                                resolveOpts={resolveOpts}
                                srcLineOffset={offset}
                                contentBlocks={false}
                                blockAfter={blockAfter}
                                onClickLink={onClickLink}
                                onToggleTask={onToggleTask}
                            />
                        </MdDocContext.Provider>
                    </div>
                    {talks && hover != null && sel == null ? (
                        <button
                            type="button"
                            data-md-overlay
                            data-md-plus
                            title="Comment on this block (Shift+click another for a range)"
                            aria-label="Comment on this block"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={(e) => plus(hover.index, e.shiftKey)}
                            className="absolute left-1.5 flex h-[18px] w-[18px] cursor-pointer items-center justify-center rounded-[5px] border-0 bg-accent p-0 text-background hover:bg-accenthover"
                            style={{ top: hover.top }}
                        >
                            <Plus size={12} strokeWidth={2.6} aria-hidden />
                        </button>
                    ) : null}
                    {/* one per image and always in the DOM, so Tab reaches it (spec item 17); seen while its image is
                    hovered or it has keyboard focus */}
                    {(talks ? geo.images : []).map((m) => (
                        <button
                            key={m.index}
                            type="button"
                            data-md-overlay
                            data-md-image-comment
                            title="Comment on this image"
                            // the pointer can reach the corner before the image: show the button it is over
                            onMouseEnter={() => setHoverImg(m.index)}
                            onClick={() => commentImage(m.index)}
                            className={cn(
                                FLOAT_BTN,
                                hoverImg === m.index && sel == null ? null : "opacity-0 focus-visible:opacity-100"
                            )}
                            style={{ top: m.top, right: m.right }}
                        >
                            <MessageSquarePlus size={13} strokeWidth={2.2} aria-hidden />
                            Comment
                        </button>
                    ))}
                    {sel != null ? (
                        <div
                            data-md-overlay
                            className="absolute z-10 flex gap-1.5"
                            style={{ top: sel.top, left: sel.left }}
                            // keep the selection: a press would otherwise collapse it before the click
                            onMouseDown={(e) => e.preventDefault()}
                        >
                            <button
                                type="button"
                                data-md-comment
                                title={`Comment on the selection (${formatChordString("c")})`}
                                onClick={commentSelection}
                                className={FLOAT_BTN_BASE}
                            >
                                <MessageSquarePlus size={13} strokeWidth={2.2} aria-hidden />
                                Comment
                                <span className={KBD}>{formatChordString("c")}</span>
                            </button>
                            {sel.quotable ? (
                                <button
                                    type="button"
                                    data-md-quote
                                    title={`Quote the selection in the chat box (${formatChordString("q")})`}
                                    onClick={quoteSelection}
                                    className={FLOAT_BTN_BASE}
                                >
                                    <TextQuote size={13} strokeWidth={2.2} aria-hidden />
                                    Quote
                                    <span className={KBD}>{formatChordString("q")}</span>
                                </button>
                            ) : null}
                        </div>
                    ) : null}
                </div>
            </div>
            {/* centred on the right edge, clear of the scrollbar and of the Focus read pill above it in the same lane;
                the text keeps pr-9 off both */}
            <OutlineRail
                rootRef={frameRef}
                selector={OUTLINE_SELECTOR.markdown}
                textKey={text}
                className={cn(
                    "absolute right-2.5 top-1/2 z-10 -translate-y-1/2",
                    focusRead ? "max-h-[calc(100%-256px)]" : "max-h-[calc(100%-80px)]"
                )}
            />
            {/* Focus read, one switch for every markdown Preview (chatfocusreadstore.ts): the pill in the top of the
                rail's lane, and the reading line's tick in the gutter, placed by useFocusRead. */}
            <FocusReadPill
                readerId={readerId}
                on={focusRead}
                setOn={setDocFocusReadOn}
                scrollRef={scrollRef}
                onTitle={(keys) => `Focus read: on for every markdown file (${keys} or click to turn off)`}
                offTitle={(keys) => `Focus read: read this document one block at a time (${keys})`}
                className="right-2.5 top-2"
            />
            {focusRead ? (
                <div
                    ref={focusTickRef}
                    data-chat-focus-line
                    aria-hidden
                    title={FOCUS_LINE_TITLE}
                    style={{ display: "none" }}
                    className={FOCUS_LINE_CLASS}
                />
            ) : null}
        </div>
    );
}
