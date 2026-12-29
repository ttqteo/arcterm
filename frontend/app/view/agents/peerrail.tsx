// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The rail of another machine's agent, beside its page (peerpane.tsx): Changes, what the agent changed as hunks, and
// Files, its folder's tree and one file at a time. Read-only: the files are on that machine (peerrailstore.ts).

import { CollapsibleRail } from "@/app/element/collapsiblerail";
import { FileIcon } from "@/app/element/fileicon";
import { globalStore } from "@/app/store/jotaiStore";
import { visibleRows } from "@/app/view/code/codetree";
import { cn } from "@/util/util";
import { useAtom, useAtomValue } from "jotai";
import {
    ChevronLeft,
    ChevronRight,
    ChevronsDownUp,
    ChevronsUpDown,
    FileDiff,
    FileText,
    FolderTree,
    RotateCw,
} from "lucide-react";
import { useEffect, useMemo, useState, type KeyboardEvent, type ReactNode } from "react";
import { fileTotals } from "./agentrailmodel";
import { RailResizeGrip, useWideWidth } from "./agentrailpanel";
import { DIFF_NOTES, DiffHunks } from "./diffhunks";
import { formatSize } from "./filetabload";
import { statusColor } from "./gitstatus";
import { highlightCode, langOfPath } from "./highlight";
import { MarkdownMessage } from "./markdownmessage";
import {
    openPeerFile,
    peerChangesAtom,
    peerChangesOpenAtom,
    peerFileAtom,
    peerFilePathAtom,
    peerRailId,
    peerRailOpenAtom,
    peerRailTabAtom,
    peerTreeAtom,
    peerTreeOpenAtom,
    readPeerChanges,
    readPeerFile,
    readPeerTree,
    type PeerFile,
    type PeerRailTab,
    type PeerRead,
} from "./peerrailstore";
import {
    anyFileOpen,
    capChangesGroups,
    CHANGES_DRAW_MAX,
    changesGroups,
    isFileOpen,
    toggleAll,
    toggleFile,
    type ChangesFile,
} from "./railchangesmodel";

const TABS: { id: PeerRailTab; label: string; Icon: typeof FileDiff }[] = [
    { id: "changes", label: "Changes", Icon: FileDiff },
    { id: "files", label: "Files", Icon: FolderTree },
];

// a file's first lines, drawn before the person asks for the rest
const FILE_LINES = 2000;

const ICON_BTN =
    "inline-flex h-[26px] w-[26px] flex-none cursor-pointer items-center justify-center rounded-[7px] text-ink-mid outline-none hover:bg-surface-hover hover:text-ink-hi focus-visible:ring-1 focus-visible:ring-accent disabled:cursor-default disabled:opacity-60";

export function PeerRail({
    machine,
    agent,
    shown,
    offline,
}: {
    machine: string;
    agent: AgentInfo;
    // the Agent surface is on screen: it stays mounted under the others, and reads nothing there
    shown: boolean;
    offline: boolean;
}) {
    const id = peerRailId(machine, agent.tabid);
    const [open, setOpen] = useAtom(peerRailOpenAtom);
    const [tab, setTab] = useAtom(peerRailTabAtom);
    const path = useAtomValue(peerFilePathAtom(id));
    const changed = useAtomValue(peerChangesAtom(id)).data?.files.length ?? 0;
    const { width, max } = useWideWidth("wide");
    const read = (force: boolean) => {
        if (tab === "changes") {
            void readPeerChanges(machine, agent, force);
        } else if (path != null) {
            void readPeerFile(machine, agent, path, force);
        } else {
            void readPeerTree(machine, agent, force);
        }
    };
    useEffect(() => {
        if (open && shown && !offline) {
            read(false);
        }
    }, [open, shown, offline, tab, path, machine, agent.tabid, agent.state, agent.sleptat]);
    const pick = (next: PeerRailTab) => {
        setTab(next);
        setOpen(true);
    };
    const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") {
            return;
        }
        e.preventDefault();
        e.stopPropagation();
        const next = tab === "changes" ? "files" : "changes";
        setTab(next);
        e.currentTarget.querySelector<HTMLElement>(`[data-peer-rail-tab="${next}"]`)?.focus();
    };
    const refresh = () => read(true);
    return (
        <CollapsibleRail
            openAtom={peerRailOpenAtom}
            ariaLabel="Agent details"
            sections={[]}
            strip={{ content: <ChevronLeft size={16} aria-hidden />, title: "Expand" }}
            stripTabs={TABS.map(({ id: key, label, Icon }) => ({
                key,
                icon: <Icon size={16} strokeWidth={1.8} aria-hidden />,
                ariaLabel: label,
                onClick: () => pick(key),
            }))}
            width={width}
            edge={<RailResizeGrip tab="wide" width={width} max={max} />}
            tabs={
                <div
                    role="tablist"
                    aria-label="Agent panel"
                    data-owns-keys
                    onKeyDown={onKeyDown}
                    className="flex h-11 items-center gap-[2px]"
                >
                    {TABS.map(({ id: key, label, Icon }) => (
                        <button
                            key={key}
                            type="button"
                            role="tab"
                            data-peer-rail-tab={key}
                            aria-selected={tab === key}
                            tabIndex={tab === key ? 0 : -1}
                            aria-label={label}
                            title={label}
                            onClick={() => pick(key)}
                            className={cn(
                                "flex h-[28px] min-w-[32px] cursor-pointer items-center justify-center gap-[5px] rounded-full px-[8px] outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent",
                                tab === key
                                    ? "bg-surface-selected text-primary"
                                    : "text-muted hover:bg-surface-hover hover:text-secondary"
                            )}
                        >
                            <Icon size={16} strokeWidth={1.8} aria-hidden />
                            {key === "changes" && changed > 0 ? (
                                <span className="text-[11px] font-medium tabular-nums">{changed}</span>
                            ) : null}
                        </button>
                    ))}
                </div>
            }
            body={
                <div data-peer-rail={tab} className="flex min-h-0 flex-1 flex-col">
                    {tab === "changes" ? (
                        <ChangesTab id={id} machine={machine} offline={offline} onRefresh={refresh} />
                    ) : path != null ? (
                        <FileView
                            key={path}
                            id={id}
                            path={path}
                            machine={machine}
                            offline={offline}
                            onRefresh={refresh}
                        />
                    ) : (
                        <TreeTab id={id} machine={machine} offline={offline} onRefresh={refresh} />
                    )}
                </div>
            }
        />
    );
}

type TabProps = { id: string; machine: string; offline: boolean; onRefresh: () => void };

// the row over a tab's content: what it holds, then its buttons
function Bar({
    children,
    buttons,
    reading,
    offline,
    onRefresh,
}: {
    children: ReactNode;
    buttons?: ReactNode;
    reading: boolean;
    offline: boolean;
    onRefresh: () => void;
}) {
    return (
        <div className="flex h-[36px] flex-none items-center gap-[4px] pl-[14px] pr-[8px] text-[11.5px] tabular-nums">
            <div className="flex min-w-0 flex-1 items-center gap-[8px] whitespace-nowrap">{children}</div>
            {buttons}
            <button
                type="button"
                data-peer-rail-refresh
                disabled={reading || offline}
                onClick={onRefresh}
                aria-label="Refresh"
                title="Refresh"
                className={ICON_BTN}
            >
                <RotateCw size={13} aria-hidden className={cn(reading && "animate-spin motion-reduce:animate-none")} />
            </button>
        </div>
    );
}

// what stands in for a tab's content, or over it: a read on its way with nothing to show yet, or one that failed
function ReadNote({ read, machine, offline }: { read: PeerRead<unknown>; machine: string; offline: boolean }) {
    if (read.err !== "") {
        return (
            <div role="alert" data-peer-rail-err className="px-[14px] py-[8px] text-[12px] leading-[1.5] text-error">
                {read.err}
            </div>
        );
    }
    if (read.data != null) {
        return null;
    }
    return <Note>{offline ? `${machine} is offline.` : <span role="status">Reading from {machine}…</span>}</Note>;
}

function Note({ children }: { children: ReactNode }) {
    return <div className="px-[14px] py-[8px] text-[12px] leading-[1.5] text-muted">{children}</div>;
}

function ChangesTab({ id, machine, offline, onRefresh }: TabProps) {
    const read = useAtomValue(peerChangesAtom(id));
    const [openState, setOpenState] = useAtom(peerChangesOpenAtom(id));
    const data = read.data;
    const { groups, hidden } = useMemo(
        () =>
            capChangesGroups(
                data == null
                    ? []
                    : changesGroups(data.files, data.patch, { truncated: data.truncated, ignoreWs: false }),
                CHANGES_DRAW_MAX
            ),
        [data]
    );
    const listed = useMemo(() => groups.flatMap((g) => g.files.map((f) => f.change.path)), [groups]);
    const anyOpen = anyFileOpen(openState, listed);
    const totals = fileTotals(data?.files ?? []);
    const allLabel = anyOpen ? "Collapse all" : "Expand all";
    return (
        <>
            <Bar
                reading={read.reading}
                offline={offline}
                onRefresh={onRefresh}
                buttons={
                    listed.length > 0 ? (
                        <button
                            type="button"
                            onClick={() => setOpenState(toggleAll(openState, listed))}
                            aria-label={allLabel}
                            title={allLabel}
                            className={ICON_BTN}
                        >
                            {anyOpen ? (
                                <ChevronsDownUp size={13} aria-hidden />
                            ) : (
                                <ChevronsUpDown size={13} aria-hidden />
                            )}
                        </button>
                    ) : null
                }
            >
                {data != null && data.files.length > 0 ? (
                    <>
                        <span className="text-ink-hi">{totals.count}</span>
                        <span className="text-diff-added">+{totals.adds}</span>
                        <span className="text-diff-removed">−{totals.dels}</span>
                    </>
                ) : null}
                {data?.branch ? (
                    <span title={data.branch} className="min-w-0 truncate text-muted">
                        {data.branch}
                    </span>
                ) : null}
            </Bar>
            <div className="min-h-0 flex-1 overflow-y-auto px-[10px] pb-[24px]">
                <ReadNote read={read} machine={machine} offline={offline} />
                {data == null ? null : !data.isRepo ? (
                    <Note>Its folder is not a git repository.</Note>
                ) : data.files.length === 0 ? (
                    <Note>It has changed no files.</Note>
                ) : null}
                {groups.map((g) => (
                    <div key={g.dir} data-peer-changes-group={g.dir}>
                        {g.dir !== "" ? (
                            <div title={g.dir} className="truncate px-[4px] pb-[6px] pt-[6px] text-[11.5px] text-muted">
                                {g.dir}/
                            </div>
                        ) : null}
                        {g.files.map((f) => (
                            <ChangedFile
                                key={f.change.path}
                                f={f}
                                open={isFileOpen(openState, f.change.path)}
                                onToggle={() => setOpenState(toggleFile(openState, f.change.path))}
                                onOpen={() => openPeerFile(id, f.change.path)}
                            />
                        ))}
                    </div>
                ))}
                {hidden > 0 ? (
                    <Note>
                        {hidden} more {hidden === 1 ? "file" : "files"} not shown.
                    </Note>
                ) : null}
            </div>
        </>
    );
}

function ChangedFile({
    f,
    open,
    onToggle,
    onOpen,
}: {
    f: ChangesFile;
    open: boolean;
    onToggle: () => void;
    onOpen: () => void;
}) {
    const { adds, dels, status, path } = f.change;
    return (
        <div data-peer-change={path} className="mb-[6px] overflow-clip rounded-[8px] border border-border">
            <div className="sticky top-0 z-[2] flex h-[34px] items-center gap-[4px] bg-surface pr-[6px]">
                <button
                    type="button"
                    onClick={onToggle}
                    aria-expanded={open}
                    title={path}
                    className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-[8px] px-[10px] text-left tabular-nums outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-accent"
                >
                    <ChevronRight size={12} aria-hidden className={cn("flex-none text-muted", open && "rotate-90")} />
                    <span className={cn("w-[10px] flex-none text-[11px] font-bold", statusColor(f.letter))}>
                        {f.letter}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold text-ink-hi">{f.name}</span>
                    <span className={cn("flex-none text-[11px]", adds > 0 ? "text-diff-added" : "text-muted")}>
                        +{adds}
                    </span>
                    <span className={cn("flex-none text-[11px]", dels > 0 ? "text-diff-removed" : "text-muted")}>
                        −{dels}
                    </span>
                </button>
                {status !== "D" ? (
                    <button
                        type="button"
                        data-peer-change-open
                        onClick={onOpen}
                        aria-label={`Open ${f.name}`}
                        title="Open the file"
                        className={ICON_BTN}
                    >
                        <FileText size={13} aria-hidden />
                    </button>
                ) : null}
            </div>
            {!open ? null : f.body === "hunks" ? (
                <div className="@container border-t border-edge-faint bg-surface-code py-[4px]">
                    <DiffHunks path={path} hunks={f.hunks} />
                </div>
            ) : (
                <div className="border-t border-edge-faint bg-surface-code px-[13px] py-[8px] font-mono text-[11.5px] text-muted">
                    {f.body === "loading" ? "…" : DIFF_NOTES[f.body]}
                </div>
            )}
        </div>
    );
}

function TreeTab({ id, machine, offline, onRefresh }: TabProps) {
    const read = useAtomValue(peerTreeAtom(id));
    const [expanded, setExpanded] = useAtom(peerTreeOpenAtom(id));
    const rows = useMemo(() => visibleRows(read.data?.tree ?? [], expanded), [read.data, expanded]);
    const toggle = (path: string) => {
        const next = new Set(expanded);
        if (!next.delete(path)) {
            next.add(path);
        }
        setExpanded(next);
    };
    // the rows are buttons: the arrows move the focus between them, and ← → fold and open a folder
    const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
        const at = rows.findIndex((r) => r.path === (e.target as HTMLElement).dataset.peerFile);
        if (at < 0 || !["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) {
            return;
        }
        e.preventDefault();
        e.stopPropagation();
        if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            const all = e.currentTarget.querySelectorAll<HTMLElement>("[data-peer-file]");
            all[at + (e.key === "ArrowDown" ? 1 : -1)]?.focus();
        } else if (rows[at].kind === "dir" && rows[at].expanded === (e.key === "ArrowLeft")) {
            toggle(rows[at].path);
        }
    };
    return (
        <>
            <Bar reading={read.reading} offline={offline} onRefresh={onRefresh}>
                {read.data != null ? (
                    <span className="text-muted">
                        {read.data.truncated ? `First ${read.data.count} files` : `${read.data.count} files`}
                    </span>
                ) : null}
            </Bar>
            <div className="min-h-0 flex-1 overflow-y-auto px-[6px] pb-[24px]">
                <ReadNote read={read} machine={machine} offline={offline} />
                {read.data?.count === 0 ? <Note>Its folder has no files.</Note> : null}
                <div role="tree" aria-label="Files" data-owns-keys onKeyDown={onKeyDown}>
                    {rows.map((r) => (
                        <button
                            key={r.path}
                            type="button"
                            role="treeitem"
                            data-peer-file={r.path}
                            aria-level={r.depth + 1}
                            aria-expanded={r.kind === "dir" ? r.expanded : undefined}
                            title={r.path}
                            onClick={() => (r.kind === "dir" ? toggle(r.path) : openPeerFile(id, r.path))}
                            style={{ paddingLeft: 8 + r.depth * 14 }}
                            className="flex h-[26px] w-full cursor-pointer items-center gap-[6px] rounded-[6px] pr-[8px] text-left text-[12.5px] text-secondary outline-none hover:bg-surface-hover focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-accent"
                        >
                            <span className="flex w-[13px] flex-none justify-center">
                                {r.kind === "dir" ? (
                                    <ChevronRight
                                        size={12}
                                        aria-hidden
                                        className={cn("text-muted", r.expanded && "rotate-90")}
                                    />
                                ) : null}
                            </span>
                            <FileIcon path={r.path} dir={r.kind === "dir"} expanded={r.kind === "dir" && r.expanded} />
                            <span className="min-w-0 truncate">{r.name}</span>
                        </button>
                    ))}
                </div>
            </div>
        </>
    );
}

function FileView({ id, path, machine, offline, onRefresh }: TabProps & { path: string }) {
    const slot = useAtomValue(peerFileAtom(id));
    // the slot may still hold the file open before this one
    const read = slot.key.startsWith(`${path}\0`) ? slot : { key: "", data: null, err: "", reading: true };
    return (
        <>
            <Bar reading={read.reading} offline={offline} onRefresh={onRefresh}>
                <button
                    type="button"
                    data-peer-file-back
                    onClick={() => globalStore.set(peerFilePathAtom(id), null)}
                    aria-label="Back to the files"
                    title="Back to the files"
                    className={cn(ICON_BTN, "-ml-[8px]")}
                >
                    <ChevronLeft size={14} aria-hidden />
                </button>
                <span title={path} className="min-w-0 truncate text-[12px] text-ink-hi">
                    {path}
                </span>
            </Bar>
            <div data-peer-file-view={path} className="min-h-0 flex-1 overflow-auto border-t border-edge-faint">
                <ReadNote read={read} machine={machine} offline={offline} />
                {read.data != null ? <FileContent path={path} file={read.data} /> : null}
            </div>
        </>
    );
}

function FileContent({ path, file }: { path: string; file: PeerFile }) {
    const [whole, setWhole] = useState(false);
    const text = file.kind === "text" ? file.text : "";
    const lang = langOfPath(path);
    const prose = lang === "md" || lang === "markdown";
    const lines = useMemo(() => {
        const all = text.replace(/\n$/, "").split("\n");
        return { all: all.length, shown: prose ? "" : (whole ? all : all.slice(0, FILE_LINES)).join("\n") };
    }, [text, whole, prose]);
    const tokens = useMemo(() => (prose ? [] : highlightCode(lines.shown, lang)), [lines.shown, lang, prose]);
    if (file.kind !== "text") {
        return (
            <Note>
                {file.kind === "missing"
                    ? "The file is not there any more."
                    : file.kind === "binary"
                      ? `Binary file, ${formatSize(file.size)}`
                      : `Too large to show here, ${formatSize(file.size)}`}
            </Note>
        );
    }
    if (prose) {
        return <MarkdownMessage text={text} diagrams className="px-[14px] py-[12px] text-[13px] text-primary" />;
    }
    return (
        <div className="w-max min-w-full bg-surface-code py-[8px] font-mono text-[12px] leading-[19px]">
            {tokens.map((line, i) => (
                <div key={i} className="flex whitespace-pre pr-[14px]">
                    <span
                        aria-hidden
                        className="w-[48px] flex-none select-none pr-[12px] text-right tabular-nums text-ink-faint"
                    >
                        {i + 1}
                    </span>
                    <span>
                        {line.map((t, k) => (
                            <span key={k} className={t.cls}>
                                {t.t}
                            </span>
                        ))}
                    </span>
                </div>
            ))}
            {tokens.length < lines.all ? (
                <button
                    type="button"
                    onClick={() => setWhole(true)}
                    className="mx-[14px] mt-[8px] cursor-pointer font-sans text-[12px] font-semibold text-accent-soft hover:underline"
                >
                    Show {lines.all - tokens.length} more lines
                </button>
            ) : null}
        </div>
    );
}
