// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// New run on a saved design, drawn (spec 2026-12-17-save-to-initiative-design.md, "Coming back to it"): the button beside Ask
// agent on a Later row and the accent button in the chunk panel's head, and the words that stand in its place while the
// chunk's run is queued. The rules are designrun.ts's; this reads the queue and the two files and draws them.

import { globalStore } from "@/app/store/jotaiStore";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import type { AgentsViewModel } from "@/app/view/agents/agents";
import { brainstormHandback } from "@/app/view/agents/brainstormsend";
import { getBrainstorm } from "@/app/view/agents/brainstormstore";
import { openLauncher } from "@/app/view/agents/launcherstore";
import { runQueueAtom } from "@/app/view/agents/runqueuestore";
import { cn, fireAndForget } from "@/util/util";
import { useAtomValue } from "jotai";
import { useCallback, useEffect, useMemo, useState } from "react";
import { designRunState, goneReason, pressDesignRun, type DesignChunk, type DesignRunState } from "./designrun";
import { isOpenChunk } from "./laterchunk";

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const ACCENT = "border border-accent/45 bg-accentbg font-semibold text-accent-soft hover:text-accent-50";
// the Later row's small button, and the chunk panel's head button
const ROW_BTN = cn("cursor-pointer rounded-[6px] px-2 py-[3px] text-[10.5px]", ACCENT, FOCUS);
const PANEL_BTN = cn(
    "inline-flex h-6 flex-none cursor-pointer items-center rounded-[6px] px-2.5 text-[11px]",
    ACCENT,
    FOCUS
);

const NO_FILES: ReadonlySet<string> = new Set();

/** Whether a file is on disk. A read that fails counts as present: a flaky read must never take New run away. */
export async function pathExists(path: string): Promise<boolean> {
    try {
        const info = await RpcApi.FileInfoCommand(TabRpcClient, { info: { path } });
        return info?.notfound !== true;
    } catch {
        return true;
    }
}

export type DesignRun = {
    /** what the control draws, null for none */
    state: DesignRunState | null;
    /** a press found these paths gone: the control turns off at once, as the next read would */
    markGone: (paths: readonly string[]) => void;
};

/**
 * Where an open chunk's New run stands: the run queue (an entry that names the chunk), the work that holds it and the two
 * files the design names, read when the control is drawn (and again at the press, pressDesignRun). `oref` is the
 * initiative's (`effort:<oid>`).
 */
export function useDesignRun(oref: string, chunk: DesignChunk): DesignRun {
    const queue = useAtomValue(runQueueAtom);
    const { label, status, workrefs, design } = chunk;
    const spec = design?.spec ?? "";
    const plan = design?.plan ?? "";
    const open = isOpenChunk(status);
    const oid = oref.replace(/^effort:/, "");
    const [gone, setGone] = useState<ReadonlySet<string>>(NO_FILES);
    useEffect(() => {
        const paths = [spec, plan].filter((p) => p !== "");
        if (!open || paths.length === 0) {
            setGone(NO_FILES);
            return;
        }
        let live = true;
        fireAndForget(async () => {
            const present = await Promise.all(paths.map(pathExists));
            const missing = paths.filter((_, i) => !present[i]);
            if (live) {
                setGone(missing.length > 0 ? new Set(missing) : NO_FILES);
            }
        });
        return () => {
            live = false;
        };
    }, [spec, plan, open]);
    const state = useMemo(
        () => designRunState({ label, status, workrefs, design }, oid, queue, gone),
        [label, status, workrefs, design, oid, queue, gone]
    );
    const markGone = useCallback((paths: readonly string[]) => setGone(new Set(paths)), []);
    return { state, markGone };
}

/**
 * The control for a state `useDesignRun` gave: a button for New run (off, with the missing file named beside it, when the
 * spec or the plan is gone), words for a queued run. Nothing for no state. `variant` is the Later row's small button or the
 * chunk panel's head button.
 */
export function DesignRunButton({
    model,
    oref,
    chunk,
    run,
    fallbackProject,
    variant,
}: {
    model: AgentsViewModel;
    oref: string;
    chunk: Pick<DesignChunk, "label" | "design">;
    run: DesignRun;
    // the initiative's own project, for a design that kept none
    fallbackProject?: string;
    variant: "row" | "panel";
}) {
    const { state, markGone } = run;
    const { label, design } = chunk;
    const press = useCallback(() => {
        if (design == null) {
            return;
        }
        fireAndForget(async () => {
            const result = await pressDesignRun(
                {
                    exists: pathExists,
                    agents: () => globalStore.get(model.agentsAtom),
                    attachedPath: (tab) => getBrainstorm(tab)?.path ?? null,
                    handback: (agent, path) => brainstormHandback(agent, path),
                    open: (prefill) => openLauncher(model, "run", prefill),
                },
                { design, oid: oref.replace(/^effort:/, ""), label, fallbackProject }
            );
            if (result.kind === "gone") {
                markGone(result.missing);
            }
        });
    }, [design, model, oref, label, fallbackProject, markGone]);
    if (state == null) {
        return null;
    }
    const small = variant === "row";
    const words = cn("flex-none text-ink-mid", small ? "text-[10.5px]" : "text-[11px]");
    if (state.kind === "queued") {
        return (
            <span data-design-run={label} data-state="queued" className={words}>
                Queued
            </span>
        );
    }
    if (state.kind === "blocked") {
        return (
            <span
                data-design-run={label}
                data-state="blocked"
                title={state.reason}
                className={cn("min-w-0 truncate text-warning", small ? "max-w-[45%] text-[10.5px]" : "text-[11px]")}
            >
                {state.reason !== "" ? `Queued, but blocked: ${state.reason}` : "Queued, but blocked"}
            </span>
        );
    }
    const off = state.kind === "off";
    return (
        <>
            {off ? (
                <span
                    data-design-run-reason=""
                    title={state.missing.join("\n")}
                    className={cn("min-w-0 truncate text-warning", small ? "max-w-[45%] text-[10.5px]" : "text-[11px]")}
                >
                    {goneReason(state.missing)}
                </span>
            ) : null}
            <button
                type="button"
                data-design-run={label}
                data-state={state.kind}
                disabled={off}
                title={
                    off
                        ? "The saved design's file is not on disk"
                        : "Open New run filled in from the saved design. Nothing starts until you press Start there."
                }
                onClick={press}
                className={cn(small ? ROW_BTN : PANEL_BTN, "flex-none disabled:cursor-default disabled:opacity-60")}
            >
                New run
            </button>
        </>
    );
}

/** The Later row's control: the state and the button in one. */
export function DesignRunControl({ model, oref, chunk }: { model: AgentsViewModel; oref: string; chunk: DesignChunk }) {
    const run = useDesignRun(oref, chunk);
    return <DesignRunButton model={model} oref={oref} chunk={chunk} run={run} variant="row" />;
}
