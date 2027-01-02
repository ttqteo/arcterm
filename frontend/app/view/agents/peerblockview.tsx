// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// One block per machine of the person's on the tailnet, at the end of the Agent list (canvas peer-rail-block). Drawn
// like a work block, but apart from the list's rows: its agents are no focus target, no drag source and take no digit,
// since they have no terminal here. It starts folded. A machine that sends its changes keeps its block up to date by
// itself; one on an older build is read only when the block is opened and on its refresh
// (peerblockstore.ts); a row opens the agent's page in the centre (peerpane.tsx).

import { MOTION, springFoldHeight } from "@/app/element/motiontokens";
import { usePartMotion } from "@/app/element/springbatch";
import { ContextMenuModel } from "@/app/store/contextmenu";
import { cn } from "@/util/util";
import { useAtomValue } from "jotai";
import {
    Bookmark,
    BookmarkCheck,
    CheckCheck,
    ChevronDown,
    Copy,
    Folder,
    FolderOpen,
    Hash,
    Moon,
    Pencil,
    Pin,
    PinOff,
    Plus,
    RotateCw,
    Sun,
    TriangleAlert,
    WifiOff,
    X,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect } from "react";
import { centerModeAtom } from "./agentcenter";
import type { AgentsViewModel } from "./agents";
import { formatAgeShort } from "./agentsviewmodel";
import {
    BlockDivider,
    CLOSE_OFF_RIBBON,
    CONVERSATION_META,
    DraftWord,
    Guides,
    justClearedLater,
    LaterMark,
    levelPad,
    PinMark,
    RowCloseButton,
    RuntimeGlyph,
    SleepGlyph,
    Slot,
    toastLaterCleared,
    type DividerBlock,
} from "./agenttree";
import type { ShownState } from "./bgactivity";
import { draftAgentIdsAtom } from "./draftmarks";
import { laterTitle } from "./latermodel";
import { closePeer, laterPeer, pinPeer, renamePeer, sleepPeer, wakePeer } from "./peeracts";
import {
    machineShort,
    peerAgentMeta,
    peerAgentName,
    peerBoxId,
    peerCanSleep,
    peerCountsLine,
    peerInProject,
    peerMarksOffered,
    peerProjects,
    peerReadProblem,
    peerRowNote,
    peerStateCounts,
    peerStateWord,
    readAgoLine,
    shownMachines,
} from "./peerblock";
import {
    loadPeerMachines,
    markPeerRead,
    peerFoldedAtom,
    peerHiddenAtom,
    peerListAtom,
    peerMachinesAtom,
    peerOpenAtom,
    peerProjectAtom,
    peerSelAtom,
    peerShowAllAtom,
    peerUnreadAtom,
    readPeerList,
    setPeerProject,
    showPeerAgent,
    togglePeerBlock,
    togglePeerFolder,
    togglePeerShowAll,
} from "./peerblockstore";
import { PeerStart } from "./peerstart";
import { closePeerStart, openPeerStart, peerStartAtom } from "./peerstartstore";
import { peerFoldKeeps, peerTreeRows } from "./peertree";
import { agentsKept } from "./railblocks";
import { RenameBox, startRowRename } from "./rowrename";
import { renamingRowAtom } from "./rowrenameatom";
import { unreadLabel, unreadTotal } from "./unreadagents";

/** The blocks of the person's other machines, less the ones switched off in the Sidebar panel; none while the peer port is
 *  off or no machine has answered on it. */
export function PeerBlocks({ model }: { model: AgentsViewModel }) {
    const machines = useAtomValue(peerMachinesAtom);
    const hidden = useAtomValue(peerHiddenAtom);
    useEffect(() => loadPeerMachines(), []);
    if (machines == null || machines.length === 0) {
        return null;
    }
    return (
        <>
            {shownMachines(machines, hidden).map((m) => (
                <PeerBlock key={m} model={model} machine={m} />
            ))}
        </>
    );
}

// a state's dot on a folded divider: asleep is hollow, as it is faint everywhere else
const STATE_DOT: Record<string, string> = {
    asking: "bg-warning",
    working: "bg-working",
    idle: "bg-muted",
    sleeping: "border border-ink-faint",
};

/** A folded divider's states, a dot and a number each in the state's colour (asking first), from the last read; the
 *  words and the read's age are its tooltip. It fades in as the divider's other folded marks do. */
function PeerStateDots({ machine, agents, ago }: { machine: string; agents: readonly AgentInfo[]; ago: string }) {
    const counts = peerStateCounts(agents);
    if (counts.length === 0) {
        return null;
    }
    const words = `${peerCountsLine(agents)} · ${ago}`;
    return (
        <motion.span
            data-peer-states={machine}
            role="img"
            aria-label={words}
            title={words}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: { duration: MOTION.durMicro, ease: MOTION.easeFluid } }}
            className="flex flex-none items-center gap-[7px] text-[11px] tabular-nums"
        >
            {counts.map((c) => (
                <span
                    key={c.state}
                    data-peer-state={c.state}
                    className={cn("flex items-center gap-[3px]", STATE_TEXT[c.state] ?? "text-muted")}
                >
                    <span aria-hidden className={cn("h-[6px] w-[6px] flex-none rounded-full", STATE_DOT[c.state])} />
                    {c.n}
                </span>
            ))}
        </motion.span>
    );
}

const STATE_TEXT: Record<string, string> = {
    asking: "text-warning",
    working: "text-working",
    idle: "text-muted",
    sleeping: "text-ink-faint",
};

function PeerBlock({ model, machine }: { model: AgentsViewModel; machine: string }) {
    const open = useAtomValue(peerOpenAtom).has(machine);
    const list = useAtomValue(peerListAtom(machine));
    const now = useAtomValue(model.nowAtom);
    const bodyMotion = usePartMotion(springFoldHeight);
    const project = useAtomValue(peerProjectAtom)[machine] ?? "";
    const starting = useAtomValue(peerStartAtom(machine)) != null;
    const read = list.readAt > 0;
    const unreadOf = useAtomValue(peerUnreadAtom(machine));
    const unread = unreadTotal(
        unreadOf,
        list.agents.map((a) => a.tabid)
    );
    const { shown, elsewhere } = peerInProject(list.agents, project);
    // the divider counts every project's unread turns, so those of the ones left out show where those are counted
    const unreadElsewhere =
        unread -
        unreadTotal(
            unreadOf,
            shown.map((a) => a.tabid)
        );
    const block: DividerBlock = {
        key: `*peer:${machine}`,
        label: machineShort(machine),
        // folded, the state dots say how many: the total would only repeat their sum
        count: open && read && list.err === "" ? shown.length : -1,
        source: "machine",
        folded: !open,
    };
    // folded, the divider keeps what the last read saw (the state dots, or "offline"); nothing before the first
    const note = read && list.err !== "" ? (peerReadProblem(list.err) != null ? "not read" : "offline") : undefined;
    // the project is the second step of the divider's path: drawn once the machine was read (its menu lists what the
    // read saw), or before it when a project is picked, so the narrowing always shows
    const pickable = project !== "" || (read && list.err === "");
    const labelTail = !pickable ? null : (
        <>
            <span aria-hidden className="flex-none text-[11px] text-ink-faint">
                /
            </span>
            <ProjectPicker machine={machine} project={project} agents={list.agents} />
        </>
    );
    const ago = readAgoLine(list.readAt, now);
    // the read's age is the refresh's tooltip, not a word on the divider: the rail is too narrow for both and the path
    const trailing = !open ? (
        read && list.err === "" ? (
            <>
                <PeerStateDots machine={machine} agents={shown} ago={ago} />
                <UnreadBadge n={unread} />
            </>
        ) : null
    ) : list.live ? (
        <button
            type="button"
            data-peer-new={machine}
            aria-label={`New agent on ${machine}`}
            aria-expanded={starting}
            title={`New agent on ${machine}`}
            onClick={() => (starting ? closePeerStart(machine) : void openPeerStart(machine))}
            className="-my-[2px] -mr-[4px] flex h-[20px] w-[20px] flex-none cursor-pointer items-center justify-center rounded-[4px] text-muted outline-none hover:bg-surface-hover hover:text-secondary focus-visible:ring-1 focus-visible:ring-accent"
        >
            <Plus size={13} strokeWidth={2} aria-hidden />
        </button>
    ) : (
        <button
            type="button"
            data-peer-refresh={machine}
            data-peer-reading={list.reading ? "" : undefined}
            aria-label={list.reading ? `Reading ${machine}'s agents` : `Read ${machine}'s agents again`}
            title={list.reading ? "Reading…" : read ? `${ago[0].toUpperCase()}${ago.slice(1)}. Read again` : "Read"}
            disabled={list.reading}
            onClick={() => void readPeerList(machine)}
            className="-my-[2px] -mr-[4px] flex h-[20px] w-[20px] flex-none cursor-pointer items-center justify-center rounded-[4px] text-muted outline-none hover:bg-surface-hover hover:text-secondary focus-visible:ring-1 focus-visible:ring-accent disabled:cursor-default disabled:hover:bg-transparent"
        >
            <RotateCw
                size={11}
                strokeWidth={2}
                aria-hidden
                className={cn(list.reading && "animate-spin motion-reduce:animate-none")}
            />
        </button>
    );
    return (
        <div data-peer-block={machine}>
            <BlockDivider
                block={block}
                renaming={false}
                onToggle={() => togglePeerBlock(machine)}
                note={note}
                trailing={trailing}
                // folded, its dots are the one sign of an agent asking there
                spot={!open && shown.some((a) => a.state === "asking") ? undefined : "tree"}
                labelTitle={machine}
                labelTail={labelTail}
            />
            <AnimatePresence initial={false}>
                {open ? (
                    <motion.div key="body" {...bodyMotion}>
                        <PeerStart model={model} machine={machine} />
                        {list.reading && !read ? (
                            <div
                                role="status"
                                data-spot="tree"
                                className="py-[6px] pl-[30px] pr-[10px] text-[12px] text-muted"
                            >
                                Reading {machine}…
                            </div>
                        ) : list.err !== "" ? (
                            <Unreachable machine={machine} err={list.err} reading={list.reading} />
                        ) : read && list.agents.length === 0 ? (
                            <div data-spot="tree" className="py-[6px] pl-[30px] pr-[10px] text-[12px] text-muted">
                                No agents on {machine}
                            </div>
                        ) : read && shown.length === 0 ? (
                            <>
                                <div data-spot="tree" className="py-[6px] pl-[30px] pr-[10px] text-[12px] text-muted">
                                    No agents in {project} on {machine}
                                </div>
                                <PeerElsewhere machine={machine} count={elsewhere} unread={unreadElsewhere} />
                            </>
                        ) : (
                            <>
                                <PeerTree model={model} machine={machine} agents={shown} narrowed={project !== ""} />
                                {elsewhere > 0 ? (
                                    <PeerElsewhere machine={machine} count={elsewhere} unread={unreadElsewhere} />
                                ) : null}
                            </>
                        )}
                    </motion.div>
                ) : null}
            </AnimatePresence>
        </div>
    );
}

// The divider's project picker: which of the machine's projects the block shows, apart from the app bar's filter, which
// narrows this machine's agents only (kept per machine, peerProjectAtom). Its menu lists the projects the last read saw,
// the ones with agents awake first; a project picked before and gone from the list stays in it, with no agents.
function ProjectPicker({ machine, project, agents }: { machine: string; project: string; agents: AgentInfo[] }) {
    const open = (e: React.MouseEvent) => {
        const projects = peerProjects(agents);
        if (project !== "" && !projects.some((p) => p.name === project)) {
            projects.push({ name: project, count: 0, awake: 0 });
        }
        const items: ContextMenuItem[] = [
            {
                label: "Every project",
                type: "checkbox",
                checked: project === "",
                sublabel: String(agents.length),
                click: () => setPeerProject(machine, ""),
                attrs: { "data-peer-project-item": "" },
            },
            { type: "separator" },
            ...projects.map(
                (p): ContextMenuItem => ({
                    label: p.name,
                    type: "checkbox",
                    checked: p.name === project,
                    sublabel: p.awake > 0 ? `${p.awake} awake · ${p.count}` : String(p.count),
                    click: () => setPeerProject(machine, p.name),
                    attrs: { "data-peer-project-item": p.name },
                })
            ),
        ];
        ContextMenuModel.getInstance().showContextMenu(items, e);
    };
    return (
        <button
            type="button"
            data-peer-project={machine}
            aria-haspopup="menu"
            title={
                project ? `Showing ${project} on ${machine}: pick another project` : `Show one project of ${machine}`
            }
            onClick={open}
            className={cn(
                "-mx-[3px] -my-[2px] flex h-[20px] min-w-0 cursor-pointer items-center gap-[2px] rounded-[4px] px-[3px] text-[11px] outline-none hover:bg-surface-hover focus-visible:ring-1 focus-visible:ring-accent",
                project ? "font-medium text-secondary" : "text-muted hover:text-secondary"
            )}
        >
            <span className="min-w-0 truncate">{project || "all"}</span>
            <ChevronDown size={10} strokeWidth={2} aria-hidden className="flex-none text-muted" />
        </button>
    );
}

// Under a block narrowed to one project: how many of the machine's agents it leaves out, and their unread turns. A click
// shows them all again.
function PeerElsewhere({ machine, count, unread }: { machine: string; count: number; unread: number }) {
    return (
        <button
            type="button"
            data-peer-elsewhere={machine}
            data-spot="tree"
            title={`Show every project on ${machine}`}
            onClick={() => setPeerProject(machine, "")}
            className="flex w-full cursor-pointer items-center gap-[6px] rounded-[6px] px-[10px] py-[5px] text-left text-[11.5px] tabular-nums text-ink-mid outline-none transition-colors duration-[140ms] hover:bg-surface-hover hover:text-secondary focus-visible:ring-1 focus-visible:ring-accent motion-reduce:transition-none"
        >
            <span className="min-w-0 flex-1 truncate">
                {count} in other {count === 1 ? "project" : "projects"}
            </span>
            <UnreadBadge n={unread} />
        </button>
    );
}

// the machine did not answer: the agents it listed before are not drawn, since a stale row would look live
function Unreachable({ machine, err, reading }: { machine: string; err: string; reading: boolean }) {
    const problem = peerReadProblem(err);
    const Icon = problem == null ? WifiOff : TriangleAlert;
    return (
        <div data-peer-unreachable={machine} data-spot="tree" className="flex flex-col gap-[6px] px-[10px] py-[8px]">
            <div className="flex items-center gap-[9px] text-[12px] text-secondary">
                <Slot>
                    <Icon size={12} strokeWidth={1.8} aria-hidden className="text-muted" />
                </Slot>
                <span className="min-w-0 truncate">
                    {problem == null ? `Cannot reach ${machine}` : `Could not read ${machine}`}
                </span>
            </div>
            <div className="break-words pl-[23px] text-[11px] leading-[1.5] text-muted">
                {problem ?? "Asleep, off, or off the tailnet."}
            </div>
            <button
                type="button"
                disabled={reading}
                onClick={() => void readPeerList(machine)}
                className="ml-[23px] h-[24px] self-start rounded-[6px] border border-edge-mid bg-surface-raised px-[10px] text-[11px] text-muted outline-none hover:border-edge-strong hover:bg-surface-hover focus-visible:ring-1 focus-visible:ring-accent disabled:cursor-default disabled:opacity-60"
            >
                {reading ? "Trying…" : "Try again"}
            </button>
        </div>
    );
}

// The machine's agents as this machine's are drawn: a folder per project (none when the block shows one project), and under
// each agent the ones that belong to it, a level in (peertree.ts).
function PeerTree({
    model,
    machine,
    agents,
    narrowed,
}: {
    model: AgentsViewModel;
    machine: string;
    agents: readonly AgentInfo[];
    narrowed: boolean;
}) {
    const prefix = `${machine}/`;
    const showAll = useAtomValue(peerShowAllAtom);
    const folded = useAtomValue(peerFoldedAtom);
    const mine = new Set([...showAll].filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length)));
    const unread = useAtomValue(peerUnreadAtom(machine));
    const center = useAtomValue(centerModeAtom);
    const sel = useAtomValue(peerSelAtom);
    const kept = agentsKept(center === "peer" && sel?.machine === machine ? sel.tab : null, unread);
    const rows = peerTreeRows(agents, mine, kept);
    let shut = false;
    return (
        <>
            {rows.map((r) => {
                if (r.kind === "folder") {
                    const open = !folded.includes(prefix + r.project);
                    shut = !narrowed && !open;
                    return narrowed ? null : (
                        <PeerFolder
                            key={`f-${r.project}`}
                            project={r.project}
                            count={r.count}
                            open={open}
                            onToggle={() => togglePeerFolder(machine, r.project)}
                        />
                    );
                }
                if (r.kind === "agent") {
                    // a folded folder keeps drawn what this machine's do: one asking, working, unread, open or pinned
                    return shut && !peerFoldKeeps(r, kept) ? null : (
                        <PeerRow key={r.agent.tabid} model={model} machine={machine} agent={r.agent} depth={r.depth} />
                    );
                }
                return shut ? null : (
                    <button
                        key={`m-${r.project}`}
                        type="button"
                        data-peer-more={prefix + r.project}
                        data-spot="tree"
                        aria-expanded={r.open}
                        onClick={() => togglePeerShowAll(prefix + r.project)}
                        className="flex w-full cursor-pointer items-center gap-[9px] rounded-[6px] px-[10px] py-[5px] text-left text-[12px] text-muted outline-none hover:bg-surface-hover hover:text-secondary focus-visible:ring-1 focus-visible:ring-accent"
                    >
                        <Slot>
                            <ChevronDown size={11} strokeWidth={2} aria-hidden className={cn(r.open && "rotate-180")} />
                        </Slot>
                        {r.open ? "Show fewer" : `Show ${r.count} more asleep`}
                    </button>
                );
            })}
        </>
    );
}

// a project's folder in a machine's block, shaped as this machine's folder rows are (agenttree.tsx FolderRow)
function PeerFolder({
    project,
    count,
    open,
    onToggle,
}: {
    project: string;
    count: number;
    open: boolean;
    onToggle: () => void;
}) {
    const Icon = open ? FolderOpen : Folder;
    return (
        <button
            type="button"
            data-peer-folder={project}
            data-spot="tree"
            aria-expanded={open}
            title={project}
            onClick={onToggle}
            className="mt-[5px] flex w-full cursor-pointer items-center gap-[6px] rounded-[6px] px-[10px] py-[3px] text-left outline-none hover:bg-surface-hover focus-visible:ring-1 focus-visible:ring-accent"
        >
            <Icon size={10} strokeWidth={2} aria-hidden className="flex-none text-ink-faint" />
            <span className="min-w-[40px] truncate text-[11px] font-medium text-secondary">{project}</span>
            {open ? null : <span className="flex-none text-[11px] tabular-nums text-ink-faint">{count}</span>}
            <span aria-hidden className="h-px min-w-[8px] flex-1 bg-border" />
        </button>
    );
}

// how many finished turns are not read yet, as an agent's row on this machine counts them
function UnreadBadge({ n }: { n: number }) {
    if (n === 0) {
        return null;
    }
    return (
        <span
            data-peer-unread={n}
            aria-label={`${n} finished ${n === 1 ? "turn" : "turns"} not read yet`}
            className="flex h-[15px] min-w-[15px] flex-none items-center justify-center rounded-full bg-unread px-1 text-[9.5px] font-bold tabular-nums text-background"
        >
            {unreadLabel(n)}
        </span>
    );
}

function PeerRow({
    model,
    machine,
    agent,
    depth,
}: {
    model: AgentsViewModel;
    machine: string;
    agent: AgentInfo;
    depth: number;
}) {
    const center = useAtomValue(centerModeAtom);
    const live = useAtomValue(peerListAtom(machine)).live === true;
    const sel = useAtomValue(peerSelAtom);
    const unread = useAtomValue(peerUnreadAtom(machine)).get(agent.tabid) ?? 0;
    const selected = center === "peer" && sel?.machine === machine && sel.tab === agent.tabid;
    const boxId = peerBoxId(machine, agent.tabid);
    const drafted = useAtomValue(draftAgentIdsAtom).has(boxId);
    const asleep = agent.state === "sleeping";
    const asking = agent.state === "asking";
    const name = peerAgentName(agent);
    const note = peerRowNote(agent);
    const pinned = !!agent.pinnedts;
    const laterAt = agent.laterts;
    const offered = peerMarksOffered(agent);
    // the press that cleared the ribbon is not one on the row
    const open = () => {
        if (!justClearedLater()) {
            showPeerAgent(model, machine, agent);
        }
    };
    const clearLater = async () => {
        if (await laterPeer(machine, agent, false)) {
            toastLaterCleared(name, () => void laterPeer(machine, agent, true, laterAt));
        }
    };
    const renameKey = `${machine}:${agent.tabid}`;
    const renaming = useAtomValue(renamingRowAtom) === renameKey;
    // the row menu of this machine's agents, less what needs their terminal or transcript here
    const menu = (e: React.MouseEvent) =>
        ContextMenuModel.getInstance().showContextMenu(
            [
                ...(live
                    ? [{ label: "Rename", icon: <Pencil size={15} />, click: () => startRowRename(renameKey) }]
                    : []),
                ...(live && offered.pin
                    ? [
                          {
                              label: pinned ? "Unpin" : "Pin to top",
                              icon: pinned ? <PinOff size={15} /> : <Pin size={15} />,
                              click: () => void pinPeer(machine, agent, !pinned),
                          },
                      ]
                    : []),
                ...(live && offered.later
                    ? [
                          laterAt
                              ? {
                                    label: "Done (clear later)",
                                    icon: <BookmarkCheck size={15} />,
                                    click: () => void laterPeer(machine, agent, false),
                                }
                              : {
                                    label: "Mark for later",
                                    icon: <Bookmark size={15} />,
                                    click: () => void laterPeer(machine, agent, true),
                                },
                      ]
                    : []),
                ...(unread > 0
                    ? [
                          {
                              label: "Mark as read",
                              icon: <CheckCheck size={15} />,
                              click: () => markPeerRead(machine, agent.tabid),
                          },
                      ]
                    : []),
                ...(live
                    ? [
                          {
                              label: agent.project ? `New agent in ${agent.project}…` : "New agent…",
                              icon: <Plus size={15} />,
                              click: () => void openPeerStart(machine, agent.project),
                          },
                      ]
                    : []),
                { type: "separator" },
                ...(live && asleep
                    ? [{ label: "Wake", icon: <Sun size={15} />, click: () => void wakePeer(machine, agent) }]
                    : []),
                ...(live && peerCanSleep(agent)
                    ? [{ label: "Sleep", icon: <Moon size={15} />, click: () => void sleepPeer(machine, agent) }]
                    : []),
                {
                    label: "Copy name",
                    icon: <Copy size={15} />,
                    click: () => void navigator.clipboard.writeText(name),
                },
                {
                    label: "Copy id",
                    icon: <Hash size={15} />,
                    click: () => void navigator.clipboard.writeText(`${machine}:${agent.tabid}`),
                },
                ...(live
                    ? [
                          { type: "separator" } as const,
                          { label: "Close", icon: <X size={15} />, click: () => closePeer(machine, agent) },
                      ]
                    : []),
            ],
            e
        );
    return (
        <div
            data-peer-agent={agent.tabid}
            data-spot={asking ? undefined : "tree"}
            data-peer-agent-open={selected ? "" : undefined}
            data-peer-depth={depth}
            role="button"
            tabIndex={0}
            aria-pressed={selected}
            title={`${name} · ${peerStateWord(agent.state)} · ${peerAgentMeta(agent, Date.now())} · on ${machine}`}
            onClick={open}
            onContextMenu={menu}
            onKeyDown={(e) => {
                // a key pressed on the row's own × or ribbon is that button's
                if (renaming || e.target !== e.currentTarget) {
                    return;
                }
                if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    open();
                }
            }}
            style={depth > 0 ? { paddingLeft: levelPad(depth) } : undefined}
            className={cn(
                "group/agentrow relative flex min-w-0 cursor-pointer flex-col rounded-[6px] px-[10px] py-[8px] outline-none transition-colors duration-[140ms] focus-visible:ring-1 focus-visible:ring-accent",
                selected ? "bg-surface-selected" : "hover:bg-surface-hover"
            )}
        >
            <Guides depth={depth} />
            <div className="flex min-w-0 items-center gap-[9px]">
                <Slot>
                    {asleep ? (
                        <SleepGlyph id={agent.tabid} runtime={agent.harness} />
                    ) : (
                        <RuntimeGlyph runtime={agent.harness} state={agent.state as ShownState} />
                    )}
                </Slot>
                {renaming ? (
                    <RenameBox tabId={renameKey} shown={name} save={(next) => void renamePeer(machine, agent, next)} />
                ) : (
                    // the name's box holds an asleep agent's ×, which takes its room from the name alone
                    <span className="flex min-w-0 flex-1">
                        <span
                            className={cn(
                                "min-w-0 flex-1 truncate text-[13px]",
                                unread > 0 && "font-semibold",
                                selected || unread > 0 ? "text-primary" : asleep ? "text-ink-faint" : "text-secondary"
                            )}
                        >
                            {name}
                        </span>
                        {live && asleep ? (
                            <RowCloseButton
                                data-peer-close={agent.tabid}
                                title={`Close this sleeping agent on ${machine}`}
                                name={name}
                                className={laterAt ? CLOSE_OFF_RIBBON : undefined}
                                onClose={() => closePeer(machine, agent)}
                            />
                        ) : null}
                    </span>
                )}
                {pinned ? <PinMark /> : null}
                {laterAt ? (
                    <LaterMark
                        title={laterTitle(laterAt, Date.now(), formatAgeShort)}
                        name={name}
                        onClear={() => void clearLater()}
                    />
                ) : null}
                <UnreadBadge n={unread} />
            </div>
            {asking || drafted || note !== "" ? (
                <div className={cn(CONVERSATION_META, "mt-[3px] pl-[23px]")}>
                    {drafted ? <DraftWord id={boxId} /> : null}
                    {asking ? <span className="flex-none text-warning">{peerStateWord(agent.state)}</span> : null}
                    <span className="min-w-0 truncate">{note}</span>
                </div>
            ) : null}
        </div>
    );
}
