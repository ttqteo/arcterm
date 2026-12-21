// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The File tab's Diff view: a file from the agent's Files changed against the commit that list is measured from, so
// the change reads beside the agent's terminal instead of on the Diff surface. The working copy is the one the tab
// already read; only the committed side is read here, unless the list ends at a commit (an agent's own edits, B..H):
// then both sides are that range's, as on the Diff surface, so another writer's later change to the file stays out.
// A file that matches HEAD (a Chat turn's edit already committed) shows the change of the newest commit that touched
// it instead, named above the diff, until it is edited again. What is read and what is shown of it is
// filetabdiffload.ts, which the file window's line diff uses too; this file only draws it in Monaco. A markdown file is
// drawn rendered instead, by filetabmddiff.tsx.

import { isMarkdownPath, languageForPath } from "@/app/view/code/codeclassify";
import { cn, fireAndForget } from "@/util/util";
import type * as MonacoTypes from "monaco-editor";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import type { FileRef } from "./agentrailtabs";
import { isNewFile, lineNumberChars } from "./diffoptions";
import { saveScroll, saveTopLine, startPlace } from "./filescroll";
import { loadDiffBase, shownDiff, type LoadedBase } from "./filetabdiffload";
import { FileTabMdDiff } from "./filetabmddiff";

const MonacoDiffViewer = lazy(() => import("@/app/monaco/monaco-react").then((m) => ({ default: m.MonacoDiffViewer })));

// what the effect has read: the base (filetabdiffload.ts), or nothing yet
type Base = { kind: "loading" } | LoadedBase;

// unified only: the panel is never wide enough for two readable columns
const OPTIONS: MonacoTypes.editor.IDiffEditorOptions = {
    readOnly: true,
    originalEditable: false,
    renderSideBySide: false,
    hideUnchangedRegions: { enabled: true, contextLineCount: 3, minimumLineCount: 3, revealLineCount: 20 },
    scrollBeyondLastLine: false,
    minimap: { enabled: false },
    fontSize: 12,
    fontFamily: "var(--font-mono)",
    fontLigatures: true,
    // a line of prose wraps over several rows: more room between rows, and between the +/- and the text
    lineHeight: 18,
    lineDecorationsWidth: 14,
    scrollbar: { useShadows: false, verticalScrollbarSize: 5, horizontalScrollbarSize: 5 },
};

export function FileTabDiff({
    fileRef,
    abs,
    cwd,
    rel,
    base,
    end,
    modified,
    reread,
    wrap,
    editorRef,
}: {
    fileRef: FileRef; // whose place in the diff is kept (filescroll.ts)
    abs: string;
    cwd: string;
    rel: string;
    base: string; // "" is HEAD
    end?: string; // the commit the change ends at; absent, the working copy
    modified: string; // "" for a file deleted from the working tree
    reread?: number;
    wrap: boolean;
    // the working copy's editor while it is mounted, for the tab's Mod+F
    editorRef?: { current: MonacoTypes.editor.IStandaloneCodeEditor | null };
}) {
    const [orig, setOrig] = useState<Base>({ kind: "loading" });
    // the ref open now: reopening the file on screen keeps its editor, whose scroll is then that open's to keep
    const refNow = useRef(fileRef);
    refNow.current = fileRef;
    // the working copy as the read finds it: compared, not a reason to read again (the tab rereads on its own)
    const modifiedNow = useRef(modified);
    modifiedNow.current = modified;
    // what to show of the base read: the commit's change while the working copy still matches HEAD, the diff against
    // HEAD once it is edited again, and no diff at all when nothing differs (an undone edit): one with every line
    // folded away reads as broken
    const shown = orig.kind === "text" ? shownDiff(orig, modified, base) : null;
    // a new file is drawn as "replace line 1 with everything": its markers and bands say nothing, as on the Diff
    // surface ([data-diff-new-file] in tailwindsetup.css)
    const newFile = shown?.kind === "diff" && isNewFile(shown.before, shown.after);
    const numberChars = shown?.kind === "diff" ? lineNumberChars(shown.before, shown.after) : 3;
    const options = useMemo(
        () => ({
            ...OPTIONS,
            ...(newFile ? { renderIndicators: false } : {}),
            lineNumbersMinChars: numberChars,
            wordWrap: wrap ? ("on" as const) : ("off" as const),
        }),
        [wrap, newFile, numberChars]
    );
    useEffect(() => {
        let live = true;
        setOrig({ kind: "loading" });
        fireAndForget(async () => {
            const next = await loadDiffBase({ cwd, rel, base, end, modified: modifiedNow.current });
            if (live) {
                setOrig(next);
            }
        });
        return () => {
            live = false;
        };
    }, [cwd, rel, base, end, reread]);

    if (orig.kind === "loading") {
        return null;
    }
    if (orig.kind === "none") {
        return (
            <div className="flex h-full flex-col items-center justify-center gap-2 px-10 text-center">
                <div className="text-[13px] font-semibold text-ink-hi">Cannot show the diff</div>
                <div className="text-[12px] leading-[1.5] text-ink-mid">{orig.message}</div>
            </div>
        );
    }
    if (shown == null || shown.kind === "same") {
        return (
            <div
                data-file-diff-same={abs}
                className="flex h-full flex-col items-center justify-center gap-2 px-10 text-center"
            >
                <div className="text-[13px] font-semibold text-ink-hi">No change since the last commit</div>
                <div className="text-[12px] leading-[1.5] text-ink-mid">
                    The file matches its last commit: Open in Diff shows the commits.
                </div>
            </div>
        );
    }
    const { commit } = shown;
    const markdown = isMarkdownPath(abs);
    return (
        <div
            data-file-diff={abs}
            data-diff-new-file={newFile ? "" : undefined}
            className="flex min-h-0 flex-1 flex-col"
        >
            {commit != null ? (
                // the working copy matches HEAD: this is the change the newest commit made to the file
                <div
                    data-file-diff-commit={commit.hash}
                    title={[commit.hash, commit.subject].join(" · ")}
                    className="flex min-w-0 flex-none items-baseline gap-1.5 border-b border-edge-faint px-3 py-1.5 text-[11.5px] text-muted"
                >
                    <span className="flex-none">Committed in</span>
                    <span className="flex-none font-mono text-ink-mid">{commit.hash.slice(0, 9)}</span>
                    <span className="min-w-0 truncate">{commit.subject}</span>
                </div>
            ) : null}
            {/* a column only for the rendered diff, whose scroller fills it: Monaco's h-full box keeps its block parent */}
            <div className={cn("min-h-0 flex-1", markdown && "flex flex-col")}>
                {markdown ? (
                    <FileTabMdDiff fileRef={fileRef} abs={abs} before={shown.before} after={shown.after} />
                ) : (
                    <Suspense fallback={null}>
                        <MonacoDiffViewer
                            key={abs}
                            // "filediff/" keeps these models apart from the Diff surface's and the Code surface's
                            path={`filediff/${abs}`}
                            original={shown.before}
                            modified={shown.after}
                            language={languageForPath(abs)}
                            options={options}
                            onMount={(diff) => {
                                // back where the reader left it, once the diff is computed too: its folded regions and
                                // removed lines change the height under the first restore
                                const ed = diff.getModifiedEditor();
                                if (editorRef != null) {
                                    editorRef.current = ed;
                                }
                                // a line when the Source was scrolled after the Diff: the Diff's own pixels differ from the
                                // Source's by its removed lines and folds. ed's text is the working copy, so its line
                                // numbers are the file's
                                const start = startPlace(fileRef, "diff");
                                const restore = () => {
                                    if (start?.kind === "top") {
                                        ed.setScrollTop(start.top);
                                    } else if (start?.kind === "line") {
                                        ed.setScrollTop(ed.getTopForLineNumber(start.line));
                                    }
                                };
                                restore();
                                const computed = diff.onDidUpdateDiff(() => {
                                    computed.dispose();
                                    restore();
                                });
                                const scrolled = ed.onDidScrollChange((e) => {
                                    // a hidden editor lays out at no height and clamps to the top: not the reader's place
                                    if (e.scrollTopChanged && ed.getLayoutInfo().height > 0) {
                                        saveScroll(refNow.current, "diff", e.scrollTop);
                                        // no visible range yet (not laid out) saves nothing: a line 1 would send the
                                        // Source to the top
                                        const first = ed.getVisibleRanges()[0];
                                        if (first != null) {
                                            saveTopLine(refNow.current, "diff", first.startLineNumber);
                                        }
                                    }
                                });
                                return () => {
                                    computed.dispose();
                                    scrolled.dispose();
                                    if (editorRef?.current === ed) {
                                        editorRef.current = null;
                                    }
                                };
                            }}
                        />
                    </Suspense>
                )}
            </div>
        </div>
    );
}
