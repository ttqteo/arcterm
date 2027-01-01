// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// What a file shows when there is nothing of it to draw: deleted or moved, unreadable, binary, or past the 2 MB the
// panel reads. The Agent panel's File tab (filetab.tsx) and the file window (docs/superpowers/specs/2026-12-14-file-window-design.md)
// both draw it, so it takes what it needs as props and imports nothing of the agents view (agents.tsx, agentsviewmodel.ts,
// agentrailstore.ts): the window's page must not reach them.

import { SkeletonLine } from "@/app/element/skeleton";
import { getApi } from "@/app/store/global";
import { PLATFORM, PlatformMacOS } from "@/util/platformutil";
import { cn } from "@/util/util";
import { canOpenInOsApp, formatSize, type PanelFile } from "./filetabload";

// the button the File tab and its state block share (the tab's Live toggle too)
export const FILE_BTN =
    "flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-[6px] border border-edge-mid bg-transparent px-2 text-[11.5px] font-medium text-secondary hover:border-edge-strong";

/** The `PanelFile` states this block draws: everything a panel cannot show as text, a PDF, an image or an Office
 *  file it draws. */
export type FileState = Exclude<PanelFile, { kind: "loading" | "text" | "pdf" | "image" | "pptx" | "docx" }>;

// what a file view shows while its file is read
export function FileSkeleton() {
    return (
        <div aria-hidden="true" className="flex flex-col gap-2.5 px-3.5 py-3">
            {["w-[46%]", "w-[80%]", "w-[64%]", "w-[72%]", "w-[58%]"].map((w, i) => (
                <SkeletonLine key={i} className={cn("h-[10px]", w)} />
            ))}
        </div>
    );
}

// Open (the OS's default app) and Show in Explorer, for a file arcterm cannot show
export function OsAppButtons({ abs }: { abs: string }) {
    return (
        <>
            <button type="button" data-file-os-open={abs} onClick={() => getApi().openPath(abs)} className={FILE_BTN}>
                Open
            </button>
            <ShowInFolderButton abs={abs} />
        </>
    );
}

export function ShowInFolderButton({ abs }: { abs: string }) {
    return (
        <button type="button" onClick={() => getApi().revealPath(abs)} className={FILE_BTN}>
            {PLATFORM === PlatformMacOS ? "Show in Finder" : "Show in Explorer"}
        </button>
    );
}

// `abs`, `dir`, `name`: the file, and its path as the header names it ("a/b/" and "c.ts").
// `close`: the button reads Close and calls `onClose` instead of Open in Code (`onOpenInCode`), as for a Live log, which
// has no file to open in Code. A missing file is always Close: there is nothing to open. A file the OS opens in its own
// app (a deck, a sheet) gets Open and Show in Explorer in place of that button.
export function FileStateMessage(p: {
    state: FileState;
    abs: string;
    dir: string;
    name: string;
    close: boolean;
    onClose: () => void;
    onOpenInCode: () => void;
}) {
    const { state, abs, dir, name, close, onClose, onOpenInCode } = p;
    // a deck, a sheet or a media file the panel cannot show opens in the OS's default app instead
    const osOpen = (state.kind === "binary" || state.kind === "toolarge") && canOpenInOsApp(abs);
    const msg =
        state.kind === "missing"
            ? { title: "This file no longer exists", body: `${dir}${name} was deleted or moved.`, close: true }
            : state.kind === "error"
              ? { title: "Cannot read this file", body: state.message, close }
              : {
                    title: `${state.kind === "binary" ? "Binary file" : "Large file"}, ${formatSize(state.size)}`,
                    body: osOpen
                        ? "The panel shows text files up to 2 MB, PDFs, images, Word and PowerPoint files. Open it in its own app."
                        : "The panel shows text files up to 2 MB.",
                    close,
                };
    return (
        <div
            data-file-state={state.kind}
            className="flex h-full flex-col items-center justify-center gap-2 px-10 text-center"
        >
            <div className="text-[13px] font-semibold text-ink-hi">{msg.title}</div>
            <div className="text-[12px] leading-[1.5] text-ink-mid">{msg.body}</div>
            <div className="mt-1.5 flex gap-2">
                {osOpen ? (
                    <OsAppButtons abs={abs} />
                ) : (
                    <button type="button" onClick={msg.close ? onClose : onOpenInCode} className={FILE_BTN}>
                        {msg.close ? "Close" : "Open in Code"}
                    </button>
                )}
            </div>
        </div>
    );
}
