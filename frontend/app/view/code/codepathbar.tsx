// frontend/app/view/code/codepathbar.tsx
// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Which file you are looking at, as a breadcrumb whose file name copies its absolute path (fileheader.tsx, shared with the
// Agent panel's File tab); a folder crumb shows that folder in Files. Wrap, Blame and Pin are rows of the ⋯ menu, which
// shows each one's state and key. Handing lines to an agent is the Diff surface's line review, not a control here.
//
// Save status stays in SurfaceHeader. Splitting identity from save state is a real cost, but moving
// working controls for tidiness is churn.

import { codeFileWindowTarget, fileWindowMenuItems, openFileWindow } from "@/app/view/filewindow/openfilewindow";
import { isLedgerPath } from "@/app/view/research/ledgerpath";
import { joinRepoPath } from "@/util/paths";
import { fireAndForget } from "@/util/util";
import { useAtom, useAtomValue } from "jotai";
import { Columns2 } from "lucide-react";
import { codeBlameOnAtom, toggleBlame } from "./codeblamestore";
import { resolveViewMode, viewModesFor, type ViewMode } from "./codeclassify";
import { isPinned } from "./codepins";
import { codePinsAtom } from "./codepinsstore";
import { isPreviewable } from "./codepreviewable";
import { closeSide } from "./codeside";
import {
    caretLine,
    codeDiffBaseAtom,
    codeDiffTargetAtom,
    codeDraftsAtom,
    codeFileAtom,
    codePlainAtom,
    codeProjectAtom,
    codeTexPdfAtom,
    codeViewModeAtom,
    draftKey,
    enterDiff,
    NOT_TRACKED,
    openPath,
    refreshTexPdf,
    revealFolder,
    texPdfFor,
    toggleCodePin,
} from "./codestore";
import { showsSourceEditor } from "./codeviewmode";
import { toggleWrap, useWrap } from "./codewrap";
import { FileCrumbs, FileMenuButton, HEAD_ROW, ViewSwitch } from "./fileheader";
import { pathMenuItems } from "./pathmenu";

// The ⋯ menu's first rows: Open in new window and its separator. The row is fileWindowMenuItems's, with its click
// swapped for one that reads the caret's line when pressed: the items are built at render, and the caret moves on
// without one.
function newWindowRows(a: Omit<Parameters<typeof codeFileWindowTarget>[0], "caretLine">): ContextMenuItem[] {
    const [row, ...rest] = fileWindowMenuItems(codeFileWindowTarget({ ...a, caretLine: null }));
    const click = () => void openFileWindow(codeFileWindowTarget({ ...a, caretLine: caretLine() }));
    return [{ ...row, click }, ...rest];
}

// `sideHidden`: the side column's file while the editor area is too narrow to show it; the chip opens it here instead
export function CodePathBar({ sideHidden }: { sideHidden?: string | null }) {
    const project = useAtomValue(codeProjectAtom);
    const file = useAtomValue(codeFileAtom);
    const drafts = useAtomValue(codeDraftsAtom);
    const shownAbs = project != null && file.kind !== "none" ? draftKey(project, file.path) : "";
    const wrap = useWrap(shownAbs);
    const hasPdf = texPdfFor(useAtomValue(codeTexPdfAtom), shownAbs) != null;
    const pins = useAtomValue(codePinsAtom);
    const chosenMode = useAtomValue(codeViewModeAtom);
    const blameOn = useAtomValue(codeBlameOnAtom);
    const plain = useAtomValue(codePlainAtom);
    const diffTarget = useAtomValue(codeDiffTargetAtom);
    const diffBase = useAtomValue(codeDiffBaseAtom);

    if (project == null || file.kind === "none") {
        return null;
    }
    const abs = joinRepoPath(project.path, file.path);
    const dirty = file.kind === "text" && drafts.has(draftKey(project, file.path));
    const previewable = file.kind === "text" ? isPreviewable(file.path, drafts.get(abs)?.text ?? file.text) : true;
    // the blame column draws beside the source editor only, so its row reads checked only while that is up
    const sourceShown = file.kind === "text" && showsSourceEditor(chosenMode, file.path, { hasPdf, previewable });
    // there are no lines to wrap over the ledger
    const ledgerShown =
        isLedgerPath(file.path) && resolveViewMode(file.path, chosenMode, hasPdf, previewable) === "preview";
    const cut = file.path.lastIndexOf("/");
    const pinned = isPinned(pins, project.path, file.path);
    const items: ContextMenuItem[] = [
        ...newWindowRows({
            projectPath: project.path,
            rel: file.path,
            // the view ViewModeToggle shows
            mode: resolveViewMode(file.path, chosenMode, hasPdf, previewable),
            plain,
            diffTarget,
            diffBase,
        }),
        ...pathMenuItems(abs, file.path),
        { type: "separator" },
        ...(file.kind === "text" && !ledgerShown
            ? [
                  {
                      // Alt+Z does the same from anywhere on the surface, the editor included (bindings.ts code:wrap)
                      label: "Wrap long lines",
                      type: "checkbox",
                      checked: wrap,
                      accel: "Alt:z",
                      attrs: { "data-code-wrap": "" },
                      click: () => toggleWrap(abs),
                  } satisfies ContextMenuItem,
              ]
            : []),
        ...(file.kind === "text"
            ? [
                  {
                      // a press in Preview or Diff switches to Source with the column on; a plain directory has no history
                      label: "Blame column",
                      type: "checkbox",
                      checked: blameOn && !plain && sourceShown,
                      enabled: !plain,
                      title: plain ? NOT_TRACKED : undefined,
                      accel: "b",
                      attrs: { "data-code-blame-toggle": "" },
                      click: toggleBlame,
                  } satisfies ContextMenuItem,
              ]
            : []),
        {
            // pinned files list at the top of the Files tab (codetreepane.tsx PinnedFiles)
            label: "Pin to the top of Files",
            type: "checkbox",
            checked: pinned,
            attrs: { "data-code-pin": "" },
            click: () => toggleCodePin(file.path),
        },
    ];

    return (
        <div data-code-path-bar className={HEAD_ROW}>
            <FileCrumbs
                dir={cut < 0 ? "" : file.path.slice(0, cut + 1)}
                name={cut < 0 ? file.path : file.path.slice(cut + 1)}
                abs={abs}
                rel={file.path}
                maxDirs={4}
                dirty={dirty}
                onDir={revealFolder}
                attrs={{ "data-code-path": file.path }}
            />
            {sideHidden != null ? (
                <button
                    type="button"
                    data-code-side-hidden={sideHidden}
                    title="The side column needs a wider window. Click to open its file here."
                    onClick={() => {
                        closeSide();
                        fireAndForget(() => openPath(sideHidden));
                    }}
                    className="flex min-w-0 max-w-[200px] flex-none cursor-pointer items-center gap-1 rounded-[6px] border border-border px-2 py-[3px] text-[11px] text-muted hover:text-primary"
                >
                    <Columns2 size={11} strokeWidth={1.8} className="flex-none" />
                    <span className="truncate">Side: {sideHidden.split("/").pop()}</span>
                </button>
            ) : null}
            {file.kind === "text" ? (
                <ViewModeToggle path={file.path} abs={abs} hasPdf={hasPdf} previewable={previewable} />
            ) : null}
            <FileMenuButton items={items} attrs={{ "data-code-menu": "" }} />
        </div>
    );
}

// Markdown and .tex files render as documents by default; Source is the escape back to the editable view and
// Diff shows the file against HEAD. Preview is for documents only — there is nothing to render for a Go
// file — while Source and Diff are offered for any text file. A .tex file with a built PDF also has PDF,
// which looks the PDF up again when chosen so a build made since opening the file shows.
function ViewModeToggle(p: { path: string; abs: string; hasPdf: boolean; previewable: boolean }) {
    const { path, abs, hasPdf, previewable } = p;
    const [chosen, setMode] = useAtom(codeViewModeAtom);
    const mode = resolveViewMode(path, chosen, hasPdf, previewable);
    const plain = useAtomValue(codePlainAtom);
    const choices = viewModesFor(path, hasPdf, previewable).map((m) => ({
        key: m,
        disabled: plain && m === "diff",
        title: plain && m === "diff" ? NOT_TRACKED : undefined,
        attrs: { "data-code-view-mode": m },
    }));
    return (
        <ViewSwitch
            choices={choices}
            current={mode}
            ledger={isLedgerPath(path)}
            onPick={(m) => {
                if (m === "diff") {
                    enterDiff();
                    return;
                }
                setMode(m as ViewMode);
                if (m === "pdf") {
                    fireAndForget(() => refreshTexPdf(abs));
                }
            }}
        />
    );
}
