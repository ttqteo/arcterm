// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The web links in the chat message box (chateditor.tsx), Chat's and the launcher's Task box: painted in the link colour
// with the CSS Custom Highlight API (`::highlight(composer-url)`, tailwindsetup.css), so the editor's content, its text
// nodes and the text the agent receives stay exactly as typed. Ctrl+click (Cmd+click on a Mac) opens one in the browser;
// a plain click is a click in text and places the caret. Several boxes can be mounted at once (Chat keeps every agent's
// box, the launcher has its own), and a highlight name is one per page, so each box's ranges go in one shared set.

import { openLink } from "@/app/store/global";
import { isMacOS } from "@/util/platformutil";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { useLayoutEffect, useRef } from "react";
import { findUrls } from "./composerurls";

const NAME = "composer-url";

interface Link {
    range: Range;
    url: string;
}

const highlights = () => (typeof CSS !== "undefined" ? CSS.highlights : undefined);

// every mounted box's links, by editor
const painted = new Map<object, Link[]>();

function repaint() {
    const registry = highlights();
    if (registry == null) {
        return;
    }
    const ranges = [...painted.values()].flatMap((links) => links.map((l) => l.range));
    if (ranges.length === 0) {
        registry.delete(NAME);
    } else {
        registry.set(NAME, new Highlight(...ranges));
    }
}

// the links in the text drawn under the editor's root. A pill or a badge (a decorator) is not text, so a link never runs
// through one; a link never spans two text nodes either, since plain text keeps a line's typed text in one
function linksIn(root: HTMLElement): Link[] {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, (n) =>
        n.parentElement?.closest("[data-lexical-decorator]") != null
            ? NodeFilter.FILTER_REJECT
            : NodeFilter.FILTER_ACCEPT
    );
    const out: Link[] = [];
    for (let n = walker.nextNode(); n != null; n = walker.nextNode()) {
        const text = n as Text;
        for (const u of findUrls(text.data)) {
            const range = document.createRange();
            range.setStart(text, u.start);
            range.setEnd(text, u.end);
            out.push({ range, url: u.url });
        }
    }
    return out;
}

// the link under the pointer: inside one of the boxes its text is drawn in
function linkAt(links: Link[], x: number, y: number): Link | null {
    for (const link of links) {
        for (const r of link.range.getClientRects()) {
            if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) {
                return link;
            }
        }
    }
    return null;
}

const opens = (e: { ctrlKey: boolean; metaKey: boolean }) => (isMacOS() ? e.metaKey : e.ctrlKey);

/** Paints the box's links and opens one on Ctrl+click (Cmd+click on a Mac). `off` while the box's text is drawn by the
 *  layer under it (a bash command, chateditor.tsx), where a painted link would show over the transparent text. */
export function UrlLinksPlugin({ off }: { off: boolean }) {
    const [editor] = useLexicalComposerContext();
    const links = useRef<Link[]>([]);
    const offRef = useRef(off);
    offRef.current = off;
    const paint = useRef(() => {});
    paint.current = () => {
        const root = editor.getRootElement();
        links.current = root == null || offRef.current ? [] : linksIn(root);
        if (links.current.length === 0 && !painted.has(editor)) {
            return;
        }
        if (links.current.length === 0) {
            painted.delete(editor);
        } else {
            painted.set(editor, links.current);
        }
        repaint();
    };

    useLayoutEffect(() => paint.current(), [off]);

    // after each update the DOM is the new text's, so the ranges are made again from it
    useLayoutEffect(() => {
        const offUpdate = editor.registerUpdateListener(() => paint.current());
        return () => {
            offUpdate();
            painted.delete(editor);
            repaint();
        };
    }, [editor]);

    // the pointer over a link: the hand while the modifier is held, and a hint of the gesture
    useLayoutEffect(() => {
        let hovered: Link | null = null;
        let root: HTMLElement | null = null;
        const hint = `${isMacOS() ? "Cmd" : "Ctrl"}+click to open`;
        const show = (mod: boolean) => {
            if (root == null) {
                return;
            }
            root.toggleAttribute("data-url-hover", hovered != null && mod);
            if (hovered != null) {
                root.title = hint;
            } else if (root.title === hint) {
                root.removeAttribute("title");
            }
        };
        const onMove = (e: MouseEvent) => {
            hovered = linkAt(links.current, e.clientX, e.clientY);
            show(opens(e));
        };
        const onLeave = () => {
            hovered = null;
            show(false);
        };
        const onKey = (e: KeyboardEvent) => {
            if (hovered != null) {
                show(opens(e));
            }
        };
        const onClick = (e: MouseEvent) => {
            if (!opens(e) || e.button !== 0) {
                return;
            }
            const link = linkAt(links.current, e.clientX, e.clientY);
            if (link != null) {
                e.preventDefault();
                openLink(link.url);
            }
        };
        const offRoot = editor.registerRootListener((next, prev) => {
            prev?.removeEventListener("mousemove", onMove);
            prev?.removeEventListener("mouseleave", onLeave);
            prev?.removeEventListener("click", onClick);
            next?.addEventListener("mousemove", onMove);
            next?.addEventListener("mouseleave", onLeave);
            next?.addEventListener("click", onClick);
            root = next;
            paint.current();
        });
        window.addEventListener("keydown", onKey);
        window.addEventListener("keyup", onKey);
        return () => {
            offRoot();
            window.removeEventListener("keydown", onKey);
            window.removeEventListener("keyup", onKey);
        };
    }, [editor]);

    return null;
}
