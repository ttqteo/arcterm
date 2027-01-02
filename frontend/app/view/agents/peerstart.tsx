// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The New agent form in a machine's block (peerblockview.tsx): a project of that machine, a model, and the task. The
// machine starts a Claude agent with it (peerstartstore.ts).

import { ContextMenuModel } from "@/app/store/contextmenu";
import { cn } from "@/util/util";
import { useAtomValue } from "jotai";
import { ChevronDown } from "lucide-react";
import { useEffect, useRef } from "react";
import type { AgentsViewModel } from "./agents";
import { closePeerStart, editPeerStart, openPeerStart, peerStartAtom, startPeerAgent } from "./peerstartstore";

export function PeerStart({ model, machine }: { model: AgentsViewModel; machine: string }) {
    const form = useAtomValue(peerStartAtom(machine));
    const boxRef = useRef<HTMLTextAreaElement>(null);
    const open = form != null;
    useEffect(() => {
        if (open) {
            boxRef.current?.focus({ preventScroll: true });
        }
    }, [open]);
    if (form == null) {
        return null;
    }
    const { options, step } = form;
    const project = options?.projects.find((p) => p.path === form.path);
    const modelId = form.model || (project?.model ?? "");
    const modelLabel = options?.models.find((m) => m.id === modelId)?.label ?? (modelId || "Default model");
    const busy = step !== "edit";
    const ready = !busy && project != null && form.goal.trim() !== "";
    const pick = (items: ContextMenuItem[]) => (e: React.MouseEvent) =>
        ContextMenuModel.getInstance().showContextMenu(items, e);
    return (
        <form
            data-peer-start={machine}
            data-spot="tree"
            aria-label={`New agent on ${machine}`}
            onSubmit={(e) => {
                e.preventDefault();
                void startPeerAgent(model, machine);
            }}
            onKeyDown={(e) => {
                if (e.key === "Escape" && !busy) {
                    e.preventDefault();
                    e.stopPropagation();
                    closePeerStart(machine);
                }
            }}
            className="mx-[6px] my-[6px] flex flex-col gap-[8px] rounded-[8px] border border-border bg-surface p-[8px]"
        >
            <textarea
                ref={boxRef}
                data-peer-start-goal
                aria-label="Task"
                rows={3}
                value={form.goal}
                disabled={busy}
                onChange={(e) => editPeerStart(machine, { goal: e.target.value })}
                onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        void startPeerAgent(model, machine);
                    }
                }}
                placeholder={`Task for a new agent on ${machine}`}
                className="max-h-[200px] min-h-[58px] w-full resize-none bg-transparent px-[4px] py-[2px] text-[12.5px] leading-[18px] text-primary outline-none placeholder:text-ink-faint [field-sizing:content] disabled:opacity-60"
            />
            <div className="flex min-w-0 items-center gap-[4px]">
                <Pick
                    name="project"
                    label={project?.name ?? (options == null && form.err === "" ? "Reading…" : "Project")}
                    title={project?.path ?? "Project"}
                    disabled={busy || options == null}
                    onClick={pick(
                        (options?.projects ?? []).map((p) => ({
                            label: p.name,
                            type: "checkbox",
                            checked: p.path === form.path,
                            click: () => editPeerStart(machine, { path: p.path, model: "" }),
                            attrs: { "data-peer-start-project": p.path },
                        }))
                    )}
                />
                <Pick
                    name="model"
                    label={modelLabel}
                    title="Model"
                    disabled={busy || (options?.models.length ?? 0) === 0}
                    onClick={pick(
                        (options?.models ?? []).map((m) => ({
                            label: m.label,
                            type: "checkbox",
                            checked: m.id === modelId,
                            click: () => editPeerStart(machine, { model: m.id }),
                        }))
                    )}
                />
            </div>
            {options?.quota ? <div className="text-[11px] leading-[1.5] text-muted">{options.quota}</div> : null}
            {form.err !== "" ? (
                <div role="alert" data-peer-start-err className="text-[11.5px] leading-[1.5] text-error">
                    {form.err}{" "}
                    {options == null ? (
                        <button
                            type="button"
                            onClick={() => void openPeerStart(machine)}
                            className="cursor-pointer font-semibold underline"
                        >
                            Try again
                        </button>
                    ) : null}
                </div>
            ) : null}
            <div className="flex items-center justify-end gap-[6px]">
                {step === "opening" ? (
                    <span role="status" className="mr-auto text-[11.5px] text-muted">
                        Waiting for it to come up…
                    </span>
                ) : null}
                <button
                    type="button"
                    disabled={step === "sending"}
                    onClick={() => closePeerStart(machine)}
                    className="h-[26px] cursor-pointer rounded-[6px] px-[8px] text-[12px] text-muted outline-none hover:bg-surface-hover hover:text-secondary focus-visible:ring-1 focus-visible:ring-accent disabled:cursor-default disabled:opacity-60"
                >
                    {step === "opening" ? "Close" : "Cancel"}
                </button>
                <button
                    type="submit"
                    data-peer-start-go
                    disabled={!ready}
                    className={cn(
                        "h-[26px] rounded-[6px] px-[12px] text-[12px] font-semibold outline-none focus-visible:ring-1 focus-visible:ring-accent",
                        ready
                            ? "cursor-pointer bg-accent text-background hover:bg-accenthover"
                            : "cursor-default bg-surface-hover text-ink-faint"
                    )}
                >
                    {busy ? "Starting…" : "Start"}
                </button>
            </div>
        </form>
    );
}

function Pick({
    name,
    label,
    title,
    disabled,
    onClick,
}: {
    name: string;
    label: string;
    title: string;
    disabled: boolean;
    onClick: (e: React.MouseEvent) => void;
}) {
    return (
        <button
            type="button"
            data-peer-start-pick={name}
            aria-haspopup="menu"
            aria-label={`${name}: ${label}`}
            title={title}
            disabled={disabled}
            onClick={onClick}
            className="flex h-[24px] min-w-0 cursor-pointer items-center gap-[3px] rounded-[6px] border border-border px-[7px] text-[11.5px] text-secondary outline-none hover:bg-surface-hover focus-visible:ring-1 focus-visible:ring-accent disabled:cursor-default disabled:opacity-60"
        >
            <span className="min-w-0 truncate">{label}</span>
            <ChevronDown size={10} strokeWidth={2} aria-hidden className="flex-none text-muted" />
        </button>
    );
}
