// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Consumers panel (spec 2026-10-08-consumers-panel-design.md; redrawn 2027-01-01). Its header says where the machine's
// RAM is: free, and a bar of arcterm against every other app. Under it one list, heaviest first, of everything arcterm
// runs: the agents you opened, each run under a head row of its title and sums (its chevron folds its agents), and
// arcterm's own processes, which offer no action. A row has its CPU, its spend of the last 10 minutes, its RAM with a bar
// against the heaviest row, the heaviest command it runs, and every action (kill that command, → Sonnet, Sleep, Stop) in
// one ⋯ menu; its model and tokens are in the tooltip. The sleeping agents hold nothing, so they are one folded line that
// counts them by project. Opened from the app bar's CPU and RAM box (ranked by RAM) and the plan-usage meters (by tokens).
// Rows are ranked when it opens and keep their place while it is open. consumers.ts decides; this draws.

import { pushToast } from "@/app/cockpit/notificationstore";
import { busyWords, fmtCpu, fmtMem } from "@/app/cockpit/resmon";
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
import { useEffect, useRef, useState } from "react";
import { sendDagAction } from "../orchestrate/dagsend";
import { confirmCloseAgents, confirmCloseSession } from "./agentactions";
import type { AgentsViewModel } from "./agents";
import { sleepWithConfirm, wakeAgent, wakeErrorToast } from "./agentsleep";
import { toggleInSet } from "./cockpitsurfacemodel";
import {
    buildConsumers,
    canPick,
    closePickedLabel,
    CONSUMERS_WIDTH,
    holdOrder,
    listItems,
    PANEL_MAX_WIDTH,
    panelPlacement,
    pickedRows,
    pickState,
    ramBar,
    ramLabel,
    ramShares,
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
    type ConsumersView,
    type OwnUsage,
} from "./consumers";
import { consumersOpenAtom, consumersOpenerAtom, consumersReadingAtom, useConsumersPoll } from "./consumersstore";
import { officeAnimation, officeAnimationAtom } from "./officestore";
import { ProjectName } from "./projectnametext";
import { TickBox } from "./tickbox";
import { usePlanDonuts } from "./usagemeters";
import { fmt, usd } from "./usagestats";
import { useWaking } from "./wakingstore";
import { formatGB, LOW_RAM_BYTES } from "./workercapacity";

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
const COL_CPU = "w-[42px] flex-none text-right";
const COL_SPEND = "w-[62px] flex-none text-right";
const COL_RAM = "w-[112px] flex-none";
const COL_ACTION = "w-[22px] flex-none";
const FIGURE = "text-[12px] tabular-nums";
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

type RamShare = (bytes: number | undefined) => number;

// a row's RAM and its bar; the fill is a transform, so a new reading moves it without laying the list out again
function RamCell({ bytes, share }: { bytes?: number; share: RamShare }) {
    return (
        <span data-consumer-ram className={cn(COL_RAM, FIGURE, "flex items-center gap-2")}>
            <span aria-hidden className="h-[4px] flex-1 overflow-hidden rounded-full bg-edge-mid">
                <span
                    className="block h-full origin-left bg-accent transition-transform motion-reduce:transition-none"
                    style={{ transform: `scaleX(${share(bytes)})` }}
                />
            </span>
            <span className="w-[52px] flex-none text-right text-primary">
                {bytes === undefined ? "–" : ramLabel(bytes)}
            </span>
        </span>
    );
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
    share,
    pick,
    inRun,
}: {
    row: ConsumerRow;
    model: AgentsViewModel;
    ready: boolean;
    share: RamShare;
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
                <span data-consumer-cpu className={cn(COL_CPU, FIGURE, "text-secondary")}>
                    {row.work == null || !ready ? "–" : fmtCpu(row.work.cpu)}
                </span>
                <span
                    data-consumer-tokens
                    title={
                        row.burn
                            ? "Estimated spend, last 10 minutes: spending fastest"
                            : "Estimated spend, last 10 minutes"
                    }
                    className={cn(
                        COL_SPEND,
                        FIGURE,
                        "whitespace-nowrap",
                        row.burn ? "text-warning" : row.spendUsd ? "text-secondary" : "text-ink-faint"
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
                <RamCell bytes={row.ramBytes} share={share} />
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
// be pressed
function OwnRow({ own, share }: { own: OwnUsage; share: RamShare }) {
    return (
        <div data-consumers-own={own.label} title={OWN_TIP[own.label]} className={ROW}>
            <span className={SLOT} />
            <span className="min-w-0 flex-1 truncate text-[12.5px] text-muted">{own.label}</span>
            <RamCell bytes={own.bytes} share={share} />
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
    share,
    pick,
    model,
}: {
    group: ConsumerGroup;
    open: boolean;
    onToggle: () => void;
    ready: boolean;
    share: RamShare;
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
                <span className={cn(COL_CPU, FIGURE, "text-secondary")}>
                    {t.cpu === undefined || !ready ? "–" : fmtCpu(t.cpu)}
                </span>
                <span className={cn(COL_SPEND, FIGURE, "whitespace-nowrap text-secondary")}>
                    {t.tokens === undefined ? "–" : usd(t.spendUsd ?? 0)}
                </span>
                <RamCell bytes={t.ramBytes} share={share} />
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
                        <AgentRow key={r.id} row={r} model={model} ready={ready} share={share} pick={pick} inRun />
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

// every sleeping agent as one line that counts them by project, and opens onto them under a head per project
function SleepingFold({
    rows,
    open,
    onToggle,
    picked,
    onPickAll,
    pick,
    model,
}: {
    rows: ConsumerRow[];
    open: boolean;
    onToggle: () => void;
    picked: ReadonlySet<string>;
    onPickAll: () => void;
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

function ColumnHeads() {
    return (
        <div aria-hidden className="mx-1 flex items-center gap-2.5 px-2.5 pb-1 pt-2 text-[11px] text-muted">
            <span className={SLOT} />
            <span className="min-w-0 flex-1">In arcterm</span>
            <span className={COL_CPU}>CPU</span>
            <span className={COL_SPEND} title="Estimated spend, last 10 minutes">
                10 min
            </span>
            <span className={cn(COL_RAM, "text-right")}>RAM</span>
            <span className={COL_ACTION} />
        </div>
    );
}

const SWATCH = "h-[7px] w-[7px] flex-none rounded-[2px]";

// where the machine's RAM is: what is free in words, a bar of all of it (arcterm with its agents, every other app, free),
// and the two shares named. Loading, it holds its height, so the first reading moves nothing
function MemoryHeader({
    view,
    snap,
    fiveHour,
    onOpenUsage,
}: {
    view: ConsumersView | null;
    snap: ResMonSnapshotData | null;
    fiveHour?: number;
    onOpenUsage: () => void;
}) {
    const bar = view ? ramBar(view) : null;
    const withSwap = view ? withSwapBytes(view) : undefined;
    const low = view != null && view.freeBytes < LOW_RAM_BYTES;
    const busy = snap?.ready ? busyWords(snap) : null;
    const figure = cn("tabular-nums", busy ? "font-semibold text-warning" : "text-primary");
    const arcTip = [
        "What arcterm and its agents use: memory, and CPU as a share of all cores",
        view?.agentsBytes === undefined ? null : `Agents: ${ramLabel(view.agentsBytes)}`,
        withSwap === undefined
            ? null
            : `With what macOS compressed or swapped out of them, ${ramLabel(withSwap)}: the figure Activity Monitor adds up`,
    ]
        .filter(Boolean)
        .join("\n");
    return (
        <div className="flex flex-col gap-2 border-b border-border px-3.5 pb-3 pt-2.5 text-[12px] text-muted">
            <div className="flex items-baseline gap-3.5">
                <span
                    data-consumers-header
                    title={
                        view && view.swapBytes > 0
                            ? `${ramLabel(view.swapBytes)} swapped out to disk, every app's`
                            : undefined
                    }
                    className={cn("min-w-0 flex-1 truncate", low && "text-warning")}
                >
                    {view ? (
                        <>
                            <span
                                className={cn(
                                    "text-[15px] font-semibold tabular-nums",
                                    low ? "text-warning" : "text-primary"
                                )}
                            >
                                {formatGB(view.freeBytes)}
                            </span>
                            {` free of ${formatGB(view.totalBytes)}`}
                            {low ? " · running low" : null}
                        </>
                    ) : (
                        <span className="text-[15px]">Reading…</span>
                    )}
                </span>
                {fiveHour != null ? (
                    <span data-consumers-quota title="Claude's 5-hour plan window used">
                        5h <span className="tabular-nums text-primary">{`${Math.round(fiveHour)}%`}</span>
                    </span>
                ) : null}
                <button
                    type="button"
                    data-consumers-open-usage
                    onClick={onOpenUsage}
                    className="flex cursor-pointer items-center gap-0.5 text-accent hover:underline"
                >
                    Usage
                    <ArrowRight size={11} aria-hidden />
                </button>
            </div>
            <div aria-hidden className="flex h-[8px] gap-px overflow-hidden rounded-full bg-edge-mid">
                <span className="h-full bg-accent" style={{ width: `${bar?.appPct ?? 0}%` }} />
                <span className="h-full bg-ink-faint" style={{ width: `${bar?.otherPct ?? 0}%` }} />
            </div>
            <div className="flex items-center gap-x-4 text-[11.5px]">
                <span
                    data-consumers-arc
                    title={arcTip}
                    className={cn("flex min-w-0 items-center gap-1.5", busy && "text-warning-soft")}
                >
                    <span aria-hidden className={cn(SWATCH, "bg-accent")} />
                    <span className="truncate">
                        arcterm{" "}
                        {withSwap === undefined ? (
                            <span className={figure}>
                                {view?.appBytes === undefined ? "—" : ramLabel(view.appBytes)}
                            </span>
                        ) : (
                            <>
                                <span className={figure}>{ramLabel(view?.inRamBytes ?? 0)}</span>
                                {` in RAM · ${ramLabel(withSwap)} with swap`}
                            </>
                        )}
                        {snap?.ready ? (
                            <>
                                {" · "}
                                <span data-consumers-cpu className={figure}>
                                    {fmtCpu(snap.cpu, 0)}
                                </span>
                                {" CPU"}
                            </>
                        ) : null}
                        {busy ? ` · ${busy}` : null}
                    </span>
                </span>
                <span data-consumers-other className="flex flex-none items-center gap-1.5">
                    <span aria-hidden className={cn(SWATCH, "bg-ink-faint")} />
                    <span>
                        Other apps{" "}
                        <span className="tabular-nums text-primary">{bar ? ramLabel(bar.otherBytes) : "—"}</span>
                    </span>
                </span>
            </div>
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
    const fiveHour = usePlanDonuts(model).find((d) => d.provider === "claude")?.fivehour.pct;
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
    // the orders the panel first drew, held while it is open so a new reading never moves a row: the agents inside each
    // run and the fold, and the list's own rows
    const heldOrder = useRef<string[] | null>(null);
    const heldItems = useRef<string[] | null>(null);
    if (!open) {
        heldOrder.current = null;
        heldItems.current = null;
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
    let view: ConsumersView | null = null;
    let items: ConsumersItem[] = [];
    if (reading.data != null && sort != null) {
        const held = holdOrder(buildConsumers(reading.data, agents, sort, snap), heldOrder.current);
        view = held.view;
        heldOrder.current = held.order;
        const list = listItems(view, sort, heldItems.current);
        items = list.items;
        heldItems.current = list.order;
    }
    const ready = !!snap?.ready;
    const share = ramShares(items);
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
                // it hangs from the control that opened it (the app bar's usage button), wherever that sits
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
                    <MemoryHeader view={view} snap={snap} fiveHour={fiveHour} onOpenUsage={openUsage} />
                    {reading.failed ? (
                        <div data-consumers-stale className="px-3.5 py-1.5 text-[11.5px] text-warning">
                            {staleLine(reading.lastOkMs)}
                        </div>
                    ) : null}
                    <div
                        data-consumers-list
                        className={cn("max-h-[56vh] overflow-y-auto", reading.failed && "opacity-60")}
                    >
                        {view == null ? (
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
                                <ColumnHeads />
                                <div className="pb-1.5">
                                    {items.map((i) =>
                                        i.kind === "own" ? (
                                            <OwnRow key={i.key} own={i.own} share={share} />
                                        ) : i.kind === "agent" ? (
                                            <AgentRow
                                                key={i.key}
                                                row={i.row}
                                                model={model}
                                                ready={ready}
                                                share={share}
                                                pick={pick}
                                            />
                                        ) : (
                                            <RunRows
                                                key={i.key}
                                                group={i.group}
                                                open={!foldedRuns.has(i.key)}
                                                onToggle={() => setFoldedRuns((s) => toggleInSet(s, i.key))}
                                                ready={ready}
                                                share={share}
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
                                        pick={pick}
                                        model={model}
                                    />
                                ) : null}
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
