// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The light line under a finished turn's answer in Chat: "Changed filetabdiff.tsx, chatsteps.ts +24 −9 ›", every file the
// turn's edits changed (chatsteps.ts turnFiles) named by its basename while the names fit, then "and N more", and the turn's
// +N −N summed over every file. A name opens that file in the rail, in a tab of its own on its Diff against the last commit.
// The `›` (two files or more) and "N more" open the full list on the spring: a row each, as the old card had them, with its
// folder muted and its own counts, and See all, which opens the Diff on the agent's working tree. With nothing to open files
// in (an ended session's transcript) the names and rows are plain text and See all is left out. The Diff shows the working
// tree now, the line's numbers are the turn's. No border and no box: it is a muted line, as the turn's folded work line above
// it (workedline.tsx). Which names fit is turnfileline.ts.

import { springReveal } from "@/app/element/motiontokens";
import { cn } from "@/util/util";
import { ChevronDown, ChevronRight, Code, File } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { Fragment, useState } from "react";
import { fileWhere, type TurnFile } from "./chatsteps";
import { turnFileLine } from "./turnfileline";

// what reads as prose rather than code gets the plain file icon
const DOC_FILE = /\.(?:md|mdx|markdown|txt|rst|adoc|tex)$/i;

const ROW = "flex min-w-0 items-center gap-2 rounded-[6px] px-2 py-[7px] text-left text-[13px]";

function Counts({
    adds,
    dels,
    className,
    ...data
}: {
    adds: number;
    dels: number;
    className?: string;
    [data: `data-${string}`]: string | undefined;
}) {
    return (
        <span {...data} className={cn("inline-flex shrink-0 gap-1 tabular-nums", className)}>
            <span className="text-success">+{adds}</span>
            {dels > 0 ? <span className="text-error">−{dels}</span> : null}
        </span>
    );
}

// a row that opens something when there is somewhere to open it, else the same row as plain text
function Row({
    onOpen,
    className,
    children,
    ...data
}: {
    onOpen?: () => void;
    className?: string;
    children: React.ReactNode;
    [data: `data-${string}`]: string | undefined;
}) {
    if (onOpen == null) {
        return (
            <div {...data} className={cn(ROW, className)}>
                {children}
            </div>
        );
    }
    return (
        <button
            type="button"
            {...data}
            onClick={onOpen}
            className={cn(ROW, "w-full cursor-pointer hover:bg-surface", className)}
        >
            {children}
        </button>
    );
}

function FileRow({ file, cwd, onOpen }: { file: TurnFile; cwd: string | null | undefined; onOpen?: () => void }) {
    const { name, folder } = fileWhere(file.path, cwd);
    const Icon = DOC_FILE.test(name) ? File : Code;
    return (
        <Row data-chat-turn-file={file.path} onOpen={onOpen}>
            <Icon size={14} strokeWidth={2} aria-hidden className="shrink-0 text-muted" />
            <span data-chat-turn-file-name title={file.path} className="min-w-0 shrink truncate text-primary">
                {name}
            </span>
            {folder !== "" ? (
                <span data-chat-turn-file-folder className="min-w-0 shrink-[2] truncate text-muted">
                    {folder}
                </span>
            ) : null}
            <Counts data-chat-turn-files-counts="" adds={file.adds} dels={file.dels} className="ml-auto pl-2" />
        </Row>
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
    const line = turnFileLine(files);
    const opener = (path?: string) => (onOpen != null ? () => onOpen(path) : undefined);
    // one file has nothing more to list: its name is on the line
    const listed = files.length > 1;
    const Chevron = open ? ChevronDown : ChevronRight;
    return (
        <div data-chat-turn-files={files.length} className="flex flex-col">
            <div className="flex min-w-0 max-w-full items-center gap-1.5 py-[2px] text-[13.5px] text-muted">
                <span className="shrink-0">Changed</span>
                <span className="min-w-0 truncate">
                    {line.named.map((file, i) => {
                        const { name } = fileWhere(file.path, cwd);
                        return (
                            <Fragment key={file.path}>
                                {i > 0 ? ", " : null}
                                {onOpen != null ? (
                                    <button
                                        type="button"
                                        data-chat-turn-files-name={file.path}
                                        title={file.path}
                                        onClick={() => onOpen(file.path)}
                                        className="cursor-pointer text-secondary hover:text-primary"
                                    >
                                        {name}
                                    </button>
                                ) : (
                                    <span
                                        data-chat-turn-files-name={file.path}
                                        title={file.path}
                                        className="text-secondary"
                                    >
                                        {name}
                                    </span>
                                )}
                            </Fragment>
                        );
                    })}
                </span>
                {line.more > 0 ? (
                    <>
                        <span aria-hidden className="shrink-0">
                            and
                        </span>
                        <button
                            type="button"
                            data-chat-turn-files-more
                            onClick={() => setOpen(true)}
                            className="shrink-0 cursor-pointer text-secondary hover:text-primary"
                        >
                            {line.more} more
                        </button>
                    </>
                ) : null}
                <Counts data-chat-turn-files-total="" adds={line.adds} dels={line.dels} />
                {listed ? (
                    <button
                        type="button"
                        data-chat-turn-files-toggle
                        aria-expanded={open}
                        aria-label={open ? "Hide the changed files" : "Show the changed files"}
                        onClick={() => setOpen((v) => !v)}
                        className="flex shrink-0 cursor-pointer text-muted hover:text-secondary"
                    >
                        <Chevron size={13} strokeWidth={2} aria-hidden />
                    </button>
                ) : null}
            </div>
            <AnimatePresence initial={false}>
                {listed && open ? (
                    <motion.div
                        key="list"
                        data-chat-turn-files-list
                        variants={springReveal}
                        initial="initial"
                        animate="animate"
                        exit="exit"
                        className="overflow-clip"
                    >
                        <div className="mt-1 flex flex-col">
                            {files.map((file) => (
                                <FileRow key={file.path} file={file} cwd={cwd} onOpen={opener(file.path)} />
                            ))}
                            {onOpen != null ? (
                                <Row data-chat-turn-files-all="" onOpen={opener()}>
                                    <span className="text-secondary">See all</span>
                                    <Counts
                                        data-chat-turn-files-counts=""
                                        adds={line.adds}
                                        dels={line.dels}
                                        className="ml-auto pl-2"
                                    />
                                </Row>
                            ) : null}
                        </div>
                    </motion.div>
                ) : null}
            </AnimatePresence>
        </div>
    );
}
