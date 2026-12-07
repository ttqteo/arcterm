// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { CopyButton } from "@/app/element/copybutton";
import { tableClipboard } from "@/app/element/markdown-table";
import type { Element } from "hast";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { planColumns, type ColumnMeasure } from "./tablecolumns";

// th/td padding, left plus right (tailwindsetup.css .agent-md th, td), and the wrap's border
const CELL_PAD = 24;
const WRAP_BORDER = 2;

let canvas: HTMLCanvasElement | null = null;

// each cell's text on one line, measured in the font it draws in: a code span in its own font plus its padding
function measureTable(table: HTMLTableElement): ColumnMeasure[] {
    canvas ??= document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (ctx == null) {
        return [];
    }
    const fonts = new Map<globalThis.Element, string>();
    const fontOf = (el: globalThis.Element) => {
        let f = fonts.get(el);
        if (f == null) {
            f = getComputedStyle(el).font;
            fonts.set(el, f);
        }
        return f;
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
                        const s = getComputedStyle(el);
                        width += parseFloat(s.paddingLeft) + parseFloat(s.paddingRight);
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
        let cols = measureTable(table);
        let alive = true;
        const plan = () => {
            const avail = box.clientWidth - WRAP_BORDER - cols.length * CELL_PAD;
            const next = planColumns(cols, avail);
            setWidths((prev) => (sameWidths(prev, next) ? prev : next));
        };
        plan();
        // a web font still loading measures in its fallback: measure again once it lands
        document.fonts?.ready.then(() => {
            if (alive) {
                cols = measureTable(table);
                plan();
            }
        });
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
