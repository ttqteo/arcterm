// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// What the Word view puts right around docx-preview (docxfile.ts), as pure functions: the XML before the library parses
// it, the tree it parsed, and the CSS it writes for lists.

// a simple field (Word writes a caption's number as one), a tracked move's new place and a custom XML tag
const WRAPPER = /<\/?w:(?:fldSimple|moveTo|customXml)(?:\s(?:[^>"']|"[^"]*"|'[^']*')*)?>/g;

/** The XML with its text taken out of the wrappers the library skips whole. */
export function unwrapText(xml: string): string {
    return xml.replace(WRAPPER, "");
}

/** Whether the XML holds something the library leaves out without a word: a chart, SmartArt, an object, an HTML part. */
export function hasUndrawn(xml: string): boolean {
    return /<(?:\w+:chart|\w+:relIds|w:object|w:altChunk)[\s/>]/.test(xml);
}

export interface ListNumbering {
    id: string;
    abstractId?: string;
    overrides: { start?: number }[];
}

/**
 * The lists that go on counting under an earlier list's id. Word counts per definition (abstractId), and starts again
 * only for a list that says so (startOverride); the library counts per id.
 */
export function continuedLists(lists: ListNumbering[]): Map<string, string> {
    const first = new Map<string, string>();
    const continued = new Map<string, string>();
    for (const { id, abstractId, overrides } of lists) {
        if (abstractId == null || overrides.some((o) => o.start != null)) {
            continue;
        }
        const before = first.get(abstractId);
        if (before == null) {
            first.set(abstractId, id);
        } else {
            continued.set(id, before);
        }
    }
    return continued;
}

/** The library's list CSS with each continued list on the counter of the list it goes on from. */
export function joinCounters(css: string, continued: Map<string, string>): string {
    // a class (`p.docx-num-5-0`) keeps its name, a counter (`docx-num-5-0`) takes the first list's
    return css.replace(/(\.)?docx-num-(\d+)-(\d+)/g, (name, dot, id, level) => {
        const to = dot == null ? continued.get(id) : undefined;
        return to == null ? name : `docx-num-${to}-${level}`;
    });
}

interface DocSection {
    type?: string;
    pageSize?: { width?: string; height?: string };
}

/** What is read here of the library's parsed tree. */
export interface DocNode {
    type?: string;
    children?: DocNode[];
    text?: string;
    charType?: string;
    break?: string;
    styleName?: string;
    pageBreakBefore?: boolean;
    sectionProps?: DocSection;
    cssStyle?: Record<string, string>;
}

/**
 * Empties the page numbers of a header or footer. The file holds the one number Word last drew there, which the library
 * repeats on every page, and the pages here do not all break where Word's do.
 */
export function blankPageNumbers(root: DocNode): void {
    const open: { code: string; result: boolean }[] = [];
    const visit = (n: DocNode) => {
        const field = open[open.length - 1];
        if (n.type === "complexField") {
            if (n.charType === "begin") {
                open.push({ code: "", result: false });
            } else if (n.charType === "end") {
                open.pop();
            } else if (field != null) {
                field.result = true;
            }
        } else if (n.type === "instruction") {
            if (field != null && !field.result) {
                field.code += n.text ?? "";
            }
        } else if (n.type === "text" && open.some((f) => f.result && /^\s*PAGE\b/i.test(f.code))) {
            n.text = "";
        }
        n.children?.forEach(visit);
    };
    visit(root);
}

const DRAWN = new Set(["symbol", "drawing", "image", "vmlPicture", "mmlMath", "mmlMathParagraph"]);

// what an element puts on its page, in order; "soft" is where Word last broke a page by itself, which is taken out
type Mark = "drawn" | "hard" | "soft";

function takeMarks(el: DocNode): Mark[] {
    const marks: Mark[] = [];
    const visit = (n: DocNode) => {
        if (DRAWN.has(n.type) || (n.type === "text" && n.text?.trim())) {
            marks.push("drawn");
        }
        if (n.children == null) {
            return;
        }
        for (const c of n.children) {
            if (c.type === "break" && c.break === "lastRenderedPageBreak") {
                marks.push("soft");
            } else if (c.type === "break" && c.break === "page") {
                marks.push("hard");
            } else {
                visit(c);
            }
        }
        n.children = n.children.filter((c) => c.break !== "lastRenderedPageBreak");
    };
    visit(el);
    return marks;
}

function samePage(a: DocSection, b: DocSection): boolean {
    return a.pageSize?.width === b.pageSize?.width && a.pageSize?.height === b.pageSize?.height;
}

/**
 * Breaks the body's pages between its elements, where the file says Word last broke them and where a section starts a
 * page. The library cuts a paragraph in two at such a break, which counts a list item twice, leaves an empty page when a
 * hard break stands before it, and misses one inside a table and a new section's. A break inside an element comes
 * after it here, so that page is a little longer than Word's, and one before empty lines comes after them, so no page
 * holds only those. `breaksBefore` tells a style whose paragraphs start a page.
 */
export function breakPages(
    body: { children?: DocNode[]; props?: DocSection },
    breaksBefore: (styleName: string | undefined) => boolean
): void {
    const elements = body.children ?? [];
    const sections = [...elements.flatMap((el) => el.sectionProps ?? []), body.props ?? {}];
    const out: DocNode[] = [];
    let section = 0;
    let fresh = true; // nothing is drawn on this page yet
    let owed = false; // the page ends before the next element that draws; never while it is fresh
    const startPage = () => {
        fresh = true;
        owed = false;
    };
    for (const el of elements) {
        const marks = takeMarks(el);
        const draws = el.type === "table" || marks.find((m) => m !== "soft") === "drawn";
        if (el.pageBreakBefore || breaksBefore(el.styleName)) {
            startPage(); // the library breaks here
        } else if (draws && !fresh && (owed || marks[0] === "soft")) {
            out.push({ type: "paragraph", children: [], pageBreakBefore: true, cssStyle: { display: "none" } });
            startPage();
        }
        out.push(el);
        if (draws) {
            fresh = false;
        }
        for (const mark of marks[0] === "soft" && draws ? marks.slice(1) : marks) {
            if (mark === "hard") {
                startPage();
            } else if (mark === "drawn") {
                fresh = false;
            } else {
                owed ||= !fresh;
            }
        }
        if (el.sectionProps != null) {
            const next = sections[++section];
            owed ||= !fresh && (next.type !== "continuous" || !samePage(el.sectionProps, next));
        }
    }
    body.children = out;
}
