// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The File tab's Preview of a markdown file and the gestures that comment on it
// (docs/superpowers/specs/2026-10-06-md-comments-design.md): a selection's c, the gutter + with Shift+click for a range,
// and an image's Comment. It reads the rendered blocks' line stamps (rehype-srclines.ts), measures them for the marks
// and buttons, and hosts cards through MdDocContext; which lines a gesture means and which block a card hangs after is
// mdcomments.ts. Beside c, q puts the selection into the agent's chat box under its file and lines (chatquote.ts
// quoteFileInChat), while the agent has a chat box. Nothing floats over a selection: a right-click on it opens a menu
// of Comment, Quote in chat (while there is a chat box) and Copy, which shows the two keys. A board's panel
// (railowner.ts) is no agent's: its document reads, links and ticks task boxes, and takes no comment or quote.
// The reading itself (the scroller, the frontmatter card, the rendered text, the saved place) is MdDocCore, which the
// file window's Preview uses without any of this; MdDoc renders it and hangs the comments, the outline rail and Focus
// read on its seams.

import { contextMenuAtom } from "@/app/store/contextmenu";
import { globalStore } from "@/app/store/jotaiStore";
import { isMacOS } from "@/util/platformutil";
import { cn, fireAndForget } from "@/util/util";
import { useAtomValue } from "jotai";
import { Copy, MessageSquarePlus, Plus, TextQuote } from "lucide-react";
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
import { DOC_READER_PREFIX, docFocusReadOnAtom, setDocFocusReadOn } from "./chatfocusreadstore";
import { useFocusRead } from "./chatfocusreadview";
import { hasChatBox } from "./chatinsert";
import { quoteFileInChat } from "./chatquote";
import { OUTLINE_SELECTOR, OutlineRail } from "./docoutlineview";
import { toggleTaskInFile } from "./filetabload";
import { FocusReadBand, FocusReadPill } from "./focusreadpill";
import { useLineHit } from "./linehit";
import { CardSlot, MdDocContext, type MdDocCtx } from "./mdcommentcards";
import {
    blockForLine,
    cardNumbers,
    coveredIndexes,
    hostIndex,
    imageTarget,
    orderMdComments,
    panelLink,
    plusTarget,
    selectionTarget,
    type MdComment,
    type MdTarget,
} from "./mdcomments";
import { mdCommentAtom, openBox, setBoxRange } from "./mdcommentstore";
import { docSelectionText, MD_GUTTER, MD_OWN_NODES, MdDocCore, toBlock } from "./mddoccore";

// an image's Comment, in its top-right corner
const FLOAT_BTN =
    "absolute z-10 flex cursor-pointer items-center gap-[6px] whitespace-nowrap rounded-[7px] border-0 bg-accent px-[10px] py-[5px] text-[12.5px] font-semibold leading-[1.2] text-background shadow-popover-sm hover:bg-accenthover";
// how far off a selection's line box a right-click still lands on it
const ON_SEL_PAD = 4;

interface Overlay {
    top: number;
    height: number;
    lines: string;
}

// the selection a comment or a quote acts on: `text` exactly what was selected (docSelectionText), `quotable` the agent
// has a chat box to take it
interface Picked {
    target: MdTarget;
    text: string;
    quotable: boolean;
}

// the current selection's text, when a press at `at` lands on one of its line boxes; with no press (the menu key, whose
// point is the browser's guess), wherever it is
function selectedAt(root: HTMLElement, at: { x: number; y: number } | null): string | null {
    const s = window.getSelection();
    if (s == null || s.isCollapsed || s.rangeCount === 0) {
        return null;
    }
    const on =
        at == null ||
        Array.from(s.getRangeAt(0).getClientRects()).some(
            (r) =>
                at.x >= r.left - ON_SEL_PAD &&
                at.x <= r.right + ON_SEL_PAD &&
                at.y >= r.top - ON_SEL_PAD &&
                at.y <= r.bottom + ON_SEL_PAD
        );
    return on ? docSelectionText(root, s) : null;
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
    const focusTickRef = useRef<HTMLDivElement>(null);
    const readerId = `${DOC_READER_PREFIX}${owner}:${fileRef.abs}`;
    useFocusRead(readerId, scrollRef, focusTickRef, focusRead, false, false, "doc");
    const fileLines = useMemo(() => text.split(/\r?\n/), [text]);
    // the stamped blocks in document order, from MdDocCore (it keeps them current as the rendered DOM changes)
    const [els, setEls] = useState<Element[]>([]);
    const blocks = useMemo(() => els.map(toBlock), [els]);
    const [hover, setHover] = useState<{ index: number; top: number } | null>(null);
    const [hoverImg, setHoverImg] = useState<number | null>(null);
    // the selection's target, while the document holds one; its text is read when a gesture takes it
    const [sel, setSel] = useState<Omit<Picked, "text"> | null>(null);
    const selRef = useRef(sel);
    selRef.current = sel;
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
    const hitLit = useLineHit(hitIndex >= 0 ? fileRef : null);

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

    // the selection's target (mdcomments.ts selectionTarget, from the body's blocks it touches). A selection inside a
    // card or the box (copying your own note) is not one.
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
            if (!range.intersectsNode(root) || commonEl?.closest(MD_OWN_NODES) != null) {
                setSel(null);
                return;
            }
            const touched = els.flatMap((el, i) => (range.intersectsNode(el) ? [i] : []));
            const target = selectionTarget(blocks, touched, s.toString());
            setSel(target == null ? null : { target, quotable: hasChatBox(owner) });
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

    const commentOn = (p: Omit<Picked, "text">) => {
        opened(openBox(owner, { ...at, ...p.target }));
        window.getSelection()?.removeAllRanges();
        setSel(null);
    };

    // the lines are the touched blocks' span (half a paragraph names the paragraph), the text exactly what was selected
    const quoteOn = (p: Picked) => {
        if (!p.quotable) {
            return;
        }
        const from = { path: quotePath(fileRef, cwd), startLine: p.target.startLine, endLine: p.target.endLine };
        if (quoteFileInChat(owner, p.text, from)) {
            window.getSelection()?.removeAllRanges();
            setSel(null);
        }
    };

    // the right-click menu reads them when it opens, so it acts with this render's file and box
    const actRef = useRef({ commentOn, quoteOn });
    actRef.current = { commentOn, quoteOn };

    // A right-click on the selection opens Comment, Quote in chat and Copy, each acting on the selection as it was at
    // the press: WebKit selects the word under a right-click before the menu opens, so a press off the selection must
    // not read as one on it. A press off it opens nothing (the cockpit drops the native menu).
    useEffect(() => {
        const root = contentRef.current;
        if (!talks || root == null) {
            return;
        }
        // undefined: no press seen (the menu key), so the selection as it is now counts, wherever it is
        let held: Picked | null | undefined;
        const pickAt = (at: { x: number; y: number } | null): Picked | null => {
            const cur = selRef.current;
            const text = cur != null ? selectedAt(root, at) : null;
            return cur != null && text != null && text.trim() !== "" ? { ...cur, text } : null;
        };
        const onDown = (e: globalThis.MouseEvent) => {
            const opens = e.button === 2 || (e.button === 0 && e.ctrlKey && isMacOS());
            held = opens ? pickAt({ x: e.clientX, y: e.clientY }) : undefined;
        };
        const onMenu = (e: globalThis.MouseEvent) => {
            const p = held !== undefined ? held : pickAt(null);
            held = undefined;
            if (p == null) {
                return;
            }
            e.preventDefault();
            e.stopPropagation();
            const items: ContextMenuItem[] = [
                {
                    label: "Comment",
                    accel: "c",
                    icon: <MessageSquarePlus size={15} />,
                    click: () => actRef.current.commentOn(p),
                    attrs: { "data-md-menu-comment": "" },
                },
            ];
            if (p.quotable) {
                items.push({
                    label: "Quote in chat",
                    accel: "q",
                    icon: <TextQuote size={15} />,
                    click: () => actRef.current.quoteOn(p),
                    attrs: { "data-md-menu-quote": "" },
                });
            }
            items.push({
                label: "Copy",
                accel: "Cmd:c",
                icon: <Copy size={15} />,
                click: () => void navigator.clipboard.writeText(p.text),
                attrs: { "data-md-menu-copy": "" },
            });
            globalStore.set(contextMenuAtom, { items, x: e.clientX, y: e.clientY, compact: true });
        };
        root.addEventListener("mousedown", onDown, true);
        root.addEventListener("contextmenu", onMenu);
        return () => {
            root.removeEventListener("mousedown", onDown, true);
            root.removeEventListener("contextmenu", onMenu);
        };
    }, [talks]);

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
        const probe = document.elementFromPoint(Math.max(e.clientX, base.left + MD_GUTTER + 2), e.clientY);
        if (probe == null || probe.closest(MD_OWN_NODES) != null) {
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
        const s = window.getSelection();
        const root = contentRef.current;
        if (e.key === "c") {
            e.preventDefault();
            e.stopPropagation();
            commentOn(sel);
        } else if (e.key === "q" && sel.quotable && s != null && root != null) {
            e.preventDefault();
            e.stopPropagation();
            quoteOn({ ...sel, text: docSelectionText(root, s) });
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
        <MdDocContext.Provider value={ctx}>
            <MdDocCore
                fileRef={fileRef}
                text={text}
                onLink={onClickLink}
                onToggleTask={onToggleTask}
                blockAfter={blockAfter}
                frameRef={frameRef}
                scrollRef={scrollRef}
                contentRef={contentRef}
                onContentMouseMove={onMove}
                onContentMouseLeave={() => {
                    setHover(null);
                    setHoverImg(null);
                }}
                onKeyDown={onKeyDown}
                onBlocks={setEls}
                overlay={
                    // data-md-sel: the lines a selection's c, q or right-click would take, while there is one
                    <div
                        data-md-overlay
                        data-md-sel={sel != null ? `${sel.target.startLine}-${sel.target.endLine}` : undefined}
                        data-md-quotable={sel?.quotable === true ? "" : undefined}
                        aria-hidden
                        className="pointer-events-none absolute inset-0"
                    >
                        {geo.marks.map((m) => (
                            <div
                                key={m.kind}
                                data-md-mark={m.kind}
                                data-lines={m.lines}
                                // the :line block's mark fades once it has said where the link points (linehit.ts)
                                className={cn(
                                    "absolute left-5 right-8 rounded-r-[4px] bg-surface-hover transition-opacity duration-300 motion-reduce:transition-none",
                                    m.kind === "hit" && !hitLit && "opacity-0"
                                )}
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
                }
                floating={
                    <>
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
                    </>
                }
            >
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
                {focusRead ? <FocusReadBand bandRef={focusTickRef} /> : null}
            </MdDocCore>
        </MdDocContext.Provider>
    );
}
