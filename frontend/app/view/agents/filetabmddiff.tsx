// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The File tab's Diff of a markdown file, rendered (docs/superpowers/specs/2026-12-21-md-rendered-diff-design.md): the
// document as Preview draws it, a part at a time, with what changed marked on it. What is shown is mdparts.ts,
// mddiff.ts and mdwords.ts; this file only draws it.

import { Markdown } from "@/app/element/markdown";
import { splitFrontmatter } from "@/app/view/code/codefrontmatter";
import { FrontmatterCard } from "@/app/view/code/frontmattercard";
import { cn } from "@/util/util";
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { FileRef } from "./agentrailtabs";
import { savedScroll, saveScroll } from "./filescroll";
import { diffParts, diffRows, foldLabel, type DiffRow, type PartChange, type PartOp } from "./mddiff";
import { mdParts, type MdPart } from "./mdparts";
import { markWords } from "./mdwords";

type Side = "before" | "after";

// the bar in the part's 18px column, and the tint on its body: as the design canvas draws a part, so the bar runs the
// part's full height whatever its margins
const BAR: Record<PartOp, string> = {
    same: "",
    added: "bg-diff-added",
    modified: "bg-diff-added",
    removed: "bg-diff-removed",
};
const BODY: Record<PartOp, string> = {
    same: "",
    modified: "",
    added: "rounded-md bg-[var(--diff-added-tint)] py-1.5 pr-2.5",
    removed: "md-diff-removed rounded-md bg-[var(--diff-removed-tint)] py-1.5 pr-2.5",
};

function PartRow({ op, kind, isNew, children }: { op: PartOp; kind: string; isNew?: boolean; children: ReactNode }) {
    return (
        <div
            data-md-diff-part={op}
            data-kind={kind}
            data-md-diff-new={isNew ? "" : undefined}
            className="md-diff-part grid grid-cols-[18px_minmax(0,1fr)]"
        >
            <span aria-hidden className={cn("w-[3px] rounded-[2px]", BAR[op])} />
            <div className={cn("min-w-0", BODY[op])}>{children}</div>
        </div>
    );
}

// the up-down chevron of the canvas's fold button
function FoldChevron() {
    return (
        <svg
            aria-hidden
            width="12"
            height="12"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="flex-none"
        >
            <path d="m7 15 5 5 5-5M7 9l5-5 5 5" />
        </svg>
    );
}

export function FileTabMdDiff({
    fileRef,
    abs,
    before,
    after,
}: {
    fileRef: FileRef; // whose place in the diff is kept (filescroll.ts)
    abs: string;
    before: string;
    after: string;
}) {
    // as mddoccore.tsx builds it: a relative image or link resolves beside the file
    const resolveOpts = useMemo(() => ({ connName: "local", baseDir: abs.replace(/[\\/][^\\/]*$/, "") }), [abs]);
    const parts = useMemo(() => ({ before: mdParts(before), after: mdParts(after) }), [before, after]);
    // a part is rendered alone, so each side's link reference definitions go after it: `[x][ref]` still resolves
    const defs = useMemo(() => {
        const of = (list: MdPart[]) =>
            list
                .filter((p) => p.kind === "definition")
                .map((p) => p.source)
                .join("\n");
        return { before: of(parts.before), after: of(parts.after) };
    }, [parts]);
    const newFile = before === "" && after !== "";
    const gone = after === "" && before !== "";
    const rows = useMemo(
        () => (newFile || gone ? [] : diffRows(diffParts(parts.before, parts.after))),
        [newFile, gone, parts]
    );
    // a modified part's new source with its changed words in <ins> and <del>; null draws it removed, then added
    const marks = useMemo(() => {
        const out = new Map<PartChange, string | null>();
        for (const row of rows) {
            if (row.kind === "part" && row.change.op === "modified") {
                out.set(row.change, markWords(row.change.before!, row.change.after!));
            }
        }
        return out;
    }, [rows]);
    const [opened, setOpened] = useState<ReadonlySet<number>>(() => new Set());
    // the fold ids belong to one diff; the tab rereads the file every second, and equal strings do not rerun this
    useEffect(() => {
        setOpened((s) => (s.size === 0 ? s : new Set()));
    }, [before, after]);

    const refNow = useRef(fileRef);
    refNow.current = fileRef;
    const scroller = useRef<HTMLDivElement>(null);
    // back where the reader left this file's Diff
    useLayoutEffect(() => {
        const place = savedScroll(refNow.current, "diff");
        if (scroller.current != null && place != null) {
            scroller.current.scrollTop = place;
        }
    }, [abs]);

    const md = (source: string, side: Side) => (
        <Markdown
            text={defs[side] === "" ? source : source + "\n\n" + defs[side]}
            scrollable={false}
            className="markdown-doc markdown-rail"
            contentClassName="p-0"
            fontSizeOverride={14}
            resolveOpts={resolveOpts}
            contentBlocks={false}
        />
    );
    // the frontmatter as Preview draws it, never as `---` lines through Markdown (a rule and a setext heading); the
    // part's source has no newline after its closing fence. The card's bottom margin spaces it from the body in Preview;
    // a part has no body under it, so the margin would be an empty tinted band
    const fm = (source: string) => (
        <div className="[&>dl]:mb-0">
            <FrontmatterCard fields={splitFrontmatter(source + "\n").fields} />
        </div>
    );
    const drawn = (part: MdPart, side: Side) => (part.kind === "frontmatter" ? fm(part.source) : md(part.source, side));

    // a whole document, for a new or a deleted file: Preview's own way (mddoccore.tsx)
    const whole = useMemo(() => {
        if (!newFile && !gone) {
            return null;
        }
        const doc = splitFrontmatter(newFile ? after : before);
        return (
            <Markdown
                text={doc.body}
                header={doc.fields.length > 0 ? <FrontmatterCard fields={doc.fields} /> : undefined}
                scrollable={false}
                className="markdown-doc markdown-rail"
                contentClassName="p-0"
                fontSizeOverride={14}
                resolveOpts={resolveOpts}
                contentBlocks={false}
            />
        );
    }, [newFile, gone, before, after, resolveOpts]);

    const drawChange = (change: PartChange, key: string, as?: "same"): ReactNode => {
        const part = (change.after ?? change.before)!;
        if (part.kind === "definition") {
            return null;
        }
        const op = as ?? change.op;
        if (op === "same" || op === "added") {
            return (
                <PartRow key={key} op={op} kind={part.kind}>
                    {drawn(change.after!, "after")}
                </PartRow>
            );
        }
        if (op === "removed") {
            return (
                <PartRow key={key} op="removed" kind={part.kind}>
                    {drawn(change.before!, "before")}
                </PartRow>
            );
        }
        const mark = marks.get(change) ?? null;
        if (mark != null) {
            return (
                <PartRow key={key} op="modified" kind={part.kind}>
                    {md(mark, "after")}
                </PartRow>
            );
        }
        return (
            <Fragment key={key}>
                <PartRow op="removed" kind={part.kind}>
                    {drawn(change.before!, "before")}
                </PartRow>
                <PartRow op="added" kind={part.kind}>
                    {drawn(change.after!, "after")}
                </PartRow>
            </Fragment>
        );
    };

    const drawRow = (row: DiffRow, k: number): ReactNode => {
        if (row.kind === "part") {
            return drawChange(row.change, `p${k}`);
        }
        if (opened.has(row.id)) {
            return (
                <Fragment key={`f${row.id}`}>
                    {row.changes.map((c, i) => drawChange(c, `f${row.id}-${i}`, "same"))}
                </Fragment>
            );
        }
        return (
            <div key={`f${row.id}`} className="md-diff-part grid grid-cols-[18px_minmax(0,1fr)]">
                <span />
                <button
                    type="button"
                    data-md-diff-fold={row.id}
                    onClick={() => setOpened((s) => new Set(s).add(row.id))}
                    className="flex h-7 w-full min-w-0 items-center gap-2 rounded-md bg-surface px-2.5 text-left text-[12px] text-muted hover:bg-surface-hover hover:text-ink-mid"
                >
                    <FoldChevron />
                    <span className="min-w-0 truncate">{foldLabel(row)}</span>
                </button>
            </div>
        );
    };

    return (
        <div
            ref={scroller}
            data-md-diff={abs}
            tabIndex={-1}
            onScroll={(e) => {
                // a hidden view lays out at no height and clamps to the top: not the reader's place
                if (e.currentTarget.clientHeight > 0) {
                    saveScroll(refNow.current, "diff", e.currentTarget.scrollTop);
                }
            }}
            className="min-h-0 flex-1 overflow-y-auto bg-background outline-none"
        >
            {/* 12px and each row's 18px column are MD_GUTTER (30px): the text sits where Preview's does */}
            <div className="relative pb-10 pl-3 pr-9 pt-4">
                {newFile ? (
                    // a new file: the bar and no tint, as Doc review draws one
                    <PartRow op="modified" kind="document" isNew>
                        {whole}
                    </PartRow>
                ) : gone ? (
                    <PartRow op="removed" kind="document">
                        {whole}
                    </PartRow>
                ) : (
                    rows.map(drawRow)
                )}
            </div>
        </div>
    );
}
