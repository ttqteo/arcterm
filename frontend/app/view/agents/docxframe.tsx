// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The pages of a .docx on disk, read-only. One view for the File tab, the file window, Code and Code's side column, as
// the slide view is (pptxframe.tsx). The file is read and drawn by docxfile.ts; scale and place are docxmodel.ts.

import { getApi } from "@/app/store/global";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { DocError, docFailureLine, loadDoc, type DocFailure, type WordDoc } from "./docxfile";
import { docPlaceOf, docScale, docScrollFor, keepDocPlace, keptDocPlace } from "./docxmodel";
import { FileSkeleton } from "./filestatemessage";
import { formatSize } from "./filetabload";
import { OfficeBar, OfficeFailure, useOfficeFile, useWheelZoom, type OfficeReader } from "./officeview";

const MISSING_LINE = "Something in this document is missing here. Press Open for all of it.";
/** above the place a link inside the document goes to */
const JUMP_GAP = 24;

// after the library's own rules. The page stays white, as paper and as a PDF's is; the pane behind it is the app's. A
// page's own size and margins are inline, so the ones here are for a file that names none: Word's own defaults
const PAGE_CSS = `
:host { all: initial; display: block; user-select: text; -webkit-user-select: text; }
.docx-wrapper { width: max-content; padding: 16px; background: none; }
.docx-wrapper > section.docx { width: 612pt; padding: 72pt; margin-bottom: 16px; box-shadow: var(--shadow-popover-line); }
.docx-wrapper > section.docx:last-child { margin-bottom: 0; }
.docx { hyphens: manual; }
.docx a[href] { cursor: pointer; }
`;

type DocxFrameProps = {
    path: string;
    version: number;
    size: number;
    title: string;
    // data-* attributes pass through to the root, so each caller keeps its own test hook
    [dataAttr: `data-${string}`]: string | boolean | undefined;
};

// keyed by path: another file starts over, and its predecessor's load, pages and timers go with it
export function DocxFrame(props: DocxFrameProps) {
    return <DocFile key={props.path} {...props} />;
}

const DOC_READER: OfficeReader<WordDoc, DocFailure> = {
    kind: "docx",
    load: loadDoc,
    failureOf: (err) => (err instanceof DocError ? err.failure : "unreadable"),
    retries: (failure) => failure !== "toolarge",
};

function DocFile({ path, version, size, title, ...data }: DocxFrameProps) {
    const { deck: doc, failure, stale } = useOfficeFile(DOC_READER, path, version, size);
    return (
        <div
            {...data}
            data-doc={path}
            data-doc-state={doc != null ? "shown" : failure != null ? "failed" : "loading"}
            className="flex min-h-0 w-full flex-1 flex-col"
        >
            {doc != null ? (
                <DocPages doc={doc} path={path} title={title} stale={stale} />
            ) : failure != null ? (
                <OfficeFailure
                    hook="doc"
                    title={`Word document, ${formatSize(size)}`}
                    reason={failure}
                    line={docFailureLine(failure, size)}
                    path={path}
                />
            ) : (
                <FileSkeleton />
            )}
        </div>
    );
}

// a picture in a format the webview does not draw (EMF, WMF), or one the file only links to
function pictureFailed(img: HTMLImageElement): Promise<boolean> {
    if (img.complete) {
        return Promise.resolve(img.naturalWidth === 0);
    }
    return new Promise((done) => {
        img.addEventListener("load", () => done(false), { once: true });
        img.addEventListener("error", () => done(true), { once: true });
    });
}

// the bar and the scroll of pages; it stays mounted while one version replaces another, which keeps zoom and place
function DocPages({ doc, path, title, stale }: { doc: WordDoc; path: string; title: string; stale: boolean }) {
    const scrollRef = useRef<HTMLDivElement>(null);
    const hostRef = useRef<HTMLDivElement>(null);
    // where the reader left this document, on the mount that opens it again
    const [kept] = useState(() => keptDocPlace(path));
    const [zoom, setZoom] = useState(kept.zoom);
    const [pane, setPane] = useState({ width: 0, height: 0 });
    // the pages at their own size
    const [pages, setPages] = useState({ width: 0, height: 0 });
    const [lostPicture, setLostPicture] = useState(false);
    // bumped when a hidden pane shows again: the browser may have lost its scroll
    const [placeTick, setPlaceTick] = useState(0);
    const placeRef = useRef(kept.place);
    const scale = docScale({ pagesW: pages.width, paneW: pane.width, zoom });

    useLayoutEffect(() => {
        const el = scrollRef.current!;
        let hidden = false;
        const measure = () => {
            const width = el.clientWidth;
            const height = el.clientHeight;
            // a hidden pane measures nothing: what was drawn and where the reader was both stand
            if (width === 0 || height === 0) {
                hidden = true;
                return;
            }
            setPane((p) => (p.width === width && p.height === height ? p : { width, height }));
            if (hidden) {
                hidden = false;
                setPlaceTick((n) => n + 1);
            }
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(el);
        return () => observer.disconnect();
    }, []);

    useLayoutEffect(() => {
        const host = hostRef.current!;
        const root = host.shadowRoot ?? host.attachShadow({ mode: "open" });
        const css = document.createElement("style");
        css.textContent = PAGE_CSS;
        root.replaceChildren(...doc.nodes, css);
        const wrapper = root.querySelector<HTMLElement>(".docx-wrapper");
        const measure = () => {
            // the layout size, which the scale on the host leaves alone; a hidden pane has none
            const width = wrapper?.offsetWidth ?? 0;
            const height = wrapper?.offsetHeight ?? 0;
            if (width > 0) {
                setPages((p) => (p.width === width && p.height === height ? p : { width, height }));
            }
        };
        measure();
        // a picture that loads late can make its page taller
        const observer = new ResizeObserver(measure);
        if (wrapper != null) {
            observer.observe(wrapper);
        }
        let live = true;
        setLostPicture(false);
        void Promise.all(Array.from(root.querySelectorAll("img"), pictureFailed)).then((failed) => {
            if (live && failed.includes(true)) {
                setLostPicture(true);
            }
        });
        return () => {
            live = false;
            observer.disconnect();
            root.replaceChildren();
        };
    }, [doc]);

    useLayoutEffect(() => {
        if (pages.width === 0 || pane.height === 0) {
            return;
        }
        scrollRef.current!.scrollTop = docScrollFor(placeRef.current, pane.height, scale);
    }, [scale, pages, pane.height, placeTick]);

    const onScroll = () => {
        const el = scrollRef.current!;
        // a scroll the browser makes while a resize is not yet laid out would name the wrong place
        if (el.clientWidth !== pane.width || el.clientHeight !== pane.height) {
            return;
        }
        placeRef.current = docPlaceOf(el.scrollTop, pane.height, scale);
        keepDocPlace(path, { place: placeRef.current, zoom });
    };

    // a zoom at the top scrolls nothing
    useEffect(() => keepDocPlace(path, { place: placeRef.current, zoom }), [path, zoom]);

    useWheelZoom(scrollRef, setZoom);

    // every link is caught on its way down: a web one opens in the browser, one inside the document scrolls to its place,
    // and any other (a file, a script) goes nowhere
    useEffect(() => {
        const root = hostRef.current!.shadowRoot!;
        const follow = (e: Event) => {
            const href = (e.target as Element).closest?.("a[href]")?.getAttribute("href");
            if (href == null) {
                return;
            }
            e.preventDefault();
            e.stopPropagation();
            if (e.type !== "click") {
                return;
            }
            if (/^(https?|mailto):/i.test(href)) {
                getApi().openExternal(href);
                return;
            }
            const to = href.startsWith("#") ? root.getElementById(href.slice(1)) : null;
            if (to != null) {
                const el = scrollRef.current!;
                el.scrollTop += to.getBoundingClientRect().top - el.getBoundingClientRect().top - JUMP_GAP;
            }
        };
        root.addEventListener("click", follow, true);
        root.addEventListener("auxclick", follow, true);
        return () => {
            root.removeEventListener("click", follow, true);
            root.removeEventListener("auxclick", follow, true);
        };
    }, []);

    return (
        <>
            <OfficeBar
                hook="doc"
                path={path}
                zoom={zoom}
                setZoom={setZoom}
                resetTitle="Back to 100%"
                stale={stale}
                note={doc.missing || lostPicture ? MISSING_LINE : null}
            />
            {/* the gutter is always there, so a scrollbar coming and going does not move the fit */}
            <div
                ref={scrollRef}
                data-doc-scroll
                tabIndex={0}
                aria-label={title}
                onScroll={onScroll}
                className="min-h-0 flex-1 overflow-auto bg-surface-code [overflow-anchor:none] [scrollbar-gutter:stable] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
            >
                <div
                    className="relative mx-auto overflow-hidden"
                    style={{ width: pages.width * scale, height: pages.height * scale }}
                >
                    <div
                        ref={hostRef}
                        data-doc-pages
                        className="absolute left-0 top-0 origin-top-left"
                        style={{ transform: `scale(${scale})` }}
                    />
                </div>
            </div>
        </>
    );
}
