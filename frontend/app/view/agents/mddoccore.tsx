// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The reading part of a markdown Preview, shared by the File tab's MdDoc and the file window's Preview
// (docs/superpowers/specs/2026-12-14-file-window-design.md "Preview, slim"): the scroller, the frontmatter card, the
// rendered document with its line stamps (rehype-srclines.ts), the reader's place kept per open, and the opened line's
// block centred once. It knows nothing of comments, quotes, the outline rail or Focus read: MdDoc hangs those on the
// seams below (`overlay`, `floating`, `children`, the handlers, `onBlocks`, `blockAfter`). It must not import the
// agents view or chat (the file window's page walks its static imports and fails on them), so keep it to the renderer,
// the frontmatter pieces, filescroll.ts and the pure parts of mdcomments.ts.

import { Markdown } from "@/app/element/markdown";
import { splitFrontmatter } from "@/app/view/code/codefrontmatter";
import { FrontmatterCard } from "@/app/view/code/frontmattercard";
import {
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
    type KeyboardEvent,
    type MouseEvent,
    type ReactNode,
    type RefObject,
} from "react";
import type { FileRef } from "./agentrailtabs";
import { savedScroll, saveScroll } from "./filescroll";
import { blockForLine, blockKind, bodyOffset, type MdBlock } from "./mdcomments";

// the text column's left inset: room for the File tab's gutter +
export const MD_GUTTER = 30;
// what the File tab hangs on the document (comment cards, marks, buttons): a change in these is not the document's
export const MD_OWN_NODES = "[data-md-slot],[data-md-overlay]";

function lineOf(el: Element): { start: number; end: number } {
    return { start: Number(el.getAttribute("data-src-start")), end: Number(el.getAttribute("data-src-end")) };
}

export function toBlock(el: Element): MdBlock {
    const src = el.getAttribute("data-md-src");
    return { kind: blockKind(el.tagName), ...lineOf(el), ...(src != null ? { src } : {}) };
}

export interface MdDocCoreProps {
    fileRef: FileRef;
    text: string;
    // a followed link: true when it was taken (Markdown's onClickLink)
    onLink: (href: string) => boolean;
    // absent: task boxes show and do not tick (a read-only document)
    onToggleTask?: (line: number) => void;
    // what Markdown renders after each stamped block (the File tab's comment slots)
    blockAfter?: (tag: string) => ReactNode;
    // the frame around the scroller, the scroller and the content column, for a caller that measures or focuses them
    frameRef?: RefObject<HTMLDivElement | null>;
    scrollRef?: RefObject<HTMLDivElement | null>;
    contentRef?: RefObject<HTMLDivElement | null>;
    onContentMouseMove?: (e: MouseEvent<HTMLDivElement>) => void;
    onContentMouseLeave?: () => void;
    onKeyDown?: (e: KeyboardEvent<HTMLDivElement>) => void;
    // drawn in the content column under the text (marks), and over it (buttons); both are positioned by the caller
    // against the column, which is `relative`
    overlay?: ReactNode;
    floating?: ReactNode;
    // the stamped `[data-src-start]` blocks in document order, again whenever the rendered DOM changes
    onBlocks?: (els: Element[]) => void;
    // siblings of the scroller inside the frame (the File tab's outline rail and Focus read pill)
    children?: ReactNode;
}

export function MdDocCore({
    fileRef,
    text,
    onLink,
    onToggleTask,
    blockAfter,
    frameRef,
    scrollRef,
    contentRef,
    onContentMouseMove,
    onContentMouseLeave,
    onKeyDown,
    overlay,
    floating,
    onBlocks,
    children,
}: MdDocCoreProps) {
    const ownScroll = useRef<HTMLDivElement>(null);
    const ownContent = useRef<HTMLDivElement>(null);
    const scroller = scrollRef ?? ownScroll;
    const content = contentRef ?? ownContent;
    const doc = useMemo(() => splitFrontmatter(text), [text]);
    const offset = useMemo(() => bodyOffset(text, doc.body), [text, doc]);
    // memoized: Markdown is memo'd, and a new header element would re-render the whole document
    const header = useMemo(() => (doc.fields.length > 0 ? <FrontmatterCard fields={doc.fields} /> : null), [doc]);
    const resolveOpts = useMemo(
        () => ({ connName: "local", baseDir: fileRef.abs.replace(/[\\/][^\\/]*$/, "") }),
        [fileRef.abs]
    );
    const [els, setEls] = useState<Element[]>([]);
    const held = useRef<Element[]>(els);
    const blocks = useMemo(() => els.map(toBlock), [els]);
    const line = fileRef.line;
    const hitIndex = line != null ? blockForLine(blocks, line) : -1;
    // stable for the layout effect below, which must not rerun for a new callback
    const blocksRef = useRef(onBlocks);
    blocksRef.current = onBlocks;

    // the stamped blocks in document order; again whenever the rendered DOM changes (an image resolves late), but not
    // for the caller's own cards and buttons
    useLayoutEffect(() => {
        const root = content.current;
        if (root == null) {
            return;
        }
        let raf = 0;
        const collect = () => {
            raf = 0;
            const next = [...root.querySelectorAll("[data-src-start]")];
            const prev = held.current;
            if (prev.length === next.length && prev.every((e, i) => e === next[i])) {
                return;
            }
            held.current = next;
            setEls(next);
            blocksRef.current?.(next);
        };
        collect();
        const mo = new MutationObserver((records) => {
            if (records.every((r) => (r.target as Element).closest?.(MD_OWN_NODES) != null)) {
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
    }, [text, content]);

    // back where the reader left this file, tried again as the document fills in (images, diagrams) until it lands or
    // the reader scrolls; a saved place wins over the line the file was opened at
    const pending = useRef(savedScroll(fileRef, "preview"));
    const restoredTo = useRef<number | null>(null);
    useLayoutEffect(() => {
        const el = scroller.current;
        const place = pending.current;
        if (el == null || place == null) {
            return;
        }
        el.scrollTop = place;
        restoredTo.current = el.scrollTop;
        if (Math.abs(el.scrollTop - place) < 1) {
            pending.current = undefined;
        }
    }, [els, scroller]);
    const onScroll = () => {
        const el = scroller.current;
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

    return (
        <div ref={frameRef} className="relative flex min-h-0 flex-1 flex-col">
            <div
                ref={scroller}
                tabIndex={-1}
                data-md-doc
                onKeyDown={onKeyDown}
                onScroll={onScroll}
                className="min-h-0 flex-1 overflow-y-auto bg-background outline-none focus:ring-1 focus:ring-inset focus:ring-accent/40"
            >
                <div
                    ref={content}
                    onMouseMove={onContentMouseMove}
                    onMouseLeave={onContentMouseLeave}
                    // pr-9 always: the File tab's right lane holds the Focus read pill and the outline rail, and the
                    // file window keeps the same measure
                    className="relative pb-10 pr-9 pt-4"
                    style={{ paddingLeft: MD_GUTTER }}
                >
                    {overlay}
                    {/* positioned, and after the overlay, so the text paints over the marks' fill; focus read walks
                        its blocks (data-md-doc-body) */}
                    <div data-md-doc-body className="relative">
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
                            onClickLink={onLink}
                            onToggleTask={onToggleTask}
                        />
                    </div>
                    {floating}
                </div>
            </div>
            {children}
        </div>
    );
}
