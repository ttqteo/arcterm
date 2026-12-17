// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// One block per machine of the person's on the tailnet, at the end of the Agent list (canvas peer-rail-block). Drawn
// like a work block, but apart from the list's rows: its agents are no focus target, no drag source and take no digit,
// since they have no terminal here. It starts folded and reads its machine only when opened and on its refresh
// (peerblockstore.ts); a row opens the agent's page in the centre (peerpane.tsx).

import { MOTION, springFoldHeight } from "@/app/element/motiontokens";
import { usePartMotion } from "@/app/element/springbatch";
import { ContextMenuModel } from "@/app/store/contextmenu";
import { cn } from "@/util/util";
import { useAtomValue } from "jotai";
import { ChevronDown, RotateCw, WifiOff } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect } from "react";
import { centerModeAtom } from "./agentcenter";
import type { AgentsViewModel } from "./agents";
import { BlockDivider, CONVERSATION_META, RuntimeGlyph, SleepGlyph, Slot, type DividerBlock } from "./agenttree";
import type { ShownState } from "./bgactivity";
import {
    machineShort,
    peerAgentMeta,
    peerAgentName,
    peerBlockList,
    peerCountsLine,
    peerInProject,
    peerProjects,
    peerStateCounts,
    peerStateWord,
    readAgoLine,
    shownMachines,
} from "./peerblock";
import {
    loadPeerMachines,
    peerHiddenAtom,
    peerListAtom,
    peerMachinesAtom,
    peerOpenAtom,
    peerProjectAtom,
    peerSelAtom,
    peerShowAllAtom,
    readPeerList,
    setPeerProject,
    showPeerAgent,
    togglePeerBlock,
    togglePeerShowAll,
} from "./peerblockstore";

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
    const all = useAtomValue(peerShowAllAtom).has(machine);
    const list = useAtomValue(peerListAtom(machine));
    const now = useAtomValue(model.nowAtom);
    const bodyMotion = usePartMotion(springFoldHeight);
    const moreMotion = usePartMotion(springFoldHeight);
    const project = useAtomValue(peerProjectAtom)[machine] ?? "";
    const read = list.readAt > 0;
    const { shown, elsewhere } = peerInProject(list.agents, project);
    const block: DividerBlock = {
        key: `*peer:${machine}`,
        label: machineShort(machine),
        // folded, the state dots say how many: the total would only repeat their sum
        count: open && read && list.err === "" ? shown.length : -1,
        source: "machine",
        folded: !open,
    };
    // folded, the divider keeps what the last read saw (the state dots, or "offline"); nothing before the first
    const note = read && list.err !== "" ? "offline" : undefined;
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
            <PeerStateDots machine={machine} agents={shown} ago={ago} />
        ) : null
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
    const view = peerBlockList(shown, false);
    const rest = peerBlockList(shown, true).asleep.slice(view.asleep.length);
    return (
        <div data-peer-block={machine}>
            <BlockDivider
                block={block}
                renaming={false}
                onToggle={() => togglePeerBlock(machine)}
                note={note}
                trailing={trailing}
                labelTitle={machine}
                labelTail={labelTail}
            />
            <AnimatePresence initial={false}>
                {open ? (
                    <motion.div key="body" {...bodyMotion}>
                        {list.reading && !read ? (
                            <div role="status" className="py-[6px] pl-[30px] pr-[10px] text-[12px] text-muted">
                                Reading {machine}…
                            </div>
                        ) : list.err !== "" ? (
                            <Unreachable machine={machine} reading={list.reading} />
                        ) : read && list.agents.length === 0 ? (
                            <div className="py-[6px] pl-[30px] pr-[10px] text-[12px] text-muted">
                                No agents on {machine}
                            </div>
                        ) : read && shown.length === 0 ? (
                            <>
                                <div className="py-[6px] pl-[30px] pr-[10px] text-[12px] text-muted">
                                    No agents in {project} on {machine}
                                </div>
                                <PeerElsewhere machine={machine} count={elsewhere} />
                            </>
                        ) : (
                            <>
                                {[...view.awake, ...view.asleep].map((a) => (
                                    <PeerRow
                                        key={a.tabid}
                                        model={model}
                                        machine={machine}
                                        agent={a}
                                        now={now}
                                        narrowed={project !== ""}
                                    />
                                ))}
                                <AnimatePresence initial={false}>
                                    {all && rest.length > 0 ? (
                                        <motion.div key="more" {...moreMotion}>
                                            {rest.map((a) => (
                                                <PeerRow
                                                    key={a.tabid}
                                                    model={model}
                                                    machine={machine}
                                                    agent={a}
                                                    now={now}
                                                    narrowed={project !== ""}
                                                />
                                            ))}
                                        </motion.div>
                                    ) : null}
                                </AnimatePresence>
                                {rest.length > 0 ? (
                                    <button
                                        type="button"
                                        data-peer-more={machine}
                                        aria-expanded={all}
                                        onClick={() => togglePeerShowAll(machine)}
                                        className="flex w-full cursor-pointer items-center gap-[9px] rounded-[6px] px-[10px] py-[5px] text-left text-[12px] text-muted outline-none hover:bg-surface-hover hover:text-secondary focus-visible:ring-1 focus-visible:ring-accent"
                                    >
                                        <Slot>
                                            <ChevronDown
                                                size={11}
                                                strokeWidth={2}
                                                aria-hidden
                                                className={cn(
                                                    "transition-transform duration-[140ms] motion-reduce:transition-none",
                                                    all && "rotate-180"
                                                )}
                                            />
                                        </Slot>
                                        {all ? "Show fewer" : `Show ${rest.length} more asleep`}
                                    </button>
                                ) : null}
                                {elsewhere > 0 ? <PeerElsewhere machine={machine} count={elsewhere} /> : null}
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

// Under a block narrowed to one project: how many of the machine's agents it leaves out. A click shows them all again.
function PeerElsewhere({ machine, count }: { machine: string; count: number }) {
    return (
        <button
            type="button"
            data-peer-elsewhere={machine}
            title={`Show every project on ${machine}`}
            onClick={() => setPeerProject(machine, "")}
            className="flex w-full cursor-pointer items-center gap-[6px] rounded-[6px] px-[10px] py-[5px] text-left text-[11.5px] tabular-nums text-ink-mid outline-none transition-colors duration-[140ms] hover:bg-surface-hover hover:text-secondary focus-visible:ring-1 focus-visible:ring-accent motion-reduce:transition-none"
        >
            <span className="min-w-0 truncate">
                {count} in other {count === 1 ? "project" : "projects"}
            </span>
        </button>
    );
}

// the machine did not answer: the agents it listed before are not drawn, since a stale row would look live
function Unreachable({ machine, reading }: { machine: string; reading: boolean }) {
    return (
        <div data-peer-unreachable={machine} className="flex flex-col gap-[6px] px-[10px] py-[8px]">
            <div className="flex items-center gap-[9px] text-[12px] text-secondary">
                <Slot>
                    <WifiOff size={12} strokeWidth={1.8} aria-hidden className="text-muted" />
                </Slot>
                <span className="min-w-0 truncate">Cannot reach {machine}</span>
            </div>
            <div className="pl-[23px] text-[11px] leading-[1.5] text-muted">Asleep, off, or off the tailnet.</div>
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

function PeerRow({
    model,
    machine,
    agent,
    now,
    narrowed,
}: {
    model: AgentsViewModel;
    machine: string;
    agent: AgentInfo;
    now: number;
    // the block shows one project: the row leaves it out of its meta line
    narrowed: boolean;
}) {
    const center = useAtomValue(centerModeAtom);
    const sel = useAtomValue(peerSelAtom);
    const selected = center === "peer" && sel?.machine === machine && sel.tab === agent.tabid;
    const asleep = agent.state === "sleeping";
    const name = peerAgentName(agent);
    const open = () => showPeerAgent(model, machine, agent);
    return (
        <div
            data-peer-agent={agent.tabid}
            data-peer-agent-open={selected ? "" : undefined}
            role="button"
            tabIndex={0}
            aria-pressed={selected}
            title={`${name} · on ${machine}`}
            onClick={open}
            onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    open();
                }
            }}
            className={cn(
                "relative flex min-w-0 cursor-pointer flex-col rounded-[6px] px-[10px] py-[6px] outline-none transition-colors duration-[140ms] focus-visible:ring-1 focus-visible:ring-accent",
                selected ? "bg-surface-selected" : "hover:bg-surface-hover"
            )}
        >
            <div className="flex min-w-0 items-center gap-[9px]">
                <Slot>
                    {asleep ? (
                        <SleepGlyph id={agent.tabid} runtime={agent.harness} />
                    ) : (
                        <RuntimeGlyph runtime={agent.harness} state={agent.state as ShownState} />
                    )}
                </Slot>
                <span
                    className={cn(
                        "min-w-0 flex-1 truncate text-[12px]",
                        selected ? "text-ink-hi" : asleep ? "text-muted" : "text-secondary"
                    )}
                >
                    {name}
                </span>
            </div>
            <div className={cn(CONVERSATION_META, "mt-[3px] pl-[23px]")}>
                <span className={cn("flex-none", STATE_TEXT[agent.state] ?? "text-muted")}>
                    {peerStateWord(agent.state)}
                </span>
                <span className="min-w-0 truncate">{peerAgentMeta(agent, now, !narrowed)}</span>
            </div>
        </div>
    );
}
