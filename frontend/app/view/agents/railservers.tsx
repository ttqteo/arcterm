// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The details rail's Servers section: the processes listening in the agent's project (pkg/devservers), one row each,
// a failed read as one muted line above them. Polled by devserversstore.ts; labels and log matching are
// devserversmodel.ts. A row opens a port's page in the panel's Page tab (Ctrl+click, the browser) and, for a server this agent started with a background
// command, that command's output, or, for one running in an arcterm terminal, that terminal with its search box
// open (terminallog.ts); it also pins it as an app (Setup → Tools, filled from it), copies and stops the process.

import { getApi } from "@/app/store/global";
import { isMacOS } from "@/util/platformutil";
import { fireAndForget } from "@/util/util";
import { Copy, FileText, Pin, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { openFileInPanel } from "./agentrailstore";
import type { AgentsViewModel } from "./agents";
import { pinServerAsApp } from "./appsuggeststore";
import {
    copyText,
    matchLogTask,
    ownerLabel,
    portsLabel,
    serverLabel,
    serverUrl,
    stopRefusal,
    terminalLog,
    uptimeLabel,
    type DevServerRow,
    type TerminalLog,
} from "./devserversmodel";
import { forgetDevServer, stopDevServer } from "./devserversstore";
import { pageClickTarget, pageClickTip } from "./pagemodel";
import { openPage } from "./pagestore";
import { openTerminalLog } from "./terminallog";
import type { BackgroundTask } from "./transcriptprojection";

// how long a first click on Stop waits for the second
const STOP_CONFIRM_MS = 3000;

export const ACTION_BTN =
    "flex h-[18px] min-w-[18px] cursor-pointer items-center justify-center rounded-[5px] px-[3px] text-muted hover:bg-surface-hover hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
// Stop is destructive, so it reads red before it is ever clicked
const STOP_BTN =
    "flex h-[18px] min-w-[18px] cursor-pointer items-center justify-center rounded-[5px] px-[3px] text-error hover:bg-error/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

// Stop asks twice: the first click turns it into `confirmLabel` for STOP_CONFIRM_MS, the second runs `onStop`.
// `onConfirmingChange` lets a row keep its actions visible while it waits.
export function ServerStopButton({
    confirmLabel,
    onStop,
    onConfirmingChange,
}: {
    confirmLabel: string;
    onStop: () => void;
    onConfirmingChange?: (confirming: boolean) => void;
}) {
    const [confirming, setConfirmingState] = useState(false);
    const confirmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const setConfirming = (c: boolean) => {
        setConfirmingState(c);
        onConfirmingChange?.(c);
    };
    useEffect(
        () => () => {
            if (confirmTimer.current != null) {
                clearTimeout(confirmTimer.current);
            }
        },
        []
    );
    const stop = () => {
        if (!confirming) {
            setConfirming(true);
            confirmTimer.current = setTimeout(() => setConfirming(false), STOP_CONFIRM_MS);
            return;
        }
        if (confirmTimer.current != null) {
            clearTimeout(confirmTimer.current);
        }
        setConfirming(false);
        onStop();
    };
    return (
        <button
            type="button"
            data-dev-server-stop
            title={confirming ? "Click again to stop it" : "Stop it and what it started"}
            aria-label={confirming ? "Confirm stop" : "Stop"}
            onClick={stop}
            className={
                confirming
                    ? "flex h-[18px] min-w-[18px] cursor-pointer items-center justify-center rounded-[5px] border border-error/30 px-[6px] text-[10.5px] font-semibold text-error hover:bg-error/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    : STOP_BTN
            }
        >
            {confirming ? confirmLabel : <Square size={12} aria-hidden />}
        </button>
    );
}

// One listening process: its ports (each opens the Page tab), what it runs and for how long, then its PID and who
// started it. Log, Copy and Stop appear on the second line while the row is hovered or focused; Stop asks twice.
function DevServerItem({
    onOpenPort,
    row,
    now,
    logTask,
    onOpenLog,
    termLog,
    onOpenTermLog,
    onPin,
}: {
    onOpenPort: (url: string, e: { ctrlKey: boolean; metaKey: boolean }) => void;
    row: DevServerRow;
    now: number;
    logTask: BackgroundTask | undefined;
    onOpenLog: (task: BackgroundTask, title: string) => void;
    termLog: TerminalLog | null;
    onOpenTermLog: (log: TerminalLog) => void;
    onPin: (row: DevServerRow) => void;
}) {
    const [confirming, setConfirming] = useState(false);
    // a refused Stop (access denied, a process another user started) says why on the row; one that finds the process
    // already gone only drops it
    const [stopError, setStopError] = useState<string | null>(null);
    const stop = async () => {
        setStopError(null);
        try {
            await stopDevServer(row);
        } catch (e) {
            const refusal = stopRefusal(e);
            if (refusal.kind === "exited") {
                forgetDevServer(row);
            } else {
                setStopError(refusal.text);
            }
        }
    };
    return (
        <div
            data-dev-server={row.pid}
            className="group/server flex items-start gap-[10px] rounded-[8px] bg-surface-raised px-[11px] py-[8px]"
        >
            <span className="mt-[5px] h-[6px] w-[6px] shrink-0 rounded-full bg-success" />
            <div className="flex min-w-0 flex-1 flex-col gap-[2px]">
                <div className="flex min-w-0 items-baseline gap-[6px]">
                    {row.ports.map((port) => (
                        <button
                            key={port}
                            type="button"
                            data-dev-server-port={port}
                            title={pageClickTip(serverUrl(port), isMacOS())}
                            onClick={(e) => onOpenPort(serverUrl(port), e)}
                            className="shrink-0 cursor-pointer rounded-[4px] text-[11.5px] tabular-nums font-semibold text-accent-soft hover:bg-surface-hover hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                        >
                            {portsLabel([port])}
                        </button>
                    ))}
                    <span title={row.cmdline} className="min-w-0 flex-1 truncate text-[11.5px] text-secondary">
                        {serverLabel(row)}
                    </span>
                    <span className="shrink-0 whitespace-nowrap text-[10.5px] tabular-nums text-muted">
                        {uptimeLabel(row.createms, now)}
                    </span>
                </div>
                <div className="flex min-w-0 items-center gap-[6px]">
                    <span className="min-w-0 flex-1 truncate text-[10.5px] tabular-nums text-muted">
                        PID {row.pid} · {ownerLabel(row, logTask)}
                    </span>
                    <span
                        className={
                            confirming
                                ? "-my-[2px] flex shrink-0 items-center gap-[2px]"
                                : "-my-[2px] flex shrink-0 items-center gap-[2px] opacity-0 focus-within:opacity-100 group-hover/server:opacity-100"
                        }
                    >
                        {logTask != null || termLog != null ? (
                            <button
                                type="button"
                                data-dev-server-log
                                data-dev-server-termlog={logTask == null ? "" : undefined}
                                title="Open its log"
                                aria-label="Open its log"
                                onClick={() =>
                                    logTask != null
                                        ? onOpenLog(logTask, `${portsLabel(row.ports)} ${serverLabel(row)}`)
                                        : onOpenTermLog(termLog!)
                                }
                                className={ACTION_BTN}
                            >
                                <FileText size={12} aria-hidden />
                            </button>
                        ) : null}
                        <button
                            type="button"
                            data-dev-server-pin
                            title="Pin as app"
                            aria-label="Pin as app"
                            onClick={() => onPin(row)}
                            className={ACTION_BTN}
                        >
                            <Pin size={12} aria-hidden />
                        </button>
                        <button
                            type="button"
                            data-dev-server-copy
                            title="Copy PID and command"
                            aria-label="Copy PID and command"
                            onClick={() => fireAndForget(() => navigator.clipboard.writeText(copyText(row)))}
                            className={ACTION_BTN}
                        >
                            <Copy size={12} aria-hidden />
                        </button>
                        <ServerStopButton
                            confirmLabel="Stop?"
                            onStop={() => fireAndForget(stop)}
                            onConfirmingChange={setConfirming}
                        />
                    </span>
                </div>
                {stopError != null ? (
                    <div
                        data-dev-server-stop-error
                        title={stopError}
                        className="min-w-0 truncate text-[10.5px] text-error"
                    >
                        Couldn't stop it: {stopError}
                    </div>
                ) : null}
            </div>
        </div>
    );
}

export function ServersSection({
    model,
    agentId,
    servers,
    failed,
    bgTasks,
    now,
}: {
    model: AgentsViewModel;
    agentId: string;
    servers: DevServerRow[];
    failed: boolean;
    bgTasks: BackgroundTask[];
    now: number;
}) {
    // a server's log is its launching background task's output file, followed live (the task, or the server it left
    // behind, may still write it), its tab named by the server's ports and command
    const openLog = (task: BackgroundTask, title: string) =>
        openFileInPanel(model, agentId, { abs: task.outputFile!, root: null, reread: Date.now(), live: true, title });
    const openPort = (url: string, e: { ctrlKey: boolean; metaKey: boolean }) => {
        if (pageClickTarget(e, isMacOS()) === "page") {
            openPage(model, agentId, url);
        } else {
            getApi().openExternal(url);
        }
    };
    return (
        <div data-rail-servers className="flex flex-col gap-[7px]">
            {failed ? (
                <div data-dev-servers-failed className="text-[11.5px] text-muted">
                    Could not read listening ports
                </div>
            ) : null}
            {servers.map((row) => (
                <DevServerItem
                    key={`${row.pid}:${row.createms}`}
                    onOpenPort={openPort}
                    row={row}
                    now={now}
                    logTask={matchLogTask(row, bgTasks)}
                    onOpenLog={openLog}
                    termLog={terminalLog(row)}
                    onOpenTermLog={(log) => openTerminalLog(model, log)}
                    onPin={(r) => fireAndForget(() => pinServerAsApp(model, r))}
                />
            ))}
        </div>
    );
}
