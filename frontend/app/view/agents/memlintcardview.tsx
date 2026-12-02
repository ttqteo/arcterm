// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The memory lint card in Chat (docs/superpowers/specs/2026-12-02-memory-lint-card-design.md), drawn in the /btw card's family
// (chatconversation.tsx BtwCard): the arc mod writes a notice at a session's start inside arcterm that the model never reads, and
// this is where the person reads it. The newest notice of a live agent is `full`: the problems (folded after five), Fix, which
// types the list into the agent as the person's own message, and three snoozes. A snooze or a Fix collapses it to one row; Undo
// takes a snooze back. Every other card is a collapsed row that opens to its list and has no buttons. What each state is, and
// the words, are memlintcard.ts's; the snooze records are wavesrv's (pkg/memlintsnooze, two wshrpc commands), kept here per
// memory dir so every card of a project agrees, and "sent" per agent, so it survives a surface switch and dies with the app.

import { pushToast } from "@/app/cockpit/notificationstore";
import { springReveal } from "@/app/element/motiontokens";
import { usePartMotion } from "@/app/element/springbatch";
import { globalStore } from "@/app/store/jotaiStore";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { cn } from "@/util/util";
import { atom, useAtomValue, type PrimitiveAtom } from "jotai";
import { atomFamily } from "jotai/utils";
import { Brain, Check, ChevronDown, ChevronRight, Undo2 } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { memlintFixPrompt, type MemlintSnooze } from "../../../../claude/arc-mod/hooks/memlint-core";
import { submitToAgent } from "./agentsubmit";
import { errText } from "./brainstormui";
import { FOCUS_RING, PRIMARY_BTN, SMALL_BTN } from "./chatbrainstormparts";
import type { ChatMarker } from "./chatmodel";
import {
    cardState,
    FOLD_LINES,
    foldLines,
    memlintTitle,
    recordOf,
    SENT_LABEL,
    SNOOZE_CHOICES,
    snoozeLabel,
    snoozeUntil,
    type SnoozeChoice,
} from "./memlintcard";

type MemlintItem = Extract<ChatMarker, { kind: "memlint" }>;

const NO_RECORDS: MemlintSnooze[] = [];

// a dir's live snooze records, as wavesrv last answered (a Read when a card mounts, each Write's answer); null until the first
// answer, which draws the card as if nothing were snoozed. Keyed by the notice's dir string verbatim, the key the file uses
const snoozesAtom = atomFamily(
    (_dir: string) => atom<MemlintSnooze[] | null>(null) as PrimitiveAtom<MemlintSnooze[] | null>
);

// agent id -> the key of the notice Fix was pressed on. A newer notice (a mod reload, a resume) has another key, so it is
// not marked sent. Session-only: after a restart the card shows its buttons again
const sentAtom = atomFamily((_agentId: string) => atom<string | null>(null) as PrimitiveAtom<string | null>);

// how many Writes finished per dir: a Read that started before one is stale (it may answer from before the press) and is dropped
const writesDone = new Map<string, number>();

function setRecords(dir: string, records: MemlintSnooze[] | null): void {
    writesDone.set(dir, (writesDone.get(dir) ?? 0) + 1);
    globalStore.set(snoozesAtom(dir), records ?? []);
}

async function loadSnoozes(dir: string): Promise<void> {
    const before = writesDone.get(dir) ?? 0;
    try {
        const records = await RpcApi.ReadMemlintSnoozeCommand(TabRpcClient, { dir });
        if ((writesDone.get(dir) ?? 0) === before) {
            globalStore.set(snoozesAtom(dir), records ?? []);
        }
    } catch {
        // no answer from wavesrv: the card reads as nothing snoozed, and the next mount asks again
    }
}

function toastFailure(title: string, e: unknown): void {
    pushToast({ title, message: errText(e), level: "error" });
}

const ICON = "flex-none text-warning";
const ROW_TEXT = "min-w-0 text-[12.5px] leading-[1.5] text-secondary [overflow-wrap:anywhere]";

function Problems({ problems }: { problems: string[] }) {
    return (
        <>
            {problems.map((p, i) => (
                // the rows space themselves (no flex gap on the list): the extra rows open and fold as one block, and a gap
                // would add and drop its 3px at once, a jump beside the spring
                <li key={i} data-chat-memlint-problem className="flex items-start gap-[8px] py-[1.5px]">
                    <span aria-hidden className="mt-[8px] h-[3px] w-[3px] flex-none rounded-full bg-muted" />
                    <span className={ROW_TEXT}>{p}</span>
                </li>
            ))}
        </>
    );
}

/**
 * The memory lint notice as a card. `itemKey` is the notice's item key, which a Fix names; `actionable` (Chat was given a live
 * agent that has neither exited nor gone to sleep, and this is its newest notice) is what makes it `full`; `blockId` is the
 * agent's terminal, which Fix types into.
 */
export function MemlintCard({
    item,
    itemKey,
    agentId,
    blockId,
    actionable,
}: {
    item: MemlintItem;
    itemKey: string;
    agentId?: string;
    blockId?: string;
    actionable: boolean;
}) {
    const { dir, problems } = item;
    const records = useAtomValue(snoozesAtom(dir)) ?? NO_RECORDS;
    const sentKey = useAtomValue(sentAtom(agentId ?? ""));
    // read again on every mount: a snooze pressed in another session of the project since this card was last drawn counts
    useEffect(() => {
        void loadSnoozes(dir);
    }, [dir]);
    const [busy, setBusy] = useState(false);
    // the fold of a long list, and a read-only card's own open
    const [more, setMore] = useState(false);
    const [open, setOpen] = useState(false);
    const part = usePartMotion(springReveal);

    const now = Date.now();
    const record = recordOf(problems, records, now);
    const state = cardState({ actionable, sentKey, itemKey, snoozed: record != null });
    const fold = foldLines(problems, more);
    const extra = problems.slice(FOLD_LINES);
    const showBody = state === "full" || (state === "readonly" && open);

    // one press at a time: a button that changes the card does not run twice while its answer is on its way
    const run = async (work: () => Promise<void>, failed: string): Promise<void> => {
        setBusy(true);
        try {
            await work();
        } catch (e) {
            toastFailure(failed, e);
        } finally {
            setBusy(false);
        }
    };
    const fix = () =>
        run(async () => {
            if (blockId == null) {
                throw new Error("this session has no terminal to type into");
            }
            await submitToAgent(blockId, memlintFixPrompt(dir, problems));
            globalStore.set(sentAtom(agentId ?? ""), itemKey);
        }, "Fix not sent");
    const snooze = (choice: SnoozeChoice) =>
        run(async () => {
            const until = snoozeUntil(choice, Date.now());
            // Don't remind again leaves `until` out: wavesrv keeps null for it
            const answer = await RpcApi.WriteMemlintSnoozeCommand(TabRpcClient, {
                dir,
                op: "add",
                problems,
                ...(until != null ? { until } : {}),
            });
            setRecords(dir, answer);
        }, "Snooze not saved");
    const undo = () =>
        run(async () => {
            if (record == null) {
                return;
            }
            setRecords(dir, await RpcApi.WriteMemlintSnoozeCommand(TabRpcClient, { dir, op: "remove", id: record.id }));
        }, "Undo not saved");

    const head = (
        <>
            <Brain size={14} strokeWidth={2} aria-hidden className={ICON} />
            <span data-chat-memlint-title className="flex-none text-[13.5px] font-medium text-primary">
                {memlintTitle(problems.length)}
            </span>
            <span
                data-chat-memlint-dir
                title={dir}
                // beside a status the dir wraps to its own line when the card is narrow, rather than push the status out
                className={cn(
                    "flex-1 truncate font-mono text-[11.5px] text-muted",
                    state === "readonly" ? "min-w-0" : "min-w-[8rem]"
                )}
            >
                {dir}
            </span>
        </>
    );

    return (
        <div
            data-chat-memlint
            data-chat-memlint-state={state}
            className="mb-1 flex min-w-0 flex-col self-stretch overflow-hidden rounded-[12px] border border-edge-mid bg-surface-raised"
        >
            <div className="flex min-h-[38px] flex-wrap items-center gap-x-2 gap-y-[2px] py-[6px] pr-[10px] pl-[16px]">
                {state === "readonly" ? (
                    <button
                        type="button"
                        data-chat-memlint-open
                        aria-expanded={open}
                        onClick={() => setOpen((v) => !v)}
                        className={cn(
                            "flex min-w-0 flex-1 cursor-pointer items-center gap-2 border-0 bg-transparent p-0 text-left",
                            FOCUS_RING
                        )}
                    >
                        {head}
                        {open ? (
                            <ChevronDown size={12} strokeWidth={2.2} aria-hidden className="flex-none text-muted" />
                        ) : (
                            <ChevronRight size={12} strokeWidth={2.2} aria-hidden className="flex-none text-muted" />
                        )}
                    </button>
                ) : (
                    head
                )}
                {state === "sent" ? (
                    <span
                        data-chat-memlint-status
                        className="flex flex-none items-center gap-[5px] text-[12px] text-secondary"
                    >
                        <Check size={12} strokeWidth={2.4} aria-hidden className="text-success" />
                        {SENT_LABEL}
                    </span>
                ) : null}
                {state === "snoozed" ? (
                    <span data-chat-memlint-status className="flex-none text-[12px] text-secondary">
                        {snoozeLabel(record?.until, now)}
                    </span>
                ) : null}
                {state === "snoozed" && actionable ? (
                    <button
                        type="button"
                        data-chat-memlint-undo
                        disabled={busy}
                        onClick={() => void undo()}
                        className={cn(SMALL_BTN, FOCUS_RING, "py-[2px]")}
                    >
                        <Undo2 size={12} strokeWidth={2} aria-hidden />
                        Undo
                    </button>
                ) : null}
            </div>
            <AnimatePresence initial={false}>
                {showBody ? (
                    <motion.div key="body" {...part} className="overflow-hidden">
                        <ul className="m-0 flex list-none flex-col border-t border-edge-faint px-[16px] pt-[9px] pb-[10px]">
                            <Problems problems={problems.slice(0, FOLD_LINES)} />
                            <AnimatePresence initial={false}>
                                {more && extra.length > 0 ? (
                                    <motion.li key="extra" {...part} className="overflow-hidden">
                                        <ul className="m-0 flex list-none flex-col p-0">
                                            <Problems problems={extra} />
                                        </ul>
                                    </motion.li>
                                ) : null}
                            </AnimatePresence>
                            {fold.toggle != null ? (
                                <li className="list-none pt-[4px]">
                                    <button
                                        type="button"
                                        data-chat-memlint-fold
                                        aria-expanded={more}
                                        onClick={() => setMore((v) => !v)}
                                        className={cn(
                                            "cursor-pointer border-0 bg-transparent p-0 text-[12px] text-secondary hover:text-primary",
                                            FOCUS_RING
                                        )}
                                    >
                                        {fold.toggle}
                                    </button>
                                </li>
                            ) : null}
                        </ul>
                        {state === "full" ? (
                            <div className="flex flex-wrap items-center gap-[8px] border-t border-edge-faint px-[16px] py-[10px]">
                                <button
                                    type="button"
                                    data-chat-memlint-fix
                                    disabled={busy || blockId == null}
                                    onClick={() => void fix()}
                                    className={cn(PRIMARY_BTN, FOCUS_RING)}
                                >
                                    Fix
                                </button>
                                <span className="ml-[6px] text-[12px] text-muted">Snooze</span>
                                {SNOOZE_CHOICES.map(({ choice, label }) => (
                                    <button
                                        key={choice}
                                        type="button"
                                        data-chat-memlint-snooze={choice}
                                        disabled={busy}
                                        onClick={() => void snooze(choice)}
                                        className={cn(SMALL_BTN, FOCUS_RING)}
                                    >
                                        {label}
                                    </button>
                                ))}
                            </div>
                        ) : null}
                    </motion.div>
                ) : null}
            </AnimatePresence>
        </div>
    );
}
