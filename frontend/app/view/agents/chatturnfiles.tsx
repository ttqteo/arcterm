// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The card under a finished turn's answer in Chat: a row for every file the turn's edits changed (chatsteps.ts turnFiles),
// with its name, its folder muted and its own +N −N. A row opens that file in the rail, in a tab of its own on its Diff
// against the last commit. A card of many files shows the first ones (turnfilecard.ts) over a last row: "N more files",
// which opens the rest on the spring, the turn's summed counts, and Open Diff, the Diff on the agent's working tree. With
// nothing to open files in (an ended session's transcript) the rows are plain text and Open Diff is left out. The Diff shows
// the working tree now, the card's numbers are the turn's. It was a light line for a day (2026-12-16-chat-calm-work-design.md
// section 6): what a turn made is its output, and the line was easy to miss.

import { springReveal } from "@/app/element/motiontokens";
import { cn } from "@/util/util";
import { ChevronDown, ChevronRight, Code, File } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { fileWhere, type TurnFile } from "./chatsteps";
import { turnFileCard } from "./turnfilecard";

// what reads as prose rather than code gets the plain file icon
const DOC_FILE = /\.(?:md|mdx|markdown|txt|rst|adoc|tex)$/i;

const ROW = "flex w-full min-w-0 items-center gap-2 px-3 py-[9px] text-left text-[13px]";
const RULE = "border-t border-edge-mid";

function Counts({ adds, dels, ...data }: { adds: number; dels: number; [data: `data-${string}`]: string | number }) {
    return (
        <span {...data} className="ml-auto inline-flex shrink-0 gap-1 pl-2 tabular-nums">
            <span className="text-success">+{adds}</span>
            {dels > 0 ? <span className="text-error">−{dels}</span> : null}
        </span>
    );
}

function FileRow({
    file,
    cwd,
    ruled,
    onOpen,
}: {
    file: TurnFile;
    cwd: string | null | undefined;
    // a line over it: every row but the card's first
    ruled: boolean;
    onOpen?: (path: string) => void;
}) {
    const { name, folder } = fileWhere(file.path, cwd);
    const Icon = DOC_FILE.test(name) ? File : Code;
    const body = (
        <>
            <Icon size={14} strokeWidth={2} aria-hidden className="shrink-0 text-muted" />
            <span data-chat-turn-file-name title={file.path} className="min-w-0 shrink truncate text-primary">
                {name}
            </span>
            {folder !== "" ? (
                <span data-chat-turn-file-folder className="min-w-0 shrink-[2] truncate text-muted">
                    {folder}
                </span>
            ) : null}
            <Counts data-chat-turn-files-counts="" adds={file.adds} dels={file.dels} />
        </>
    );
    const className = cn(ROW, ruled && RULE);
    // a row that opens something when there is somewhere to open it, else the same row as plain text
    return onOpen == null ? (
        <div data-chat-turn-file={file.path} className={className}>
            {body}
        </div>
    ) : (
        <button
            type="button"
            data-chat-turn-file={file.path}
            onClick={() => onOpen(file.path)}
            className={cn(className, "cursor-pointer hover:bg-surface")}
        >
            {body}
        </button>
    );
}

export function ChatTurnFiles({
    files,
    cwd,
    onOpen,
}: {
    files: TurnFile[];
    // the agent's working directory, which a row's folder is said relative to
    cwd?: string | null;
    // opens a file in the rail, or the Diff on the whole working tree with none; left out where there is nowhere to open
    onOpen?: (path?: string) => void;
}) {
    const [open, setOpen] = useState(false);
    if (files.length === 0) {
        return null;
    }
    const card = turnFileCard(files);
    const Chevron = open ? ChevronDown : ChevronRight;
    return (
        <div
            data-chat-turn-files={files.length}
            className="flex min-w-0 flex-col overflow-clip rounded-[10px] border border-edge-mid"
        >
            {card.shown.map((file, i) => (
                <FileRow key={file.path} file={file} cwd={cwd} ruled={i > 0} onOpen={onOpen} />
            ))}
            {card.folded.length > 0 ? (
                <>
                    <AnimatePresence initial={false}>
                        {open ? (
                            <motion.div
                                key="rest"
                                data-chat-turn-files-rest
                                variants={springReveal}
                                initial="initial"
                                animate="animate"
                                exit="exit"
                                className="overflow-clip"
                            >
                                {card.folded.map((file) => (
                                    <FileRow key={file.path} file={file} cwd={cwd} ruled onOpen={onOpen} />
                                ))}
                            </motion.div>
                        ) : null}
                    </AnimatePresence>
                    <div className={cn(ROW, RULE, "gap-3 text-muted")}>
                        <button
                            type="button"
                            data-chat-turn-files-toggle
                            aria-expanded={open}
                            onClick={() => setOpen((v) => !v)}
                            className="flex shrink-0 cursor-pointer items-center gap-2 hover:text-secondary"
                        >
                            <Chevron size={14} strokeWidth={2} aria-hidden />
                            {open ? "Show fewer" : `${card.folded.length} more files`}
                        </button>
                        {onOpen != null ? (
                            <button
                                type="button"
                                data-chat-turn-files-all
                                onClick={() => onOpen()}
                                className="shrink-0 cursor-pointer hover:text-secondary"
                            >
                                Open Diff
                            </button>
                        ) : null}
                        <Counts data-chat-turn-files-total="" adds={card.adds} dels={card.dels} />
                    </div>
                </>
            ) : null}
        </div>
    );
}
