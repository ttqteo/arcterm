// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The band over the plan of an opened initiative a conductor drives (inlinetrackerview.tsx; its file is `...view`
// because `conductorband` alone would resolve to the model's .ts): what the conductor does now, where the work lands,
// when the check-in comes, Go to conductor, and the one control the phase needs. A finished conductor's report folds
// below. An initiative that finished on its own branch has Merge instead, with the last Merge's hold under it. The words
// and controls are conductorband.ts's; a refusal from the server (the record moved on behind the band's back) shows inline
// and the band reads the record again.
//
// Motion: the word and the controls trade in place when the phase changes (microFade, arriving only: the old ones leave
// at once, so a quick second press never meets two copies); the refusal and the rest of the report open and fold on the
// spring a Brief row's detail uses.

import { microFade } from "@/app/element/motiontokens";
import { usePartMotion } from "@/app/element/springbatch";
import { globalStore } from "@/app/store/jotaiStore";
import { modalsModel } from "@/app/store/modalmodel";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import type { AgentsViewModel } from "@/app/view/agents/agents";
import { loadConductorSummaries } from "@/app/view/agents/conductorsummarystore";
import { cn, fireAndForget } from "@/util/util";
import { useAtomValue } from "jotai";
import { Pause, Play } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { mergeInitiative } from "./attentionrun";
import { loadBriefingAsync, stateRpcTimeoutMs } from "./briefingstore";
import { rowReveal } from "./briefrowviews";
import { SMALL_BTN, TONE_TEXT } from "./briefstyle";
import { conductorBand, mergeConfirm, reportView, stopConfirm, type BandControl } from "./conductorband";
import type { EffortCardModel } from "./effortmodel";
import { effortDetailAtom } from "./effortstore";
import { openAddress } from "./openref";

const DOT: Record<string, string> = {
    ok: "bg-success",
    active: "bg-working",
    asking: "bg-asking",
    muted: "bg-ink-mid",
};

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

// The initiative read again after an act, and the briefing with it: the row's word and the band both read the new phase.
// The summaries go with them: the Agent tree's conductor row reads its mark and count from that store, and an idle
// conductor starts no turn on a Pause or a Merge. A refused act reads too, since a refusal means the record was not what
// the band drew.
async function readAgain(oref: string): Promise<void> {
    const rtn = await RpcApi.EffortGetCommand(
        TabRpcClient,
        { effortoid: oref.replace(/^effort:/, "") },
        { timeout: stateRpcTimeoutMs }
    );
    const cache = new Map(globalStore.get(effortDetailAtom));
    cache.set(oref, rtn.effort);
    globalStore.set(effortDetailAtom, cache);
    void loadBriefingAsync();
    void loadConductorSummaries();
}

// the sheet keys the band by the initiative, so what is open or refused here never carries over to another one
export function ConductorBand({
    model,
    oref,
    effort,
    card,
}: {
    model: AgentsViewModel;
    oref: string;
    effort: Effort;
    card: EffortCardModel | null;
}) {
    const agents = useAtomValue(model.agentsAtom);
    const [busy, setBusy] = useState(false);
    const [refusal, setRefusal] = useState<string | null>(null);
    const [open, setOpen] = useState(false);
    const swap = usePartMotion(microFade);
    const reveal = usePartMotion(rowReveal);
    const summary = card?.conductor;
    if (effort.conductor == null || summary == null) {
        return null;
    }
    const tab = summary.tab ?? effort.conductor.tab;
    const row = tab !== "" ? (agents.find((a) => a.id === tab) ?? null) : null;
    const band = conductorBand(effort.conductor, summary, row, effort.status);
    const { head, rest } = reportView(band.report);

    const send = (control: BandControl) => {
        setBusy(true);
        setRefusal(null);
        fireAndForget(async () => {
            try {
                if (control.act === "merge") {
                    // a held Merge is not an error here: the server keeps its reason on the record, which the read below
                    // brings back and the band draws under Merge. A refusal is thrown and shows inline, as the rest do
                    await mergeInitiative(effort.oid);
                } else {
                    await RpcApi.EffortConductorActCommand(TabRpcClient, {
                        effortoid: effort.oid,
                        action: control.act,
                    });
                }
            } catch (e) {
                setRefusal(message(e));
            }
            try {
                await readAgain(oref);
            } catch (e) {
                // the act itself said its own refusal, if it had one; this says the band may be showing an old record
                setRefusal(
                    (was) => was ?? `Couldn't read the initiative again, so this may be out of date: ${message(e)}`
                );
            } finally {
                setBusy(false);
            }
        });
    };
    const press = (control: BandControl) => {
        if (control.confirm !== true) {
            send(control);
            return;
        }
        // Stop winds the conductor up for good (destructive); Merge lands the branch in the base, which it names
        modalsModel.pushModal("ConfirmModal", {
            ...(control.act === "merge"
                ? mergeConfirm(effort.title, summary.baseBranch)
                : { ...stopConfirm(effort.title), destructive: true }),
            onConfirm: () => send(control),
        });
    };

    return (
        <div
            data-conductor-band={summary.phase}
            className="mx-3.5 mb-1 mt-3 flex flex-col gap-1.5 rounded-[8px] border border-edge-mid bg-surface-raised px-3 py-2"
        >
            <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1.5">
                <motion.span key={summary.phase} {...swap} className="flex flex-none items-center gap-2.5">
                    <span
                        aria-hidden
                        className={cn("size-1.5 flex-none rounded-full", DOT[band.tone] ?? "bg-ink-mid")}
                    />
                    <span
                        data-conductor-word
                        className={cn("flex-none text-[11.5px] font-semibold", TONE_TEXT[band.tone])}
                    >
                        {band.word}
                    </span>
                </motion.span>
                <span
                    data-conductor-doing
                    title={band.doing}
                    className="min-w-[120px] flex-1 truncate text-[12px] text-secondary"
                >
                    {band.doing}
                </span>
                {row != null ? (
                    <button
                        type="button"
                        data-conductor-goto
                        title="Open the conductor's agent"
                        onClick={() => fireAndForget(() => openAddress(model, `agent:${tab}`))}
                        className={cn(SMALL_BTN, "flex-none")}
                    >
                        Go to conductor
                    </button>
                ) : null}
                {band.control.length > 0 ? (
                    <motion.span
                        key={`${summary.phase}-control`}
                        {...swap}
                        className="flex flex-none items-center gap-2"
                    >
                        {band.control.map((c) => (
                            <button
                                key={c.act}
                                type="button"
                                disabled={busy}
                                data-conductor-control={c.act}
                                onClick={() => press(c)}
                                className={cn(
                                    SMALL_BTN,
                                    "flex flex-none items-center gap-1 disabled:cursor-default disabled:opacity-50"
                                )}
                            >
                                {c.act === "pause" ? <Pause size={10} aria-hidden /> : null}
                                {c.act === "resume" ? <Play size={9} aria-hidden className="fill-current" /> : null}
                                {c.label}
                            </button>
                        ))}
                    </motion.span>
                ) : null}
            </div>
            {band.lands !== "" || band.threshold !== "" ? (
                <div className="flex min-w-0 items-center gap-3 pl-4 text-[10.5px] tabular-nums text-muted">
                    {band.lands !== "" ? (
                        <span data-conductor-lands className="flex-none">
                            {band.lands}
                        </span>
                    ) : null}
                    {band.threshold !== "" ? (
                        <span data-conductor-threshold className="min-w-0 truncate">
                            {band.threshold}
                        </span>
                    ) : null}
                </div>
            ) : null}
            <AnimatePresence initial={false}>
                {band.hold != null ? (
                    <motion.div key="hold" {...reveal}>
                        <div data-conductor-hold className="pl-4 text-[11.5px] text-warning">
                            Last Merge held: {band.hold}
                        </div>
                    </motion.div>
                ) : null}
                {refusal != null ? (
                    <motion.div key="refusal" {...reveal}>
                        <div role="alert" data-conductor-refusal className="pl-4 text-[11.5px] text-error">
                            {refusal}
                        </div>
                    </motion.div>
                ) : null}
            </AnimatePresence>
            {head !== "" ? (
                <div data-conductor-report className="flex flex-col items-start gap-1 pl-4">
                    <div
                        data-conductor-report-text
                        className="w-full whitespace-pre-wrap break-words text-[12px] leading-[17px] text-secondary"
                    >
                        <div data-conductor-report-head>{head}</div>
                        <AnimatePresence initial={false}>
                            {open && rest !== "" ? (
                                <motion.div key="rest" data-conductor-report-rest {...reveal}>
                                    {rest}
                                </motion.div>
                            ) : null}
                        </AnimatePresence>
                    </div>
                    {rest !== "" ? (
                        <button
                            type="button"
                            data-conductor-report-toggle={open ? "open" : "folded"}
                            aria-expanded={open}
                            onClick={() => setOpen(!open)}
                            className="cursor-pointer text-[11px] text-ink-mid hover:text-ink-hi focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                        >
                            {open ? "Show less" : "Show the whole report"}
                        </button>
                    ) : null}
                </div>
            ) : null}
        </div>
    );
}
