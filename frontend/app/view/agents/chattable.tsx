// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { CopyButton } from "@/app/element/copybutton";
import { tableClipboard } from "@/app/element/markdown-table";
import type { Element } from "hast";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { planColumns, type ColumnMeasure } from "./tablecolumns";

// th/td padding, left plus right (tailwindsetup.css .agent-md th, td), and the wrap's border
const CELL_PAD = 24;
const WRAP_BORDER = 2;

let canvas: HTMLCanvasElement | null = null;

// Each table measured itself in its own layout effect, between the effects of the rest of Chat that write to the page,
// so each one forced the page's style and layout again; beside a long Chat its tables' measures were the largest part
// of opening it (~0.4 s, 2026-12-13). The tables a commit mounts are measured in one pass after its effects: every read
// first, then every table's widths in one render, still before the frame is drawn.
const pendingMeasures = new Set<() => void>();
let measuresQueued = false;
// the fonts read during one pass, by what decides an element's font, so a pass reads each kind of cell text once
let passFonts: Map<string, string> | null = null;

function measureSoon(measure: () => void) {
    pendingMeasures.add(measure);
    if (measuresQueued) {
        return;
    }
    measuresQueued = true;
    queueMicrotask(() => {
        measuresQueued = false;
        const measures = [...pendingMeasures];
        pendingMeasures.clear();
        passFonts = new Map();
        try {
            flushSync(() => {
                for (const m of measures) {
                    m();
                }
            });
        } finally {
            passFonts = null;
        }
    });
}

// what an element's font follows here: its tag and classes, its own style, and whether it sits in a header cell
function fontKey(el: globalThis.Element): string {
    return `${el.tagName}|${el.getAttribute("class") ?? ""}|${el.getAttribute("style") ?? ""}|${el.closest("th") != null}`;
}

// each cell's text on one line, measured in the font it draws in: a code span in its own font plus its padding
function measureTable(table: HTMLTableElement): ColumnMeasure[] {
    canvas ??= document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (ctx == null) {
        return [];
    }
    const fonts = passFonts ?? new Map<string, string>();
    // the table's own font is part of each key: a table in a smaller card inherits a smaller one
    const around = getComputedStyle(table).font;
    const fontOf = (el: globalThis.Element) => {
        const key = `${around}|${fontKey(el)}`;
        let f = fonts.get(key);
        if (f == null) {
            f = getComputedStyle(el).font;
            fonts.set(key, f);
        }
        return f;
    };
    // a code span's left plus right padding, kept beside the fonts under its own key
    const padOf = (el: globalThis.Element) => {
        const key = `pad|${around}|${fontKey(el)}`;
        let p = fonts.get(key);
        if (p == null) {
            const s = getComputedStyle(el);
            p = String(parseFloat(s.paddingLeft) + parseFloat(s.paddingRight));
            fonts.set(key, p);
        }
        return Number(p);
    };
    const cols: ColumnMeasure[] = [];
    Array.from(table.rows).forEach((row, r) => {
        const head = row.parentElement?.tagName === "THEAD";
        Array.from(row.cells).forEach((cell, c) => {
            cols[c] ??= { head: 0, cells: [], word: 0 };
            let width = 0;
            let word = 0;
            const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
            for (let n = walker.nextNode(); n != null; n = walker.nextNode()) {
                if (n.nodeType === Node.ELEMENT_NODE) {
                    const el = n as HTMLElement;
                    if (el.tagName === "CODE") {
                        width += padOf(el);
                    }
                    continue;
                }
                const text = (n.textContent ?? "").replace(/\s+/g, " ");
                if (text === "" || n.parentElement == null) {
                    continue;
                }
                ctx.font = fontOf(n.parentElement);
                width += ctx.measureText(text).width;
                // a code span wraps anywhere (tailwindsetup.css .agent-md code), so its path sets no floor
                if (n.parentElement.closest("code") != null) {
                    continue;
                }
                for (const w of text.split(" ")) {
                    if (w !== "") {
                        word = Math.max(word, ctx.measureText(w).width);
                    }
                }
            }
            if (head) {
                cols[c].head = Math.max(cols[c].head, width);
            } else {
                cols[c].cells[r] = width;
            }
            cols[c].word = Math.max(cols[c].word, word);
        });
    });
    // body rows are counted from the table's first row; drop the header's slots
    const bodyStart = table.tHead?.rows.length ?? 0;
    return cols.map((c) => ({
        ...c,
        cells: Array.from({ length: table.rows.length - bodyStart }, (_, i) => c.cells[i + bodyStart] ?? 0),
    }));
}

function sameWidths(a: number[] | null, b: number[] | null): boolean {
    return a === b || (a != null && b != null && a.length === b.length && a.every((w, i) => w === b[i]));
}

// A markdown table in Chat. Cells wrap so a table fits its panel; its column widths are planned (tablecolumns.ts) so a
// long column next to a longer one is not squeezed to a word a line. One still too wide scrolls inside its wrap. The
// copy button sits outside the scroller, so it stays on the corner while a wide table scrolls; the box shrinks to a
// short table instead of running the panel's width.
export function MdTable({ node, children }: { node?: Element; children?: ReactNode }) {
    const outerRef = useRef<HTMLDivElement>(null);
    const tableRef = useRef<HTMLTableElement>(null);
    const [widths, setWidths] = useState<number[] | null>(null);

    // the hast node is new whenever the reply's text changes (a streaming reply grows its table)
    useLayoutEffect(() => {
        const box = outerRef.current?.parentElement;
        const table = tableRef.current;
        if (box == null || table == null) {
            return;
        }
        let cols: ColumnMeasure[] | null = null;
        let alive = true;
        const plan = () => {
            if (cols == null) {
                return;
            }
            const avail = box.clientWidth - WRAP_BORDER - cols.length * CELL_PAD;
            const next = planColumns(cols, avail);
            setWidths((prev) => (sameWidths(prev, next) ? prev : next));
        };
        const measure = () => {
            if (alive) {
                cols = measureTable(table);
                plan();
            }
        };
        measureSoon(measure);
        // a web font still loading measures in its fallback: measure again once it lands. With every font loaded (once
        // the app has drawn its first Chat) there is nothing to wait for, and measuring again only doubled the work
        if (document.fonts != null && document.fonts.status !== "loaded") {
            void document.fonts.ready.then(() => measureSoon(measure));
        }
        const ro = new ResizeObserver(plan);
        ro.observe(box);
        return () => {
            alive = false;
            ro.disconnect();
        };
    }, [node]);

    const total = widths?.reduce((a, w) => a + w + CELL_PAD, 0);
    return (
        <div ref={outerRef} data-md-block="table" className="group relative w-fit max-w-full">
            <div className="agent-table-wrap">
                <table ref={tableRef} style={widths != null ? { tableLayout: "fixed", width: total } : undefined}>
                    {widths != null && (
                        <colgroup>
                            {widths.map((w, i) => (
                                <col key={i} style={{ width: w + CELL_PAD }} />
                            ))}
                        </colgroup>
                    )}
                    {children}
                </table>
            </div>
            <div className="invisible absolute right-1 top-1 rounded bg-surface-raised p-0.5 group-hover:visible group-focus-within:visible">
                <CopyButton content={() => (node != null ? tableClipboard(node) : "")} title="Copy table" />
            </div>
        </div>
    );
}
