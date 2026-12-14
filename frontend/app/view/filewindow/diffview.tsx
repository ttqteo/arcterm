// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The file window's Diff. This is its interface with the page (filewindowapp.tsx) and a placeholder for the view
// itself: it names the base it will read and says the diff is not drawn yet. The line diff replaces the body and keeps
// these props.

export type DiffViewProps = {
    abs: string;
    cwd: string; // the folder `rel` is relative to
    rel: string;
    base: string; // "" is HEAD
    end?: string; // the commit the change ends at; absent, the working copy
    modified: string; // the working copy's text, "" for a file deleted from the working tree
    reread?: number; // changes when the base is to be read again
    wrap: boolean;
};

export function DiffView({ abs, base, end }: DiffViewProps) {
    const against = base === "" ? "HEAD" : base;
    return (
        <div
            data-md-doc
            data-line-diff={abs}
            tabIndex={-1}
            className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 overflow-auto bg-surface-code px-10 text-center outline-none"
        >
            <div className="text-[13px] font-semibold text-ink-hi">Diff against {against}</div>
            <div className="text-[12px] leading-[1.5] text-ink-mid">
                {end != null ? `The change ends at ${end}. ` : ""}The line diff is not drawn yet.
            </div>
        </div>
    );
}
