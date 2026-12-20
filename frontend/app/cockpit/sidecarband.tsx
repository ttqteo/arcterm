// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Sidecar strain band (spec 2026-12-17-sidecar-simple-design.md, "RAM or CPU too high"): the first thing in the
// dashboard's left scroll area when the machine is strained, saying what is strained and since when, and naming the agents
// that weigh most with a Stop and a Sleep for each. The full form stacks up to three heavy agents, the small form shows
// the heaviest. It draws the snapshot's `strain` and sends `stop` and `sleep` acts; the dashboard holds whether the ×
// hid it, and the band is not in the number. Stop asks in place first (page-local state), and there is no band-wide
// action. Nothing here animates. In arcterm's own colours: a `warning` border over `askingbg`, `error` over `errorbg`
// when RAM is critical. The full form is set in `em`, on the dashboard's root size; the small form in the board's px.
// The page is storeless: only the types, the pure models and React.

import { cn } from "@/util/util";
import { useState, type MouseEvent } from "react";
import { useSidecarMachine } from "./sidecarmachine";
import { bandTitle, bandWhy, formatBytes } from "./sidecarstrainmodel";
import type { SidecarAct, SidecarHeavy, SidecarStrain } from "./sidecartypes";

export interface SidecarBandProps {
    strain: SidecarStrain;
    // the page's clock: the snapshot's `now` plus the time since it arrived, so "RAM high for 3 min" ages like the rows
    now: number;
    // which form draws it: the full one stacks every heavy agent, the small one shows the heaviest
    form: "full" | "small";
    onHide: () => void;
    send: (act: SidecarAct) => void;
}

// a weight as the band words it: RAM in bytes, CPU in percent of the machine
function weightText(w: { ramBytes?: number; cpuPct?: number }): string {
    if (w.ramBytes != null) {
        return formatBytes(w.ramBytes);
    }
    return w.cpuPct != null ? `${Math.round(w.cpuPct)}%` : "";
}

// Every class is written out whole, so Tailwind's scanner finds it. A size in `em` sits on an element whose own font size
// is the dashboard's root, or states its padding in its own em (a button's).
const LOOK = {
    full: {
        box: "gap-[0.75em] rounded-[0.5em] border px-[1.25em] py-[1.125em]",
        titleRow: "gap-x-[0.625em] gap-y-[0.25em]",
        icon: "h-[1.125em] w-[1.125em]",
        title: "text-[1.0625em]",
        why: "text-[0.9375em] leading-[1.35]",
        close: "h-[2em] w-[2em]",
        heavyList: "gap-[0.75em]",
        heavy: "gap-[0.5em] pt-[0.75em]",
        name: "text-[1em]",
        weight: "text-[0.9375em]",
        process: "text-[0.875em]",
        note: "text-[0.875em]",
        ask: "text-[0.9375em] leading-[1.35]",
        button: "h-[2.4em] px-[0.8em] text-[0.9375em]",
        finding: "text-[0.9375em]",
    },
    small: {
        box: "gap-2 rounded-lg border px-3 py-2.5",
        titleRow: "gap-x-2 gap-y-0.5",
        icon: "h-3.5 w-3.5",
        title: "text-[13px]",
        why: "text-[12px] leading-[1.35]",
        close: "h-6 w-6",
        heavyList: "gap-2",
        heavy: "gap-1.5 pt-2",
        name: "text-[13px]",
        weight: "text-[12px]",
        process: "text-[11.5px]",
        note: "text-[11.5px]",
        ask: "text-[12px] leading-[1.35]",
        button: "h-[26px] px-[9px] text-[12px]",
        finding: "text-[12.5px]",
    },
} as const;

export function SidecarBand({ strain, now, form, onHide, send }: SidecarBandProps) {
    // the page's latest figures, which a sidecar:machine moves without a new snapshot (sidecarmachine.ts)
    const machine = useSidecarMachine();
    const red = strain.level === "red";
    const look = LOOK[form];
    const heavy = form === "small" ? strain.heavy.slice(0, 1) : strain.heavy;
    return (
        <div
            data-sidecar-band
            data-level={strain.level}
            role="status"
            className={cn(
                "flex shrink-0 flex-col",
                look.box,
                red ? "border-error bg-errorbg" : "border-warning bg-askingbg"
            )}
        >
            {/* the why line is long, so it takes its own row under the title (order-last) instead of being squeezed into
                a few characters beside it; the close button stays at the title's right */}
            <div className={cn("flex flex-wrap items-center", look.titleRow)}>
                <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    className={cn("shrink-0", look.icon, red ? "text-error" : "text-warning")}
                    aria-hidden="true"
                >
                    <path d="M12 9v4M12 17h.01" />
                    <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
                </svg>
                <span
                    data-sidecar-band-title
                    className={cn("min-w-0 shrink font-semibold", look.title, red ? "text-error" : "text-warning")}
                >
                    {bandTitle(strain)}
                </span>
                <span
                    data-sidecar-band-why
                    className={cn("order-last min-w-0 basis-full tabular-nums text-muted", look.why)}
                >
                    {bandWhy(strain, machine, now)}
                </span>
                <span className="flex-1" />
                <button
                    type="button"
                    data-sidecar-band-close
                    aria-label="Hide until it changes"
                    title="Hide until it changes"
                    tabIndex={-1}
                    // a click must not leave the button holding focus: Enter belongs to the dashboard, not to it
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={onHide}
                    className={cn(
                        "flex shrink-0 items-center justify-center rounded-[4px] text-muted hover:bg-accentbg hover:text-foreground",
                        look.close
                    )}
                >
                    <svg
                        width="55%"
                        height="55%"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                    >
                        <path d="M6 6l12 12M18 6 6 18" />
                    </svg>
                </button>
            </div>
            {heavy.length === 0 ? (
                <div data-sidecar-band-finding className={cn("text-muted", look.finding)}>
                    Finding the heaviest agents…
                </div>
            ) : (
                <div className={cn("flex flex-col", look.heavyList)}>
                    {heavy.map((h) => (
                        <HeavyRow key={h.id} h={h} look={look} send={send} />
                    ))}
                </div>
            )}
        </div>
    );
}

const BUTTON =
    "flex shrink-0 items-center whitespace-nowrap rounded-[4px] border border-border bg-transparent font-medium text-foreground hover:border-accent hover:text-accent active:scale-100";

function HeavyRow({
    h,
    look,
    send,
}: {
    h: SidecarHeavy;
    look: (typeof LOOK)[keyof typeof LOOK];
    send: (act: SidecarAct) => void;
}) {
    // the confirm is for one process: if the row's process changes while it is open, the question no longer fits and the
    // row goes back to its buttons, so a Stop never ends a process the person was not asked about
    const [confirm, setConfirm] = useState<number | null>(null);
    const proc = h.process;
    if (confirm != null && proc?.pid !== confirm) {
        setConfirm(null);
    }
    const asking = proc != null && confirm === proc.pid;
    // none of these may keep focus after a press: Enter and the arrows belong to the dashboard
    const press = { type: "button" as const, tabIndex: -1, onMouseDown: (e: MouseEvent) => e.preventDefault() };
    return (
        <div data-sidecar-heavy={h.id} className={cn("flex min-w-0 flex-col border-t border-border", look.heavy)}>
            <div className="flex items-baseline gap-2">
                <span className={cn("min-w-0 truncate font-semibold text-foreground", look.name)} title={h.name}>
                    {h.name}
                </span>
                <span className={cn("shrink-0 tabular-nums text-muted", look.weight)}>{weightText(h)}</span>
            </div>
            {proc != null && (
                <div
                    data-sidecar-heavy-process
                    className={cn("flex min-w-0 gap-1.5 tabular-nums text-muted", look.process)}
                    title={proc.command}
                >
                    <span className="min-w-0 truncate">{proc.command}</span>
                    {weightText(proc) !== "" && <span className="shrink-0">{`· ${weightText(proc)}`}</span>}
                </div>
            )}
            {asking ? (
                <div data-sidecar-confirm className="flex flex-wrap items-center gap-2">
                    <span className={cn("min-w-0 flex-1 basis-40 text-muted", look.ask)}>
                        Stop <span className="break-all text-foreground">{proc.command}</span>? The agent&apos;s build
                        ends; the agent keeps running.
                    </span>
                    <button
                        {...press}
                        data-sidecar-confirm-stop
                        onClick={() => {
                            setConfirm(null);
                            send({ kind: "stop", id: h.id, pid: proc.pid });
                        }}
                        className={cn(
                            "flex shrink-0 items-center whitespace-nowrap rounded-[4px] bg-accent font-semibold text-background active:scale-100",
                            look.button
                        )}
                    >
                        Stop
                    </button>
                    <button
                        {...press}
                        data-sidecar-confirm-cancel
                        onClick={() => setConfirm(null)}
                        className={cn(BUTTON, look.button)}
                    >
                        Cancel
                    </button>
                </div>
            ) : (
                <div className="flex items-center gap-2">
                    {proc != null && (
                        <button
                            {...press}
                            data-sidecar-heavy-stop
                            onClick={() => setConfirm(proc.pid)}
                            className={cn(BUTTON, look.button)}
                        >
                            Stop
                        </button>
                    )}
                    <button
                        {...press}
                        data-sidecar-heavy-sleep
                        title={`Sleep ${h.name}`}
                        onClick={() => send({ kind: "sleep", id: h.id })}
                        className={cn(BUTTON, look.button)}
                    >
                        Sleep
                    </button>
                </div>
            )}
            {h.note != null && (
                <div data-sidecar-heavy-note className={cn("text-muted", look.note)} title={h.note}>
                    {h.note}
                </div>
            )}
        </div>
    );
}
