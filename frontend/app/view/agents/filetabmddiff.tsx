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
import { lineAt, saveScroll, saveTopLine, startPlace, topFor, type LineMark } from "./filescroll";
import { diffParts, diffRows, foldHolding, foldLabel, type DiffRow, type PartChange, type PartOp } from "./mddiff";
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

// where each row with a line starts in the scroller's content, top to bottom
function marksOf(scroller: HTMLElement): LineMark[] {
    const base = scroller.getBoundingClientRect().top - scroller.scrollTop;
    return [...scroller.querySelectorAll<HTMLElement>("[data-md-line]")].map((el) => ({
        top: el.getBoundingClientRect().top - base,
        line: Number(el.dataset.mdLine),
    }));
}

// line: the first line of the new text the row shows, for the rows that have one (a removed row has none)
function PartRow({
    op,
    kind,
    isNew,
    line,
    children,
}: {
    op: PartOp;
    kind: string;
    isNew?: boolean;
    line?: number;
    children: ReactNode;
}) {
    return (
        <div
            data-md-diff-part={op}
            data-kind={kind}
            data-md-diff-new={isNew ? "" : undefined}
            data-md-line={line}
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
    // the fold ids belong to one diff; the tab rereads the file every second, and equal strings do not rerun this. Not on
    // mount: this effect is passive, so there it would queue after the restore's add of the fold holding the reader's line
    // and shut it again
    const diffSeen = useRef({ before, after });
    useEffect(() => {
        if (diffSeen.current.before === before && diffSeen.current.after === after) {
            return;
        }
        diffSeen.current = { before, after };
        setOpened((s) => (s.size === 0 ? s : new Set()));
    }, [before, after]);

    const refNow = useRef(fileRef);
    refNow.current = fileRef;
    const scroller = useRef<HTMLDivElement>(null);
    // a line to scroll to once the fold holding it is open
    const pending = useRef<{ line: number; fold: number } | null>(null);
    // back where the reader left this file's Diff: at the line the other view recorded, else at its own pixel offset
    useLayoutEffect(() => {
        const el = scroller.current;
        const start = startPlace(refNow.current, "diff");
        if (el == null || start == null) {
            return;
        }
        if (start.kind === "top") {
            el.scrollTop = start.top;
            return;
        }
        // a line inside a folded run opens that fold: the reader sees the text they left
        const fold = foldHolding(rows, start.line);
        if (fold != null && !opened.has(fold)) {
            pending.current = { line: start.line, fold };
            setOpened((s) => new Set(s).add(fold));
        } else {
            el.scrollTop = topFor(marksOf(el), start.line);
        }
        // rows and opened are read as this file opens: a rows or opened change after that is not a new place to start at
    }, [abs]);
    // once that fold is drawn open its rows have marks. Both layout effects run in the mount commit, in order, so this
    // one first runs right after the restore with the fold still shut: it waits for the fold, or it would scroll by the
    // shut fold's row and clear the line before the fold opens
    useLayoutEffect(() => {
        const want = pending.current;
        const el = scroller.current;
        if (want == null || el == null || !opened.has(want.fold)) {
            return;
        }
        el.scrollTop = topFor(marksOf(el), want.line);
        pending.current = null;
    }, [opened]);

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
                <PartRow key={key} op={op} kind={part.kind} line={change.after!.start}>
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
                <PartRow key={key} op="modified" kind={part.kind} line={change.after!.start}>
                    {md(mark, "after")}
                </PartRow>
            );
        }
        return (
            <Fragment key={key}>
                <PartRow op="removed" kind={part.kind}>
                    {drawn(change.before!, "before")}
                </PartRow>
                <PartRow op="added" kind={part.kind} line={change.after!.start}>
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
            <div
                key={`f${row.id}`}
                data-md-line={row.changes[0].after!.start}
                className="md-diff-part grid grid-cols-[18px_minmax(0,1fr)]"
            >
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
                    // the file line at the top, for Source to open at
                    const line = lineAt(marksOf(e.currentTarget), e.currentTarget.scrollTop);
                    if (line !== undefined) {
                        saveTopLine(refNow.current, "diff", line);
                    }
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
