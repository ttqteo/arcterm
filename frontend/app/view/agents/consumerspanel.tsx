// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Consumers panel (spec 2026-10-08-consumers-panel-design.md; redrawn 2027-01-01, one panel for every figure of the app
// bar 2027-01-02). Its header is the app bar's box spelled out, a row each: the machine's CPU and RAM with arcterm's share,
// then the plan windows with their tokens and reset. Under it one list of everything arcterm runs: the agents you opened,
// each run under a head row of its title and sums (its chevron folds its agents), and arcterm's own processes, which offer
// no action. A row has its CPU, its RAM and its spend of the last 10 minutes, the heaviest command it runs, and every action
// (kill that command, → Sonnet, Sleep, Stop) in one ⋯ menu; its model and tokens are in the tooltip. The sleeping agents hold
// nothing, so they are one folded line that counts them by project.
// The list is ranked by one column, lit with a ↓ on its head: the figure clicked on the app bar, or a head clicked here. Rows
// are ranked then and keep their place while it is open. consumers.ts decides; this draws.

import { pushToast } from "@/app/cockpit/notificationstore";
import { fmtCpu, fmtMem } from "@/app/cockpit/resmon";
import {
    clearResMonNote,
    killAgentCommand,
    pollResMon,
    resmonNotesAtom,
    resmonSnapshotAtom,
} from "@/app/cockpit/resmonstore";
import { PopoverReveal } from "@/app/element/popoverreveal";
import { SkeletonLine } from "@/app/element/skeleton";
import { DialogButton } from "@/app/modals/dialogbutton";
import { ContextMenuModel } from "@/app/store/contextmenu";
import { globalStore } from "@/app/store/jotaiStore";
import { modalsModel } from "@/app/store/modalmodel";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { openTarget } from "@/app/view/jarvis/openref";
import { officeClocks, officeDomNodes, officeMeter, officeMeterAtom } from "@/app/view/office/officeclock";
import { spriteCacheStats } from "@/app/view/office/spritecache";
import { cn, fireAndForget } from "@/util/util";
import { useAtom, useAtomValue } from "jotai";
import { ArrowRight, ChevronRight, CircleAlert, Ellipsis, Moon, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { sendDagAction } from "../orchestrate/dagsend";
import { confirmCloseAgents, confirmCloseSession } from "./agentactions";
import type { AgentsViewModel } from "./agents";
import { sleepWithConfirm, wakeAgent, wakeErrorToast } from "./agentsleep";
import { usageLevel } from "./agentsviewmodel";
import { providerLabel } from "./cockpitrailmodel";
import { toggleInSet } from "./cockpitsurfacemodel";
import {
    buildConsumers,
    canPick,
    closePickedLabel,
    CONSUMERS_WIDTH,
    cpuBar,
    holdOrder,
    listItems,
    PANEL_MAX_WIDTH,
    panelPlacement,
    pickedRows,
    pickState,
    ramBar,
    ramLabel,
    runRowName,
    shortCommand,
    SLEEPING_GROUP,
    sleepingByProject,
    sonnetRerunMessage,
    sonnetVia,
    staleLine,
    STATE_DOT,
    stopWorkerMessage,
    switchToastText,
    togglePickAll,
    withSwapBytes,
    type ConsumerGroup,
    type ConsumerRow,
    type ConsumersItem,
    type ConsumersSort,
    type ConsumersView,
    type MachineBar,
    type OwnUsage,
} from "./consumers";
import { consumersOpenAtom, consumersOpenerAtom, consumersReadingAtom, useConsumersPoll } from "./consumersstore";
import { officeAnimation, officeAnimationAtom } from "./officestore";
import { ProjectName } from "./projectnametext";
import { RuntimeMark } from "./runtimemark";
import { TickBox } from "./tickbox";
import { LEVEL_TXT, PlanBar, useMeterItems } from "./usagemeters";
import { fmt, usd } from "./usagestats";
import { useWaking } from "./wakingstore";
import { cpuChipLabel, formatGB, hotCpu, lowRam, ramUsedPct } from "./workercapacity";
import { useWorkerCapacity } from "./workercapacitystore";

// whether `/model` switches a Claude session inside a running turn: it does not. The mod runs it with
// `$.command.run`, which Claude Code queues until the session is idle (its plugin API types), and a typed /model is
// queued with the prompts typed mid-turn; so a mid-turn switch is worded as waiting for the next turn, and a working
// worker is re-run on Sonnet instead (sonnetVia)
const MODEL_SWITCH_APPLIES_MIDTURN = false;

// stopping a worker waits for it to exit
const STOP_TIMEOUT_MS = 60_000;

function close(): void {
    globalStore.set(consumersOpenAtom, null);
}

function stop(row: ConsumerRow, model: AgentsViewModel): void {
    const dag = row.dag;
    if (dag == null) {
        confirmCloseSession(row.vm, model, "consumers panel");
        return;
    }
    // a worker's tab is named for its project, so its toasts name the task
    modalsModel.pushModal("ConfirmModal", {
        title: "Stop worker",
        message: stopWorkerMessage(row),
        confirmLabel: "Stop worker",
        destructive: true,
        onConfirm: () =>
            fireAndForget(async () => {
                try {
                    await RpcApi.DagActionCommand(
                        TabRpcClient,
                        { channelid: dag.channelid, runid: dag.runid, taskid: dag.taskid, action: "stop" },
                        { timeout: STOP_TIMEOUT_MS }
                    );
                    pushToast({
                        title: `Worker ${dag.taskid} stopped`,
                        message: "Its task waits until you retry or skip it.",
                        level: "info",
                    });
                } catch (e) {
                    pushToast({ title: `Couldn't stop worker ${dag.taskid}`, message: String(e), level: "error" });
                }
            }),
    });
}

// spec decision 9's fallback: the worker stops (its task Failed, stopped-by-human), and escalate repins the task to
// Sonnet and returns it to pending, so the engine dispatches a fresh worker on it
function rerunOnSonnet(row: ConsumerRow): void {
    const dag = row.dag as ConsumerDag;
    modalsModel.pushModal("ConfirmModal", {
        title: "Re-run on Sonnet",
        message: sonnetRerunMessage(row),
        confirmLabel: "Re-run on Sonnet",
        onConfirm: () =>
            fireAndForget(async () => {
                const base = { channelid: dag.channelid, runid: dag.runid, taskid: dag.taskid };
                try {
                    await RpcApi.DagActionCommand(
                        TabRpcClient,
                        { ...base, action: "stop" },
                        { timeout: STOP_TIMEOUT_MS }
                    );
                    await sendDagAction({ ...base, action: "escalate", model: "sonnet" });
                    pushToast({
                        title: `Worker ${dag.taskid} re-runs on Sonnet`,
                        message: "Its task starts over with a fresh worker.",
                        level: "info",
                    });
                } catch (e) {
                    pushToast({
                        title: `Couldn't re-run worker ${dag.taskid} on Sonnet`,
                        message: String(e),
                        level: "error",
                    });
                }
            }),
    });
}

function toSonnet(row: ConsumerRow): void {
    if (sonnetVia(row) === "rerun") {
        rerunOnSonnet(row);
        return;
    }
    fireAndForget(async () => {
        try {
            const rtn = await RpcApi.AgentsSetModelCommand(TabRpcClient, { tab: row.id, model: "sonnet" });
            pushToast({
                title: switchToastText(row.name, rtn.midturn, MODEL_SWITCH_APPLIES_MIDTURN),
                message: "Its model label changes with its next status.",
                level: "info",
            });
        } catch (e) {
            pushToast({ title: `Couldn't switch ${row.name} to Sonnet`, message: String(e), level: "error" });
        }
    });
}

// the columns after the name, shared by the heads and every row so they line up down the panel
const COL: Record<ConsumersSort, string> = {
    cpu: "w-[52px] flex-none text-right",
    ram: "w-[60px] flex-none text-right",
    spend: "w-[64px] flex-none text-right",
};
const COL_ACTION = "w-[22px] flex-none";
const FIGURE = "whitespace-nowrap text-[12px] tabular-nums";
// a row's figure in one column: the one the list is ranked by reads first
function figure(col: ConsumersSort, sort: ConsumersSort, tone?: string): string {
    return cn(
        COL[col],
        FIGURE,
        tone ?? (col === sort ? "text-primary" : "text-secondary"),
        col === sort && "font-semibold"
    );
}
const ROW = "mx-1 flex h-[30px] items-center gap-2.5 rounded-md px-2.5";

const ICON_ACTION =
    "flex h-[22px] w-[22px] flex-none cursor-pointer items-center justify-center rounded text-muted hover:bg-surface-selected hover:text-primary focus-visible:outline focus-visible:outline-1 focus-visible:outline-accent";
const TEXT_ACTION =
    "flex h-[22px] flex-none cursor-pointer items-center whitespace-nowrap rounded border border-edge-mid px-1.5 text-[11px] text-secondary hover:border-edge-strong hover:bg-surface-selected hover:text-primary focus-visible:outline focus-visible:outline-1 focus-visible:outline-accent disabled:cursor-default disabled:opacity-50";
// an action that waits for the pointer or the keyboard to reach its row, so a list of ten is not ten buttons
const ON_REACH = "opacity-0 transition-opacity duration-100 group-focus-within:opacity-100 group-hover:opacity-100";

// the rows ticked to close together, and whether any is: once one is, every row that can be ticked shows its tick
interface Picking {
    picked: ReadonlySet<string>;
    any: boolean;
    toggle: (id: string) => void;
}

// as wide as a tick, so a row's name stays put when its state turns into one
const SLOT = "flex h-[14px] w-[14px] flex-none items-center justify-center";

// a row's head: its state, a dot or (asleep) the moon, which turns into its tick on hover. A run's lead and worker keep
// the dot alone (canPick: they close with their run)
function PickSlot({ row, pick }: { row: ConsumerRow; pick: Picking }) {
    const mark = row.sleeping ? (
        <Moon data-consumer-moon size={10} className="flex-none text-muted" aria-label="sleeping" />
    ) : (
        <span className={cn("h-[7px] w-[7px] flex-none rounded-full", STATE_DOT[row.state])} aria-label={row.state} />
    );
    if (!canPick(row)) {
        return <span className={SLOT}>{mark}</span>;
    }
    return (
        <span className={SLOT}>
            <span className={cn(pick.any ? "hidden" : "flex group-focus-within:hidden group-hover:hidden")}>
                {mark}
            </span>
            <span className={cn(pick.any ? "flex" : "hidden group-focus-within:flex group-hover:flex")}>
                <TickBox
                    state={pick.picked.has(row.id) ? "all" : "none"}
                    label={`Select ${row.name}`}
                    title="Select to close with others"
                    onToggle={() => pick.toggle(row.id)}
                    attrs={{ "data-consumer-pick": row.id }}
                />
            </span>
        </span>
    );
}

// The office's own cost while the Cockpit shows Office (cockpit office spec, "Its cost in the RAM panel"): its JS
// time, the people it draws, its sprite images and its DOM nodes, read once a second while the panel is open. No
// heap figure: WKWebView has no performance.memory, and Interface above already holds the whole webview.
const OFFICE_JS_TIP =
    "The office's own JavaScript per second, as a share of one core. It leaves out the browser's layout and paint: for the whole webview, watch Interface where the panel reads its CPU, or arcterm's WebKit process in Activity Monitor with the animation on, then off.";

function officeCost() {
    const s = spriteCacheStats("plan");
    const c = officeClocks();
    return {
        js: officeMeter.share(Date.now()),
        entries: s.entries,
        kb: Math.round(s.bytes / 1024),
        nodes: officeDomNodes(),
        running: c.frame || c.walk,
    };
}

function Figure({ label, value, title }: { label: string; value: string; title?: string }) {
    return (
        <div title={title} className="flex min-w-0 flex-col">
            <span className="text-[10.5px] text-ink-faint">{label}</span>
            <span className="text-[12px] tabular-nums text-secondary">{value}</span>
        </div>
    );
}

function OfficeLine() {
    const counts = useAtomValue(officeMeterAtom);
    const [raw, setAnim] = useAtom(officeAnimationAtom);
    const on = officeAnimation(raw);
    const [cost, setCost] = useState(officeCost);
    const mounted = counts != null;
    useEffect(() => {
        if (!mounted) {
            return;
        }
        setCost(officeCost());
        const id = window.setInterval(() => setCost(officeCost()), 1000);
        return () => window.clearInterval(id);
    }, [mounted]);
    if (counts == null) {
        return null;
    }
    const state = !on
        ? "animation off · everyone holds still"
        : cost.running
          ? `animating · ${counts.walking} walking · ${counts.animated} at work`
          : "still · nothing moves";
    return (
        <div data-consumers-office className="flex flex-col gap-1.5 border-t border-border px-3.5 pb-2 pt-2">
            <div className="flex items-center gap-2">
                <span className="text-[10.5px] text-ink-faint">Office</span>
                <span className={cn("size-1.5 rounded-full", on && cost.running ? "bg-working" : "bg-edge-strong")} />
                <span className="min-w-0 flex-1 truncate text-[11.5px] text-secondary">{state}</span>
                <button type="button" data-consumers-office-toggle onClick={() => setAnim(!on)} className={TEXT_ACTION}>
                    {on ? "Turn animation off" : "Turn animation on"}
                </button>
            </div>
            <div className="grid grid-cols-4 gap-2">
                <Figure label="Office JS" value={`${cost.js} %`} title={OFFICE_JS_TIP} />
                <Figure label="People" value={String(counts.people)} />
                <Figure label="Images" value={`${cost.entries} · ${cost.kb} KB`} />
                <Figure label="DOM nodes" value={cost.nodes.toLocaleString()} />
            </div>
        </div>
    );
}

function askKill(row: ConsumerRow): void {
    const cmd = row.work?.command;
    if (cmd == null) {
        return;
    }
    modalsModel.pushModal("ConfirmModal", {
        title: "Kill command",
        message: `Kill ${cmd.label} and what it started? ${row.name} keeps running.`,
        confirmLabel: "Kill",
        destructive: true,
        onConfirm: () => {
            clearResMonNote(row.id);
            fireAndForget(() => killAgentCommand(row.id, cmd));
        },
    });
}

function rowMenu(row: ConsumerRow, model: AgentsViewModel): ContextMenuItem[] {
    const cmd = row.work?.command;
    const items: ContextMenuItem[] = [];
    if (cmd != null) {
        items.push({ label: `Kill ${cmd.label}`, danger: true, click: () => askKill(row) });
    }
    if (row.canSonnet) {
        items.push({ label: "Switch to Sonnet", click: () => toSonnet(row) });
    }
    if (row.canSleep) {
        items.push({ label: "Sleep", click: () => fireAndForget(() => sleepWithConfirm(row.vm)) });
    }
    if (items.length > 0) {
        items.push({ type: "separator" });
    }
    items.push({ label: row.dag ? "Stop worker" : "Stop agent", danger: true, click: () => stop(row, model) });
    return items;
}

// the name in full (the row truncates it), the model and tokens the row leaves out, and the command in full
function rowTitle(row: ConsumerRow): string {
    const parts = [row.name, row.model, row.tokens === undefined ? null : `${fmt(row.tokens)} tokens in 10 min`];
    const cmd = row.work?.command;
    if (cmd != null) {
        parts.push(`running ${cmd.label} (${fmtMem(cmd.mem)})`);
    }
    return parts.filter(Boolean).join(" · ");
}

function openAgent(row: ConsumerRow, model: AgentsViewModel): void {
    close();
    fireAndForget(() => openTarget(model, { kind: "agent", tabId: row.id }));
}

// the name keeps its width and the command takes what is left: a name allowed to shrink loses its last letters to an
// ellipsis over a fraction of a pixel
const NAME = "max-w-full flex-none cursor-pointer truncate text-left text-[12.5px] hover:underline";

function AgentRow({
    row,
    model,
    ready,
    sort,
    pick,
    inRun,
}: {
    row: ConsumerRow;
    model: AgentsViewModel;
    ready: boolean;
    sort: ConsumersSort;
    pick: Picking;
    inRun?: boolean; // under its run's head, which names the run: the row names its role (runRowName)
}) {
    const note = useAtomValue(resmonNotesAtom)[row.id];
    const cmd = row.work?.command;
    return (
        <div>
            <div data-consumer-row={row.id} title={rowTitle(row)} className={cn(ROW, "group hover:bg-surface-hover")}>
                <PickSlot row={row} pick={pick} />
                <span className="flex min-w-0 flex-1 items-baseline gap-2 overflow-hidden">
                    <button
                        type="button"
                        data-consumer-open
                        onClick={() => openAgent(row, model)}
                        className={cn(NAME, "text-primary")}
                    >
                        {inRun ? runRowName(row) : row.name}
                    </button>
                    {cmd != null ? (
                        <span
                            data-consumer-command
                            className="min-w-0 flex-1 truncate font-mono text-[11px] text-muted"
                        >
                            {shortCommand(cmd.label)}
                        </span>
                    ) : null}
                </span>
                <span data-consumer-cpu className={figure("cpu", sort)}>
                    {row.work == null || !ready ? "–" : fmtCpu(row.work.cpu)}
                </span>
                <span data-consumer-ram className={figure("ram", sort)}>
                    {row.ramBytes === undefined ? "–" : ramLabel(row.ramBytes)}
                </span>
                <span
                    data-consumer-tokens
                    title={
                        row.burn
                            ? "Estimated spend, last 10 minutes: spending fastest"
                            : "Estimated spend, last 10 minutes"
                    }
                    className={figure(
                        "spend",
                        sort,
                        row.burn ? "text-warning" : row.spendUsd ? undefined : "text-ink-faint"
                    )}
                >
                    {row.burn ? (
                        <TriangleAlert
                            data-consumer-burn
                            size={11}
                            className="mr-1 inline align-[-1px]"
                            aria-label="Spending fastest"
                        />
                    ) : null}
                    {row.tokens === undefined ? "–" : usd(row.spendUsd ?? 0)}
                </span>
                <button
                    type="button"
                    data-consumer-menu
                    aria-label={`Actions for ${row.name}`}
                    aria-haspopup="menu"
                    onClick={(e) => {
                        // under the button, not at the pointer: Enter or Space on it has no pointer position
                        const r = e.currentTarget.getBoundingClientRect();
                        ContextMenuModel.getInstance().showContextMenu(rowMenu(row, model), {
                            preventDefault: () => e.preventDefault(),
                            stopPropagation: () => e.stopPropagation(),
                            clientX: r.left,
                            clientY: r.bottom + 2,
                        } as React.MouseEvent);
                    }}
                    className={ICON_ACTION}
                >
                    <Ellipsis size={14} />
                </button>
            </div>
            {note ? (
                <div
                    data-consumer-note
                    role={note.tone === "alert" ? "alert" : "status"}
                    className={cn(
                        "mb-1 ml-[38px] mr-3 flex items-center gap-1.5 text-[11.5px]",
                        note.tone === "alert" ? "text-error-soft" : "text-muted"
                    )}
                >
                    {note.tone === "alert" ? (
                        <CircleAlert size={12} className="flex-none text-error" aria-hidden />
                    ) : null}
                    {note.text}
                </div>
            ) : null}
        </div>
    );
}

const OWN_TIP: Record<OwnUsage["label"], string> = {
    Interface: "The webview that draws the cockpit",
    Server: "wavesrv, arcterm's backend",
    Host: "The app's native window",
    Terminals: "What the plain terminal tabs run",
};

// arcterm's own process: ranked with the agents, since it may be what holds the RAM, and quieter, since nothing on it can
// be pressed. It spends nothing, so that column stays empty
function OwnRow({ own, sort }: { own: OwnUsage; sort: ConsumersSort }) {
    return (
        <div data-consumers-own={own.label} title={OWN_TIP[own.label]} className={ROW}>
            <span className={SLOT} />
            <span className="min-w-0 flex-1 truncate text-[12.5px] text-muted">{own.label}</span>
            <span className={figure("cpu", sort)}>{own.cpu === undefined ? "–" : fmtCpu(own.cpu)}</span>
            <span className={figure("ram", sort)}>{own.bytes === undefined ? "–" : ramLabel(own.bytes)}</span>
            <span className={COL.spend} />
            <span className={COL_ACTION} />
        </div>
    );
}

// a run: its title and its sums in the columns its lead and workers fill under it; the chevron folds it to this row, the
// arrow opens the run itself
function RunRows({
    group,
    open,
    onToggle,
    ready,
    sort,
    pick,
    model,
}: {
    group: ConsumerGroup;
    open: boolean;
    onToggle: () => void;
    ready: boolean;
    sort: ConsumersSort;
    pick: Picking;
    model: AgentsViewModel;
}) {
    const t = group.run!;
    const n = group.rows.length;
    const words = `${n} ${n === 1 ? "agent" : "agents"}${t.working > 0 ? ` · ${t.working} working` : ""}`;
    return (
        <div>
            <div
                data-consumers-run={group.key}
                data-open={open ? "" : undefined}
                className={cn(ROW, "group hover:bg-surface-hover")}
            >
                <button
                    type="button"
                    data-consumers-run-toggle
                    aria-expanded={open}
                    title={open ? "Fold this run's agents" : "Show this run's lead and workers"}
                    onClick={onToggle}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left"
                >
                    <span className={SLOT}>
                        <ChevronRight size={12} className={cn("text-muted", open && "rotate-90")} aria-hidden />
                    </span>
                    <span className="min-w-0 truncate text-[12.5px] font-semibold text-primary">
                        {group.label}
                        <span className="ml-2 text-[11px] font-normal text-muted">{words}</span>
                    </span>
                </button>
                <span className={figure("cpu", sort)}>{t.cpu === undefined || !ready ? "–" : fmtCpu(t.cpu)}</span>
                <span className={figure("ram", sort)}>{t.ramBytes === undefined ? "–" : ramLabel(t.ramBytes)}</span>
                <span className={figure("spend", sort)}>{t.tokens === undefined ? "–" : usd(t.spendUsd ?? 0)}</span>
                <button
                    type="button"
                    data-consumers-run-open
                    title="Open this run"
                    aria-label={`Open ${group.label}`}
                    onClick={() => {
                        close();
                        fireAndForget(() => openTarget(model, { kind: "run", runId: group.key }));
                    }}
                    className={cn(ICON_ACTION, ON_REACH)}
                >
                    <ArrowRight size={13} />
                </button>
            </div>
            {open ? (
                // its lead and workers, set in under the run's chevron
                <div data-consumers-run-rows className="ml-[20px] border-l border-edge-mid">
                    {group.rows.map((r) => (
                        <AgentRow key={r.id} row={r} model={model} ready={ready} sort={sort} pick={pick} inRun />
                    ))}
                </div>
            ) : null}
        </div>
    );
}

// a sleeping agent: no process, so no figures, but what it spent before it slept while that is still in the window
function SleepingRow({ row, model, pick }: { row: ConsumerRow; model: AgentsViewModel; pick: Picking }) {
    const [sending, setSending] = useState(false);
    // a wake started anywhere else (the sleeping card, the composer) holds this Wake too
    const waking = useWaking(row.id) || sending;
    const wake = () => {
        setSending(true);
        fireAndForget(async () => {
            try {
                await wakeAgent(row.id);
            } catch (e) {
                wakeErrorToast(row.name, e);
            } finally {
                setSending(false);
            }
        });
    };
    return (
        <div
            data-consumer-row={row.id}
            title={rowTitle(row)}
            className={cn(ROW, "group h-[28px] hover:bg-surface-hover")}
        >
            <PickSlot row={row} pick={pick} />
            <span className="flex min-w-0 flex-1">
                <button
                    type="button"
                    data-consumer-open
                    onClick={() => openAgent(row, model)}
                    className={cn(NAME, "text-muted")}
                >
                    {row.name}
                </button>
            </span>
            {row.spendUsd ? (
                <span title="Estimated spend, last 10 minutes" className={cn(FIGURE, "flex-none text-muted")}>
                    {usd(row.spendUsd)}
                </span>
            ) : null}
            <button
                type="button"
                data-consumer-wake
                title="Relaunch this agent where its conversation left off"
                disabled={waking}
                onClick={wake}
                className={cn(TEXT_ACTION, !waking && ON_REACH)}
            >
                {waking ? "Waking…" : "Wake"}
            </button>
        </div>
    );
}

// the quota in full, on its own surface: at the right end of the list's last line
function UsageLink({ onOpen }: { onOpen: () => void }) {
    return (
        <button
            type="button"
            data-consumers-open-usage
            onClick={onOpen}
            className="flex flex-none cursor-pointer items-center gap-0.5 text-[12px] text-accent hover:underline"
        >
            Usage
            <ArrowRight size={11} aria-hidden />
        </button>
    );
}

// every sleeping agent as one line that counts them by project, and opens onto them under a head per project
function SleepingFold({
    rows,
    open,
    onToggle,
    picked,
    onPickAll,
    onOpenUsage,
    pick,
    model,
}: {
    rows: ConsumerRow[];
    open: boolean;
    onToggle: () => void;
    picked: ReadonlySet<string>;
    onPickAll: () => void;
    onOpenUsage: () => void;
    pick: Picking;
    model: AgentsViewModel;
}) {
    const ref = useRef<HTMLDivElement>(null);
    // the fold is the list's last line: opened under a long list, its rows would land out of sight
    useEffect(() => {
        if (open) {
            ref.current?.scrollIntoView({ block: "nearest" });
        }
    }, [open]);
    const projects = sleepingByProject(rows);
    return (
        <div ref={ref} data-consumers-sleeping className={cn("border-t border-border", open && "pb-1.5")}>
            <div className="flex h-[34px] items-center gap-2.5 px-3.5">
                <button
                    type="button"
                    data-consumers-sleeping-toggle
                    aria-expanded={open}
                    onClick={onToggle}
                    className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left text-[12.5px] text-secondary hover:text-primary"
                >
                    <span className={SLOT}>
                        <ChevronRight size={12} className={cn("text-muted", open && "rotate-90")} aria-hidden />
                    </span>
                    <span className="flex-none">{rows.length} sleeping</span>
                    {open ? null : (
                        <span className="min-w-0 truncate text-[11.5px] text-muted">
                            {projects.map((p, i) => (
                                <span key={p.project}>
                                    {i > 0 ? " · " : null}
                                    <ProjectName project={p.project} /> {p.rows.length}
                                </span>
                            ))}
                        </span>
                    )}
                </button>
                {open ? (
                    <button
                        type="button"
                        data-consumers-pick-sleeping
                        title="Select every sleeping agent, to close them together"
                        onClick={onPickAll}
                        className="flex-none cursor-pointer text-[11.5px] text-muted hover:text-primary"
                    >
                        {pickState(picked, rows) === "all" ? "Clear" : "Select all"}
                    </button>
                ) : null}
                <UsageLink onOpen={onOpenUsage} />
            </div>
            {open
                ? projects.map((p) => (
                      <div key={p.project} data-consumers-sleeping-project={p.project}>
                          {projects.length > 1 ? (
                              <div className="truncate pb-0.5 pl-[38px] pr-3 pt-1 text-[11px] text-muted">
                                  <ProjectName project={p.project} />
                              </div>
                          ) : null}
                          {p.rows.map((r) => (
                              <SleepingRow key={r.id} row={r} model={model} pick={pick} />
                          ))}
                      </div>
                  ))
                : null}
        </div>
    );
}

const HEADS: { sort: ConsumersSort; label: string; tip: string }[] = [
    { sort: "cpu", label: "CPU", tip: "Share of the whole machine's CPU. Click to rank by it" },
    { sort: "ram", label: "RAM", tip: "Memory held. Click to rank by it" },
    { sort: "spend", label: "10 min", tip: "Estimated spend, last 10 minutes. Click to rank by it" },
];

// the heads rank the list: the ↓ stands before the name, so the name keeps its place over the figures
function ColumnHeads({ sort }: { sort: ConsumersSort }) {
    return (
        <div className="mx-1 flex h-[30px] items-center gap-2.5 px-2.5 text-[11px] text-muted">
            <span className={SLOT} />
            <span className="min-w-0 flex-1">In arcterm</span>
            {HEADS.map((h) => (
                <button
                    key={h.sort}
                    type="button"
                    data-consumers-rank={h.sort}
                    aria-pressed={h.sort === sort}
                    title={h.tip}
                    onClick={() => globalStore.set(consumersOpenAtom, h.sort)}
                    className={cn(
                        COL[h.sort],
                        "cursor-pointer whitespace-nowrap focus-visible:outline focus-visible:outline-1 focus-visible:outline-accent",
                        h.sort === sort ? "font-semibold text-accent" : "hover:text-primary"
                    )}
                >
                    {h.sort === sort ? "↓ " : null}
                    {h.label}
                </button>
            ))}
            <span className={COL_ACTION} />
        </div>
    );
}

// one figure of the app bar spelled out: its name, its bar, the same percent the bar reads, and what the bar has no room for
function FigureRow({
    name,
    label,
    bar,
    value,
    tone = "text-primary",
    detail,
    title,
}: {
    name: string;
    label: ReactNode;
    bar: ReactNode;
    value: string;
    tone?: string;
    detail: ReactNode;
    title: string;
}) {
    return (
        <div
            data-consumers-figure={name}
            title={title}
            className="grid grid-cols-[46px_minmax(0,1fr)_36px_minmax(0,214px)] items-center gap-x-2.5"
        >
            <span className="flex items-center gap-1.5 text-secondary">{label}</span>
            {bar}
            <span className={cn("text-right font-semibold tabular-nums", tone)}>{value}</span>
            <span className="truncate text-[11.5px] tabular-nums text-muted">{detail}</span>
        </div>
    );
}

// arcterm with its agents in the accent, every other app beside it
function SplitBar({ bar }: { bar: MachineBar }) {
    return (
        <span aria-hidden className="flex h-[6px] gap-px overflow-hidden rounded-full bg-edge-mid">
            <span className="h-full bg-accent" style={{ width: `${bar.appPct}%` }} />
            <span className="h-full bg-ink-faint" style={{ width: `${bar.otherPct}%` }} />
        </span>
    );
}

const lines = (parts: (string | null)[]): string => parts.filter(Boolean).join("\n");

// The machine's two rows read what the app bar reads (useWorkerCapacity), so a percent here is the one clicked there; the
// panel's own reading adds arcterm's share, and stands in for the RAM when the other failed
function FiguresHeader({
    view,
    snap,
    model,
}: {
    view: ConsumersView | null;
    snap: ResMonSnapshotData | null;
    model: AgentsViewModel;
}) {
    const cap = useWorkerCapacity();
    // mounted as the panel opens, so the windows' tokens are read afresh then; the app bar reads them once a window
    const plan = useMeterItems(model);
    const manyProviders = new Set(plan.map((m) => m.provider)).size > 1;
    const arcCpuPct = snap?.ready ? snap.cpu : undefined;
    const cpuHigh = !!snap?.ready && snap.busycpu;
    const memHigh = !!snap?.ready && snap.busymem;
    const mem =
        cap ?? (view ? { totalbytes: view.totalBytes, availablebytes: view.freeBytes, cpupct: undefined } : null);
    const ramPct = mem ? ramUsedPct(mem) : null;
    const low = mem != null && lowRam(mem);
    const bar = mem
        ? ramBar({ totalBytes: mem.totalbytes, freeBytes: mem.availablebytes, inRamBytes: view?.inRamBytes })
        : null;
    const held = view?.inRamBytes ?? view?.appBytes;
    const withSwap = view ? withSwapBytes(view) : undefined;
    return (
        <div data-consumers-header className="flex flex-col gap-2 border-b border-border px-3.5 py-3 text-[12px]">
            <FigureRow
                name="cpu"
                label="CPU"
                bar={<SplitBar bar={cpuBar(cap?.cpupct, arcCpuPct)} />}
                value={(cap && cpuChipLabel(cap)) ?? "–"}
                tone={(cap != null && hotCpu(cap)) || cpuHigh ? "text-warning" : undefined}
                detail={
                    arcCpuPct === undefined ? null : (
                        <span className={cn(cpuHigh && "text-warning")}>arcterm {fmtCpu(arcCpuPct, 0)}</span>
                    )
                }
                title={lines([
                    "The whole machine's CPU over the last 5 seconds",
                    arcCpuPct === undefined
                        ? null
                        : `arcterm and its agents: ${fmtCpu(arcCpuPct, 0)}${cpuHigh ? ", high" : ""}`,
                ])}
            />
            <FigureRow
                name="ram"
                label="RAM"
                bar={<SplitBar bar={bar ?? { appPct: 0, otherPct: 0 }} />}
                value={ramPct == null ? "–" : `${Math.round(ramPct)}%`}
                tone={low || memHigh ? "text-warning" : undefined}
                detail={
                    mem == null ? (
                        "Reading…"
                    ) : (
                        <>
                            <span className={cn(low && "text-warning")}>{formatGB(mem.availablebytes)} free</span>
                            {held === undefined ? null : (
                                <>
                                    {" · "}
                                    <span className={cn(memHigh && "text-warning")}>arcterm {ramLabel(held)}</span>
                                </>
                            )}
                        </>
                    )
                }
                title={
                    mem == null
                        ? "The machine's memory"
                        : lines([
                              `${formatGB(mem.availablebytes)} free of ${formatGB(mem.totalbytes)}${low ? ", running low" : ""}`,
                              held === undefined
                                  ? null
                                  : `arcterm and its agents: ${ramLabel(held)} in RAM${memHigh ? ", high" : ""}`,
                              withSwap === undefined
                                  ? null
                                  : `With what macOS compressed or swapped out of them: ${ramLabel(withSwap)}, the figure Activity Monitor adds up`,
                              view?.agentsBytes === undefined
                                  ? null
                                  : `The agents alone: ${ramLabel(view.agentsBytes)}`,
                              view?.inRamBytes === undefined || bar == null
                                  ? null
                                  : `Other apps: ${ramLabel(bar.otherBytes)}`,
                              view == null || view.swapBytes === 0
                                  ? null
                                  : `${ramLabel(view.swapBytes)} swapped out to disk, every app's`,
                          ])
                }
            />
            {plan.map((m) => (
                <FigureRow
                    key={m.key}
                    name={m.short}
                    label={
                        <>
                            {manyProviders ? (
                                <RuntimeMark
                                    runtime={m.provider}
                                    imageClassName={cn("h-3 w-3 shrink-0", !m.first && "invisible")}
                                    className={cn("h-1.5 w-1.5 shrink-0", !m.first && "invisible")}
                                />
                            ) : null}
                            {m.short === "wk" ? "Week" : m.short}
                        </>
                    }
                    bar={<PlanBar item={m} height={6} />}
                    value={`${Math.round(m.pct)}%`}
                    tone={LEVEL_TXT[usageLevel(m.pct)]}
                    detail={m.detail}
                    title={`${providerLabel(m.provider)}'s plan\n${m.title}`}
                />
            ))}
        </div>
    );
}

// measured from the opener while open, and again when the window resizes, which moves the opener. An opener drawn
// again while the panel is open (the app bar's jobs chip after a Run now changes the queue) leaves the page, and one CSS
// hides has no box: either way the panel stays where it last hung from it, rather than drop to the corner. No opener
// (opened from code) is the app bar's right end; a window with no app bar (Float) has none, and panelPlacement keeps the
// corner there.
export function usePanelPlacement(open: boolean, opener: Element | null) {
    const [, setSize] = useState(0);
    const lastRect = useRef<{ opener: Element; rect: DOMRect } | null>(null);
    useEffect(() => {
        if (!open) {
            return;
        }
        const onResize = () => setSize((n) => n + 1);
        window.addEventListener("resize", onResize);
        return () => window.removeEventListener("resize", onResize);
    }, [open]);
    const anchor = opener ?? (open ? document.querySelector("[data-app-bar-end]") : null);
    let rect = anchor?.isConnected && anchor.getClientRects().length > 0 ? anchor.getBoundingClientRect() : null;
    if (!open || anchor == null) {
        lastRect.current = null;
    } else if (rect != null) {
        lastRect.current = { opener: anchor, rect };
    } else if (lastRect.current?.opener === anchor) {
        rect = lastRect.current.rect;
    }
    return panelPlacement(rect, { width: window.innerWidth, height: window.innerHeight });
}

export function ConsumersPanel({ model }: { model: AgentsViewModel }) {
    const sort = useAtomValue(consumersOpenAtom);
    const open = sort != null;
    const reading = useAtomValue(consumersReadingAtom);
    const agents = useAtomValue(model.agentsAtom);
    const placement = usePanelPlacement(open, useAtomValue(consumersOpenerAtom));
    const snap = useAtomValue(resmonSnapshotAtom);
    useConsumersPoll(open);
    // read at once on open, past the hidden-document gate: the panel is in view; a kill's note lasts while it is open
    useEffect(() => {
        if (open) {
            void pollResMon(true);
        } else {
            globalStore.set(resmonNotesAtom, {});
        }
    }, [open]);
    useEffect(() => {
        if (!open) {
            return;
        }
        const onKey = (e: KeyboardEvent) => {
            // a confirm over the panel owns Esc: it closes alone and the panel stays
            if (e.key !== "Escape" || modalsModel.hasOpenModals()) {
                return;
            }
            e.stopPropagation();
            close();
        };
        window.addEventListener("keydown", onKey, true);
        return () => window.removeEventListener("keydown", onKey, true);
    }, [open]);
    // the orders the panel first drew by this column, held while it is open so a new reading never moves a row: the agents
    // inside each run and the fold, and the list's own rows
    const held = useRef<{ sort: ConsumersSort; rows: string[]; items: string[] } | null>(null);
    if (held.current?.sort !== sort) {
        held.current = null;
    }
    // the rows ticked to close together, the runs folded to their head row and the sleeping agents' fold: all as they
    // first were again when the panel closes
    const [picked, setPicked] = useState<Set<string>>(() => new Set());
    const [foldedRuns, setFoldedRuns] = useState<Set<string>>(() => new Set());
    const [sleepingOpen, setSleepingOpen] = useState(false);
    useEffect(() => {
        if (!open) {
            setPicked(new Set());
            setFoldedRuns(new Set());
            setSleepingOpen(false);
        }
    }, [open]);
    const openUsage = () => {
        close();
        globalStore.set(model.surfaceAtom, "usage");
    };
    const ready = !!snap?.ready;
    let view: ConsumersView | null = null;
    let items: ConsumersItem[] = [];
    if (reading.data != null && sort != null) {
        const ranked = holdOrder(buildConsumers(reading.data, agents, sort, snap), held.current?.rows ?? null);
        const list = listItems(ranked.view, sort, held.current?.items ?? null);
        view = ranked.view;
        items = list.items;
        // by CPU there is no order to hold until the second sample reads one
        held.current = sort === "cpu" && !ready ? null : { sort, rows: ranked.order, items: list.order };
    }
    const sleeping = view?.groups.find((g) => g.key === SLEEPING_GROUP)?.rows ?? [];
    const chosen = view != null ? pickedRows(view, picked) : [];
    const pick: Picking = {
        picked,
        any: chosen.length > 0,
        toggle: (id) => setPicked((p) => toggleInSet(p, id)),
    };
    const toggleSleeping = () => {
        // a folded agent's tick is out of sight, so folding drops it: Close never takes a row you cannot see
        if (sleepingOpen) {
            const ids = new Set(sleeping.map((r) => r.id));
            setPicked((p) => new Set([...p].filter((id) => !ids.has(id))));
        }
        setSleepingOpen(!sleepingOpen);
    };
    // the ticked agents close at once when none of them is working; their conversations stay under Conversations
    const closePicked = () => confirmCloseAgents(chosen, "consumers panel (ticked)", () => setPicked(new Set()));
    return (
        <>
            {open ? <div data-consumers-backdrop className="fixed inset-0 z-50" onClick={close} /> : null}
            <PopoverReveal
                open={open}
                origin={placement.origin}
                // it hangs from the control that opened it (the app bar's figures), wherever that sits
                style={{
                    right: placement.right,
                    top: placement.top,
                    bottom: placement.bottom,
                    width: CONSUMERS_WIDTH,
                    maxWidth: PANEL_MAX_WIDTH,
                }}
                className="fixed z-[60] overflow-hidden rounded-lg border border-edge-strong frost shadow-popover"
            >
                <div data-consumers-panel data-sort={sort ?? ""} role="dialog" aria-label="Consumers">
                    <FiguresHeader view={view} snap={snap} model={model} />
                    {reading.failed ? (
                        <div data-consumers-stale className="px-3.5 py-1.5 text-[11.5px] text-warning">
                            {staleLine(reading.lastOkMs)}
                        </div>
                    ) : null}
                    <div
                        data-consumers-list
                        className={cn("max-h-[56vh] overflow-y-auto", reading.failed && "opacity-60")}
                    >
                        {view == null || sort == null ? (
                            <div data-consumers-loading className="flex flex-col gap-2 px-3.5 py-2.5">
                                <SkeletonLine className="w-3/4" />
                                <SkeletonLine className="w-2/3" />
                            </div>
                        ) : (
                            <>
                                {view.groups.length === 0 ? (
                                    <div data-consumers-empty className="px-3.5 pt-2.5 text-[12px] text-muted">
                                        No agents running.
                                    </div>
                                ) : null}
                                <ColumnHeads sort={sort} />
                                <div className="pb-1.5">
                                    {items.map((i) =>
                                        i.kind === "own" ? (
                                            <OwnRow key={i.key} own={i.own} sort={sort} />
                                        ) : i.kind === "agent" ? (
                                            <AgentRow
                                                key={i.key}
                                                row={i.row}
                                                model={model}
                                                ready={ready}
                                                sort={sort}
                                                pick={pick}
                                            />
                                        ) : (
                                            <RunRows
                                                key={i.key}
                                                group={i.group}
                                                open={!foldedRuns.has(i.key)}
                                                onToggle={() => setFoldedRuns((s) => toggleInSet(s, i.key))}
                                                ready={ready}
                                                sort={sort}
                                                pick={pick}
                                                model={model}
                                            />
                                        )
                                    )}
                                </div>
                                {sleeping.length > 0 ? (
                                    <SleepingFold
                                        rows={sleeping}
                                        open={sleepingOpen}
                                        onToggle={toggleSleeping}
                                        picked={picked}
                                        onPickAll={() => setPicked((p) => togglePickAll(p, sleeping))}
                                        onOpenUsage={openUsage}
                                        pick={pick}
                                        model={model}
                                    />
                                ) : (
                                    <div className="flex h-[34px] items-center justify-end border-t border-border px-3.5">
                                        <UsageLink onOpen={openUsage} />
                                    </div>
                                )}
                            </>
                        )}
                    </div>
                    {chosen.length > 0 ? (
                        <div
                            data-consumers-pickbar
                            className="flex items-center gap-2 border-t border-border px-3.5 py-2"
                        >
                            <span className="flex-1 text-[12px] text-muted">
                                <span className="tabular-nums text-secondary">{chosen.length}</span> selected
                            </span>
                            <DialogButton
                                className="px-[10px] py-[5px] text-[12px]"
                                onClick={() => setPicked(new Set())}
                            >
                                Clear
                            </DialogButton>
                            <DialogButton
                                variant="primary"
                                data-consumers-close-picked
                                className="px-[10px] py-[5px] text-[12px]"
                                onClick={closePicked}
                            >
                                {closePickedLabel(chosen)}
                            </DialogButton>
                        </div>
                    ) : null}
                    {view != null ? <OfficeLine /> : null}
                </div>
            </PopoverReveal>
        </>
    );
}
