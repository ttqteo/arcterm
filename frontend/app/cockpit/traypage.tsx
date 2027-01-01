// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The tray popover's main page, its loading and offline pages, and the parts the subpages share (spec
// 2026-10-15-tray-popover-design.md; boards in .superpowers/design/menu-bar-popover): four tiles for the machine, what is
// urgent on it, the heavy jobs while there are any, and the way into the window. It draws a TraySnapshot and sends
// TrayActs; frontend/tauri/tray.tsx wires both to the cockpit. traysubpages.tsx draws Free up and Clean up.

import { MOTION } from "@/app/element/motiontokens";
import { formatAge } from "@/app/view/agents/agentsviewmodel";
import { cn } from "@/util/util";
import { ChevronLeft, Pause, Settings2 } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { formatElapsed, formatLeft, PACE_CHOICES, PAUSE_CHOICES } from "./jobqueue";
import {
    cpuLoad,
    driveFigures,
    driveName,
    fmtDisk,
    fmtSize,
    jobsWord,
    LEVEL_DOT,
    LEVEL_TEXT,
    levelWord,
    openAsk,
    optionOfKey,
    split,
    swapUsed,
    USAGE_BAR,
    USAGE_TEXT,
} from "./trayformat";
import type { TrayAct, TrayDisk, TrayJob, TrayLevel, TrayPage, TraySnapshot, TrayUsage, TrayWait } from "./traytypes";

export type Send = (act: TrayAct) => void;

export const CARD = "flex min-w-0 flex-col gap-2 rounded border border-edge-mid bg-surface-raised px-3 py-2.5";
const TILE = "flex min-w-0 flex-col gap-2 rounded border border-edge-mid bg-surface-raised p-2.5";
const FACTS = "flex flex-col gap-[3px] text-[11px] text-muted";
export const ROW_BUTTON =
    "h-[22px] flex-none cursor-pointer whitespace-nowrap rounded-[6px] border border-edge-mid px-2 text-[11px] text-secondary hover:border-edge-strong hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
export const OPEN_BUTTON =
    "cursor-pointer rounded px-1 text-[12px] text-muted hover:bg-surface-hover hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const SELECT =
    "h-[22px] cursor-pointer rounded-[7px] border border-border bg-surface px-1 text-[11.5px] text-secondary hover:border-edge-mid focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const FOOT_BUTTON =
    "h-7 cursor-pointer rounded border border-edge-mid bg-surface-raised text-[12px] text-secondary hover:border-edge-strong hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

export function PressureWord({ level, platform }: { level: TrayLevel; platform: TraySnapshot["platform"] }) {
    const word = levelWord(level);
    if (word == null) {
        return null;
    }
    return (
        <span
            data-tray-pressure={level}
            title={
                platform === "win"
                    ? "Windows reads it from the commit charge against the RAM"
                    : "macOS memory pressure, as Activity Monitor reads it"
            }
            className={cn("flex items-center gap-1 text-[11px] font-semibold", LEVEL_TEXT[level])}
        >
            <span className={cn("h-[7px] w-[7px] rounded-full", LEVEL_DOT[level])} />
            {word}
        </span>
    );
}

export function SubHeader({ title, back, right }: { title: string; back: () => void; right?: ReactNode }) {
    return (
        <div className="flex items-center gap-1.5 px-0.5 pt-0.5">
            <button
                type="button"
                aria-label="Back"
                title="Back (Esc)"
                onClick={back}
                className={cn(OPEN_BUTTON, "p-1")}
            >
                <ChevronLeft size={14} className="text-secondary" aria-hidden />
            </button>
            <span className="flex-1 text-[13px] font-semibold text-primary">{title}</span>
            {right}
        </div>
    );
}

const TITLE = "flex-1 text-[12px] font-semibold text-secondary";
const FACT = "text-secondary";
const SLIDE =
    "h-full transition-[width] duration-[140ms] ease-[cubic-bezier(.22,1,.36,1)] motion-reduce:transition-none";

/** arcterm's share of a total, then the rest of what is used. */
function SplitBar({ arc, other, otherTitle }: { arc: number; other: number; otherTitle: string }) {
    return (
        <span className="flex h-1.5 gap-px overflow-hidden rounded-[3px] bg-edge-mid">
            <span title="arcterm and its agents" className={cn(SLIDE, "bg-accent")} style={{ width: `${arc}%` }} />
            <span title={otherTitle} className={cn(SLIDE, "bg-ink-faint")} style={{ width: `${other}%` }} />
        </span>
    );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
    return (
        <span className="flex justify-between gap-2">
            <span className="flex-none">{label}</span>
            {children}
        </span>
    );
}

function FreeOf({ free, total }: { free: string; total: string }) {
    return (
        <span className="whitespace-nowrap text-[12px] text-muted">
            <span className="font-semibold text-primary">{free}</span> free of {total}
        </span>
    );
}

function MemoryTile({ s, onFreeUp }: { s: TraySnapshot; onFreeUp: () => void }) {
    const m = s.machine;
    // what arcterm holds in RAM, not its footprint: a Mac's also counts what was swapped out, and would pass the bar
    const arc = s.consumers?.inRamBytes ?? s.consumers?.arcBytes ?? null;
    const bar = m ? split(m.memTotal, m.memTotal - m.memAvailable, arc ?? 0) : { arc: 0, other: 0 };
    return (
        <div data-tray-card="memory" className={TILE}>
            <div className="flex h-[22px] items-center">
                <span className={TITLE}>Memory</span>
                <button
                    type="button"
                    data-tray-freeup
                    title="See what arcterm holds in memory and stop the heaviest"
                    onClick={onFreeUp}
                    className={ROW_BUTTON}
                >
                    Free up
                </button>
            </div>
            {m ? (
                <FreeOf free={fmtSize(m.memAvailable)} total={fmtSize(m.memTotal)} />
            ) : (
                <span className="text-[12px] text-muted">—</span>
            )}
            <SplitBar arc={bar.arc} other={bar.other} otherTitle="Other apps" />
            <div className={FACTS}>
                <Fact label="Pressure">
                    {m != null && m.pressure !== "unknown" ? (
                        <PressureWord level={m.pressure} platform={s.platform} />
                    ) : (
                        <span className={FACT}>—</span>
                    )}
                </Fact>
                <Fact label="arcterm">
                    <span title="What arcterm and its agents hold in RAM" className={FACT}>
                        {arc != null ? fmtSize(arc) : "—"}
                    </span>
                </Fact>
                <Fact label="Swap">
                    {/* swap is apart from the RAM above: on a full Mac it is what makes everything slow */}
                    <span
                        data-tray-swap
                        title={
                            s.platform === "win"
                                ? "Memory Windows has moved out to its paging file; it is not in the figure above"
                                : "Memory macOS has moved out to disk; it is not in the figure above"
                        }
                        className={FACT}
                    >
                        {m ? swapUsed(m.swapUsed, m.swapTotal) : "—"}
                    </span>
                </Fact>
            </div>
        </div>
    );
}

function DriveRow({ d }: { d: TrayDisk }) {
    const bar = split(d.total, d.total - d.free, d.arcBytes);
    const figures = driveFigures(d);
    return (
        <span data-tray-disk={d.root} className="flex flex-col gap-1">
            <span className="flex justify-between gap-2 whitespace-nowrap text-[11.5px] text-muted">
                <span title={d.name} className="min-w-0 truncate text-secondary">
                    {driveName(d)}
                </span>
                <span className="flex-none">
                    <span className="font-semibold text-primary">{figures.free}</span> of {figures.total} free
                </span>
            </span>
            <SplitBar arc={bar.arc} other={bar.other} otherTitle="Everything else" />
        </span>
    );
}

function StorageTile({ s, onCleanUp }: { s: TraySnapshot; onCleanUp: () => void }) {
    const disks = s.machine?.disks ?? [];
    const one = disks.length === 1 ? disks[0] : null;
    const bar = one ? split(one.total, one.total - one.free, one.arcBytes) : { arc: 0, other: 0 };
    const st = s.storage;
    return (
        <div data-tray-card="storage" className={TILE}>
            <div className="flex h-[22px] items-center">
                <span className={TITLE}>Storage</span>
                <button
                    type="button"
                    data-tray-cleanup
                    title="See what arcterm and its agents leave on disk, and clean it"
                    onClick={onCleanUp}
                    className={ROW_BUTTON}
                >
                    Clean up
                </button>
            </div>
            {one ? (
                <>
                    <FreeOf free={fmtDisk(one.free)} total={fmtDisk(one.total)} />
                    <SplitBar arc={bar.arc} other={bar.other} otherTitle="Everything else" />
                </>
            ) : disks.length === 0 ? (
                <span className="text-[12px] text-muted">—</span>
            ) : (
                disks.map((d) => <DriveRow key={d.root} d={d} />)
            )}
            <div className={FACTS}>
                {one ? (
                    <Fact label="Drive">
                        <span data-tray-disk={one.root} title={one.name} className={cn(FACT, "min-w-0 truncate")}>
                            {one.name}
                        </span>
                    </Fact>
                ) : null}
                {st ? (
                    <>
                        <Fact label="arcterm">
                            <span className={FACT}>{fmtDisk(st.arcBytes)}</span>
                        </Fact>
                        <Fact label="Can be cleaned">
                            <span className={FACT}>{fmtDisk(st.cleanableBytes)}</span>
                        </Fact>
                    </>
                ) : (
                    <span>Not scanned yet</span>
                )}
            </div>
        </div>
    );
}

function CpuTile({ s, wide }: { s: TraySnapshot; wide: boolean }) {
    const pct = s.machine?.cpuPct ?? null;
    return (
        <div data-tray-card="cpu" className={cn(TILE, wide && "col-span-2")}>
            <div className="flex items-baseline">
                <span className={TITLE}>CPU</span>
                <span className="text-[12px] font-semibold text-primary">{cpuLoad(pct)}</span>
            </div>
            <span className="h-1.5 overflow-hidden rounded-[3px] bg-edge-mid">
                <span className={cn(SLIDE, "block bg-muted")} style={{ width: `${Math.min(100, pct ?? 0)}%` }} />
            </span>
            <span title="The whole machine" className="text-[11px] text-muted">
                Load, last second
            </span>
        </div>
    );
}

function UsageTile({ u }: { u: TrayUsage }) {
    return (
        <div data-tray-card="usage" data-tray-usage title={u.title} className={TILE}>
            <div className="flex items-baseline">
                <span className={TITLE}>Claude 5h</span>
                <span className={cn("text-[12px] font-semibold", USAGE_TEXT[u.level])}>{Math.round(u.pct)}%</span>
            </div>
            <span className="relative h-1.5 rounded-[3px] bg-edge-mid">
                <span
                    className={cn(SLIDE, "absolute inset-y-0 left-0 rounded-[3px]", USAGE_BAR[u.level])}
                    style={{ width: `${Math.min(100, u.pct)}%` }}
                />
                {u.elapsedPct != null ? (
                    <span
                        title="How much of the 5 hours has passed"
                        className="absolute -top-0.5 -ml-px h-2.5 w-0.5 rounded-[1px] bg-ink-hi"
                        style={{ left: `${u.elapsedPct}%` }}
                    />
                ) : null}
            </span>
            <span className="flex justify-between gap-2 whitespace-nowrap text-[11px] text-muted">
                {u.left != null ? (
                    <span>
                        <span className={FACT}>{u.left}</span> left
                    </span>
                ) : (
                    <span>No reset yet</span>
                )}
                {u.weekPct != null ? (
                    <span>
                        week <span className={FACT}>{Math.round(u.weekPct)}%</span>
                    </span>
                ) : null}
            </span>
        </div>
    );
}

function CanWaitLine({ kinds, n, send, alone }: { kinds: string[]; n: number; send: Send; alone: boolean }) {
    return (
        <button
            type="button"
            data-tray-canwait
            title="Open the Brief"
            onClick={() => send({ kind: "open-more" })}
            className={cn(
                "flex w-full cursor-pointer items-center gap-1.5 text-left text-muted hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                alone
                    ? "h-8 rounded border border-edge-mid bg-surface-raised px-3 text-[12px] hover:border-edge-strong hover:bg-surface-hover"
                    : "rounded-[6px] text-[11.5px]"
            )}
        >
            <span className="flex-none tabular-nums text-secondary">{n} can wait</span>
            <span className="min-w-0 flex-1 truncate">{kinds.join(", ")}</span>
            <span aria-hidden>↗</span>
        </button>
    );
}

function WaitRow({ w, open, onOpen, send }: { w: TrayWait; open: boolean; onOpen: () => void; send: Send }) {
    const asks = w.options.length > 0;
    return (
        <div data-tray-wait={w.key} className="flex flex-col gap-2">
            <div className="flex items-center gap-2.5">
                <button
                    type="button"
                    data-tray-wait-open
                    title="Open it in arcterm"
                    onClick={() => send({ kind: "open-wait", key: w.key })}
                    className="flex min-w-0 flex-1 cursor-pointer flex-col gap-px rounded-[6px] text-left text-primary hover:text-ink-hi focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                    <span title={w.title} className="line-clamp-2 break-words text-[12.5px]">
                        {w.title}
                    </span>
                    <span className="max-w-full truncate text-[11px] text-muted">
                        <span className={w.ask ? "font-semibold text-asking" : "text-secondary"}>{w.kind}</span>
                        {w.tail ? ` · ${w.tail}` : ""} · {formatAge(w.ageMs)}
                    </span>
                </button>
                {w.sent != null || open ? null : asks ? (
                    <button type="button" data-tray-answer onClick={onOpen} className={ROW_BUTTON}>
                        Answer
                    </button>
                ) : w.act != null ? (
                    <button
                        type="button"
                        data-tray-act
                        disabled={w.busy}
                        onClick={() => send({ kind: "act-wait", key: w.key, since: w.since })}
                        className={cn(ROW_BUTTON, "disabled:pointer-events-none disabled:opacity-60")}
                    >
                        {w.act}
                    </button>
                ) : null}
            </div>
            {open ? (
                // side by side reads as one choice of two; more would cut their words
                <div className={cn("flex gap-1.5", w.options.length > 2 && "flex-col")}>
                    {w.options.map((label, i) => (
                        <button
                            key={i}
                            type="button"
                            data-tray-option={i + 1}
                            title={label}
                            onClick={() => send({ kind: "answer", key: w.key, since: w.since, option: i })}
                            className={cn(
                                "flex h-[26px] min-w-0 cursor-pointer items-center gap-[7px] rounded-[6px] border border-edge-strong px-2 text-left text-[12px] text-primary hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                                w.options.length > 2 ? "flex-none" : "flex-1"
                            )}
                        >
                            {i < 9 ? <span className="flex-none font-mono text-[10px] text-muted">{i + 1}</span> : null}
                            <span className="min-w-0 truncate">{label}</span>
                        </button>
                    ))}
                </div>
            ) : null}
            {w.sent != null ? (
                <div role="status" data-tray-sent className="flex h-[26px] items-center gap-1 text-[12px] text-muted">
                    Sent: <span className="min-w-0 truncate text-secondary">{w.sent}</span>
                </div>
            ) : null}
            {w.error ? (
                <div role="alert" className="break-words text-[11px] text-error">
                    {w.error}
                </div>
            ) : null}
        </div>
    );
}

// What is urgent on this machine, answered where it stands; what can wait is one line that opens the Brief, alone when
// nothing is urgent. Nothing waiting draws nothing.
function Waits({ s, send }: { s: TraySnapshot; send: Send }) {
    const [picked, setPicked] = useState<string | null>(null);
    const reduce = useReducedMotion();
    const total = s.waits.length + s.waitsMore;
    // the card outlives its last row by that row's fade
    const [leaving, setLeaving] = useState(false);
    const had = useRef(total > 0);
    useEffect(() => {
        if (had.current && total === 0) {
            setLeaving(true);
        }
        had.current = total > 0;
    }, [total]);
    const open = openAsk(s.waits, picked);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            // a digit in the jobs menu picks a slot count
            if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.target instanceof HTMLSelectElement) {
                return;
            }
            const option = optionOfKey(open, e.key);
            if (open != null && option != null) {
                e.preventDefault();
                send({ kind: "answer", key: open.key, since: open.since, option });
            }
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [open, send]);

    const canWait =
        s.canWait > 0 ? <CanWaitLine kinds={s.canWaitKinds} n={s.canWait} send={send} alone={total === 0} /> : null;
    if (total === 0 && !leaving && !had.current) {
        return canWait;
    }
    return (
        <div data-tray-card="waits" className={cn(CARD, "gap-2.5")}>
            <div className="flex items-baseline gap-1.5 text-[12px]">
                <span className="font-semibold text-secondary">Waiting on you</span>
                <span className="tabular-nums text-muted">{total > 0 ? total : ""}</span>
            </div>
            <AnimatePresence initial={false} onExitComplete={() => setLeaving(false)}>
                {s.waits.map((w) => (
                    <motion.div
                        key={w.key}
                        exit={{ opacity: 0 }}
                        transition={{ duration: reduce ? 0 : MOTION.durMicro, ease: MOTION.easeFluid }}
                    >
                        <WaitRow w={w} open={open?.key === w.key} onOpen={() => setPicked(w.key)} send={send} />
                    </motion.div>
                ))}
            </AnimatePresence>
            {s.waitsMore > 0 ? (
                <button
                    type="button"
                    data-tray-more
                    title="Open the Brief"
                    onClick={() => send({ kind: "open-more" })}
                    className="cursor-pointer rounded-[6px] text-left text-[11.5px] tabular-nums text-muted hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                    {s.waitsMore} more
                </button>
            ) : null}
            {canWait}
        </div>
    );
}

function JobRow({ j, send }: { j: TrayJob; send: Send }) {
    return (
        <div data-tray-job={j.id} data-state={j.running ? "running" : "queued"} className="flex flex-col gap-[2px]">
            <div className="flex items-baseline gap-2 tabular-nums">
                {j.running ? (
                    <span aria-label="running" className="h-[7px] w-[7px] flex-none rounded-full bg-working" />
                ) : (
                    <span
                        title={`Number ${j.position ?? "?"} in the queue`}
                        className="w-[7px] flex-none text-[10.5px] text-muted"
                    >
                        {j.position ?? ""}
                    </span>
                )}
                {j.canOpen ? (
                    <button
                        type="button"
                        data-tray-open-job
                        title={`${j.name} · open ${j.source}`}
                        onClick={() => send({ kind: "open-job", id: j.id })}
                        className="min-w-0 flex-1 cursor-pointer truncate rounded-[6px] text-left text-[12.5px] text-primary hover:text-ink-hi focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                        {j.name}
                    </button>
                ) : (
                    <span className="min-w-0 flex-1 truncate text-[12.5px] text-primary" title={j.name}>
                        {j.name}
                    </span>
                )}
                <span
                    title="The RAM the queue sets aside for it (the Jobs popover says whether it was measured)"
                    className="text-[11.5px] text-secondary"
                >
                    {fmtSize(j.bytes)}
                </span>
                <span className="whitespace-nowrap text-[11.5px] text-secondary">
                    {j.running ? formatElapsed(j.elapsedMs) : `waiting ${formatElapsed(j.elapsedMs)}`}
                </span>
            </div>
            <div className="flex items-center gap-1.5 pl-[15px]">
                <span className="min-w-0 flex-1 truncate text-[11px] text-muted">
                    {j.source}
                    {j.reason ? ` · ${j.reason}` : ""}
                </span>
                {j.running ? null : (
                    <>
                        <button
                            type="button"
                            data-tray-run-now
                            title="Start it now, whatever is running and whatever RAM is free"
                            onClick={() => send({ kind: "run-now", id: j.id })}
                            className={ROW_BUTTON}
                        >
                            Run now
                        </button>
                        {j.engine ? null : (
                            <button
                                type="button"
                                data-tray-skip
                                title="Drop it from the queue; its agent is told it was skipped"
                                onClick={() => send({ kind: "skip", id: j.id })}
                                className={cn(ROW_BUTTON, "text-error")}
                            >
                                Skip
                            </button>
                        )}
                    </>
                )}
            </div>
        </div>
    );
}

// Only while a job runs or waits, or the queue is paused: with nothing to queue, the pace is in Settings → Runs and the
// pause in the Jobs popover (command palette).
function JobsCard({ s, send }: { s: TraySnapshot; send: Send }) {
    if (s.jobs.length === 0 && s.pausedLeftMs == null) {
        return null;
    }
    return (
        <div data-tray-card="jobs" className={cn(CARD, "py-2")}>
            <div className="flex items-center gap-1.5 text-[12px]">
                <span className="font-semibold text-secondary">Heavy jobs</span>
                <span className="flex-1 tabular-nums text-muted">{jobsWord(s.jobs)}</span>
                <select
                    aria-label="Heavy jobs: how many at once, or pause"
                    title="How many heavy jobs run at once. Auto starts each as soon as the RAM it needs is free; Off never makes one wait. Pause starts every job at once for a while, then queues them again"
                    value={s.jobsMode}
                    onChange={(e) => {
                        const pause = PAUSE_CHOICES.find((p) => `pause:${p.label}` === e.target.value);
                        send(pause ? { kind: "pause", ms: pause.ms } : { kind: "slots", value: e.target.value });
                    }}
                    className={SELECT}
                >
                    <optgroup label="At once">
                        {PACE_CHOICES.map((c) => (
                            <option key={c.value} value={c.value}>
                                {c.label}
                            </option>
                        ))}
                    </optgroup>
                    {s.pausedLeftMs == null ? (
                        <optgroup label="Pause the queue">
                            {PAUSE_CHOICES.map((c) => (
                                <option key={c.label} value={`pause:${c.label}`}>
                                    Pause {c.label}
                                </option>
                            ))}
                        </optgroup>
                    ) : null}
                </select>
            </div>
            {s.pausedLeftMs != null ? (
                <div data-tray-paused className="flex items-center gap-1.5 text-[11.5px] text-muted">
                    <Pause size={11} aria-hidden className="flex-none" />
                    <span className="flex-1 tabular-nums">
                        Paused, {formatLeft(s.pausedLeftMs)} left: every job starts at once
                    </span>
                    <button
                        type="button"
                        title="Queue heavy jobs again"
                        onClick={() => send({ kind: "pause", ms: null })}
                        className={ROW_BUTTON}
                    >
                        Resume
                    </button>
                </div>
            ) : null}
            {s.jobs.map((j) => (
                <JobRow key={j.id} j={j} send={send} />
            ))}
        </div>
    );
}

function Footer({ s, send }: { s: TraySnapshot; send: Send }) {
    const gear = s.platform === "mac" ? "Menu bar settings" : "Tray settings";
    return (
        <div className="flex items-center gap-2">
            <button
                type="button"
                data-tray-open
                onClick={() => send({ kind: "open-arcterm" })}
                className={cn(FOOT_BUTTON, "flex flex-1 items-center justify-center gap-1.5")}
            >
                Open arcterm
                {s.working > 0 ? (
                    <>
                        <span aria-hidden className="ml-1 h-[7px] w-[7px] rounded-full bg-working" />
                        <span className="tabular-nums text-muted">{s.working} working</span>
                    </>
                ) : null}
            </button>
            <button
                type="button"
                aria-label={gear}
                title={gear}
                onClick={() => send({ kind: "open-tray-settings" })}
                className={cn(FOOT_BUTTON, "flex w-7 items-center justify-center")}
            >
                <Settings2 size={14} className="text-muted" aria-hidden />
            </button>
        </div>
    );
}

export function MainPage({ s, send, setPage }: { s: TraySnapshot; send: Send; setPage: (p: TrayPage) => void }) {
    return (
        <div className="flex flex-col gap-2">
            <div className="grid grid-cols-2 gap-2 tabular-nums">
                <MemoryTile s={s} onFreeUp={() => setPage("freeup")} />
                <StorageTile s={s} onCleanUp={() => setPage("storage")} />
                <CpuTile s={s} wide={s.usage == null} />
                {s.usage ? <UsageTile u={s.usage} /> : null}
            </div>
            <Waits s={s} send={send} />
            <JobsCard s={s} send={send} />
            <Footer s={s} send={send} />
        </div>
    );
}

export function LoadingPage() {
    return (
        <div className={CARD}>
            <span className="text-[12px] text-muted">Reading…</span>
        </div>
    );
}

function clock(ms: number): string {
    return new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
}

export function OfflinePage({ lastHeard, send }: { lastHeard: number | null; send: Send }) {
    return (
        <div className="flex flex-col gap-2">
            <div role="alert" data-tray-offline className={cn(CARD, "gap-1.5 p-3")}>
                <div className="flex items-center gap-1.5">
                    <span className="h-[7px] w-[7px] rounded-full bg-error" />
                    <span className="text-[12.5px] font-semibold text-primary">arcterm's server is not answering</span>
                </div>
                <span className="text-[11.5px] leading-normal text-muted">
                    Memory, jobs and what waits on you come from it. Restart arcterm to start it again; its last lines
                    are in waveapp.log.
                </span>
                {lastHeard != null ? (
                    <span className="text-[10.5px] tabular-nums text-muted">Last heard {clock(lastHeard)}</span>
                ) : null}
            </div>
            <div className="flex items-center gap-2">
                <button
                    type="button"
                    data-tray-restart
                    onClick={() => send({ kind: "restart" })}
                    className="h-7 flex-1 cursor-pointer rounded bg-accent text-[12px] font-semibold text-background shadow-inset-highlight hover:bg-accenthover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                    Restart arcterm
                </button>
                <button type="button" onClick={() => send({ kind: "showlog" })} className={cn(FOOT_BUTTON, "px-3")}>
                    Show log
                </button>
                <button type="button" onClick={() => send({ kind: "quit" })} className={cn(FOOT_BUTTON, "px-3")}>
                    Quit
                </button>
            </div>
        </div>
    );
}
