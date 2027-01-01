// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The cockpit's side of the menu bar / tray popover (spec 2026-10-15-tray-popover-design.md): it keeps the icon's
// count, red dot, CPU and memory free current (set_tray_status), and while the popover is open it sends it a TraySnapshot built from
// the cockpit's own stores and carries out what trayActPlan decides for each TrayAct it sends back. The host keeps the
// popover's page between opens and loads it on a hover, so the page's hello (loaded) and tray:shown (on screen) differ:
// a hello gets one reading and one snapshot, so the page shows filled at the click. The host
// (src-tauri/src/tray.rs) handles close, restart, quit, show log and the OS's monitor itself. Mounted once in the
// cockpit shell, which lives as long as arcterm does, folded into Sprout or not.

import { pushToast } from "@/app/cockpit/notificationstore";
import { getSettingsKeyAtom } from "@/app/store/global";
import { globalStore } from "@/app/store/jotaiStore";
import { waveEventSubscribeSingle } from "@/app/store/wps";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import type { AgentsViewModel } from "@/app/view/agents/agents";
import { attentionAtom } from "@/app/view/agents/attentionstore";
import { channelMessagesAtom } from "@/app/view/agents/channelsstore";
import { useChristmasDecor } from "@/app/view/agents/christmasstore";
import { consumersReadingAtom, loadConsumers, useConsumersPoll } from "@/app/view/agents/consumersstore";
import { floatMiniAtom, restoreFromSprout } from "@/app/view/agents/floatstore";
import { openSettingsSection } from "@/app/view/agents/settingsstore";
import { cleanToast } from "@/app/view/agents/storagemodel";
import { cleanStorage, storageReportAtom, useStorageReport } from "@/app/view/agents/storagestore";
import { usePlanDonuts } from "@/app/view/agents/usagemeters";
import { openTarget } from "@/app/view/jarvis/openref";
import { runAct } from "@/app/view/jarvis/petactrun";
import { queueRows } from "@/app/view/jarvis/petpeekmodel";
import { petActStateAtom } from "@/app/view/jarvis/petstore";
import { waitsHere } from "@/app/view/jarvis/waitsmodel";
import { showLibrary } from "@/app/view/library/librarystore";
import { isMacOS, isWindows } from "@/util/platformutil";
import { fireAndForget } from "@/util/util";
import { invoke } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useAtomValue } from "jotai";
import { useEffect, useMemo, useRef, useState } from "react";
import { jobQueueAtom } from "./jobqueuestore";
import { trayActPlan, type TrayStep } from "./trayactmodel";
import { trayBadge, trayCpu, trayMemFree, traySnapshot, type TrayActed } from "./traysnapshot";
import type { TrayAct, TrayPage } from "./traytypes";

const MACHINE_POLL_MS = 1000;
// how often a shut popover's bridge asks wavesrv something cheap, so "Last heard" is current when wavesrv dies
const HEARTBEAT_MS = 15_000;

// raises the main window (and brings it back from Sprout); the Sidecar bridge raises it the same way after an open
export async function showMain(model: AgentsViewModel): Promise<void> {
    if (globalStore.get(floatMiniAtom)) {
        await restoreFromSprout(model);
    }
    const win = getCurrentWindow();
    try {
        await win.unminimize();
        await win.show();
        await win.setFocus();
    } catch {
        // the browser app has no window to raise
    }
}

async function clean(step: Extract<TrayStep, { kind: "clean" }>): Promise<void> {
    try {
        const result = await cleanStorage(step.category, step.itemids, { olderthandays: step.olderthandays });
        pushToast({
            title: "Storage",
            message: cleanToast(result),
            level: result.skipped?.length ? "warn" : "info",
        });
    } catch (e) {
        pushToast({ title: "Storage", message: `Couldn't clean: ${String(e)}`, level: "error" });
    }
}

async function stop(step: Extract<TrayStep, { kind: "stop" }>): Promise<void> {
    try {
        await RpcApi.StopProcessCommand(TabRpcClient, { blockid: step.blockid, pid: step.pid });
    } catch (e) {
        // a refusal (the process exited, or its pid is no longer under the agent) comes back as the message to show
        pushToast({ title: "Free up", message: String(e), level: "warn" });
    }
    await loadConsumers();
}

export function TrayBridge({ model }: { model: AgentsViewModel }) {
    const items = useAtomValue(attentionAtom);
    const agents = useAtomValue(model.agentsAtom);
    const messages = useAtomValue(channelMessagesAtom);
    // this machine's: the urgent ones are the rows and the icon's count, the rest one "can wait" line (waitsmodel.ts)
    const waits = useMemo(() => waitsHere(items), [items]);
    const peekRows = useMemo(() => queueRows(waits.urgent, agents, messages), [waits, agents, messages]);
    const canWait = useMemo(() => waits.slow.map((i) => i.kind), [waits]);
    // what each press on a waiting row did; the ref is what a second press reads before React has drawn the first
    const [acted, setActed] = useState<Record<string, TrayActed>>({});
    const actedNow = useRef(acted);
    const trayOn = (useAtomValue(getSettingsKeyAtom("app:tray")) as boolean | undefined) ?? true;
    const memOn = (useAtomValue(getSettingsKeyAtom("app:traymemory")) as boolean | undefined) ?? true;
    const cpuOn = (useAtomValue(getSettingsKeyAtom("app:traycpu")) as boolean | undefined) ?? true;
    const [pressure, setPressure] = useState("");
    const [cpuPct, setCpuPct] = useState<number | null>(null);
    const [memAvailable, setMemAvailable] = useState(0);
    const [open, setOpen] = useState(false);
    // bumped once the reading a page's hello asked for is in: that snapshot goes to the page, shown or not
    const [fed, setFed] = useState(0);
    const [page, setPage] = useState<TrayPage>("main");
    const [machine, setMachine] = useState<MachineStatsData | null>(null);
    // when wavesrv last answered (the heartbeat, the machine poll or a memory-pressure event): the popover's offline
    // page shows it, frozen once wavesrv has gone
    const [heardAt, setHeardAt] = useState<number | null>(null);
    const jobQueue = useAtomValue(jobQueueAtom);
    const donuts = usePlanDonuts(model);
    const storage = useStorageReport(false);
    const consumers = useAtomValue(consumersReadingAtom).data;
    const now = useAtomValue(model.nowAtom);
    // the memory bar's split, and Free up's list: about 24 ms of wavesrv's CPU a read with 10 agents (2027-01-01), every
    // 5 s, and only while the popover shows one of the two
    useConsumersPoll(open && page !== "storage");

    // the CPU beside a Mac's icon: wavesrv sends each new whole percent, and the app bar takes the same event
    // (workercapacitystore.ts), so the two agree and nothing here polls; no subscription while the figure is off
    const cpuShown = trayOn && cpuOn && isMacOS();
    useEffect(() => {
        if (!cpuShown) {
            return;
        }
        RpcApi.GetMachineStatsCommand(TabRpcClient)
            .then((m) => setCpuPct((had) => had ?? m.cpupct ?? null))
            .catch(() => {});
        const off = waveEventSubscribeSingle({
            eventType: "machinecpu",
            handler: (e) => {
                const pct = (e.data as MachineCpuData)?.pct ?? null;
                setCpuPct(pct);
                // the popover's card, under the icon, at once too rather than on its next poll
                setMachine((m) => (m == null || pct == null ? m : { ...m, cpupct: pct }));
            },
        });
        return () => {
            off();
            setCpuPct(null); // a figure switched back on starts from a fresh reading
        };
    }, [cpuShown]);

    // the icon's red dot and memory free: one reading at start, then each change wavesrv publishes (the memory by a
    // tenth of a GiB, read every 10 s)
    useEffect(() => {
        RpcApi.GetMachineStatsCommand(TabRpcClient)
            .then((m) => {
                setPressure(m.pressure);
                setMemAvailable(m.memavailable);
                setHeardAt(Date.now());
            })
            .catch(() => {});
        return waveEventSubscribeSingle({
            eventType: "memorypressure",
            handler: (e) => {
                const data = e.data as MemoryPressureData;
                setPressure(data?.level ?? "");
                setMemAvailable(data?.memavailable ?? 0);
                setHeardAt(Date.now());
            },
        });
    }, []);

    // WaveInfoCommand answers from memory, so unlike GetMachineStatsCommand it does not keep the CPU sampler running
    // while the popover is shut
    useEffect(() => {
        const t = setInterval(() => {
            RpcApi.WaveInfoCommand(TabRpcClient)
                .then(() => setHeardAt(Date.now()))
                .catch(() => {});
        }, HEARTBEAT_MS);
        return () => clearInterval(t);
    }, []);

    const badge = trayBadge(peekRows, pressure);
    const memFree = trayMemFree(memOn, memAvailable);
    const cpu = trayCpu(cpuOn, isMacOS(), cpuPct);
    // a Mac's menu bar wears the Christmas mark while the decor shows (trayicon.rs mac_xmas_icon)
    const xmas = useChristmasDecor();
    useEffect(() => {
        void invoke("set_tray_status", {
            count: badge.count,
            alert: badge.alert,
            cpu,
            memFree,
            visible: trayOn,
            xmas,
        }).catch(() => {});
    }, [badge.count, badge.alert, cpu, memFree, trayOn, xmas]);

    useEffect(() => {
        if (!open) {
            return;
        }
        let live = true;
        const read = () =>
            RpcApi.GetMachineStatsCommand(TabRpcClient)
                .then((m) => {
                    if (live) {
                        setMachine(m);
                        setPressure(m.pressure);
                        setHeardAt(Date.now());
                    }
                })
                .catch(() => {});
        void read();
        const t = setInterval(read, MACHINE_POLL_MS);
        return () => {
            live = false;
            clearInterval(t);
        };
    }, [open]);

    const platform = isMacOS() ? "mac" : isWindows() ? "win" : "other";
    const snapshot = useMemo(
        () =>
            traySnapshot({
                platform,
                machine,
                jobQueue,
                agents,
                peekRows,
                canWait,
                acted,
                donuts,
                storage,
                consumers,
                heardAt,
                now,
            }),
        [platform, machine, jobQueue, agents, peekRows, canWait, acted, donuts, storage, consumers, heardAt, now]
    );
    const sentFed = useRef(0);
    useEffect(() => {
        if (open || fed !== sentFed.current) {
            sentFed.current = fed;
            void emit("tray:snapshot", snapshot).catch(() => {});
        }
    }, [open, fed, snapshot]);

    // the act handler reads the latest rows, jobs and report through a ref, so the listener is registered once
    const latest = useRef({ peekRows, agents, jobQueue });
    latest.current = { peekRows, agents, jobQueue };
    useEffect(() => {
        const readMachine = () =>
            RpcApi.GetMachineStatsCommand(TabRpcClient)
                .then((m) => {
                    setMachine(m);
                    setPressure(m.pressure);
                    setHeardAt(Date.now());
                })
                .catch(() => {});
        const mark = (key: string, a: TrayActed) => {
            const here = new Set(latest.current.peekRows.map((r) => r.key));
            const kept = Object.entries(actedNow.current).filter(([k]) => here.has(k)); // a row that left takes its entry
            actedNow.current = { ...Object.fromEntries(kept), [key]: a };
            setActed(actedNow.current);
        };
        // one press a row at a time: a second one while the first is on its way would answer twice
        const settle = async ({ key, since, label, act }: Extract<TrayStep, { kind: "settle" }>) => {
            const prior = actedNow.current[key];
            if (prior?.since === since && (prior.status === "running" || (prior.status === "done" && label != null))) {
                return;
            }
            mark(key, { since, label, status: "running", error: "" });
            await runAct(model, act);
            const said = globalStore.get(petActStateAtom)[act.id];
            mark(
                key,
                said?.status === "error"
                    ? { since, label, status: "error", error: said.text || "It did not go through" }
                    : { since, label, status: "done", error: "" }
            );
        };
        // between tray:shown and tray:closed; a reading that lands after the close must not reopen the feed
        let shown = false;
        const carryOut = async (step: TrayStep) => {
            switch (step.kind) {
                case "hello":
                    await readMachine();
                    setFed((n) => n + 1);
                    return;
                case "page":
                    setPage(step.page);
                    return;
                case "nothing":
                    return;
                case "settings":
                    openSettingsSection(model, step.section);
                    return;
                case "surface":
                    globalStore.set(model.surfaceAtom, step.surface);
                    return;
                case "gallery":
                    showLibrary(model, "canvases");
                    return;
                case "act":
                    await runAct(model, step.act);
                    return;
                case "settle":
                    await settle(step);
                    return;
                case "target":
                    await openTarget(model, step.target);
                    return;
                case "run-now":
                    await RpcApi.JobQueueRunNowCommand(TabRpcClient, { id: step.id });
                    return;
                case "skip":
                    await RpcApi.JobQueueSkipCommand(TabRpcClient, { id: step.id });
                    return;
                case "config":
                    await RpcApi.SetConfigCommand(TabRpcClient, step.patch);
                    return;
                case "stop":
                    await stop(step);
                    return;
                case "clean":
                    await clean(step);
                    return;
            }
        };
        const onAct = (a: TrayAct) => {
            const plan = trayActPlan(a, {
                ...latest.current,
                storage: globalStore.get(storageReportAtom),
                now: Date.now(),
            });
            if (plan == null) {
                return; // close, restart, quit, show log, the OS's monitor: the host's
            }
            fireAndForget(async () => {
                if (plan.raise) {
                    await showMain(model);
                }
                await carryOut(plan.step);
            });
        };
        const offs = [
            listen<TrayAct>("tray:act", (e) => onAct(e.payload)),
            listen("tray:shown", () => {
                shown = true;
                // a fresh reading before the first snapshot: the bridge's last one is from the previous open, and the
                // kept page would show its CPU load as now
                fireAndForget(async () => {
                    await readMachine();
                    if (shown) {
                        setOpen(true);
                        setPage("main");
                    }
                });
            }),
            listen("tray:closed", () => {
                shown = false;
                setOpen(false);
                setPage("main");
            }),
        ];
        return () => offs.forEach((p) => void p.then((off) => off()));
    }, [model]);

    return null;
}
