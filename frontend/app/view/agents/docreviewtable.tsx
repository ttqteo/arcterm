// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// A markdown table in a Doc review (prosediff.ts diffTable): a row is a sentence, so it takes a comment as one does; an
// added or removed row is tinted whole, and an edited one marks only the words that changed in each cell. It scrolls
// sideways on its own when the columns do not fit beside the comments.

import { cn } from "@/util/util";
import { Fragment, type ReactNode } from "react";
import type { SentenceMark } from "./docreviewview";
import type { ColumnChange, SentenceChange } from "./prosediff";
import { DELETED, ProseTokens } from "./prosetokens";

const ALIGN = { left: "text-left", center: "text-center", right: "text-right" } as const;

interface TableProps {
    columns: ColumnChange[];
    plainInsert: boolean; // the whole table is new and wears one edge, so its rows draw plain
    marks: Map<number, SentenceMark>;
    chip: (n: number) => ReactNode;
    image: (alt: string, src: string) => ReactNode;
    onLink: (href: string) => void;
}

export function DocTable({ rows, ...p }: TableProps & { rows: SentenceChange[] }) {
    return (
        <div data-doc-review-table className="overflow-x-auto">
            <table className="border-collapse text-[13.5px] leading-[1.55]">
                <thead>
                    <TableRow {...p} row={rows[0]} head />
                </thead>
                <tbody>
                    {rows.slice(1).map((row, k) => (
                        <TableRow key={k} {...p} row={row} />
                    ))}
                </tbody>
            </table>
        </div>
    );
}

function TableRow({
    row,
    head,
    columns,
    plainInsert,
    marks,
    chip,
    image,
    onLink,
}: TableProps & { row: SentenceChange; head?: boolean }) {
    const mark = row.afterIndex != null ? marks.get(row.afterIndex) : undefined;
    const removed = row.op === "delete";
    const added = row.op === "insert" && !plainInsert;
    const Cell = head ? "th" : "td";
    return (
        // a removed row is not in the after-document, so it has no data-s and can't be commented on
        <tr
            data-s={removed ? undefined : row.afterIndex}
            data-op={row.op}
            className={cn(added && "bg-[var(--diff-added-tint)]", removed && "bg-[var(--diff-removed-tint)]")}
        >
            {columns.map((column, c) => (
                <Cell
                    key={c}
                    data-column-op={column.op}
                    className={cn(
                        "px-[12px] py-[6px] align-top [overflow-wrap:break-word]",
                        column.align != null ? ALIGN[column.align] : "text-left",
                        head ? "font-semibold text-primary" : "font-normal",
                        head && !removed && "bg-surface-raised",
                        mark == null
                            ? "border-b border-edge-mid"
                            : cn("border-b-2 border-accent", mark.draft ? "border-dashed" : "border-solid")
                    )}
                >
                    <span className={removed ? cn(DELETED, "bg-transparent") : undefined}>
                        <ProseTokens
                            // a whole row wears its own tint, so its words carry none
                            tokens={(row.cells?.[c] ?? []).map((w) =>
                                row.op === "modify" ? w : { token: w.token, op: "same" }
                            )}
                            onLink={onLink}
                            image={image}
                        />
                    </span>
                    {c === columns.length - 1 ? mark?.chips.map((n) => <Fragment key={n}>{chip(n)}</Fragment>) : null}
                </Cell>
            ))}
        </tr>
    );
}
